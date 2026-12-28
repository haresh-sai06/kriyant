"""Gateway registry, identity, and mapping import.

The API does not dial a browser-supplied endpoint. Adapters are selected from
OPS_ADAPTER_REGISTRY when OPS_EDGE_ENV=local. Secrets are hashed with argon2
and returned once. Diagnostics never include them.
"""

from __future__ import annotations

import json
import os
import secrets
from datetime import timedelta
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.v1.errors import V1Error
from app.v1.ops.models import Connection, GatewayIdentity, GatewayReport
from app.v1.store import as_utc, iso_z, new_id, utcnow

_HASHER = PasswordHasher()
LOOPBACK = frozenset({"127.0.0.1", "localhost", "::1"})
ADAPTERS = frozenset({"mqtt", "opcua", "modbus"})
SECRET_MARKERS = ("secret", "password", "token", "authorization", "credential")


def edge_enabled() -> bool:
    return os.environ.get("OPS_EDGE_ENV", "").strip() == "local"


def _redact(value):
    if isinstance(value, dict):
        cleaned = {}
        for key, item in value.items():
            if str(key).lower() in SECRET_MARKERS:
                continue
            cleaned[str(key)] = _redact(item)
        return cleaned
    if isinstance(value, list):
        return [_redact(item) for item in value]
    if isinstance(value, str) and any(marker in value.lower() for marker in ("bearer ", "gw1.")):
        return "[redacted]"
    return value


def load_registry() -> list[dict]:
    if not edge_enabled():
        return []
    path = os.environ.get("OPS_ADAPTER_REGISTRY", "").strip()
    if not path:
        return []
    try:
        document = json.loads(open(path, encoding="utf-8").read())
    except (OSError, json.JSONDecodeError):
        return []
    items = document.get("items") if isinstance(document, dict) else None
    if not isinstance(items, list):
        return []
    kept = []
    for item in items:
        if not isinstance(item, dict):
            continue
        host = str(item.get("endpointHost") or "").strip().lower()
        adapter = str(item.get("adapter") or "")
        if item.get("installed") is not True or adapter not in ADAPTERS or host not in LOOPBACK:
            continue
        if "://" in json.dumps(item):
            continue
        kept.append(
            {
                "id": str(item.get("id") or ""),
                "adapter": adapter,
                "label": str(item.get("label") or adapter),
                "sourceRef": str(item.get("sourceRef") or ""),
                "endpointHost": host,
                "port": item.get("port"),
                "note": str(item.get("note") or "Local test fixture."),
                "installed": True,
                "fixture": True,
            }
        )
    return [item for item in kept if item["id"] and item["sourceRef"].startswith("fixture:")]


def registry_entry(adapter_id: str) -> dict | None:
    for item in load_registry():
        if item["id"] == adapter_id:
            return item
    return None


def public_catalog() -> dict:
    return {
        "items": [
            {
                "id": item["id"],
                "adapter": item["adapter"],
                "label": item["label"],
                "sourceRef": item["sourceRef"],
                "note": item["note"],
                "installed": True,
                "fixture": True,
            }
            for item in load_registry()
        ],
        "serial": {
            "transport": "rs485",
            "enabled": False,
            "reason": "RS-485 needs compatible serial hardware and an explicit map. Serial transport is disabled.",
        },
        "edgeEnvironment": "local" if edge_enabled() else "not-configured",
        "browserConnectsToEquipment": False,
        "apiDialsBrowserEndpoints": False,
    }


def _identity_view(row: GatewayIdentity | None, *, now=None) -> dict:
    if row is None:
        return {"status": "absent", "keyId": None, "expiresAt": None, "revoked": False}
    moment = as_utc(now or utcnow())
    revoked = row.revoked_at is not None
    expired = as_utc(row.expires_at) <= moment
    if revoked:
        status = "revoked"
    elif expired:
        status = "expired"
    else:
        status = "active"
    return {
        "status": status,
        "keyId": row.key_id,
        "expiresAt": iso_z(row.expires_at),
        "revoked": revoked,
    }


def latest_identity(db: Session, connection: Connection) -> GatewayIdentity | None:
    return db.scalar(
        select(GatewayIdentity)
        .where(GatewayIdentity.site_id == connection.site_id, GatewayIdentity.connection_id == connection.id)
        .order_by(GatewayIdentity.created_at.desc())
    )


