"""Phase 11 trend-to-limit advisories. Synthetic fixtures, not plant validation."""

from __future__ import annotations

import sys
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.main import app
from app.v1.auth import Principal
from app.v1.ops.activation import approve_revision, replay_revision, submit_revision
from app.v1.ops.models import (
    AssetProfile,
    Connection,
    OpsAdvisoryDeployment,
    OpsPrediction,
    Pipeline,
    PipelineRevision,
    SampleExtension,
    SignalBinding,
)
from app.v1.ops.schema import ApproveReviewIn, ReplayRequestIn, SubmitReviewIn
from app.v1.store import (
    LINE1_ID,
    SITE1_CODE,
    SITE1_ID,
    USER_LEAD_B_ID,
    USER_RAVI_ID,
    USER_SITE2_ID,
    Actor,
    Asset,
    Incident,
    Limit,
    Outbox,
    Sample,
    Signal,
    as_utc,
    bootstrap,
    create_v1_engine,
    get_v1_db,
    new_id,
    seed_demo,
    session_factory,
    utcnow,
)
from worker.advisory import (
    DEMO_CONFIG,
    aggregate_cycles,
    apply_deviation,
    evaluate_deployment,
    evaluate_readings,
    rising_fixture,
    robust_scores,
    walk_forward,
)
from worker import ops_jobs as jobs

END = datetime(2026, 6, 1, 12, 0, tzinfo=timezone.utc)
LIMIT = 7.5


def _actor(user_id: str, subject: str) -> tuple[Principal, Actor]:
    principal = Principal(
        user_id=user_id,
        subject=subject,
        display_name=subject,
        locale="en",
        role="supervisor" if "lead" in subject or subject == "site2-user" else "technician",
        site_id=SITE1_ID,
        site_code=SITE1_CODE,
        line_id=LINE1_ID,
        line_code="L1",
        membership_id="m",
    )
    actor = Actor(user_id=user_id, site_id=SITE1_ID, site_code=SITE1_CODE, line_id=LINE1_ID, trace_id="trace-adv")
    return principal, actor


def _eval(readings, **kwargs):
    as_of = kwargs.pop("as_of", None) or readings[-1]["observedAt"]
    now = kwargs.pop("now", None) or as_of
    return evaluate_readings(
        readings,
        mode=kwargs.pop("mode", "production"),
        unit=kwargs.pop("unit", "mm/s"),
        limit=kwargs.pop("limit", LIMIT),
        as_of=as_of,
        now=now,
        stale_after_s=kwargs.pop("stale_after_s", 15),
        **kwargs,
    )


def test_known_crossing_is_about_fifty_seconds():
    rows = rising_fixture(end=END)
    result = _eval(rows)
    trend = result["trend"]
    assert trend["reason"] == "crossing_estimated"
    assert trend["estimateS"] == pytest.approx(50.0, abs=0.05)
    assert trend["fitR2"] == pytest.approx(1.0, abs=1e-9)
    assert "confidence" not in trend["message"].lower()
    calc = trend["calculation"]
    assert calc["fitR2Meaning"].endswith("Not a confidence score.")
    assert calc["formula"] == "(limit - latest) / slope"
    assert calc["slopeUnit"] == "mm/s/s"
    leaked = list(rows)
    leaked.append({**rows[-1], "id": "future", "observedAt": END + timedelta(seconds=5), "value": "100"})
    held = _eval(rows, as_of=END)
    leaked_result = _eval(leaked, as_of=END)
    assert leaked_result["trend"]["estimateS"] == pytest.approx(held["trend"]["estimateS"], abs=1e-6)


