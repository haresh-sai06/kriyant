"""Durable outbox lease, step checkpoints and crash resume (F14 / K11).

A worker claims a job for 30 seconds. Each committed step is a checkpoint.
After a crash the lease expires, another worker reclaims the same job and
skips steps that already finished, so alerts are not sent twice. Transient
ERP failures are retried after 2, 8 and 30 seconds. The incident alert is
written even when the ticket is still pending.
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import and_, or_, select
from sqlalchemy.orm import Session

from app.v1.store import Alert, Incident, Outbox, Run, Step, Ticket, as_utc, utcnow
from worker.evidence import DEFAULT_TIMEOUT_S, InventoryFetcher, collect_evidence_sync

LEASE_S = 30
BACKOFF_S = (2, 8, 30)
STEP_EVIDENCE = "evidence_collected"
STEP_ALERT = "alert_delivered"
STEP_ERP = "erp_ticket_delivered"


class TransientDeliveryError(Exception):
    """ERP call failed in a way that can be retried. Do not write a second ticket."""


def renew_lease(job: Outbox, worker_id: str, *, now: datetime, lease_s: float = LEASE_S) -> datetime:
    """Extend the claim. Returns the new expiry."""
    expires = as_utc(now) + timedelta(seconds=lease_s)
    job.leased_by = worker_id
    job.lease_until = expires
    job.state = "leased"
    return expires


def _due_clause(now: datetime):
    expired = and_(Outbox.state == "leased", Outbox.lease_until.is_not(None), Outbox.lease_until <= now)
    ready = and_(Outbox.state == "pending", Outbox.due_at <= now)
    return or_(ready, expired)


def claim_next(
    db: Session,
    worker_id: str,
    *,
    now: datetime | None = None,
    lease_s: float = LEASE_S,
) -> Outbox | None:
    """Claim one due job, or reclaim a lease whose holder crashed."""
    moment = as_utc(now or utcnow())
    stmt = (
        select(Outbox)
        .where(_due_clause(moment))
        .order_by(Outbox.due_at.asc(), Outbox.created_at.asc())
    )
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update(skip_locked=True)
    job = db.scalar(stmt)
    if job is None:
        return None
    renew_lease(job, worker_id, now=moment, lease_s=lease_s)
    db.commit()
    return job


def schedule_retry(
    job: Outbox,
    *,
    now: datetime,
    backoff_s: tuple[float, ...] = BACKOFF_S,
) -> datetime:
    """Release the lease and set the next due time from the backoff schedule."""
    job.attempts = int(job.attempts or 0) + 1
    index = min(job.attempts - 1, len(backoff_s) - 1)
    delay = backoff_s[index]
    due = as_utc(now) + timedelta(seconds=delay)
    job.state = "pending"
    job.due_at = due
    job.lease_until = None
    job.leased_by = None
    return due


def _step_committed(db: Session, run_id: str, name: str) -> bool:
    row = db.scalar(
        select(Step.id).where(
            Step.run_id == run_id,
            Step.name == name,
            Step.outcome == "committed",
        )
    )
    return row is not None


def _commit_step(
    db: Session,
    *,
    site_id: str,
    run_id: str,
    name: str,
    evidence_refs: list,
    finished_at: datetime,
) -> Step:
    step = Step(
        site_id=site_id,
        run_id=run_id,
        name=name,
        attempt=1,
        outcome="committed",
        evidence_refs=evidence_refs,
        finished_at=finished_at,
    )
    db.add(step)
    db.flush()
    return step


def _default_erp(db: Session, incident: Incident, payload: dict) -> Ticket:
    """Local ticket when no ERP is configured. HTTP delivery when one is."""
    import os

    from worker.erp_delivery import active_client, deliver_ticket

    if active_client() is not None or os.environ.get("MOCK_ERP_URL", "").strip():
        return deliver_ticket(db, incident, payload)
    existing = db.scalar(select(Ticket).where(Ticket.incident_id == incident.id))
    if existing is not None:
        return existing
    ticket = Ticket(
        site_id=incident.site_id,
        incident_id=incident.id,
        external_id=incident.id,
        state="open",
    )
    db.add(ticket)
    db.flush()
    return ticket


def execute_leased(
    db: Session,
    job: Outbox,
    *,
    worker_id: str,
    now: datetime | None = None,
    lease_s: float = LEASE_S,
    timeout_s: float = DEFAULT_TIMEOUT_S,
    inventory_fetcher: InventoryFetcher | None = None,
    erp_sender: Callable[[Session, Incident, dict], Any] | None = None,
    backoff_s: tuple[float, ...] = BACKOFF_S,
    stop_after: str | None = None,
) -> str:
    """Run the next uncommitted steps. ``stop_after`` leaves the lease held."""
    if job.state != "leased" or job.leased_by != worker_id:
        raise RuntimeError(f"job {job.id} is not leased by {worker_id}")
    moment = as_utc(now or utcnow())
    payload = dict(job.payload or {})
    run_id = payload["runId"]
    incident = db.get(Incident, payload["incidentId"])
    if incident is None or db.get(Run, run_id) is None:
        raise RuntimeError(f"outbox job {job.id} is missing its incident or run")
    sender = erp_sender or _default_erp

    renew_lease(job, worker_id, now=moment, lease_s=lease_s)

    if not _step_committed(db, run_id, STEP_EVIDENCE):
        bundle = collect_evidence_sync(
            db,
            site_id=payload["siteId"],
            asset_id=payload["assetId"],
            signal_id=payload["signalId"],
            timeout_s=timeout_s,
            inventory_fetcher=inventory_fetcher,
            incident_id=incident.id,
            observed_at=payload.get("openedAt"),
            duration_s=payload.get("durationS"),
        )
        incident.findings = bundle["summaries"]["en"] + "\n" + bundle["summaries"]["ta"]
        _commit_step(
            db,
            site_id=job.site_id,
            run_id=run_id,
            name=STEP_EVIDENCE,
            evidence_refs=[bundle],
            finished_at=moment,
        )
        db.commit()
        if stop_after == STEP_EVIDENCE:
            return "stopped"

    if not _step_committed(db, run_id, STEP_ALERT):
        renew_lease(job, worker_id, now=moment, lease_s=lease_s)
        evidence_step = db.scalar(
            select(Step).where(Step.run_id == run_id, Step.name == STEP_EVIDENCE, Step.outcome == "committed")
        )
        bundle = (evidence_step.evidence_refs or [{}])[0] if evidence_step is not None else {}
        summaries = bundle.get("summaries") or {}
        existing_alert = db.scalar(select(Alert).where(Alert.incident_id == incident.id))
        if existing_alert is None:
            db.add(
                Alert(
                    site_id=incident.site_id,
                    incident_id=incident.id,
                    queue_id=incident.queue_id,
                    delivered_at=moment,
                )
            )
            db.flush()
        _commit_step(
            db,
            site_id=job.site_id,
            run_id=run_id,
            name=STEP_ALERT,
            evidence_refs=[{"languages": ["ta", "en"], "summaries": summaries}],
            finished_at=moment,
        )
        db.commit()
        if stop_after == STEP_ALERT:
            return "stopped"

    actions = payload.get("actions", [])
    if actions and "ticket" not in actions and "open_demo_erp_ticket" not in actions:
        incident.ticket_status = "not_requested"
    elif not _step_committed(db, run_id, STEP_ERP):
        renew_lease(job, worker_id, now=moment, lease_s=lease_s)
        try:
            delivered = sender(db, incident, payload)
        except TransientDeliveryError:
            if getattr(incident, "ticket_status", None) != "manual_review":
                incident.ticket_status = "pending"
            run = db.get(Run, run_id)
            if run is not None and incident.ticket_status == "pending":
                run.status = "Ticket pending"
            schedule_retry(job, now=moment, backoff_s=backoff_s)
            db.commit()
            return "retry"
        external_id = getattr(delivered, "external_id", None) or incident.id
        if incident.ticket_status == "pending":
            incident.ticket_status = "delivered"
        _commit_step(
            db,
            site_id=job.site_id,
            run_id=run_id,
            name=STEP_ERP,
            evidence_refs=[{"externalId": external_id, "state": "open"}],
            finished_at=moment,
        )

    job.state = "done"
    job.lease_until = None
    job.leased_by = None
    db.commit()
    return "done"


def process_available(
    db: Session,
    *,
    worker_id: str = "worker",
    now: datetime | None = None,
    lease_s: float = LEASE_S,
    timeout_s: float = DEFAULT_TIMEOUT_S,
    inventory_fetcher: InventoryFetcher | None = None,
    erp_sender: Callable[[Session, Incident, dict], Any] | None = None,
    backoff_s: tuple[float, ...] = BACKOFF_S,
    stop_after: str | None = None,
    limit: int | None = None,
) -> int:
    """Claim and execute due jobs. Returns how many jobs were claimed."""
    moment = as_utc(now or utcnow())
    claimed = 0
    while limit is None or claimed < limit:
        job = claim_next(db, worker_id, now=moment, lease_s=lease_s)
        if job is None:
            break
        claimed += 1
        execute_leased(
            db,
            job,
            worker_id=worker_id,
            now=moment,
            lease_s=lease_s,
            timeout_s=timeout_s,
            inventory_fetcher=inventory_fetcher,
            erp_sender=erp_sender,
            backoff_s=backoff_s,
            stop_after=stop_after,
        )
    return claimed
