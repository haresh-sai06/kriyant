"""Connection diagnostics for the authorized line.

Counts and heartbeats are operational facts. This module does not return
credentials, payload bodies, or exception traces.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.ops.gateway import recovery_view
from app.v1.ops.models import (
    AnalysisChild,
    Connection,
    OpsDeployment,
    OpsIngestCounter,
    OpsJob,
    OpsWorkerHeartbeat,
    SignalBinding,
)
from app.v1.store import Actor, Asset, Incident, Signal, as_utc, iso_z, unavailable

_SECRET_MARKERS = ("secret", "password", "token", "credential", "traceback", "file \"")


def record_heartbeat(db: Session, *, worker_id: str, kind: str, now: datetime) -> None:
    if kind not in {"excursion", "ops"}:
        raise ValueError("heartbeat kind is not supported")
    moment = as_utc(now)
    row = db.get(OpsWorkerHeartbeat, {"worker_id": worker_id, "kind": kind})
    if row is None:
        db.add(OpsWorkerHeartbeat(worker_id=worker_id, kind=kind, beat_at=moment))
    else:
        row.beat_at = moment
    db.commit()


def safe_text(value: str | None) -> str | None:
    if not value:
        return None
    lowered = value.lower()
    if any(marker in lowered for marker in _SECRET_MARKERS):
        return "An internal error was recorded. The detail is withheld."
    return value.replace("\n", " ")[:240]


def _connection(db: Session, actor: Actor, connection_id: str) -> Connection:
    row = db.scalar(select(Connection).where(Connection.site_id == actor.site_id, Connection.id == connection_id))
    if row is None or (actor.line_id and row.line_id != actor.line_id):
        unavailable(db, actor)
    return row


def connection_diagnostics(
    db: Session,
    actor: Actor,
    connection_id: str,
    *,
    asset_id: str | None = None,
) -> dict:
    connection = _connection(db, actor, connection_id)
    counter = db.get(OpsIngestCounter, connection.id)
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
    beats = list(
        db.scalars(select(OpsWorkerHeartbeat).order_by(OpsWorkerHeartbeat.beat_at.desc()))
    )
    latest_beat = beats[0] if beats else None
    children = []
    if asset_ids:
        children = list(
            db.scalars(
                select(AnalysisChild)
                .where(
                    AnalysisChild.site_id == connection.site_id,
                    AnalysisChild.asset_id.in_(asset_ids),
                    AnalysisChild.status.in_(("draft", "needs_clarification", "reused")),
                )
                .order_by(AnalysisChild.updated_at.desc(), AnalysisChild.created_at.desc())
            )
        )
    latest_analysis = children[0] if children else None
    jobs = list(
        db.scalars(
            select(OpsJob).where(
                OpsJob.site_id == connection.site_id,
                OpsJob.line_id == connection.line_id,
                OpsJob.status == "failed",
            )
        )
    )
    errors = []
    if connection.last_error:
        errors.append({"source": "connection", "message": safe_text(connection.last_error)})
    for job in jobs:
        payload = job.payload or {}
        if payload.get("connectionId") not in (None, connection.id):
            continue
        errors.append({"source": job.kind, "jobId": job.id, "message": safe_text(job.last_error) or "The job failed."})

    selected = None
    if asset_id:
        if asset_id not in asset_ids:
            unavailable(db, actor)
        selected = _asset_trace(db, connection, asset_id)

    contact = connection.last_contact_at or connection.last_heartbeat_at
    return {
        "connectionId": connection.id,
        "identity": "simulator" if connection.kind == "simulator" else "external_gateway",
        "simulator": connection.kind == "simulator",
        "transportState": connection.transport_state,
        "lastContactAt": iso_z(contact) if contact else None,
        "lastHeartbeatAt": iso_z(connection.last_heartbeat_at) if connection.last_heartbeat_at else None,
        "events": {
            "processed": 0 if counter is None else counter.processed,
            "duplicate": 0 if counter is None else counter.duplicate,
            "quarantined": 0 if counter is None else counter.quarantined,
            "rejected": 0 if counter is None else counter.rejected,
        },
        "activeMappings": len(bindings),
        "mappings": [
            {
                "bindingId": row.id,
                "assetId": row.asset_id,
                "signalId": row.signal_id,
                "tag": row.tag_key,
                "unit": row.unit,
            }
            for row in bindings
        ],
        "workerHeartbeat": None
        if latest_beat is None
        else {
            "workerId": latest_beat.worker_id,
            "kind": latest_beat.kind,
            "beatAt": iso_z(latest_beat.beat_at),
        },
        "latestAnalysis": None
        if latest_analysis is None
        else {
            "analysisId": latest_analysis.id,
            "assetId": latest_analysis.asset_id,
            "status": latest_analysis.status,
            "pipelineId": latest_analysis.pipeline_id,
            "revision": latest_analysis.revision,
            "updatedAt": iso_z(latest_analysis.updated_at or latest_analysis.created_at),
        },
        "errors": errors,
        "recovery": recovery_view(db, connection),
        "asset": selected,
        "freshness": {
            "display": "A reading older than the signal stale-after interval is stale. A missing sample is not fresh.",
            "excursionGapS": 15,
            "customGap": False,
        },
        "provenance": {"source": "v1.ops.diagnostics", "simulator": connection.kind == "simulator"},
    }


def _asset_trace(db: Session, connection: Connection, asset_id: str) -> dict:
    asset = db.get(Asset, asset_id)
    signals = list(
        db.scalars(select(Signal).where(Signal.site_id == connection.site_id, Signal.asset_id == asset_id))
    )
    signal_ids = [row.id for row in signals]
    incident = None
    if signal_ids:
        incident = db.scalar(
            select(Incident)
            .where(Incident.site_id == connection.site_id, Incident.signal_id.in_(signal_ids))
            .order_by(Incident.opened_at.desc())
        )
    deployment = None
    if signal_ids:
        deployment = db.scalar(
            select(OpsDeployment)
            .where(OpsDeployment.site_id == connection.site_id, OpsDeployment.signal_id.in_(signal_ids))
            .order_by(OpsDeployment.created_at.desc())
        )
    return {
        "assetId": asset_id,
        "code": None if asset is None else asset.code,
        "lineId": connection.line_id,
        "signalIds": signal_ids,
        "incidentId": None if incident is None else incident.id,
        "incidentState": None if incident is None else incident.state,
        "deploymentId": None if deployment is None else deployment.id,
        "deploymentStatus": None if deployment is None else deployment.status,
        "versionId": None if deployment is None else deployment.version_id,
        "href": {
            "asset": f"/ops/machines?asset={asset_id}",
            "incident": None if incident is None else f"/incidents/{incident.id}",
            "pipeline": None if deployment is None else f"/ops/pipelines/{deployment.pipeline_id}",
        },
    }