def test_constant_negative_spikes_gaps_zero_mad_mode_units_and_cycles():
    constant = rising_fixture(end=END, end_value=4.0, slope_per_s=0.0)
    flat = _eval(constant)
    assert flat["trend"]["reason"] == "flat_trend"
    assert flat["trend"]["estimateS"] is None
    assert flat["deviation"]["reason"] == "insufficient_variation"
    assert flat["deviation"]["opensTicket"] is False

    negative = rising_fixture(end=END, end_value=6.5, slope_per_s=-0.02)
    assert _eval(negative)["trend"]["reason"] == "downward_slope"

    noisy = rising_fixture(end=END)
    for index in range(60, 84, 2):
        noisy[index]["value"] = "6.5" if index % 4 else "1.0"
    noisy_result = _eval(noisy)
    assert noisy_result["trend"]["reason"] in {"noisy_fit", "downward_slope", "flat_trend", "beyond_horizon"}
    assert noisy_result["trend"].get("estimateS") is None

    short = rising_fixture(end=END)[:83]
    # Break the last segment so the current window cannot borrow earlier points.
    short[-23]["observedAt"] = short[-24]["observedAt"] + timedelta(seconds=11)
    for index, row in enumerate(short[-22:], start=1):
        row["observedAt"] = short[-23]["observedAt"] + timedelta(seconds=5 * index)
    assert _eval(short)["trend"]["reason"] == "insufficient_history"

    varied = rising_fixture(end=END, end_value=4.0, slope_per_s=0.0)
    for index, row in enumerate(varied[:60]):
        row["value"] = "4.00" if index % 2 == 0 else "4.02"
    scores = robust_scores(
        [{"value": float(row["value"]), "observedAt": row["observedAt"], "id": row["id"]} for row in varied[:60]],
        [{"value": 4.01, "observedAt": varied[60]["observedAt"], "id": "w"}],
        DEMO_CONFIG,
    )
    assert scores["mad"] > 0
    zero = robust_scores(
        [{"value": 4.0, "observedAt": row["observedAt"], "id": row["id"]} for row in varied[:60]],
        [{"value": 9.0, "observedAt": varied[60]["observedAt"], "id": "w"}],
        DEMO_CONFIG,
    )
    assert zero["reason"] == "insufficient_variation"

    raised, state = apply_deviation(
        {
            "median": 4.01,
            "mad": 0.01,
            "scores": [
                {"id": "a", "observedAt": END, "value": 5.0, "score": 4.0},
                {"id": "b", "observedAt": END, "value": 5.0, "score": 4.2},
                {"id": "c", "observedAt": END, "value": 5.0, "score": 4.4},
            ],
            "baselineStart": END,
            "baselineEnd": END,
        },
        {},
        DEMO_CONFIG,
        END,
    )
    assert raised["reason"] == "robust_deviation"
    assert raised["opensTicket"] is False
    cleared, cooled = apply_deviation(
        {
            "median": 4.01,
            "mad": 0.01,
            "scores": [{"id": "d", "observedAt": END + timedelta(seconds=5), "value": 4.01, "score": 0.1}],
            "baselineStart": END,
            "baselineEnd": END,
        },
        state,
        DEMO_CONFIG,
        END + timedelta(seconds=5),
    )
    assert cleared["reason"] == "cleared"
    blocked, _kept = apply_deviation(
        {
            "median": 4.01,
            "mad": 0.01,
            "scores": [
                {"id": "e", "observedAt": END, "value": 5, "score": 4},
                {"id": "f", "observedAt": END, "value": 5, "score": 4},
                {"id": "g", "observedAt": END, "value": 5, "score": 4},
            ],
        },
        cooled,
        DEMO_CONFIG,
        END + timedelta(seconds=10),
    )
    assert blocked["reason"] == "cooldown"

    switched = rising_fixture(end=END)
    switched[-1]["mode"] = "idle"
    assert _eval(switched)["trend"]["reason"] == "changed_operating_mode"

    wrong = rising_fixture(end=END)
    for row in wrong:
        row["unit"] = "C"
    assert _eval(wrong)["trend"]["reason"] == "invalid_units"

    learning = rising_fixture(end=END, points=40)
    learned = _eval(learning)
    assert learned["deviation"]["reason"] == "learning"
    assert "of 60 baseline readings collected" in learned["deviation"]["message"]

    assert aggregate_cycles([], None, as_of=END)["message"] == "Needs cycle signal"
    open_cycle = aggregate_cycles(
        [{"observedAt": END, "value": "3", "quality": "good"}],
        [{"observedAt": END - timedelta(seconds=5), "value": "1"}],
        as_of=END,
    )
    assert open_cycle["reason"] == "incomplete_cycle"
    closed = aggregate_cycles(
        [
            {"observedAt": END - timedelta(seconds=4), "value": "2", "quality": "good"},
            {"observedAt": END - timedelta(seconds=1), "value": "4", "quality": "good"},
            {"observedAt": END + timedelta(seconds=1), "value": "9", "quality": "good"},
        ],
        [
            {"observedAt": END - timedelta(seconds=5), "value": "1"},
            {"observedAt": END, "value": "0"},
        ],
        as_of=END,
    )
    assert closed["reason"] == "cycles_aggregated"
    assert closed["cycles"][0]["samples"] == 2
    assert closed["coverage"] == 1

    report = walk_forward(rising_fixture(end=END), mode="production", unit="mm/s", limit=LIMIT, events=[END + timedelta(seconds=50)])
    assert report["synthetic"] is True
    assert report["realValidation"] is False
    assert report["matchToleranceS"] == 15
    assert report["falseAlerts"] == 0
    assert report["missedCrossings"] == 0
    assert report["matched"] >= 1
    assert report["meanAbsoluteTimeErrorS"] < 1
    stable = walk_forward(constant, mode="production", unit="mm/s", limit=LIMIT, events=[])
    assert stable["falseAlerts"] == 0


