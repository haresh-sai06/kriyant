"""Scoped advisory reads. Live rows exclude replay."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.ops.models import Connection, OpsPrediction
from app.v1.ops.service import provenance, unavailable
from app.v1.store import Actor, Asset, as_utc, iso_z, utcnow


def _document(row: OpsPrediction, *, demo: bool) -> dict:
    evidence = dict(row.evidence_json or {})
    calculation = evidence.get("calculation") or {}
    return {
        "predictionId": row.id,
        "assetId": row.asset_id,
        "signalId": row.signal_id,
        "pipelineId": row.pipeline_id,
        "revision": row.revision,
        "deploymentId": row.deployment_id,
        "kind": row.kind,
        "source": row.source,
        "asOf": iso_z(row.as_of),
        "validUntil": None if row.valid_until is None else iso_z(row.valid_until),
        "validity": row.validity,
        "mode": row.mode,
        "connectionId": row.connection_id,
        "bindingId": row.binding_id,
        "mappingRevision": row.mapping_revision,
        "profileRevision": row.profile_revision,
        "modelRevision": row.model_revision,
        "configVersion": row.config_version,
        "watermark": row.watermark,
        "baselineStart": None if row.baseline_start is None else iso_z(row.baseline_start),
        "baselineEnd": None if row.baseline_end is None else iso_z(row.baseline_end),
        "slope": None if row.slope is None else format(row.slope, "f"),
        "slopeUnit": None if row.slope is None else f"{row.unit}/s",
        "fitR2": None if row.fit_r2 is None else format(row.fit_r2, "f"),
        "fitR2Meaning": "Coefficient of determination for this line. Not a confidence score.",
        "estimateSeconds": None if row.estimate_seconds is None else format(row.estimate_seconds, "f"),
        "estimateAt": None if row.estimate_at is None else iso_z(row.estimate_at),
        "limitValue": None if row.limit_value is None else format(row.limit_value, "f"),
        "unit": row.unit,
        "quality": row.quality_json,
        "reasonCode": row.reason_code,
        "reasonText": row.reason_text,
        "calculation": calculation,
        "evidence": evidence.get("evidence") or [],
        "cycleCoverage": evidence.get("coverage"),
        "opensTicket": False,
        "demoReference": demo,
        "demoNotice": evidence.get("demoNotice"),
        "expired": row.valid_until is not None and as_utc(row.valid_until) < as_utc(utcnow()),
    }


def list_predictions(db: Session, actor: Actor, asset_id: str | None) -> dict:
    if asset_id:
        asset = db.get(Asset, asset_id)
        if asset is None or asset.site_id != actor.site_id or (actor.line_id and asset.line_id != actor.line_id):
            unavailable(db, actor)
    stmt = select(OpsPrediction).where(OpsPrediction.site_id == actor.site_id, OpsPrediction.source == "live")
    if actor.line_id:
        stmt = stmt.where(OpsPrediction.line_id == actor.line_id)
    if asset_id:
        stmt = stmt.where(OpsPrediction.asset_id == asset_id)
    rows = list(db.scalars(stmt.order_by(OpsPrediction.as_of.desc(), OpsPrediction.created_at.desc())))
    demo_ids = {
        item.id
        for item in db.scalars(select(Connection).where(Connection.site_id == actor.site_id, Connection.kind == "simulator"))
    }
    history = [_document(row, demo=row.connection_id in demo_ids) for row in rows]
    latest_map: dict[tuple, dict] = {}
    for item in history:
        key = (item["assetId"], item["signalId"], item["kind"])
        if key not in latest_map:
            latest_map[key] = item
    latest = list(latest_map.values())
    live = [
        item
        for item in latest
        if item["validity"] == "valid"
        and not item["expired"]
        and (item["kind"] != "linear_trend" or item["reasonCode"] == "crossing_estimated")
        and (item["kind"] != "robust_deviation" or item["reasonCode"] == "robust_deviation")
    ]
    return {
        "latest": latest,
        "history": history,
        "live": live,
        "synthetic": False,
        "realValidation": False,
        "provenance": provenance("v1.ops.predictions"),
    }
