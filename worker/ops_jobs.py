"""Lease loop for operations jobs.

Run ``python -m worker.ops_jobs``. This loop is not started by FastAPI import
or by a browser request. ``worker.main`` still evaluates excursions and the
outbox on its own tick so a slow operations job cannot block them.

Claim is a conditional update. An expired lease can be taken by another
worker. Attempts are capped. Backoff uses ``not_before``. Cancellation is
checked before the handler runs and before success is stored.
"""

from __future__ import annotations

import os
import sys
import threading
import time
from collections.abc import Callable
from datetime import datetime, timedelta
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[1]
_BACKEND = _ROOT / "backend"
for _path in (str(_ROOT), str(_BACKEND)):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from sqlalchemy import and_, or_, select, update  # noqa: E402
from sqlalchemy.orm import Session  # noqa: E402

from app.v1.ops.models import OpsJob  # noqa: E402
from app.v1.store import as_utc, init_v1, utcnow  # noqa: E402

LEASE_S = 30
MAX_ATTEMPTS = 5
BACKOFF_S = (2, 8, 30, 60, 120)
HEARTBEAT_ENV = "OPS_JOB_HEARTBEAT"
# In-memory SQLite uses one shared connection. Two threads must not use it at once.
_SQLITE_CLAIM = threading.Lock()

Handler = Callable[[Session, OpsJob], None]
HANDLERS: dict[str, Handler] = {}


def register(kind: str, handler: Handler) -> None:
    HANDLERS[kind] = handler


def claim_next(
    db: Session,
    worker_id: str,
    *,
    now: datetime | None = None,
    lease_s: float = LEASE_S,
) -> OpsJob | None:
    """Claim one due job, or reclaim a lease that has expired."""
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "sqlite":
        with _SQLITE_CLAIM:
            return _claim_next(db, worker_id, now=now, lease_s=lease_s)
    return _claim_next(db, worker_id, now=now, lease_s=lease_s)


def _claim_next(
    db: Session,
    worker_id: str,
    *,
    now: datetime | None = None,
    lease_s: float = LEASE_S,
) -> OpsJob | None:
    moment = as_utc(now or utcnow())
    expires = moment + timedelta(seconds=lease_s)
    stmt = (
        select(OpsJob.id, OpsJob.attempts)
        .where(
            or_(
                and_(OpsJob.status == "queued", OpsJob.not_before <= moment),
                and_(
                    OpsJob.status == "leased",
                    OpsJob.lease_until.is_not(None),
                    OpsJob.lease_until <= moment,
                ),
            )
        )
        .order_by(OpsJob.not_before.asc(), OpsJob.created_at.asc())
    )
    for job_id, attempts in db.execute(stmt):
        next_attempts = int(attempts or 0) + 1
        if next_attempts > MAX_ATTEMPTS:
            db.execute(
                update(OpsJob)
                .where(OpsJob.id == job_id, OpsJob.status.in_(("queued", "leased")))
                .values(status="failed", last_error="attempt cap", lease_until=None, leased_by=None)
            )
            db.commit()
            continue
        claimed = db.execute(
            update(OpsJob)
            .where(
                OpsJob.id == job_id,
                or_(
                    and_(OpsJob.status == "queued", OpsJob.not_before <= moment),
                    and_(
                        OpsJob.status == "leased",
                        OpsJob.lease_until.is_not(None),
                        OpsJob.lease_until <= moment,
                    ),
                ),
            )
            .values(
                status="leased",
                leased_by=worker_id,
                lease_until=expires,
                attempts=next_attempts,
            )
        )
        db.commit()
        if claimed.rowcount == 1:
            job = db.get(OpsJob, job_id)
            db.refresh(job)
            return job
    return None


def schedule_retry(job: OpsJob, *, now: datetime, error: str) -> None:
    index = min(max(int(job.attempts or 1) - 1, 0), len(BACKOFF_S) - 1)
    job.status = "queued"
    job.not_before = as_utc(now) + timedelta(seconds=BACKOFF_S[index])
    job.lease_until = None
    job.leased_by = None
    job.last_error = error[:500]


def fail_job(job: OpsJob, error: str) -> None:
    job.status = "failed"
    job.lease_until = None
    job.leased_by = None
    job.last_error = error[:500]


