"""Line attention, compact graph, and advisory feedback.

Feedback is stored for review history. It does not edit lessons, retrain a
model, change consent, or open a ticket.
"""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.auth import ASSIGN_ROLES, Principal
from app.v1.errors import V1Error
from app.v1.ops.forecast import list_predictions
from app.v1.ops.models import Connection, OpsAdvisoryFeedback, OpsLimitReview, OpsPrediction, OpsReviewDecision
from app.v1.ops.service import provenance
from app.v1.ops.telemetry import snapshot
from app.v1.store import Actor, Asset, Lesson, iso_z, new_id, record_audit, unavailable, utcnow

RATINGS = frozenset({"useful", "incorrect", "unclear"})


class FeedbackIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rating: str = Field(min_length=1)
    findingRef: str | None = None
    note: str | None = None


def _asset_codes(db: Session, site_id: str) -> dict[str, str]:
    rows = db.scalars(select(Asset).where(Asset.site_id == site_id))
    return {row.id: row.code for row in rows}


def attention(db: Session, principal: Principal) -> dict:
    snap = snapshot(db, principal)
    codes = _asset_codes(db, principal.site_id)
    reviewer = principal.role in ASSIGN_ROLES
    incidents = []
    for row in snap["incidents"]:
        if row["state"] == "closed":
            continue
        incidents.append(
            {
                "kind": "incident",
                "incidentId": row["incidentId"],
                "assetId": row["assetId"],
                "assetCode": codes.get(row["assetId"] or "", row["assetId"]),
                "state": row["state"],
                "openedAt": row["openedAt"],
                "href": f"/incidents/{row['incidentId']}",
            }
        )
    telemetry_rows = []
    graph = []
    for asset in snap["assets"]:
        monitor = asset.get("monitor") or {}
        primary = monitor.get("primary") or "unknown"
        graph.append(
            {
                "assetId": asset["assetId"],
                "code": asset["code"],
                "primary": primary,
                "label": monitor.get("label") or primary,
                "href": f"/ops/machines/{asset['assetId']}",
            }
        )
        if primary in {"unknown", "observing"} or monitor.get("stale") or monitor.get("transportDown"):
            telemetry_rows.append(
                {
                    "kind": "telemetry",
                    "assetId": asset["assetId"],
                    "assetCode": asset["code"],
                    "primary": primary,
                    "label": monitor.get("label") or "Telemetry unavailable",
                    "stale": bool(monitor.get("stale")),
                    "transportDown": bool(monitor.get("transportDown")),
                    "href": f"/ops/machines/{asset['assetId']}",
                }
            )
    forecasts = []
    prediction_body = list_predictions(db, _actor(principal), None)
    for item in prediction_body["live"]:
        if item.get("expired"):
            continue
        forecasts.append(
            {
                "kind": "forecast",
                "predictionId": item["predictionId"],
                "assetId": item["assetId"],
                "assetCode": codes.get(item["assetId"], item["assetId"]),
                "reasonCode": item["reasonCode"],
                "reasonText": item["reasonText"],
                "validUntil": item.get("validUntil"),
                "opensTicket": False,
                "href": f"/ops/predictions?asset={item['assetId']}",
            }
        )
    queue = incidents + telemetry_rows + forecasts
    connections = []
    stmt = select(Connection).where(Connection.site_id == principal.site_id)
    if principal.line_id:
        stmt = stmt.where(Connection.line_id == principal.line_id)
    for row in db.scalars(stmt.order_by(Connection.name)):
        connections.append(
            {
                "connectionId": row.id,
                "name": row.name,
                "kind": row.kind,
                "simulator": row.kind == "simulator",
                "status": row.status,
                "transportState": row.transport_state,
                "href": f"/ops/connections/{row.id}",
            }
        )
    approvals = _approvals(db, principal) if reviewer else []
    return {
        "assetCount": len(snap["assets"]),
        "noAssets": len(snap["assets"]) == 0,
        "reviewer": reviewer,
        "queue": queue,
        "graph": graph,
        "approvals": approvals,
        "connections": connections,
        "serverTime": snap["serverTime"],
        "provenance": provenance("v1.ops.attention"),
    }


def _actor(principal: Principal):
    from app.v1.store import Actor

    return Actor(
        user_id=principal.user_id,
        site_id=principal.site_id,
        site_code=principal.site_code,
        line_id=principal.line_id,
        trace_id="",
    )


