"""Asset readings and a bounded line snapshot.

Queries are a fixed set: assets, latest samples, last good samples, open
incidents, and connection heartbeats. Empty time ranges stay empty. Long
ranges return extrema inside each bucket and do not invent zero samples.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.v1.auth import Principal
from app.v1.errors import V1Error
from app.v1.ops.health import monitor_for
from app.v1.ops.models import Connection, SampleExtension
from app.v1.store import Asset, Incident, Sample, Signal, as_utc, iso_z, utcnow

MAX_WINDOW = timedelta(days=7)
MAX_POINTS = 1000
DEFAULT_POINTS = 500
SNAPSHOT_INCIDENT_CAP = 50


def _iso(value: datetime | None) -> str | None:
    if value is None:
        return None
    return iso_z(as_utc(value))


def _decimal(value: Decimal | None) -> str | None:
    if value is None:
        return None
    return format(Decimal(value), "f")


def _parse_bound(raw: str | None, *, label: str) -> datetime | None:
    if raw is None or not raw.strip():
        return None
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


def _line_assets(db: Session, principal: Principal) -> list[Asset]:
    stmt = select(Asset).where(Asset.site_id == principal.site_id)
    if principal.line_id is not None:
        stmt = stmt.where(Asset.line_id == principal.line_id)
    return list(db.scalars(stmt.order_by(Asset.code.asc())))


def _signals_for(db: Session, site_id: str, asset_ids: list[str]) -> list[Signal]:
    if not asset_ids:
        return []
    return list(
        db.scalars(
            select(Signal)
            .where(Signal.site_id == site_id, Signal.asset_id.in_(asset_ids))
            .order_by(Signal.code.asc())
        )
    )


def _latest_rows(db: Session, site_id: str, signal_ids: list[str]) -> dict[str, Sample]:
    if not signal_ids:
        return {}
    latest_at = (
        select(Sample.signal_id, func.max(Sample.observed_at).label("observed_at"))
        .where(Sample.site_id == site_id, Sample.signal_id.in_(signal_ids))
        .group_by(Sample.signal_id)
        .subquery()
    )
    rows = db.execute(
        select(Sample).join(
            latest_at,
            (Sample.signal_id == latest_at.c.signal_id) & (Sample.observed_at == latest_at.c.observed_at),
        )
    ).scalars()
    found: dict[str, Sample] = {}
    for row in rows:
        current = found.get(row.signal_id)
        if current is None or row.id > current.id:
            found[row.signal_id] = row
    return found


def _last_good(db: Session, site_id: str, signal_ids: list[str]) -> dict[str, datetime]:
    if not signal_ids:
        return {}
    rows = db.execute(
        select(Sample.signal_id, func.max(Sample.observed_at)).where(
            Sample.site_id == site_id,
            Sample.signal_id.in_(signal_ids),
            Sample.quality == "good",
        ).group_by(Sample.signal_id)
    ).all()
    return {signal_id: as_utc(observed) for signal_id, observed in rows}


def _extensions(db: Session, site_id: str, sample_ids: list[str]) -> dict[str, SampleExtension]:
    if not sample_ids:
        return {}
    rows = db.scalars(
        select(SampleExtension).where(
            SampleExtension.site_id == site_id,
            SampleExtension.sample_id.in_(sample_ids),
        )
    )
    return {row.sample_id: row for row in rows}


def _connections(db: Session, site_id: str, connection_ids: list[str]) -> dict[str, Connection]:
    if not connection_ids:
        return {}
    rows = db.scalars(select(Connection).where(Connection.site_id == site_id, Connection.id.in_(connection_ids)))
    return {row.id: row for row in rows}


def _reading(
    signal: Signal,
    sample: Sample | None,
    extension: SampleExtension | None,
    connection: Connection | None,
    last_good: datetime | None,
    *,
    server_time: datetime,
) -> dict:
    observed = as_utc(sample.observed_at) if sample is not None else None
    age = None if observed is None else max(0, int((server_time - observed).total_seconds()))
    if sample is None:
        status = "missing"
    elif sample.quality != "good":
        status = sample.quality
    elif age is not None and age > signal.stale_after_s:
        status = "stale"
    else:
        status = "good"
    source = None
    if connection is not None:
        source = {
            "connectionId": connection.id,
            "kind": connection.kind,
            "name": connection.name,
            "transport": connection.transport_state,
            "simulator": connection.kind == "simulator",
            "heartbeatAt": _iso(connection.last_heartbeat_at),
        }
    elif sample is not None:
        source = {"kind": "legacy", "simulator": False, "transport": "unknown", "heartbeatAt": None}
    return {
        "signalId": signal.id,
        "code": signal.code,
        "unit": signal.unit,
        "quality": sample.quality if sample is not None else None,
        "status": status,
        "value": _decimal(sample.value) if sample is not None else None,
        "observedAt": _iso(observed),
        "receivedAt": _iso(extension.received_at) if extension is not None else None,
        "lastGoodAt": _iso(last_good),
        "mode": extension.mode if extension is not None else None,
        "originalUnit": extension.original_unit if extension is not None else None,
        "ageSeconds": age,
        "source": source,
    }


def _asset_body(
    asset: Asset,
    signals: list[Signal],
    latest: dict[str, Sample],
    goods: dict[str, datetime],
    extensions: dict[str, SampleExtension],
    connections: dict[str, Connection],
    *,
    server_time: datetime,
) -> dict:
    readings = []
    for signal in signals:
        sample = latest.get(signal.id)
        extension = extensions.get(sample.id) if sample is not None else None
        connection = connections.get(extension.connection_id) if extension is not None else None
        readings.append(
            _reading(
                signal,
                sample,
                extension,
                connection,
                goods.get(signal.id),
                server_time=server_time,
            )
        )
    return {
        "assetId": asset.id,
        "code": asset.code,
        "lineId": asset.line_id,
        "state": asset.state,
        "signals": readings,
    }


def _bundle(db: Session, principal: Principal, assets: list[Asset], *, server_time: datetime) -> list[dict]:
    signals = _signals_for(db, principal.site_id, [asset.id for asset in assets])
    by_asset: dict[str, list[Signal]] = {}
    for signal in signals:
        by_asset.setdefault(signal.asset_id, []).append(signal)
    signal_ids = [signal.id for signal in signals]
    latest = _latest_rows(db, principal.site_id, signal_ids)
    goods = _last_good(db, principal.site_id, signal_ids)
    extensions = _extensions(db, principal.site_id, [row.id for row in latest.values()])
    connections = _connections(
        db,
        principal.site_id,
        [row.connection_id for row in extensions.values()],
    )
    return [
        _asset_body(
            asset,
            by_asset.get(asset.id, []),
            latest,
            goods,
            extensions,
            connections,
            server_time=server_time,
        )
        for asset in assets
    ]


def list_assets(db: Session, principal: Principal) -> dict:
    server_time = utcnow()
    assets = _line_assets(db, principal)
    return {
        "serverTime": _iso(server_time),
        "items": _bundle(db, principal, assets, server_time=server_time),
        "provenance": {"source": "v1.ops.telemetry"},
    }


def get_asset(db: Session, principal: Principal, asset_id: str) -> dict:
    asset = db.get(Asset, asset_id)
    if asset is None or asset.site_id != principal.site_id:
        raise V1Error(404, "validation", "Asset was not found.")
    if principal.line_id is not None and asset.line_id != principal.line_id:
        raise V1Error(404, "validation", "Asset was not found.")
    server_time = utcnow()
    body = _bundle(db, principal, [asset], server_time=server_time)[0]
    body["serverTime"] = _iso(server_time)
    body["provenance"] = {"source": "v1.ops.telemetry"}
    return body


def _points(db: Session, signal: Signal, start: datetime, end: datetime) -> list[Sample]:
    return list(
        db.scalars(
            select(Sample)
            .where(
                Sample.site_id == signal.site_id,
                Sample.signal_id == signal.id,
                Sample.observed_at >= start,
                Sample.observed_at < end,
            )
            .order_by(Sample.observed_at.asc(), Sample.id.asc())
        )
    )


def _bucket(points: list[Sample], start: datetime, end: datetime, max_points: int) -> list[Sample]:
    """Keep the low and high value in each slice so a long range cannot hide an extremum."""
    if len(points) <= max_points:
        return points
    slots = max(1, max_points // 2)
    width = (end - start) / slots
    chosen: list[Sample] = []
    seen: set[str] = set()
    for index in range(slots):
        left = start + width * index
        right = end if index == slots - 1 else start + width * (index + 1)
        group = [point for point in points if left <= as_utc(point.observed_at) < right or (index == slots - 1 and as_utc(point.observed_at) == end)]
        if not group:
            continue
        ordered = sorted(group, key=lambda point: (Decimal(point.value), point.id))
        for point in (ordered[0], ordered[-1]):
            if point.id not in seen:
                seen.add(point.id)
                chosen.append(point)
    chosen.sort(key=lambda point: (as_utc(point.observed_at), point.id))
    return chosen


def series(
    db: Session,
    principal: Principal,
    asset_id: str,
    *,
    signal_id: str | None,
    start_raw: str | None,
    end_raw: str | None,
    max_points: int | None,
) -> dict:
    asset_body = get_asset(db, principal, asset_id)
    signals = list(
        db.scalars(
            select(Signal).where(Signal.site_id == principal.site_id, Signal.asset_id == asset_id)
        )
    )
    if signal_id is not None:
        signals = [signal for signal in signals if signal.id == signal_id]
        if not signals:
            raise V1Error(404, "validation", "Signal was not found.")
    end = _parse_bound(end_raw, label="to") or utcnow()
    start = _parse_bound(start_raw, label="from") or (end - timedelta(hours=1))
    if start >= end:
        raise V1Error(422, "validation", "Invalid fields.")
    if end - start > MAX_WINDOW:
        raise V1Error(422, "validation", "Time window is too large.")
    limit = DEFAULT_POINTS if max_points is None else max_points
    if limit < 2 or limit > MAX_POINTS:
        raise V1Error(422, "validation", "Invalid fields.")
    server_time = utcnow()
    series_rows = []
    for signal in signals:
        raw = _points(db, signal, start, end)
        shown = _bucket(raw, start, end, max(1, limit // max(1, len(signals))))
        extensions = _extensions(db, principal.site_id, [point.id for point in shown])
        points = []
        previous: datetime | None = None
        for point in shown:
            observed = as_utc(point.observed_at)
            gap = previous is not None and (observed - previous).total_seconds() > signal.stale_after_s
            extension = extensions.get(point.id)
            points.append(
                {
                    "observedAt": _iso(observed),
                    "value": _decimal(point.value),
                    "quality": point.quality,
                    "gapBefore": gap,
                    "mode": None if extension is None else extension.mode,
                }
            )
            previous = observed
        series_rows.append(
            {
                "signalId": signal.id,
                "unit": signal.unit,
                "truncated": len(shown) < len(raw),
                "points": points,
            }
        )
    return {
        "assetId": asset_body["assetId"],
        "serverTime": _iso(server_time),
        "from": _iso(start),
        "to": _iso(end),
        "series": series_rows,
        "provenance": {"source": "v1.ops.telemetry"},
    }


def snapshot(db: Session, principal: Principal) -> dict:
    server_time = utcnow()
    assets = _line_assets(db, principal)
    items = _bundle(db, principal, assets, server_time=server_time)
    incident_stmt = select(Incident).where(
        Incident.site_id == principal.site_id,
        Incident.state != "closed",
    )
    if principal.line_id is not None:
        asset_ids = [asset.id for asset in assets]
        if asset_ids:
            incident_stmt = incident_stmt.where(Incident.asset_id.in_(asset_ids))
        else:
            incident_stmt = incident_stmt.where(Incident.asset_id.is_(None))
    incident_stmt = incident_stmt.order_by(Incident.opened_at.desc()).limit(SNAPSHOT_INCIDENT_CAP)
    incident_rows = list(db.scalars(incident_stmt))
    incidents = [
        {
            "incidentId": row.id,
            "assetId": row.asset_id,
            "signalId": row.signal_id,
            "state": row.state,
            "openedAt": _iso(row.opened_at),
        }
        for row in incident_rows
    ]
    open_assets = {row.asset_id for row in incident_rows if row.asset_id}
    # Pending excursions stay on the pure monitor function. Joining rule_state
    # here would add a ninth snapshot read past the fixed query budget.
    for item in items:
        item["monitor"] = monitor_for(
            item["signals"],
            incident_open=item["assetId"] in open_assets,
            pending_excursion=False,
        )
    return {
        "serverTime": _iso(server_time),
        "assets": items,
        "incidents": incidents,
        "provenance": {"source": "v1.ops.telemetry"},
    }
