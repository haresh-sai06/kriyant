"""Site-scoped incidents and run traces (F17 / K12).

Acknowledgement records receipt only. It never closes the incident.
Operators may acknowledge. They may not close.
"""

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.auth import ASSIGN_ROLES, READ_ROLES, Principal, require_roles
from app.v1.errors import V1Error, trace_id
from app.v1.idempotency import IdempotencySlot, idempotency_slot
from app.v1.store import (
    Actor,
    Alert,
    Asset,
    Audit,
    Incident,
    Lesson,
    Outbox,
    Run,
    Sample,
    Signal,
    Step,
    Ticket,
    User,
    get_v1_db,
    iso_z,
    record_audit,
    unavailable,
    utcnow,
)

router = APIRouter(prefix="/v1", tags=["incidents"])

CLOSE_ROLES = frozenset({"technician", "supervisor", "admin"})
STEP_ORDER = ("evidence_collected", "alert_delivered", "erp_ticket_delivered")
UNAVAILABLE_INVENTORY = {
    "source": "inventory",
    "status": "unavailable",
    "badge": "unavailable",
    "label": (
        "Spare-part inventory is unavailable. "
        "The source is unavailable and must not be read as zero stock."
    ),
}


class AckIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    alertId: str = Field(min_length=1)


class AssignIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    ownerId: str | None = None
    queueId: str | None = None

    @model_validator(mode="after")
    def one_target(self):
        if not self.ownerId and not self.queueId:
            raise ValueError("ownerId or queueId is required")
        return self


class CloseIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    findings: str = Field(min_length=1)
    rootCause: str | None = None
    resolution: str | None = None


def actor_for(principal: Principal, request: Request) -> Actor:
    return Actor(
        user_id=principal.user_id,
        site_id=principal.site_id,
        site_code=principal.site_code,
        line_id=principal.line_id,
        trace_id=trace_id(request),
    )


def _asset_on_line(db: Session, actor: Actor, asset_id: str) -> Asset | None:
    asset = db.scalar(select(Asset).where(Asset.site_id == actor.site_id, Asset.id == asset_id))
    if asset is None:
        return None
    if actor.line_id and asset.line_id != actor.line_id:
        return None
    return asset


def load_incident(db: Session, actor: Actor, incident_id: str) -> Incident:
    row = db.scalar(select(Incident).where(Incident.site_id == actor.site_id, Incident.id == incident_id))
    if row is None or _asset_on_line(db, actor, row.asset_id) is None:
        unavailable(db, actor)
    return row


def load_run(db: Session, actor: Actor, run_id: str) -> Run:
    row = db.scalar(select(Run).where(Run.site_id == actor.site_id, Run.id == run_id))
    if row is None:
        unavailable(db, actor)
    if row.incident_id:
        incident = db.scalar(
            select(Incident).where(Incident.site_id == actor.site_id, Incident.id == row.incident_id)
        )
        if incident is None or _asset_on_line(db, actor, incident.asset_id) is None:
            unavailable(db, actor)
    return row


def _alerts(db: Session, incident: Incident) -> list[Alert]:
    return list(
        db.scalars(
            select(Alert)
            .where(Alert.site_id == incident.site_id, Alert.incident_id == incident.id)
            .order_by(Alert.created_at, Alert.id)
        )
    )


def _ticket(db: Session, incident: Incident) -> Ticket | None:
    return db.scalar(select(Ticket).where(Ticket.site_id == incident.site_id, Ticket.incident_id == incident.id))


def _run_for(db: Session, incident: Incident) -> Run | None:
    return db.scalar(
        select(Run)
        .where(Run.site_id == incident.site_id, Run.incident_id == incident.id)
        .order_by(Run.created_at.desc())
    )


def _steps(db: Session, run_id: str | None) -> list[Step]:
    if not run_id:
        return []
    rows = list(db.scalars(select(Step).where(Step.run_id == run_id)))
    order = {name: index for index, name in enumerate(STEP_ORDER)}
    rows.sort(key=lambda step: (order.get(step.name, 99), step.attempt, step.created_at or utcnow()))
    return rows


