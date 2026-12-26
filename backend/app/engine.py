from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import (
    AuditLog,
    DemoTicket,
    ExperienceRecord,
    Incident,
    Machine,
    MonitoringRule,
    SensorReading,
    utcnow,
)
from app.schemas import ReplayPoint, ReplayScenarioResult

DISALLOWED_CONTROL_KEYWORDS = (
    "stop_machine",
    "shutdown",
    "override_plc",
    "cut_power",
    "change_setpoint",
)


def ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def record_audit(
    db: Session,
    *,
    actor: str,
    role: str,
    action: str,
    entity_type: str,
    entity_id: str,
    details: dict[str, Any] | None = None,
) -> AuditLog:
    entry = AuditLog(
        actor=actor,
        role=role,
        action=action,
        entity_type=entity_type,
        entity_id=str(entity_id),
        details_json=details or {},
    )
    db.add(entry)
    return entry


def validate_rule_draft(
    machine: Machine | None,
    *,
    metric: str | None,
    operator: str,
    threshold: float | None,
    duration_seconds: int | None,
    actions: list[str],
) -> tuple[bool, list[str], str | None]:
    """Validate asset, approved limit, duration, and allowlisted actions.

    Ambiguity (missing limit, missing duration, unknown metric, or disallowed action)
    always fails validation and keeps the draft inactive.
    """
    errors: list[str] = []
    unit: str | None = None

    if machine is None:
        errors.append("Unknown asset ID. Select a registered machine before drafting a rule.")
        return False, errors, None

    approved_limits = machine.approved_limits_json or {}
    if not metric or metric not in approved_limits:
        supported = ", ".join(sorted(approved_limits.keys()))
        errors.append(f"Metric '{metric}' is missing or unsupported for {machine.id}. Supported: {supported}.")
    else:
        limit_spec = approved_limits[metric]
        unit = limit_spec.get("unit")
        min_val = float(limit_spec["min"])
        max_val = float(limit_spec["max"])
        default_approved = float(limit_spec["default_approved"])
        if threshold is None:
            errors.append(
                f"Missing threshold limit for {metric}. Clarify an approved limit "
                f"(allowed range {min_val}–{max_val} {unit}, plant default {default_approved} {unit})."
            )
        elif threshold < min_val or threshold > max_val:
            errors.append(
                f"Threshold {threshold} {unit} is outside the approved plant envelope "
                f"({min_val}–{max_val} {unit}) for {machine.id}."
            )

    if operator not in (">", ">="):
        errors.append(f"Unsupported comparison operator '{operator}'. Use '>' or '>='.")

    if duration_seconds is None:
        errors.append("Missing sustained duration. Specify how long the signal must persist (60–3600 seconds).")
    elif duration_seconds < 60 or duration_seconds > 3600:
        errors.append(
            f"Duration {duration_seconds}s is out of bounds. Must be between 60 seconds and 3600 seconds."
        )

    allowed_actions = set(machine.allowed_actions_json or [])
    if not actions:
        errors.append("At least one allowlisted action is required (e.g. notify_maintenance).")
    else:
        for action in actions:
            if action in DISALLOWED_CONTROL_KEYWORDS or action not in allowed_actions:
                errors.append(
                    f"Action '{action}' is not allowlisted. Kriyant never controls machines; "
                    f"allowed actions: {', '.join(sorted(allowed_actions))}."
                )

    return len(errors) == 0, errors, unit


def build_rule_readback(
    machine: Machine,
    *,
    metric: str | None,
    operator: str,
    threshold: float | None,
    unit: str | None,
    duration_seconds: int | None,
    actions: list[str],
    validation_errors: list[str],
) -> str:
    if validation_errors:
        return (
            f"Draft for {machine.name} is inactive and needs clarification: "
            + " ".join(validation_errors)
        )
    minutes = round((duration_seconds or 0) / 60, 1)
    actions_label = ", ".join(action.replace("_", " ") for action in actions)
    return (
        f"Watch {machine.name} ({machine.id}) for {metric} {operator} {threshold} {unit or ''} "
        f"sustained continuously for {minutes:g} minutes ({duration_seconds}s) with fresh readings. "
        f"Data gaps reset the timer. On trigger: {actions_label}. "
        f"Requires simulated replay and supervisor approval before activation."
    )