def execute_leased(
    db: Session,
    job: OpsJob,
    *,
    worker_id: str,
    now: datetime | None = None,
    handlers: dict[str, Handler] | None = None,
) -> str:
    """Run the handler once. The caller commits the terminal state."""
    moment = as_utc(now or utcnow())
    db.refresh(job)
    if job.status == "cancelled":
        return "cancelled"
    if job.status != "leased" or job.leased_by != worker_id:
        raise RuntimeError(f"job {job.id} is not leased by {worker_id}")
    if job.lease_until is not None and as_utc(job.lease_until) <= moment:
        return "expired"
    table = handlers if handlers is not None else HANDLERS
    handler = table.get(job.kind)
    if handler is None:
        fail_job(job, f"unknown kind {job.kind}")
        db.commit()
        return "failed"
    try:
        handler(db, job)
    except Exception as exc:
        db.rollback()
        job = db.get(OpsJob, job.id)
        if job is None:
            return "missing"
        if int(job.attempts or 0) >= MAX_ATTEMPTS:
            fail_job(job, str(exc) or "failed")
            db.commit()
            return "failed"
        schedule_retry(job, now=moment, error=str(exc) or "failed")
        db.commit()
        return "retry"
    status = db.scalar(select(OpsJob.status).where(OpsJob.id == job.id))
    if status == "cancelled":
        db.rollback()
        return "cancelled"
    payload = dict(job.payload or {})
    payload["completed"] = True
    job.payload = payload
    job.status = "succeeded"
    job.lease_until = None
    job.leased_by = None
    job.last_error = None
    db.commit()
    return "succeeded"


def process_available(
    db: Session,
    worker_id: str,
    *,
    max_jobs: int = 5,
    now: datetime | None = None,
    handlers: dict[str, Handler] | None = None,
) -> int:
    """Claim and finish at most ``max_jobs`` operations jobs."""
    done = 0
    for _ in range(max_jobs):
        job = claim_next(db, worker_id, now=now)
        if job is None:
            break
        execute_leased(db, job, worker_id=worker_id, now=now, handlers=handlers)
        done += 1
    return done


def cancel_job(db: Session, job: OpsJob) -> str:
    if job.status in {"succeeded", "failed", "cancelled"}:
        return job.status
    job.status = "cancelled"
    job.lease_until = None
    job.leased_by = None
    job.last_error = "cancelled"
    db.commit()
    return "cancelled"


def _write_heartbeat(path: str) -> None:
    if path:
        Path(path).write_text(utcnow().isoformat(), encoding="utf-8")


def run_once(db: Session, worker_id: str = "ops-worker", **kwargs) -> int:
    from app.v1.ops.diagnostics import record_heartbeat

    record_heartbeat(db, worker_id=worker_id, kind="ops", now=utcnow())
    _write_heartbeat(os.environ.get(HEARTBEAT_ENV, "").strip())
    return process_available(db, worker_id, **kwargs)


def run_forever(session_factory=None, interval_s: float | None = None, worker_id: str | None = None) -> None:
    factory = session_factory or init_v1()
    interval = float(os.environ.get("OPS_JOB_POLL_SECONDS", "2") if interval_s is None else interval_s)
    name = worker_id or os.environ.get("OPS_JOB_WORKER_ID", "ops-worker")
    while True:
        with factory() as db:
            run_once(db, name)
        time.sleep(interval)


def main() -> None:
    _write_heartbeat(os.environ.get(HEARTBEAT_ENV, "").strip())
    run_forever()


def _note(db: Session, job: OpsJob) -> None:
    """Record that this payload was applied. Safe to retry."""
    payload = dict(job.payload or {})
    if payload.get("completed") is True:
        return
    payload["applied"] = True
    job.payload = payload


def _evaluate(db: Session, job: OpsJob) -> None:
    """Hand new samples to the excursion evaluator. The cursor makes this once."""
    from worker.excursion import run_once as evaluate_excursions

    payload = dict(job.payload or {})
    if payload.get("evaluated") is True:
        return
    evaluate_excursions(db)
    job = db.get(OpsJob, job.id)
    if job is None:
        return
    payload["evaluated"] = True
    job.payload = payload


register("note", _note)
register("evaluate_signal", _evaluate)

def _load_simulator_handlers() -> None:
    # Imported lazily so this module can finish defining register() first.
    from app.v1.ops.simulator import register_handlers

    register_handlers()


def _load_advisory_handlers() -> None:
    import worker.advisory as advisory

    advisory.register_handlers()


_load_simulator_handlers()
_load_advisory_handlers()


if __name__ == "__main__":
    main()
