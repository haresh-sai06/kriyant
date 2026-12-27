from typing import Any
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import auth
from app.review import author_key, creation_event, require_peer
from app.database import get_db
from app.dependencies import get_sarvam_client
from app.engine import record_audit
from app.models import ExperienceRecord, Machine, utcnow
from app.schemas import LanguageCode
from app.sarvam_client import SarvamClient
from app.schemas import ExperienceDraft, ExperienceReview

router = APIRouter()


@router.get("/api/twins/{machine_id}/experience")
def search_experience(
    machine_id: str,
    q: str = Query(default="", max_length=120),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    if db.get(Machine, machine_id) is None:
        raise HTTPException(status_code=404, detail="Machine not found.")
    items = db.scalars(
        select(ExperienceRecord).where(ExperienceRecord.machine_id == machine_id)
        .order_by(ExperienceRecord.created_at.desc(), ExperienceRecord.id)
    )
    query = q.strip().casefold()
    return [
        {
            "id": item.id, "title": item.title, "summary": item.summary,
            "author_name": item.author_name, "language_code": item.language_code,
            "record_type": item.record_type, "consent_granted": item.consent_granted,
            "reviewed_by": item.reviewed_by, "tags": item.tags_json,
        }
        for item in items if item.reviewed_by and item.consent_granted and item.record_type != "retired_lesson" and query in
        f"{item.id} {item.title} {item.summary} {' '.join(item.tags_json)}".casefold()
    ]


@router.post("/api/twins/{machine_id}/experience/{record_id}/translate")
def translate_experience(
    machine_id: str, record_id: str,
    language: LanguageCode = Query(),
    db: Session = Depends(get_db), sarvam: SarvamClient = Depends(get_sarvam_client),
) -> dict[str, str]:
    record = db.get(ExperienceRecord, record_id)
    if record is None or record.machine_id != machine_id or not record.consent_granted or not record.reviewed_by or record.record_type == "retired_lesson":
        raise HTTPException(status_code=404, detail="Reviewed experience record not found.")
    if record.language_code == language:
        return {"text": record.summary, "provider": "source"}
    translated = sarvam.translate_lesson(record.summary, record.language_code, language)
    if translated is None:
        raise HTTPException(status_code=503, detail="Sarvam Translate could not complete this request.")
    return {"text": translated, "provider": "sarvam-translate:v1"}


@router.post("/api/twins/{machine_id}/experience", status_code=201)
def capture_experience(machine_id: str, req: ExperienceDraft, user=Depends(auth.current_user), db: Session = Depends(get_db)) -> dict[str, str]:
    if db.get(Machine, machine_id) is None:
        raise HTTPException(status_code=404, detail="Machine not found.")
    if not req.consent_granted:
        raise HTTPException(status_code=422, detail="Consent is required to save this lesson.")
    record_id = f"EXP-{uuid4().hex[:12].upper()}"
    db.add(ExperienceRecord(
        id=record_id, machine_id=machine_id, title=req.title, summary=req.summary,
        author_name=user.name, language_code=req.language_code,
        record_type="operator_lesson", consent_granted=True,
        tags_json=[f"Reference: {req.reference}"] if req.reference else [],
    ))
    record_audit(db, actor=user.name, role=user.role, action="lesson_captured",
                 entity_type="experience_record", entity_id=record_id, details={"subject": auth.subject(user), "machine_id": machine_id, "author_key": author_key(user)})
    db.commit()
    return {"id": record_id, "status": "pending_review"}


@router.post("/api/twins/{machine_id}/experience/{record_id}/review")
def review_experience(
    machine_id: str, record_id: str, req: ExperienceReview, user=Depends(auth.supervisor), db: Session = Depends(get_db),
) -> dict[str, str]:
    if not auth.LOCAL_OPEN and req.role != "supervisor":
        raise HTTPException(status_code=403, detail="A supervisor must review the lesson.")
    record = db.get(ExperienceRecord, record_id)
    if record is None or record.machine_id != machine_id or not record.consent_granted or record.record_type == "retired_lesson":
        raise HTTPException(status_code=404, detail="Consented experience record not found.")
    require_peer(creation_event(db, "experience_record", record_id, "lesson_captured"), user, record.author_name)
    if not record.reviewed_by:
        record.reviewed_by = user.name
        record.reviewed_at = utcnow()
        record_audit(db, actor=user.name, role=user.role, action="lesson_reviewed",
                     entity_type="experience_record", entity_id=record_id, details={"subject": auth.subject(user), "machine_id": machine_id})
        db.commit()
    return {"id": record_id, "status": "reviewed"}


@router.post("/api/twins/{machine_id}/experience/{record_id}/retire")
def retire_experience(
    machine_id: str, record_id: str, req: ExperienceReview, user=Depends(auth.supervisor), db: Session = Depends(get_db),
) -> dict[str, str]:
    if not auth.LOCAL_OPEN and req.role != "supervisor":
        raise HTTPException(status_code=403, detail="A supervisor must retire the lesson.")
    record = db.scalar(select(ExperienceRecord).where(
        ExperienceRecord.id == record_id, ExperienceRecord.machine_id == machine_id,
    ).with_for_update())
    if record is None or record.record_type not in {"operator_lesson", "retired_lesson"}:
        raise HTTPException(status_code=404, detail="Operator lesson not found.")
    if record.record_type != "retired_lesson":
        if auth.INTEGRATED:
            from app.integration import key, ops
            with ops.init_v1()() as ledger, ledger.begin():
                lesson = ledger.get(ops.Lesson, key("experience", record_id))
                if lesson:
                    lesson.status, lesson.retired_at = "retired", ops.utcnow()
        record.record_type = "retired_lesson"
        record_audit(db, actor=user.name, role=user.role, action="lesson_retired",
                     entity_type="experience_record", entity_id=record_id, details={"subject": auth.subject(user), "machine_id": machine_id})
        db.commit()
    return {"id": record_id, "status": "retired"}
