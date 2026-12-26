"""Line-scoped machine dossier for the detail page.

Readings stay on the telemetry queries. This module adds approved limits,
bindings, deployments, incidents, approved lessons, and advisory rows.
It does not invent component coordinates or sensor locations.
"""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.auth import Principal
from app.v1.ops import forecast as forecast_api
from app.v1.ops import telemetry
from app.v1.ops.models import AssetProfile, OpsDeployment, SignalBinding
from app.v1.store import Actor, Incident, Lesson, Limit, Signal, iso_z


def _field_value(field):
    if isinstance(field, dict) and "value" in field:
        return field.get("value")
    return None


def dossier(db: Session, principal: Principal, actor: Actor, asset_id: str) -> dict:
    asset = telemetry.get_asset(db, principal, asset_id)
    signals = list(
        db.scalars(select(Signal).where(Signal.site_id == principal.site_id, Signal.asset_id == asset_id))
    )
    signal_ids = [row.id for row in signals]
    limits = []
    for signal in signals:
        row = db.scalar(
            select(Limit)
            .where(Limit.site_id == principal.site_id, Limit.signal_id == signal.id)
            .order_by(Limit.revision.desc())
        )
        if row is None:
            continue
        limits.append(
            {
                "limitId": row.id,
                "signalId": signal.id,
                "code": row.code,
                "revision": row.revision,
                "value": format(row.value, "f"),
                "unit": signal.unit,
                "approved": True,
            }
        )
    bindings = [
        {
            "bindingId": row.id,
            "signalId": row.signal_id,
            "connectionId": row.connection_id,
            "tag": row.tag_key,
            "unit": row.unit,
            "revision": row.revision,
            "status": row.status,
        }
        for row in db.scalars(
            select(SignalBinding).where(
                SignalBinding.site_id == principal.site_id,
                SignalBinding.asset_id == asset_id,
                SignalBinding.status == "active",
            )
        )
    ]
    deployments = []
    if signal_ids:
        for row in db.scalars(
            select(OpsDeployment)
            .where(OpsDeployment.site_id == principal.site_id, OpsDeployment.signal_id.in_(signal_ids))
            .order_by(OpsDeployment.created_at.asc())
        ):
            deployments.append(
                {
                    "deploymentId": row.id,
                    "pipelineId": row.pipeline_id,
                    "signalId": row.signal_id,
                    "revision": row.revision,
                    "status": row.status,
                    "at": iso_z(row.created_at),
                }
            )
    incidents = [
        {
            "incidentId": row.id,
            "signalId": row.signal_id,
            "state": row.state,
            "openedAt": iso_z(row.opened_at),
            "closedAt": None if row.closed_at is None else iso_z(row.closed_at),
            "ticketStatus": row.ticket_status,
            "findings": row.findings,
        }
        for row in db.scalars(
            select(Incident)
            .where(Incident.site_id == principal.site_id, Incident.asset_id == asset_id)
            .order_by(Incident.opened_at.desc())
            .limit(50)
        )
    ]
    lessons = [
        {
            "lessonId": row.id,
            "status": row.status,
            "revision": row.revision,
            "body": row.body,
            "at": iso_z(row.created_at),
            "repairs": row.repair_refs if isinstance(row.repair_refs, list) else [],
        }
        for row in db.scalars(
            select(Lesson).where(Lesson.site_id == principal.site_id, Lesson.asset_id == asset_id)
        )
        if row.status in ("approved", "retired")
    ]
    profile = db.scalar(
        select(AssetProfile).where(AssetProfile.site_id == principal.site_id, AssetProfile.asset_id == asset_id)
    )
    machine_class = None
    profile_revision = None
    sensors: list = []
    components: list = []
    if profile is not None:
        profile_revision = int(profile.revision or 1)
        body = profile.body_json if isinstance(profile.body_json, dict) else {}
        machine_class = _field_value(body.get("machineClass"))
        sensor_value = _field_value(body.get("sensors"))
        if isinstance(sensor_value, list):
            sensors = sensor_value
        raw_components = body.get("components")
        if isinstance(raw_components, list):
            for item in raw_components:
                if isinstance(item, dict) and item.get("componentId") and item.get("signalId") in signal_ids:
                    components.append(
                        {"componentId": str(item["componentId"]), "signalId": item["signalId"]}
                    )
    predictions = forecast_api.list_predictions(db, actor, asset_id)
    history = []
    for row in deployments:
        history.append({"kind": "deployment", "at": row["at"], "label": f"Deployment {row['status']}", "ref": row})
    for row in incidents:
        history.append({"kind": "incident", "at": row["openedAt"], "label": f"Incident {row['state']}", "ref": row})
        if row["ticketStatus"]:
            history.append(
                {
                    "kind": "ticket",
                    "at": row["openedAt"],
                    "label": f"Mock ticket {row['ticketStatus']}",
                    "ref": {"incidentId": row["incidentId"], "ticketStatus": row["ticketStatus"]},
                }
            )
        if row["findings"]:
            history.append(
                {"kind": "feedback", "at": row["openedAt"], "label": "Recorded finding", "ref": {"text": row["findings"]}}
            )
    for row in lessons:
        history.append(
            {
                "kind": "feedback",
                "at": row["at"],
                "label": "Approved lesson" if row["status"] == "approved" else "Retired lesson",
                "ref": row,
            }
        )
    for row in predictions["history"]:
        history.append(
            {
                "kind": "advisory",
                "at": row["asOf"],
                "label": row.get("reasonText") or row.get("reasonCode") or "Advisory",
                "ref": {"predictionId": row["predictionId"], "revision": row["revision"]},
            }
        )
    history.sort(key=lambda item: item["at"] or "")
    open_incident = next((row for row in incidents if row["state"] != "closed"), None)
    return {
        "asset": asset,
        "machineClass": machine_class,
        "profileRevision": profile_revision,
        "sensors": sensors,
        "components": components,
        "illustrativeModel": True,
        "limits": limits,
        "bindings": bindings,
        "deployments": deployments,
        "incidents": incidents,
        "openIncident": open_incident,
        "lessons": lessons,
        "predictions": predictions,
        "history": history,
        "provenance": {"source": "v1.ops.machine"},
    }