def _owner(db: Session, incident: Incident) -> dict | None:
    if not incident.owner_id:
        return None
    user = db.get(User, incident.owner_id)
    if user is None:
        return {"userId": incident.owner_id, "displayName": None, "subject": None}
    return {"userId": user.id, "displayName": user.display_name, "subject": user.subject}


def _ticket_label(incident: Incident, ticket: Ticket | None) -> str:
    if ticket is not None and ticket.external_id:
        return ticket.external_id
    return "Not requested" if incident.ticket_status == "not_requested" else "Ticket pending"


def _approved_lessons(db: Session, incident: Incident) -> list[Lesson]:
    rows = db.scalars(
        select(Lesson).where(
            Lesson.site_id == incident.site_id,
            Lesson.asset_id == incident.asset_id,
            Lesson.status == "approved",
            Lesson.retired_at.is_(None),
        )
    ).all()
    return [row for row in rows if "withdrawn" not in (row.body or "").lower()]


def _evidence(db: Session, incident: Incident, steps: list[Step]) -> dict:
    lessons = [
        {
            "lessonId": lesson.id,
            "status": lesson.status,
            "revision": lesson.revision,
            "body": lesson.body,
        }
        for lesson in _approved_lessons(db, incident)
    ]
    repairs: list[dict] = []
    for lesson in _approved_lessons(db, incident):
        for ref in lesson.repair_refs or []:
            repairs.append(dict(ref) if isinstance(ref, dict) else {"repairId": str(ref)})
    inventory = dict(UNAVAILABLE_INVENTORY)
    for step in steps:
        if step.name != "evidence_collected":
            continue
        for ref in step.evidence_refs or []:
            if not isinstance(ref, dict):
                continue
            sources = ref.get("sources") or {}
            found = sources.get("inventory")
            if isinstance(found, dict) and found.get("status") == "ok":
                inventory = {
                    "source": "inventory",
                    "status": "ok",
                    "badge": None,
                    "label": "Spare-part inventory was checked.",
                    "records": found.get("records"),
                }
    return {
        "lessons": lessons,
        "repairs": repairs,
        "inventory": inventory,
        "unavailable": [
            item["source"]
            for item in (inventory,)
            if item.get("status") == "unavailable"
        ],
    }


def _summaries(db: Session, incident: Incident, steps: list[Step]) -> dict[str, str]:
    for step in steps:
        if step.name != "alert_delivered":
            continue
        for ref in step.evidence_refs or []:
            if isinstance(ref, dict) and isinstance(ref.get("summaries"), dict):
                summaries = ref["summaries"]
                if summaries.get("en") or summaries.get("ta"):
                    return {"en": summaries.get("en") or "", "ta": summaries.get("ta") or ""}
    asset = db.get(Asset, incident.asset_id)
    code = asset.code if asset is not None else incident.asset_id
    return {
        "en": (
            f"Asset {code} stayed above its approved signal limit. "
            "Spare-part inventory is unavailable. Approved lessons and repair references are attached."
        ),
        "ta": (
            f"சொத்து {code} அங்கீகரிக்கப்பட்ட அதிர்வு வரம்பைத் தொடர்ந்து மீறியது. "
            "உதிரி பாக இருப்பு கிடைக்கவில்லை. அங்கீகரிக்கப்பட்ட பாடங்களும் பழுதுபார்ப்பு குறிப்புகளும் இணைக்கப்பட்டுள்ளன."
        ),
    }


def _observed(db: Session, incident: Incident) -> list[dict]:
    signal = db.get(Signal, incident.signal_id)
    rows = list(
        db.scalars(
            select(Sample)
            .where(Sample.site_id == incident.site_id, Sample.signal_id == incident.signal_id, Sample.observed_at <= incident.opened_at)
            .order_by(Sample.observed_at, Sample.id)
        )
    )
    return [
        {
            "sampleId": row.id,
            "signalId": row.signal_id,
            "signalCode": signal.code if signal is not None else None,
            "metric": signal.metric if signal is not None else None,
            "unit": signal.unit if signal is not None else None,
            "observedAt": iso_z(row.observed_at),
            "value": str(row.value),
            "quality": row.quality,
        }
        for row in rows
    ]