def _approvals(db: Session, principal: Principal) -> list[dict]:
    items: list[dict] = []
    limits = select(OpsLimitReview).where(
        OpsLimitReview.site_id == principal.site_id,
        OpsLimitReview.status == "pending",
    )
    if principal.line_id:
        limits = limits.where(OpsLimitReview.line_id == principal.line_id)
    for row in db.scalars(limits):
        items.append(
            {
                "kind": "limit",
                "id": row.id,
                "assetId": row.asset_id,
                "revision": row.revision,
                "href": "/ops/pipelines",
                "label": f"Approve limit revision {row.revision}",
            }
        )
    submits = list(
        db.scalars(
            select(OpsReviewDecision).where(
                OpsReviewDecision.site_id == principal.site_id,
                OpsReviewDecision.decision == "submit",
            )
        )
    )
    approved = {
        (row.pipeline_id, row.revision)
        for row in db.scalars(
            select(OpsReviewDecision).where(
                OpsReviewDecision.site_id == principal.site_id,
                OpsReviewDecision.decision.in_(("approve", "reject")),
            )
        )
    }
    for row in submits:
        if (row.pipeline_id, row.revision) in approved:
            continue
        items.append(
            {
                "kind": "pipeline",
                "id": row.pipeline_id,
                "assetId": None,
                "revision": row.revision,
                "href": f"/ops/pipelines/{row.pipeline_id}",
                "label": f"Approve revision {row.revision}",
            }
        )
    return items


def _load_prediction(db: Session, actor: Actor, prediction_id: str) -> OpsPrediction:
    row = db.scalar(
        select(OpsPrediction).where(OpsPrediction.site_id == actor.site_id, OpsPrediction.id == prediction_id)
    )
    if row is None or (actor.line_id and row.line_id != actor.line_id):
        unavailable(db, actor)
    return row


def _feedback_view(row: OpsAdvisoryFeedback) -> dict:
    return {
        "feedbackId": row.id,
        "predictionId": row.prediction_id,
        "assetId": row.asset_id,
        "rating": row.rating,
        "findingRef": row.finding_ref,
        "note": row.note,
        "actorId": row.actor_id,
        "createdAt": iso_z(row.created_at) if row.created_at else None,
        "effect": "review-history-only",
        "retrains": False,
        "editsLessons": False,
    }


def list_feedback(db: Session, actor: Actor, prediction_id: str) -> dict:
    prediction = _load_prediction(db, actor, prediction_id)
    rows = list(
        db.scalars(
            select(OpsAdvisoryFeedback)
            .where(
                OpsAdvisoryFeedback.site_id == actor.site_id,
                OpsAdvisoryFeedback.prediction_id == prediction.id,
            )
            .order_by(OpsAdvisoryFeedback.created_at, OpsAdvisoryFeedback.id)
        )
    )
    return {"items": [_feedback_view(row) for row in rows], "provenance": provenance("v1.ops.feedback")}


def add_feedback(db: Session, actor: Actor, prediction_id: str, body: FeedbackIn) -> dict:
    if body.rating not in RATINGS:
        raise V1Error(422, "validation", "Rating must be useful, incorrect, or unclear.")
    prediction = _load_prediction(db, actor, prediction_id)
    before = db.scalar(select(Lesson).where(Lesson.site_id == actor.site_id))
    lesson_body = None if before is None else before.body
    lesson_status = None if before is None else before.status
    row = OpsAdvisoryFeedback(
        id=new_id(),
        site_id=actor.site_id,
        line_id=prediction.line_id,
        prediction_id=prediction.id,
        asset_id=prediction.asset_id,
        actor_id=actor.user_id,
        rating=body.rating,
        finding_ref=(body.findingRef or "").strip() or None,
        note=(body.note or "").strip() or None,
        created_at=utcnow(),
    )
    db.add(row)
    db.flush()
    if before is not None:
        db.refresh(before)
        if before.body != lesson_body or before.status != lesson_status:
            raise V1Error(409, "conflict", "Feedback must not change a reviewed lesson.")
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="ops.advisory_feedback",
        resource_id=row.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    payload = _feedback_view(row)
    payload["provenance"] = provenance("v1.ops.feedback")
    return payload
