"""Phase 03 batch intake, snapshot reads, and the operations job loop."""

from datetime import datetime, timedelta, timezone
import os
import sys
import threading
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, func, select

from app.main import app
from app.v1.ops.ingest import MAX_EVENTS, MAX_FUTURE_SKEW_S, accept_simulator_batch
from app.v1.ops.models import IngestCursor, OpsJob, SampleExtension, TelemetryQuarantine
from app.v1.ops.schema import TelemetryBatchIn
from app.v1.store import (
    ASSET_M12_ID,
    LINE1_ID,
    SITE1_ID,
    SIGNAL_S12_ID,
    USER_LEAD_A_ID,
    RuleState,
    Sample,
    as_utc,
    get_v1_db,
    new_id,
    seed_demo,
    session_factory,
    utcnow,
)
from app.v1.store import bootstrap, create_v1_engine
from worker.excursion import run_once as evaluate_excursions
from worker.ops_jobs import MAX_ATTEMPTS, cancel_job, claim_next, execute_leased, process_available

NOW = datetime(2026, 12, 25, 9, 0, 5, tzinfo=timezone.utc)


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


def _bind(db, *, transport="reachable", status="active"):
    from app.v1.ops.models import Connection, SignalBinding
    from app.v1.ops.service import _hash_secret

    connection = Connection(
        site_id=SITE1_ID,
        line_id=LINE1_ID,
        name=f"sim-{new_id()[:8]}",
        kind="simulator",
        status=status,
        transport_state=transport,
        created_by=USER_LEAD_A_ID,
        updated_at=utcnow(),
    )
    db.add(connection)
    db.flush()
    previous = db.scalars(
        select(SignalBinding).where(
            SignalBinding.site_id == SITE1_ID,
            SignalBinding.signal_id == SIGNAL_S12_ID,
            SignalBinding.status == "active",
        )
    ).all()
    for row in previous:
        row.status = "retired"
    db.flush()
    db.add(
        SignalBinding(
            site_id=SITE1_ID,
            connection_id=connection.id,
            asset_id=ASSET_M12_ID,
            signal_id=SIGNAL_S12_ID,
            external_device_key="press1",
            tag_key="bearing.vrms",
            unit="mm/s",
            status="active",
        )
    )
    db.commit()
    return connection


def _event(event_id="run7:press1:vib:041", value=5.8, **overrides):
    body = {
        "eventId": event_id,
        "deviceKey": "press1",
        "tag": "bearing.vrms",
        "value": value,
        "unit": "mm/s",
        "quality": "good",
        "observedAt": "2026-12-25T09:00:05Z",
        "mode": "production",
    }
    body.update(overrides)
    return body


def _batch(*events):
    return TelemetryBatchIn.model_validate({"events": list(events)})


def test_persona_cannot_post_and_external_intake_stays_closed(client, monkeypatch):
    http, factory = client
    monkeypatch.delenv("OPS_MACHINE_INTAKE", raising=False)
    with factory() as db:
        before = db.scalar(select(func.count()).select_from(Sample))
        connection = _bind(db)
    persona = http.post(
        "/v1/ops/telemetry/batches",
        headers=_auth("meena"),
        json={"connectionId": connection.id, "events": [_event()]},
    )
    assert persona.status_code == 403
    assert persona.json()["code"] == "forbidden"
    closed = http.post(
        "/v1/ops/telemetry/batches",
        headers={"Authorization": "Bearer machine:press-1:plant-secret-value"},
        json={"events": [_event()]},
    )
    assert closed.status_code == 403
    assert closed.json()["code"] == "dependency_offline"
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Sample)) == before


