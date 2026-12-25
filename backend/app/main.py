from asyncio import to_thread
from collections import deque
from contextlib import asynccontextmanager
from threading import Event, Lock, Thread
from time import monotonic
from typing import Any

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import delete, func, select, text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import SessionLocal, get_db, init_db
from app.engine import (
    build_rule_readback,
    build_simulated_telemetry,
    record_audit,
    retrieve_cited_evidence,
    run_replay_suite,
    validate_rule_draft,
)
from app.models import (
    AuditLog,
    DemoTicket,
    DurableJob,
    ExperienceRecord,
    Incident,
    Machine,
    MonitoringRule,
    SensorReading,
    ShiftHandover,
    utcnow,
)
from app.queue import enqueue_job, process_one_job
from app.sarvam_client import SarvamClient
from app.schemas import (
    ApprovalRequest,
    DraftRuleRequest,
    HandoverOut,
    HandoverRequest,
    ReplayRequest,
    ReplayResponse,
    RuleOut,
    SimulateTelemetryRequest,
    SimulateTelemetryResponse,
    SpeakRequest,
    SpeakResponse,
    TranscribeRequest,
    TranscribeResponse,
)
from app.seed import seed_demo_data
from app.worker import run_worker_loop


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    with SessionLocal() as db:
        seed_demo_data(db)
    if not get_settings().embedded_worker:
        yield
        return
    stop = Event()
    worker = Thread(target=run_worker_loop, args=(stop,), daemon=True)
    worker.start()
    try:
        yield
    finally:
        stop.set()
        await to_thread(worker.join, 5)


settings = get_settings()
app = FastAPI(
    title="Kriyant — Voice-Programmable Factory Memory API",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

live_ai_paths = frozenset({"/api/voice/transcribe-audio", "/api/voice/speak", "/api/rules/draft", "/api/handovers"})
live_ai_requests: deque[float] = deque()
live_ai_lock = Lock()


@app.middleware("http")
async def limit_live_ai_requests(request: Request, call_next):
    if settings.has_live_sarvam_key and request.method == "POST" and request.url.path.rstrip("/") in live_ai_paths:
        now = monotonic()
        with live_ai_lock:
            while live_ai_requests and now - live_ai_requests[0] >= 3600:
                live_ai_requests.popleft()
            if len(live_ai_requests) >= 60:
                return JSONResponse({"detail": "The shared demo has reached its hourly voice and AI limit."}, status_code=429)
            live_ai_requests.append(now)
    return await call_next(request)


def get_sarvam_client() -> SarvamClient:
    return SarvamClient(get_settings())


@app.get("/api/health")
def health(db: Session = Depends(get_db)) -> dict[str, Any]:
    db.execute(text("SELECT 1"))
    cfg = get_settings()
    pending_jobs = db.scalar(
        select(func.count()).select_from(DurableJob).where(DurableJob.status == "pending")
    )
    return {
        "status": "ok",
        "database": "connected",
        "pending_jobs": pending_jobs or 0,
        "sarvam_mode": "live" if cfg.has_live_sarvam_key else "demo_fallback",
        "models": {
            "saaras": cfg.sarvam_saaras_model,
            "rule_draft": cfg.sarvam_105b_model,
            "token_factory_handover": cfg.sarvam_token_factory_model,
            "bulbul": cfg.sarvam_bulbul_model,
        },
    }


@app.get("/api/workspace")
def get_workspace(machine_id: str = "M-12", db: Session = Depends(get_db)) -> dict[str, Any]:
    machine = db.get(Machine, machine_id)
    if machine is None:
        machine = seed_demo_data(db)

    rules = db.scalars(
        select(MonitoringRule)
        .where(MonitoringRule.machine_id == machine_id)
        .order_by(MonitoringRule.id.desc())
        .limit(10)
    ).all()
    readings = db.scalars(
        select(SensorReading)
        .where(SensorReading.machine_id == machine_id)
        .order_by(SensorReading.recorded_at.asc())
        .limit(50)
    ).all()
    experience = db.scalars(
        select(ExperienceRecord)
        .where(ExperienceRecord.machine_id == machine_id)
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
        select(DurableJob).order_by(DurableJob.id.desc()).limit(12)
    ).all()
    audit_logs = db.scalars(
        select(AuditLog).order_by(AuditLog.id.desc()).limit(20)
    ).all()

    cfg = get_settings()
    return {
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
                "recorded_at": r.recorded_at.isoformat(),
                "source": r.source,
            }
            for r in readings
        ],
        "experience_records": [
            {
                "id": e.id,
                "title": e.title,
                "summary": e.summary,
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
                "details": a.details_json,
                "created_at": a.created_at.isoformat(),
            }
            for a in audit_logs
        ],
    }