def _ack_state(alerts: list[Alert]) -> dict:
    acked = [row for row in alerts if row.ack_at is not None]
    latest = acked[-1] if acked else None
    return {
        "acknowledged": latest is not None,
        "ackBy": latest.ack_by if latest is not None else None,
        "ackAt": iso_z(latest.ack_at) if latest is not None and latest.ack_at is not None else None,
        "receiptOnly": True,
        "closesIncident": False,
    }


def _alert_views(alerts: list[Alert], summaries: dict[str, str]) -> list[dict]:
    return [
        {
            "alertId": row.id,
            "queueId": row.queue_id,
            "deliveredAt": iso_z(row.delivered_at) if row.delivered_at else None,
            "ackBy": row.ack_by,
            "ackAt": iso_z(row.ack_at) if row.ack_at else None,
            "summary": {"en": summaries.get("en") or "", "ta": summaries.get("ta") or ""},
        }
        for row in alerts
    ]


def _closed_by(db: Session, incident: Incident) -> str | None:
    if incident.state != "closed":
        return None
    row = db.scalar(
        select(Audit)
        .where(
            Audit.site_id == incident.site_id,
            Audit.action == "incident.close",
            Audit.resource_id == incident.id,
            Audit.result == "ok",
        )
        .order_by(Audit.at.desc())
    )
    return row.actor_id if row is not None else None


def incident_view(db: Session, incident: Incident, *, detail: bool) -> dict:
    alerts = _alerts(db, incident)
    ticket = _ticket(db, incident)
    run = _run_for(db, incident)
    steps = _steps(db, run.id if run is not None else None)
    summaries = _summaries(db, incident, steps)
    evidence = _evidence(db, incident, steps)
    observed = _observed(db, incident)
    ack = _ack_state(alerts)
    alert_rows = _alert_views(alerts, summaries)
    label = _ticket_label(incident, ticket)
    primary = alerts[-1] if alerts else None
    payload = {
        "incidentId": incident.id,
        "assetId": incident.asset_id,
        "assetCode": db.get(Asset, incident.asset_id).code,
        "signalId": incident.signal_id,
        "runId": run.id if run is not None else None,
        "alertId": primary.id if primary is not None else None,
        "queueId": incident.queue_id,
        "ownerId": incident.owner_id,
        "owner": _owner(db, incident),
        "unowned": incident.owner_id is None and incident.state != "closed",
        "ticketId": ticket.external_id if ticket is not None and ticket.external_id else None,
        "ticketState": ticket.state if ticket is not None else (incident.ticket_status or "pending"),
        "ticketStatus": label,
        "state": incident.state,
        "status": incident.state,
        "openedAt": iso_z(incident.opened_at),
        "ackAt": ack["ackAt"],
        "acknowledgement": ack,
        "observedFacts": observed,
        "evidence": evidence,
        "alerts": alert_rows,
    }
    if detail:
        payload["sections"] = {
            "observedFacts": observed,
            "historicalEvidence": evidence,
            "technicianFindings": {
                "findings": incident.findings if incident.state == "closed" else None,
                "rootCause": None,
                "resolution": None,
                "closedBy": _closed_by(db, incident),
                "closedAt": iso_z(incident.closed_at) if incident.closed_at else None,
            },
            "alerts": alert_rows,
            "erpTicket": {
                "ticketId": ticket.id if ticket is not None else None,
                "externalId": ticket.external_id if ticket is not None else None,
                "state": ticket.state if ticket is not None else None,
                "statusLabel": label,
                "pending": label == "Ticket pending",
            },
        }
        if incident.state == "closed" and incident.findings:
            text = incident.findings
            payload["sections"]["technicianFindings"]["findings"] = text
    return payload


def _rank(incident: Incident) -> tuple:
    if incident.state != "closed" and incident.owner_id is None:
        band = 0
    elif incident.state != "closed":
        band = 1
    else:
        band = 2
    opened = incident.opened_at.timestamp() if incident.opened_at else 0
    return (band, -opened, incident.id)


