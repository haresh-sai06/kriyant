"""Phase 02 contracts, permissions, and extension storage."""

from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256

import pytest
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.main import app
from app.v1.errors import V1Error, v1_error_response
from app.v1.ops.migrate import (
    disable_ops,
    ensure_ops_storage,
    migration_versions,
    rollback_ops_foundations,
)
from app.v1.ops.models import (
    OPS_TABLE_NAMES,
    AssetProfile,
    Connection,
    MachineClient,
    OpsJob,
    SignalBinding,
)
from app.v1.ops.router import router as ops_router
from app.v1.store import (
    ASSET_M12_ID,
    ASSET_M21_ID,
    LINE1_ID,
    LINE2_ID,
    MEM_LEAD_A_ID,
    SITE1_ID,
    SITE2_ID,
    SIGNAL_S12_ID,
    SIGNAL_S21_ID,
    USER_LEAD_A_ID,
    USER_RAVI_ID,
    Asset,
    Audit,
    Base,
    IdempotencyKey,
    Line,
    Membership,
    Sample,
    Signal,
    User,
    bootstrap,
    create_v1_engine,
    get_v1_db,
    new_id,
    seed_demo,
    session_factory,
    utcnow,
)

SECRET = "plant-secret-value"


@pytest.fixture()
def factory():
    engine = bootstrap(create_v1_engine("sqlite://"))
    local = session_factory(engine)
    with local() as session:
        seed_demo(session)
    return local


@pytest.fixture()
def v1_client(factory):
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


def _auth(subject: str, **extra) -> dict:
    headers = {"Authorization": f"Bearer {subject}", "Idempotency-Key": extra.pop("key", "ops-key")}
    headers.update(extra)
    return headers


def _grant_admin(db):
    user_id = new_id()
    db.add(
        User(
            id=user_id,
            subject="ops-admin",
            display_name="Ops Admin",
            locale="en",
            created_at=utcnow(),
        )
    )
    db.flush()
    db.add(
        Membership(
            site_id=SITE1_ID,
            user_id=user_id,
            role="admin",
            line_id=LINE1_ID,
            active=True,
            created_at=utcnow(),
        )
    )
    db.commit()
    return user_id


def _connection_body(**overrides):
    body = {
        "name": "Line simulator",
        "kind": "simulator",
        "lineId": "L1",
        "transportState": "reachable",
        "machineClient": {"clientKey": "sim-press-1", "secret": SECRET},
    }
    body.update(overrides)
    return body


def test_context_on_mounted_app(v1_client):
    client, _factory = v1_client
    missing = client.get("/v1/ops/context")
    assert missing.status_code == 401
    assert missing.json()["code"] == "unauthorized"

    response = client.get("/v1/ops/context", headers=_auth("meena"))
    assert response.status_code == 200
    body = response.json()
    assert body["site"]["code"] == "site-1"
    assert body["role"] == "operator"
    assert body["lineScope"]["restricted"] is True
    assert [line["code"] for line in body["lines"]] == ["L1"]
    assert body["capabilities"]["readOperations"] is True
    assert body["capabilities"]["curateMappings"] is False
    assert body["capabilities"]["manageExternalGateways"] is False
    assert body["capabilities"]["manageSimulatorConnections"] is False
    assert body["featureFlags"]["ops.context"] is True
    assert body["featureFlags"]["ops.ingest"] is True
    assert body["provenance"]["demoPersona"] is True
    assert body["serverTime"].endswith("Z")
    assert response.headers["x-request-id"]
    assert response.headers["x-data-provenance"] == "v1.membership"
    assert "SITE2" not in response.text and SITE2_ID not in response.text

    lead = client.get("/v1/ops/context", headers=_auth("shift-lead-a")).json()
    assert lead["role"] == "supervisor"
    assert lead["capabilities"]["manageSimulatorConnections"] is True
    assert lead["capabilities"]["reviewAnotherAuthorsRevision"] is True
    assert lead["capabilities"]["manageExternalGateways"] is False

    tech = client.get("/v1/ops/context", headers=_auth("ravi")).json()
    assert tech["capabilities"]["curateMappings"] is True
    assert tech["capabilities"]["manageSimulatorConnections"] is False


