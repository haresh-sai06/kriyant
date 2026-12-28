"""Phase 10 closed loop on a non-vibration signal.

The ERP side is the in-process mock ERP ASGI app through httpx TestClient.
No separate mock-erp process is started.
"""

from __future__ import annotations

import importlib.util
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
_BACKEND = _ROOT / "backend"
for _path in (str(_ROOT), str(_BACKEND)):
    if _path not in sys.path:
        sys.path.insert(0, _path)

from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.main import app
from app.v1.ops.ingest import TelemetryBatchIn, TelemetryEventIn, accept_batch
from app.v1.ops.models import DiscoveryRun, OpsEvalClaim, OpsIngestCounter, SignalBinding
from app.v1.ops.telemetry import _reading
from app.v1.store import (
    RULE_STATE_ID,
    new_id,
    SITE1_ID,
    Asset,
    Incident,
    Outbox,
    RuleState,
    Sample,
    Signal,
    Ticket,
    as_utc,
    get_v1_db,
    utcnow,
)
from app.v1.ops.migrate import ensure_ops_storage
from app.v1.store import bootstrap, create_v1_engine, seed_demo, session_factory
from worker.erp_delivery import ErpClient, reset_client, use_client
from worker.excursion import GAP_S, _try_claim
from worker.main import run_once
from worker import ops_jobs as jobs

_spec = importlib.util.spec_from_file_location("mock_erp_main", _ROOT / "mock-erp" / "main.py")
mock_erp = importlib.util.module_from_spec(_spec)
assert _spec and _spec.loader
_spec.loader.exec_module(mock_erp)


def _factory():
    engine = bootstrap(create_v1_engine("sqlite://"))
    local = session_factory(engine)
    with local() as session:
        seed_demo(session)
    return local


def _auth(subject: str, key: str) -> dict:
    return {"Authorization": f"Bearer {subject}", "Idempotency-Key": key, "Content-Type": "application/json"}


def _client(factory):
    def override_get_v1_db():
        db = factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_v1_db] = override_get_v1_db
    return TestClient(app)


def _candidate_id(body: dict, tag: str) -> str:
    for device in body["devices"]:
        for candidate in device["candidates"]:
            if candidate["tagKey"] == tag:
                return candidate["candidateId"]
    raise AssertionError(tag)


def test_display_staleness_is_not_the_excursion_gap():
    assert GAP_S == 15
    signal = Signal(
        id="sig",
        site_id="site",
        asset_id="asset",
        code="CNV_I",
        metric="current",
        unit="A",
        stale_after_s=15,
        created_at=utcnow(),
    )
    server = datetime(2026, 6, 1, tzinfo=timezone.utc)
    sample = Sample(
        id="sample",
        site_id="site",
        signal_id="sig",
        event_id="e",
        observed_at=server - timedelta(seconds=16),
        value=1,
        quality="good",
        created_at=server,
    )
    assert _reading(signal, sample, None, None, None, server_time=server)["status"] == "stale"
    fresh = Sample(
        id="sample2",
        site_id="site",
        signal_id="sig",
        event_id="e2",
        observed_at=server - timedelta(seconds=10),
        value=1,
        quality="good",
        created_at=server,
    )
    assert _reading(signal, fresh, None, None, None, server_time=server)["status"] == "good"


def test_second_worker_cannot_claim_a_live_lease(factory=None):
    local = factory or _factory()
    with local() as db:
        version_id = new_id()
        assert _try_claim(db, version_id=version_id, site_id=SITE1_ID, worker_id="a", now=datetime(2026, 6, 1, tzinfo=timezone.utc), lease_s=30)
        assert _try_claim(db, version_id=version_id, site_id=SITE1_ID, worker_id="b", now=datetime(2026, 6, 1, tzinfo=timezone.utc), lease_s=30) is False
        later = datetime(2026, 6, 1, 0, 0, 31, tzinfo=timezone.utc)
        assert _try_claim(db, version_id=version_id, site_id=SITE1_ID, worker_id="b", now=later, lease_s=30)
        claim = db.get(OpsEvalClaim, version_id)
        assert claim is not None
        assert claim.worker_id == "b"


