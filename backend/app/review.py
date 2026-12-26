"""Bind peer review to the signed-in account without exposing its email in audit responses."""
from hashlib import sha256

from fastapi import HTTPException
from sqlalchemy import select

from app.models import AuditLog
from app import auth


def author_key(account):
    identity = (account.email or account.name).strip().casefold()
    return sha256(identity.encode()).hexdigest()


def creation_event(db, kind, entity_id, action):
    return db.scalar(select(AuditLog).where(
        AuditLog.entity_type == kind, AuditLog.entity_id == str(entity_id),
        AuditLog.action == action,
    ).order_by(AuditLog.id.desc()).limit(1))


def require_peer(event, account, original_name):
    if auth.LOCAL_OPEN:
        return
    key = event.details_json.get("author_key") if event else None
    if key == author_key(account) or account.name.strip().casefold() == original_name.strip().casefold():
        raise HTTPException(403, "A different supervisor must review this version.")
