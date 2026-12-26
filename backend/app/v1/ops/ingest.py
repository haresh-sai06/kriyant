"""Connection-bound sample intake.

External HTTP intake stays closed until ``OPS_MACHINE_INTAKE=enabled``.
Persona tokens are never producers. A simulator calls ``accept_batch`` in
process. Normalized numbers land in ``samples``. Source event id, receipt
time, original unit and mode land in ``sample_extensions``.

Limits (also enforced in tests):

- ``MAX_BODY_BYTES`` = 65536 request bytes
- ``MAX_EVENTS`` = 50 events in one batch
- ``MAX_FUTURE_SKEW_S`` = 120 seconds after server time
- value must be finite and fit ``Numeric(12, 4)`` after conversion
- documented unit conversions: ``in/s`` and ``mm/s`` by 25.4, ``mA`` and ``A`` by 1000

One accepted sample exists per signal per observation instant. A later event
at or before that instant is quarantined. An identical namespaced event id is
a duplicate. The same id with a different payload is a conflict.
"""

from __future__ import annotations

import hashlib
import math
import os
from datetime import datetime, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.errors import V1Error
from app.v1.ops.models import (
    Connection,
    IngestCursor,
    OpsIngestCounter,
    SampleExtension,
    SignalBinding,
    TelemetryQuarantine,
)
from app.v1.ops.schema import TelemetryBatchIn, TelemetryEventIn
from app.v1.store import Sample, Signal, as_utc, new_id, utcnow

MAX_BODY_BYTES = 65_536
MAX_EVENTS = 50
MAX_FUTURE_SKEW_S = 120
INTAKE_ENV = "OPS_MACHINE_INTAKE"
QUANT = Decimal("0.0001")
MODES = frozenset({"production", "idle", "maintenance", "unknown"})
QUALITIES = frozenset({"good", "bad", "uncertain"})
# Multiply a value in the source unit to obtain the signal unit.
CONVERSIONS: dict[tuple[str, str], Decimal] = {
    ("in/s", "mm/s"): Decimal("25.4"),
    ("mm/s", "in/s"): Decimal(1) / Decimal("25.4"),
    ("mA", "A"): Decimal("0.001"),
    ("A", "mA"): Decimal("1000"),
}


def intake_enabled() -> bool:
    return os.environ.get(INTAKE_ENV, "").strip() == "enabled"


def namespaced_event_id(connection_id: str, source_event_id: str) -> str:
    """Readable source identity stored on the extension row."""
    return f"{connection_id}:{source_event_id}"


def stored_sample_event_id(connection_id: str, source_event_id: str) -> str:
    """Fit the legacy ``samples.event_id`` width while staying source-scoped.

    The full ``connection:event`` string is kept on ``sample_extensions``.
    """
    digest = hashlib.sha256(f"{connection_id}:{source_event_id}".encode("utf-8")).hexdigest()
    return f"src:{digest[:40]}"


def payload_fingerprint(event: TelemetryEventIn, normalized: Decimal | None) -> str:
    raw = "|".join(
        [
            event.eventId,
            event.deviceKey,
            event.tag,
            event.unit,
            event.quality,
            event.mode,
            event.observedAt,
            "" if normalized is None else format(normalized, "f"),
            _raw_value_token(event.value),
        ]
    )
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _raw_value_token(value: object) -> str:
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        return repr(value)
    return str(value).strip()


def parse_observed(raw: str) -> datetime:
    text = raw.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as exc:
        raise V1Error(422, "validation", "Invalid fields.") from exc
    if parsed.tzinfo is None:
        raise V1Error(422, "validation", "Invalid fields.")
    return as_utc(parsed)


def parse_finite(value: object) -> Decimal:
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        raise V1Error(422, "validation", "Invalid fields.")
    if isinstance(value, float) and not math.isfinite(value):
        raise V1Error(422, "validation", "Invalid fields.")
    token = str(value).strip()
    if token.lower() in {"nan", "+nan", "-nan", "inf", "+inf", "-inf", "infinity", "+infinity", "-infinity"}:
        raise V1Error(422, "validation", "Invalid fields.")
    try:
        parsed = Decimal(token)
    except InvalidOperation as exc:
        raise V1Error(422, "validation", "Invalid fields.") from exc
    if not parsed.is_finite():
        raise V1Error(422, "validation", "Invalid fields.")
    return parsed


def normalize_unit(value: Decimal, source_unit: str, signal_unit: str) -> Decimal:
    if source_unit == signal_unit:
        factor = Decimal(1)
    else:
        factor = CONVERSIONS.get((source_unit, signal_unit))
        if factor is None:
            raise V1Error(422, "validation", "Unsupported unit.")
    normalized = (value * factor).quantize(QUANT, rounding=ROUND_HALF_UP)
    if not normalized.is_finite() or abs(normalized) >= Decimal("100000000"):
        raise V1Error(422, "validation", "Invalid fields.")
    return normalized


def _event_result(event_id: str, status: str, reason: str | None = None, **extra) -> dict:
    body = {"eventId": event_id, "status": status}
    if reason:
        body["reason"] = reason
    body.update(extra)
    return body


