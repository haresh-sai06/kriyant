"""Immutable pipeline drafts. The editor never activates a revision.

Server validation is authoritative. A saved draft may keep unresolved
requirements. It is not deployable while those remain, and no editor call
starts the excursion worker or writes samples, incidents, or rule state.
"""

from __future__ import annotations

import json

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.auth import Principal
from app.v1.errors import V1Error
from app.v1.ops.dictionary import UNIT_DIMENSION
from app.v1.ops.models import Pipeline, PipelineRevision, SignalBinding
from app.v1.ops.planner import digest_proposal
from app.v1.ops.registry import BLOCKED_ACTIONS, BLOCKS
from app.v1.ops.schema import RejectRevisionIn, RevisionIn
from app.v1.ops.service import CURATE_ROLES, provenance, require_capability
from app.v1.store import Actor, Asset, Limit, Signal, new_id, record_audit, unavailable, utcnow

MAX_NODES = 40
MAX_EDGES = 80
ADVISORY_KINDS = frozenset({"linear_trend", "advisory", "cycle_aggregation", "robust_deviation"})
DESCRIPTIVE_KINDS = frozenset({"signal_source", "quality_gate", "mode_selector", "existing_evidence"})
ACTION_KINDS = frozenset({"incident", "mock_erp"})
PASS_THROUGH = frozenset({"quality_gate", "mode_selector"})
METADATA_KEYS = frozenset(
    {
        "id",
        "kind",
        "execution",
        "revision",
        "signalId",
        "bindingId",
        "metric",
        "unit",
        "dimension",
        "input",
        "inputs",
        "limitRef",
        "durationS",
        "windowS",
        "window",
        "text",
        "evidenceIds",
    }
)


def _sig(value) -> str:
    return json.dumps(value, sort_keys=True, separators=(",", ":"), default=str)


def _ancestors(node_id: str, edges: list[dict]) -> set[str]:
    incoming = {}
    for edge in edges:
        incoming.setdefault(edge["to"], set()).add(edge["from"])
    seen: set[str] = set()
    stack = list(incoming.get(node_id, ()))
    while stack:
        current = stack.pop()
        if current in seen:
            continue
        seen.add(current)
        stack.extend(incoming.get(current, ()))
    return seen


def _has_cycle(ids: set[str], edges: list[dict]) -> bool:
    incoming = {node_id: 0 for node_id in ids}
    next_ids: dict[str, list[str]] = {node_id: [] for node_id in ids}
    for edge in edges:
        if edge["from"] not in ids or edge["to"] not in ids:
            continue
        next_ids[edge["from"]].append(edge["to"])
        incoming[edge["to"]] += 1
    queue = [node_id for node_id, count in incoming.items() if count == 0]
    seen = 0
    while queue:
        current = queue.pop()
        seen += 1
        for target in next_ids[current]:
            incoming[target] -= 1
            if incoming[target] == 0:
                queue.append(target)
    return seen != len(ids)


def _dimension_of(node: dict, signals: dict[str, Signal]) -> str:
    if node.get("dimension"):
        return str(node["dimension"])
    signal = signals.get(str(node.get("signalId") or ""))
    if signal is not None:
        return UNIT_DIMENSION.get(signal.unit, "any")
    return "any"


def _flow_dimension(node_id: str, nodes: dict[str, dict], edges: list[dict], signals: dict[str, Signal]) -> str:
    node = nodes[node_id]
    if node["kind"] == "signal_source":
        return _dimension_of(node, signals)
    sources = [edge["from"] for edge in edges if edge["to"] == node_id]
    if not sources:
        return "any"
    return _flow_dimension(sources[0], nodes, edges, signals)


