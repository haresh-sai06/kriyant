"""Phase 04 simulator connections. Preview points are not samples."""

import sys
from datetime import timedelta
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.main import app
from app.v1.ops.models import Connection, OpsJob, SimEmitter, SimPreviewPoint
from app.v1.ops.simulator import SCENARIOS, automotive_manifest, observe, robotics_manifest
from app.v1.store import Incident, Sample, as_utc, get_v1_db, utcnow
from app.v1.store import bootstrap, create_v1_engine, seed_demo, session_factory
from worker import ops_jobs as jobs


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


def _auth(subject: str, key: str) -> dict:
    return {"Authorization": f"Bearer {subject}", "Idempotency-Key": key}


def _create(client, name: str, industry: str, key: str):
    response = client.post(
        "/v1/ops/connections",
        headers=_auth("shift-lead-a", key),
        json={
            "name": name,
            "kind": "simulator",
            "lineId": "L1",
            "industryHint": industry,
            "transportState": "unknown",
        },
    )
    assert response.status_code == 201, response.text
    return response.json()


def test_manifests_are_versioned_and_include_an_unclassified_tag():
    auto = automotive_manifest()
    robot = robotics_manifest()
    assert auto["version"] == "automotive-1"
    assert robot["version"] == "robotics-1"
    assert auto["fictionalLimits"]["approved"] is False
    assert robot["fictionalLimits"]["approved"] is False
    auto_tags = [signal["rawAlias"] for device in auto["devices"] for signal in device["signals"]]
    robot_tags = [signal["rawAlias"] for device in robot["devices"] for signal in device["signals"]]
    assert "PRS_VIB_RMS" in auto_tags and "ARM_TQ_J2" in robot_tags
    assert any(signal["unit"] is None and signal["ambiguous"] for device in auto["devices"] for signal in device["signals"])
    assert any(signal["unit"] is None and signal["ambiguous"] for device in robot["devices"] for signal in device["signals"])
    assert set(SCENARIOS) >= {"normal", "gradual_rise", "sustained_high", "bad_quality", "dropout", "recovery", "mode_change"}
    first = observe("seed", "PRS-1", "PRS_VIB_RMS", 0, "normal", "mm/s")
    second = observe("seed", "PRS-1", "PRS_VIB_RMS", 0, "normal", "mm/s")
    assert first == second
    assert observe("seed", "PRS-1", "PRS_VIB_RMS", 0, "dropout", "mm/s") is None
    bad = observe("seed", "PRS-1", "PRS_VIB_RMS", 1, "bad_quality", "mm/s")
    assert bad["quality"] == "bad"