def issue_identity(db: Session, connection: Connection, *, expires_in_s: int, rotated_from: str | None = None) -> dict:
    if connection.kind != "external_gateway":
        raise V1Error(422, "validation", "Gateway identity applies to an external gateway connection.")
    if expires_in_s < 60 or expires_in_s > 86400:
        raise V1Error(422, "validation", "Invalid fields.")
    active = [
        row
        for row in db.scalars(
            select(GatewayIdentity).where(
                GatewayIdentity.site_id == connection.site_id,
                GatewayIdentity.connection_id == connection.id,
                GatewayIdentity.revoked_at.is_(None),
            )
        )
        if as_utc(row.expires_at) > utcnow()
    ]
    if active and rotated_from is None:
        raise V1Error(409, "conflict", "Rotate the active gateway identity instead of issuing another.")
    key_id = "gk_" + secrets.token_hex(8)
    secret = secrets.token_urlsafe(24)
    row = GatewayIdentity(
        site_id=connection.site_id,
        connection_id=connection.id,
        key_id=key_id,
        secret_hash=_HASHER.hash(secret),
        expires_at=utcnow() + timedelta(seconds=expires_in_s),
        rotated_from_id=rotated_from,
    )
    db.add(row)
    db.flush()
    return {
        "connectionId": connection.id,
        "keyId": key_id,
        "secret": secret,
        "tokenPrefix": "gw1.",
        "expiresAt": iso_z(row.expires_at),
        "secretHandling": "Store this secret outside the browser. It is not shown again.",
        "demoOnly": True,
    }


def rotate_identity(db: Session, connection: Connection, *, expires_in_s: int) -> dict:
    current = latest_identity(db, connection)
    if current is None or current.revoked_at is not None:
        raise V1Error(409, "conflict", "There is no active gateway identity to rotate.")
    current.revoked_at = utcnow()
    issued = issue_identity(db, connection, expires_in_s=expires_in_s, rotated_from=current.id)
    issued["rotatedFrom"] = current.key_id
    return issued


def revoke_identity(db: Session, connection: Connection) -> dict:
    current = latest_identity(db, connection)
    if current is None or current.revoked_at is not None:
        raise V1Error(409, "conflict", "There is no active gateway identity to revoke.")
    current.revoked_at = utcnow()
    return {"connectionId": connection.id, "keyId": current.key_id, "status": "revoked"}


def resolve_gateway_producer(db: Session, token: str) -> Connection:
    if not token.startswith("gw1."):
        raise V1Error(401, "unauthorized", "Invalid identity.")
    _prefix, key_id, secret = token.split(".", 2) if token.count(".") >= 2 else ("", "", "")
    if not key_id or not secret:
        raise V1Error(401, "unauthorized", "Invalid identity.")
    row = db.scalar(select(GatewayIdentity).where(GatewayIdentity.key_id == key_id))
    if row is None:
        raise V1Error(401, "unauthorized", "Invalid identity.")
    try:
        _HASHER.verify(row.secret_hash, secret)
    except VerifyMismatchError:
        raise V1Error(401, "unauthorized", "Invalid identity.") from None
    if row.revoked_at is not None:
        raise V1Error(401, "unauthorized", "Credential revoked.")
    if as_utc(row.expires_at) <= utcnow():
        raise V1Error(401, "unauthorized", "Credential expired.")
    connection = db.get(Connection, row.connection_id)
    if connection is None or connection.site_id != row.site_id or connection.status == "disabled":
        raise V1Error(403, "forbidden", "Action is not permitted.")
    return connection


