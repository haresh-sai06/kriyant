from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.briefing import briefing_chain
from app import auth
from app.database import get_db
from app.dependencies import get_sarvam_client
from app.engine import record_audit, retrieve_cited_evidence
from app.models import AuditLog, DemoTicket, Incident, Machine, ShiftHandover
from app.sarvam_client import SarvamClient
from app.schemas import Acknowledgement, HandoverOut, HandoverRequest, IncidentResolution

router = APIRouter()


@router.post("/api/twins/{machine_id}/process/incidents/{incident_id}/acknowledge")
def acknowledge_incident(
    machine_id: str, incident_id: int, req: Acknowledgement, user=Depends(auth.current_user), db: Session = Depends(get_db),
) -> dict[str, Any]:
    incident = db.scalar(select(Incident).where(
        Incident.id == incident_id, Incident.machine_id == machine_id,
    ).with_for_update())
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    if incident.status != "open":
        raise HTTPException(status_code=409, detail="This incident has already been resolved.")
    acknowledgement = db.scalar(select(AuditLog).where(
        AuditLog.entity_type == "incident", AuditLog.entity_id == str(incident_id),
        AuditLog.action == "incident_acknowledged",
    ).order_by(AuditLog.id).limit(1))
    if acknowledgement is None:
        record_audit(db, actor=user.name, role="technician", action="incident_acknowledged",
                     entity_type="incident", entity_id=str(incident_id), details={"machine_id": machine_id})
        db.commit()
    return {"incident_id": incident_id, "acknowledged": True}


@router.post("/api/handovers", response_model=HandoverOut)
def create_shift_handover(
    req: HandoverRequest,
    user=Depends(auth.current_user),
    db: Session = Depends(get_db),
    sarvam: SarvamClient = Depends(get_sarvam_client),
) -> HandoverOut:
    machine = db.get(Machine, req.machine_id)
    if machine is None:
        raise HTTPException(status_code=404, detail=f"Machine '{req.machine_id}' not found.")

    open_incidents = db.scalars(
        select(Incident)
        .where(Incident.machine_id == req.machine_id, Incident.status == "open")
        .order_by(Incident.created_at.desc())
    ).all()
    open_tickets = db.scalars(
        select(DemoTicket)
        .where(DemoTicket.machine_id == req.machine_id, DemoTicket.status == "open")
        .order_by(DemoTicket.created_at.desc())
    ).all()

    citations = retrieve_cited_evidence(
        db,
        machine_id=req.machine_id,
        metric=open_incidents[0].metric if open_incidents else "vibration_mm_s",
        query_text="vibration bearing maintenance handover",
    )

    incident_dicts = [
        {
            "id": inc.id,
            "incident_key": inc.incident_key,
            "metric": inc.metric,
            "peak_value": inc.peak_value,
            "sustained_seconds": inc.sustained_seconds,
            "alert_message": inc.alert_message,
        }
        for inc in open_incidents
    ]
    ticket_dicts = [
        {
            "ticket_number": t.ticket_number,
            "priority": t.priority,
            "title": t.title,
            "status": t.status,
        }
        for t in open_tickets
    ]

    summary_res = briefing_chain(sarvam, req.speak_aloud).invoke(dict(
        machine_name=machine.name,
        machine_id=machine.id,
        from_shift=req.from_shift,
        to_shift=req.to_shift,
        outgoing_owner=req.outgoing_owner,
        incoming_owner=req.incoming_owner,
        language_code=req.language_code,
        incidents=incident_dicts,
        tickets=ticket_dicts,
        citations=citations,
    ))

    # Reject a stale transfer if another operator changed work during generation.
    for inc in open_incidents:
        previous = (inc.status, inc.owner_name, inc.assigned_shift)
        db.refresh(inc, with_for_update=True)
        if previous != (inc.status, inc.owner_name, inc.assigned_shift):
            raise HTTPException(status_code=409, detail="Work changed. Refresh before transferring.")

    handover = ShiftHandover(
        machine_id=machine.id,
        from_shift=req.from_shift,
        to_shift=req.to_shift,
        outgoing_owner=req.outgoing_owner,
        incoming_owner=req.incoming_owner,
        language_code=req.language_code,
        unresolved_incident_ids_json=[inc.id for inc in open_incidents],
        grounded_summary=summary_res["summary"],
        summary_provider=summary_res["provider"],
        summary_model=summary_res["model"],
        spoken_text=summary_res["summary"],
        audio_base64=summary_res["audio_base64"],
        audio_provider=summary_res["audio_provider"],
        citations_json=citations,
    )
    db.add(handover)
    db.flush()

    # Carry unresolved incident ownership to the incoming shift
    for inc in open_incidents:
        inc.assigned_shift = req.to_shift
        inc.owner_name = req.incoming_owner

    record_audit(
        db,
        actor=user.name,
        role="operator",
        action="shift_handover_created",
        entity_type="shift_handover",
        entity_id=str(handover.id),
        details={
            "to_shift": req.to_shift,
            "incoming_owner": req.incoming_owner,
            "unresolved_count": len(open_incidents),
            "summary_provider": handover.summary_provider,
            "audio_provider": handover.audio_provider,
        },
    )
    db.commit()
    db.refresh(handover)
    return HandoverOut.model_validate(handover)


@router.post("/api/twins/{machine_id}/process/incidents/{incident_id}/resolve")
def resolve_incident(
    machine_id: str, incident_id: int, req: IncidentResolution, user=Depends(auth.supervisor), db: Session = Depends(get_db),
) -> dict[str, Any]:
    if not auth.LOCAL_OPEN and req.role != "supervisor":
        raise HTTPException(status_code=403, detail="A supervisor must close the incident.")
    incident = db.scalar(select(Incident).where(
        Incident.id == incident_id, Incident.machine_id == machine_id,
    ).with_for_update())
    if incident is None:
        raise HTTPException(status_code=404, detail="Incident not found.")
    if incident.status == "open":
        incident.status = "resolved"
        for ticket in db.scalars(select(DemoTicket).where(DemoTicket.incident_id == incident.id)):
            ticket.status = "resolved"
        record_audit(db, actor=user.name, role=user.role, action="incident_resolved",
                     entity_type="incident", entity_id=str(incident.id),
                     details={"machine_id": machine_id, "findings": req.findings})
        db.commit()
    return {"incident_id": incident.id, "status": incident.status}