def validate_graph(nodes: list[dict], edges: list[dict], signals: dict[str, Signal], limits: dict[str, Limit]) -> tuple[list[dict], list[dict]]:
    """Return hard errors and soft requirements. Hard errors are not stored."""
    hard: list[dict] = []
    soft: list[dict] = []
    if len(nodes) > MAX_NODES or len(edges) > MAX_EDGES:
        hard.append({"code": "graph_too_large", "field": "nodes", "message": "The graph exceeds 40 steps or 80 connections."})
        return hard, soft
    ids = [str(node.get("id") or "") for node in nodes]
    if any(not node_id for node_id in ids) or len(set(ids)) != len(ids):
        hard.append({"code": "duplicate_id", "field": "id", "message": "Each step needs its own id."})
        return hard, soft
    by_id = {str(node["id"]): node for node in nodes}
    for node in nodes:
        kind = str(node.get("kind") or "")
        spec = BLOCKS.get(kind)
        node_id = str(node["id"])
        if spec is None or kind in ("parameter_write",):
            hard.append({"nodeId": node_id, "field": "kind", "code": "unauthorized_action", "message": "This step type is not allowed."})
            continue
        unknown = [key for key in node.keys() if key not in METADATA_KEYS]
        if unknown:
            hard.append({"nodeId": node_id, "field": unknown[0], "code": "unauthorized_action", "message": "This step carries a field the registry does not allow."})
        for name, rule in (spec.get("parameters") or {}).items():
            if name not in node or node.get(name) in (None, ""):
                continue
            value = node.get(name)
            if not isinstance(value, int) or isinstance(value, bool):
                hard.append({"nodeId": node_id, "field": name, "code": "bad_parameter", "message": f"{name} must be a whole number."})
                continue
            if value < int(rule["minimum"]) or value > int(rule["maximum"]):
                hard.append({"nodeId": node_id, "field": name, "code": "bad_parameter", "message": f"{name} is outside {rule['minimum']} to {rule['maximum']}."})
        if kind == "signal_source":
            signal = signals.get(str(node.get("signalId") or ""))
            if signal is None:
                hard.append({"nodeId": node_id, "field": "signalId", "code": "bad_reference", "message": "The input signal is not on this asset."})
            elif node.get("unit") and str(node.get("unit")) != signal.unit:
                hard.append({"nodeId": node_id, "field": "unit", "code": "inconsistent_units", "message": f"The step unit does not match the signal unit {signal.unit}."})
        if kind == "sustained_above":
            limit_id = str(node.get("limitRef") or "")
            limit = limits.get(limit_id)
            if limit is None or limit.signal_id not in signals:
                soft.append({"nodeId": node_id, "field": "limitRef", "code": "unapproved_threshold", "message": "Needs limit review"})
    if hard:
        return hard, soft
    if _has_cycle({str(node["id"]) for node in nodes}, edges):
        hard.append({"field": "edges", "code": "cycle", "message": "The data flow contains a cycle."})
        return hard, soft
    seen_edges = set()
    for edge in edges:
        source = str(edge.get("from") or "")
        target = str(edge.get("to") or "")
        pair = (source, target)
        if source not in by_id or target not in by_id or source == target:
            hard.append({"nodeId": target or source, "field": "to", "code": "bad_reference", "message": "A connection refers to a missing step."})
            continue
        if pair in seen_edges:
            hard.append({"nodeId": target, "field": "to", "code": "duplicate_id", "message": "The same connection is listed twice."})
        seen_edges.add(pair)
        target_spec = BLOCKS[by_id[target]["kind"]]
        if not target_spec["inputs"]:
            hard.append({"nodeId": target, "field": "to", "code": "impossible_order", "message": "This step does not accept an input."})
            continue
        if by_id[target]["kind"] not in ACTION_KINDS:
            source_dim = _flow_dimension(source, by_id, edges, signals)
            allowed = set(target_spec["dimensions"])
            if source_dim not in ("any",) and "any" not in allowed and source_dim not in allowed:
                hard.append({"nodeId": target, "field": "unit", "code": "inconsistent_units", "message": f"This step does not accept {source_dim} values."})
    if hard:
        return hard, soft
    incoming_count: dict[str, int] = {node_id: 0 for node_id in by_id}
    for edge in edges:
        incoming_count[edge["to"]] = incoming_count.get(edge["to"], 0) + 1
    for node in nodes:
        kind = node["kind"]
        node_id = str(node["id"])
        spec = BLOCKS[kind]
        capacity = len(spec["inputs"])
        if capacity and incoming_count.get(node_id, 0) > capacity:
            hard.append({"nodeId": node_id, "field": "to", "code": "unsupported_combination", "message": "This step has more inputs than its ports allow."})
        if kind in ACTION_KINDS and incoming_count.get(node_id, 0) == 0:
            hard.append({"nodeId": node_id, "field": "id", "code": "orphan_action", "message": "An action step must follow another step."})
        ancestors = _ancestors(node_id, edges)
        ancestor_kinds = {by_id[item]["kind"] for item in ancestors if item in by_id}
        if kind == "mock_erp" and "incident" not in ancestor_kinds:
            hard.append({"nodeId": node_id, "field": "kind", "code": "unsupported_combination", "message": "A mock ticket step has to follow an incident step."})
        if kind == "incident" and "sustained_above" not in ancestor_kinds:
            hard.append({"nodeId": node_id, "field": "kind", "code": "unsupported_combination", "message": "An incident step has to follow a sustained-above step."})
        if kind in ("sustained_above", "incident", "mock_erp") and "quality_gate" not in ancestor_kinds:
            soft.append({"nodeId": node_id, "field": "kind", "code": "missing_quality_gate", "message": "This path has no quality gate."})
        if kind == "cycle_aggregation" and incoming_count.get(node_id, 0) < 2:
            hard.append({"nodeId": node_id, "field": "inputs", "code": "unsupported_combination", "message": "Cycle aggregation needs a measure and a cycle marker."})
    return hard, soft