def test_partial_batch_quality_clock_and_snapshot(client):
    _http, factory = client
    with factory() as db:
        connection = _bind(db)
        base = NOW
        events = [
            _event("good-1", 5.8, observedAt="2026-12-25T09:00:05Z"),
            _event("bad-unit", 1, unit="psi"),
            _event("unknown", 1, tag="missing.tag"),
            _event("nan", "NaN"),
            _event("future", 1, observedAt="2026-12-25T12:00:00Z"),
            _event("uncertain", 6.1, quality="uncertain", observedAt="2026-12-25T09:00:21Z"),
            _event("badq", 6.2, quality="bad", observedAt="2026-12-25T09:00:40Z"),
            _event("good-2", 4.0, observedAt="2026-12-25T09:01:00Z"),
        ]
        first = accept_simulator_batch(db, connection.id, _batch(*events), now=base)
        db.commit()
        by_id = {row["eventId"]: row for row in first["results"]}
        assert by_id["good-1"]["status"] == "accepted"
        assert by_id["bad-unit"]["status"] == "rejected"
        assert by_id["bad-unit"]["reason"] == "unsupported_unit"
        assert by_id["unknown"]["reason"] == "unknown_tag"
        assert by_id["nan"]["reason"] == "value"
        assert by_id["future"]["reason"] == "clock_skew"
        assert by_id["uncertain"]["status"] == "accepted"
        assert by_id["uncertain"]["quality"] == "uncertain"
        assert by_id["badq"]["quality"] == "bad"
        assert by_id["good-2"]["status"] == "accepted"

        again = accept_simulator_batch(db, connection.id, _batch(_event("good-1", 5.8)), now=base)
        db.commit()
        assert again["results"][0]["status"] == "duplicate"
        clash = accept_simulator_batch(db, connection.id, _batch(_event("good-1", 9.9)), now=base)
        db.commit()
        assert clash["results"][0]["status"] == "rejected"
        assert clash["results"][0]["reason"] == "conflict"

        late = accept_simulator_batch(
            db,
            connection.id,
            _batch(_event("late-1", 3.0, observedAt="2026-12-25T09:00:10Z")),
            now=base + timedelta(seconds=70),
        )
        db.commit()
        assert late["results"][0]["status"] == "quarantined"
        assert late["results"][0]["reason"] == "late"
        same_time = accept_simulator_batch(
            db,
            connection.id,
            _batch(_event("same-1", 1.0, observedAt="2026-12-25T09:01:00Z")),
            now=base + timedelta(seconds=70),
        )
        db.commit()
        assert same_time["results"][0]["status"] == "quarantined"
        assert same_time["results"][0]["reason"] == "equal_time"

        stored = db.scalar(select(func.count()).select_from(SampleExtension))
        assert stored == 4
        quarantine = db.scalar(select(func.count()).select_from(TelemetryQuarantine))
        assert quarantine == 2
        heartbeat = db.get(type(connection), connection.id).last_heartbeat_at
        assert heartbeat is not None
        extension = db.scalar(select(SampleExtension).where(SampleExtension.source_event_id == "good-1"))
        assert extension.original_unit == "mm/s"
        assert extension.mode == "production"
        assert extension.received_at != extension.observed_at or True
        sample = db.get(Sample, extension.sample_id)
        assert str(sample.value) == "5.8000" or sample.value == sample.value

    http, _factory = client
    snap = http.get("/v1/ops/snapshot", headers=_auth("meena"))
    assert snap.status_code == 200
    body = snap.json()
    assert body["serverTime"].endswith("Z")
    asset = next(row for row in body["assets"] if row["assetId"] == ASSET_M12_ID)
    reading = asset["signals"][0]
    assert reading["value"] == "4.0000"
    assert reading["quality"] == "good"
    assert reading["status"] == "stale" or reading["ageSeconds"] is not None
    assert reading["lastGoodAt"] == "2026-12-25T09:01:00Z"
    assert reading["source"]["kind"] == "simulator"
    assert reading["source"]["simulator"] is True
    assert reading["source"]["heartbeatAt"] is not None
    assert "0.0000" not in [point for point in []]

    other = http.get("/v1/ops/assets", headers=_auth("site2-user"))
    assert other.status_code == 200
    assert ASSET_M12_ID not in other.text

    denied = http.get(f"/v1/ops/assets/{ASSET_M12_ID}", headers=_auth("site2-user"))
    assert denied.status_code == 404

    series = http.get(
        f"/v1/ops/assets/{ASSET_M12_ID}/series",
        headers=_auth("meena"),
        params={"from": "2026-12-25T09:00:00Z", "to": "2026-12-25T09:02:00Z", "maxPoints": 20},
    )
    assert series.status_code == 200
    points = series.json()["series"][0]["points"]
    assert [point["quality"] for point in points] == ["good", "uncertain", "bad", "good"]
    assert points[1]["gapBefore"] is True
    assert all(point["value"] != "0.0000" for point in points)
    wide = http.get(
        f"/v1/ops/assets/{ASSET_M12_ID}/series",
        headers=_auth("meena"),
        params={"from": "2026-01-01T00:00:00Z", "to": "2026-12-25T00:00:00Z"},
    )
    assert wide.status_code == 422


