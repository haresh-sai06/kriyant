"""Idempotency-Key binding for /v1 writes.

A key is stored with method, path, site, user and sha256(body) for 24 hours.
The same binding returns the cached response. The same key with a different
body returns 409 and does not apply the second write.
"""

from dataclasses import dataclass
from datetime import timedelta
from hashlib import sha256
from hmac import compare_digest

from fastapi import Depends, Request
from fastapi.responses import JSONResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.auth import Principal, get_principal
from app.v1.errors import V1Error
from app.v1.store import IDEMPOTENCY_TTL_HOURS, IdempotencyKey, as_utc, get_v1_db, utcnow


@dataclass
class IdempotencySlot:
    key: str
    method: str
    path: str
    body_sha256: str
    replay_status: int | None = None
    replay_body: dict | None = None

    @property
    def is_replay(self) -> bool:
        return self.replay_status is not None

    def replay(self) -> JSONResponse:
        return JSONResponse(status_code=self.replay_status or 200, content=self.replay_body or {})

    def save(self, db: Session, principal: Principal, status_code: int, payload: dict) -> None:
        db.add(
            IdempotencyKey(
                site_id=principal.site_id,
                user_id=principal.user_id,
                idem_key=self.key,
                method=self.method,
                path=self.path,
                body_sha256=self.body_sha256,
                status_code=status_code,
                response_json=payload,
                expires_at=utcnow() + timedelta(hours=IDEMPOTENCY_TTL_HOURS),
            )
        )


def _path(request: Request) -> str:
    path = request.url.path
    if len(path) > 1:
        path = path.rstrip("/")
    return path


def _body(value) -> dict:
    if isinstance(value, str):
        import json

        return json.loads(value)
    return value


async def idempotency_slot(
    request: Request,
    principal: Principal = Depends(get_principal),
    db: Session = Depends(get_v1_db),
) -> IdempotencySlot:
    raw_key = request.headers.get("idempotency-key")
    if raw_key is None or not raw_key.strip():
        raise V1Error(400, "bad_request", "Idempotency-Key header is required.")
    key = raw_key.strip()
    if len(key) > 255:
        raise V1Error(422, "invalid", "Idempotency-Key is too long.")
    raw = await request.body()
    digest = sha256(raw).hexdigest()
    method = request.method.upper()
    path = _path(request)
    existing = db.scalar(
        select(IdempotencyKey).where(
            IdempotencyKey.idem_key == key,
            IdempotencyKey.method == method,
            IdempotencyKey.path == path,
            IdempotencyKey.site_id == principal.site_id,
            IdempotencyKey.user_id == principal.user_id,
        )
    )
    if existing is not None and as_utc(existing.expires_at) <= utcnow():
        db.delete(existing)
        db.flush()
        existing = None
    if existing is None:
        return IdempotencySlot(key=key, method=method, path=path, body_sha256=digest)
    if not compare_digest(existing.body_sha256, digest):
        raise V1Error(409, "conflict", "Idempotency-Key was already used with a different request body.")
    return IdempotencySlot(
        key=key,
        method=method,
        path=path,
        body_sha256=digest,
        replay_status=existing.status_code,
        replay_body=_body(existing.response_json),
    )