def execution_preview(nodes: list[dict]) -> list[dict]:
    rows = []
    for node in nodes:
        kind = str(node.get("kind") or "")
        if kind == "sustained_above":
            support = "worker_candidate"
            reason = "The excursion worker can evaluate one good-quality sustained-above path after a later approval. This editor does not start it."
        elif kind in {"linear_trend", "robust_deviation", "cycle_aggregation"}:
            support = "advisory"
            reason = "The advisory worker evaluates this step after an independent approval. It does not open an incident or a ticket."
        elif kind in ADVISORY_KINDS:
            support = "advisory"
            reason = "This note stays descriptive. It does not run."
        elif kind in DESCRIPTIVE_KINDS:
            support = "descriptive"
            reason = "This step only labels evidence. It does not run."
        else:
            support = "unsupported"
            reason = "A connection on the canvas does not mean this step runs. The worker does not execute it."
        rows.append(
            {
                "nodeId": node.get("id"),
                "kind": kind,
                "runs": False,
                "support": support,
                "reason": reason,
            }
        )
    return rows


def technician_summary(nodes: list[dict], edges: list[dict]) -> str:
    by_id = {str(node.get("id")): node for node in nodes}
    for node in nodes:
        if node.get("kind") != "sustained_above":
            continue
        duration = node.get("durationS")
        if duration == 300:
            span = "five minutes"
        elif isinstance(duration, int) and duration > 0 and duration % 60 == 0:
            span = "one minute" if duration == 60 else f"{duration // 60} minutes"
        elif isinstance(duration, int) and duration > 0:
            span = f"{duration} seconds"
        else:
            span = "the reviewed duration"
        ancestors = _ancestors(str(node["id"]), edges)
        kinds = {by_id[item]["kind"] for item in ancestors if item in by_id}
        quality = "good " if "quality_gate" in kinds else ""
        metric = "readings"
        for item in ancestors:
            source = by_id.get(item)
            if source and source.get("kind") == "signal_source" and source.get("metric") == "vibration_rms":
                metric = "vibration readings"
        opens = False
        for other in nodes:
            if other.get("kind") != "incident":
                continue
            if str(node["id"]) in _ancestors(str(other["id"]), edges):
                opens = True
        action = "open an incident" if opens else "record a sustained-above candidate"
        return f"When {quality}{metric} stay above the reviewed limit for {span}, {action}."
    for node in nodes:
        if node.get("kind") == "advisory" and node.get("text"):
            return str(node["text"])
    if any(node.get("kind") == "cycle_aggregation" for node in nodes):
        return "When a production cycle marker is present, summarize the measure per cycle. This draft does not open an incident."
    return "This draft describes the bound signals. It does not open an incident."