def test_above_limit_is_separate_from_a_forecast():
    rows = rising_fixture(end=END, end_value=8.0, slope_per_s=0.02)
    trend = _eval(rows)["trend"]
    assert trend["reason"] == "already_above_limit"
    assert trend["message"] == "Already above limit"
    assert trend["estimateS"] is None


@pytest.fixture()
def factory():
    engine = bootstrap(create_v1_engine("sqlite://"))
    local = session_factory(engine)
    with local() as session:
        seed_demo(session)
    return local


def _install(db, end: datetime):
    connection = Connection(
        site_id=SITE1_ID,
        line_id=LINE1_ID,
        name="advisory-sim",
        kind="simulator",
        status="active",
        transport_state="reachable",
        created_by=USER_RAVI_ID,
        updated_at=end,
    )
    db.add(connection)
    db.flush()
    signal = db.get(Signal, "dddddddd-dddd-4ddd-8ddd-dddddddd0001")
    binding = SignalBinding(
        site_id=SITE1_ID,
        connection_id=connection.id,
        asset_id=signal.asset_id,
        signal_id=signal.id,
        external_device_key="press",
        tag_key="vib",
        unit="mm/s",
        status="active",
        revision=1,
    )
    db.add(binding)
    db.add(
        AssetProfile(
            site_id=SITE1_ID,
            line_id=LINE1_ID,
            asset_id=signal.asset_id,
            label="Press",
            revision=1,
            body_json={},
            updated_at=end,
        )
    )
    db.flush()
    pipeline = Pipeline(site_id=SITE1_ID, line_id=LINE1_ID, asset_id=signal.asset_id, head_revision=1, activation_cas=0)
    db.add(pipeline)
    db.flush()
    body = {
        "nodes": [
            {"id": "src", "kind": "signal_source", "signalId": signal.id, "bindingId": binding.id},
            {"id": "gate", "kind": "quality_gate"},
            {"id": "mode", "kind": "mode_selector", "mode": "production"},
            {"id": "trend", "kind": "linear_trend", "limitRef": "eeeeeeee-eeee-4eee-8eee-eeeeeeee0001"},
            {"id": "dev", "kind": "robust_deviation"},
        ],
        "edges": [
            {"from": "src", "to": "gate"},
            {"from": "gate", "to": "mode"},
            {"from": "mode", "to": "trend"},
            {"from": "mode", "to": "dev"},
        ],
    }
    revision = PipelineRevision(
        site_id=SITE1_ID,
        pipeline_id=pipeline.id,
        asset_id=signal.asset_id,
        revision=1,
        status="draft",
        profile_revision=1,
        evidence_cutoff="advisory",
        planner_version="planner-1",
        author=USER_RAVI_ID,
        content_digest="a" * 64,
        body_json=body,
    )
    db.add(revision)
    rows = rising_fixture(end=end)
    for index, row in enumerate(rows):
        sample = Sample(
            site_id=SITE1_ID,
            signal_id=signal.id,
            event_id=f"adv-{index}-{row['id']}",
            observed_at=row["observedAt"],
            value=Decimal(row["value"]),
            quality="good",
            created_at=end,
        )
        db.add(sample)
        db.flush()
        db.add(
            SampleExtension(
                site_id=SITE1_ID,
                sample_id=sample.id,
                connection_id=connection.id,
                signal_id=signal.id,
                source_event_id=f"adv-{index}",
                namespaced_event_id=f"{connection.id}:adv-{index}",
                observed_at=row["observedAt"],
                received_at=end,
                original_unit="mm/s",
                original_value=Decimal(row["value"]),
                mode="production",
                quality="good",
                payload_sha256="b" * 64,
                origin="live",
            )
        )
    wild = Sample(
        site_id=SITE1_ID,
        signal_id=signal.id,
        event_id="adv-replay-wild",
        observed_at=end + timedelta(seconds=1),
        value=Decimal("100"),
        quality="good",
        created_at=end,
    )
    db.add(wild)
    db.flush()
    db.add(
        SampleExtension(
            site_id=SITE1_ID,
            sample_id=wild.id,
            connection_id=connection.id,
            signal_id=signal.id,
            source_event_id="replay-wild",
            namespaced_event_id=f"{connection.id}:replay-wild",
            observed_at=wild.observed_at,
            received_at=end,
            original_unit="mm/s",
            original_value=Decimal("100"),
            mode="production",
            quality="good",
            payload_sha256="c" * 64,
            origin="replay",
        )
    )
    db.commit()
    return pipeline, binding, signal