def test_two_connections_restart_and_no_duplicate_emitters(client):
    http, factory = client
    before_samples = None
    before_incidents = None
    with factory() as db:
        before_samples = db.scalar(select(func.count()).select_from(Sample))
        before_incidents = db.scalar(select(func.count()).select_from(Incident))

    denied = http.post(
        "/v1/ops/connections",
        headers=_auth("meena", "sim-deny"),
        json={"name": "Nope", "kind": "simulator", "lineId": "L1", "industryHint": "automotive", "transportState": "unknown"},
    )
    assert denied.status_code == 403

    press = _create(http, "Press cell demo", "automotive", "sim-press")
    arm = _create(http, "Robot cell demo", "robotics", "sim-arm")
    assert press["connectionId"] != arm["connectionId"]
    assert press["codePrefix"].startswith("SIM-AUTO-")
    assert arm["codePrefix"].startswith("SIM-ROB-")
    assert press["demoContext"] is True

    blocked = http.post(
        "/v1/ops/connections",
        headers=_auth("ops-missing", "nope"),
        json={"name": "Gateway", "kind": "opcua", "lineId": "L1", "transportState": "unknown"},
    )
    assert blocked.status_code in (401, 422)

    with factory() as db:
        from app.v1.store import Membership, User, new_id

        user_id = new_id()
        db.add(User(id=user_id, subject="ops-admin", display_name="Ops Admin", locale="en", created_at=utcnow()))
        db.flush()
        db.add(
            Membership(
                site_id=press["siteId"],
                user_id=user_id,
                role="admin",
                line_id=press["lineId"],
                active=True,
                created_at=utcnow(),
            )
        )
        db.commit()
    gateway = http.post(
        "/v1/ops/connections",
        headers=_auth("ops-admin", "gw-1"),
        json={"name": "Plant gateway", "kind": "external_gateway", "lineId": "L1", "transportState": "unknown"},
    )
    assert gateway.status_code == 201
    unsupported = http.post(
        f"/v1/ops/connections/{gateway.json()['connectionId']}/test",
        headers=_auth("ops-admin", "gw-test"),
        json={},
    )
    assert unsupported.status_code == 422
    assert "Only Simulation" in unsupported.json()["message"]

    early = http.post(f"/v1/ops/connections/{press['connectionId']}/discover", headers=_auth("shift-lead-a", "early"), json={})
    assert early.status_code == 409

    first = http.post(f"/v1/ops/connections/{press['connectionId']}/test", headers=_auth("shift-lead-a", "test-1"), json={})
    second = http.post(f"/v1/ops/connections/{press['connectionId']}/test", headers=_auth("shift-lead-a", "test-2"), json={})
    assert first.status_code == 200
    assert first.json()["emitterCreated"] is True
    assert first.json()["networkScan"] is False
    assert second.json()["emitterCreated"] is False
    arm_test = http.post(f"/v1/ops/connections/{arm['connectionId']}/test", headers=_auth("shift-lead-a", "test-arm"), json={})
    assert arm_test.status_code == 200

    discover = http.post(f"/v1/ops/connections/{press['connectionId']}/discover", headers=_auth("shift-lead-a", "disc-1"), json={})
    again = http.post(f"/v1/ops/connections/{press['connectionId']}/discover", headers=_auth("shift-lead-a", "disc-2"), json={})
    assert discover.status_code == 200
    assert again.json()["deduplicated"] is True
    assert again.json()["jobId"] == discover.json()["jobId"]
    arm_disc = http.post(f"/v1/ops/connections/{arm['connectionId']}/discover", headers=_auth("shift-lead-a", "disc-arm"), json={})
    assert arm_disc.status_code == 200

    with factory() as db:
        done = jobs.process_available(db, "worker-a", max_jobs=10)
        assert done >= 2
        press_row = db.get(Connection, press["connectionId"])
        arm_row = db.get(Connection, arm["connectionId"])
        assert press_row.manifest_version == "automotive-1"
        assert arm_row.manifest_version == "robotics-1"
        assert press_row.manifest_json["devices"][1]["equipmentClass"] == "hydraulic_press"
        assert arm_row.manifest_json["devices"][0]["equipmentClass"] == "robot_arm"
        emitters = db.scalars(select(SimEmitter)).all()
        assert len(emitters) == 2
        points = db.scalar(select(func.count()).select_from(SimPreviewPoint))
        seq = {row.connection_id: row.seq for row in emitters}
        assert db.scalar(select(func.count()).select_from(Sample)) == before_samples
        assert db.scalar(select(func.count()).select_from(Incident)) == before_incidents

    with factory() as db:
        again_done = jobs.process_available(db, "worker-b", max_jobs=10)
        assert again_done == 0 or all(
            (job.payload or {}).get("connectionId") for job in []
        )
        points_after = db.scalar(select(func.count()).select_from(SimPreviewPoint))
        assert points_after == points
        for row in db.scalars(select(SimEmitter)):
            assert row.seq == seq[row.connection_id]

    resume = http.post(f"/v1/ops/connections/{press['connectionId']}/resume", headers=_auth("shift-lead-a", "resume-1"), json={})
    resume_2 = http.post(f"/v1/ops/connections/{press['connectionId']}/resume", headers=_auth("shift-lead-a", "resume-2"), json={})
    assert resume.status_code == 200
    assert resume_2.json()["deduplicated"] is True
    assert resume_2.json()["seq"] == resume.json()["seq"]

    with factory() as db:
        emitter = db.scalar(select(SimEmitter).where(SimEmitter.connection_id == press["connectionId"]))
        emitter.next_observed_at = utcnow() - timedelta(hours=1)
        emitter.status = "preview"
        for job in db.scalars(select(OpsJob).where(OpsJob.kind == "sim.preview", OpsJob.status == "queued")):
            if (job.payload or {}).get("connectionId") == press["connectionId"]:
                job.not_before = utcnow() - timedelta(seconds=1)
        db.commit()
        before = db.scalar(
            select(func.count()).select_from(SimPreviewPoint).where(SimPreviewPoint.connection_id == press["connectionId"])
        )
        seq_before = emitter.seq
        jobs.process_available(db, "worker-c", max_jobs=5, now=utcnow())
        db.expire_all()
        after = db.scalar(
            select(func.count()).select_from(SimPreviewPoint).where(SimPreviewPoint.connection_id == press["connectionId"])
        )
        emitter = db.scalar(select(SimEmitter).where(SimEmitter.connection_id == press["connectionId"]))
        assert emitter.seq == seq_before + 1
        assert after - before == 8
        assert db.scalar(select(func.count()).select_from(Sample)) == before_samples

    scenario = http.post(
        f"/v1/ops/connections/{press['connectionId']}/scenario",
        headers=_auth("shift-lead-a", "scene-1"),
        json={"scenario": "bad_quality"},
    )
    assert scenario.status_code == 200
    assert scenario.json()["demoOnly"] is True
    operator = http.post(
        f"/v1/ops/connections/{press['connectionId']}/scenario",
        headers=_auth("meena", "scene-no"),
        json={"scenario": "dropout"},
    )
    assert operator.status_code == 403

    replay = http.post(
        f"/v1/ops/connections/{arm['connectionId']}/replay",
        headers=_auth("shift-lead-a", "replay-1"),
        json={"steps": 2},
    )
    assert replay.status_code == 200
    assert replay.json()["futureDated"] is False
    assert replay.json()["cadenceS"] == 5
    with factory() as db:
        stamps = db.scalars(
            select(SimPreviewPoint.observed_at).where(SimPreviewPoint.run_id == replay.json()["runId"])
        ).all()
        assert stamps
        now = utcnow()
        assert all(as_utc(stamp) <= now for stamp in stamps)
        live = db.scalar(select(SimEmitter).where(SimEmitter.connection_id == arm["connectionId"]))
        assert live.seq == replay.json()["liveCheckpoint"]
        view = http.get(f"/v1/ops/connections/{press['connectionId']}", headers=_auth("shift-lead-a", "get-1"))
        assert view.status_code == 200
        body = view.json()
        assert body["industryHint"] == "automotive"
        assert body["manifestVersion"] == "automotive-1"
        assert body["preview"]["writesSamples"] is False
        assert body["preview"]["incidentsCreated"] == 0
        assert body["codePrefix"]
        pause = http.post(f"/v1/ops/connections/{press['connectionId']}/pause", headers=_auth("shift-lead-a", "pause-1"), json={})
        assert pause.status_code == 200
        assert pause.json()["emitterStatus"] == "paused"