def test_gateway(db: Session, connection: Connection) -> dict:
    """Validate the trusted registry entry. This process does not open a socket."""
    setup = dict(connection.setup_json or {})
    adapter_id = setup.get("adapterId")
    entry = registry_entry(str(adapter_id or ""))
    if entry is None:
        connection.transport_state = "offline"
        connection.last_error = "Only Simulation can be tested until a local adapter from the trusted registry is bound."
        connection.updated_at = utcnow()
        raise V1Error(422, "validation", "Only Simulation can be tested until a local adapter from the trusted registry is bound.")
    errors = []
    identity = _identity_view(latest_identity(db, connection))
    if identity["status"] == "expired":
        errors.append("Gateway credential expired.")
    if identity["status"] == "revoked":
        errors.append("Gateway credential revoked.")
    mapping_errors = list(setup.get("mappingErrors") or [])
    errors.extend(mapping_errors)
    ok = not errors
    connection.transport_state = "reachable" if ok else "offline"
    connection.last_contact_at = utcnow()
    connection.last_error = None if ok else errors[0][:240]
    connection.lifecycle = "tested" if ok else connection.lifecycle or "named"
    connection.updated_at = utcnow()
    return {
        "connectionId": connection.id,
        "transportState": connection.transport_state,
        "identity": "external_gateway",
        "checked": "trusted-registry",
        "socketOpened": False,
        "networkScan": False,
        "adapterId": adapter_id,
        "sourceRef": entry["sourceRef"] if entry else setup.get("sourceRef"),
        "validationErrors": errors,
        "gatewayIdentity": identity,
        "demoContext": False,
        "fixture": True,
    }


def validate_mapping(points: list[dict]) -> tuple[list[dict], list[str]]:
    errors = []
    accepted = []
    seen = set()
    if not points:
        errors.append("Mapping import is empty.")
    for index, point in enumerate(points):
        device = str(point.get("deviceKey") or "").strip()
        tag = str(point.get("tag") or "").strip()
        unit = point.get("unit")
        if not device or not tag:
            errors.append(f"Row {index + 1} needs a device and a tag.")
            continue
        if (device, tag) in seen:
            errors.append(f"Row {index + 1} repeats {device}/{tag}.")
            continue
        seen.add((device, tag))
        if not isinstance(unit, str) or not unit.strip():
            errors.append(f"Row {index + 1} needs a unit. Scale and quality are not invented.")
            continue
        if "scale" in point and point["scale"] is not None:
            try:
                factor = float(point["scale"])
            except (TypeError, ValueError):
                errors.append(f"Row {index + 1} has a non-numeric scale.")
                continue
            if factor != factor or factor in (float("inf"), float("-inf")):
                errors.append(f"Row {index + 1} has a non-finite scale.")
                continue
        quality = point.get("quality")
        if quality is not None and quality not in {"good", "bad", "uncertain"}:
            errors.append(f"Row {index + 1} has a quality value the map does not recognize.")
            continue
        accepted.append(
            {
                "deviceKey": device,
                "tag": tag,
                "unit": unit.strip(),
                "scale": point.get("scale") if "scale" in point else None,
                "quality": quality,
            }
        )
    return accepted, errors


def store_mapping(db: Session, connection: Connection, points: list[dict]) -> dict:
    from app.v1.ops.discovery import annotate_candidate, sync_discovery
    from app.v1.ops.models import Candidate, DiscoveryRun

    accepted, errors = validate_mapping(points)
    setup = dict(connection.setup_json or {})
    if errors:
        setup["mappingErrors"] = errors
        connection.setup_json = setup
        connection.last_error = errors[0][:240]
        return {"connectionId": connection.id, "stored": False, "validationErrors": errors, "discoveryRunId": None}
    entry = registry_entry(str(setup.get("adapterId") or ""))
    scan_key = "adapter:" + str(setup.get("adapterId") or "unbound")
    run = db.scalar(
        select(DiscoveryRun).where(
            DiscoveryRun.site_id == connection.site_id,
            DiscoveryRun.connection_id == connection.id,
            DiscoveryRun.scan_key == scan_key,
        )
    )
    if run is None:
        run = DiscoveryRun(site_id=connection.site_id, connection_id=connection.id, scan_key=scan_key, status="completed")
        db.add(run)
        db.flush()
    existing = {
        (row.external_device_key, row.tag_key)
        for row in db.scalars(select(Candidate).where(Candidate.discovery_run_id == run.id))
    }
    devices: dict[str, list] = {}
    for point in accepted:
        devices.setdefault(point["deviceKey"], []).append(
            {"tag": point["tag"], "rawAlias": point["tag"], "unit": point["unit"], "canonical": "declared", "ambiguous": False, "unitMissing": False}
        )
        if (point["deviceKey"], point["tag"]) in existing:
            continue
        row = Candidate(
            site_id=connection.site_id,
            discovery_run_id=run.id,
            connection_id=connection.id,
            external_device_key=point["deviceKey"],
            tag_key=point["tag"],
            confidence=None,
            mapping_state="unmatched",
        )
        db.add(row)
        db.flush()
        annotate_candidate(row, label=point["deviceKey"], raw_path=f"{point['deviceKey']}/{point['tag']}", cadence_s=5, data_type="number", unit=point["unit"])
    connection.manifest_json = {
        "version": "adapter-map-1",
        "industry": connection.industry_hint or "other",
        "demo": False,
        "identity": entry["adapter"] if entry else "external_gateway",
        "fixture": True,
        "cadenceS": 5,
        "devices": [
            {"deviceKey": key, "label": key, "equipmentClass": "declared", "unclassified": False, "signals": signals}
            for key, signals in devices.items()
        ],
    }
    connection.manifest_version = "adapter-map-1"
    setup["mappingErrors"] = []
    setup["mapping"] = accepted
    connection.setup_json = setup
    connection.lifecycle = "discovered"
    connection.last_error = None
    sync_discovery(db, connection, run)
    return {
        "connectionId": connection.id,
        "stored": True,
        "validationErrors": [],
        "discoveryRunId": run.id,
        "candidatePath": "same-confirmation-as-simulator",
        "sourceRef": setup.get("sourceRef"),
        "fixture": True,
    }