def _pipeline_for(db: Session, actor: Actor, pipeline_id: str) -> Pipeline:
    pipeline = db.get(Pipeline, pipeline_id)
    if pipeline is None or pipeline.site_id != actor.site_id or (actor.line_id and pipeline.line_id != actor.line_id):
        unavailable(db, actor)
    return pipeline


def _revision(db: Session, actor: Actor, pipeline: Pipeline, number: int) -> PipelineRevision:
    row = db.scalar(
        select(PipelineRevision).where(
            PipelineRevision.site_id == actor.site_id,
            PipelineRevision.pipeline_id == pipeline.id,
            PipelineRevision.revision == number,
        )
    )
    if row is None:
        unavailable(db, actor)
    return row


def _head_number(db: Session, actor: Actor, pipeline: Pipeline) -> int:
    if pipeline.head_revision:
        return int(pipeline.head_revision)
    current = db.scalar(
        select(PipelineRevision.revision)
        .where(PipelineRevision.site_id == actor.site_id, PipelineRevision.pipeline_id == pipeline.id)
        .order_by(PipelineRevision.revision.desc())
    )
    return int(current or 0)


def _signals(db: Session, actor: Actor, asset_id: str) -> dict[str, Signal]:
    rows = db.scalars(select(Signal).where(Signal.site_id == actor.site_id, Signal.asset_id == asset_id)).all()
    return {row.id: row for row in rows}


def _limits(db: Session, actor: Actor, signals: dict[str, Signal]) -> dict[str, Limit]:
    if not signals:
        return {}
    rows = db.scalars(select(Limit).where(Limit.site_id == actor.site_id, Limit.signal_id.in_(list(signals)))).all()
    return {row.id: row for row in rows}


def _normalize_nodes(raw: list[dict]) -> list[dict]:
    cleaned = []
    for item in raw:
        if not isinstance(item, dict):
            raise V1Error(422, "validation", "Invalid fields.")
        node = {key: value for key, value in item.items() if key in METADATA_KEYS}
        spec = BLOCKS.get(str(node.get("kind") or ""))
        if spec is not None:
            node["execution"] = spec["execution"]
            node["revision"] = spec["revision"]
        cleaned.append(node)
    return cleaned


def _normalize_edges(raw: list[dict]) -> list[dict]:
    edges = []
    for item in raw:
        if not isinstance(item, dict):
            raise V1Error(422, "validation", "Invalid fields.")
        source = item.get("from") or item.get("source")
        target = item.get("to") or item.get("target")
        edges.append({"from": str(source or ""), "to": str(target or "")})
    return edges


def _merge(base_nodes, head_nodes, submitted_nodes, base_edges, head_edges, submitted_edges):
    conflicts = []

    def pick(base_rows, head_rows, submitted_rows, key_of):
        base_map = {key_of(row): row for row in base_rows}
        head_map = {key_of(row): row for row in head_rows}
        submitted_map = {key_of(row): row for row in submitted_rows}
        chosen = []
        for key in sorted(set(base_map) | set(head_map) | set(submitted_map)):
            base = base_map.get(key)
            head = head_map.get(key)
            submitted = submitted_map.get(key)
            if _sig(submitted) == _sig(base):
                if head is not None:
                    chosen.append(head)
                continue
            if _sig(head) == _sig(base) or _sig(head) == _sig(submitted):
                if submitted is not None:
                    chosen.append(submitted)
                continue
            conflicts.append(key)
        return chosen

    nodes = pick(base_nodes, head_nodes, submitted_nodes, lambda row: str(row.get("id")))
    edges = pick(base_edges, head_edges, submitted_edges, lambda row: f"{row.get('from')}->{row.get('to')}")
    return nodes, edges, conflicts


def _parameters(nodes: list[dict]) -> dict:
    found = {}
    for node in nodes:
        if node.get("kind") == "sustained_above" and isinstance(node.get("durationS"), int):
            found["durationS"] = node["durationS"]
        if node.get("kind") == "linear_trend" and isinstance(node.get("windowS"), int):
            found["windowS"] = node["windowS"]
    return found