def test_openapi_methods_on_mounted_app(v1_client):
    client, _factory = v1_client
    schema = client.app.openapi()
    paths = schema["paths"]
    assert set(paths["/v1/ops/context"]) == {"get"}
    assert set(paths["/v1/ops/connections"]) == {"get", "post"}
    assert set(paths["/v1/ops/connections/{connection_id}"]) == {"get"}
    assert set(paths["/v1/ops/connections/{connection_id}/probe"]) == {"post"}
    assert set(paths["/v1/ops/connections/{connection_id}/discovery-runs"]) == {"post"}
    assert set(paths["/v1/ops/bindings"]) == {"post"}
    assert set(paths["/v1/ops/topology-edges"]) == {"post"}
    assert set(paths["/v1/ops/jobs"]) == {"get", "post"}
    assert "/v1/health" in paths
    assert "/v1/incidents" in paths
    health = client.get("/v1/health")
    assert health.status_code == 200


def test_connection_permissions_idempotency_and_redaction(v1_client):
    client, factory = v1_client
    denied = client.post("/v1/ops/connections", headers=_auth("meena", key="op-1"), json=_connection_body())
    assert denied.status_code == 403
    assert denied.json()["code"] == "forbidden"
    assert SECRET not in denied.text

    tech = client.post("/v1/ops/connections", headers=_auth("ravi", key="tech-1"), json=_connection_body())
    assert tech.status_code == 403

    created = client.post(
        "/v1/ops/connections",
        headers=_auth("shift-lead-a", key="sim-1"),
        json=_connection_body(),
    )
    assert created.status_code == 201
    payload = created.json()
    assert payload["identity"] == "simulator"
    assert payload["simulator"] is True
    assert payload["machineClientKey"] == "sim-press-1"
    assert payload["siteId"] == SITE1_ID
    assert SECRET not in created.text
    assert created.headers["x-request-id"]

    replay = client.post(
        "/v1/ops/connections",
        headers=_auth("shift-lead-a", key="sim-1"),
        json=_connection_body(),
    )
    assert replay.status_code == 201
    assert replay.json()["connectionId"] == payload["connectionId"]

    changed = client.post(
        "/v1/ops/connections",
        headers=_auth("shift-lead-a", key="sim-1"),
        json=_connection_body(name="Other simulator"),
    )
    assert changed.status_code == 409
    assert changed.json()["code"] == "conflict"

    gateway = client.post(
        "/v1/ops/connections",
        headers=_auth("shift-lead-a", key="gw-1"),
        json=_connection_body(name="Plant gateway", kind="external_gateway", machineClient=None),
    )
    assert gateway.status_code == 403
    assert gateway.json()["code"] == "forbidden"

    with factory() as db:
        _grant_admin(db)
    admin = client.post(
        "/v1/ops/connections",
        headers=_auth("ops-admin", key="gw-admin"),
        json=_connection_body(name="Plant gateway", kind="external_gateway", machineClient=None),
    )
    assert admin.status_code == 201
    assert admin.json()["identity"] == "external_gateway"
    assert admin.json()["simulator"] is False

    foreign = client.post(
        "/v1/ops/connections",
        headers=_auth("shift-lead-a", key="foreign-site"),
        json=_connection_body(name="Foreign", siteId=SITE2_ID),
    )
    assert foreign.status_code == 404
    assert SITE2_ID not in foreign.text
    assert "M21" not in foreign.text

    with factory() as db:
        stored = db.scalar(select(MachineClient).where(MachineClient.client_key == "sim-press-1"))
        assert stored is not None
        assert stored.secret_hash != SECRET
        assert stored.secret_hash == sha256(SECRET.encode()).hexdigest()
        assert db.scalar(select(User).where(User.subject == "sim-press-1")) is None
        audit_blob = " ".join(
            f"{row.action} {row.resource_id} {row.result}"
            for row in db.scalars(select(Audit).where(Audit.action.like("ops.%")))
        )
        assert SECRET not in audit_blob
        saved = db.scalars(select(IdempotencyKey.response_json)).all()
        assert SECRET not in str(saved)
        assert db.scalar(select(func.count()).select_from(Connection)) == 2