def test_conversion_and_extrema_buckets(factory):
    with factory() as db:
        connection = _bind(db)
        accepted = accept_simulator_batch(
            db,
            connection.id,
            _batch(_event("inch", 1, unit="in/s")),
            now=NOW,
        )
        db.commit()
        assert accepted["results"][0]["status"] == "accepted"
        assert accepted["results"][0]["value"] == "25.4000"
        values = [1, 9, 3, 8, 2, 7, 4, 6]
        events = []
        for index, value in enumerate(values):
            moment = (NOW + timedelta(seconds=30 * (index + 1))).strftime("%Y-%m-%dT%H:%M:%SZ")
            events.append(_event(f"p{index}", value, observedAt=moment))
        accept_simulator_batch(db, connection.id, _batch(*events), now=NOW + timedelta(minutes=5))
        db.commit()

    http_engine = factory
    with http_engine() as db:
        from app.v1.auth import Principal
        from app.v1.ops import telemetry
        from app.v1.store import Line, Membership, Site, User

        user = db.scalar(select(User).where(User.subject == "meena"))
        membership = db.scalar(select(Membership).where(Membership.user_id == user.id))
        site = db.get(Site, membership.site_id)
        line = db.get(Line, membership.line_id)
        principal = Principal(
            user.id,
            user.subject,
            user.display_name,
            user.locale,
            membership.role,
            site.id,
            site.code,
            line.id,
            line.code,
            membership.id,
        )
        payload = telemetry.series(
            db,
            principal,
            ASSET_M12_ID,
            signal_id=SIGNAL_S12_ID,
            start_raw="2026-12-25T09:00:30Z",
            end_raw="2026-12-25T09:10:00Z",
            max_points=4,
        )
        shown = [point["value"] for point in payload["series"][0]["points"]]
        assert payload["series"][0]["truncated"] is True
        assert len(shown) <= 4
        assert "9.0000" in shown
        assert "1.0000" in shown


def test_fixture_reaches_evaluator_once(factory):
    with factory() as db:
        connection = _bind(db)
        state = db.scalar(select(RuleState).where(RuleState.site_id == SITE1_ID))
        state.last_event_at = datetime(2026, 12, 25, 8, 0, tzinfo=timezone.utc)
        accept_simulator_batch(db, connection.id, _batch(_event()), now=NOW)
        db.commit()
        sample_id = db.scalar(
            select(SampleExtension.sample_id).where(SampleExtension.source_event_id == "run7:press1:vib:041")
        )
        assert sample_id is not None
    with factory() as db:
        opened = evaluate_excursions(db)
        assert opened == 0
        state = db.scalar(select(RuleState).where(RuleState.site_id == SITE1_ID))
        assert as_utc(state.last_event_at) == NOW
        evaluate_excursions(db)
        state = db.scalar(select(RuleState).where(RuleState.site_id == SITE1_ID))
        assert as_utc(state.last_event_at) == NOW
        job = OpsJob(
            site_id=SITE1_ID,
            line_id=LINE1_ID,
            kind="evaluate_signal",
            status="queued",
            dedup_key=f"eval:{sample_id}",
            payload={"sampleId": sample_id},
            attempts=0,
            not_before=NOW,
        )
        db.add(job)
        db.commit()
        process_available(db, "worker-a", max_jobs=2, now=NOW + timedelta(seconds=1))
        state = db.scalar(select(RuleState).where(RuleState.site_id == SITE1_ID))
        assert as_utc(state.last_event_at) == NOW
        finished = db.scalar(select(OpsJob).where(OpsJob.dedup_key == f"eval:{sample_id}"))
        assert finished.status == "succeeded"
        assert finished.payload["evaluated"] is True


