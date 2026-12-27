"""Phase 14 gateway identity, registry, and recovery reports. Isolated SQLite."""

import json
from datetime import timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.main import app
from sqlalchemy import select

from app.v1.ops.models import GatewayIdentity
from app.v1.store import LINE1_ID, SITE1_ID, Membership, User, get_v1_db, bootstrap, create_v1_engine, new_id, seed_demo, session_factory, utcnow


@pytest.fixture()
def factory():
    engine = bootstrap(create_v1_engine("sqlite://"))
    local = session_factory(engine)
    with local() as session:
        seed_demo(session)
    return local


@pytest.fixture()
def client(factory):
    def override_get_v1_db():
        db = factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_v1_db] = override_get_v1_db
    try:
        yield TestClient(app), factory
    finally:
        app.dependency_overrides.pop(get_v1_db, None)


def _auth(subject: str) -> dict:
    return {"Authorization": f"Bearer {subject}", "Idempotency-Key": new_id()}


def _admin(factory):
    with factory() as db:
        user_id = new_id()
        db.add(User(id=user_id, subject="ops-admin", display_name="Ops Admin", locale="en", created_at=utcnow()))
        db.flush()
        db.add(Membership(site_id=SITE1_ID, user_id=user_id, role="admin", line_id=LINE1_ID, active=True, created_at=utcnow()))
        db.commit()


def _registry(tmp_path: Path, monkeypatch, host: str = "127.0.0.1") -> None:
    path = tmp_path / "registry.json"
    path.write_text(
        json.dumps(
            {
                "items": [
                    {
                        "id": "mqtt-press-fixture",
                        "adapter": "mqtt",
                        "label": "MQTT fixture",
                        "installed": True,
                        "endpointHost": host,
                        "port": 18883,
                        "sourceRef": "fixture:mqtt-press",
                        "note": "Local MQTT fixture.",
                    }
                ]
            }
        ),
        encoding="utf-8",
    )
    monkeypatch.setenv("OPS_EDGE_ENV", "local")
    monkeypatch.setenv("OPS_ADAPTER_REGISTRY", str(path))


def test_catalog_hides_adapters_until_local_registry(client, tmp_path, monkeypatch):
    http, _factory = client
    hidden = http.get("/v1/ops/adapters", headers=_auth("shift-lead-a"))
    assert hidden.status_code == 200
    assert hidden.json()["items"] == []
    assert hidden.json()["serial"]["enabled"] is False
    assert hidden.json()["browserConnectsToEquipment"] is False
    _registry(tmp_path, monkeypatch)
    shown = http.get("/v1/ops/adapters", headers=_auth("shift-lead-a"))
    assert [item["id"] for item in shown.json()["items"]] == ["mqtt-press-fixture"]


def test_non_loopback_registry_is_ignored(client, tmp_path, monkeypatch):
    http, _factory = client
    _registry(tmp_path, monkeypatch, host="10.1.1.1")
    shown = http.get("/v1/ops/adapters", headers=_auth("shift-lead-a"))
    assert shown.json()["items"] == []


