"""Authorization and persistence for operations foundations.

Site and line come from the caller membership. Payload site ids are never
authoritative. Machine client secrets are hashed and are not returned.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from hashlib import sha256

from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.v1.auth import READ_ROLES, Principal
from app.v1.errors import V1Error
from app.v1.ops.schema import BindingIn, ConnectionIn, DiscoveryIn, JobIn, TopologyIn
from app.v1.store import (
    Actor,
    Asset,
    Line,
    Signal,
    as_utc,
    decode_cursor,
    encode_cursor,
    iso_z,
    new_id,
    record_audit,
    reject_foreign_site,
    unavailable,
    utcnow,
)
from app.v1.ops.models import (
    AssetProfile,
    Candidate,
    Connection,
    DiscoveryRun,
    MachineClient,
    OpsJob,
    SignalBinding,
    TopologyEdge,
)

CURATE_ROLES = frozenset({"technician", "supervisor", "admin"})
SIMULATOR_ROLES = frozenset({"supervisor", "admin"})
REVIEW_ROLES = frozenset({"supervisor", "admin"})
GATEWAY_ROLES = frozenset({"admin"})

FEATURE_FLAGS = {
    "ops.context": True,
    "ops.connections": True,
    "ops.discovery": True,
    "ops.jobs": True,
    "ops.ingest": False,
    "ops.pipelines": False,
    "ops.forecasts": False,
}

SECRET_KEYS = frozenset(
    {"secret", "password", "token", "authorization", "secrethash", "secret_hash", "apikey", "api_key"}
)
MAX_LIMIT = 100
DEFAULT_LIMIT = 50
TRANSPORT_STATES = frozenset({"unknown", "reachable", "offline"})
RELATIONS = frozenset({"feeds", "drives", "contains", "monitors"})


def capabilities_for(role: str) -> dict:
    return {
        "readOperations": role in READ_ROLES,
        "curateMappings": role in CURATE_ROLES,
        "draftProposals": role in CURATE_ROLES,
        "manageSimulatorConnections": role in SIMULATOR_ROLES,
        "reviewAnotherAuthorsRevision": role in REVIEW_ROLES,
        "manageExternalGateways": role in GATEWAY_ROLES,
    }


def provenance(source: str) -> dict:
    return {"source": source, "generatedAt": iso_z(utcnow()), "demoPersona": True}


def require_capability(db: Session, principal: Principal, actor: Actor, allowed: frozenset[str], action: str) -> None:
    if principal.role not in allowed:
        record_audit(
            db,
            site_id=actor.site_id,
            actor_id=actor.user_id,
            action=action,
            resource_id=action,
            result="denied",
            trace_id=actor.trace_id,
        )
        db.commit()
        raise V1Error(403, "forbidden", "Action is not permitted.")


def build_context(db: Session, principal: Principal) -> dict:
    lines = list(
        db.scalars(
            select(Line).where(Line.site_id == principal.site_id).order_by(Line.code)
        )
    )
    if principal.line_id:
        lines = [line for line in lines if line.id == principal.line_id]
    from app.v1.store import Site

    site = db.get(Site, principal.site_id)
    if site is None:
        raise V1Error(403, "forbidden", "Action is not permitted.")
    return {
        "site": {"siteId": site.id, "code": site.code, "name": site.name, "zone": site.zone},
        "lines": [{"lineId": line.id, "code": line.code, "name": line.name} for line in lines],
        "lineScope": {"lineId": principal.line_id, "restricted": principal.line_id is not None},
        "role": principal.role,
        "subject": principal.subject,
        "capabilities": capabilities_for(principal.role),
        "serverTime": iso_z(utcnow()),
        "featureFlags": dict(FEATURE_FLAGS),
        "provenance": provenance("v1.membership"),
    }


def parse_limit(raw: int | None) -> int:
    if raw is None:
        return DEFAULT_LIMIT
    if raw < 1 or raw > MAX_LIMIT:
        raise V1Error(422, "validation", "Invalid fields.")
    return raw


def _cursor_parts(cursor: str | None) -> tuple[datetime, str] | None:
    if not cursor:
        return None
    try:
        raw = decode_cursor(cursor)
        stamp, row_id = raw.split("|", 1)
        parsed = datetime.fromisoformat(stamp.replace("Z", "+00:00"))
    except (ValueError, V1Error):
        raise V1Error(422, "validation", "Invalid cursor.")
    if not row_id:
        raise V1Error(422, "validation", "Invalid cursor.")
    return as_utc(parsed), row_id


def _next_cursor(rows: list, limit: int):
    if len(rows) <= limit:
        return rows, None
    kept = rows[:limit]
    last = kept[-1]
    token = encode_cursor(f"{iso_z(last.created_at)}|{last.id}")
    return kept, token


def _page_filter(model, cursor: str | None):
    parsed = _cursor_parts(cursor)
    if parsed is None:
        return None
    stamp, row_id = parsed
    return or_(
        model.created_at > stamp,
        and_(model.created_at == stamp, model.id > row_id),
    )


def connection_view(row: Connection, client_key: str | None) -> dict:
    identity = "simulator" if row.kind == "simulator" else "external_gateway"
    return {
        "connectionId": row.id,
        "name": row.name,
        "kind": row.kind,
        "identity": identity,
        "simulator": row.kind == "simulator",
        "transportState": row.transport_state,
        "status": row.status,
        "lineId": row.line_id,
        "siteId": row.site_id,
        "machineClientKey": client_key,
        "createdAt": iso_z(row.created_at),
        "provenance": provenance("v1.connections"),
    }


def _client_key(db: Session, row: Connection) -> str | None:
    client = db.scalar(
        select(MachineClient).where(
            MachineClient.site_id == row.site_id,
            MachineClient.connection_id == row.id,
        )
    )
    return client.client_key if client else None


def _scoped_line(db: Session, actor: Actor, line_ref: str | None) -> Line:
    if actor.line_id and line_ref and line_ref not in (actor.line_id,):
        line = db.scalar(select(Line).where(Line.site_id == actor.site_id, or_(Line.id == line_ref, Line.code == line_ref)))
        if line is None:
            unavailable(db, actor)
        if line.id != actor.line_id:
            raise V1Error(403, "forbidden", "Action is not permitted.")
    ref = line_ref or actor.line_id
    if ref is None:
        raise V1Error(422, "validation", "Invalid fields.")
    row = db.scalar(select(Line).where(Line.site_id == actor.site_id, or_(Line.id == ref, Line.code == ref)))
    if row is None or (actor.line_id and row.id != actor.line_id):
        unavailable(db, actor)
    return row


def _asset(db: Session, actor: Actor, ref: str, line: Line) -> Asset:
    row = db.scalar(
        select(Asset).where(Asset.site_id == actor.site_id, or_(Asset.id == ref, Asset.code == ref))
    )
    if row is None or row.line_id != line.id:
        unavailable(db, actor)
    return row


def _signal(db: Session, actor: Actor, ref: str, asset: Asset) -> Signal:
    row = db.scalar(
        select(Signal).where(Signal.site_id == actor.site_id, or_(Signal.id == ref, Signal.code == ref))
    )
    if row is None:
        unavailable(db, actor)
    if row.asset_id != asset.id:
        raise V1Error(422, "validation", "Signal does not belong to the asset.")
    return row


def _hash_secret(secret: str) -> str:
    return sha256(secret.encode("utf-8")).hexdigest()


def _contains_secret(value) -> bool:
    if isinstance(value, dict):
        for key, item in value.items():
            if str(key).lower().replace("-", "") in SECRET_KEYS or _contains_secret(item):
                return True
        return False
    if isinstance(value, list):
        return any(_contains_secret(item) for item in value)
    return False


def _flush(db: Session) -> None:
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise V1Error(409, "conflict", "The operation conflicts with an existing record.") from None


def create_connection(db: Session, principal: Principal, actor: Actor, body: ConnectionIn) -> dict:
    reject_foreign_site(db, actor, body.siteId)
    if body.transportState not in TRANSPORT_STATES:
        raise V1Error(422, "validation", "Invalid fields.")
    if body.kind == "simulator":
        require_capability(db, principal, actor, SIMULATOR_ROLES, "ops.connection.denied")
    elif body.kind == "external_gateway":
        require_capability(db, principal, actor, GATEWAY_ROLES, "ops.connection.denied")
    else:
        raise V1Error(422, "validation", "Invalid fields.")
    line = _scoped_line(db, actor, body.lineId)
    name = body.name.strip()
    if not name:
        raise V1Error(422, "validation", "Invalid fields.")
    row = Connection(
        id=new_id(),
        site_id=actor.site_id,
        line_id=line.id,
        name=name,
        kind=body.kind,
        status="active",
        transport_state=body.transportState,
        created_by=actor.user_id,
        updated_at=utcnow(),
    )
    db.add(row)
    client_key = None
    if body.machineClient is not None:
        client_key = body.machineClient.clientKey.strip()
        db.add(
            MachineClient(
                site_id=actor.site_id,
                connection_id=row.id,
                client_key=client_key,
                secret_hash=_hash_secret(body.machineClient.secret),
            )
        )
    _flush(db)
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="ops.connection.create",
        resource_id=row.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    return connection_view(row, client_key)


def list_connections(db: Session, actor: Actor, cursor: str | None, limit: int, site_ref: str | None) -> dict:
    reject_foreign_site(db, actor, site_ref)
    stmt = select(Connection).where(Connection.site_id == actor.site_id)
    if actor.line_id:
        stmt = stmt.where(Connection.line_id == actor.line_id)
    clause = _page_filter(Connection, cursor)
    if clause is not None:
        stmt = stmt.where(clause)
    stmt = stmt.order_by(Connection.created_at, Connection.id).limit(limit + 1)
    rows = list(db.scalars(stmt))
    kept, next_cursor = _next_cursor(rows, limit)
    return {
        "items": [connection_view(row, _client_key(db, row)) for row in kept],
        "nextCursor": next_cursor,
        "limit": limit,
        "provenance": provenance("v1.connections"),
    }


def get_connection(db: Session, actor: Actor, connection_id: str) -> dict:
    row = db.scalar(
        select(Connection).where(Connection.site_id == actor.site_id, Connection.id == connection_id)
    )
    if row is None or (actor.line_id and row.line_id != actor.line_id):
        unavailable(db, actor)
    return connection_view(row, _client_key(db, row))


def probe_connection(db: Session, actor: Actor, connection_id: str) -> dict:
    """Read the stored transport state. This does not open a socket."""
    row = db.scalar(
        select(Connection).where(Connection.site_id == actor.site_id, Connection.id == connection_id)
    )
    if row is None or (actor.line_id and row.line_id != actor.line_id):
        unavailable(db, actor)
    if row.transport_state != "reachable":
        raise V1Error(503, "dependency_offline", "The recorded transport state is not reachable.")
    return {
        "connectionId": row.id,
        "transportState": row.transport_state,
        "identity": "simulator" if row.kind == "simulator" else "external_gateway",
        "checked": "stored-state",
        "networkScan": False,
        "provenance": provenance("v1.connections"),
    }


def _confidence(value: float | None) -> Decimal | None:
    if value is None:
        return None
    if value != value or value in (float("inf"), float("-inf")):
        raise V1Error(422, "validation", "Invalid fields.")
    try:
        number = Decimal(str(value))
    except Exception as exc:
        raise V1Error(422, "validation", "Invalid fields.") from exc
    if not number.is_finite() or number < 0 or number > 1:
        raise V1Error(422, "validation", "Invalid fields.")
    return number


def create_discovery(db: Session, principal: Principal, actor: Actor, connection_id: str, body: DiscoveryIn) -> dict:
    reject_foreign_site(db, actor, body.siteId)
    require_capability(db, principal, actor, CURATE_ROLES, "ops.discovery.denied")
    connection = db.scalar(
        select(Connection).where(Connection.site_id == actor.site_id, Connection.id == connection_id)
    )
    if connection is None or (actor.line_id and connection.line_id != actor.line_id):
        unavailable(db, actor)
    seen: set[tuple[str, str]] = set()
    prepared = []
    for item in body.candidates:
        identity = (item.externalDeviceKey.strip(), item.tagKey.strip())
        if identity in seen:
            raise V1Error(422, "validation", "Invalid fields.")
        seen.add(identity)
        prepared.append((identity, _confidence(item.confidence)))
    run = DiscoveryRun(
        site_id=actor.site_id,
        connection_id=connection.id,
        scan_key=body.scanKey.strip(),
        status="completed",
    )
    db.add(run)
    _flush(db)
    candidates = []
    for (device_key, tag_key), confidence in prepared:
        candidate = Candidate(
            site_id=actor.site_id,
            discovery_run_id=run.id,
            connection_id=connection.id,
            external_device_key=device_key,
            tag_key=tag_key,
            confidence=confidence,
            mapping_state="unmatched",
        )
        db.add(candidate)
        candidates.append(candidate)
    _flush(db)
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="ops.discovery.create",
        resource_id=run.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    return {
        "discoveryRunId": run.id,
        "connectionId": connection.id,
        "scanKey": run.scan_key,
        "status": run.status,
        "candidates": [
            {
                "candidateId": row.id,
                "externalDeviceKey": row.external_device_key,
                "tagKey": row.tag_key,
                "mappingState": row.mapping_state,
                "confidence": str(row.confidence) if row.confidence is not None else None,
            }
            for row in candidates
        ],
        "provenance": provenance("v1.discovery_runs"),
    }


def create_binding(db: Session, principal: Principal, actor: Actor, body: BindingIn) -> dict:
    reject_foreign_site(db, actor, body.siteId)
    require_capability(db, principal, actor, CURATE_ROLES, "ops.binding.denied")
    connection = db.scalar(
        select(Connection).where(Connection.site_id == actor.site_id, Connection.id == body.connectionId)
    )
    if connection is None or (actor.line_id and connection.line_id != actor.line_id):
        unavailable(db, actor)
    line = db.get(Line, connection.line_id)
    if line is None or line.site_id != actor.site_id:
        unavailable(db, actor)
    asset = _asset(db, actor, body.assetId, line)
    signal = _signal(db, actor, body.signalId, asset)
    if signal.unit != body.unit.strip():
        raise V1Error(422, "validation", "Unit does not match the signal.")
    candidate = None
    if body.candidateId:
        candidate = db.scalar(
            select(Candidate).where(Candidate.site_id == actor.site_id, Candidate.id == body.candidateId)
        )
        if candidate is None or candidate.connection_id != connection.id:
            unavailable(db, actor)
    confirmed = body.operatorConfirmed or (candidate is not None and candidate.mapping_state == "confirmed")
    if not confirmed:
        raise V1Error(409, "insufficient_evidence", "Confirm the mapping before saving a binding.")
    row = SignalBinding(
        site_id=actor.site_id,
        connection_id=connection.id,
        asset_id=asset.id,
        signal_id=signal.id,
        candidate_id=candidate.id if candidate else None,
        external_device_key=body.externalDeviceKey.strip(),
        tag_key=body.tagKey.strip(),
        unit=signal.unit,
        status="active",
    )
    db.add(row)
    if candidate is not None and candidate.mapping_state != "confirmed":
        candidate.mapping_state = "confirmed"
        candidate.proposed_asset_id = asset.id
        candidate.proposed_signal_id = signal.id
    profile = db.scalar(
        select(AssetProfile).where(AssetProfile.site_id == actor.site_id, AssetProfile.asset_id == asset.id)
    )
    if profile is None:
        db.add(
            AssetProfile(
                site_id=actor.site_id,
                line_id=asset.line_id,
                asset_id=asset.id,
                label=asset.code,
            )
        )
    _flush(db)
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="ops.binding.create",
        resource_id=row.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    return {
        "bindingId": row.id,
        "connectionId": connection.id,
        "assetId": asset.id,
        "signalId": signal.id,
        "externalDeviceKey": row.external_device_key,
        "tagKey": row.tag_key,
        "unit": row.unit,
        "status": row.status,
        "readings": "v1.samples",
        "provenance": provenance("v1.signal_bindings"),
    }


def create_topology(db: Session, principal: Principal, actor: Actor, body: TopologyIn) -> dict:
    reject_foreign_site(db, actor, body.siteId)
    require_capability(db, principal, actor, CURATE_ROLES, "ops.topology.denied")
    if body.relation not in RELATIONS or body.fromAssetId == body.toAssetId:
        raise V1Error(422, "validation", "Invalid fields.")
    line = _scoped_line(db, actor, body.lineId)
    source = _asset(db, actor, body.fromAssetId, line)
    target = _asset(db, actor, body.toAssetId, line)
    current = db.scalar(
        select(func.max(TopologyEdge.revision)).where(
            TopologyEdge.site_id == actor.site_id,
            TopologyEdge.line_id == line.id,
            TopologyEdge.from_asset_id == source.id,
            TopologyEdge.to_asset_id == target.id,
            TopologyEdge.relation == body.relation,
        )
    )
    current_revision = int(current or 0)
    if body.expectedRevision != current_revision:
        raise V1Error(409, "stale_revision", "The topology revision is stale.")
    row = TopologyEdge(
        site_id=actor.site_id,
        line_id=line.id,
        from_asset_id=source.id,
        to_asset_id=target.id,
        relation=body.relation,
        revision=current_revision + 1,
    )
    db.add(row)
    _flush(db)
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="ops.topology.create",
        resource_id=row.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    return {
        "edgeId": row.id,
        "lineId": line.id,
        "fromAssetId": source.id,
        "toAssetId": target.id,
        "relation": row.relation,
        "revision": row.revision,
        "provenance": provenance("v1.topology_edges"),
    }


def create_job(db: Session, principal: Principal, actor: Actor, body: JobIn) -> dict:
    reject_foreign_site(db, actor, body.siteId)
    require_capability(db, principal, actor, CURATE_ROLES, "ops.job.denied")
    if _contains_secret(body.payload):
        raise V1Error(422, "validation", "Invalid fields.")
    line = _scoped_line(db, actor, body.lineId)
    row = OpsJob(
        site_id=actor.site_id,
        line_id=line.id,
        kind=body.kind.strip(),
        status="queued",
        dedup_key=body.dedupKey.strip(),
        payload=body.payload,
        attempts=0,
        not_before=utcnow(),
    )
    db.add(row)
    _flush(db)
    record_audit(
        db,
        site_id=actor.site_id,
        actor_id=actor.user_id,
        action="ops.job.create",
        resource_id=row.id,
        result="ok",
        trace_id=actor.trace_id,
    )
    return job_view(row)


def job_view(row: OpsJob) -> dict:
    return {
        "jobId": row.id,
        "kind": row.kind,
        "status": row.status,
        "dedupKey": row.dedup_key,
        "lineId": row.line_id,
        "attempts": row.attempts,
        "provenance": provenance("v1.ops_jobs"),
    }


def list_jobs(db: Session, actor: Actor, cursor: str | None, limit: int, site_ref: str | None) -> dict:
    reject_foreign_site(db, actor, site_ref)
    stmt = select(OpsJob).where(OpsJob.site_id == actor.site_id)
    if actor.line_id:
        stmt = stmt.where(OpsJob.line_id == actor.line_id)
    clause = _page_filter(OpsJob, cursor)
    if clause is not None:
        stmt = stmt.where(clause)
    stmt = stmt.order_by(OpsJob.created_at, OpsJob.id).limit(limit + 1)
    rows = list(db.scalars(stmt))
    kept, next_cursor = _next_cursor(rows, limit)
    return {
        "items": [job_view(row) for row in kept],
        "nextCursor": next_cursor,
        "limit": limit,
        "provenance": provenance("v1.ops_jobs"),
    }