def _inputs(nodes: list[dict], signals: dict[str, Signal]) -> list[dict]:
    rows = []
    for node in nodes:
        if node.get("kind") != "signal_source":
            continue
        signal = signals.get(str(node.get("signalId") or ""))
        rows.append(
            {
                "signalId": node.get("signalId"),
                "metric": signal.metric if signal is not None else node.get("metric"),
                "unit": signal.unit if signal is not None else node.get("unit"),
                "role": "input",
            }
        )
    return rows


def _store(
    db: Session,
    actor: Actor,
    pipeline: Pipeline,
    *,
    status: str,
    nodes: list[dict],
    edges: list[dict],
    previous: dict,
    signals: dict[str, Signal],
    soft: list[dict],
    reject_reason: str | None,
) -> PipelineRevision:
    number = _head_number(db, actor, pipeline) + 1
    summary = technician_summary(nodes, edges)
    explanations = list(previous.get("explanations") or [])
    explanations.append("Edited as a new draft. The previous revision is unchanged and nothing is activated.")
    if summary not in explanations:
        explanations.append(summary)
    body = {
        "plannerVersion": previous.get("plannerVersion") or "editor-1",
        "plannerLabel": previous.get("plannerLabel") or "Edited draft",
        "selectionBasis": "editor",
        "industryHint": previous.get("industryHint"),
        "equipmentClass": previous.get("equipmentClass"),
        "notesIgnored": True,
        "status": status,
        "nodes": nodes,
        "edges": edges,
        "inputs": _inputs(nodes, signals),
        "parameters": _parameters(nodes),
        "ruleCandidates": [
            {"nodeId": node["id"], "kind": node["kind"], "executable": False, "reason": "Runtime for this block is not available from the editor."}
            for node in nodes
            if node["kind"] in ADVISORY_KINDS or node["kind"] == "sustained_above"
        ],
        "explanations": explanations,
        "unsupportedRequirements": [item for item in soft if item["code"] == "unapproved_threshold"],
        "validationFailures": soft,
        "questions": list(previous.get("questions") or []),
        "nextSteps": ["Review the draft. Nothing is activated."] if status != "rejected" else ["This revision was rejected. The previous draft is unchanged."],
        "blockedActions": list(BLOCKED_ACTIONS),
        "observation": previous.get("observation"),
        "sourceIdentity": previous.get("sourceIdentity"),
        "demo": bool(previous.get("demo")),
        "externalModel": False,
        "activated": False,
        "execution": "none",
        "summary": summary,
        "rejectReason": reject_reason,
        "deployable": False,
    }
    body["contentDigest"] = digest_proposal(body)
    row = PipelineRevision(
        id=new_id(),
        site_id=actor.site_id,
        pipeline_id=pipeline.id,
        asset_id=pipeline.asset_id,
        revision=number,
        status=status,
        profile_revision=int(previous.get("profileRevision") or 1),
        evidence_cutoff=str(previous.get("evidenceCutoff") or "editor"),
        planner_version=str(previous.get("plannerVersion") or "editor-1"),
        author=actor.user_id,
        content_digest=body["contentDigest"],
        body_json=body,
    )
    db.add(row)
    pipeline.head_revision = number
    db.flush()
    return row


def _raise_hard(hard: list[dict]) -> None:
    raise V1Error(422, "validation", hard[0]["message"], details={"fieldErrors": hard})