def test_approval_job_dedup_stale_and_scope(factory):
    moment = utcnow()
    with factory() as db:
        before_incidents = db.scalar(select(func.count()).select_from(Incident).where(Incident.site_id == SITE1_ID))
        before_outbox = db.scalar(select(func.count()).select_from(Outbox).where(Outbox.site_id == SITE1_ID))
        pipeline, _binding, signal = _install(db, moment)
        author_p, author_a = _actor(USER_RAVI_ID, "ravi")
        reviewer_p, reviewer_a = _actor(USER_LEAD_B_ID, "shift-lead-b")
        fixture = [
            {
                "observedAt": row["observedAt"],
                "value": row["value"],
                "quality": "good",
                "mode": "production",
                "unit": "mm/s",
            }
            for row in rising_fixture(end=moment)
        ]
        replay = replay_revision(
            db,
            author_p,
            author_a,
            pipeline.id,
            1,
            ReplayRequestIn(source="fixture", samples=fixture),
        )
        assert replay["advisory"] is True
        assert float(replay["estimateS"]) == pytest.approx(50.0, abs=0.05)
        assert replay["wouldOpen"] == []
        submit_revision(
            db,
            author_p,
            author_a,
            pipeline.id,
            1,
            SubmitReviewIn(expectedRevision=1, replayId=replay["replayId"], reason="Demo advisory window."),
        )
        approved = approve_revision(
            db,
            reviewer_p,
            reviewer_a,
            pipeline.id,
            1,
            ApproveReviewIn(expectedRevision=1, expectedCas=0, replayId=replay["replayId"], reason="Independent approval.", confirmDownstream=True),
        )
        assert approved["opensTicket"] is False
        assert approved["executes"] == "worker.advisory"
        db.commit()
        deployment = db.scalar(select(OpsAdvisoryDeployment).where(OpsAdvisoryDeployment.pipeline_id == pipeline.id))
        evaluate_deployment(db, deployment.id, now=moment + timedelta(seconds=2))
        evaluate_deployment(db, deployment.id, now=moment + timedelta(seconds=2))
        db.commit()
        count = db.scalar(select(func.count()).select_from(OpsPrediction).where(OpsPrediction.deployment_id == deployment.id))
        assert count == 2
        trend = db.scalar(
            select(OpsPrediction).where(OpsPrediction.deployment_id == deployment.id, OpsPrediction.kind == "linear_trend")
        )
        assert float(trend.estimate_seconds) == pytest.approx(50.0, abs=0.05)
        assert trend.opens_ticket == 0
        assert db.scalar(select(func.count()).select_from(Incident).where(Incident.site_id == SITE1_ID)) == before_incidents
        assert db.scalar(select(func.count()).select_from(Outbox).where(Outbox.site_id == SITE1_ID)) == before_outbox
        jobs.process_available(db, "advisory-worker", max_jobs=2)
        again = db.scalar(select(func.count()).select_from(OpsPrediction).where(OpsPrediction.deployment_id == deployment.id, OpsPrediction.kind == "linear_trend", OpsPrediction.validity == "valid"))
        assert again == 1
        evaluate_deployment(db, deployment.id, now=moment + timedelta(seconds=20))
        db.commit()
        pipeline_id = pipeline.id
        asset_id = signal.asset_id

    def override_get_v1_db():
        db = factory()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_v1_db] = override_get_v1_db
    try:
        client = TestClient(app)
        fresh = client.get("/v1/ops/predictions", headers={"Authorization": "Bearer shift-lead-b"})
        assert fresh.status_code == 200, fresh.text
        body = fresh.json()
        assert all(item["reasonCode"] != "crossing_estimated" or item["validity"] != "valid" for item in body["live"])
        assert any(item["validity"] == "stale" and item["estimateSeconds"] is None for item in body["history"] if item["kind"] == "linear_trend")
        scoped = client.get(f"/v1/ops/assets/{asset_id}/predictions", headers={"Authorization": "Bearer meena"})
        assert scoped.status_code == 200
        assert scoped.json()["live"] == []
        denied = client.get(f"/v1/ops/assets/{asset_id}/predictions", headers={"Authorization": "Bearer site2-user"})
        assert denied.status_code == 404
    finally:
        app.dependency_overrides.pop(get_v1_db, None)

    with factory() as db:
        profile = db.scalar(select(AssetProfile).where(AssetProfile.asset_id == asset_id))
        profile.revision = 2
        deployment = db.scalar(select(OpsAdvisoryDeployment).where(OpsAdvisoryDeployment.pipeline_id == pipeline_id))
        deployment.status = "active"
        evaluate_deployment(db, deployment.id, now=moment + timedelta(seconds=2))
        db.commit()
        valid = db.scalar(
            select(func.count()).select_from(OpsPrediction).where(
                OpsPrediction.deployment_id == deployment.id,
                OpsPrediction.validity == "valid",
            )
        )
        assert valid == 0
        assert deployment.status == "invalidated"
