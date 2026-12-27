import socket
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.engine import (
    EvaluationSample,
    ensure_utc,
    evaluate_sustained_signal,
    open_incident_and_ticket_idempotent,
    record_audit,
)
from app.models import DurableJob, Machine, MonitoringRule, SensorReading, utcnow


def enqueue_job(
    db: Session,
    *,
    job_type: str,
    payload: dict[str, Any],
    dedupe_key: str | None = None,
    max_attempts: int = 3,
) -> DurableJob:
    """Persist a job into PostgreSQL durable_jobs with optional dedupe protection."""
    if dedupe_key:
        existing = db.scalar(select(DurableJob).where(DurableJob.dedupe_key == dedupe_key))
        if existing is not None:
            return existing

    job = DurableJob(
        job_type=job_type,
        dedupe_key=dedupe_key,
        payload_json=payload,
        status="pending",
        attempts=0,
        max_attempts=max_attempts,
        run_after=utcnow(),
    )
    try:
        with db.begin_nested():
            db.add(job)
            db.flush()
        return job
    except IntegrityError:
        if dedupe_key:
            existing = db.scalar(select(DurableJob).where(DurableJob.dedupe_key == dedupe_key))
            if existing is not None:
                return existing
        raise


def claim_next_job(db: Session, worker_id: str | None = None) -> DurableJob | None:
    """Claim one due pending job using SELECT FOR UPDATE SKIP LOCKED on PostgreSQL."""
    now = utcnow()
    stmt = (
        select(DurableJob)
        .where(
            DurableJob.status == "pending",
            DurableJob.run_after <= now,
        )
        .order_by(DurableJob.created_at.asc(), DurableJob.id.asc())
        .limit(1)
    )
    dialect_name = db.bind.dialect.name if db.bind is not None else ""
    if dialect_name == "postgresql":
        stmt = stmt.with_for_update(skip_locked=True)

    job = db.scalar(stmt)
    if job is None:
        return None

    job.status = "running"
    job.attempts += 1
    job.locked_by = worker_id or f"worker-{socket.gethostname()}"
    job.locked_at = now
    job.updated_at = now
    db.flush()
    return job


def execute_job(db: Session, job: DurableJob) -> dict[str, Any]:
    """Execute a claimed durable job and mark it completed or schedule bounded retry."""
    try:
        with db.begin_nested():
            if job.job_type != "evaluate_rule":
                raise ValueError(f"Unsupported job_type: {job.job_type}")
            result = _handle_evaluate_rule(db, job.payload_json)

        job.status = "completed"
        job.result_json = result
        job.last_error = None
        job.updated_at = utcnow()
        db.commit()
        return result
    except Exception as exc:
        job.last_error = str(exc)
        job.updated_at = utcnow()
        if job.attempts < job.max_attempts:
            job.status = "pending"
            job.run_after = utcnow() + timedelta(seconds=5 * job.attempts)
        else:
            job.status = "failed"
        db.commit()
        raise


def process_one_job(db: Session, worker_id: str | None = None) -> dict[str, Any] | None:
    job = claim_next_job(db, worker_id=worker_id)
    if job is None:
        return None
    return execute_job(db, job)


def _handle_evaluate_rule(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    machine_id = payload.get("machine_id", "M-12")
    rule_id = payload.get("rule_id")

    if rule_id is not None:
        rule = db.get(MonitoringRule, int(rule_id))
    elif payload.get("live_reading"):
        rule = None
    else:
        rule = db.scalar(
            select(MonitoringRule)
            .where(MonitoringRule.machine_id == machine_id, MonitoringRule.status == "active")
            .order_by(MonitoringRule.version.desc())
        )

    if rule is None or rule.status != "active":
        return {
            "evaluated": False,
            "reason": f"No active approved rule found for {machine_id}.",
            "triggered": False,
        }

    from app.auth import INTEGRATED
    if INTEGRATED:
        from app.integration import dispatch
        if not rule_id or not payload.get("events"):
            return {"evaluated": False, "reason": "Missing approved version or event batch."}
        return dispatch(db, rule, payload)

    readings_query = select(SensorReading)
    if payload.get("live_reading"):
        event_time = datetime.fromisoformat(payload["recorded_at"])
        if rule.approved_at is None or event_time < ensure_utc(rule.approved_at):
            return {"evaluated": False, "triggered": False, "reason": "Reading predates approval."}
        window = timedelta(seconds=rule.duration_seconds + rule.max_gap_seconds)
        readings_query = readings_query.where(
            SensorReading.recorded_at >= max(event_time - window, ensure_utc(rule.approved_at)),
            SensorReading.recorded_at <= event_time,
            SensorReading.source.like("sensor:%"),
        )
    readings = db.scalars(
        readings_query
        .where(
            SensorReading.machine_id == machine_id,
            SensorReading.metric == (rule.metric or "vibration_mm_s"),
        )
        .order_by(SensorReading.recorded_at.asc())
    ).all()

    samples = [EvaluationSample(recorded_at=r.recorded_at, value=r.value) for r in readings]
    ev = evaluate_sustained_signal(
        samples,
        threshold=float(rule.threshold or 0.0),
        operator=rule.operator,
        duration_seconds=int(rule.duration_seconds or 300),
        max_gap_seconds=int(rule.max_gap_seconds or 90),
    )

    if not ev.triggered:
        machine = db.get(Machine, machine_id)
        if machine is not None and machine.status != "alerting":
            machine.status = "watching"
        record_audit(
            db,
            actor="kriyant-durable-worker",
            role="worker",
            action="rule_evaluated_no_trigger",
            entity_type="monitoring_rule",
            entity_id=str(rule.id),
            details={
                "sustained_seconds": ev.sustained_seconds,
                "gap_resets": ev.gap_resets,
                "explanation": ev.explanation,
            },
        )
        return {
            "evaluated": True,
            "rule_id": rule.id,
            "triggered": False,
            "sustained_seconds": ev.sustained_seconds,
            "gap_resets": ev.gap_resets,
            "peak_value": ev.peak_value,
            "explanation": ev.explanation,
        }

    incident, ticket, incident_created, ticket_created = open_incident_and_ticket_idempotent(
        db,
        rule=rule,
        eval_result=ev,
    )
    return {
        "evaluated": True,
        "rule_id": rule.id,
        "triggered": True,
        "sustained_seconds": ev.sustained_seconds,
        "gap_resets": ev.gap_resets,
        "peak_value": ev.peak_value,
        "incident_id": incident.id,
        "incident_key": incident.incident_key,
        "incident_created": incident_created,
        "ticket_number": ticket.ticket_number if ticket else None,
        "ticket_created": ticket_created,
        "explanation": ev.explanation,
    }