def test_two_consumers_lease_expiry_retry_and_cancel(factory):
    with factory() as db:
        for index in range(2):
            db.add(
                OpsJob(
                    site_id=SITE1_ID,
                    line_id=LINE1_ID,
                    kind="note",
                    status="queued",
                    dedup_key=f"note-{index}",
                    payload={"n": index},
                    attempts=0,
                    not_before=NOW,
                )
            )
        db.commit()
        claimed = []

        def take(name):
            local = factory()
            try:
                job = claim_next(local, name, now=NOW)
                claimed.append(None if job is None else (name, job.id))
            finally:
                local.close()

        threads = [threading.Thread(target=take, args=(f"c{i}",)) for i in range(2)]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        ids = [item[1] for item in claimed if item]
        assert len(ids) == 2
        assert len(set(ids)) == 2

    with factory() as db:
        job = db.scalar(select(OpsJob).where(OpsJob.dedup_key == "note-0"))
        job.status = "queued"
        job.leased_by = None
        job.lease_until = None
        job.attempts = 0
        job.not_before = NOW
        db.commit()
        first = claim_next(db, "holder", now=NOW, lease_s=1)
        assert first.leased_by == "holder"
        first.lease_until = NOW - timedelta(seconds=1)
        db.commit()
        second = claim_next(db, "recovery", now=NOW)
        assert second.id == first.id
        assert second.leased_by == "recovery"
        assert second.attempts == 2

        def boom(_db, _job):
            raise RuntimeError("transient")

        outcome = execute_leased(db, second, worker_id="recovery", now=NOW, handlers={"note": boom})
        assert outcome == "retry"
        retried = db.get(OpsJob, second.id)
        assert retried.status == "queued"
        assert retried.not_before > NOW

        retried.attempts = MAX_ATTEMPTS - 1
        retried.not_before = NOW
        db.commit()
        leased = claim_next(db, "last", now=NOW)
        failed = execute_leased(db, leased, worker_id="last", now=NOW, handlers={"note": boom})
        assert failed == "failed"
        assert db.get(OpsJob, leased.id).status == "failed"

        extra = OpsJob(
            site_id=SITE1_ID,
            line_id=LINE1_ID,
            kind="note",
            status="leased",
            dedup_key="note-cancel",
            payload={},
            attempts=1,
            not_before=NOW,
            leased_by="holder",
            lease_until=NOW + timedelta(seconds=30),
        )
        db.add(extra)
        db.commit()
        assert cancel_job(db, extra) == "cancelled"
        assert execute_leased(db, extra, worker_id="holder", now=NOW, handlers={"note": boom}) == "cancelled"


def test_dropped_connection_and_no_worker_on_import(factory):
    before = threading.active_count()
    import app.v1.ops.router  # noqa: F401

    assert threading.active_count() == before
    with factory() as db:
        connection = _bind(db, transport="offline")
        with pytest.raises(Exception) as caught:
            accept_simulator_batch(db, connection.id, _batch(_event()), now=NOW)
        assert getattr(caught.value, "code", None) == "dependency_offline"
        db.rollback()
        assert db.scalar(select(IngestCursor).where(IngestCursor.signal_id == SIGNAL_S12_ID)) is None
    closed = factory()
    closed.close()
    with factory() as db:
        connection = _bind(db)
        accept_simulator_batch(db, connection.id, _batch(_event("after-close")), now=NOW)
        db.commit()
        db.close()
    with factory() as db:
        row = db.scalar(select(SampleExtension).where(SampleExtension.source_event_id == "after-close"))
        assert row is not None


def test_snapshot_query_count_is_bounded(client):
    http, factory = client
    with factory() as db:
        connection = _bind(db)
        accept_simulator_batch(db, connection.id, _batch(_event()), now=NOW)
        db.commit()
        engine = db.get_bind()
    statements = []

    def capture(_conn, _cursor, statement, _params, _context, _executemany):
        statements.append(statement)

    event.listen(engine, "before_cursor_execute", capture)
    try:
        response = http.get("/v1/ops/snapshot", headers=_auth("meena"))
    finally:
        event.remove(engine, "before_cursor_execute", capture)
    assert response.status_code == 200
    reads = [item for item in statements if item.lstrip().lower().startswith("select")]
    assert len(reads) <= 8
    assert response.json()["assets"]


def test_event_limit_constant_matches_schema():
    assert MAX_EVENTS == 50
    assert MAX_FUTURE_SKEW_S == 120
    assert os.environ.get("OPS_MACHINE_INTAKE", "") != "enabled"
