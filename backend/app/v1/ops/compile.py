"""Compile a pipeline draft into the native excursion plan.

Only a good-quality, single-signal, strictly-above, sustained-duration branch
matches ``worker.excursion``. Advisory branches are listed and not executed.
A graph the worker would ignore or reinterpret is rejected.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.ops.evaluate import COMPILER_VERSION, GAP_S, NATIVE_ACTIONS
from app.v1.ops.models import Connection, PipelineRevision, SignalBinding
from app.v1.store import Actor, Limit

NATIVE_KINDS = frozenset({"signal_source", "quality_gate", "sustained_above", "incident", "mock_erp"})
DEFERRED_KINDS = frozenset(
    {"linear_trend", "advisory", "cycle_aggregation", "robust_deviation", "mode_selector", "existing_evidence"}
)


def _parents(node_id: str, edges: list[dict]) -> list[str]:
    return [str(edge["from"]) for edge in edges if str(edge.get("to")) == node_id]


def _children(node_id: str, edges: list[dict]) -> list[str]:
    return [str(edge["to"]) for edge in edges if str(edge.get("from")) == node_id]


def _ancestors(node_id: str, edges: list[dict]) -> set[str]:
    seen: set[str] = set()
    stack = _parents(node_id, edges)
    while stack:
        current = stack.pop()
        if current in seen:
            continue
        seen.add(current)
        stack.extend(_parents(current, edges))
    return seen


def compile_body(body: dict, *, signals: dict, limits: dict, bindings: dict, demo: bool) -> dict:
    nodes = [dict(node) for node in body.get("nodes") or []]
    edges = [dict(edge) for edge in body.get("edges") or []]
    by_id = {str(node.get("id")): node for node in nodes}
    errors: list[dict] = []
    deferred: list[dict] = []

    for node in nodes:
        kind = str(node.get("kind") or "")
        if "gapS" in node or "compare" in node or "qualityAccept" in node:
            errors.append(
                {
                    "nodeId": node.get("id"),
                    "code": "gap_semantics",
                    "message": f"The native worker resets only when a gap is greater than {GAP_S} seconds. This step would change that.",
                }
            )
        if kind not in NATIVE_KINDS and kind not in DEFERRED_KINDS:
            errors.append(
                {
                    "nodeId": node.get("id"),
                    "code": "unsupported",
                    "message": "This step is not a native excursion target and has no advisory plan yet.",
                }
            )

    sustained = [node for node in nodes if node.get("kind") == "sustained_above"]
    if len(sustained) != 1:
        errors.append(
            {
                "code": "single_signal",
                "message": "This phase activates one sustained-above signal. A second branch is not a separate native target yet.",
            }
        )
        return _plan(body, demo, errors, deferred, None)

    high = sustained[0]
    high_id = str(high["id"])
    native_ids = {high_id}
    parent_ids = _parents(high_id, edges)
    if len(parent_ids) != 1 or by_id.get(parent_ids[0], {}).get("kind") != "quality_gate":
        errors.append(
            {
                "nodeId": high_id,
                "code": "unsupported_order",
                "message": "Sustained-above must follow a quality gate directly. The worker ignores other transforms.",
            }
        )
    else:
        gate_id = parent_ids[0]
        native_ids.add(gate_id)
        gate_parents = _parents(gate_id, edges)
        if len(gate_parents) != 1 or by_id.get(gate_parents[0], {}).get("kind") != "signal_source":
            errors.append(
                {
                    "nodeId": gate_id,
                    "code": "unsupported_order",
                    "message": "The quality gate must read one signal source. Filters and mode selection are not applied by the worker.",
                }
            )
        else:
            source_id = gate_parents[0]
            native_ids.add(source_id)
            if _children(source_id, edges) != [gate_id] and any(
                by_id.get(child, {}).get("kind") in NATIVE_KINDS and child != gate_id for child in _children(source_id, edges)
            ):
                errors.append(
                    {
                        "nodeId": source_id,
                        "code": "unsupported_order",
                        "message": "The signal feeds more than one native step.",
                    }
                )

    ancestors = _ancestors(high_id, edges)
    for ancestor in ancestors:
        kind = by_id.get(ancestor, {}).get("kind")
        if kind == "mode_selector":
            errors.append(
                {
                    "nodeId": ancestor,
                    "code": "ignored_transform",
                    "message": "A mode selector on this path would change which samples count. The excursion worker would ignore it.",
                }
            )
        elif kind not in ("signal_source", "quality_gate"):
            errors.append(
                {
                    "nodeId": ancestor,
                    "code": "ignored_transform",
                    "message": "A step on the sustained path is not part of the native good-quality clock.",
                }
            )

    incident_ids = [child for child in _children(high_id, edges) if by_id.get(child, {}).get("kind") == "incident"]
    other_children = [child for child in _children(high_id, edges) if child not in incident_ids]
    if other_children:
        errors.append(
            {
                "nodeId": high_id,
                "code": "unsupported_order",
                "message": "Only an incident step may follow sustained-above. The worker opens the incident before any mock ticket.",
            }
        )
    if len(incident_ids) != 1:
        errors.append(
            {
                "nodeId": high_id,
                "code": "unsupported_order",
                "message": "The native worker opens an incident. The graph must include that incident step.",
            }
        )
        incident_id = None
    else:
        incident_id = incident_ids[0]
        native_ids.add(incident_id)
        ticket_ids = [child for child in _children(incident_id, edges) if by_id.get(child, {}).get("kind") == "mock_erp"]
        extra = [child for child in _children(incident_id, edges) if child not in ticket_ids]
        if extra or len(ticket_ids) != 1:
            errors.append(
                {
                    "nodeId": incident_id,
                    "code": "unsupported_order",
                    "message": "A mock ticket must be the only step after the incident. The worker always enqueues that mock action second.",
                }
            )
        else:
            native_ids.add(ticket_ids[0])

    for node in nodes:
        node_id = str(node.get("id"))
        if node_id in native_ids:
            continue
        kind = str(node.get("kind") or "")
        if kind in DEFERRED_KINDS or kind in NATIVE_KINDS:
            if kind in NATIVE_KINDS:
                errors.append(
                    {
                        "nodeId": node_id,
                        "code": "orphan_action",
                        "message": "This native step is not on the single sustained path.",
                    }
                )
            else:
                deferred.append(
                    {
                        "nodeId": node_id,
                        "kind": kind,
                        "executes": None,
                        "reason": "Advisory and descriptive steps are not executed. Phase 11 owns their plan.",
                    }
                )

    if errors:
        return _plan(body, demo, errors, deferred, None)

    source = by_id[_parents(_parents(high_id, edges)[0], edges)[0]]
    signal_id = str(source.get("signalId") or "")
    signal = signals.get(signal_id)
    if signal is None:
        errors.append({"nodeId": source.get("id"), "code": "bad_reference", "message": "The input signal is not on this asset."})
        return _plan(body, demo, errors, deferred, None)
    binding = bindings.get(signal_id)
    if binding is None or (source.get("bindingId") and str(source.get("bindingId")) != binding.id):
        errors.append(
            {
                "nodeId": source.get("id"),
                "code": "stale_binding",
                "message": "The signal binding does not match the confirmed mapping.",
            }
        )
        return _plan(body, demo, errors, deferred, None)
    if not isinstance(high.get("durationS"), int) or isinstance(high.get("durationS"), bool):
        errors.append({"nodeId": high_id, "code": "bad_parameter", "message": "Duration must be a whole number of seconds."})
        return _plan(body, demo, errors, deferred, None)
    limit_id = str(high.get("limitRef") or "")
    limit = limits.get(limit_id)
    if limit is None or limit.signal_id != signal.id:
        errors.append({"nodeId": high_id, "code": "unapproved_threshold", "message": "Needs limit review"})
        return _plan(body, demo, errors, deferred, None)

    target = {
        "signalId": signal.id,
        "signalCode": signal.code,
        "unit": signal.unit,
        "bindingId": binding.id,
        "bindingRevision": binding.revision,
        "limitId": limit.id,
        "limitRevision": limit.revision,
        "limitValue": format(limit.value, "f"),
        "durationS": int(high["durationS"]),
        "actions": list(NATIVE_ACTIONS),
        "executes": "worker.excursion",
        "nodes": {
            "source": source["id"],
            "quality": _parents(high_id, edges)[0],
            "sustained": high_id,
            "incident": incident_id,
            "mockErp": _children(incident_id, edges)[0],
        },
        "gap": {"resetWhen": "gt_15s", "seconds": GAP_S, "configurable": False},
        "compare": "strictly_above",
        "quality": "good",
    }
    return _plan(body, demo, [], deferred, target)


def _plan(body: dict, demo: bool, errors: list[dict], deferred: list[dict], target: dict | None) -> dict:
    return {
        "compilerVersion": COMPILER_VERSION,
        "acceptable": not errors and target is not None,
        "contentDigest": body.get("contentDigest"),
        "demoReference": demo,
        "demoNotice": "Simulator values are demo references, not plant limits." if demo else None,
        "targets": [] if target is None else [target],
        "deferred": deferred,
        "errors": errors,
        "actions": list(NATIVE_ACTIONS) if target is not None else [],
        "visualOnly": False,
    }


def load_compile_context(db: Session, actor: Actor, asset_id: str) -> tuple[dict, dict, dict, bool]:
    from app.v1.store import Signal

    signals = {
        row.id: row
        for row in db.scalars(select(Signal).where(Signal.site_id == actor.site_id, Signal.asset_id == asset_id))
    }
    limits = {
        row.id: row
        for row in db.scalars(select(Limit).where(Limit.site_id == actor.site_id, Limit.signal_id.in_(list(signals) or [""])))
    }
    bindings = {}
    demo = False
    rows = list(
        db.scalars(
            select(SignalBinding).where(
                SignalBinding.site_id == actor.site_id,
                SignalBinding.asset_id == asset_id,
                SignalBinding.status == "active",
            )
        )
    )
    for binding in rows:
        bindings[binding.signal_id] = binding
        connection = db.get(Connection, binding.connection_id)
        if connection is not None and connection.kind == "simulator":
            demo = True
    return signals, limits, bindings, demo


def compile_revision(db: Session, actor: Actor, row: PipelineRevision) -> dict:
    signals, limits, bindings, demo = load_compile_context(db, actor, row.asset_id)
    body = dict(row.body_json or {})
    body["contentDigest"] = row.content_digest
    plan = compile_body(body, signals=signals, limits=limits, bindings=bindings, demo=demo or bool(body.get("demo")))
    plan["pipelineId"] = row.pipeline_id
    plan["revision"] = row.revision
    plan["profileRevision"] = row.profile_revision
    return plan
