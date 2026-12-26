"""Phase 1 access and shift coverage for /v1 health, queues, assignments, audit."""

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.v1.store import (
    ASSET_M12_ID,
    ASSIGN_A_ID,
    ASSIGN_B_ID,
    LINE1_ID,
    LINE2_ID,
    QUEUE_MAINT1_ID,
    QUEUE_MAINT2_ID,
    QUEUE_SUP1_ID,
    QUEUE_SUP2_ID,
    SITE1_CODE,
    SITE1_ID,
    SITE2_CODE,
    SITE2_ID,
    USER_LEAD_A_ID,
    USER_LEAD_B_ID,
    USER_SITE2_ID,
    bootstrap,
    create_v1_engine,
    get_v1_db,
    seed_demo,
    session_factory,
)

SITE1_MARKERS = (
    SITE1_ID,
    SITE1_CODE,
    LINE1_ID,
    ASSET_M12_ID,
    QUEUE_SUP1_ID,
    QUEUE_MAINT1_ID,
    ASSIGN_A_ID,
    ASSIGN_B_ID,
    USER_LEAD_A_ID,
    USER_LEAD_B_ID,
    "Site 1",
    "SUP-S1",
    "MAINT-L1",
    "M12",
)


@pytest.fixture()
def v1_client():
    engine = bootstrap(create_v1_engine("sqlite://"))
    factory = session_factory(engine)
    with factory() as session:
        seed_demo(session)

    def override_get_v1_db():
        db = factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_v1_db] = override_get_v1_db
    try:
        yield TestClient(app)
    finally:
        app.dependency_overrides.pop(get_v1_db, None)


def _auth(subject: str, **extra) -> dict:
    headers = {"Authorization": f"Bearer {subject}"}
    headers.update(extra)
    return headers


def _assignment_body(**overrides) -> dict:
    body = {
        "lineId": "L1",
        "queueId": "MAINT-L1",
        "ownerId": "shift-lead-a",
        "startsAt": "2026-01-02T00:00:00Z",
        "endsAt": "2026-01-02T08:00:00Z",
    }
    body.update(overrides)
    return body


def test_health_ready(v1_client):
    response = v1_client.get("/v1/health")
    assert response.status_code == 200
    assert response.json() == {"ready": True}


def test_queues_are_strictly_site_scoped(v1_client):
    denied = v1_client.get("/v1/queues")
    assert denied.status_code == 401

    site1 = v1_client.get("/v1/queues", headers=_auth("shift-lead-a"))
    assert site1.status_code == 200
    items = site1.json()["items"]
    ids = {item["queueId"] for item in items}
    assert ids == {QUEUE_SUP1_ID, QUEUE_MAINT1_ID}
    assert all(item["lineId"] == LINE1_ID for item in items)
    assert QUEUE_SUP2_ID not in ids and QUEUE_MAINT2_ID not in ids

    site2 = v1_client.get("/v1/queues", headers=_auth("site2-user"))
    assert site2.status_code == 200
    site2_ids = {item["queueId"] for item in site2.json()["items"]}
    assert site2_ids == {QUEUE_SUP2_ID, QUEUE_MAINT2_ID}
    assert all(item["lineId"] == LINE2_ID for item in site2.json()["items"])

    foreign = v1_client.get("/v1/queues", headers=_auth("shift-lead-a"), params={"siteId": SITE2_ID})
    assert foreign.status_code in (403, 404)
    blob = foreign.text
    assert SITE2_ID not in blob
    assert "Site 2" not in blob
    assert QUEUE_SUP2_ID not in blob


