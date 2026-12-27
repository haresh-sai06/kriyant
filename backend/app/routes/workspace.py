from typing import Any, Literal
from sqlalchemy.exc import IntegrityError
from app.models import AssetProfile, MachineScope
from pydantic import BaseModel, Field, ConfigDict

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.config import get_settings
from app import auth
from app.database import get_db
from app.engine import ensure_utc
from app.languages import SUPPORTED_LANGUAGES
from app.models import AuditLog, DemoTicket, DurableJob, ExperienceRecord, Incident, Machine, MonitoringRule, SensorReading, ShiftHandover
from app.schemas import HandoverOut, RuleOut
from app.seed import seed_demo_data

router = APIRouter()


@router.get("/api/health")
def health(db: Session = Depends(get_db)) -> dict[str, Any]:
    db.execute(text("SELECT 1"))
    cfg = get_settings()
    pending_jobs = db.scalar(
        select(func.count()).select_from(DurableJob).where(DurableJob.status == "pending")
    )
    return {
        "status": "ok",
        "database": "connected",
        "integrated": auth.INTEGRATED,
        "public_demo": auth.PUBLIC_DEMO,
        "database_engine": db.get_bind().dialect.name,
        "pending_jobs": pending_jobs or 0,
        "sarvam_mode": "live" if cfg.has_live_sarvam_key else "demo_fallback",
        "models": {
            "saaras": cfg.sarvam_saaras_model,
            "rule_draft": cfg.sarvam_105b_model,
            "token_factory_handover": cfg.sarvam_token_factory_model,
            "bulbul": cfg.sarvam_bulbul_model,
        },
    }


@router.get("/api/languages")
def list_languages() -> dict[str, Any]:
    """Public catalog of Sarvam languages. No sign-in required."""
    return {
        "total": len(SUPPORTED_LANGUAGES),
        "indian_languages": sum(1 for item in SUPPORTED_LANGUAGES if item["code"] != "en-IN"),
        "tts_native_count": sum(1 for item in SUPPORTED_LANGUAGES if item["tts_native"]),
        "languages": SUPPORTED_LANGUAGES,
    }