def record_report(db: Session, connection: Connection, body: dict) -> dict:
    state = body.get("state")
    if state not in {"up", "reconnecting", "offline"}:
        raise V1Error(422, "validation", "Invalid fields.")
    counts = {}
    for name in ("live", "delayed", "gaps", "overflow", "deadLetters"):
        value = body.get(name)
        if value is None:
            counts[name] = None
            continue
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            raise V1Error(422, "validation", "Invalid fields.")
        counts[name] = value
    preview = []
    for item in (body.get("preview") or [])[:8]:
        if not isinstance(item, dict):
            continue
        cleaned = _redact(item)
        preview.append(
            {
                "deviceKey": cleaned.get("deviceKey"),
                "tag": cleaned.get("tag"),
                "value": cleaned.get("value"),
                "unit": cleaned.get("unit"),
                "quality": cleaned.get("quality") if cleaned.get("quality") in {"good", "bad", "uncertain"} else None,
                "observedAt": cleaned.get("observedAt"),
                "sourceTimestamp": bool(cleaned.get("sourceTimestamp")),
                "fixture": True,
            }
        )
    row = db.get(GatewayReport, connection.id)
    if row is None:
        row = GatewayReport(connection_id=connection.id, site_id=connection.site_id, state=state, reported_at=utcnow(), fixture=1)
        db.add(row)
    row.live_count = counts["live"]
    row.delayed_count = counts["delayed"]
    row.gap_count = counts["gaps"]
    row.overflow_count = counts["overflow"]
    row.dead_letter_count = counts["deadLetters"]
    row.state = state
    row.preview_json = preview
    row.reported_at = utcnow()
    row.fixture = 1
    if state == "offline":
        connection.transport_state = "offline"
    elif state == "up":
        connection.transport_state = "reachable"
    connection.last_contact_at = utcnow()
    db.flush()
    return {"connectionId": connection.id, "stored": True, "state": state, "fixture": True}


def recovery_view(db: Session, connection: Connection) -> dict:
    row = db.get(GatewayReport, connection.id)
    if row is None:
        return {
            "reported": False,
            "live": None,
            "delayed": None,
            "gaps": None,
            "overflow": None,
            "deadLetters": None,
            "state": "unknown",
            "lastRecoveryAt": None,
            "preview": [],
            "fixture": None,
        }
    return {
        "reported": True,
        "live": row.live_count,
        "delayed": row.delayed_count,
        "gaps": row.gap_count,
        "overflow": row.overflow_count,
        "deadLetters": row.dead_letter_count,
        "state": row.state,
        "lastRecoveryAt": iso_z(row.reported_at),
        "preview": list(row.preview_json or []),
        "fixture": bool(row.fixture),
    }


def attach_gateway_fields(db: Session, connection: Connection, payload: dict) -> dict:
    setup = connection.setup_json or {}
    payload["adapterId"] = setup.get("adapterId")
    payload["sourceRef"] = setup.get("sourceRef")
    payload["gatewayIdentity"] = _identity_view(latest_identity(db, connection))
    payload["mappingErrors"] = list(setup.get("mappingErrors") or [])
    return payload