def create_revision(db: Session, principal: Principal, actor: Actor, pipeline_id: str, body: RevisionIn) -> dict:
    require_capability(db, principal, actor, CURATE_ROLES, "ops.pipeline.edit.denied")
    pipeline = _pipeline_for(db, actor, pipeline_id)
    head = _head_number(db, actor, pipeline)
    base = _revision(db, actor, pipeline, body.baseRevision)
    base_body = dict(base.body_json or {})
    if body.duplicate:
        nodes = _normalize_nodes(list(base_body.get("nodes") or []))
        edges = _normalize_edges(list(base_body.get("edges") or []))
    else:
        nodes = _normalize_nodes([item.model_dump(exclude_none=True) for item in body.nodes])
        edges = _normalize_edges([item.model_dump(by_alias=True) for item in body.edges])
    if body.expectedRevision != head:
        if not body.reapply:
            raise V1Error(409, "stale_revision", "The pipeline revision is stale.", details={"headRevision": head})
        head_row = _revision(db, actor, pipeline, head)
        head_body = dict(head_row.body_json or {})
        nodes, edges, conflicts = _merge(
            list(base_body.get("nodes") or []),
            list(head_body.get("nodes") or []),
            nodes,
            _normalize_edges(list(base_body.get("edges") or [])),
            _normalize_edges(list(head_body.get("edges") or [])),
            edges,
        )
        if conflicts:
            raise V1Error(
                409,
                "conflict",
                "Another draft changed the same steps.",
                details={"headRevision": head, "fields": conflicts},
            )
        base_body = head_body
    signals = _signals(db, actor, pipeline.asset_id)
    limits = _limits(db, actor, signals)
    hard, soft = validate_graph(nodes, edges, signals, limits)
    if hard:
        _raise_hard(hard)
    status = "needs_clarification" if soft else "draft"
    if base.status == "blocked" and soft:
        status = "blocked"
    activated_before = pipeline.activated_revision
    row = _store(db, actor, pipeline, status=status, nodes=nodes, edges=edges, previous={**base_body, "profileRevision": base.profile_revision, "evidenceCutoff": base.evidence_cutoff, "plannerVersion": base.planner_version}, signals=signals, soft=soft, reject_reason=None)
    pipeline.activated_revision = activated_before
    record_audit(db, site_id=actor.site_id, actor_id=actor.user_id, action="ops.pipeline.revision", resource_id=pipeline.id, result="ok", trace_id=actor.trace_id)
    return revision_document(db, actor, pipeline, row)


def reject_revision(db: Session, principal: Principal, actor: Actor, pipeline_id: str, revision: int, body: RejectRevisionIn) -> dict:
    require_capability(db, principal, actor, CURATE_ROLES, "ops.pipeline.reject.denied")
    pipeline = _pipeline_for(db, actor, pipeline_id)
    head = _head_number(db, actor, pipeline)
    if body.expectedRevision != head:
        raise V1Error(409, "stale_revision", "The pipeline revision is stale.", details={"headRevision": head})
    source = _revision(db, actor, pipeline, revision)
    source_body = dict(source.body_json or {})
    nodes = _normalize_nodes(list(source_body.get("nodes") or []))
    edges = _normalize_edges(list(source_body.get("edges") or []))
    signals = _signals(db, actor, pipeline.asset_id)
    activated_before = pipeline.activated_revision
    row = _store(
        db,
        actor,
        pipeline,
        status="rejected",
        nodes=nodes,
        edges=edges,
        previous={**source_body, "profileRevision": source.profile_revision, "evidenceCutoff": source.evidence_cutoff, "plannerVersion": source.planner_version},
        signals=signals,
        soft=list(source_body.get("validationFailures") or []),
        reject_reason=body.reason.strip(),
    )
    pipeline.activated_revision = activated_before
    record_audit(db, site_id=actor.site_id, actor_id=actor.user_id, action="ops.pipeline.reject", resource_id=pipeline.id, result="ok", trace_id=actor.trace_id)
    return revision_document(db, actor, pipeline, row)