def test_assignments_half_open_boundary_and_overlap(v1_client):
    listed = v1_client.get("/v1/assignments", headers=_auth("shift-lead-a"))
    assert listed.status_code == 200
    windows = {(item["startsAt"], item["endsAt"], item["ownerId"]) for item in listed.json()["items"]}
    assert ("2026-01-01T00:00:00Z", "2026-01-01T08:00:00Z", USER_LEAD_A_ID) in windows
    assert ("2026-01-01T08:00:00Z", "2026-01-01T16:00:00Z", USER_LEAD_B_ID) in windows
    assert ("2026-01-01T16:00:00Z", "2026-01-02T00:00:00Z", None) in windows

    # The instant 08:00 belongs to the shift that starts then, not the one that ends then.
    boundary = v1_client.get(
        "/v1/assignments/resolve",
        headers=_auth("meena"),
        params={"lineId": "L1", "assetId": "M12", "at": "2026-01-01T08:00:00Z"},
    )
    assert boundary.status_code == 200
    duty = boundary.json()
    assert duty["ownerId"] == USER_LEAD_B_ID
    assert duty["ownerNeeded"] is False
    assert duty["assignmentId"] == ASSIGN_B_ID

    missing = v1_client.get(
        "/v1/assignments/resolve",
        headers=_auth("meena"),
        params={"lineId": "L1", "assetId": "M12", "at": "2026-01-01T18:00:00Z"},
    )
    assert missing.status_code == 200
    fallback = missing.json()
    assert fallback["ownerId"] is None
    assert fallback["ownerNeeded"] is True
    assert fallback["queueId"] == QUEUE_SUP1_ID

    headers = _auth("shift-lead-a", **{"Idempotency-Key": "phase1-adjacent"})
    created = v1_client.post("/v1/assignments", headers=headers, json=_assignment_body())
    assert created.status_code == 201
    created_body = created.json()
    assert created_body["startsAt"] == "2026-01-02T00:00:00Z"
    assert created_body["endsAt"] == "2026-01-02T08:00:00Z"
    assert created_body["lineId"] == LINE1_ID

    overlap = v1_client.post(
        "/v1/assignments",
        headers=_auth("shift-lead-a", **{"Idempotency-Key": "phase1-overlap"}),
        json=_assignment_body(startsAt="2026-01-01T07:00:00Z", endsAt="2026-01-01T09:00:00Z"),
    )
    assert overlap.status_code in (409, 422)
    assert overlap.json()["code"] in {"conflict", "invalid"}


def test_idempotency_replay_and_conflict(v1_client):
    payload = _assignment_body()
    headers = _auth("shift-lead-a", **{"Idempotency-Key": "phase1-replay"})
    first = v1_client.post("/v1/assignments", headers=headers, json=payload)
    assert first.status_code == 201
    second = v1_client.post("/v1/assignments", headers=headers, json=payload)
    assert second.status_code == 201
    assert second.json() == first.json()

    changed = _assignment_body(endsAt="2026-01-02T09:00:00Z")
    conflict = v1_client.post("/v1/assignments", headers=headers, json=changed)
    assert conflict.status_code == 409
    assert conflict.json()["code"] == "conflict"

    listed = v1_client.get("/v1/assignments", headers=_auth("shift-lead-a"))
    matching = [
        item
        for item in listed.json()["items"]
        if item["startsAt"] == "2026-01-02T00:00:00Z" and item["endsAt"] == "2026-01-02T08:00:00Z"
    ]
    assert len(matching) == 1


def test_t09_cross_site_isolation(v1_client):
    headers = _auth("site2-user")
    for path in ("/v1/queues", "/v1/assignments", "/v1/audit"):
        own = v1_client.get(path, headers=headers)
        assert own.status_code == 200, path
        blob = own.text
        for marker in SITE1_MARKERS:
            assert marker not in blob, marker

        foreign = v1_client.get(path, headers=headers, params={"siteId": SITE1_CODE})
        assert foreign.status_code in (403, 404), path
        denied = foreign.text
        for marker in SITE1_MARKERS:
            assert marker not in denied, marker

    resolve = v1_client.get(
        "/v1/assignments/resolve",
        headers=headers,
        params={"lineId": "L1", "assetId": "M12", "at": "2026-01-01T04:00:00Z"},
    )
    assert resolve.status_code in (403, 404)
    for marker in SITE1_MARKERS:
        assert marker not in resolve.text


def test_audit_is_site_scoped(v1_client):
    operator = v1_client.get("/v1/audit", headers=_auth("meena"))
    assert operator.status_code == 403

    created = v1_client.post(
        "/v1/assignments",
        headers=_auth("shift-lead-a", **{"Idempotency-Key": "phase1-audit", "X-Trace-Id": "trace-phase1-audit"}),
        json=_assignment_body(startsAt="2026-01-03T00:00:00Z", endsAt="2026-01-03T08:00:00Z"),
    )
    assert created.status_code == 201
    assignment_id = created.json()["assignmentId"]

    site1 = v1_client.get("/v1/audit", headers=_auth("shift-lead-a"))
    assert site1.status_code == 200
    hits = [
        item
        for item in site1.json()["items"]
        if item["action"] == "assignment.create" and item["resourceId"] == assignment_id
    ]
    assert len(hits) == 1
    assert hits[0]["actorId"] == USER_LEAD_A_ID
    assert hits[0]["result"] == "ok"
    assert hits[0]["traceId"] == "trace-phase1-audit"

    site2 = v1_client.get("/v1/audit", headers=_auth("site2-user"))
    assert site2.status_code == 200
    assert assignment_id not in site2.text
    assert "trace-phase1-audit" not in site2.text
    assert USER_LEAD_A_ID not in site2.text