@dataclass
class EvaluationSample:
    recorded_at: datetime
    value: float


@dataclass
class EvaluationResult:
    triggered: bool
    sustained_seconds: int
    gap_resets: int
    peak_value: float
    window_start: datetime | None
    window_end: datetime | None
    sample_count: int
    explanation: str


def evaluate_sustained_signal(
    samples: list[EvaluationSample],
    *,
    threshold: float,
    operator: str,
    duration_seconds: int,
    max_gap_seconds: int = 90,
) -> EvaluationResult:
    """Evaluate a time-ordered series for a continuous fresh threshold breach.

    Any gap larger than `max_gap_seconds` between consecutive readings resets the
    sustained timer so stale or missing telemetry cannot cause false alarms.
    """
    if not samples:
        return EvaluationResult(
            triggered=False,
            sustained_seconds=0,
            gap_resets=0,
            peak_value=0.0,
            window_start=None,
            window_end=None,
            sample_count=0,
            explanation="No sensor readings available.",
        )

    ordered = sorted(samples, key=lambda s: ensure_utc(s.recorded_at))

    streak_start: datetime | None = None
    last_time: datetime | None = None
    streak_peak = 0.0
    max_sustained = 0
    best_peak = max(s.value for s in ordered)
    gap_resets = 0

    triggered_window: tuple[datetime, datetime, int, float] | None = None

    for sample in ordered:
        ts = ensure_utc(sample.recorded_at)
        if last_time is not None:
            gap = (ts - last_time).total_seconds()
            if gap > max_gap_seconds:
                if streak_start is not None:
                    gap_resets += 1
                streak_start = None
                streak_peak = 0.0

        is_breach = sample.value >= threshold if operator == ">=" else sample.value > threshold
        if is_breach:
            if streak_start is None:
                streak_start = ts
                streak_peak = sample.value
            else:
                streak_peak = max(streak_peak, sample.value)
            elapsed = int((ts - streak_start).total_seconds())
            max_sustained = max(max_sustained, elapsed)
            if elapsed >= duration_seconds:
                triggered_window = (streak_start, ts, elapsed, streak_peak)
        else:
            streak_start = None
            streak_peak = 0.0

        last_time = ts

    if triggered_window is not None:
        w_start, w_end, elapsed, peak = triggered_window
        return EvaluationResult(
            triggered=True,
            sustained_seconds=elapsed,
            gap_resets=gap_resets,
            peak_value=round(peak, 2),
            window_start=w_start,
            window_end=w_end,
            sample_count=len(ordered),
            explanation=(
                f"Sustained fresh breach detected for {elapsed}s (peak {peak:.2f}) "
                f"with {gap_resets} gap reset(s)."
            ),
        )

    return EvaluationResult(
        triggered=False,
        sustained_seconds=max_sustained,
        gap_resets=gap_resets,
        peak_value=round(best_peak, 2),
        window_start=None,
        window_end=None,
        sample_count=len(ordered),
        explanation=(
            f"No sustained breach reached {duration_seconds}s "
            f"(longest fresh streak {max_sustained}s, gap resets: {gap_resets})."
        ),
    )


def _points_to_samples(points: list[tuple[int, float]], base_time: datetime) -> list[EvaluationSample]:
    return [
        EvaluationSample(recorded_at=base_time + timedelta(seconds=offset), value=val)
        for offset, val in points
    ]