def revision_document(db: Session, actor: Actor, pipeline: Pipeline, row: PipelineRevision, compare: int | None = None) -> dict:
    body = dict(row.body_json or {})
    body.pop("notes", None)
    nodes = list(body.get("nodes") or [])
    edges = list(body.get("edges") or [])
    signals = _signals(db, actor, pipeline.asset_id)
    limits = _limits(db, actor, signals)
    _hard, soft = validate_graph(nodes, edges, signals, limits)
    stored_soft = list(body.get("validationFailures") or [])
    field_errors = stored_soft or soft
    asset = db.get(Asset, pipeline.asset_id)
    document = {
        "pipelineId": pipeline.id,
        "revision": row.revision,
        "headRevision": _head_number(db, actor, pipeline),
        "assetId": row.asset_id,
        "assetCode": None if asset is None else asset.code,
        "status": row.status,
        "profileRevision": row.profile_revision,
        "evidenceCutoff": row.evidence_cutoff,
        "plannerVersion": row.planner_version,
        "author": row.author,
        "contentDigest": row.content_digest,
        "activated": False,
        "activatedRevision": pipeline.activated_revision,
        "deployable": False,
        "inputs": body.get("inputs") or [],
        "nodes": nodes,
        "edges": edges,
        "parameters": body.get("parameters") or {},
        "ruleCandidates": body.get("ruleCandidates") or [],
        "explanations": body.get("explanations") or [],
        "unsupportedRequirements": body.get("unsupportedRequirements") or [],
        "validationFailures": field_errors,
        "fieldErrors": field_errors,
        "questions": body.get("questions") or [],
        "nextSteps": body.get("nextSteps") or [],
        "blockedActions": body.get("blockedActions") or list(BLOCKED_ACTIONS),
        "observation": body.get("observation"),
        "provider": body.get("provider"),
        "plannerLabel": body.get("plannerLabel"),
        "selectionBasis": body.get("selectionBasis"),
        "industryHint": body.get("industryHint"),
        "sourceIdentity": body.get("sourceIdentity"),
        "demo": bool(body.get("demo")),
        "externalModel": bool(body.get("externalModel")),
        "execution": "none",
        "executionPreview": execution_preview(nodes),
        "summary": body.get("summary") or technician_summary(nodes, edges),
        "rejectReason": body.get("rejectReason"),
        "recordKind": _record_kind(pipeline, row.status),
        "provenance": provenance("v1.pipeline_revisions"),
    }
    if compare is not None:
        other = _revision(db, actor, pipeline, compare)
        document["compare"] = changed_fields(dict(other.body_json or {}), body)
        document["compareRevision"] = compare
    return document


def changed_fields(left: dict, right: dict) -> list[dict]:
    changes = []
    left_nodes = {str(node.get("id")): node for node in left.get("nodes") or []}
    right_nodes = {str(node.get("id")): node for node in right.get("nodes") or []}
    for node_id in sorted(set(left_nodes) | set(right_nodes)):
        before = left_nodes.get(node_id)
        after = right_nodes.get(node_id)
        if _sig(before) == _sig(after):
            continue
        if before is None:
            changes.append({"nodeId": node_id, "field": "id", "change": "added"})
            continue
        if after is None:
            changes.append({"nodeId": node_id, "field": "id", "change": "removed"})
            continue
        keys = set(before) | set(after)
        for key in sorted(keys):
            if _sig(before.get(key)) != _sig(after.get(key)):
                changes.append({"nodeId": node_id, "field": key, "before": before.get(key), "after": after.get(key)})
    left_edges = {(edge.get("from"), edge.get("to")) for edge in left.get("edges") or []}
    right_edges = {(edge.get("from"), edge.get("to")) for edge in right.get("edges") or []}
    for pair in sorted(left_edges - right_edges):
        changes.append({"field": "edges", "change": "removed", "from": pair[0], "to": pair[1]})
    for pair in sorted(right_edges - left_edges):
        changes.append({"field": "edges", "change": "added", "from": pair[0], "to": pair[1]})
    return changes


def _record_kind(pipeline: Pipeline, status: str | None) -> str:
    if pipeline.activated_revision is not None:
        return "active"
    if status == "rejected":
        return "rejected"
    return "draft"


def _connection_id(db: Session, actor: Actor, asset_id: str) -> str | None:
    binding = db.scalar(
        select(SignalBinding).where(
            SignalBinding.site_id == actor.site_id,
            SignalBinding.asset_id == asset_id,
            SignalBinding.status == "active",
        )
    )
    return None if binding is None else binding.connection_id


