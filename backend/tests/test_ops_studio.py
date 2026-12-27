"""Phase 15 Studio fixture boundary. Isolated SQLite. No live Studio client."""

import json
from copy import deepcopy
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.main import app
from app.v1.ops.models import Pipeline, StudioImport
from app.v1.store import (
    ASSET_M12_ID,
    Incident,
    Lesson,
    QUEUE_SUP1_ID,
    SITE1_ID,
    USER_LEAD_A_ID,
    USER_RAVI_ID,
    VERSION_ACTIVE_ID,
    bootstrap,
    create_v1_engine,
    get_v1_db,
    new_id,
    seed_demo,
    session_factory,
    utcnow,
)

FIXTURE = Path(__file__).resolve().parents[0] / "fixtures" / "studio" / "export-v0.json"
SUMMARY = Path(__file__).resolve().parents[0] / "fixtures" / "studio" / "incident-summary-v0.json"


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


def _export() -> dict:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


def _counts(factory):
    with factory() as db:
        incidents = db.scalar(select(func.count()).select_from(Incident))
        lessons = db.scalar(select(func.count()).select_from(Lesson))
    return incidents, lessons


def test_bridge_is_off_and_demo_context_still_loads(client, monkeypatch):
    http, factory = client
    monkeypatch.delenv("OPS_STUDIO_BRIDGE", raising=False)
    status = http.get("/v1/ops/studio", headers=_auth("shift-lead-a"))
    assert status.status_code == 200
    body = status.json()
    assert body["mode"] == "off"
    assert body["importEnabled"] is False
    assert body["liveStudioBridgeConnected"] is False
    assert body["studioExportsInRepository"] is False
    before = _counts(factory)
    refused = http.post("/v1/ops/studio/imports", headers=_auth("ravi"), json=_export())
    assert refused.status_code == 409
    assert refused.json()["code"] == "studio_bridge_disabled"
    assert _counts(factory) == before
    context = http.get("/v1/ops/context", headers=_auth("meena"))
    assert context.status_code == 200


def test_fixture_import_stays_inactive_and_duplicate_creates_nothing(client, monkeypatch):
    http, factory = client
    monkeypatch.setenv("OPS_STUDIO_BRIDGE", "fixture")
    before = _counts(factory)
    first = http.post("/v1/ops/studio/imports", headers=_auth("ravi"), json=_export())
    assert first.status_code == 200
    body = first.json()
    assert body["fixture"] is True
    assert body["liveStudioBridgeConnected"] is False
    assert body["incidentCreated"] is False
    assert body["proposal"]["status"] == "inactive"
    assert body["proposal"]["runtimeAuthorized"] is False
    assert body["proposal"]["replayPassed"] is False
    assert body["proposal"]["activated"] is False
    assert any(item["code"] == "studio_approval_ignored" for item in body["issues"])
    assert not any(item["code"] == "conflicting_identity" for item in body["issues"])
    assert _counts(factory) == before
    with factory() as db:
        pipeline = db.get(Pipeline, body["proposal"]["pipelineId"])
        assert pipeline.activated_revision is None
        stored = db.get(StudioImport, body["importId"])
        assert "lesson" not in stored.issues_json
        assert stored.live_connected == 0
    again = http.post("/v1/ops/studio/imports", headers=_auth("ravi"), json=_export())
    assert again.status_code == 200
    assert again.json()["duplicate"] is True
    assert any(item["code"] == "duplicate_revision" for item in again.json()["issues"])
    assert again.json()["importId"] == body["importId"]
    assert _counts(factory) == before
    other = deepcopy(_export())
    other["externalRevision"] = "stu-export-rev-5"
    linked = http.post("/v1/ops/studio/imports", headers=_auth("ravi"), json=other)
    assert linked.status_code == 200
    assert any(item["code"] == "duplicate_incident" for item in linked.json()["issues"])
    assert _counts(factory) == before


def test_bad_fixture_fields_stay_visible(client, monkeypatch):
    http, _factory = client
    monkeypatch.setenv("OPS_STUDIO_BRIDGE", "live")
    refused = http.post("/v1/ops/studio/imports", headers=_auth("ravi"), json=_export())
    assert refused.status_code == 409
    assert refused.json()["code"] == "studio_bridge_refused"
    monkeypatch.setenv("OPS_STUDIO_BRIDGE", "fixture")
    operator = http.post("/v1/ops/studio/imports", headers=_auth("meena"), json=_export())
    assert operator.status_code == 403
    payload = deepcopy(_export())
    payload["rule"]["unit"] = "in/s"
    payload["signals"][0]["unit"] = "in/s"
    payload["signals"].append({"studioSignalId": "STU-UNKNOWN", "metric": "vibration", "unit": "mm/s"})
    payload["consent"]["granted"] = False
    payload["identity"]["displayName"] = "Shift Lead A"
    payload["mapping"]["account"]["userId"] = USER_RAVI_ID
    payload["lessonBody"] = "do not store"
    payload["externalRevision"] = "stu-export-bad-1"
    bad = http.post("/v1/ops/studio/imports", headers=_auth("shift-lead-a"), json=payload)
    assert bad.status_code == 422
    payload.pop("lessonBody")
    bad = http.post("/v1/ops/studio/imports", headers=_auth("shift-lead-a"), json=payload)
    assert bad.status_code == 200
    codes = {item["code"] for item in bad.json()["issues"]}
    assert {"wrong_unit", "unknown_signal", "missing_consent", "conflicting_identity", "studio_approval_ignored"} <= codes
    assert bad.json()["proposal"]["runtimeAuthorized"] is False
    unreviewed = deepcopy(_export())
    unreviewed["externalRevision"] = "stu-export-unreviewed"
    unreviewed["mapping"]["reviewed"] = False
    held = http.post("/v1/ops/studio/imports", headers=_auth("ravi"), json=unreviewed)
    assert held.status_code == 422
    assert held.json()["code"] == "mapping_unreviewed"


def test_incident_summary_omits_private_text(client):
    http, factory = client
    contract = json.loads(SUMMARY.read_text(encoding="utf-8"))
    assert "lessonBody" in contract["omitted"]
    assert contract["liveStudioBridgeConnected"] is False
    incident_id = new_id()
    with factory() as db:
        db.add(
            Incident(
                id=incident_id,
                site_id=SITE1_ID,
                asset_id=ASSET_M12_ID,
                signal_id=contract["signalId"],
                version_id=VERSION_ACTIVE_ID,
                queue_id=QUEUE_SUP1_ID,
                owner_id=USER_LEAD_A_ID,
                state="open",
                opened_at=utcnow(),
                findings="Private finding that must stay off the summary.",
                ticket_status="pending",
                created_at=utcnow(),
            )
        )
        db.commit()
    summary = http.get(f"/v1/ops/incidents/{incident_id}/summary", headers=_auth("meena"))
    assert summary.status_code == 200
    body = summary.json()
    assert body["incidentId"] == incident_id
    assert body["ownerId"] == USER_LEAD_A_ID
    assert body["ownerRole"] == "supervisor"
    assert body["published"] is False
    assert body["liveStudioBridgeConnected"] is False
    encoded = json.dumps(body)
    assert "Private finding" not in encoded
    assert "locknut" not in encoded
    assert body["omitted"] == ["findings", "lessonBody", "voiceRecording", "contact"]
    foreign = http.get(f"/v1/ops/incidents/{incident_id}/summary", headers=_auth("site2-user"))
    assert foreign.status_code == 404