def _require_connection(db: Session, connection_id: str) -> Connection:
    connection = db.get(Connection, connection_id)
    if connection is None:
        raise V1Error(404, "validation", "Connection was not found.")
    if connection.status != "active":
        raise V1Error(409, "dependency_offline", "Connection is not active.")
    if connection.transport_state == "offline":
        raise V1Error(409, "dependency_offline", "Connection transport is offline.")
    return connection


def _binding(db: Session, connection: Connection, device_key: str, tag: str) -> SignalBinding | None:
    return db.scalar(
        select(SignalBinding).where(
            SignalBinding.site_id == connection.site_id,
            SignalBinding.connection_id == connection.id,
            SignalBinding.external_device_key == device_key,
            SignalBinding.tag_key == tag,
            SignalBinding.status == "active",
        )
    )


def _lock_cursor(db: Session, site_id: str, signal_id: str) -> IngestCursor | None:
    stmt = select(IngestCursor).where(
        IngestCursor.site_id == site_id,
        IngestCursor.signal_id == signal_id,
    )
    bind = db.get_bind()
    if bind is not None and bind.dialect.name == "postgresql":
        stmt = stmt.with_for_update()
    return db.scalar(stmt)


def _remember(
    db: Session,
    *,
    connection: Connection,
    signal_id: str,
    observed: datetime,
    sample_id: str,
    received_at: datetime,
) -> None:
    cursor = _lock_cursor(db, connection.site_id, signal_id)
    if cursor is None:
        db.add(
            IngestCursor(
                site_id=connection.site_id,
                signal_id=signal_id,
                connection_id=connection.id,
                last_observed_at=observed,
                last_sample_id=sample_id,
                updated_at=received_at,
            )
        )
        return
    cursor.connection_id = connection.id
    cursor.last_observed_at = observed
    cursor.last_sample_id = sample_id
    cursor.updated_at = received_at


def _quarantine(
    db: Session,
    *,
    connection: Connection,
    signal_id: str | None,
    event: TelemetryEventIn,
    observed: datetime,
    received_at: datetime,
    reason: str,
    digest: str,
) -> dict:
    namespaced = namespaced_event_id(connection.id, event.eventId)
    existing = db.scalar(
        select(TelemetryQuarantine).where(
            TelemetryQuarantine.site_id == connection.site_id,
            TelemetryQuarantine.namespaced_event_id == namespaced,
        )
    )
    if existing is not None:
        if existing.payload_sha256 == digest:
            return _event_result(event.eventId, "duplicate", "quarantine")
        return _event_result(event.eventId, "rejected", "conflict")
    db.add(
        TelemetryQuarantine(
            site_id=connection.site_id,
            connection_id=connection.id,
            signal_id=signal_id,
            source_event_id=event.eventId,
            namespaced_event_id=namespaced,
            observed_at=observed,
            received_at=received_at,
            reason=reason,
            payload_sha256=digest,
            detail={
                "deviceKey": event.deviceKey,
                "tag": event.tag,
                "unit": event.unit,
                "quality": event.quality,
                "mode": event.mode,
                "value": _raw_value_token(event.value),
            },
        )
    )
    return _event_result(event.eventId, "quarantined", reason)


def _accept_one(
    db: Session,
    connection: Connection,
    event: TelemetryEventIn,
    *,
    received_at: datetime,
) -> dict:
    if event.quality not in QUALITIES:
        return _event_result(event.eventId, "rejected", "quality")
    if event.mode not in MODES:
        return _event_result(event.eventId, "rejected", "mode")
    try:
        observed = parse_observed(event.observedAt)
    except V1Error:
        return _event_result(event.eventId, "rejected", "clock")
    try:
        original = parse_finite(event.value)
    except V1Error:
        return _event_result(event.eventId, "rejected", "value")

    if observed > received_at + timedelta(seconds=MAX_FUTURE_SKEW_S):
        return _event_result(event.eventId, "rejected", "clock_skew")

    binding = _binding(db, connection, event.deviceKey, event.tag)
    if binding is None:
        return _event_result(event.eventId, "rejected", "unknown_tag")
    signal = db.get(Signal, binding.signal_id)
    if signal is None or signal.site_id != connection.site_id or signal.asset_id != binding.asset_id:
        return _event_result(event.eventId, "rejected", "unknown_tag")
    try:
        normalized = normalize_unit(original, event.unit, signal.unit)
    except V1Error:
        return _event_result(event.eventId, "rejected", "unsupported_unit")

    digest = payload_fingerprint(event, normalized)
    namespaced = namespaced_event_id(connection.id, event.eventId)
    prior = db.scalar(
        select(SampleExtension).where(
            SampleExtension.site_id == connection.site_id,
            SampleExtension.namespaced_event_id == namespaced,
        )
    )
    if prior is not None:
        if prior.payload_sha256 == digest:
            return _event_result(event.eventId, "duplicate", sampleId=prior.sample_id)
        return _event_result(event.eventId, "rejected", "conflict")

    cursor = _lock_cursor(db, connection.site_id, signal.id)
    if cursor is not None and observed < as_utc(cursor.last_observed_at):
        return _quarantine(
            db,
            connection=connection,
            signal_id=signal.id,
            event=event,
            observed=observed,
            received_at=received_at,
            reason="late",
            digest=digest,
        )
    if cursor is not None and observed == as_utc(cursor.last_observed_at):
        return _quarantine(
            db,
            connection=connection,
            signal_id=signal.id,
            event=event,
            observed=observed,
            received_at=received_at,
            reason="equal_time",
            digest=digest,
        )

    sample = Sample(
        site_id=connection.site_id,
        signal_id=signal.id,
        event_id=stored_sample_event_id(connection.id, event.eventId),
        observed_at=observed,
        value=normalized,
        quality=event.quality,
        created_at=received_at,
    )
    db.add(sample)
    db.flush()
    db.add(
        SampleExtension(
            site_id=connection.site_id,
            sample_id=sample.id,
            connection_id=connection.id,
            signal_id=signal.id,
            source_event_id=event.eventId,
            namespaced_event_id=namespaced,
            observed_at=observed,
            received_at=received_at,
            original_unit=event.unit,
            original_value=original,
            mode=event.mode,
            quality=event.quality,
            payload_sha256=digest,
        )
    )
    _remember(
        db,
        connection=connection,
        signal_id=signal.id,
        observed=observed,
        sample_id=sample.id,
        received_at=received_at,
    )
    db.flush()
    return _event_result(
        event.eventId,
        "accepted",
        sampleId=sample.id,
        signalId=signal.id,
        assetId=signal.asset_id,
        value=format(normalized, "f"),
        unit=signal.unit,
        quality=event.quality,
    )