def list_pipelines(db: Session, actor: Actor, *, asset_id: str | None, status: str | None, connection_id: str | None) -> dict:
    stmt = select(Pipeline).where(Pipeline.site_id == actor.site_id)
    if actor.line_id:
        stmt = stmt.where(Pipeline.line_id == actor.line_id)
    if asset_id:
        stmt = stmt.where(Pipeline.asset_id == asset_id)
    rows = list(db.scalars(stmt.order_by(Pipeline.created_at.asc()).limit(100)))
    items = []
    for pipeline in rows:
        revision = db.scalar(
            select(PipelineRevision)
            .where(PipelineRevision.site_id == actor.site_id, PipelineRevision.pipeline_id == pipeline.id)
            .order_by(PipelineRevision.revision.desc())
        )
        asset = db.get(Asset, pipeline.asset_id)
        body = revision.body_json if revision is not None and isinstance(revision.body_json, dict) else {}
        bound = _connection_id(db, actor, pipeline.asset_id)
        item_status = None if revision is None else revision.status
        if status and item_status != status:
            continue
        if connection_id and bound != connection_id:
            continue
        reason = None
        if body:
            first = (body.get("unsupportedRequirements") or body.get("validationFailures") or [{}])[0]
            reason = first.get("message") if isinstance(first, dict) else None
        items.append(
            {
                "pipelineId": pipeline.id,
                "assetId": pipeline.asset_id,
                "assetCode": asset.code if asset is not None else None,
                "lineId": pipeline.line_id,
                "connectionId": bound,
                "revision": None if revision is None else revision.revision,
                "headRevision": _head_number(db, actor, pipeline),
                "status": item_status,
                "plannerLabel": body.get("plannerLabel"),
                "reason": reason,
                "demo": bool(body.get("demo")),
                "sourceIdentity": body.get("sourceIdentity"),
                "activated": False,
                "activatedRevision": pipeline.activated_revision,
                "recordKind": _record_kind(pipeline, item_status),
                "unresolved": item_status in ("needs_clarification", "blocked", "failed"),
            }
        )
    return {"items": items, "activated": False, "provenance": provenance("v1.pipelines")}


def pipeline_index(db: Session, actor: Actor, pipeline_id: str) -> dict:
    pipeline = _pipeline_for(db, actor, pipeline_id)
    rows = list(
        db.scalars(
            select(PipelineRevision)
            .where(PipelineRevision.site_id == actor.site_id, PipelineRevision.pipeline_id == pipeline.id)
            .order_by(PipelineRevision.revision.asc())
        )
    )
    asset = db.get(Asset, pipeline.asset_id)
    return {
        "pipelineId": pipeline.id,
        "assetId": pipeline.asset_id,
        "assetCode": None if asset is None else asset.code,
        "lineId": pipeline.line_id,
        "connectionId": _connection_id(db, actor, pipeline.asset_id),
        "headRevision": _head_number(db, actor, pipeline),
        "activatedRevision": pipeline.activated_revision,
        "activated": False,
        "revisions": [
            {
                "revision": row.revision,
                "status": row.status,
                "author": row.author,
                "contentDigest": row.content_digest,
            }
            for row in rows
        ],
        "blocks": [
            {
                "id": spec["id"],
                "execution": spec["execution"],
                "executable": bool(spec["executable"]),
                "parameters": spec["parameters"],
                "inputs": spec["inputs"],
                "outputs": spec["outputs"],
            }
            for spec in (BLOCKS[key] for key in sorted(BLOCKS))
        ],
        "provenance": provenance("v1.pipelines"),
    }


def list_analyses(db: Session, actor: Actor, *, connection_id: str | None) -> dict:
    from app.v1.ops.analysis import run_document
    from app.v1.ops.models import AnalysisRun

    stmt = select(AnalysisRun).where(AnalysisRun.site_id == actor.site_id)
    if actor.line_id:
        stmt = stmt.where(AnalysisRun.line_id == actor.line_id)
    if connection_id:
        stmt = stmt.where(AnalysisRun.connection_id == connection_id)
    runs = list(db.scalars(stmt.order_by(AnalysisRun.created_at.desc()).limit(20)))
    items = []
    for run in runs:
        document = run_document(db, run)
        items.append(
            {
                "analysisId": document["analysisId"],
                "status": document["status"],
                "connectionId": document["connectionId"],
                "counts": document["counts"],
                "blocked": document["blocked"],
                "recordKind": "analysis",
                "activated": False,
            }
        )
    return {"items": items, "provenance": provenance("v1.analysis_runs")}