@app.post("/api/voice/transcribe", response_model=TranscribeResponse)
def transcribe_sample(
    req: TranscribeRequest,
    sarvam: SarvamClient = Depends(get_sarvam_client),
) -> TranscribeResponse:
    result = sarvam.transcribe(
        language_code=req.language_code,
        sample_scenario=req.sample_scenario,
        override_transcript=req.override_transcript,
    )
    return TranscribeResponse(**result)


@app.post("/api/voice/transcribe-audio", response_model=TranscribeResponse)
async def transcribe_audio_file(
    language_code: str = Form(default="hi-IN"),
    file: UploadFile = File(...),
    sarvam: SarvamClient = Depends(get_sarvam_client),
) -> TranscribeResponse:
    audio_bytes = await file.read(10 * 1024 * 1024 + 1)
    if not audio_bytes:
        raise HTTPException(status_code=400, detail="Record or upload an audio clip first.")
    if len(audio_bytes) > 10 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="Use an audio clip under 10 MB.")
    result = await to_thread(
        sarvam.transcribe,
        language_code=language_code,
        audio_bytes=audio_bytes,
        filename=file.filename or "recording.wav",
        content_type=(file.content_type or "audio/wav").split(";", 1)[0],
    )
    if settings.has_live_sarvam_key and result["provider"] != "sarvam_saaras_live":
        raise HTTPException(status_code=502, detail="Saaras could not transcribe that clip. Try again or type the instruction.")
    return TranscribeResponse(**result)


@app.post("/api/voice/speak", response_model=SpeakResponse)
def speak_text(
    req: SpeakRequest,
    sarvam: SarvamClient = Depends(get_sarvam_client),
) -> SpeakResponse:
    result = sarvam.synthesize_speech_bulbul(text=req.text, language_code=req.language_code)
    return SpeakResponse(**result)


@app.post("/api/rules/draft", response_model=RuleOut)
def draft_rule(
    req: DraftRuleRequest,
    db: Session = Depends(get_db),
    sarvam: SarvamClient = Depends(get_sarvam_client),
) -> RuleOut:
    machine = db.get(Machine, req.machine_id)
    if machine is None:
        raise HTTPException(status_code=404, detail=f"Machine '{req.machine_id}' not found.")

    effective_transcript = (req.corrected_transcript or req.raw_transcript).strip()
    parsed = sarvam.draft_structured_rule(
        transcript=effective_transcript,
        machine_id=machine.id,
        language_code=req.language_code,
        approved_limits=machine.approved_limits_json,
        allowed_actions=machine.allowed_actions_json,
    )

    metric = parsed.get("metric")
    operator = parsed.get("operator") or ">"
    threshold = req.explicit_threshold if req.explicit_threshold is not None else parsed.get("threshold")
    duration_seconds = (
        req.explicit_duration_seconds
        if req.explicit_duration_seconds is not None
        else parsed.get("duration_seconds")
    )
    actions = req.explicit_actions if req.explicit_actions is not None else (parsed.get("actions") or [])

    is_valid, errors, unit = validate_rule_draft(
        machine,
        metric=metric,
        operator=operator,
        threshold=threshold,
        duration_seconds=duration_seconds,
        actions=actions,
    )

    prev_version = db.scalar(
        select(func.max(MonitoringRule.version)).where(MonitoringRule.machine_id == machine.id)
    )
    next_version = (prev_version or 0) + 1
    rule_code = f"RULE-{machine.id}-V{next_version}"
    readback = build_rule_readback(
        machine,
        metric=metric,
        operator=operator,
        threshold=threshold,
        unit=unit,
        duration_seconds=duration_seconds,
        actions=actions,
        validation_errors=errors,
    )

    rule = MonitoringRule(
        rule_code=rule_code,
        version=next_version,
        machine_id=machine.id,
        author_name=req.author_name,
        author_role=req.author_role,
        language_code=req.language_code,
        raw_transcript=req.raw_transcript.strip(),
        corrected_transcript=effective_transcript,
        metric=metric,
        operator=operator,
        threshold=threshold,
        unit=unit,
        duration_seconds=duration_seconds,
        max_gap_seconds=get_settings().worker_max_gap_seconds,
        actions_json=actions,
        status="validated" if is_valid else "needs_clarification",
        validation_errors_json=errors,
        readback_text=readback,
        draft_provider=parsed.get("provider", "sarvam_105b"),
    )
    db.add(rule)
    db.flush()

    record_audit(
        db,
        actor=req.author_name,
        role=req.author_role,
        action="rule_drafted",
        entity_type="monitoring_rule",
        entity_id=str(rule.id),
        details={
            "rule_code": rule.rule_code,
            "status": rule.status,
            "validation_errors": errors,
            "provider": rule.draft_provider,
        },
    )
    db.commit()
    db.refresh(rule)
    return RuleOut.model_validate(rule)