def test_pagination_probe_and_revoked_membership(v1_client):
    client, factory = v1_client
    ids = []
    for index in range(3):
        response = client.post(
            "/v1/ops/connections",
            headers=_auth("shift-lead-a", key=f"page-{index}"),
            json=_connection_body(
                name=f"Simulator {index}",
                machineClient={"clientKey": f"sim-{index}", "secret": SECRET},
                transportState="offline" if index == 0 else "reachable",
            ),
        )
        assert response.status_code == 201
        ids.append(response.json()["connectionId"])

    page = client.get("/v1/ops/connections?limit=1", headers=_auth("meena"))
    assert page.status_code == 200
    assert len(page.json()["items"]) == 1
    assert page.json()["nextCursor"]
    assert page.json()["limit"] == 1
    second = client.get(
        "/v1/ops/connections",
        headers=_auth("meena"),
        params={"limit": 1, "cursor": page.json()["nextCursor"]},
    )
    assert second.status_code == 200
    assert second.json()["items"][0]["connectionId"] != page.json()["items"][0]["connectionId"]

    bad_limit = client.get("/v1/ops/connections?limit=0", headers=_auth("meena"))
    assert bad_limit.status_code == 422
    assert bad_limit.json()["code"] == "validation"
    huge = client.get("/v1/ops/connections?limit=101", headers=_auth("meena"))
    assert huge.status_code == 422
    assert huge.json()["code"] == "validation"
    bad_cursor = client.get("/v1/ops/connections?cursor=%%%", headers=_auth("meena"))
    assert bad_cursor.status_code == 422
    assert bad_cursor.json()["code"] == "validation"

    other_site = client.get("/v1/ops/connections", headers=_auth("meena"), params={"siteId": SITE2_ID})
    assert other_site.status_code == 404
    assert SITE2_ID not in other_site.text

    offline = client.post(f"/v1/ops/connections/{ids[0]}/probe", headers=_auth("meena"))
    assert offline.status_code == 503
    assert offline.json()["code"] == "dependency_offline"
    reachable = client.post(f"/v1/ops/connections/{ids[1]}/probe", headers=_auth("meena"))
    assert reachable.status_code == 200
    assert reachable.json()["networkScan"] is False
    assert reachable.json()["checked"] == "stored-state"

    with factory() as db:
        membership = db.get(Membership, MEM_LEAD_A_ID)
        membership.active = False
        db.commit()
    revoked = client.get("/v1/ops/context", headers=_auth("shift-lead-a"))
    assert revoked.status_code == 401
    assert revoked.json()["code"] == "unauthorized"


