"""Fleet analysis coordinator.

A parent run tracks children keyed by asset, profile revision, evidence
cutoff, and planner version. The worker plans a bounded slice at a time.
One asset failure does not discard the others. Unchanged evidence reuses the
stored revision. No pipeline is activated here.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.v1.auth import Principal
from app.v1.errors import V1Error
from app.v1.ops.dictionary import UNIT_DIMENSION
from app.v1.ops.models import (
    AnalysisChild,
    AnalysisLink,
    AnalysisRun,
    AssetProfile,
    Connection,
    OpsJob,
    Pipeline,
    PipelineRevision,
    SampleExtension,
    SignalBinding,
)
from app.v1.ops.planner import PLANNER_VERSION, observation_report, plan
from app.v1.ops.registry import BLOCKED_ACTIONS
from app.v1.ops.schema import AnalysisIn, AnalysisRetryIn
from app.v1.ops.service import CURATE_ROLES, provenance, reject_foreign_site, require_capability
from app.v1.store import (
    Actor,
    Asset,
    Limit,
    Sample,
    Signal,
    iso_z,
    new_id,
    record_audit,
    unavailable,
    utcnow,
)

COST_BOUND = 24
SLICE = 2
BASELINE_PENDING = "baseline-pending"
TERMINAL = frozenset({"draft", "needs_clarification", "blocked"})
OPEN_RUN = frozenset({"queued", "running"})


def _field(body: dict, name: str):
    raw = body.get(name) if isinstance(body, dict) else None
    if isinstance(raw, dict) and "value" in raw:
        return raw.get("value")
    return raw


def _dimension(unit: str | None) -> str | None:
    if not unit:
        return None
    return UNIT_DIMENSION.get(str(unit).strip())


def _enqueue(db: Session, *, site_id: str, line_id: str, kind: str, dedup_key: str, payload: dict) -> tuple[OpsJob, bool]:
    existing = db.scalar(
        select(OpsJob).where(
            OpsJob.site_id == site_id,
            OpsJob.dedup_key == dedup_key,
            OpsJob.status.in_(("queued", "leased", "succeeded")),
        )
    )
    if existing is not None:
        return existing, True
    job = OpsJob(
        site_id=site_id,
        line_id=line_id,
        kind=kind,
        status="queued",
        dedup_key=dedup_key,
        payload=payload,
        attempts=0,
        not_before=utcnow(),
    )
    nested = db.begin_nested()
    try:
        db.add(job)
        nested.commit()
    except IntegrityError:
        nested.rollback()
        existing = db.scalar(
            select(OpsJob).where(OpsJob.site_id == site_id, OpsJob.dedup_key == dedup_key)
        )
        if existing is None:
            raise
        return existing, True
    return job, False


def _samples_for(db: Session, site_id: str, signal_id: str) -> list[dict]:
    rows = db.execute(
        select(Sample, SampleExtension)
        .join(SampleExtension, SampleExtension.sample_id == Sample.id, isouter=True)
        .where(Sample.site_id == site_id, Sample.signal_id == signal_id)
        .order_by(Sample.observed_at.asc())
        .limit(400)
    ).all()
    samples = []
    for sample, extension in rows:
        samples.append(
            {
                "id": sample.id,
                "value": sample.value,
                "quality": sample.quality,
                "mode": extension.mode if extension is not None else "unknown",
                "observedAt": iso_z(sample.observed_at),
            }
        )
    return samples


def _bindings(db: Session, asset: Asset) -> list[SignalBinding]:
    return list(
        db.scalars(
            select(SignalBinding).where(
                SignalBinding.site_id == asset.site_id,
                SignalBinding.asset_id == asset.id,
                SignalBinding.status == "active",
            )
        )
    )


def describe_asset(db: Session, asset: Asset, profile: AssetProfile) -> dict:
    body = profile.body_json if isinstance(profile.body_json, dict) else {}
    notes = _field(body, "technicianNotes") or ""
    excerpts = body.get("excerpts") if isinstance(body, dict) else None
    if excerpts:
        notes = f"{notes}\n{len(excerpts)} excerpts"
    bindings = _bindings(db, asset)
    connection = None
    if bindings:
        connection = db.get(Connection, bindings[0].connection_id)
    cadence = 5
    if connection is not None and isinstance(connection.manifest_json, dict):
        raw = connection.manifest_json.get("cadenceS")
        if isinstance(raw, int) and raw > 0:
            cadence = raw
    signals = []
    limits = []
    cutoff_rows = []
    for binding in bindings:
        signal = db.get(Signal, binding.signal_id)
        if signal is None or signal.asset_id != asset.id or signal.site_id != asset.site_id:
            continue
        samples = _samples_for(db, asset.site_id, signal.id)
        binding_dim = _dimension(binding.unit)
        signal_dim = _dimension(signal.unit)
        contradictory = bool(binding_dim and signal_dim and binding_dim != signal_dim)
        metric = signal.metric
        signals.append(
            {
                "signalId": signal.id,
                "bindingId": binding.id,
                "metric": metric,
                "unit": signal.unit,
                "bindingUnit": binding.unit,
                "dimension": signal_dim,
                "contradictory": contradictory,
                "samples": samples,
            }
        )
        cutoff_rows.append(
            {
                "signalId": signal.id,
                "count": len(samples),
                "latest": samples[-1]["observedAt"] if samples else None,
                "unit": binding.unit,
            }
        )
        limit = db.scalar(
            select(Limit)
            .where(Limit.site_id == asset.site_id, Limit.signal_id == signal.id)
            .order_by(Limit.revision.desc())
        )
        if limit is not None:
            limits.append(
                {
                    "limitId": limit.id,
                    "signalId": signal.id,
                    "code": limit.code,
                    "approved": True,
                }
            )
    sample_count = sum(len(item["samples"]) for item in signals)
    if sample_count == 0:
        cutoff = BASELINE_PENDING
    else:
        encoded = json.dumps(cutoff_rows, sort_keys=True, separators=(",", ":"))
        cutoff = hashlib.sha256(encoded.encode("utf-8")).hexdigest()[:32]
    return {
        "assetId": asset.id,
        "profileRevision": int(profile.revision or 1),
        "industryHint": connection.industry_hint if connection is not None else None,
        "equipmentClass": _field(body, "machineClass"),
        "notes": notes,
        "cadenceS": cadence,
        "signals": signals,
        "limits": limits,
        "evidenceCutoff": cutoff,
        "demo": connection is not None and connection.kind == "simulator",
        "connectionId": connection.id if connection is not None else None,
        "lineId": asset.line_id,
    }


def _child_for_key(db: Session, site_id: str, asset_id: str, profile_revision: int, cutoff: str) -> AnalysisChild | None:
    return db.scalar(
        select(AnalysisChild).where(
            AnalysisChild.site_id == site_id,
            AnalysisChild.asset_id == asset_id,
            AnalysisChild.profile_revision == profile_revision,
            AnalysisChild.evidence_cutoff == cutoff,
            AnalysisChild.planner_version == PLANNER_VERSION,
        )
    )


def _link(db: Session, run: AnalysisRun, child: AnalysisChild, *, reused: bool) -> None:
    existing = db.scalar(
        select(AnalysisLink).where(AnalysisLink.run_id == run.id, AnalysisLink.child_id == child.id)
    )
    if existing is not None:
        if reused:
            existing.reused = 1
        return
    db.add(
        AnalysisLink(
            site_id=run.site_id,
            run_id=run.id,
            child_id=child.id,
            reused=1 if reused else 0,
        )
    )
    db.flush()


def _attach_child(db: Session, run: AnalysisRun, asset: Asset, profile: AssetProfile, *, requeue: bool) -> tuple[AnalysisChild, bool]:
    described = describe_asset(db, asset, profile)
    cutoff = described["evidenceCutoff"]
    child = _child_for_key(db, run.site_id, asset.id, int(profile.revision or 1), cutoff)
    created = False
    if child is None:
        child = AnalysisChild(
            site_id=run.site_id,
            line_id=asset.line_id,
            origin_run_id=run.id,
            asset_id=asset.id,
            profile_revision=int(profile.revision or 1),
            evidence_cutoff=cutoff,
            planner_version=PLANNER_VERSION,
            status="queued",
            checkpoint_json={"connectionId": described["connectionId"]},
            updated_at=utcnow(),
        )
        db.add(child)
        db.flush()
        created = True
        _link(db, run, child, reused=False)
        return child, created
    reused = child.origin_run_id != run.id and child.status in TERMINAL
    if requeue and child.status in ("failed", "cancelled"):
        child.status = "queued"
        child.reason = None
        child.updated_at = utcnow()
        reused = False
    elif child.status == "waiting_baseline" and cutoff != BASELINE_PENDING:
        child.status = "queued"
        child.updated_at = utcnow()
    _link(db, run, child, reused=reused or child.status in TERMINAL and child.origin_run_id != run.id)
    return child, created


def _new_run(db: Session, *, site_id: str, line_id: str, connection_id: str | None, requested_by: str) -> AnalysisRun:
    run = AnalysisRun(
        site_id=site_id,
        line_id=line_id,
        connection_id=connection_id,
        status="queued",
        requested_by=requested_by,
        planner_version=PLANNER_VERSION,
        cancel_requested=0,
        cost_units=0,
        checkpoint_json={"step": 0, "providerCalls": 0},
        updated_at=utcnow(),
    )
    db.add(run)
    db.flush()
    _enqueue(
        db,
        site_id=site_id,
        line_id=line_id,
        kind="fleet.analyze",
        dedup_key=f"fleet.analyze:{run.id}:0",
        payload={"runId": run.id, "step": 0},
    )
    return run


def _open_run(db: Session, *, site_id: str, line_id: str, connection_id: str | None, requested_by: str) -> AnalysisRun:
    stmt = select(AnalysisRun).where(
        AnalysisRun.site_id == site_id,
        AnalysisRun.line_id == line_id,
        AnalysisRun.status.in_(tuple(OPEN_RUN)),
    )
    if connection_id:
        stmt = stmt.where(AnalysisRun.connection_id == connection_id)
    run = db.scalar(stmt.order_by(AnalysisRun.created_at.desc()))
    if run is not None:
        return run
    return _new_run(db, site_id=site_id, line_id=line_id, connection_id=connection_id, requested_by=requested_by)


def accept_analyze_job(db: Session, job: OpsJob) -> None:
    payload = dict(job.payload or {})
    asset = db.get(Asset, payload.get("assetId"))
    if asset is None or asset.site_id != job.site_id:
        payload["planner"] = PLANNER_VERSION
        payload["skipped"] = "asset"
        job.payload = payload
        return
    profile = db.scalar(select(AssetProfile).where(AssetProfile.site_id == asset.site_id, AssetProfile.asset_id == asset.id))
    if profile is None:
        payload["planner"] = PLANNER_VERSION
        payload["skipped"] = "profile"
        job.payload = payload
        return
    if int(profile.revision or 1) != int(payload.get("profileRevision") or profile.revision or 1):
        payload["planner"] = PLANNER_VERSION
        payload["skipped"] = "stale_profile"
        job.payload = payload
        return
    described = describe_asset(db, asset, profile)
    run = _open_run(
        db,
        site_id=asset.site_id,
        line_id=asset.line_id,
        connection_id=payload.get("connectionId") or described.get("connectionId"),
        requested_by=str(payload.get("requestedBy") or "asset.analyze"),
    )
    _attach_child(db, run, asset, profile, requeue=False)
    payload["planner"] = PLANNER_VERSION
    payload["analysisId"] = run.id
    payload["externalModel"] = False
    job.payload = payload


def release_waiting_baselines(db: Session, connection: Connection) -> int:
    """Move a waiting child to queued once, when the first samples arrive."""
    bindings = list(
        db.scalars(
            select(SignalBinding).where(
                SignalBinding.site_id == connection.site_id,
                SignalBinding.connection_id == connection.id,
                SignalBinding.status == "active",
            )
        )
    )
    asset_ids = sorted({row.asset_id for row in bindings})
    released = 0
    runs: set[str] = set()
    for asset_id in asset_ids:
        asset = db.get(Asset, asset_id)
        profile = db.scalar(
            select(AssetProfile).where(AssetProfile.site_id == connection.site_id, AssetProfile.asset_id == asset_id)
        )
        if asset is None or profile is None:
            continue
        described = describe_asset(db, asset, profile)
        if described["evidenceCutoff"] == BASELINE_PENDING:
            continue
        waiting = list(
            db.scalars(
                select(AnalysisChild).where(
                    AnalysisChild.site_id == connection.site_id,
                    AnalysisChild.asset_id == asset_id,
                    AnalysisChild.profile_revision == int(profile.revision or 1),
                    AnalysisChild.planner_version == PLANNER_VERSION,
                    AnalysisChild.status == "waiting_baseline",
                )
            )
        )
        for child in waiting:
            if child.evidence_cutoff != BASELINE_PENDING and child.evidence_cutoff == described["evidenceCutoff"]:
                continue
            clash = _child_for_key(
                db,
                connection.site_id,
                asset_id,
                int(profile.revision or 1),
                described["evidenceCutoff"],
            )
            if clash is not None and clash.id != child.id:
                child.status = "cancelled"
                child.reason = "Baseline was already planned."
                child.updated_at = utcnow()
                continue
            child.evidence_cutoff = described["evidenceCutoff"]
            child.status = "queued"
            child.reason = None
            child.updated_at = utcnow()
            runs.add(child.origin_run_id)
            released += 1
    for run_id in runs:
        run = db.get(AnalysisRun, run_id)
        if run is None or run.cancel_requested:
            continue
        run.status = "running"
        run.updated_at = utcnow()
        step = int((run.checkpoint_json or {}).get("step") or 0) + 1
        checkpoint = dict(run.checkpoint_json or {})
        checkpoint["step"] = step
        run.checkpoint_json = checkpoint
        _enqueue(
            db,
            site_id=run.site_id,
            line_id=run.line_id,
            kind="fleet.analyze",
            dedup_key=f"fleet.analyze:{run.id}:{step}",
            payload={"runId": run.id, "step": step},
        )
    return released


def _scoped_assets(db: Session, actor: Actor, body: AnalysisIn) -> list[tuple[Asset, AssetProfile]]:
    reject_foreign_site(db, actor, body.siteId)
    stmt = select(AssetProfile).where(AssetProfile.site_id == actor.site_id)
    if actor.line_id:
        stmt = stmt.where(AssetProfile.line_id == actor.line_id)
    elif body.lineId:
        stmt = stmt.where(AssetProfile.line_id == body.lineId)
    if body.connectionId:
        binding_assets = select(SignalBinding.asset_id).where(
            SignalBinding.site_id == actor.site_id,
            SignalBinding.connection_id == body.connectionId,
            SignalBinding.status == "active",
        )
        stmt = stmt.where(AssetProfile.asset_id.in_(binding_assets))
    profiles = list(db.scalars(stmt))
    wanted = set(body.assetIds or [])
    rows = []
    for profile in profiles:
        if wanted and profile.asset_id not in wanted:
            continue
        asset = db.get(Asset, profile.asset_id)
        if asset is None or asset.site_id != actor.site_id:
            continue
        if actor.line_id and asset.line_id != actor.line_id:
            continue
        rows.append((asset, profile))
    return rows


def start_analysis(db: Session, principal: Principal, actor: Actor, body: AnalysisIn) -> dict:
    require_capability(db, principal, actor, CURATE_ROLES, "ops.analysis.denied")
    rows = _scoped_assets(db, actor, body)
    if not rows:
        raise V1Error(422, "validation", "No profiled assets are on this line.")
    if len(rows) > COST_BOUND:
        raise V1Error(422, "validation", "Too many assets for one analysis.")
    line_id = rows[0][0].line_id
    if any(asset.line_id != line_id for asset, _profile in rows):
        raise V1Error(422, "validation", "An analysis stays on one line.")
    connection_id = body.connectionId
    run = _new_run(
        db,
        site_id=actor.site_id,
        line_id=line_id,
        connection_id=connection_id,
        requested_by=actor.user_id,
    )
    for asset, profile in rows:
        _attach_child(db, run, asset, profile, requeue=True)
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="ops.analysis.start",
        resource_id=run.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    return run_document(db, run)


def _run_for_actor(db: Session, actor: Actor, analysis_id: str) -> AnalysisRun:
    run = db.get(AnalysisRun, analysis_id)
    if run is None or run.site_id != actor.site_id or (actor.line_id and run.line_id != actor.line_id):
        unavailable(db, actor)
    return run


def cancel_analysis(db: Session, principal: Principal, actor: Actor, analysis_id: str) -> dict:
    require_capability(db, principal, actor, CURATE_ROLES, "ops.analysis.cancel.denied")
    run = _run_for_actor(db, actor, analysis_id)
    run.cancel_requested = 1
    run.status = "cancelled"
    run.updated_at = utcnow()
    links = list(db.scalars(select(AnalysisLink).where(AnalysisLink.run_id == run.id)))
    for link in links:
        child = db.get(AnalysisChild, link.child_id)
        if child is None:
            continue
        if child.status in ("queued", "running"):
            child.status = "cancelled"
            child.reason = "Cancelled."
            child.updated_at = utcnow()
    jobs = list(
        db.scalars(
            select(OpsJob).where(
                OpsJob.site_id == run.site_id,
                OpsJob.kind == "fleet.analyze",
                OpsJob.status.in_(("queued", "leased")),
            )
        )
    )
    for job in jobs:
        if (job.payload or {}).get("runId") == run.id:
            job.status = "cancelled"
            job.last_error = "cancelled"
            job.lease_until = None
            job.leased_by = None
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="ops.analysis.cancel",
        resource_id=run.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    return run_document(db, run)


def retry_analysis(db: Session, principal: Principal, actor: Actor, analysis_id: str, body: AnalysisRetryIn) -> dict:
    require_capability(db, principal, actor, CURATE_ROLES, "ops.analysis.retry.denied")
    run = _run_for_actor(db, actor, analysis_id)
    wanted = set(body.assetIds or [])
    links = list(db.scalars(select(AnalysisLink).where(AnalysisLink.run_id == run.id)))
    retried = 0
    for link in links:
        child = db.get(AnalysisChild, link.child_id)
        if child is None:
            continue
        if wanted and child.asset_id not in wanted:
            continue
        if child.status not in ("failed", "cancelled"):
            continue
        child.status = "queued"
        child.reason = None
        child.updated_at = utcnow()
        link.reused = 0
        retried += 1
    if retried == 0:
        raise V1Error(422, "validation", "No failed asset is waiting for a retry.")
    run.cancel_requested = 0
    run.status = "running"
    run.updated_at = utcnow()
    step = int((run.checkpoint_json or {}).get("step") or 0) + 1
    checkpoint = dict(run.checkpoint_json or {})
    checkpoint["step"] = step
    run.checkpoint_json = checkpoint
    _enqueue(
        db,
        site_id=run.site_id,
        line_id=run.line_id,
        kind="fleet.analyze",
        dedup_key=f"fleet.analyze:{run.id}:{step}",
        payload={"runId": run.id, "step": step},
    )
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="ops.analysis.retry",
        resource_id=run.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    document = run_document(db, run)
    document["retried"] = retried
    return document


def _store_revision(db: Session, run: AnalysisRun, child: AnalysisChild, proposal: dict, described: dict) -> PipelineRevision:
    pipeline = db.scalar(
        select(Pipeline).where(Pipeline.site_id == run.site_id, Pipeline.asset_id == child.asset_id)
    )
    if pipeline is None:
        pipeline = Pipeline(
            site_id=run.site_id,
            line_id=child.line_id,
            asset_id=child.asset_id,
            activated_revision=None,
        )
        db.add(pipeline)
        db.flush()
    current = db.scalar(
        select(PipelineRevision.revision)
        .where(PipelineRevision.site_id == run.site_id, PipelineRevision.pipeline_id == pipeline.id)
        .order_by(PipelineRevision.revision.desc())
    )
    number = int(current or 0) + 1
    status = proposal["status"] if proposal["status"] in ("draft", "needs_clarification", "blocked") else "needs_clarification"
    body = dict(proposal)
    body["sourceIdentity"] = "simulator" if described.get("demo") else "external_gateway"
    body["demo"] = bool(described.get("demo"))
    body["assetId"] = child.asset_id
    body["profileRevision"] = child.profile_revision
    body["evidenceCutoff"] = child.evidence_cutoff
    row = PipelineRevision(
        site_id=run.site_id,
        pipeline_id=pipeline.id,
        asset_id=child.asset_id,
        revision=number,
        status=status,
        profile_revision=child.profile_revision,
        evidence_cutoff=child.evidence_cutoff,
        planner_version=PLANNER_VERSION,
        author=run.requested_by,
        content_digest=proposal["contentDigest"],
        body_json=body,
    )
    db.add(row)
    db.flush()
    pipeline.head_revision = number
    child.pipeline_id = pipeline.id
    child.revision = number
    child.status = status
    if status == "blocked":
        child.reason = (proposal.get("validationFailures") or [{"message": "Blocked."}])[0].get("message", "Blocked.")
    elif status == "needs_clarification":
        child.reason = (proposal.get("unsupportedRequirements") or proposal.get("questions") or [{"message": "Needs clarification"}])[0]
        if isinstance(child.reason, dict):
            child.reason = child.reason.get("message")
    else:
        child.reason = None
    child.updated_at = utcnow()
    pipeline.activated_revision = None
    return row


def plan_child(db: Session, run: AnalysisRun, child: AnalysisChild) -> str:
    """Plan one child. Returns the resulting status. Does not commit."""
    if run.cancel_requested:
        child.status = "cancelled"
        child.reason = "Cancelled."
        child.updated_at = utcnow()
        return child.status
    if child.status in TERMINAL and child.pipeline_id is not None:
        return child.status
    asset = db.get(Asset, child.asset_id)
    profile = db.scalar(select(AssetProfile).where(AssetProfile.site_id == run.site_id, AssetProfile.asset_id == child.asset_id))
    if asset is None or profile is None or asset.line_id != run.line_id:
        child.status = "failed"
        child.reason = "Asset is outside this analysis."
        child.updated_at = utcnow()
        return child.status
    if int(profile.revision or 1) != int(child.profile_revision):
        child.status = "failed"
        child.reason = "Profile revision changed before planning."
        child.updated_at = utcnow()
        return child.status
    described = describe_asset(db, asset, profile)
    if described["evidenceCutoff"] == BASELINE_PENDING:
        child.status = "waiting_baseline"
        child.reason = "Waiting for a usable baseline sample."
        child.updated_at = utcnow()
        return child.status
    if described["evidenceCutoff"] != child.evidence_cutoff:
        clash = _child_for_key(db, run.site_id, asset.id, child.profile_revision, described["evidenceCutoff"])
        if clash is not None and clash.id != child.id and clash.status in TERMINAL:
            child.status = "cancelled"
            child.reason = "Unchanged evidence was already stored on another cutoff."
            child.pipeline_id = clash.pipeline_id
            child.revision = clash.revision
            child.updated_at = utcnow()
            return child.status
        child.evidence_cutoff = described["evidenceCutoff"]
    if int(run.cost_units or 0) >= COST_BOUND:
        child.status = "blocked"
        child.reason = "Cost bound reached before this asset was planned."
        child.updated_at = utcnow()
        return child.status
    run.cost_units = int(run.cost_units or 0) + 1
    report = observation_report(described["signals"], cadence_s=int(described["cadenceS"]))
    described["observation"] = report
    proposal = plan(described)
    _store_revision(db, run, child, proposal, described)
    checkpoint = dict(run.checkpoint_json or {})
    if proposal.get("provider", {}).get("enabled"):
        checkpoint["providerCalls"] = int(checkpoint.get("providerCalls") or 0) + int(proposal["provider"].get("attempts") or 0)
    checkpoint["lastAssetId"] = child.asset_id
    run.checkpoint_json = checkpoint
    run.updated_at = utcnow()
    return child.status


def _children_for_run(db: Session, run: AnalysisRun) -> list[AnalysisChild]:
    links = list(db.scalars(select(AnalysisLink).where(AnalysisLink.run_id == run.id)))
    rows = []
    for link in links:
        child = db.get(AnalysisChild, link.child_id)
        if child is not None:
            rows.append(child)
    rows.sort(key=lambda item: (item.asset_id, item.created_at))
    return rows


def process_run(db: Session, run_id: str) -> str:
    run = db.get(AnalysisRun, run_id)
    if run is None:
        return "missing"
    if run.cancel_requested or run.status == "cancelled":
        for child in _children_for_run(db, run):
            if child.status in ("queued", "running"):
                child.status = "cancelled"
                child.reason = "Cancelled."
                child.updated_at = utcnow()
        run.status = "cancelled"
        run.updated_at = utcnow()
        return "cancelled"
    run.status = "running"
    run.updated_at = utcnow()
    pending = [child for child in _children_for_run(db, run) if child.status == "queued"]
    for child in pending[:SLICE]:
        if run.cancel_requested:
            break
        nested = db.begin_nested()
        try:
            child.status = "running"
            child.updated_at = utcnow()
            db.flush()
            plan_child(db, run, child)
            nested.commit()
        except Exception as exc:
            nested.rollback()
            failed = db.get(AnalysisChild, child.id)
            if failed is not None and failed.status not in TERMINAL:
                failed.status = "failed"
                failed.reason = (str(exc) or "failed")[:240]
                failed.updated_at = utcnow()
            db.flush()
    remaining = [child for child in _children_for_run(db, run) if child.status == "queued"]
    if remaining and not run.cancel_requested:
        step = int((run.checkpoint_json or {}).get("step") or 0) + 1
        checkpoint = dict(run.checkpoint_json or {})
        checkpoint["step"] = step
        run.checkpoint_json = checkpoint
        _enqueue(
            db,
            site_id=run.site_id,
            line_id=run.line_id,
            kind="fleet.analyze",
            dedup_key=f"fleet.analyze:{run.id}:{step}",
            payload={"runId": run.id, "step": step},
        )
        run.status = "running"
        return "running"
    statuses = [child.status for child in _children_for_run(db, run)]
    if any(status == "failed" for status in statuses):
        run.status = "partial"
    elif statuses and all(status == "cancelled" for status in statuses):
        run.status = "cancelled"
    else:
        run.status = "completed"
    run.updated_at = utcnow()
    return run.status


def handle_fleet(db: Session, job: OpsJob) -> None:
    payload = dict(job.payload or {})
    process_run(db, str(payload.get("runId") or ""))
    payload["planner"] = PLANNER_VERSION
    payload["externalModel"] = False
    job.payload = payload


def handle_asset_plan(db: Session, job: OpsJob) -> None:
    """Single-asset entry. Fleet slices are preferred; this isolates a retry."""
    payload = dict(job.payload or {})
    child = db.get(AnalysisChild, payload.get("childId"))
    if child is None or child.site_id != job.site_id:
        payload["skipped"] = "child"
        job.payload = payload
        return
    run = db.get(AnalysisRun, child.origin_run_id)
    if run is None:
        payload["skipped"] = "run"
        job.payload = payload
        return
    if child.status == "queued":
        plan_child(db, run, child)
    payload["planner"] = PLANNER_VERSION
    payload["status"] = child.status
    job.payload = payload


def _child_document(db: Session, run: AnalysisRun, child: AnalysisChild) -> dict:
    link = db.scalar(select(AnalysisLink).where(AnalysisLink.run_id == run.id, AnalysisLink.child_id == child.id))
    proposal = None
    if child.pipeline_id and child.revision:
        revision = db.scalar(
            select(PipelineRevision).where(
                PipelineRevision.site_id == run.site_id,
                PipelineRevision.pipeline_id == child.pipeline_id,
                PipelineRevision.revision == child.revision,
            )
        )
        if revision is not None and isinstance(revision.body_json, dict):
            proposal = revision.body_json
    failures = list((proposal or {}).get("validationFailures") or [])
    if child.status == "blocked" and child.reason and not failures:
        failures.append({"code": "blocked", "message": child.reason})
    return {
        "childId": child.id,
        "assetId": child.asset_id,
        "profileRevision": child.profile_revision,
        "evidenceCutoff": child.evidence_cutoff,
        "plannerVersion": child.planner_version,
        "status": child.status,
        "reason": child.reason,
        "reused": bool(link and link.reused),
        "pipelineId": child.pipeline_id,
        "revision": child.revision,
        "blockedActions": list((proposal or {}).get("blockedActions") or (list(BLOCKED_ACTIONS) if child.status in TERMINAL else [])),
        "validationFailures": failures,
        "questions": list((proposal or {}).get("questions") or []),
        "nextSteps": list((proposal or {}).get("nextSteps") or []),
    }


def run_document(db: Session, run: AnalysisRun) -> dict:
    children = [_child_document(db, run, child) for child in _children_for_run(db, run)]
    counts: dict[str, int] = {}
    for item in children:
        counts[item["status"]] = counts.get(item["status"], 0) + 1
    blocked = [item for item in children if item["status"] in ("blocked", "failed", "waiting_baseline", "cancelled", "needs_clarification")]
    return {
        "analysisId": run.id,
        "lineId": run.line_id,
        "connectionId": run.connection_id,
        "status": run.status,
        "cancelRequested": bool(run.cancel_requested),
        "plannerVersion": run.planner_version,
        "plannerLabel": f"Deterministic planner {PLANNER_VERSION}",
        "externalModel": False,
        "activated": False,
        "counts": counts,
        "blocked": [{"assetId": item["assetId"], "status": item["status"], "reason": item["reason"]} for item in blocked],
        "assets": children,
        "cost": {"units": int(run.cost_units or 0), "bound": COST_BOUND, "concurrency": SLICE},
        "checkpoint": {"step": int((run.checkpoint_json or {}).get("step") or 0)},
        "provenance": provenance("v1.analysis_runs"),
    }


def get_analysis(db: Session, actor: Actor, analysis_id: str) -> dict:
    run = _run_for_actor(db, actor, analysis_id)
    return run_document(db, run)


def list_pipelines(db: Session, actor: Actor, *, asset_id: str | None) -> dict:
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
        items.append(
            {
                "pipelineId": pipeline.id,
                "assetId": pipeline.asset_id,
                "assetCode": asset.code if asset is not None else None,
                "lineId": pipeline.line_id,
                "revision": None if revision is None else revision.revision,
                "status": None if revision is None else revision.status,
                "plannerLabel": body.get("plannerLabel"),
                "reason": (body.get("unsupportedRequirements") or body.get("validationFailures") or [{}])[0].get("message")
                if body
                else None,
                "demo": bool(body.get("demo")),
                "sourceIdentity": body.get("sourceIdentity"),
                "activated": False,
                "activatedRevision": pipeline.activated_revision,
            }
        )
    return {"items": items, "activated": False, "provenance": provenance("v1.pipelines")}


def get_revision(db: Session, actor: Actor, pipeline_id: str, revision: int) -> dict:
    pipeline = db.get(Pipeline, pipeline_id)
    if pipeline is None or pipeline.site_id != actor.site_id or (actor.line_id and pipeline.line_id != actor.line_id):
        unavailable(db, actor)
    row = db.scalar(
        select(PipelineRevision).where(
            PipelineRevision.site_id == actor.site_id,
            PipelineRevision.pipeline_id == pipeline.id,
            PipelineRevision.revision == revision,
        )
    )
    if row is None:
        unavailable(db, actor)
    body = dict(row.body_json or {})
    # Notes are not part of the stored proposal. Drop any accidental echo.
    body.pop("notes", None)
    return {
        "pipelineId": pipeline.id,
        "revision": row.revision,
        "assetId": row.asset_id,
        "status": row.status,
        "profileRevision": row.profile_revision,
        "evidenceCutoff": row.evidence_cutoff,
        "plannerVersion": row.planner_version,
        "author": row.author,
        "contentDigest": row.content_digest,
        "activated": False,
        "activatedRevision": pipeline.activated_revision,
        "inputs": body.get("inputs") or [],
        "nodes": body.get("nodes") or [],
        "edges": body.get("edges") or [],
        "parameters": body.get("parameters") or {},
        "ruleCandidates": body.get("ruleCandidates") or [],
        "explanations": body.get("explanations") or [],
        "unsupportedRequirements": body.get("unsupportedRequirements") or [],
        "validationFailures": body.get("validationFailures") or [],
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
        "provenance": provenance("v1.pipeline_revisions"),
    }
