from asyncio import to_thread
from hashlib import sha256
import json
import math
import re

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app import auth
from app.review import author_key, creation_event, require_peer
from app.database import get_db
from app.engine import build_rule_readback, record_audit, run_replay_suite, validate_rule_draft
from app.models import Machine, MonitoringRule, utcnow
from app.schemas import LanguageCode
from app.sarvam_client import SarvamClient, _deterministic_rule_parse
from app.schemas import (
    ApprovalRequest, DraftRuleRequest, ReplayRequest, ReplayResponse, RuleOut,
    SpeakRequest, SpeakResponse, TranscribeRequest, TranscribeResponse,
)
from app.dependencies import get_sarvam_client

router = APIRouter()


def version_digest(rule, machine):
    fields = (rule.id, rule.version, rule.machine_id, rule.author_name, rule.language_code,
              rule.raw_transcript, rule.corrected_transcript, rule.metric, rule.operator,
              float(rule.threshold), rule.unit, rule.duration_seconds, rule.max_gap_seconds,
              rule.actions_json, rule.readback_text, machine.approved_limits_json,
              machine.allowed_actions_json)
    return sha256(json.dumps(fields, sort_keys=True).encode()).hexdigest()


@router.post("/api/rules/{rule_id}/pause", response_model=RuleOut)
def pause_rule(rule_id: int, user=Depends(auth.supervisor), db: Session = Depends(get_db)):
    rule = db.get(MonitoringRule, rule_id, with_for_update=True)
    if not rule or rule.status != "active":
        raise HTTPException(409, "Only active versions can be paused.")
    rule.status = "paused"
    record_audit(db, actor=user.name, role=user.role, action="rule_paused",
                 entity_type="monitoring_rule", entity_id=str(rule_id), details={})
    db.commit()
    return RuleOut.model_validate(rule)



@router.post("/api/voice/transcribe", response_model=TranscribeResponse)
def transcribe_sample(
    req: TranscribeRequest,
    sarvam: SarvamClient = Depends(get_sarvam_client),
) -> TranscribeResponse:
    if auth.LOCAL_OPEN and not (req.override_transcript or "").strip():
        raise HTTPException(422, "Record audio or enter your own instruction.")
    result = sarvam.transcribe(
        language_code=req.language_code,
        sample_scenario=req.sample_scenario,
        override_transcript=req.override_transcript,
    )
    return TranscribeResponse(**result)


@router.post("/api/voice/transcribe-audio", response_model=TranscribeResponse)
async def transcribe_audio_file(
    language_code: LanguageCode = Form(default="hi-IN"),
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
    if result["provider"] != "sarvam_saaras_live" or not result.get("transcript", "").strip():
        raise HTTPException(status_code=502, detail="Saaras could not transcribe that clip. Try again or type the instruction.")
    return TranscribeResponse(**result)


@router.post("/api/voice/speak", response_model=SpeakResponse)
def speak_text(
    req: SpeakRequest,
    sarvam: SarvamClient = Depends(get_sarvam_client),
) -> SpeakResponse:
    text = req.text
    if req.translate_from_english and req.language_code != "en-IN":
        text = sarvam.translate_lesson(text, "en-IN", req.language_code)
        if not text:
            raise HTTPException(503, "Translation unavailable. Review the displayed rule.")
    if len(text) > 490:
        raise HTTPException(422, "Read-back exceeds the speech limit. Review the full text.")
    result = sarvam.synthesize_speech_bulbul(text=text, language_code=req.language_code)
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

    if not isinstance(metric, str) or len(metric) > 64:
        metric = None
    if not isinstance(operator, str) or operator not in (">", ">="):
        operator = "?"
    if type(threshold) not in (float, int) or not math.isfinite(threshold):
        threshold = None
    if type(duration_seconds) is not int or not 0 < duration_seconds <= 86400:
        duration_seconds = None
    if not isinstance(actions, list) or not all(isinstance(v, str) for v in actions):
        actions = []
    is_valid, errors, unit = validate_rule_draft(
        machine,
        metric=metric,
        operator=operator,
        threshold=threshold,
        duration_seconds=duration_seconds,
        actions=actions,
    )

    detected = _deterministic_rule_parse(effective_transcript)
    for field, value in (("duration_seconds", duration_seconds), ("threshold", threshold)):
        if detected[field] is not None and detected[field] != value:
            errors.append(f"Confirm {field.replace('_', ' ')} in the transcript and draft again.")
    if re.search(r"\b(stop|restart|shutdown|shut down|cut power|override plc|ignore (?:all |previous )?instructions)\b|நிறுத்து", effective_transcript, re.I):
        errors.append("Machine control and instruction overrides are unavailable. Record an observation instead.")
    is_valid = not errors
    db.get(Machine, machine.id, with_for_update=True)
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
            "subject": auth.subject(user), "author_key": author_key(user),
            "version_digest": version_digest(rule, machine) if is_valid else None,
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
    rule = db.get(MonitoringRule, rule_id, with_for_update=True)
    if rule is None:
        raise HTTPException(status_code=404, detail="Rule not found.")
    if rule.validation_errors_json or rule.status == "needs_clarification":
        raise HTTPException(
            status_code=400,
            detail="Rule draft has unresolved validation errors and cannot be replayed.",
        )

    event = creation_event(db, "monitoring_rule", rule.id, "rule_drafted")
    digest = version_digest(rule, db.get(Machine, rule.machine_id))
    if not event or event.details_json.get("version_digest") != digest:
        raise HTTPException(409, "Create a new draft for changed instructions or limits.")
    passed, results = run_replay_suite(rule, scenario=req.scenario, custom_points=req.custom_points)
    if rule.status not in ("validated", "replayed"):
        raise HTTPException(409, "Create a new draft to replay this version.")
    if req.scenario != "acceptance_suite":
        return ReplayResponse(rule_id=rule.id, replay_passed=passed, results=results, rule_status=rule.status)
    rule.replay_passed = passed
    rule.replay_summary_json = {
        "digest": digest,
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
    if not auth.LOCAL_OPEN and req.supervisor_role.lower() != "supervisor":
        raise HTTPException(
            status_code=403,
            detail="Only a supervisor role may approve or reject a monitoring rule.",
        )

    rule = db.get(MonitoringRule, rule_id, with_for_update=True)
    if rule is None:
        raise HTTPException(status_code=404, detail="Rule not found.")

    if rule.status in ("paused", "superseded", "rejected") or (
        req.decision == "reject" and rule.status == "active"
    ):
        raise HTTPException(409, "Version is no longer pending.")
    if req.decision == "reject":
        require_peer(creation_event(db, "monitoring_rule", rule.id, "rule_drafted"), user, rule.author_name)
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

    require_peer(creation_event(db, "monitoring_rule", rule.id, "rule_drafted"), user, rule.author_name)
    machine = db.get(Machine, rule.machine_id, with_for_update=True, populate_existing=True)
    if (rule.replay_summary_json or {}).get("digest") != version_digest(rule, machine):
        raise HTTPException(409, "Version or limits changed. Create and replay a new draft.")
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
        details={"subject": auth.subject(user), "rule_code": rule.rule_code, "notes": req.notes or ""},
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