def accept_batch(
    db: Session,
    connection_id: str,
    batch: TelemetryBatchIn,
    *,
    now: datetime | None = None,
) -> dict:
    """Accept a batch for one active connection. Caller commits."""
    if len(batch.events) > MAX_EVENTS:
        raise V1Error(422, "validation", "Batch exceeds the event limit.")
    if batch.connectionId and batch.connectionId != connection_id:
        raise V1Error(403, "forbidden", "Action is not permitted.")
    connection = _require_connection(db, connection_id)
    received_at = as_utc(now or utcnow())
    results = []
    for event in batch.events:
        nested = db.begin_nested()
        try:
            results.append(_accept_one(db, connection, event, received_at=received_at))
            nested.commit()
        except Exception:
            nested.rollback()
            results.append(_event_result(event.eventId, "rejected", "conflict"))
    connection.last_heartbeat_at = received_at
    connection.updated_at = received_at
    _count_results(db, connection, results)
    return {
        "connectionId": connection.id,
        "siteId": connection.site_id,
        "receivedAt": received_at.isoformat().replace("+00:00", "Z"),
        "heartbeatAt": received_at.isoformat().replace("+00:00", "Z"),
        "results": results,
        "provenance": {"source": "v1.ops.ingest", "simulator": connection.kind == "simulator"},
    }


def _count_results(db: Session, connection: Connection, results: list[dict]) -> None:
    """Persist processed, duplicate, and quarantined totals. Does not store payloads."""
    row = db.get(OpsIngestCounter, connection.id)
    if row is None:
        row = OpsIngestCounter(
            connection_id=connection.id,
            site_id=connection.site_id,
            processed=0,
            duplicate=0,
            quarantined=0,
            rejected=0,
        )
        db.add(row)
    for item in results:
        status = item.get("status")
        if status == "accepted":
            row.processed += 1
        elif status == "duplicate":
            row.duplicate += 1
        elif status == "quarantined":
            row.quarantined += 1
        elif status == "rejected":
            row.rejected += 1


def accept_simulator_batch(
    db: Session,
    connection_id: str,
    batch: TelemetryBatchIn,
    *,
    now: datetime | None = None,
) -> dict:
    connection = db.get(Connection, connection_id)
    if connection is None or connection.kind != "simulator":
        raise V1Error(403, "forbidden", "Action is not permitted.")
    return accept_batch(db, connection_id, batch, now=now)


def resolve_machine_producer(db: Session, token: str) -> Connection:
    """Match a machine client credential. Does not accept persona subjects."""
    from hmac import compare_digest

    from app.v1.ops.models import MachineClient

    if not token.startswith("machine:"):
        raise V1Error(401, "unauthorized", "Invalid identity.")
    key, sep, secret = token[len("machine:") :].partition(":")
    if not sep or not key or not secret:
        raise V1Error(401, "unauthorized", "Invalid identity.")
    digest = hashlib.sha256(secret.encode("utf-8")).hexdigest()
    rows = list(db.scalars(select(MachineClient).where(MachineClient.client_key == key)))
    matched = [row for row in rows if compare_digest(row.secret_hash, digest)]
    if len(matched) != 1:
        raise V1Error(401, "unauthorized", "Invalid identity.")
    connection = db.get(Connection, matched[0].connection_id)
    if connection is None or connection.site_id != matched[0].site_id:
        raise V1Error(401, "unauthorized", "Invalid identity.")
    return connection
