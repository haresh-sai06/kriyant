"""Replay, independent approval, and atomic activation.

Evaluation uses the in-memory clock. Approval writes Limit, Agent, Version,
and RuleState only after compare-and-swap. A failed approval commits nothing,
so an already active version keeps running. Replay writes the replay row only.
"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation

from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app.v1.auth import Principal
from app.v1.errors import V1Error
from app.v1.ops.compile import compile_revision
from app.v1.ops.evaluate import COMPILER_VERSION, NATIVE_ACTIONS, evaluate_series
from app.v1.ops.models import (
    AssetProfile,
    Connection,
    OpsDeployment,
    OpsLimitReview,
    OpsReplay,
    OpsReviewDecision,
    Pipeline,
    PipelineRevision,
    SignalBinding,
)
from app.v1.ops.service import CURATE_ROLES, REVIEW_ROLES, provenance, require_capability
from app.v1.store import (
    Actor,
    Agent,
    Incident,
    Limit,
    Membership,
    RuleState,
    Sample,
    Signal,
    Version,
    as_utc,
    iso_z,
    new_id,
    record_audit,
    utcnow,
)

from app.v1.ops.schema import (
    ApproveReviewIn,
    DisableIn,
    LimitDecisionIn,
    LimitReviewIn,
    ReplayRequestIn,
    ReviewRejectIn,
    RollbackIn,
    SubmitReviewIn,
)


def _pipeline(db: Session, actor: Actor, pipeline_id: str) -> Pipeline:
    row = db.get(Pipeline, pipeline_id)
    if row is None or row.site_id != actor.site_id:
        raise V1Error(404, "forbidden", "Action is not permitted.")
    if actor.line_id and row.line_id != actor.line_id:
        raise V1Error(403, "forbidden", "Action is not permitted.")
    return row


def _revision(db: Session, actor: Actor, pipeline: Pipeline, revision: int) -> PipelineRevision:
    row = db.scalar(
        select(PipelineRevision).where(
            PipelineRevision.site_id == actor.site_id,
            PipelineRevision.pipeline_id == pipeline.id,
            PipelineRevision.revision == revision,
        )
    )
    if row is None:
        raise V1Error(404, "forbidden", "Action is not permitted.")
    return row


def _membership(db: Session, site_id: str, user_id: str, line_id: str) -> Membership | None:
    return db.scalar(
        select(Membership).where(
            Membership.site_id == site_id,
            Membership.user_id == user_id,
            Membership.line_id == line_id,
            Membership.active.is_(True),
        )
    )


def _audit(db: Session, actor: Actor, action: str, resource_id: str, result: str) -> None:
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action=action,
        resource_id=resource_id,
        result=result,
        trace_id=actor.trace_id,
    )


def _plan_digest(plan: dict) -> str:
    payload = {
        "compilerVersion": plan.get("compilerVersion"),
        "contentDigest": plan.get("contentDigest"),
        "profileRevision": plan.get("profileRevision"),
        "targets": plan.get("targets"),
        "deferred": plan.get("deferred"),
    }
    encoded = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _demo(db: Session, binding: SignalBinding | None) -> bool:
    if binding is None:
        return False
    connection = db.get(Connection, binding.connection_id)
    return connection is not None and connection.kind == "simulator"


def _decimal(raw: str) -> Decimal:
    try:
        number = Decimal(raw)
    except (InvalidOperation, ValueError) as exc:
        raise V1Error(422, "validation", "The limit value must be a finite number.") from exc
    if not number.is_finite():
        raise V1Error(422, "validation", "The limit value must be a finite number.")
    return number.quantize(Decimal("0.0001"))


def create_limit_review(db: Session, principal: Principal, actor: Actor, body: LimitReviewIn) -> dict:
    require_capability(db, principal, actor, CURATE_ROLES, "ops.limit.review.denied")
    signal = db.get(Signal, body.signalId)
    if signal is None or signal.site_id != actor.site_id:
        raise V1Error(404, "forbidden", "Action is not permitted.")
    from app.v1.store import Asset

    asset = db.get(Asset, signal.asset_id)
    if asset is None or (actor.line_id and asset.line_id != actor.line_id):
        raise V1Error(403, "forbidden", "Action is not permitted.")
    if body.unit != signal.unit:
        raise V1Error(422, "validation", f"The unit must match the signal unit {signal.unit}.")
    binding = db.scalar(
        select(SignalBinding).where(
            SignalBinding.site_id == actor.site_id,
            SignalBinding.signal_id == signal.id,
            SignalBinding.status == "active",
        )
    )
    demo = _demo(db, binding)
    number = int(
        db.scalar(
            select(func.coalesce(func.max(OpsLimitReview.revision), 0)).where(
                OpsLimitReview.site_id == actor.site_id,
                OpsLimitReview.signal_id == signal.id,
            )
        )
        or 0
    ) + 1
    row = OpsLimitReview(
        id=new_id(),
        site_id=actor.site_id,
        line_id=asset.line_id,
        signal_id=signal.id,
        asset_id=asset.id,
        revision=number,
        value=_decimal(body.value),
        unit=body.unit,
        citation=body.citation.strip(),
        duration_s=body.durationS,
        proposer_id=actor.user_id,
        status="pending",
        demo_reference=1 if demo else 0,
    )
    db.add(row)
    _audit(db, actor, "ops.limit.review", row.id, "recorded")
    db.flush()
    return _limit_document(row, signal)


def decide_limit(db: Session, principal: Principal, actor: Actor, review_id: str, body: LimitDecisionIn) -> dict:
    require_capability(db, principal, actor, REVIEW_ROLES, "ops.limit.decide.denied")
    row = db.get(OpsLimitReview, review_id)
    if row is None or row.site_id != actor.site_id:
        raise V1Error(404, "forbidden", "Action is not permitted.")
    if actor.line_id and row.line_id != actor.line_id:
        raise V1Error(403, "forbidden", "Action is not permitted.")
    proposer = _membership(db, actor.site_id, row.proposer_id, row.line_id)
    reviewer = _membership(db, actor.site_id, actor.user_id, row.line_id)
    if proposer is None or reviewer is None or reviewer.role not in REVIEW_ROLES:
        _audit(db, actor, "ops.limit.decide", review_id, "denied")
        raise V1Error(403, "forbidden", "Both the proposer and the reviewer need an active membership on this line.")
    if actor.user_id == row.proposer_id:
        _audit(db, actor, "ops.limit.decide", review_id, "denied")
        raise V1Error(403, "forbidden", "The reviewer must be a different person from the proposer.")
    if row.status != "pending":
        raise V1Error(409, "conflict", "This limit review is already decided.")
    signal = db.get(Signal, row.signal_id)
    if signal is None or signal.unit != row.unit:
        raise V1Error(409, "conflict", "The signal unit changed. Submit a new limit review.")
    row.status = "approved" if body.decision == "approve" else "rejected"
    row.reviewer_id = actor.user_id
    row.reason = body.reason.strip()
    if body.decision == "approve":
        current = int(
            db.scalar(select(func.coalesce(func.max(Limit.revision), 0)).where(Limit.site_id == actor.site_id, Limit.signal_id == signal.id))
            or 0
        )
        limit = Limit(
            id=new_id(),
            site_id=actor.site_id,
            signal_id=signal.id,
            code=f"OPS-{signal.code[:24]}-{current + 1}"[:64],
            revision=current + 1,
            value=row.value,
            approved_by=actor.user_id,
        )
        db.add(limit)
        db.flush()
        row.limit_id = limit.id
    _audit(db, actor, "ops.limit.decide", row.id, row.status)
    db.flush()
    return _limit_document(row, signal)


def _limit_document(row: OpsLimitReview, signal: Signal | None) -> dict:
    return {
        "limitReviewId": row.id,
        "signalId": row.signal_id,
        "signalCode": None if signal is None else signal.code,
        "assetId": row.asset_id,
        "revision": row.revision,
        "value": format(row.value, "f"),
        "unit": row.unit,
        "citation": row.citation,
        "durationS": row.duration_s,
        "status": row.status,
        "proposerId": row.proposer_id,
        "reviewerId": row.reviewer_id,
        "limitId": row.limit_id,
        "demoReference": bool(row.demo_reference),
        "notice": "Demo reference from the simulator. This is not a plant limit." if row.demo_reference else None,
        "provenance": provenance("v1.ops.limit_reviews"),
    }


def _require_plan(db: Session, actor: Actor, row: PipelineRevision) -> dict:
    if row.status == "rejected":
        raise V1Error(409, "conflict", "This revision was rejected.")
    plan = compile_revision(db, actor, row)
    if not plan["acceptable"]:
        raise V1Error(422, "validation", plan["errors"][0]["message"], details={"fieldErrors": plan["errors"]})
    plan["planDigest"] = _plan_digest(plan)
    return plan


def _samples_for(db: Session, actor: Actor, signal_id: str, body: ReplayRequestIn) -> tuple[list[dict], str]:
    if body.source == "fixture":
        rows = []
        for index, sample in enumerate(body.samples):
            rows.append(
                {
                    "id": f"fixture-{index}",
                    "observedAt": sample.observedAt,
                    "value": sample.value,
                    "quality": sample.quality,
                    "mode": sample.mode,
                    "unit": sample.unit,
                    "origin": "replay",
                }
            )
        return rows, "Labeled fixture. These points are not live samples."
    if body.from_ is None or body.to is None:
        raise V1Error(422, "validation", "Historical replay needs a from and to window.")
    start = as_utc(body.from_)
    end = as_utc(body.to)
    if end < start or end - start > timedelta(days=7):
        raise V1Error(422, "validation", "The replay window must be at most 7 days.")
    stored = db.scalars(
        select(Sample)
        .where(
            Sample.site_id == actor.site_id,
            Sample.signal_id == signal_id,
            Sample.observed_at >= start,
            Sample.observed_at <= end,
        )
        .order_by(Sample.observed_at.asc(), Sample.id.asc())
    )
    from app.v1.ops.models import SampleExtension

    extensions = {
        item.sample_id: item
        for item in db.scalars(
            select(SampleExtension).where(SampleExtension.site_id == actor.site_id, SampleExtension.signal_id == signal_id)
        )
    }
    rows = []
    for sample in stored:
        extension = extensions.get(sample.id)
        if extension is not None and extension.origin == "replay":
            continue
        rows.append(
            {
                "id": sample.id,
                "observedAt": as_utc(sample.observed_at),
                "value": sample.value,
                "quality": sample.quality,
                "mode": None if extension is None else extension.mode,
                "unit": None if extension is None else extension.original_unit,
                "origin": "live",
            }
        )
    return rows, "Historical samples for this signal. Replay does not write them."


def replay_revision(db: Session, principal: Principal, actor: Actor, pipeline_id: str, revision: int, body: ReplayRequestIn) -> dict:
    require_capability(db, principal, actor, CURATE_ROLES, "ops.replay.denied")
    pipeline = _pipeline(db, actor, pipeline_id)
    row = _revision(db, actor, pipeline, revision)
    plan = _require_plan(db, actor, row)
    target = plan["targets"][0]
    if body.limitReviewId and plan.get("kind") != "advisory":
        review = db.get(OpsLimitReview, body.limitReviewId)
        if review is None or review.site_id != actor.site_id or review.limit_id != target["limitId"] or review.status != "approved":
            raise V1Error(409, "conflict", "The limit review does not match the approved limit on this draft.")
        if int(review.duration_s) != int(target["durationS"]):
            raise V1Error(409, "conflict", "The draft duration does not match the approved limit review.")
    limit = None if not target.get("limitId") else db.get(Limit, target["limitId"])
    if target.get("limitId") and (limit is None or limit.revision != target["limitRevision"]):
        raise V1Error(409, "conflict", "The approved limit changed. Replay the draft again.")
    samples, label = _samples_for(db, actor, target["signalId"], body)
    before = _side_effect_counts(db, actor.site_id)
    if plan.get("kind") == "advisory":
        if limit is None:
            raise V1Error(422, "validation", "Needs limit review")
        result = _advisory_replay(target, samples, limit)
    else:
        result = evaluate_series(samples, Decimal(limit.value), int(target["durationS"]))
        result["comparison"] = _compare_active(db, actor, target, samples)
    result["inputLabel"] = label
    result["source"] = body.source
    after = _side_effect_counts(db, actor.site_id)
    if before != after:
        raise V1Error(500, "conflict", "Replay touched live state.")
    stored = OpsReplay(
        id=new_id(),
        site_id=actor.site_id,
        pipeline_id=pipeline.id,
        revision=row.revision,
        content_digest=row.content_digest,
        plan_digest=plan["planDigest"],
        compiler_version=COMPILER_VERSION,
        mapping_revision=int(target["bindingRevision"]),
        limit_id=limit.id if limit is not None else target["limitId"],
        limit_revision=0 if limit is None else limit.revision,
        source=body.source,
        result_json=result,
        created_by=actor.user_id,
    )
    db.add(stored)
    _audit(db, actor, "ops.replay", stored.id, "recorded")
    db.flush()
    return _replay_document(stored, result)


def _advisory_replay(target: dict, samples: list[dict], limit: Limit) -> dict:
    from worker.advisory import evaluate_readings

    as_of = max(sample["observedAt"] for sample in samples) if samples else None
    if as_of is None:
        evaluated = {
            "deviation": {"reason": "invalid_data", "message": "The latest sample is not a finite good reading.", "opensTicket": False},
            "trend": {"reason": "invalid_data", "message": "The latest sample is not a finite good reading.", "estimateS": None},
            "stale": False,
            "excluded": 0,
        }
    else:
        evaluated = evaluate_readings(
            [{**sample, "origin": "replay", "liveFeed": False, "unit": sample.get("unit") or target["unit"]} for sample in samples],
            mode=str(target.get("mode") or "production"),
            unit=str(target["unit"]),
            limit=float(limit.value),
            as_of=as_utc(as_of),
            now=as_utc(as_of),
            stale_after_s=10**9,
            want_cycle="cycle_aggregation" in (target.get("blocks") or []),
            markers=None,
        )
    trend = evaluated["trend"]
    return {
        "advisory": True,
        "liveMutations": False,
        "opensTicket": False,
        "demoNotice": target.get("demoNotice"),
        "configVersion": target.get("configVersion"),
        "modelRevision": "advisory-demo-1",
        "mode": target.get("mode"),
        "deviation": _public_numbers(evaluated["deviation"]),
        "trend": _public_numbers(trend),
        "estimateS": trend.get("estimateS"),
        "reason": trend.get("reason"),
        "message": trend.get("message"),
        "fitR2": trend.get("fitR2"),
        "fitR2Meaning": "Coefficient of determination for this line. Not a confidence score.",
        "samplesRead": len(samples),
        "samplesExcluded": evaluated.get("excluded"),
        "samplesExcludedCount": evaluated.get("excluded"),
        "wouldOpen": [],
        "notice": "Advisory replay does not write samples, incidents, or tickets. An empty would-open list is not proof.",
        "comparison": {"activeVersionId": None, "reason": "Advisory replay does not compare excursion openings."},
        "inputWindow": {"from": None if as_of is None else iso_z(min(sample["observedAt"] for sample in samples)), "to": None if as_of is None else iso_z(as_of)},
    }


def _public_numbers(value):
    if isinstance(value, datetime):
        return iso_z(value)
    if isinstance(value, Decimal):
        return format(value, "f")
    if isinstance(value, dict):
        return {str(key): _public_numbers(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_public_numbers(item) for item in value]
    return value


def _compare_active(db: Session, actor: Actor, target: dict, samples: list[dict]) -> dict:
    active = db.execute(
        select(Version, Limit)
        .join(Agent, Agent.id == Version.agent_id)
        .join(Limit, Limit.id == Version.limit_id)
        .where(
            Version.site_id == actor.site_id,
            Version.status == "active",
            Agent.status == "active",
            Agent.active_version_id == Version.id,
            Limit.signal_id == target["signalId"],
        )
    ).first()
    if active is None:
        return {"activeVersionId": None, "reason": "No active version for this signal."}
    version, limit = active
    other = evaluate_series(samples, Decimal(limit.value), int(version.duration_s))
    return {
        "activeVersionId": version.id,
        "durationS": version.duration_s,
        "threshold": format(limit.value, "f"),
        "wouldOpen": other["wouldOpen"],
        "sameWouldOpenCount": len(other["wouldOpen"]),
    }


def _side_effect_counts(db: Session, site_id: str) -> dict:
    from app.v1.store import Outbox

    return {
        "incidents": db.scalar(select(func.count()).select_from(Incident).where(Incident.site_id == site_id)) or 0,
        "outbox": db.scalar(select(func.count()).select_from(Outbox).where(Outbox.site_id == site_id)) or 0,
        "samples": db.scalar(select(func.count()).select_from(Sample).where(Sample.site_id == site_id)) or 0,
        "rules": db.scalar(select(func.count()).select_from(RuleState).where(RuleState.site_id == site_id)) or 0,
    }


def get_replay(db: Session, actor: Actor, replay_id: str) -> dict:
    row = db.get(OpsReplay, replay_id)
    if row is None or row.site_id != actor.site_id:
        raise V1Error(404, "forbidden", "Action is not permitted.")
    _pipeline(db, actor, row.pipeline_id)
    return _replay_document(row, dict(row.result_json or {}))


def _replay_document(row: OpsReplay, result: dict) -> dict:
    return {
        "replayId": row.id,
        "pipelineId": row.pipeline_id,
        "revision": row.revision,
        "contentDigest": row.content_digest,
        "planDigest": row.plan_digest,
        "compilerVersion": row.compiler_version,
        "mappingRevision": row.mapping_revision,
        "limitId": row.limit_id,
        "limitRevision": row.limit_revision,
        "source": row.source,
        "inputLabel": result.get("inputLabel"),
        "inputWindow": result.get("inputWindow"),
        "samplesRead": result.get("samplesRead"),
        "samplesExcluded": result.get("samplesExcluded"),
        "samplesExcludedCount": result.get("samplesExcludedCount"),
        "timeAboveThresholdS": result.get("timeAboveThresholdS"),
        "resets": result.get("resets"),
        "wouldOpen": result.get("wouldOpen"),
        "comparison": result.get("comparison"),
        "timeline": result.get("timeline"),
        "notice": result.get("notice"),
        "advisory": result.get("advisory"),
        "deviation": result.get("deviation"),
        "trend": result.get("trend"),
        "estimateS": result.get("estimateS"),
        "reason": result.get("reason"),
        "message": result.get("message"),
        "fitR2": result.get("fitR2"),
        "fitR2Meaning": result.get("fitR2Meaning"),
        "noActivationIsNotProof": True,
        "virtualClock": True,
        "liveMutations": False,
        "provenance": provenance("v1.ops.replays"),
    }


def _latest_decision(db: Session, pipeline_id: str, revision: int) -> OpsReviewDecision | None:
    return db.scalar(
        select(OpsReviewDecision)
        .where(OpsReviewDecision.pipeline_id == pipeline_id, OpsReviewDecision.revision == revision)
        .order_by(OpsReviewDecision.created_at.desc())
    )


def submit_revision(db: Session, principal: Principal, actor: Actor, pipeline_id: str, revision: int, body: SubmitReviewIn) -> dict:
    require_capability(db, principal, actor, CURATE_ROLES, "ops.review.submit.denied")
    pipeline = _pipeline(db, actor, pipeline_id)
    if pipeline.head_revision != body.expectedRevision or revision != pipeline.head_revision:
        raise V1Error(409, "stale_revision", "This draft is not the head revision.")
    row = _revision(db, actor, pipeline, revision)
    plan = _require_plan(db, actor, row)
    replay = _matching_replay(db, actor, row, plan, body.replayId)
    author = _membership(db, actor.site_id, row.author, pipeline.line_id)
    if author is None:
        raise V1Error(403, "forbidden", "The author no longer has a membership on this line.")
    decision = OpsReviewDecision(
        id=new_id(),
        site_id=actor.site_id,
        pipeline_id=pipeline.id,
        revision=revision,
        content_digest=row.content_digest,
        plan_digest=plan["planDigest"],
        replay_id=replay.id,
        decision="submit",
        actor_id=actor.user_id,
        reason=body.reason.strip(),
        compiler_version=COMPILER_VERSION,
        mapping_revision=int(plan["targets"][0]["bindingRevision"]),
        limit_revision=int(plan["targets"][0]["limitRevision"]),
    )
    db.add(decision)
    _audit(db, actor, "ops.review.submit", decision.id, "recorded")
    db.flush()
    return {"submissionId": decision.id, "status": "submitted", "replayId": replay.id, "provenance": provenance("v1.ops.reviews")}


def _matching_replay(db: Session, actor: Actor, row: PipelineRevision, plan: dict, replay_id: str) -> OpsReplay:
    replay = db.get(OpsReplay, replay_id)
    if replay is None or replay.site_id != actor.site_id:
        raise V1Error(404, "forbidden", "Action is not permitted.")
    if replay.pipeline_id != row.pipeline_id or replay.revision != row.revision:
        raise V1Error(409, "conflict", "The replay is for a different revision.")
    if replay.content_digest != row.content_digest or replay.plan_digest != plan["planDigest"]:
        raise V1Error(409, "stale_revision", "A substantive edit invalidated this replay.")
    if replay.compiler_version != COMPILER_VERSION:
        raise V1Error(409, "conflict", "The compiler version changed. Replay the draft again.")
    return replay


def _guard_reviewer(db: Session, actor: Actor, pipeline: Pipeline, row: PipelineRevision) -> None:
    author = _membership(db, actor.site_id, row.author, pipeline.line_id)
    reviewer = _membership(db, actor.site_id, actor.user_id, pipeline.line_id)
    if author is None or reviewer is None or reviewer.role not in REVIEW_ROLES:
        _audit(db, actor, "ops.review.decide", row.id, "denied")
        raise V1Error(403, "forbidden", "Both the author and the reviewer need an active membership on this line.")
    if actor.user_id == row.author:
        _audit(db, actor, "ops.review.decide", row.id, "denied")
        raise V1Error(403, "forbidden", "The reviewer must be a different person from the author.")


def reject_review(db: Session, principal: Principal, actor: Actor, pipeline_id: str, revision: int, body: ReviewRejectIn) -> dict:
    require_capability(db, principal, actor, REVIEW_ROLES, "ops.review.reject.denied")
    pipeline = _pipeline(db, actor, pipeline_id)
    if body.expectedRevision != pipeline.head_revision or revision != pipeline.head_revision:
        raise V1Error(409, "stale_revision", "This draft is not the head revision.")
    row = _revision(db, actor, pipeline, revision)
    _guard_reviewer(db, actor, pipeline, row)
    plan = _require_plan(db, actor, row)
    replay = _matching_replay(db, actor, row, plan, body.replayId)
    decision = OpsReviewDecision(
        id=new_id(),
        site_id=actor.site_id,
        pipeline_id=pipeline.id,
        revision=revision,
        content_digest=row.content_digest,
        plan_digest=plan["planDigest"],
        replay_id=replay.id,
        decision="reject",
        actor_id=actor.user_id,
        reason=body.reason.strip(),
        compiler_version=COMPILER_VERSION,
        mapping_revision=int(plan["targets"][0]["bindingRevision"]),
        limit_revision=int(plan["targets"][0]["limitRevision"]),
    )
    db.add(decision)
    _audit(db, actor, "ops.review.reject", decision.id, "rejected")
    db.flush()
    return {
        "reviewId": decision.id,
        "status": "rejected",
        "activated": False,
        "monitoringUnchanged": True,
        "provenance": provenance("v1.ops.reviews"),
    }


def _cas(db: Session, pipeline: Pipeline, expected: int) -> None:
    result = db.execute(
        update(Pipeline)
        .where(
            Pipeline.id == pipeline.id,
            Pipeline.site_id == pipeline.site_id,
            Pipeline.activation_cas == expected,
        )
        .values(activation_cas=expected + 1)
    )
    if result.rowcount != 1:
        raise V1Error(409, "stale_revision", "Another approval changed this pipeline. Refresh and try again.")
    db.flush()
    db.expire(pipeline)


def _profile_ok(db: Session, actor: Actor, row: PipelineRevision) -> None:
    profile = db.scalar(
        select(AssetProfile).where(AssetProfile.site_id == actor.site_id, AssetProfile.asset_id == row.asset_id)
    )
    if profile is None or profile.revision != row.profile_revision:
        raise V1Error(409, "conflict", "The machine profile changed. Submit a new draft.")


def approve_revision(db: Session, principal: Principal, actor: Actor, pipeline_id: str, revision: int, body: ApproveReviewIn) -> dict:
    require_capability(db, principal, actor, REVIEW_ROLES, "ops.review.approve.denied")
    advisory = False
    pipeline = _pipeline(db, actor, pipeline_id)
    if pipeline.head_revision != revision or body.expectedRevision != revision:
        raise V1Error(409, "stale_revision", "This draft is not the head revision.")
    row = _revision(db, actor, pipeline, revision)
    plan_peek = compile_revision(db, actor, row)
    advisory = plan_peek.get("kind") == "advisory"
    if not body.confirmDownstream:
        if advisory:
            raise V1Error(
                422,
                "validation",
                "Confirm that activation records an advisory revision. It does not open an incident, enqueue a ticket, or write to a machine.",
            )
        raise V1Error(422, "validation", "Confirm that activation can open an incident and enqueue a mock ERP ticket. It does not write to a machine.")
    _guard_reviewer(db, actor, pipeline, row)
    plan = _require_plan(db, actor, row)
    replay = _matching_replay(db, actor, row, plan, body.replayId)
    submitted = _latest_decision(db, pipeline.id, revision)
    if submitted is None or submitted.decision != "submit" or submitted.content_digest != row.content_digest:
        raise V1Error(409, "conflict", "Submit this exact draft before approval.")
    _profile_ok(db, actor, row)
    target = plan["targets"][0]
    binding = db.get(SignalBinding, target["bindingId"])
    if binding is None or binding.status != "active" or binding.revision != target["bindingRevision"] or binding.unit != target["unit"]:
        raise V1Error(409, "conflict", "The confirmed binding changed. Replay and submit the draft again.")
    limit = db.get(Limit, target["limitId"])
    if limit is None or limit.revision != target["limitRevision"] or limit.signal_id != target["signalId"]:
        raise V1Error(409, "conflict", "The approved limit changed.")
    advisory_plan = plan.get("kind") == "advisory"
    active = None if advisory_plan else _active_deployment(db, actor, pipeline.id)
    if not advisory_plan and active is not None and active.revision == revision and active.status == "active":
        raise V1Error(409, "conflict", "This revision is already active.")
    if advisory_plan:
        current = _active_advisory(db, actor, pipeline.id)
        if current is not None and current.revision == revision and current.status == "active":
            raise V1Error(409, "conflict", "This revision is already active.")
    else:
        _conflict_signal(db, actor, target["signalId"], None if active is None else active.agent_id)
    _cas(db, pipeline, body.expectedCas)
    plan_after = _require_plan(db, actor, row)
    if plan_after["planDigest"] != replay.plan_digest:
        raise V1Error(409, "stale_revision", "The draft changed while it was being approved.")
    if advisory_plan:
        deployment = _persist_advisory(db, actor, pipeline, row, plan_after, limit, binding)
        decision = OpsReviewDecision(
            id=new_id(),
            site_id=actor.site_id,
            pipeline_id=pipeline.id,
            revision=revision,
            content_digest=row.content_digest,
            plan_digest=plan_after["planDigest"],
            replay_id=replay.id,
            decision="approve",
            actor_id=actor.user_id,
            reason=body.reason.strip(),
            compiler_version=COMPILER_VERSION,
            mapping_revision=int(target["bindingRevision"]),
            limit_revision=int(target["limitRevision"]),
        )
        db.add(decision)
        pipeline.activated_revision = revision
        _audit(db, actor, "ops.review.approve", deployment.id, "activated")
        db.flush()
        return _advisory_document(deployment)
    deployment = _persist_activation(db, actor, pipeline, row, plan_after, limit, binding, active)
    decision = OpsReviewDecision(
        id=new_id(),
        site_id=actor.site_id,
        pipeline_id=pipeline.id,
        revision=revision,
        content_digest=row.content_digest,
        plan_digest=plan_after["planDigest"],
        replay_id=replay.id,
        decision="approve",
        actor_id=actor.user_id,
        reason=body.reason.strip(),
        compiler_version=COMPILER_VERSION,
        mapping_revision=int(target["bindingRevision"]),
        limit_revision=int(target["limitRevision"]),
    )
    db.add(decision)
    pipeline.activated_revision = revision
    _audit(db, actor, "ops.review.approve", deployment.id, "activated")
    db.flush()
    return _deployment_document(db, deployment, confirmed=True)


def _active_advisory(db: Session, actor: Actor, pipeline_id: str):
    from app.v1.ops.models import OpsAdvisoryDeployment

    return db.scalar(
        select(OpsAdvisoryDeployment).where(
            OpsAdvisoryDeployment.site_id == actor.site_id,
            OpsAdvisoryDeployment.pipeline_id == pipeline_id,
            OpsAdvisoryDeployment.status == "active",
        )
    )


def _persist_advisory(db, actor, pipeline, row, plan, limit, binding):
    from app.v1.ops.models import OpsAdvisoryDeployment
    from worker.advisory import enqueue

    target = plan["targets"][0]
    previous = _active_advisory(db, actor, pipeline.id)
    if previous is not None:
        previous.status = "superseded"
        db.flush()
    deployment = OpsAdvisoryDeployment(
        id=new_id(),
        site_id=actor.site_id,
        line_id=pipeline.line_id,
        pipeline_id=pipeline.id,
        asset_id=pipeline.asset_id,
        signal_id=target["signalId"],
        cycle_signal_id=target.get("cycleSignalId") or None,
        binding_id=binding.id,
        limit_id=limit.id,
        revision=row.revision,
        content_digest=row.content_digest,
        mapping_revision=int(target["bindingRevision"]),
        profile_revision=row.profile_revision,
        mode=str(target.get("mode") or "production"),
        status="active",
        want_cycle=1 if "cycle_aggregation" in (target.get("blocks") or []) else 0,
        blocks_json={"blocks": list(target.get("blocks") or [])},
        anomaly_json={},
        actor_id=actor.user_id,
    )
    db.add(deployment)
    db.flush()
    enqueue(db, deployment, once=False)
    return deployment


def _advisory_document(row) -> dict:
    return {
        "deploymentId": row.id,
        "pipelineId": row.pipeline_id,
        "revision": row.revision,
        "contentDigest": row.content_digest,
        "status": row.status,
        "signalId": row.signal_id,
        "kind": "advisory",
        "executes": "worker.advisory",
        "mode": row.mode,
        "opensIncident": False,
        "opensTicket": False,
        "machineWrite": False,
        "summary": {
            "machineWrite": False,
            "mockErp": "Activation does not enqueue a ticket.",
            "incident": "A statistical deviation does not open an incident.",
        },
        "downstreamConfirmed": True,
        "provenance": provenance("v1.ops.advisory"),
    }


def _active_deployment(db: Session, actor: Actor, pipeline_id: str) -> OpsDeployment | None:
    return db.scalar(
        select(OpsDeployment).where(
            OpsDeployment.site_id == actor.site_id,
            OpsDeployment.pipeline_id == pipeline_id,
            OpsDeployment.status == "active",
        )
    )


def _conflict_signal(db: Session, actor: Actor, signal_id: str, allowed_agent_id: str | None) -> None:
    rows = db.execute(
        select(Version, Agent)
        .join(Agent, Agent.id == Version.agent_id)
        .join(Limit, Limit.id == Version.limit_id)
        .where(
            Version.site_id == actor.site_id,
            Version.status == "active",
            Agent.status == "active",
            Agent.active_version_id == Version.id,
            Limit.signal_id == signal_id,
        )
    ).all()
    for _version, agent in rows:
        if agent.id != allowed_agent_id:
            raise V1Error(409, "conflict", "Another active rule already monitors this signal.")


def _persist_activation(
    db: Session,
    actor: Actor,
    pipeline: Pipeline,
    row: PipelineRevision,
    plan: dict,
    limit: Limit,
    binding: SignalBinding,
    previous: OpsDeployment | None,
) -> OpsDeployment:
    target = plan["targets"][0]
    agent = None if previous is None else db.get(Agent, previous.agent_id)
    if agent is None or agent.site_id != actor.site_id or agent.asset_id != pipeline.asset_id:
        agent = Agent(id=new_id(), site_id=actor.site_id, asset_id=pipeline.asset_id, active_version_id=None, status="active")
        db.add(agent)
        db.flush()
    else:
        if agent.active_version_id:
            current = db.get(Version, agent.active_version_id)
            if current is not None and current.status == "active":
                current.status = "paused"
        agent.status = "active"
    number = int(
        db.scalar(select(func.coalesce(func.max(Version.number), 0)).where(Version.agent_id == agent.id)) or 0
    ) + 1
    version = Version(
        id=new_id(),
        site_id=actor.site_id,
        agent_id=agent.id,
        number=number,
        author_id=row.author,
        limit_id=limit.id,
        duration_s=int(target["durationS"]),
        actions=list(NATIVE_ACTIONS),
        status="active",
    )
    db.add(version)
    db.flush()
    agent.active_version_id = version.id
    watermark = _watermark(db, actor.site_id, target["signalId"])
    open_incident = db.scalar(
        select(Incident).where(
            Incident.site_id == actor.site_id,
            Incident.signal_id == target["signalId"],
            Incident.state != "closed",
        )
    )
    state = RuleState(
        id=new_id(),
        site_id=actor.site_id,
        version_id=version.id,
        last_event_at=watermark,
        high_since=None,
        armed=open_incident is None,
    )
    db.add(state)
    if previous is not None:
        previous.status = "superseded"
        db.flush()
    deployment = OpsDeployment(
        id=new_id(),
        site_id=actor.site_id,
        line_id=pipeline.line_id,
        pipeline_id=pipeline.id,
        revision=row.revision,
        content_digest=row.content_digest,
        signal_id=target["signalId"],
        agent_id=agent.id,
        version_id=version.id,
        limit_id=limit.id,
        rule_state_id=state.id,
        binding_id=binding.id,
        status="active",
        watermark_at=watermark,
        actor_id=actor.user_id,
        prior_deployment_id=None if previous is None else previous.id,
        summary_json={
            "actions": list(NATIVE_ACTIONS),
            "mockErp": "Activation arms the worker to enqueue one mock ERP evidence job after an incident. No ticket is created by this request.",
            "incident": "The worker can open one incident after the sustained duration on samples newer than the watermark.",
            "machineWrite": False,
            "watermark": iso_z(watermark),
            "gap": f"A gap greater than 15 seconds clears the clock. The watermark sample itself is not evaluated.",
            "demoReference": bool(plan.get("demoReference")),
        },
    )
    db.add(deployment)
    db.flush()
    return deployment


def _watermark(db: Session, site_id: str, signal_id: str):
    latest = db.scalar(select(func.max(Sample.observed_at)).where(Sample.site_id == site_id, Sample.signal_id == signal_id))
    now = utcnow()
    if latest is None:
        return now
    latest = as_utc(latest)
    return latest if latest > now else now


def _deployment_document(db: Session, row: OpsDeployment, *, confirmed: bool) -> dict:
    version = db.get(Version, row.version_id)
    state = db.get(RuleState, row.rule_state_id)
    incidents = list(
        db.scalars(
            select(Incident).where(Incident.site_id == row.site_id, Incident.version_id == row.version_id).order_by(Incident.opened_at.asc())
        )
    )
    return {
        "deploymentId": row.id,
        "pipelineId": row.pipeline_id,
        "revision": row.revision,
        "contentDigest": row.content_digest,
        "status": row.status,
        "signalId": row.signal_id,
        "agentId": row.agent_id,
        "versionId": row.version_id,
        "versionNumber": None if version is None else version.number,
        "versionStatus": None if version is None else version.status,
        "limitId": row.limit_id,
        "ruleStateId": row.rule_state_id,
        "watermarkAt": iso_z(row.watermark_at),
        "evaluation": None
        if state is None
        else {
            "lastEventAt": None if state.last_event_at is None else iso_z(state.last_event_at),
            "highSince": None if state.high_since is None else iso_z(state.high_since),
            "armed": bool(state.armed),
        },
        "incidents": [
            {"incidentId": item.id, "state": item.state, "openedAt": iso_z(item.opened_at), "ownerId": item.owner_id}
            for item in incidents
        ],
        "summary": row.summary_json,
        "downstreamConfirmed": confirmed,
        "priorDeploymentId": row.prior_deployment_id,
        "provenance": provenance("v1.ops.deployments"),
    }


def get_deployment(db: Session, actor: Actor, deployment_id: str) -> dict:
    row = db.get(OpsDeployment, deployment_id)
    if row is None or row.site_id != actor.site_id:
        raise V1Error(404, "forbidden", "Action is not permitted.")
    _pipeline(db, actor, row.pipeline_id)
    return _deployment_document(db, row, confirmed=row.status == "active")


def activation_state(db: Session, actor: Actor, pipeline_id: str) -> dict:
    pipeline = _pipeline(db, actor, pipeline_id)
    head = None if pipeline.head_revision is None else _revision(db, actor, pipeline, pipeline.head_revision)
    plan = None
    if head is not None and head.status != "rejected":
        plan = compile_revision(db, actor, head)
        plan["planDigest"] = _plan_digest(plan) if plan["acceptable"] else None
    active = _active_deployment(db, actor, pipeline.id)
    advisory = _active_advisory(db, actor, pipeline.id)
    reviews = list(
        db.scalars(
            select(OpsLimitReview)
            .where(OpsLimitReview.site_id == actor.site_id, OpsLimitReview.asset_id == pipeline.asset_id)
            .order_by(OpsLimitReview.created_at.desc())
            .limit(8)
        )
    )
    decision = None if head is None else _latest_decision(db, pipeline.id, head.revision)
    return {
        "pipelineId": pipeline.id,
        "headRevision": pipeline.head_revision,
        "activatedRevision": pipeline.activated_revision,
        "activationCas": pipeline.activation_cas,
        "authorId": None if head is None else head.author,
        "compile": plan,
        "submission": None
        if decision is None
        else {"decision": decision.decision, "replayId": decision.replay_id, "actorId": decision.actor_id, "reason": decision.reason},
        "deployment": None if active is None else _deployment_document(db, active, confirmed=True),
        "advisoryDeployment": None if advisory is None else _advisory_document(advisory),
        "limitReviews": [
            {
                "limitReviewId": item.id,
                "status": item.status,
                "value": format(item.value, "f"),
                "unit": item.unit,
                "durationS": item.duration_s,
                "limitId": item.limit_id,
                "demoReference": bool(item.demo_reference),
                "citation": item.citation,
                "signalId": item.signal_id,
            }
            for item in reviews
        ],
        "provenance": provenance("v1.ops.activation"),
    }


def disable_pipeline(db: Session, principal: Principal, actor: Actor, pipeline_id: str, body: DisableIn) -> dict:
    require_capability(db, principal, actor, REVIEW_ROLES, "ops.deployment.disable.denied")
    if not body.confirm:
        raise V1Error(422, "validation", "Confirm disable. Monitoring stops for new samples. Open incidents stay.")
    pipeline = _pipeline(db, actor, pipeline_id)
    reviewer = _membership(db, actor.site_id, actor.user_id, pipeline.line_id)
    if reviewer is None or reviewer.role not in REVIEW_ROLES:
        raise V1Error(403, "forbidden", "Action is not permitted.")
    active = _active_deployment(db, actor, pipeline.id)
    advisory = _active_advisory(db, actor, pipeline.id)
    if active is None and advisory is None:
        raise V1Error(409, "conflict", "No active deployment.")
    if active is None:
        _cas(db, pipeline, body.expectedCas)
        advisory.status = "disabled"
        _audit(db, actor, "ops.deployment.disable", advisory.id, "disabled")
        db.flush()
        return _advisory_document(advisory)
    _cas(db, pipeline, body.expectedCas)
    active.status = "disabled"
    version = db.get(Version, active.version_id)
    agent = db.get(Agent, active.agent_id)
    if version is not None:
        version.status = "paused"
    if agent is not None and agent.active_version_id == active.version_id:
        agent.status = "paused"
        agent.active_version_id = None
    _audit(db, actor, "ops.deployment.disable", active.id, "disabled")
    db.flush()
    return _deployment_document(db, active, confirmed=True)


def rollback_pipeline(db: Session, principal: Principal, actor: Actor, pipeline_id: str, body: RollbackIn) -> dict:
    require_capability(db, principal, actor, REVIEW_ROLES, "ops.deployment.rollback.denied")
    if not body.confirm:
        raise V1Error(422, "validation", "Confirm rollback. Past revisions are not rewritten. Open incidents stay.")
    pipeline = _pipeline(db, actor, pipeline_id)
    reviewer = _membership(db, actor.site_id, actor.user_id, pipeline.line_id)
    if reviewer is None or reviewer.role not in REVIEW_ROLES:
        raise V1Error(403, "forbidden", "Action is not permitted.")
    known = db.get(OpsDeployment, body.deploymentId)
    if known is None or known.site_id != actor.site_id or known.pipeline_id != pipeline.id:
        raise V1Error(404, "forbidden", "Action is not permitted.")
    version = db.get(Version, known.version_id)
    agent = db.get(Agent, known.agent_id)
    state = db.get(RuleState, known.rule_state_id)
    if version is None or agent is None or state is None:
        raise V1Error(409, "conflict", "The known deployment has no native target.")
    _cas(db, pipeline, body.expectedCas)
    current = _active_deployment(db, actor, pipeline.id)
    if current is not None and current.id != known.id:
        current.status = "superseded"
        leaving = db.get(Version, current.version_id)
        if leaving is not None and leaving.id != version.id and leaving.status == "active":
            leaving.status = "paused"
    elif current is not None:
        current.status = "superseded"
    db.flush()
    version.status = "active"
    agent.status = "active"
    agent.active_version_id = version.id
    watermark = _watermark(db, actor.site_id, known.signal_id)
    open_incident = db.scalar(
        select(Incident).where(
            Incident.site_id == actor.site_id,
            Incident.signal_id == known.signal_id,
            Incident.state != "closed",
        )
    )
    state.last_event_at = watermark
    state.high_since = None
    state.armed = open_incident is None
    row = _revision(db, actor, pipeline, known.revision)
    deployment = OpsDeployment(
        id=new_id(),
        site_id=actor.site_id,
        line_id=pipeline.line_id,
        pipeline_id=pipeline.id,
        revision=known.revision,
        content_digest=known.content_digest,
        signal_id=known.signal_id,
        agent_id=agent.id,
        version_id=version.id,
        limit_id=known.limit_id,
        rule_state_id=state.id,
        binding_id=known.binding_id,
        status="active",
        watermark_at=watermark,
        actor_id=actor.user_id,
        prior_deployment_id=known.id,
        summary_json={
            "rollbackOf": known.id,
            "revisionUnchanged": True,
            "actions": list(version.actions or []),
            "mockErp": "Rollback does not send a ticket. Later samples can enqueue a mock ERP job only after a new incident.",
            "machineWrite": False,
            "watermark": iso_z(watermark),
        },
    )
    db.add(deployment)
    pipeline.activated_revision = known.revision
    _audit(db, actor, "ops.deployment.rollback", deployment.id, "rolled_back")
    db.flush()
    # The known revision body is intentionally unread for writes.
    _ = row.content_digest
    return _deployment_document(db, deployment, confirmed=True)