def build_replay_traces(threshold: float, duration_seconds: int, max_gap_seconds: int) -> dict[str, tuple[list[tuple[int, float]], bool]]:
    """Build deterministic acceptance replay scenarios relative to the rule's threshold and duration."""
    above = round(threshold + 1.1, 2)
    normal = round(max(1.2, threshold - 3.8), 2)
    step = min(60, max(15, max_gap_seconds // 2))

    # 1. Brief spike: rises above threshold briefly then recovers before duration_seconds
    brief_points = [
        (0, normal),
        (step, above),
        (step * 2, round(above + 0.5, 2)),
        (step * 3, normal),
        (step * 4, normal),
    ]

    # 2. Data gap reset: breaches before gap and after gap, but gap > max_gap_seconds resets timer
    pre_count = max(2, (duration_seconds // step) - 1)
    gap_points: list[tuple[int, float]] = []
    t = 0
    for _ in range(pre_count):
        gap_points.append((t, above))
        t += step
    # Inject telemetry gap larger than max_gap_seconds
    t += max_gap_seconds + 60
    for _ in range(pre_count):
        gap_points.append((t, round(above + 0.3, 2)))
        t += step

    # 3. Sustained fresh breach: continuous fresh readings covering duration_seconds + 1 step
    sustained_steps = (duration_seconds // step) + 2
    sustained_points = [(i * step, round(above + (i * 0.1), 2)) for i in range(sustained_steps)]

    return {
        "brief_spike": (brief_points, False),
        "data_gap_reset": (gap_points, False),
        "sustained_breach": (sustained_points, True),
    }


def run_replay_suite(
    rule: MonitoringRule,
    *,
    scenario: str = "acceptance_suite",
    custom_points: list[ReplayPoint] | None = None,
) -> tuple[bool, list[ReplayScenarioResult]]:
    if rule.threshold is None or rule.duration_seconds is None:
        raise ValueError("Cannot replay an incomplete rule draft without threshold and duration.")

    base_time = datetime(2026, 12, 25, 9, 0, 0, tzinfo=timezone.utc)
    traces = build_replay_traces(rule.threshold, rule.duration_seconds, rule.max_gap_seconds)

    if scenario == "custom" and custom_points:
        samples = _points_to_samples([(p.offset_seconds, p.value) for p in custom_points], base_time)
        ev = evaluate_sustained_signal(
            samples,
            threshold=rule.threshold,
            operator=rule.operator,
            duration_seconds=rule.duration_seconds,
            max_gap_seconds=rule.max_gap_seconds,
        )
        res = ReplayScenarioResult(
            name="custom",
            triggered=ev.triggered,
            expected_trigger=ev.triggered,
            passed=True,
            sustained_seconds=ev.sustained_seconds,
            gap_resets=ev.gap_resets,
            peak_value=ev.peak_value,
            explanation=ev.explanation,
        )
        return True, [res]

    selected_names = list(traces.keys()) if scenario == "acceptance_suite" else [scenario]
    results: list[ReplayScenarioResult] = []
    for name in selected_names:
        points, expected = traces[name]
        samples = _points_to_samples(points, base_time)
        ev = evaluate_sustained_signal(
            samples,
            threshold=rule.threshold,
            operator=rule.operator,
            duration_seconds=rule.duration_seconds,
            max_gap_seconds=rule.max_gap_seconds,
        )
        results.append(
            ReplayScenarioResult(
                name=name,
                triggered=ev.triggered,
                expected_trigger=expected,
                passed=(ev.triggered == expected),
                sustained_seconds=ev.sustained_seconds,
                gap_resets=ev.gap_resets,
                peak_value=ev.peak_value,
                explanation=ev.explanation,
            )
        )

    return all(r.passed for r in results), results


def retrieve_cited_evidence(
    db: Session,
    *,
    machine_id: str,
    metric: str,
    query_text: str = "",
) -> list[dict[str, Any]]:
    """Retrieve only consented and supervisor-reviewed Experience Twin records."""
    rows = db.scalars(
        select(ExperienceRecord)
        .where(
            ExperienceRecord.machine_id == machine_id,
            ExperienceRecord.consent_granted.is_(True),
            ExperienceRecord.reviewed_by.is_not(None),
            ExperienceRecord.record_type != "retired_lesson",
        )
        .order_by(ExperienceRecord.reviewed_at.desc())
    ).all()

    terms = {t.lower() for t in (metric.replace("_", " ") + " " + query_text).split() if len(t) > 2}
    scored: list[tuple[int, ExperienceRecord]] = []
    for rec in rows:
        haystack = f"{rec.title} {rec.summary} {' '.join(rec.tags_json or [])}".lower()
        score = sum(1 for term in terms if term in haystack)
        if metric.lower() in [t.lower() for t in (rec.tags_json or [])]:
            score += 3
        if score:
            scored.append((score, rec))

    scored.sort(key=lambda item: item[0], reverse=True)
    return [
        {
            "record_id": rec.id,
            "title": rec.title,
            "summary": rec.summary,
            "author_name": rec.author_name,
            "record_type": rec.record_type,
            "reviewed_by": rec.reviewed_by,
            "language_code": rec.language_code,
        }
        for _, rec in scored[:3]
    ]


def open_incident_and_ticket_idempotent(
    db: Session,
    *,
    rule: MonitoringRule,
    eval_result: EvaluationResult,
    actor: str = "kriyant-durable-worker",
) -> tuple[Incident, DemoTicket | None, bool, bool]:
    """Open at most one incident and one demo ERP ticket for an active breach episode.

    Returns (incident, ticket, incident_created, ticket_created).
    Safe under retries, worker restarts, and uncertain ticket writes.
    """
    window_start = ensure_utc(eval_result.window_start or utcnow())
    window_end = ensure_utc(eval_result.window_end or utcnow())
    incident_key = f"rule:{rule.id}:machine:{rule.machine_id}:start:{window_start.strftime('%Y%m%dT%H%M%SZ')}"

    # Check exact key first, then check any existing open incident for the same active rule+machine
    existing_incident = db.scalar(
        select(Incident).where(Incident.incident_key == incident_key)
    )
    if existing_incident is None:
        existing_incident = db.scalar(
            select(Incident)
            .where(
                Incident.rule_id == rule.id,
                Incident.machine_id == rule.machine_id,
                Incident.status == "open",
            )
            .order_by(Incident.created_at.desc())
        )

    incident_created = False
    if existing_incident is None:
        citations = retrieve_cited_evidence(
            db,
            machine_id=rule.machine_id,
            metric=rule.metric or "vibration_mm_s",
            query_text=rule.corrected_transcript,
        )
        alert_message = (
            f"[{rule.machine_id}] Sustained {rule.metric} {rule.operator} {rule.threshold} {rule.unit or ''} "
            f"for {eval_result.sustained_seconds}s (peak {eval_result.peak_value} {rule.unit or ''}). "
            f"Cited {len(citations)} reviewed record(s)."
        )
        incident = Incident(
            incident_key=incident_key,
            rule_id=rule.id,
            machine_id=rule.machine_id,
            status="open",
            metric=rule.metric or "vibration_mm_s",
            peak_value=eval_result.peak_value,
            sustained_seconds=eval_result.sustained_seconds,
            window_start=window_start,
            window_end=window_end,
            evidence_citations_json=citations,
            alert_message=alert_message,
            assigned_shift="Shift A",
            owner_name=rule.author_name,
        )
        try:
            with db.begin_nested():
                db.add(incident)
                db.flush()
            incident_created = True
        except IntegrityError:
            incident = db.scalar(select(Incident).where(Incident.incident_key == incident_key))
            if incident is None:
                raise
    else:
        incident = existing_incident
        # Refresh peak and window_end if episode continues
        if eval_result.peak_value > incident.peak_value:
            incident.peak_value = eval_result.peak_value
        if window_end > ensure_utc(incident.window_end):
            incident.window_end = window_end
            incident.sustained_seconds = max(incident.sustained_seconds, eval_result.sustained_seconds)

    # Check if demo ERP ticket is in the allowlisted actions
    ticket: DemoTicket | None = None
    ticket_created = False
    should_open_ticket = "open_demo_erp_ticket" in (rule.actions_json or [])
    if should_open_ticket:
        ticket_key = incident.incident_key
        existing_ticket = db.scalar(select(DemoTicket).where(DemoTicket.ticket_key == ticket_key))
        if existing_ticket is None:
            existing_ticket = db.scalar(select(DemoTicket).where(DemoTicket.incident_id == incident.id))

        if existing_ticket is None:
            ticket_number = f"ERP-{rule.machine_id}-{incident.id:04d}"
            ticket = DemoTicket(
                ticket_key=ticket_key,
                ticket_number=ticket_number,
                incident_id=incident.id,
                machine_id=rule.machine_id,
                priority="high",
                title=f"Inspect {rule.machine_id}: sustained {rule.metric} ({incident.peak_value} {rule.unit or ''})",
                description=(
                    f"Triggered by approved rule {rule.rule_code} (v{rule.version}, approved by {rule.approved_by}). "
                    f"Continuous fresh signal lasted {incident.sustained_seconds}s with peak {incident.peak_value} {rule.unit or ''}. "
                    f"This is a simulated demo ERP ticket; no machine control action was taken."
                ),
                evidence_json=incident.evidence_citations_json,
                status="open",
            )
            try:
                with db.begin_nested():
                    db.add(ticket)
                    db.flush()
                ticket_created = True
            except IntegrityError:
                ticket = db.scalar(select(DemoTicket).where(DemoTicket.ticket_key == ticket_key))
        else:
            ticket = existing_ticket

    machine = db.get(Machine, rule.machine_id)
    if machine is not None:
        machine.status = "alerting"

    if incident_created or ticket_created:
        record_audit(
            db,
            actor=actor,
            role="worker",
            action="incident_and_ticket_opened",
            entity_type="incident",
            entity_id=str(incident.id),
            details={
                "incident_key": incident.incident_key,
                "incident_created": incident_created,
                "ticket_number": ticket.ticket_number if ticket else None,
                "ticket_created": ticket_created,
            },
        )

    return incident, ticket, incident_created, ticket_created


def build_simulated_telemetry(
    *,
    machine_id: str,
    metric: str,
    scenario: str,
    threshold: float = 7.5,
    base_time: datetime | None = None,
) -> list[SensorReading]:
    """Generate simulated sensor readings for demo acceptance scenarios."""
    now = ensure_utc(base_time or utcnow())
    above = round(threshold + 1.0, 2)
    normal = round(max(1.5, threshold - 4.0), 2)

    if scenario == "brief_spike":
        points = [
            (-300, normal),
            (-240, round(above + 0.4, 2)),
            (-180, round(above + 0.7, 2)),
            (-120, normal),
            (-60, normal),
            (0, normal),
        ]
    elif scenario == "data_gap_reset":
        # Breaches for 3 minutes, then a 4-minute telemetry gap (>90s), then 3 more minutes
        points = [
            (-600, above),
            (-540, round(above + 0.2, 2)),
            (-480, round(above + 0.3, 2)),
            (-420, round(above + 0.2, 2)),
            # 240s gap here resets the sustained timer!
            (-180, round(above + 0.4, 2)),
            (-120, round(above + 0.5, 2)),
            (-60, round(above + 0.4, 2)),
            (0, round(above + 0.3, 2)),
        ]
    elif scenario in ("sustained_breach", "recovery_repeat"):
        points = [
            (-360, normal),
            (-300, round(above + 0.1, 2)),
            (-240, round(above + 0.3, 2)),
            (-180, round(above + 0.6, 2)),
            (-120, round(above + 0.8, 2)),
            (-60, round(above + 0.9, 2)),
            (0, round(above + 1.1, 2)),
        ]
    else:
        points = [(-60, normal), (0, normal)]

    return [
        SensorReading(
            machine_id=machine_id,
            metric=metric,
            value=val,
            recorded_at=now + timedelta(seconds=offset),
            source="simulator",
        )
        for offset, val in points
    ]