def test_cross_scope_bindings_topology_and_jobs(v1_client):
    client, factory = v1_client
    created = client.post(
        "/v1/ops/connections",
        headers=_auth("shift-lead-a", key="bind-conn"),
        json=_connection_body(machineClient=None),
    )
    connection_id = created.json()["connectionId"]

    with factory() as db:
        other_line = new_id()
        other_asset = new_id()
        sibling = new_id()
        sibling_signal = new_id()
        db.add(Line(id=other_line, site_id=SITE1_ID, code="L1B", name="Line L1B", created_at=utcnow()))
        db.flush()
        db.add_all(
            [
                Asset(id=other_asset, site_id=SITE1_ID, line_id=other_line, code="M12B", state="nominal", created_at=utcnow()),
                Asset(id=sibling, site_id=SITE1_ID, line_id=LINE1_ID, code="M12C", state="nominal", created_at=utcnow()),
            ]
        )
        db.flush()
        db.add(
            Signal(
                id=sibling_signal,
                site_id=SITE1_ID,
                asset_id=sibling,
                code="S12C",
                metric="vibration",
                unit="mm/s",
                stale_after_s=15,
                created_at=utcnow(),
            )
        )
        db.commit()

    weak = client.post(
        "/v1/ops/bindings",
        headers=_auth("ravi", key="bind-weak"),
        json={
            "connectionId": connection_id,
            "assetId": "M12",
            "signalId": "S12_VIB",
            "externalDeviceKey": "dev-1",
            "tagKey": "vib",
            "unit": "mm/s",
            "operatorConfirmed": False,
        },
    )
    assert weak.status_code == 409
    assert weak.json()["code"] == "insufficient_evidence"

    operator = client.post(
        "/v1/ops/bindings",
        headers=_auth("meena", key="bind-op"),
        json={
            "connectionId": connection_id,
            "assetId": "M12",
            "signalId": "S12_VIB",
            "externalDeviceKey": "dev-1",
            "tagKey": "vib",
            "unit": "mm/s",
            "operatorConfirmed": True,
        },
    )
    assert operator.status_code == 403

    wrong_unit = client.post(
        "/v1/ops/bindings",
        headers=_auth("ravi", key="bind-unit"),
        json={
            "connectionId": connection_id,
            "assetId": "M12",
            "signalId": "S12_VIB",
            "externalDeviceKey": "dev-1",
            "tagKey": "vib",
            "unit": "C",
            "operatorConfirmed": True,
        },
    )
    assert wrong_unit.status_code == 422
    assert wrong_unit.json()["code"] == "validation"

    cross_site = client.post(
        "/v1/ops/bindings",
        headers=_auth("ravi", key="bind-site"),
        json={
            "connectionId": connection_id,
            "assetId": ASSET_M21_ID,
            "signalId": SIGNAL_S21_ID,
            "externalDeviceKey": "dev-1",
            "tagKey": "vib",
            "unit": "mm/s",
            "operatorConfirmed": True,
        },
    )
    assert cross_site.status_code == 404
    assert ASSET_M21_ID not in cross_site.text
    assert SIGNAL_S21_ID not in cross_site.text

    cross_line = client.post(
        "/v1/ops/bindings",
        headers=_auth("ravi", key="bind-line"),
        json={
            "connectionId": connection_id,
            "assetId": "M12B",
            "signalId": "S12_VIB",
            "externalDeviceKey": "dev-1",
            "tagKey": "vib",
            "unit": "mm/s",
            "operatorConfirmed": True,
        },
    )
    assert cross_line.status_code == 404

    tampered = client.post(
        "/v1/ops/bindings",
        headers=_auth("ravi", key="bind-parent"),
        json={
            "connectionId": connection_id,
            "assetId": "M12",
            "signalId": "S12C",
            "externalDeviceKey": "dev-1",
            "tagKey": "vib",
            "unit": "mm/s",
            "operatorConfirmed": True,
        },
    )
    assert tampered.status_code == 422
    assert tampered.json()["code"] == "validation"

    saved = client.post(
        "/v1/ops/bindings",
        headers=_auth("ravi", key="bind-ok"),
        json={
            "connectionId": connection_id,
            "assetId": ASSET_M12_ID,
            "signalId": SIGNAL_S12_ID,
            "externalDeviceKey": "dev-1",
            "tagKey": "vib",
            "unit": "mm/s",
            "operatorConfirmed": True,
            "siteId": SITE1_ID,
        },
    )
    assert saved.status_code == 201
    assert saved.json()["readings"] == "v1.samples"
    assert saved.json()["assetId"] == ASSET_M12_ID

    duplicate = client.post(
        "/v1/ops/bindings",
        headers=_auth("ravi", key="bind-dup"),
        json={
            "connectionId": connection_id,
            "assetId": "M12",
            "signalId": "S12_VIB",
            "externalDeviceKey": "dev-1",
            "tagKey": "vib",
            "unit": "mm/s",
            "operatorConfirmed": True,
        },
    )
    assert duplicate.status_code == 409
    assert duplicate.json()["code"] == "conflict"

    replay = client.post(
        "/v1/ops/bindings",
        headers=_auth("ravi", key="bind-ok"),
        json={
            "connectionId": connection_id,
            "assetId": ASSET_M12_ID,
            "signalId": SIGNAL_S12_ID,
            "externalDeviceKey": "dev-1",
            "tagKey": "vib",
            "unit": "mm/s",
            "operatorConfirmed": True,
            "siteId": SITE1_ID,
        },
    )
    assert replay.status_code == 201
    assert replay.json()["bindingId"] == saved.json()["bindingId"]

    scan = client.post(
        f"/v1/ops/connections/{connection_id}/discovery-runs",
        headers=_auth("ravi", key="scan-1"),
        json={
            "scanKey": "scan-a",
            "candidates": [
                {"externalDeviceKey": "dev-9", "tagKey": "vib", "confidence": 0.5},
                {"externalDeviceKey": "dev-9", "tagKey": "temp", "confidence": 0},
            ],
        },
    )
    assert scan.status_code == 201
    assert len(scan.json()["candidates"]) == 2
    again = client.post(
        f"/v1/ops/connections/{connection_id}/discovery-runs",
        headers=_auth("ravi", key="scan-2"),
        json={"scanKey": "scan-a", "candidates": []},
    )
    assert again.status_code == 409
    assert again.json()["code"] == "conflict"
    bad_confidence = client.post(
        f"/v1/ops/connections/{connection_id}/discovery-runs",
        headers=_auth("ravi", key="scan-3"),
        json={"scanKey": "scan-b", "candidates": [{"externalDeviceKey": "d", "tagKey": "t", "confidence": 2}]},
    )
    assert bad_confidence.status_code == 422

    stale = client.post(
        "/v1/ops/topology-edges",
        headers=_auth("ravi", key="edge-stale"),
        json={
            "fromAssetId": "M12",
            "toAssetId": "M12C",
            "relation": "feeds",
            "expectedRevision": 1,
        },
    )
    assert stale.status_code == 409
    assert stale.json()["code"] == "stale_revision"
    edge = client.post(
        "/v1/ops/topology-edges",
        headers=_auth("ravi", key="edge-1"),
        json={
            "fromAssetId": "M12",
            "toAssetId": "M12C",
            "relation": "feeds",
            "expectedRevision": 0,
        },
    )
    assert edge.status_code == 201
    assert edge.json()["revision"] == 1
    cross_edge = client.post(
        "/v1/ops/topology-edges",
        headers=_auth("ravi", key="edge-line"),
        json={
            "fromAssetId": "M12",
            "toAssetId": "M12B",
            "relation": "feeds",
            "expectedRevision": 0,
        },
    )
    assert cross_edge.status_code == 404

    leaked = client.post(
        "/v1/ops/jobs",
        headers=_auth("ravi", key="job-secret"),
        json={"kind": "discover", "dedupKey": "job-1", "payload": {"secret": SECRET}},
    )
    assert leaked.status_code == 422
    assert SECRET not in leaked.text
    job = client.post(
        "/v1/ops/jobs",
        headers=_auth("ravi", key="job-1"),
        json={"kind": "discover", "dedupKey": "job-1", "payload": {"scanKey": "scan-a"}},
    )
    assert job.status_code == 201
    duplicate_job = client.post(
        "/v1/ops/jobs",
        headers=_auth("ravi", key="job-2"),
        json={"kind": "discover", "dedupKey": "job-1", "payload": {"scanKey": "scan-a"}},
    )
    assert duplicate_job.status_code == 409

    with factory() as db:
        assert db.scalar(select(func.count()).select_from(SignalBinding)) == 1
        profile = db.scalar(select(AssetProfile).where(AssetProfile.asset_id == ASSET_M12_ID))
        assert profile is not None
        assert profile.line_id == LINE1_ID
        assert db.scalar(select(func.count()).select_from(Sample)) == 3