def test_gateway_mapping_identity_and_report(client, factory, tmp_path, monkeypatch):
    http, _factory = client
    _registry(tmp_path, monkeypatch)
    _admin(factory)
    denied = http.post(
        "/v1/ops/connections",
        headers=_auth("shift-lead-a"),
        json={"name": "MQTT line", "kind": "external_gateway", "lineId": LINE1_ID, "adapterId": "mqtt-press-fixture", "sourceRef": "fixture:mqtt-press"},
    )
    assert denied.status_code == 403
    created = http.post(
        "/v1/ops/connections",
        headers=_auth("ops-admin"),
        json={"name": "MQTT line", "kind": "external_gateway", "lineId": LINE1_ID, "adapterId": "mqtt-press-fixture", "sourceRef": "fixture:mqtt-press", "transportState": "unknown"},
    )
    assert created.status_code == 201
    connection_id = created.json()["connectionId"]
    assert created.json()["sourceRef"] == "fixture:mqtt-press"
    assert "secret" not in created.json()
    endpoint = http.post(
        "/v1/ops/connections",
        headers=_auth("ops-admin"),
        json={"name": "Bad endpoint", "kind": "external_gateway", "lineId": LINE1_ID, "adapterId": "mqtt-press-fixture", "endpoint": "opc.tcp://10.0.0.8"},
    )
    assert endpoint.status_code == 422
    invalid = http.post(
        f"/v1/ops/connections/{connection_id}/mapping",
        headers=_auth("ops-admin"),
        json={"points": [{"deviceKey": "press-1", "tag": "vibration_rms", "scale": 0.1}]},
    )
    assert invalid.status_code == 200
    assert invalid.json()["stored"] is False
    assert invalid.json()["validationErrors"]
    imported = http.post(
        f"/v1/ops/connections/{connection_id}/mapping",
        headers=_auth("ops-admin"),
        json={"points": [{"deviceKey": "press-1", "tag": "vibration_rms", "unit": "mm/s", "scale": 0.1, "quality": "good"}]},
    )
    assert imported.status_code == 200
    assert imported.json()["stored"] is True
    discovery = http.get(f"/v1/ops/discoveries/{imported.json()['discoveryRunId']}", headers=_auth("ops-admin"))
    assert discovery.status_code == 200
    assert discovery.json()["devices"][0]["candidates"][0]["tagKey"] == "vibration_rms"
    tested = http.post(f"/v1/ops/connections/{connection_id}/test", headers=_auth("ops-admin"))
    assert tested.status_code == 200
    assert tested.json()["socketOpened"] is False
    assert tested.json()["validationErrors"] == []
    issued = http.post(
        f"/v1/ops/connections/{connection_id}/gateway-identity",
        headers=_auth("ops-admin"),
        json={"expiresInSeconds": 120},
    )
    assert issued.status_code == 201
    secret = issued.json()["secret"]
    key_id = issued.json()["keyId"]
    assert secret not in http.get(f"/v1/ops/connections/{connection_id}", headers=_auth("ops-admin")).text
    monkeypatch.setenv("OPS_MACHINE_INTAKE", "enabled")
    token = f"gw1.{key_id}.{secret}"
    report = http.post(
        "/v1/ops/gateway/reports",
        headers={"Authorization": f"Bearer {token}"},
        json={"state": "reconnecting", "live": 2, "delayed": 1, "gaps": 1, "overflow": 0, "deadLetters": 1, "preview": [{"deviceKey": "press-1", "tag": "vibration_rms", "value": 1.2, "unit": "mm/s", "quality": "good", "observedAt": "2026-12-26T00:00:00Z", "sourceTimestamp": True, "password": "nope"}]},
    )
    assert report.status_code == 200
    persona = http.post("/v1/ops/gateway/reports", headers=_auth("ops-admin"), json={"state": "up", "live": 0, "delayed": 0, "gaps": 0, "overflow": 0, "deadLetters": 0})
    assert persona.status_code == 403
    bad = http.post("/v1/ops/gateway/reports", headers={"Authorization": "Bearer gw1.missing.secret"}, json={"state": "up", "live": 0, "delayed": 0, "gaps": 0, "overflow": 0, "deadLetters": 0})
    assert bad.status_code == 401
    diagnostics = http.get(f"/v1/ops/connections/{connection_id}/diagnostics", headers=_auth("ops-admin"))
    recovery = diagnostics.json()["recovery"]
    assert recovery["live"] == 2
    assert recovery["delayed"] == 1
    assert recovery["gaps"] == 1
    assert recovery["state"] == "reconnecting"
    assert recovery["preview"][0]["quality"] == "good"
    assert "password" not in json.dumps(recovery)
    with factory() as db:
        row = db.scalar(select(GatewayIdentity).where(GatewayIdentity.key_id == key_id))
        row.expires_at = utcnow() - timedelta(seconds=5)
        db.commit()
    expired = http.post("/v1/ops/gateway/reports", headers={"Authorization": f"Bearer {token}"}, json={"state": "up", "live": 0, "delayed": 0, "gaps": 0, "overflow": 0, "deadLetters": 0})
    assert expired.status_code == 401
    assert expired.json()["message"] == "Credential expired."
    rotated = http.post(
        f"/v1/ops/connections/{connection_id}/gateway-identity/rotate",
        headers=_auth("ops-admin"),
        json={"expiresInSeconds": 120},
    )
    assert rotated.status_code == 201
    old = http.post("/v1/ops/gateway/reports", headers={"Authorization": f"Bearer {token}"}, json={"state": "up", "live": 1, "delayed": 0, "gaps": 0, "overflow": 0, "deadLetters": 0})
    assert old.status_code == 401
    revoked = http.post(f"/v1/ops/connections/{connection_id}/gateway-identity/revoke", headers=_auth("ops-admin"))
    assert revoked.status_code == 200
    new_token = f"gw1.{rotated.json()['keyId']}.{rotated.json()['secret']}"
    after = http.post("/v1/ops/gateway/reports", headers={"Authorization": f"Bearer {new_token}"}, json={"state": "offline", "live": 0, "delayed": 4, "gaps": 2, "overflow": 3, "deadLetters": 1})
    assert after.status_code == 401
    assert after.json()["message"] == "Credential revoked."
