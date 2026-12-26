"""Phase 1 access and shift routes: health, queues, assignments, audit."""

from datetime import datetime

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.orm import Session

from app.v1.auth import ASSIGN_ROLES, AUDIT_ROLES, READ_ROLES, Principal, require_roles
from app.v1.errors import V1Error, trace_id
from app.v1.idempotency import IdempotencySlot, idempotency_slot
from app.v1.store import (
    Actor,
    create_assignment,
    database_ready,
    get_v1_db,
    list_assignments,
    list_audit,
    list_queues,
    resolve_duty,
)

router = APIRouter(prefix="/v1", tags=["access-shifts"])


class AssignmentIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    lineId: str = Field(min_length=1)
    queueId: str = Field(min_length=1)
    ownerId: str | None = None
    startsAt: datetime
    endsAt: datetime


def actor_for(principal: Principal, request: Request) -> Actor:
    return Actor(
        user_id=principal.user_id,
        site_id=principal.site_id,
        site_code=principal.site_code,
        line_id=principal.line_id,
        trace_id=trace_id(request),
    )


@router.get("/health")
def health(db: Session = Depends(get_v1_db)):
    try:
        database_ready(db)
    except Exception as exc:
        raise V1Error(503, "unavailable", "Database is not ready.") from exc
    return {"ready": True}


@router.get("/queues")
def queues(
    request: Request,
    cursor: str | None = None,
    siteId: str | None = None,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return list_queues(db, actor_for(principal, request), cursor, siteId)


@router.get("/assignments/resolve")
def assignment_duty(
    request: Request,
    lineId: str,
    assetId: str,
    at: datetime,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return resolve_duty(db, actor_for(principal, request), line_ref=lineId, asset_ref=assetId, at_time=at)


@router.get("/assignments")
def assignments(
    request: Request,
    cursor: str | None = None,
    siteId: str | None = None,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return list_assignments(db, actor_for(principal, request), cursor, siteId)


@router.post("/assignments", status_code=201)
def post_assignment(
    body: AssignmentIn,
    request: Request,
    principal: Principal = Depends(require_roles(*ASSIGN_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return slot.replay()
    payload = create_assignment(
        db,
        actor_for(principal, request),
        line_ref=body.lineId,
        queue_ref=body.queueId,
        owner_ref=body.ownerId,
        starts_at=body.startsAt,
        ends_at=body.endsAt,
    )
    slot.save(db, principal, 201, payload)
    db.commit()
    return JSONResponse(status_code=201, content=payload)


@router.get("/audit")
def audit(
    request: Request,
    cursor: str | None = None,
    siteId: str | None = None,
    principal: Principal = Depends(require_roles(*AUDIT_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return list_audit(db, actor_for(principal, request), cursor, siteId)
