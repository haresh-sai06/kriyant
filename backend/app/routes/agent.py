from asyncio import to_thread

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app import auth
from app.database import get_db
from app.engine import build_rule_readback, record_audit, run_replay_suite, validate_rule_draft
from app.models import Machine, MonitoringRule, utcnow
from app.sarvam_client import SarvamClient
from app.schemas import (
    ApprovalRequest, DraftRuleRequest, ReplayRequest, ReplayResponse, RuleOut,
    SpeakRequest, SpeakResponse, TranscribeRequest, TranscribeResponse,
)
from app.dependencies import get_sarvam_client

router = APIRouter()


@router.post("/api/voice/transcribe", response_model=TranscribeResponse)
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


@router.post("/api/voice/transcribe-audio", response_model=TranscribeResponse)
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
    if sarvam.settings.has_live_sarvam_key and result["provider"] != "sarvam_saaras_live":
        raise HTTPException(status_code=502, detail="Saaras could not transcribe that clip. Try again or type the instruction.")
    return TranscribeResponse(**result)


@router.post("/api/voice/speak", response_model=SpeakResponse)
def speak_text(
    req: SpeakRequest,
    sarvam: SarvamClient = Depends(get_sarvam_client),
) -> SpeakResponse:
    result = sarvam.synthesize_speech_bulbul(text=req.text, language_code=req.language_code)
    return SpeakResponse(**result)


@router.post("/api/rules/draft", response_model=RuleOut)
def draft_rule(
    req: DraftRuleRequest,
    user=Depends(auth.current_user),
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
        author_name=user.name,
        author_role=user.role,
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
        actor=user.name,
        role=user.role,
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


@router.post("/api/rules/{rule_id}/replay", response_model=ReplayResponse)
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


@router.post("/api/rules/{rule_id}/approval", response_model=RuleOut)
def approve_or_reject_rule(
    rule_id: int,
    req: ApprovalRequest,
    user=Depends(auth.supervisor),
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
        rule.approved_by = user.name
        rule.approved_at = utcnow()
        record_audit(
            db,
            actor=user.name,
            role=user.role,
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
    if rule.status == "active":
        return RuleOut.model_validate(rule)
    if rule.status != "replayed":
        raise HTTPException(status_code=409, detail="This rule version is no longer awaiting approval.")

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
    rule.approved_by = user.name
    rule.approved_at = utcnow()

    machine = db.get(Machine, rule.machine_id)
    if machine is not None:
        machine.status = "watching"

    record_audit(
        db,
        actor=user.name,
        role=user.role,
        action="rule_approved_and_activated",
        entity_type="monitoring_rule",
        entity_id=str(rule.id),
        details={"rule_code": rule.rule_code, "notes": req.notes or ""},
    )
    db.commit()
    db.refresh(rule)
    return RuleOut.model_validate(rule)


@router.post("/api/agent/instructions", response_model=RuleOut, status_code=201)
def program_agent(
    req: DraftRuleRequest,
    user=Depends(auth.current_user),
    db: Session = Depends(get_db),
    sarvam: SarvamClient = Depends(get_sarvam_client),
) -> RuleOut:
    """Persist the instruction, prepare a rule, and test it before human approval."""
    draft = draft_rule(req, user, db, sarvam)
    if draft.status != "validated":
        return draft
    replay_rule(draft.id, ReplayRequest(), db)
    return RuleOut.model_validate(db.get(MonitoringRule, draft.id))