def test_concurrent_duplicate_post(tmp_path):
    # A file database gives each request its own connection. The shared
    # memory StaticPool used by the other tests rolls back across threads.
    engine = bootstrap(create_v1_engine(f"sqlite:///{tmp_path / 'ops.sqlite'}"))
    local = session_factory(engine)
    with local() as session:
        seed_demo(session)

    def override_get_v1_db():
        db = local()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_v1_db] = override_get_v1_db
    client = TestClient(app)
    try:
        def send(_index: int):
            return client.post(
                "/v1/ops/connections",
                headers=_auth("shift-lead-a", key="race-1"),
                json=_connection_body(name="Race simulator", machineClient=None),
            )

        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(send, (1, 2)))
    finally:
        app.dependency_overrides.pop(get_v1_db, None)

    assert all(response.status_code in (201, 409) for response in responses)
    assert any(response.status_code == 201 for response in responses)
    assert all(SECRET not in response.text for response in responses)
    created = [response.json()["connectionId"] for response in responses if response.status_code == 201]
    assert len(set(created)) == 1
    with local() as db:
        count = db.scalar(
            select(func.count()).select_from(Connection).where(Connection.name == "Race simulator")
        )
        assert count == 1


def test_isolated_harness_uses_same_router(factory):
    harness = FastAPI()

    @harness.exception_handler(V1Error)
    async def handle(request: Request, exc: V1Error):
        return v1_error_response(request, exc)

    harness.include_router(ops_router, prefix="/v1")

    def override_get_v1_db():
        db = factory()
        try:
            yield db
        finally:
            db.close()

    harness.dependency_overrides[get_v1_db] = override_get_v1_db
    local = TestClient(harness)
    response = local.get("/v1/ops/context", headers=_auth("site2-user"))
    assert response.status_code == 200
    assert response.json()["site"]["code"] == "site-2"
    assert response.json()["lines"][0]["code"] == "L2"
    assert LINE1_ID not in response.text