@router.get("/api/workspace", dependencies=[Depends(auth.current_user)])
def get_workspace(machine_id: str | None = None, db: Session = Depends(get_db)) -> dict[str, Any]:
    machine = (db.get(Machine, machine_id) if machine_id is not None else
               db.scalar(select(Machine).order_by(Machine.created_at, Machine.id)))
    if machine is None and machine_id is None:
        return {"machine": None, "readings": [], "rules": [], "experience_records": [],
                "jobs": [], "tickets": [], "incidents": [], "handovers": [], "audit_logs": []}
    if machine:
        machine_id = machine.id
    if machine is None:
        raise HTTPException(status_code=404, detail="Machine not found.")

    rules = db.scalars(
        select(MonitoringRule)
        .where(MonitoringRule.machine_id == machine_id)
        .order_by(MonitoringRule.id.desc())
        .limit(10)
    ).all()
    readings = db.scalars(
        select(SensorReading)
        .where(SensorReading.machine_id == machine_id)
        .order_by(SensorReading.recorded_at.desc(), SensorReading.id.desc())
        .limit(150)
    ).all()
    experience = db.scalars(
        select(ExperienceRecord)
        .where(ExperienceRecord.machine_id == machine_id, ExperienceRecord.record_type != "retired_lesson")
        .order_by(ExperienceRecord.id.asc())
    ).all()
    incidents = db.scalars(
        select(Incident)
        .where(Incident.machine_id == machine_id)
        .order_by(Incident.id.desc())
        .limit(10)
    ).all()
    tickets = db.scalars(
        select(DemoTicket)
        .where(DemoTicket.machine_id == machine_id)
        .order_by(DemoTicket.id.desc())
        .limit(10)
    ).all()
    handovers = db.scalars(
        select(ShiftHandover)
        .where(ShiftHandover.machine_id == machine_id)
        .order_by(ShiftHandover.id.desc())
        .limit(5)
    ).all()
    jobs = db.scalars(
        select(DurableJob).where(DurableJob.payload_json["machine_id"].as_string() == machine_id).order_by(DurableJob.id.desc()).limit(12)
    ).all()
    audit_logs = db.scalars(
        select(AuditLog).order_by(AuditLog.id.desc()).limit(20)
    ).all()
    acknowledgements = db.scalars(select(AuditLog).where(
        AuditLog.entity_type == "incident", AuditLog.action == "incident_acknowledged",
        AuditLog.entity_id.in_([str(incident.id) for incident in incidents]),
    )).all()
    acknowledged_by = {item.entity_id: item.actor for item in acknowledgements}

    cfg = get_settings()
    result = {
        "sarvam_mode": "live" if cfg.has_live_sarvam_key else "demo_fallback",
        "machine": {
            "id": machine.id,
            "name": machine.name,
            "line": machine.line,
            "status": machine.status,
            "approved_limits": machine.approved_limits_json,
            "allowed_actions": machine.allowed_actions_json,
        },
        "rules": [RuleOut.model_validate(r).model_dump() for r in rules],
        "readings": [
            {
                "id": r.id,
                "metric": r.metric,
                "value": r.value,
                "recorded_at": ensure_utc(r.recorded_at).isoformat(),
                "source": r.source,
            }
            for r in reversed(readings)
        ],
        "experience_records": [
            {
                "id": e.id,
                "title": e.title,
                "summary": e.summary if e.consent_granted else "",
                "author_name": e.author_name,
                "language_code": e.language_code,
                "record_type": e.record_type,
                "consent_granted": e.consent_granted,
                "reviewed_by": e.reviewed_by,
                "tags": e.tags_json,
            }
            for e in experience
        ],
        "incidents": [
            {
                "id": inc.id,
                "incident_key": inc.incident_key,
                "rule_id": inc.rule_id,
                "status": inc.status,
                "metric": inc.metric,
                "peak_value": inc.peak_value,
                "sustained_seconds": inc.sustained_seconds,
                "window_start": inc.window_start.isoformat(),
                "window_end": inc.window_end.isoformat(),
                "evidence_citations": inc.evidence_citations_json,
                "alert_message": inc.alert_message,
                "assigned_shift": inc.assigned_shift,
                "owner_name": inc.owner_name,
                "acknowledged_by": acknowledged_by.get(str(inc.id)),
                "created_at": inc.created_at.isoformat(),
            }
            for inc in incidents
        ],
        "tickets": [
            {
                "id": t.id,
                "ticket_key": t.ticket_key,
                "ticket_number": t.ticket_number,
                "incident_id": t.incident_id,
                "priority": t.priority,
                "title": t.title,
                "description": t.description,
                "evidence": t.evidence_json,
                "status": t.status,
                "external_system": t.external_system,
                "created_at": t.created_at.isoformat(),
            }
            for t in tickets
        ],
        "handovers": [HandoverOut.model_validate(h).model_dump() for h in handovers],
        "jobs": [
            {
                "id": j.id,
                "job_type": j.job_type,
                "status": j.status,
                "attempts": j.attempts,
                "locked_by": j.locked_by,
                "last_error": j.last_error,
                "result": j.result_json,
                "created_at": j.created_at.isoformat(),
            }
            for j in jobs
        ],
        "audit_logs": [
            {
                "id": a.id,
                "actor": a.actor,
                "role": a.role,
                "action": a.action,
                "entity_type": a.entity_type,
                "entity_id": a.entity_id,
                "details": {k: v for k, v in a.details_json.items() if k not in {"author_key", "version_digest"}},
                "created_at": a.created_at.isoformat(),
            }
            for a in audit_logs if not auth.INTEGRATED or a.details_json.get("machine_id") == machine_id
        ],
    }
    if auth.INTEGRATED:
        from app.integration import workspace_incidents
        result["incidents"] = workspace_incidents(machine_id)
        result["integrated"] = True
        result["machine"]["status"] = "alerting" if any(
            item["status"] == "open" for item in result["incidents"]) else "watching"
    return result


