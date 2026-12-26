"""Shift handover snapshots (F18 / K12).

A snapshot freezes every open incident and its current owner. Unowned
incidents are listed first. Acceptance records the incoming supervisor
and does not close those incidents.
"""

from datetime import datetime

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.auth import ASSIGN_ROLES, READ_ROLES, Principal, require_roles
from app.v1.errors import V1Error, trace_id
from app.v1.idempotency import IdempotencySlot, idempotency_slot
from app.v1.store import (
    Actor,
    Asset,
    Handover,
    Incident,
    get_v1_db,
    iso_z,
    new_id,
    record_audit,
    unavailable,
    utcnow,
)

router = APIRouter(prefix="/v1", tags=["handovers"])


class HandoverIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    shiftEnd: datetime


class AcceptIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    confirmed: bool


def actor_for(principal: Principal, request: Request) -> Actor:
    return Actor(
        user_id=principal.user_id,
        site_id=principal.site_id,
        site_code=principal.site_code,
        line_id=principal.line_id,
        trace_id=trace_id(request),
    )


def _open_incidents(db: Session, actor: Actor) -> list[Incident]:
    rows = list(
        db.scalars(
            select(Incident).where(Incident.site_id == actor.site_id, Incident.state != "closed")
        )
    )
    visible: list[Incident] = []
    for row in rows:
        asset = db.scalar(select(Asset).where(Asset.site_id == actor.site_id, Asset.id == row.asset_id))
        if asset is None:
            continue
        if actor.line_id and asset.line_id != actor.line_id:
            continue
        visible.append(row)
    visible.sort(key=lambda row: (row.owner_id is not None, row.opened_at.timestamp() if row.opened_at else 0, row.id))
    return visible


def snapshot_for(db: Session, actor: Actor) -> dict:
    rows = _open_incidents(db, actor)
    items = [
        {
            "incidentId": row.id,
            "ownerId": row.owner_id,
            "unowned": row.owner_id is None,
            "assetId": row.asset_id,
            "queueId": row.queue_id,
            "state": row.state,
        }
        for row in rows
    ]
    groups: dict[str | None, list[str]] = {}
    order: list[str | None] = []
    for item in items:
        key = item["ownerId"]
        if key not in groups:
            groups[key] = []
            order.append(key)
    for item in items:
        groups[item["ownerId"]].append(item["incidentId"])
    # Unowned bucket stays first even if the sort already put those rows first.
    order.sort(key=lambda key: (key is not None, key or ""))
    return {
        "incidentIds": [item["incidentId"] for item in items],
        "openIncidents": items,
        "groups": [
            {
                "ownerId": key,
                "unowned": key is None,
                "incidentIds": groups[key],
            }
            for key in order
        ],
        "unownedFirst": True,
    }


def _item(row: Handover) -> dict:
    snapshot = row.snapshot or {}
    return {
        "handoverId": row.id,
        "shiftEnd": iso_z(row.shift_end),
        "incidentIds": list(snapshot.get("incidentIds") or []),
        "groups": snapshot.get("groups") or [],
        "openIncidents": snapshot.get("openIncidents") or [],
        "unownedFirst": bool(snapshot.get("unownedFirst", True)),
        "acceptedBy": row.accepted_by,
        "acceptedAt": iso_z(row.accepted_at) if row.accepted_at else None,
    }


def list_handovers(db: Session, actor: Actor) -> dict:
    rows = list(
        db.scalars(
            select(Handover).where(Handover.site_id == actor.site_id).order_by(Handover.shift_end.desc(), Handover.id)
        )
    )
    live = snapshot_for(db, actor)
    live["shiftEnd"] = None
    return {"items": [_item(row) for row in rows if not actor.line_id or row.snapshot.get("lineId") == actor.line_id], "nextCursor": None, "live": live}


def create_handover(db: Session, actor: Actor, shift_end: datetime) -> dict:
    from app.v1.store import as_utc

    frozen = snapshot_for(db, actor)
    frozen.update(lineId=actor.line_id, createdBy=actor.user_id)
    row = Handover(
        id=new_id(),
        site_id=actor.site_id,
        shift_end=as_utc(shift_end),
        snapshot=frozen,
    )
    db.add(row)
    db.flush()
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="handover.create",
        resource_id=row.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    return _item(row)


def load_handover(db: Session, actor: Actor, handover_id: str) -> Handover:
    row = db.scalar(select(Handover).where(Handover.site_id == actor.site_id, Handover.id == handover_id))
    if row is None or (actor.line_id and row.snapshot.get("lineId") != actor.line_id):
        unavailable(db, actor)
    return row


def accept_handover(db: Session, actor: Actor, row: Handover) -> dict:
    if row.snapshot.get("createdBy") == actor.user_id:
        raise V1Error(403, "forbidden", "An incoming supervisor must accept this handover.")
    if row.accepted_at is not None and row.accepted_by != actor.user_id:
        raise V1Error(409, "conflict", "Handover was already accepted.")
    if row.accepted_at is None:
        row.accepted_by = actor.user_id
        row.accepted_at = utcnow()
        record_audit(
            db,
            site_id=actor.site_id,
            actor_id=actor.user_id,
            action="handover.accept",
            resource_id=row.id,
            result="ok",
            trace_id=actor.trace_id,
        )
    return {"acceptedAt": iso_z(row.accepted_at), "acceptedBy": row.accepted_by, "handoverId": row.id}


@router.get("/handovers")
def get_handovers(
    request: Request,
    principal: Principal = Depends(require_roles(*READ_ROLES)),
    db: Session = Depends(get_v1_db),
):
    return list_handovers(db, actor_for(principal, request))


@router.post("/handovers", status_code=201)
def post_handover(
    body: HandoverIn,
    request: Request,
    principal: Principal = Depends(require_roles(*ASSIGN_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return slot.replay()
    payload = create_handover(db, actor_for(principal, request), body.shiftEnd)
    slot.save(db, principal, 201, payload)
    db.commit()
    return JSONResponse(status_code=201, content=payload)


@router.post("/handovers/{handover_id}/accept")
def post_accept(
    handover_id: str,
    body: AcceptIn,
    request: Request,
    principal: Principal = Depends(require_roles(*ASSIGN_ROLES)),
    slot: IdempotencySlot = Depends(idempotency_slot),
    db: Session = Depends(get_v1_db),
):
    if slot.is_replay:
        return slot.replay()
    if not body.confirmed:
        raise V1Error(422, "invalid", "confirmed must be true.")
    actor = actor_for(principal, request)
    row = load_handover(db, actor, handover_id)
    payload = accept_handover(db, actor, row)
    slot.save(db, principal, 200, payload)
    db.commit()
    return payload


# /v1/ops is included on this already-mounted router so app.main stays unchanged.
# The ops package must not import this module.
from app.v1.ops.router import router as ops_router

router.include_router(ops_router)