@app.post("/api/rules/{rule_id}/replay", response_model=ReplayResponse)
def replay_rule(
    rule_id: int,
    req: ReplayRequest,
    db: Session = Depends(get_db),
) -> ReplayResponse:
    rule = db.get(MonitoringRule, rule_id)
    if rule is None:
        raise HTTPException(status_code=404, detail="Rule not found.")
    if rule.validation_errors_json or rule.status == "needs_clarification":
        raise HTTPException(
            status_code=400,
            detail="Rule draft has unresolved validation errors and cannot be replayed.",
        )

    passed, results = run_replay_suite(rule, scenario=req.scenario, custom_points=req.custom_points)
    rule.replay_passed = passed
    rule.replay_summary_json = {
        "scenario": req.scenario,
        "passed": passed,
        "results": [r.model_dump() for r in results],
    }
    if passed and rule.status in ("validated", "replayed"):
        rule.status = "replayed"

    record_audit(
        db,
        actor=rule.author_name,
        role=rule.author_role,
        action="rule_replayed",
        entity_type="monitoring_rule",
        entity_id=str(rule.id),
        details={"scenario": req.scenario, "passed": passed},
    )
    db.commit()
    db.refresh(rule)
    return ReplayResponse(
        rule_id=rule.id,
        replay_passed=passed,
        results=results,
        rule_status=rule.status,
    )


@app.post("/api/rules/{rule_id}/approval", response_model=RuleOut)
def approve_or_reject_rule(
    rule_id: int,
    req: ApprovalRequest,
    db: Session = Depends(get_db),
) -> RuleOut:
    if req.supervisor_role.lower() != "supervisor":
        raise HTTPException(
            status_code=403,
            detail="Only a supervisor role may approve or reject a monitoring rule.",
        )

    rule = db.get(MonitoringRule, rule_id)
    if rule is None:
        raise HTTPException(status_code=404, detail="Rule not found.")

    if req.decision == "reject":
        rule.status = "rejected"
        rule.approved_by = req.supervisor_name
        rule.approved_at = utcnow()
        record_audit(
            db,
            actor=req.supervisor_name,
            role=req.supervisor_role,
            action="rule_rejected",
            entity_type="monitoring_rule",
            entity_id=str(rule.id),
            details={"notes": req.notes or ""},
        )
        db.commit()
        db.refresh(rule)
        return RuleOut.model_validate(rule)

    if rule.validation_errors_json or rule.status == "needs_clarification":
        raise HTTPException(
            status_code=400,
            detail="Cannot activate a rule draft with validation errors.",
        )
    if not rule.replay_passed:
        raise HTTPException(
            status_code=400,
            detail="Cannot approve rule before simulated replay has passed.",
        )

    # Supersede older active rules for this machine
    old_active = db.scalars(
        select(MonitoringRule).where(
            MonitoringRule.machine_id == rule.machine_id,
            MonitoringRule.status == "active",
            MonitoringRule.id != rule.id,
        )
    ).all()
    for prev in old_active:
        prev.status = "superseded"

    rule.status = "active"
    rule.approved_by = req.supervisor_name
    rule.approved_at = utcnow()

    machine = db.get(Machine, rule.machine_id)
    if machine is not None:
        machine.status = "watching"

    record_audit(
        db,
        actor=req.supervisor_name,
        role=req.supervisor_role,
        action="rule_approved_and_activated",
        entity_type="monitoring_rule",
        entity_id=str(rule.id),
        details={"rule_code": rule.rule_code, "notes": req.notes or ""},
    )
    db.commit()
    db.refresh(rule)
    return RuleOut.model_validate(rule)