def list_incidents(
    db: Session,
    actor: Actor,
    *,
    status: str | None,
    asset_id: str | None,
    owner_id: str | None,
    unowned_only: bool,
) -> dict:
    if asset_id:
        asset = db.scalar(select(Asset).where(Asset.site_id == actor.site_id, Asset.id == asset_id))
        if asset is None:
            by_code = db.scalar(select(Asset).where(Asset.site_id == actor.site_id, Asset.code == asset_id))
            if by_code is None or (actor.line_id and by_code.line_id != actor.line_id):
                unavailable(db, actor)
            asset_id = by_code.id
        elif actor.line_id and asset.line_id != actor.line_id:
            unavailable(db, actor)
    rows = list(db.scalars(select(Incident).where(Incident.site_id == actor.site_id)))
    kept: list[Incident] = []
    for row in rows:
        if _asset_on_line(db, actor, row.asset_id) is None:
            continue
        if status and row.state != status:
            continue
        if asset_id and row.asset_id != asset_id:
            continue
        if owner_id and row.owner_id != owner_id:
            continue
        if unowned_only and row.owner_id is not None:
            continue
        kept.append(row)
    kept.sort(key=_rank)
    return {"items": [incident_view(db, row, detail=False) for row in kept], "nextCursor": None}


def acknowledge(db: Session, actor: Actor, incident: Incident, alert_id: str) -> dict:
    if incident.state == "closed":
        raise V1Error(409, "conflict", "Closed incidents cannot be acknowledged.")
    alert = db.scalar(
        select(Alert).where(
            Alert.site_id == actor.site_id,
            Alert.id == alert_id,
            Alert.incident_id == incident.id,
        )
    )
    if alert is None:
        unavailable(db, actor)
    if alert.ack_at is None:
        alert.ack_by = actor.user_id
        alert.ack_at = utcnow()
        if incident.state == "open":
            incident.state = "acknowledged"
        record_audit(
            db,
            site_id=actor.site_id,
            actor_id=actor.user_id,
            action="incident.ack",
            resource_id=incident.id,
            result="ok",
            trace_id=actor.trace_id,
        )
    return {
        "ackAt": iso_z(alert.ack_at),
        "ackBy": alert.ack_by,
        "incidentId": incident.id,
        "state": incident.state,
        "closedAt": None,
    }


def assign_owner(db: Session, actor: Actor, incident: Incident, body: AssignIn) -> dict:
    if incident.state == "closed":
        raise V1Error(409, "conflict", "Closed incidents cannot be reassigned.")
    from app.v1.store import Membership, Queue

    if body.queueId:
        queue = db.scalar(select(Queue).where(Queue.site_id == actor.site_id, Queue.id == body.queueId))
        if queue is None:
            queue = db.scalar(select(Queue).where(Queue.site_id == actor.site_id, Queue.code == body.queueId))
        if queue is None or (actor.line_id and queue.line_id != actor.line_id):
            unavailable(db, actor)
        incident.queue_id = queue.id
    if body.ownerId:
        member = db.scalar(
            select(Membership).where(
                Membership.site_id == actor.site_id,
                Membership.active.is_(True),
                Membership.user_id == body.ownerId,
            )
        )
        if member is None:
            user = db.scalar(select(User).where(User.subject == body.ownerId))
            if user is not None:
                member = db.scalar(
                    select(Membership).where(
                        Membership.site_id == actor.site_id,
                        Membership.active.is_(True),
                        Membership.user_id == user.id,
                    )
                )
        if member is None or (actor.line_id and member.line_id not in (None, actor.line_id)):
            unavailable(db, actor)
        incident.owner_id = member.user_id
    elif body.queueId and not body.ownerId:
        incident.owner_id = None
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="incident.assign",
        resource_id=incident.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    return {"state": incident.state, "ownerId": incident.owner_id, "queueId": incident.queue_id}