def test_new_current_signal_opens_one_linked_incident_ticket_and_handover():
    factory = _factory()
    http = _client(factory)
    try:
        created = http.post(
            "/v1/ops/connections",
            headers=_auth("shift-lead-a", "loop-c"),
            json={"name": "loop-conveyor", "kind": "simulator", "lineId": "L1", "industryHint": "automotive", "transportState": "unknown"},
        )
        assert created.status_code == 201, created.text
        connection_id = created.json()["connectionId"]
        assert http.post(f"/v1/ops/connections/{connection_id}/test", headers=_auth("shift-lead-a", "loop-t"), json={}).status_code == 200
        assert http.post(f"/v1/ops/connections/{connection_id}/discover", headers=_auth("shift-lead-a", "loop-d"), json={}).status_code == 200
        with factory() as db:
            jobs.process_available(db, "loop-discover", max_jobs=8)
            run_id = db.scalar(select(DiscoveryRun.id).where(DiscoveryRun.connection_id == connection_id))
        loaded = http.get(f"/v1/ops/discoveries/{run_id}", headers=_auth("shift-lead-a", "loop-read"))
        assert loaded.status_code == 200, loaded.text
        candidate = _candidate_id(loaded.json(), "CNV_I")
        confirmed = http.post(
            f"/v1/ops/discoveries/{run_id}/confirm",
            headers=_auth("shift-lead-a", "loop-ok"),
            json={"confirmExact": False, "candidateIds": [candidate], "productionConnectionConfirmed": False},
        )
        assert confirmed.status_code == 200, confirmed.text
        with factory() as db:
            jobs.process_available(db, "loop-plan", max_jobs=20)
            binding = db.scalar(select(SignalBinding).where(SignalBinding.connection_id == connection_id, SignalBinding.status == "active"))
            assert binding is not None
            signal = db.get(Signal, binding.signal_id)
            assert signal is not None
            assert signal.metric == "current"
            assert signal.unit == "A"
            signal_id = signal.id
            asset_id = binding.asset_id
            device = binding.external_device_key
            tag = binding.tag_key
            state = db.get(RuleState, RULE_STATE_ID)
            assert state is not None
            state.last_event_at = utcnow()
            db.commit()

        listed = http.get("/v1/ops/pipelines", headers=_auth("meena", "loop-list"))
        assert listed.status_code == 200, listed.text
        pipeline = next(item for item in listed.json()["items"] if item["assetId"] == asset_id)
        original = http.get(
            f"/v1/ops/pipelines/{pipeline['pipelineId']}/revisions/{pipeline['revision']}",
            headers=_auth("meena", "loop-rev"),
        )
        assert original.status_code == 200, original.text
        head = original.json()["headRevision"]
        reviewed = http.post(
            "/v1/ops/limit-reviews",
            headers=_auth("ravi", "loop-lim"),
            json={"signalId": signal_id, "value": "12.0", "unit": "A", "citation": "Demo current sheet, not a plant limit", "durationS": 300},
        )
        assert reviewed.status_code == 201, reviewed.text
        decided = http.post(
            f"/v1/ops/limit-reviews/{reviewed.json()['limitReviewId']}/decision",
            headers=_auth("shift-lead-a", "loop-lim-ok"),
            json={"decision": "approve", "reason": "Demo reference accepted for this line"},
        )
        assert decided.status_code == 200, decided.text
        limit_id = decided.json()["limitId"]
        nodes = [
            {"id": "src", "kind": "signal_source", "signalId": signal_id, "unit": "A"},
            {"id": "good", "kind": "quality_gate"},
            {"id": "high", "kind": "sustained_above", "limitRef": limit_id, "durationS": 300},
            {"id": "incident", "kind": "incident"},
            {"id": "ticket", "kind": "mock_erp"},
        ]
        edges = [
            {"from": "src", "to": "good"},
            {"from": "good", "to": "high"},
            {"from": "high", "to": "incident"},
            {"from": "incident", "to": "ticket"},
        ]
        saved = http.post(
            f"/v1/ops/pipelines/{pipeline['pipelineId']}/revisions",
            headers=_auth("ravi", "loop-save"),
            json={"expectedRevision": head, "baseRevision": head, "nodes": nodes, "edges": edges},
        )
        assert saved.status_code == 200, saved.text
        revision = saved.json()["revision"]
        replayed = http.post(
            f"/v1/ops/pipelines/{pipeline['pipelineId']}/revisions/{revision}/replay",
            headers=_auth("ravi", "loop-replay"),
            json={
                "source": "fixture",
                "limitReviewId": reviewed.json()["limitReviewId"],
                "samples": [
                    {"observedAt": "2026-04-02T08:00:00Z", "value": "9.0", "quality": "good"},
                    {"observedAt": "2026-04-02T08:05:00Z", "value": "9.0", "quality": "good"},
                ],
            },
        )
        assert replayed.status_code == 200, replayed.text
        replay_id = replayed.json()["replayId"]
        submitted = http.post(
            f"/v1/ops/pipelines/{pipeline['pipelineId']}/revisions/{revision}/submit",
            headers=_auth("ravi", "loop-submit"),
            json={"expectedRevision": revision, "replayId": replay_id, "reason": "Ready for a supervisor"},
        )
        assert submitted.status_code == 200, submitted.text
        approved = http.post(
            f"/v1/ops/pipelines/{pipeline['pipelineId']}/revisions/{revision}/approve",
            headers=_auth("shift-lead-b", "loop-approve"),
            json={
                "expectedRevision": revision,
                "expectedCas": 0,
                "replayId": replay_id,
                "reason": "Independent approval",
                "confirmDownstream": True,
            },
        )
        assert approved.status_code == 200, approved.text
        watermark = datetime.fromisoformat(approved.json()["watermarkAt"].replace("Z", "+00:00"))
        start = as_utc(watermark) + timedelta(seconds=5)
        events = []
        for index in range(0, 61):
            events.append(
                TelemetryEventIn(
                    eventId=f"cur-{index}",
                    deviceKey=device,
                    tag=tag,
                    value="14.0",
                    unit="A",
                    quality="good",
                    observedAt=(start + timedelta(seconds=5 * index)).isoformat().replace("+00:00", "Z"),
                    mode="production",
                )
            )
        received = start + timedelta(seconds=5 * 60)
        with factory() as db:
            for offset in range(0, len(events), 50):
                accept_batch(
                    db,
                    connection_id,
                    TelemetryBatchIn(connectionId=connection_id, events=events[offset : offset + 50]),
                    now=received,
                )
            db.commit()
            again = accept_batch(
                db,
                connection_id,
                TelemetryBatchIn(connectionId=connection_id, events=[events[0]]),
                now=received,
            )
            db.commit()
            assert again["results"][0]["status"] == "duplicate"
            counter = db.get(OpsIngestCounter, connection_id)
            assert counter is not None
            assert counter.processed >= 61
            assert counter.duplicate >= 1

        erp_app = mock_erp.create_app()
        client = ErpClient(app=erp_app)
        token = use_client(client)
        try:
            with factory() as db:
                opened = run_once(db, worker_id="loop-worker", now=received)
            with factory() as db:
                opened_again = run_once(db, worker_id="loop-worker-2", now=received)
        finally:
            reset_client(token)
        assert opened == 1
        assert opened_again == 0

        with factory() as db:
            incidents = list(db.scalars(select(Incident).where(Incident.signal_id == signal_id)))
            assert len(incidents) == 1
            incident = incidents[0]
            assert incident.asset_id == asset_id
            assert "current" in (incident.findings or "")
            assert "vibration" not in (incident.findings or "").lower()
            assert "BRG-LOCKNUT" not in (incident.findings or "")
            jobs_out = list(db.scalars(select(Outbox).where(Outbox.dedupe_key == f"evidence:{incident.id}")))
            assert len(jobs_out) == 1
            assert jobs_out[0].state == "done"
            tickets = list(db.scalars(select(Ticket).where(Ticket.incident_id == incident.id)))
            assert len(tickets) == 1
            assert len(client.all_tickets()) == 1
            assert client.all_tickets()[0]["external_key"] == incident.id
            incident_id = incident.id
            deployment_id = approved.json()["deploymentId"]

        hand = http.get("/v1/handovers", headers=_auth("shift-lead-a", "loop-hand"))
        assert hand.status_code == 200, hand.text
        assert incident_id in hand.json()["live"]["incidentIds"]

        diag = http.get(
            f"/v1/ops/connections/{connection_id}/diagnostics",
            headers=_auth("meena", "loop-diag"),
            params={"assetId": asset_id},
        )
        assert diag.status_code == 200, diag.text
        body = diag.json()
        assert body["simulator"] is True
        assert body["events"]["processed"] >= 61
        assert body["events"]["duplicate"] >= 1
        assert body["activeMappings"] >= 1
        assert any(row["tag"] == "CNV_I" and row["unit"] == "A" for row in body["mappings"])
        assert body["workerHeartbeat"]["kind"] == "excursion"
        assert body["asset"]["incidentId"] == incident_id
        assert body["asset"]["deploymentId"] == deployment_id
        assert "secret" not in diag.text.lower()
        assert "traceback" not in diag.text.lower()
        assert body["freshness"]["customGap"] is False
        denied = http.get(
            f"/v1/ops/connections/{connection_id}/diagnostics",
            headers=_auth("site2-user", "loop-deny"),
        )
        assert denied.status_code in (403, 404)

        state = http.get(f"/v1/ops/pipelines/{pipeline['pipelineId']}/activation", headers=_auth("meena", "loop-cas"))
        disabled = http.post(
            f"/v1/ops/pipelines/{pipeline['pipelineId']}/disable",
            headers=_auth("shift-lead-b", "loop-off"),
            json={"expectedCas": state.json()["activationCas"], "confirm": True},
        )
        assert disabled.status_code == 200, disabled.text
        later = received + timedelta(minutes=30)
        more = [
            TelemetryEventIn(
                eventId=f"after-{index}",
                deviceKey=device,
                tag=tag,
                value="15.0",
                unit="A",
                quality="good",
                observedAt=(later + timedelta(seconds=5 * index)).isoformat().replace("+00:00", "Z"),
                mode="production",
            )
            for index in range(0, 61)
        ]
        with factory() as db:
            accept_batch(db, connection_id, TelemetryBatchIn(connectionId=connection_id, events=more[:50]), now=later + timedelta(seconds=400))
            accept_batch(db, connection_id, TelemetryBatchIn(connectionId=connection_id, events=more[50:]), now=later + timedelta(seconds=400))
            db.commit()
            assert run_once(db, worker_id="loop-paused", now=later + timedelta(seconds=400)) == 0
            assert db.scalar(select(func.count()).select_from(Incident).where(Incident.signal_id == signal_id)) == 1
            assert db.scalar(select(func.count()).select_from(Ticket).where(Ticket.incident_id == incident_id)) == 1
            asset = db.get(Asset, asset_id)
            assert asset is not None
    finally:
        app.dependency_overrides.pop(get_v1_db, None)


def test_migration_010_is_recorded():
    engine = create_v1_engine("sqlite://")
    bootstrap(engine)
    local = session_factory(engine)
    with local() as db:
        from app.v1.ops.migrate import migration_versions

        assert "010" in migration_versions(db)
        assert ensure_ops_storage(engine) == "already"
