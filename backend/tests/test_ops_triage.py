"""Phase 13 attention queue and advisory feedback. Isolated SQLite."""

import sys
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.main import app
from app.v1.ops.models import OpsAdvisoryFeedback, OpsLimitReview, OpsPrediction
from app.v1.store import (
    LINE1_ID,
    QUEUE_SUP1_ID,
    SITE1_ID,
    USER_LEAD_A_ID,
    USER_RAVI_ID,
    VERSION_ACTIVE_ID,
    Incident,
    Lesson,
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


def _auth(subject: str, key: str | None = None) -> dict:
    headers = {"Authorization": f"Bearer {subject}"}
    if key:
        headers["Idempotency-Key"] = key
    return headers


def _prediction(session) -> str:
    row = OpsPrediction(
        id=new_id(),
        site_id=SITE1_ID,
        line_id=LINE1_ID,
        asset_id=ASSET,
        signal_id=SIGNAL,
        kind="robust_deviation",
        source="live",
        as_of=datetime(2026, 1, 1, 9, tzinfo=timezone.utc),
        validity="valid",
        mode="production",
        mapping_revision=1,
        profile_revision=1,
        model_revision="advisory-demo-1",
        config_version="advisory-demo-1",
        watermark="w",
        dedup_key=new_id(),
        unit="mm/s",
        quality_json={},
        evidence_json={},
        reason_code="robust_deviation",
        reason_text="Deviation from the stored baseline.",
        opens_ticket=0,
        created_at=utcnow(),
    )
    session.add(row)
    session.commit()
    return row.id


def test_feedback_is_line_scoped_and_does_not_edit_lessons(client):
    http, factory = client
    with factory() as session:
        prediction_id = _prediction(session)
        before = session.scalar(select(func.count()).select_from(Lesson))
        sample = session.scalar(select(Lesson).where(Lesson.site_id == SITE1_ID))
        body = None if sample is None else sample.body

    denied = http.post(
        f"/v1/ops/predictions/{prediction_id}/feedback",
        headers=_auth("site2-user", "fb-deny"),
        json={"rating": "useful"},
    )
    assert denied.status_code == 404

    created = http.post(
        f"/v1/ops/predictions/{prediction_id}/feedback",
        headers=_auth("meena", "fb-1"),
        json={"rating": "incorrect", "findingRef": "finding-14", "note": "The spike was a gap."},
    )
    assert created.status_code == 201
    payload = created.json()
    assert payload["retrains"] is False
    assert payload["editsLessons"] is False
    assert payload["findingRef"] == "finding-14"

    replay = http.post(
        f"/v1/ops/predictions/{prediction_id}/feedback",
        headers=_auth("meena", "fb-1"),
        json={"rating": "incorrect", "findingRef": "finding-14", "note": "The spike was a gap."},
    )
    assert replay.status_code == 201
    assert replay.json()["feedbackId"] == payload["feedbackId"]

    listed = http.get(f"/v1/ops/predictions/{prediction_id}/feedback", headers=_auth("ravi"))
    assert listed.status_code == 200
    assert len(listed.json()["items"]) == 1

    with factory() as session:
        assert session.scalar(select(func.count()).select_from(Lesson)) == before
        assert session.scalar(select(func.count()).select_from(OpsAdvisoryFeedback)) == 1
        if body is not None:
            again = session.scalar(select(Lesson).where(Lesson.site_id == SITE1_ID))
            assert again.body == body


def test_attention_hides_approvals_from_operators_and_operator_cannot_close(client):
    http, factory = client
    with factory() as session:
        session.add(
            OpsLimitReview(
                id=new_id(),
                site_id=SITE1_ID,
                line_id=LINE1_ID,
                signal_id=SIGNAL,
                asset_id=ASSET,
                revision=4,
                value=Decimal("7.5"),
                unit="mm/s",
                citation="demo reference",
                duration_s=40,
                proposer_id=USER_LEAD_A_ID,
                status="pending",
                demo_reference=1,
                created_at=utcnow(),
            )
        )
        session.commit()

    operator = http.get("/v1/ops/attention", headers=_auth("meena"))
    assert operator.status_code == 200
    body = operator.json()
    assert body["reviewer"] is False
    assert body["approvals"] == []
    assert "queue" in body
    assert body["provenance"]["source"] == "v1.ops.attention"

    reviewer = http.get("/v1/ops/attention", headers=_auth("shift-lead-a"))
    assert reviewer.status_code == 200
    assert reviewer.json()["reviewer"] is True
    assert any(item["label"] == "Approve limit revision 4" for item in reviewer.json()["approvals"])

    with factory() as session:
        incident_id = new_id()
        session.add(
            Incident(
                id=incident_id,
                site_id=SITE1_ID,
                asset_id=ASSET,
                signal_id=SIGNAL,
                version_id=VERSION_ACTIVE_ID,
                queue_id=QUEUE_SUP1_ID,
                owner_id=USER_LEAD_A_ID,
                state="open",
                opened_at=utcnow(),
                ticket_status="pending",
                created_at=utcnow(),
            )
        )
        session.commit()

    closed = http.post(
        f"/v1/incidents/{incident_id}/close",
        headers=_auth("meena", "op-close"),
        json={"findings": "Operator must not close."},
    )
    assert closed.status_code == 403
    assert USER_RAVI_ID