def close_incident(db: Session, actor: Actor, incident: Incident, body: CloseIn) -> dict:
    notes = body.findings.strip()
    if body.rootCause:
        notes = f"{notes}\nRoot cause: {body.rootCause.strip()}"
    if body.resolution:
        notes = f"{notes}\nResolution: {body.resolution.strip()}"
    moment = utcnow()
    incident.state = "closed"
    incident.closed_at = moment
    incident.findings = notes
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="incident.close",
        resource_id=incident.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    return {
        "state": "closed",
        "closedAt": iso_z(moment),
        "closedBy": actor.user_id,
        "findings": notes,
    }


def run_view(db: Session, run: Run) -> dict:
    steps = _steps(db, run.id)
    names = [step.name for step in steps]
    refs: list = []
    for step in steps:
        refs.extend(step.evidence_refs or [])
    job = None
    candidates = list(db.scalars(select(Outbox).where(Outbox.site_id == run.site_id)))
    for candidate in candidates:
        payload = candidate.payload or {}
        if payload.get("runId") == run.id or payload.get("incidentId") == run.incident_id:
            job = candidate
            break
    lease = None
    if job is not None:
        lease = {
            "outboxId": job.id,
            "state": job.state,
            "attempts": job.attempts,
            "dueAt": iso_z(job.due_at) if job.due_at else None,
            "leaseUntil": iso_z(job.lease_until) if job.lease_until else None,
            "leasedBy": job.leased_by,
        }
    return {
        "runId": run.id,
        "versionId": run.version_id,
        "incidentId": run.incident_id,
        "state": run.status,
        "status": run.status,
        "steps": names,
        "evidenceRefs": [ref if isinstance(ref, str) else ref for ref in refs],
        "stepDetails": [
            {
                "name": step.name,
                "attempt": step.attempt,
                "outcome": step.outcome,
                "finishedAt": iso_z(step.finished_at) if step.finished_at else None,
            }
            for step in steps
        ],
        "expectedSteps": list(STEP_ORDER),
        "lease": lease,
    }


@router.get("/incidents")
def get_incidents(
    request: Request,
    status: str | None = None,
    asset_id: str | None = None,
    assetId: str | None = None,
    owner_id: str | None = None,
    ownerId: str | None = None,
    unowned_only: bool = False,
    unownedOnly: bool = False,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return list_incidents(
        db,
        actor_for(principal, request),
        status=status,
        asset_id=asset_id or assetId,
        owner_id=owner_id or ownerId,
        unowned_only=unowned_only or unownedOnly,
    )


@router.get("/incidents/{incident_id}")
def get_incident(
    incident_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    incident = load_incident(db, actor_for(principal, request), incident_id)
    return incident_view(db, incident, detail=True)


@router.post("/incidents/{incident_id}/ack")
def post_ack(
    incident_id: str,
    body: AckIn,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return slot.replay()
    actor = actor_for(principal, request)
    incident = load_incident(db, actor, incident_id)
    payload = acknowledge(db, actor, incident, body.alertId)
    slot.save(db, principal, 200, payload)
    db.commit()
    return payload


@router.post("/incidents/{incident_id}/assign")
def post_assign(
    incident_id: str,
    body: AssignIn,
    request: Request,
    principal: Principal = Depends(require_roles(*ASSIGN_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return slot.replay()
    actor = actor_for(principal, request)
    incident = load_incident(db, actor, incident_id)
    payload = assign_owner(db, actor, incident, body)
    slot.save(db, principal, 200, payload)
    db.commit()
    return payload


@router.post("/incidents/{incident_id}/close")
def post_close(
    incident_id: str,
    body: CloseIn,
    request: Request,
    principal: Principal = Depends(require_roles(*tuple(CLOSE_ROLES))),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return slot.replay()
    actor = actor_for(principal, request)
    incident = load_incident(db, actor, incident_id)
    if incident.state == "closed":
        raise V1Error(409, "conflict", "Incident is already closed.")
    payload = close_incident(db, actor, incident, body)
    slot.save(db, principal, 200, payload)
    db.commit()
    return payload


@router.get("/runs/{run_id}")
def get_run(
    run_id: str,
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    run = load_run(db, actor_for(principal, request), run_id)
    return run_view(db, run)