@app.post("/api/simulator/telemetry", response_model=SimulateTelemetryResponse)
def simulate_telemetry(
    req: SimulateTelemetryRequest,
    db: Session = Depends(get_db),
) -> SimulateTelemetryResponse:
    machine = db.get(Machine, req.machine_id)
    if machine is None:
        raise HTTPException(status_code=404, detail=f"Machine '{req.machine_id}' not found.")

    active_rule = db.scalar(
        select(MonitoringRule)
        .where(MonitoringRule.machine_id == req.machine_id, MonitoringRule.status == "active")
        .order_by(MonitoringRule.version.desc())
    )
    metric = (active_rule.metric if active_rule and active_rule.metric else "vibration_mm_s")
    threshold = float(active_rule.threshold if active_rule and active_rule.threshold is not None else 7.5)

    if req.clear_previous_readings and req.scenario != "recovery_repeat":
        db.execute(
            delete(SensorReading).where(
                SensorReading.machine_id == req.machine_id,
                SensorReading.metric == metric,
            )
        )

    readings = build_simulated_telemetry(
        machine_id=req.machine_id,
        metric=metric,
        scenario=req.scenario,
        threshold=threshold,
    )
    db.add_all(readings)

    job = enqueue_job(
        db,
        job_type="evaluate_rule",
        payload={
            "machine_id": req.machine_id,
            "rule_id": active_rule.id if active_rule else None,
            "scenario": req.scenario,
        },
    )
    record_audit(
        db,
        actor="telemetry-simulator",
        role="system",
        action="telemetry_injected",
        entity_type="machine",
        entity_id=req.machine_id,
        details={"scenario": req.scenario, "readings": len(readings), "job_id": job.id},
    )
    db.commit()

    worker_result: dict[str, Any] | None = None
    if req.process_immediately:
        worker_result = process_one_job(db, worker_id="api-inline-tick")

    return SimulateTelemetryResponse(
        machine_id=req.machine_id,
        scenario=req.scenario,
        readings_inserted=len(readings),
        job_id=job.id,
        worker_result=worker_result,
    )


@app.post("/api/worker/tick")
def worker_tick(db: Session = Depends(get_db)) -> dict[str, Any]:
    result = process_one_job(db, worker_id="manual-worker-tick")
    if result is None:
        return {"processed": False, "message": "No pending durable jobs in queue."}
    return {"processed": True, "result": result}


@app.post("/api/handovers", response_model=HandoverOut)
def create_shift_handover(
    req: HandoverRequest,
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

    summary_res = sarvam.generate_grounded_handover_summary(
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
    )

    spoken_text = summary_res["summary"]
    audio_base64: str | None = None
    audio_provider = "disabled"
    if req.speak_aloud:
        tts_res = sarvam.synthesize_speech_bulbul(text=spoken_text, language_code=req.language_code)
        audio_base64 = tts_res["audio_base64"]
        audio_provider = tts_res["provider"]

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
        spoken_text=spoken_text,
        audio_base64=audio_base64,
        audio_provider=audio_provider,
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
        actor=req.outgoing_owner,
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


@app.post("/api/demo/reset")
def reset_demo(db: Session = Depends(get_db)) -> dict[str, Any]:
    """Reset transactional demo state while keeping seeded Machine 12 and Experience Twin."""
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
