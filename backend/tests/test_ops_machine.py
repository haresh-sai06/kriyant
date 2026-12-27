"""Phase 12 machine dossier and series mode. Isolated SQLite."""

import sys
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.v1.ops.models import Connection, SampleExtension
from app.v1.store import (
    LINE1_ID,
    SITE1_ID,
    USER_RAVI_ID,
    Sample,
    get_v1_db,
    bootstrap,
    create_v1_engine,
    new_id,
    seed_demo,
    session_factory,
    utcnow,
)

ASSET = "cccccccc-cccc-4ccc-8ccc-cccccccc0001"
SIGNAL = "dddddddd-dddd-4ddd-8ddd-dddddddd0001"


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


def test_dossier_is_line_scoped_and_series_keeps_mode_and_gaps(client):
    http, factory = client
    denied = http.get(f"/v1/ops/assets/{ASSET}/dossier", headers={"Authorization": "Bearer site2-user"})
    assert denied.status_code == 404

    with factory() as session:
        connection = Connection(
            id=new_id(),
            site_id=SITE1_ID,
            line_id=LINE1_ID,
            name="machine-view",
            kind="simulator",
            status="active",
            transport_state="reachable",
            created_by=USER_RAVI_ID,
            created_at=utcnow(),
        )
        session.add(connection)
        session.flush()
        observed = datetime(2026, 1, 1, 9, 2, tzinfo=timezone.utc)
        sample = Sample(
            id=new_id(),
            site_id=SITE1_ID,
            signal_id=SIGNAL,
            event_id="EVT-S12-GAP",
            observed_at=observed,
            value=Decimal("4.0"),
            quality="good",
            created_at=utcnow(),
        )
        session.add(sample)
        session.flush()
        session.add(
            SampleExtension(
                id=new_id(),
                site_id=SITE1_ID,
                sample_id=sample.id,
                connection_id=connection.id,
                signal_id=SIGNAL,
                source_event_id="EVT-S12-GAP",
                namespaced_event_id=f"sim:{sample.id}",
                observed_at=observed,
                received_at=observed,
                original_unit="mm/s",
                original_value=Decimal("4.0"),
                mode="production",
                quality="good",
                payload_sha256="a" * 64,
                origin="live",
                created_at=utcnow(),
            )
        )
        session.commit()

    ok = http.get(f"/v1/ops/assets/{ASSET}/dossier", headers={"Authorization": "Bearer ravi"})
    assert ok.status_code == 200
    body = ok.json()
    assert body["asset"]["code"] == "M12"
    assert body["limits"][0]["value"] == "7.5000"
    assert body["limits"][0]["unit"] == "mm/s"
    assert body["illustrativeModel"] is True
    assert body["components"] == []
    assert any(item["kind"] == "feedback" and item["label"] == "Approved lesson" for item in body["history"])
    assert "provenance" in body

    series = http.get(
        f"/v1/ops/assets/{ASSET}/series",
        params={"signalId": SIGNAL, "from": "2026-01-01T08:00:00Z", "to": "2026-01-01T10:00:00Z"},
        headers={"Authorization": "Bearer ravi"},
    )
    assert series.status_code == 200
    points = series.json()["series"][0]["points"]
    assert [point["observedAt"] for point in points] == [
        "2026-01-01T09:00:00Z",
        "2026-01-01T09:00:10Z",
        "2026-01-01T09:02:00Z",
    ]
    assert points[1]["gapBefore"] is False
    assert points[2]["gapBefore"] is True
    assert points[2]["mode"] == "production"
    assert points[0]["mode"] is None