def test_upgrade_repeat_disable_and_rollback():
    engine = create_v1_engine("sqlite://")
    legacy = [table for table in Base.metadata.sorted_tables if table.name not in OPS_TABLE_NAMES]
    Base.metadata.create_all(bind=engine, tables=legacy)
    local = session_factory(engine)
    with local() as db:
        seed_demo(db)
        before = db.scalar(select(func.count()).select_from(Sample))
        assert before == 3
    assert "connections" not in _names(engine)
    assert ensure_ops_storage(engine) == "applied"
    assert ensure_ops_storage(engine) == "already"
    with local() as db:
        assert migration_versions(db) == ["002", "003", "004", "005", "006", "007", "008", "009", "010", "011", "012", "013", "014"]
        assert db.scalar(select(func.count()).select_from(Sample)) == 3
        assert db.get(Asset, ASSET_M12_ID) is not None
        db.add(
            Connection(
                site_id=SITE1_ID,
                line_id=LINE1_ID,
                name="Upgraded",
                kind="simulator",
                status="active",
                transport_state="unknown",
                created_by=USER_RAVI_ID,
                updated_at=utcnow(),
            )
        )
        db.commit()
        connection = db.scalar(select(Connection))
        db.add(
            OpsJob(
                site_id=SITE1_ID,
                line_id=LINE1_ID,
                kind="discover",
                status="queued",
                dedup_key="only-once",
                payload={"ok": True},
                attempts=0,
                not_before=utcnow(),
            )
        )
        db.commit()
        db.add(
            OpsJob(
                site_id=SITE1_ID,
                line_id=LINE1_ID,
                kind="discover",
                status="queued",
                dedup_key="only-once",
                payload={"ok": True},
                attempts=0,
                not_before=utcnow(),
            )
        )
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()
        other_line = new_id()
        other_asset = new_id()
        other_signal = new_id()
        db.add(Line(id=other_line, site_id=SITE1_ID, code="L9", name="Line L9", created_at=utcnow()))
        db.flush()
        db.add(Asset(id=other_asset, site_id=SITE1_ID, line_id=other_line, code="M9", state="nominal", created_at=utcnow()))
        db.flush()
        db.add(
            Signal(
                id=other_signal,
                site_id=SITE1_ID,
                asset_id=other_asset,
                code="S9",
                metric="vibration",
                unit="mm/s",
                stale_after_s=15,
                created_at=utcnow(),
            )
        )
        db.commit()
        db.add(
            AssetProfile(
                site_id=SITE1_ID,
                line_id=other_line,
                asset_id=ASSET_M12_ID,
                label="wrong line",
            )
        )
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()
        binding = SignalBinding(
            site_id=SITE1_ID,
            connection_id=connection.id,
            asset_id=ASSET_M12_ID,
            signal_id=other_signal,
            external_device_key="d",
            tag_key="t",
            unit="mm/s",
            status="active",
        )
        db.add(binding)
        with pytest.raises(IntegrityError):
            db.commit()
        db.rollback()

    disabled = disable_ops(engine)
    assert disabled["connectionsDisabled"] == 1
    assert disabled["jobsCancelled"] == 1
    with local() as db:
        row = db.scalar(select(Connection))
        assert row.status == "disabled"
        job = db.scalar(select(OpsJob))
        assert job.status == "cancelled"
        assert db.scalar(select(func.count()).select_from(Sample)) == 3

    assert rollback_ops_foundations(engine) == "rolled_back"
    assert "connections" not in _names(engine)
    assert "samples" in _names(engine)
    with local() as db:
        assert db.scalar(select(func.count()).select_from(Sample)) == 3
        assert db.get(Asset, ASSET_M12_ID).code == "M12"
    assert rollback_ops_foundations(engine) == "rolled_back"

    fresh = bootstrap(create_v1_engine("sqlite://"))
    again = bootstrap(fresh)
    assert again is fresh
    with session_factory(fresh)() as db:
        seed_demo(db)
        assert migration_versions(db) == ["002", "003", "004", "005", "006", "007", "008", "009", "010", "011", "012", "013", "014"]
        assert db.scalar(select(func.count()).select_from(Sample)) == 3


def _names(engine) -> set[str]:
    from sqlalchemy import inspect

    return set(inspect(engine).get_table_names())