@router.post("/api/demo/reset", dependencies=[Depends(auth.supervisor)])
def reset_demo(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Reset transactional demo state while keeping seeded Machine 12 and Experience Twin."""
    if auth.LOCAL_OPEN or auth.INTEGRATED:
        raise HTTPException(404, "Demo reset is disabled in the local workspace.")
    db.execute(delete(ShiftHandover))
    db.execute(delete(DemoTicket))
    db.execute(delete(Incident))
    db.execute(delete(DurableJob))
    db.execute(delete(MonitoringRule))
    db.execute(delete(SensorReading))
    db.execute(delete(AuditLog))
    machine = db.get(Machine, "M-12")
    if machine is not None:
        machine.status = "nominal"
    db.commit()
    seed_demo_data(db)
    return {"reset": True, "machine_id": "M-12"}


SIGNALS = {
    "vibration_mm_s": ("Vibration", "mm/s"),
    "temperature_c": ("Temperature", "C"),
    "pressure_bar": ("Pressure", "bar"),
    "speed_rpm": ("Speed", "rpm"),
    "current_a": ("Current", "A"),
    "flow_l_min": ("Flow", "L/min"),
}


class Registration(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, allow_inf_nan=False, extra="forbid")
    id: str = Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$")
    name: str = Field(min_length=1, max_length=160)
    line: str = Field(min_length=1, max_length=120)
    site: str = Field(default="Local", min_length=1, max_length=100)
    industry: str = Field(default="General", min_length=1, max_length=80)
    equipment_ref: str | None = Field(default=None, max_length=80)
    source: Literal["simulation", "gateway"] = "simulation"
    metric: str = "vibration_mm_s"
    limit: float = Field(gt=0, le=10000)


@router.post("/api/workspace/machine", status_code=201, dependencies=[Depends(auth.supervisor)])
def register_machine(body: Registration, db: Session = Depends(get_db)):
    if body.metric not in SIGNALS:
        raise HTTPException(422, "Unsupported signal.")
    if db.get(Machine, body.id):
        raise HTTPException(409, "Machine ID already registered.")
    label, unit = SIGNALS[body.metric]
    db.add(Machine(id=body.id, name=body.name, line=body.line,
        approved_limits_json={body.metric: {"label": label, "unit": unit,
            "min": body.limit, "max": body.limit, "default_approved": body.limit}},
        allowed_actions_json=["notify_maintenance", "open_demo_erp_ticket", "escalate_shift_handover"]))
    try:
        db.flush()
        if auth.INTEGRATED:
            site, line, site_code, line_code = db.info["scope"]
            if body.site != site_code or body.line != line_code:
                raise HTTPException(403, "Register equipment within your assigned site and line.")
            db.add(MachineScope(machine_id=body.id, site_id=site, line_id=line))
        db.add(AssetProfile(machine_id=body.id, site=body.site, industry=body.industry,
                            equipment_ref=body.equipment_ref or None, source=body.source))
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Registration conflicts with an existing asset.")
    return {"id": body.id}


@router.get("/api/workspace/fleet", dependencies=[Depends(auth.current_user)])
def fleet(db: Session = Depends(get_db)):
    latest = (select(SensorReading.id).where(SensorReading.machine_id == Machine.id)
              .order_by(SensorReading.recorded_at.desc(), SensorReading.id.desc())
              .limit(1).correlate(Machine).scalar_subquery())
    rows = db.execute(select(Machine, AssetProfile, SensorReading)
                      .outerjoin(AssetProfile, AssetProfile.machine_id == Machine.id)
                      .outerjoin(SensorReading, SensorReading.id == latest)
                      .order_by(AssetProfile.site, Machine.line, Machine.id))
    return [{"id": m.id, "name": m.name, "line": m.line,
             "site": profile.site if profile else "site-1",
             "industry": profile.industry if profile else "General",
             "equipment_ref": profile.equipment_ref if profile else None,
             "source": profile.source if profile else "legacy",
             "signals": m.approved_limits_json,
             "latest": {"metric": r.metric, "value": r.value, "at": ensure_utc(r.recorded_at)}
                       if r else None} for m, profile, r in rows]
