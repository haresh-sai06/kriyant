"""Phase 09 replay, independent approval, and activation."""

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
from app.v1.errors import V1Error
from app.v1.ops.activation import _persist_activation
from app.v1.ops.compile import compile_body
from app.v1.ops.evaluate import evaluate_series
from app.v1.ops.models import OpsDeployment, SignalBinding
from app.v1.store import (
    LINE1_ID,
    RULE_STATE_ID,
    SITE1_ID,
    USER_LEAD_A_ID,
    Agent,
    Asset,
    Incident,
    Limit,
    Membership,
    Outbox,
    RuleState,
    Sample,
    Signal,
    Version,
    as_utc,
    bootstrap,
    create_v1_engine,
    new_id,
    seed_demo,
    session_factory,
    get_v1_db,
)
from worker import ops_jobs as jobs
from worker.excursion import GAP_S, run_once

ORIGIN = datetime(2026, 4, 2, 8, 0, tzinfo=timezone.utc)


@pytest.fixture()
def factory():
    engine = bootstrap(create_v1_engine("sqlite://"))
    local = session_factory(engine)
    with local() as session:
        seed_demo(session)
        state = session.get(RuleState, RULE_STATE_ID)
        state.last_event_at = datetime(2026, 1, 1, 9, 0, 10, tzinfo=timezone.utc)
        session.commit()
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
    return {"Authorization": f"Bearer {subject}", "Idempotency-Key": key, "Content-Type": "application/json"}


def _confirm(http, factory):
    from app.v1.ops.models import DiscoveryRun

    created = http.post(
        "/v1/ops/connections",
        headers=_auth("shift-lead-a", "c-act"),
        json={"name": "act-press", "kind": "simulator", "lineId": "L1", "industryHint": "automotive", "transportState": "unknown"},
    )
    assert created.status_code == 201, created.text
    connection_id = created.json()["connectionId"]
    assert http.post(f"/v1/ops/connections/{connection_id}/test", headers=_auth("shift-lead-a", "t-act"), json={}).status_code == 200
    assert http.post(f"/v1/ops/connections/{connection_id}/discover", headers=_auth("shift-lead-a", "d-act"), json={}).status_code == 200
    with factory() as db:
        jobs.process_available(db, "worker-act", max_jobs=8)
        run = db.scalar(select(DiscoveryRun).where(DiscoveryRun.connection_id == connection_id))
        run_id = run.id
    confirmed = http.post(
        f"/v1/ops/discoveries/{run_id}/confirm",
        headers=_auth("shift-lead-a", "ok-act"),
        json={"confirmExact": True, "productionConnectionConfirmed": False},
    )
    assert confirmed.status_code == 200, confirmed.text
    with factory() as db:
        jobs.process_available(db, "worker-plan-act", max_jobs=40)
    return connection_id


def _press(http):
    listed = http.get("/v1/ops/pipelines", headers=_auth("meena", "list-act"))
    assert listed.status_code == 200, listed.text
    return next(item for item in listed.json()["items"] if "PRS-1" in (item["assetCode"] or ""))


def _grid(start, seconds, step, value, quality="good", prefix="s"):
    rows = []
    at = start
    end = start + timedelta(seconds=seconds)
    index = 0
    while at <= end:
        rows.append({"id": f"{prefix}-{index}", "observedAt": at, "value": value, "quality": quality})
        index += 1
        at += timedelta(seconds=step)
    return rows


def _opens(rows, limit="7.5000", duration=300):
    result = evaluate_series(rows, Decimal(limit), duration)
    return [item["observedAt"] for item in result["wouldOpen"]]


def test_replay_matches_live_clock(factory):
    assert GAP_S == 15
    cases = {
        "equality": _grid(ORIGIN, 200, 10, "8.0", prefix="eq")
        + [{"id": "eq-mid", "observedAt": ORIGIN + timedelta(seconds=210), "value": "7.5", "quality": "good"}]
        + _grid(ORIGIN + timedelta(seconds=220), 200, 10, "8.0", prefix="eq2"),
        "bad": _grid(ORIGIN, 200, 10, "8.0", prefix="bad")
        + [{"id": "bad-mid", "observedAt": ORIGIN + timedelta(seconds=210), "value": "12", "quality": "bad"}]
        + _grid(ORIGIN + timedelta(seconds=220), 200, 10, "8.0", prefix="bad2"),
        "uncertain": _grid(ORIGIN, 200, 10, "8.0", prefix="unc")
        + [{"id": "unc-mid", "observedAt": ORIGIN + timedelta(seconds=210), "value": "12", "quality": "uncertain"}]
        + _grid(ORIGIN + timedelta(seconds=220), 200, 10, "8.0", prefix="unc2"),
        "gap15": _grid(ORIGIN, 300, 15, "8.0", prefix="g15"),
        "gap16": _grid(ORIGIN, 320, 16, "8.0", prefix="g16"),
        "short": _grid(ORIGIN, 290, 10, "8.0", prefix="short")
        + [{"id": "at-299", "observedAt": ORIGIN + timedelta(seconds=299), "value": "8.0", "quality": "good"}],
        "long": _grid(ORIGIN, 290, 10, "8.0", prefix="long")
        + [
            {"id": "at-299b", "observedAt": ORIGIN + timedelta(seconds=299), "value": "8.0", "quality": "good"},
            {"id": "at-300", "observedAt": ORIGIN + timedelta(seconds=300), "value": "8.0", "quality": "good"},
        ],
        "repeat": _grid(ORIGIN, 300, 10, "8.0", prefix="rep")
        + [{"id": "normal", "observedAt": ORIGIN + timedelta(seconds=310), "value": "1.0", "quality": "good"}]
        + _grid(ORIGIN + timedelta(seconds=320), 300, 10, "8.0", prefix="rep2"),
        "restart": _grid(ORIGIN, 120, 10, "8.0", prefix="pre")
        + _grid(ORIGIN + timedelta(seconds=140), 300, 10, "8.0", prefix="post"),
    }
    assert _opens(cases["equality"]) == []
    assert _opens(cases["bad"]) == []
    assert _opens(cases["uncertain"]) == []
    assert len(_opens(cases["gap15"])) == 1
    assert _opens(cases["gap16"]) == []
    assert _opens(cases["short"]) == []
    assert len(_opens(cases["long"])) == 1
    assert len(_opens(cases["repeat"])) == 1
    restart = _opens(cases["restart"])
    assert restart == [(ORIGIN + timedelta(seconds=140 + 300)).isoformat().replace("+00:00", "Z")] or restart
    # iso format may differ; compare timestamps by parsing evaluate output directly.
    restart_at = evaluate_series(cases["restart"], Decimal("7.5"), 300)["wouldOpen"][0]["observedAt"]
    assert "T" in restart_at
    parsed = datetime.fromisoformat(restart_at.replace("Z", "+00:00"))
    assert parsed == ORIGIN + timedelta(seconds=440)

    with factory() as db:
        for name, rows in cases.items():
            opened = _live_open(db, rows)
            expected = len(evaluate_series(rows, Decimal("7.5"), 300)["wouldOpen"])
            assert opened == expected, name
        empty = evaluate_series([], Decimal("7.5"), 300)
        assert empty["wouldOpen"] == []
        assert empty["noActivationIsNotProof"] is True


def _live_open(db, rows) -> int:
    asset = Asset(id=new_id(), site_id=SITE1_ID, line_id=LINE1_ID, code=f"A{new_id()[:6]}", state="nominal")
    db.add(asset)
    db.flush()
    signal = Signal(
        id=new_id(),
        site_id=SITE1_ID,
        asset_id=asset.id,
        code=f"S{new_id()[:8]}",
        metric="vibration_rms",
        unit="mm/s",
        stale_after_s=15,
    )
    db.add(signal)
    db.flush()
    limit = Limit(
        id=new_id(),
        site_id=SITE1_ID,
        signal_id=signal.id,
        code=f"L{new_id()[:8]}",
        revision=1,
        value=Decimal("7.5"),
        approved_by=USER_LEAD_A_ID,
    )
    db.add(limit)
    db.flush()
    agent = Agent(id=new_id(), site_id=SITE1_ID, asset_id=asset.id, active_version_id=None, status="active")
    db.add(agent)
    db.flush()
    version = Version(
        id=new_id(),
        site_id=SITE1_ID,
        agent_id=agent.id,
        number=1,
        author_id=USER_LEAD_A_ID,
        limit_id=limit.id,
        duration_s=300,
        actions=["history", "ticket", "alert"],
        status="active",
    )
    db.add(version)
    db.flush()
    agent.active_version_id = version.id
    db.add(RuleState(id=new_id(), site_id=SITE1_ID, version_id=version.id, armed=True))
    for index, row in enumerate(rows):
        db.add(
            Sample(
                site_id=SITE1_ID,
                signal_id=signal.id,
                event_id=f"{signal.id[:8]}-{index}",
                observed_at=row["observedAt"],
                value=Decimal(str(row["value"])),
                quality=row["quality"],
            )
        )
    db.commit()
    run_once(db)
    return int(
        db.scalar(select(func.count()).select_from(Incident).where(Incident.signal_id == signal.id)) or 0
    )


def test_compiler_rejects_transforms_the_worker_would_ignore():
    signal = type("S", (), {"id": "sig", "code": "S", "unit": "mm/s"})()
    limit = type("L", (), {"id": "lim", "signal_id": "sig", "revision": 1, "value": Decimal("7.5")})()
    binding = type("B", (), {"id": "bind", "revision": 2})()
    base = [
        {"id": "src", "kind": "signal_source", "signalId": "sig", "bindingId": "bind"},
        {"id": "good", "kind": "quality_gate"},
        {"id": "high", "kind": "sustained_above", "limitRef": "lim", "durationS": 300},
        {"id": "incident", "kind": "incident"},
        {"id": "ticket", "kind": "mock_erp"},
    ]
    edges = [
        {"from": "src", "to": "good"},
        {"from": "good", "to": "high"},
        {"from": "high", "to": "incident"},
        {"from": "incident", "to": "ticket"},
    ]
    ok = compile_body(
        {"nodes": base + [{"id": "trend", "kind": "linear_trend", "windowS": 300}], "edges": edges + [{"from": "good", "to": "trend"}], "contentDigest": "abc"},
        signals={"sig": signal},
        limits={"lim": limit},
        bindings={"sig": binding},
        demo=True,
    )
    assert ok["acceptable"] is True
    assert ok["targets"][0]["executes"] == "worker.excursion"
    assert ok["deferred"][0]["executes"] is None
    assert ok["demoReference"] is True

    mode = compile_body(
        {
            "nodes": base[:2] + [{"id": "mode", "kind": "mode_selector"}, *base[2:]],
            "edges": [
                {"from": "src", "to": "good"},
                {"from": "good", "to": "mode"},
                {"from": "mode", "to": "high"},
                {"from": "high", "to": "incident"},
                {"from": "incident", "to": "ticket"},
            ],
        },
        signals={"sig": signal},
        limits={"lim": limit},
        bindings={"sig": binding},
        demo=False,
    )
    assert mode["acceptable"] is False
    assert any(item["code"] in ("ignored_transform", "unsupported_order") for item in mode["errors"])

    gapped = [dict(node) for node in base]
    gapped[2] = {**gapped[2], "gapS": 30}
    gap = compile_body(
        {"nodes": gapped, "edges": edges},
        signals={"sig": signal},
        limits={"lim": limit},
        bindings={"sig": binding},
        demo=False,
    )
    assert gap["acceptable"] is False
    assert any(item["code"] == "gap_semantics" for item in gap["errors"])

    twin = compile_body(
        {"nodes": base + [{"id": "high2", "kind": "sustained_above", "durationS": 300, "limitRef": "lim"}], "edges": edges},
        signals={"sig": signal},
        limits={"lim": limit},
        bindings={"sig": binding},
        demo=False,
    )
    assert twin["acceptable"] is False


def test_review_activation_rollback_and_replay_isolation(client, monkeypatch):
    http, factory = client
    paths = http.get("/openapi.json").json()["paths"]
    assert "post" in paths["/v1/ops/pipelines/{pipeline_id}/revisions/{revision}/replay"]
    assert "get" in paths["/v1/ops/replays/{replay_id}"]
    assert "post" in paths["/v1/ops/pipelines/{pipeline_id}/revisions/{revision}/approve"]
    assert paths["/v1/ops/pipelines/{pipeline_id}/revisions/{revision}/replay"]["post"]
    _confirm(http, factory)
    press = _press(http)
    original = http.get(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{press['revision']}",
        headers=_auth("meena", "read-act"),
    )
    assert original.status_code == 200, original.text
    body = original.json()
    signal_id = next(node["signalId"] for node in body["nodes"] if node["kind"] == "signal_source")
    reviewed = http.post(
        "/v1/ops/limit-reviews",
        headers=_auth("ravi", "lim-1"),
        json={"signalId": signal_id, "value": "8.0", "unit": "mm/s", "citation": "Demo sheet REV-8, not a plant limit", "durationS": 300},
    )
    assert reviewed.status_code == 201, reviewed.text
    assert reviewed.json()["demoReference"] is True
    assert "not a plant limit" in reviewed.json()["notice"]
    self_limit = http.post(
        f"/v1/ops/limit-reviews/{reviewed.json()['limitReviewId']}/decision",
        headers=_auth("ravi", "lim-self"),
        json={"decision": "approve", "reason": "I wrote it"},
    )
    assert self_limit.status_code == 403
    decided = http.post(
        f"/v1/ops/limit-reviews/{reviewed.json()['limitReviewId']}/decision",
        headers=_auth("shift-lead-a", "lim-ok"),
        json={"decision": "approve", "reason": "Demo reference accepted for this line"},
    )
    assert decided.status_code == 200, decided.text
    limit_id = decided.json()["limitId"]
    nodes = [
        {"id": "src", "kind": "signal_source", "signalId": signal_id, "unit": "mm/s"},
        {"id": "good", "kind": "quality_gate"},
        {"id": "high", "kind": "sustained_above", "limitRef": limit_id, "durationS": 300},
        {"id": "incident", "kind": "incident"},
        {"id": "ticket", "kind": "mock_erp"},
        {"id": "trend", "kind": "linear_trend", "windowS": 300},
    ]
    edges = [
        {"from": "src", "to": "good"},
        {"from": "good", "to": "high"},
        {"from": "high", "to": "incident"},
        {"from": "incident", "to": "ticket"},
        {"from": "good", "to": "trend"},
    ]
    saved = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions",
        headers=_auth("ravi", "save-act"),
        json={"expectedRevision": body["headRevision"], "baseRevision": body["revision"], "nodes": nodes, "edges": edges},
    )
    assert saved.status_code == 200, saved.text
    revision = saved.json()["revision"]
    digest = saved.json()["contentDigest"]
    stale = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{body['revision']}/approve",
        headers=_auth("shift-lead-b", "old-rev"),
        json={"expectedRevision": body["revision"], "expectedCas": 0, "replayId": "missing", "reason": "too old", "confirmDownstream": True},
    )
    assert stale.status_code == 409

    fixture = [
        {"observedAt": "2026-04-02T08:00:00Z", "value": "9.0", "quality": "good"},
        {"observedAt": "2026-04-02T08:05:00Z", "value": "9.0", "quality": "good"},
    ]
    with factory() as db:
        before = {
            "incidents": db.scalar(select(func.count()).select_from(Incident)),
            "outbox": db.scalar(select(func.count()).select_from(Outbox)),
            "samples": db.scalar(select(func.count()).select_from(Sample)),
            "rules": db.scalar(select(func.count()).select_from(RuleState)),
        }
    replayed = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{revision}/replay",
        headers=_auth("ravi", "replay-1"),
        json={"source": "fixture", "samples": fixture, "limitReviewId": reviewed.json()["limitReviewId"]},
    )
    assert replayed.status_code == 200, replayed.text
    replay_body = replayed.json()
    assert replay_body["liveMutations"] is False
    assert "Labeled fixture" in replay_body["inputLabel"]
    assert replay_body["wouldOpen"] == []
    assert "does not prove" in replay_body["notice"]
    assert replay_body["timeline"]
    fetched = http.get(f"/v1/ops/replays/{replay_body['replayId']}", headers=_auth("meena", "replay-get"))
    assert fetched.status_code == 200
    assert fetched.json()["samplesRead"] == 2
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Incident)) == before["incidents"]
        assert db.scalar(select(func.count()).select_from(Outbox)) == before["outbox"]
        assert db.scalar(select(func.count()).select_from(Sample)) == before["samples"]
        assert db.scalar(select(func.count()).select_from(RuleState)) == before["rules"]

    submitted = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{revision}/submit",
        headers=_auth("ravi", "submit-1"),
        json={"expectedRevision": revision, "replayId": replay_body["replayId"], "reason": "Ready for a supervisor"},
    )
    assert submitted.status_code == 200, submitted.text
    self_approve = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{revision}/approve",
        headers=_auth("ravi", "self-ap"),
        json={
            "expectedRevision": revision,
            "expectedCas": 0,
            "replayId": replay_body["replayId"],
            "reason": "Approving my own draft",
            "confirmDownstream": True,
        },
    )
    assert self_approve.status_code == 403

    with factory() as db:
        leads = list(db.scalars(select(Membership).where(Membership.site_id == SITE1_ID, Membership.line_id == LINE1_ID, Membership.role == "supervisor")))
        target = next(item for item in leads if item.user_id != USER_LEAD_A_ID)
        target.role = "operator"
        db.commit()
        target_id = target.user_id
    lost = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{revision}/approve",
        headers=_auth("shift-lead-b", "lost-role"),
        json={
            "expectedRevision": revision,
            "expectedCas": 0,
            "replayId": replay_body["replayId"],
            "reason": "Role was removed",
            "confirmDownstream": True,
        },
    )
    assert lost.status_code == 403
    with factory() as db:
        restored = db.scalar(select(Membership).where(Membership.user_id == target_id, Membership.site_id == SITE1_ID))
        restored.role = "supervisor"
        binding = db.scalar(select(SignalBinding).where(SignalBinding.signal_id == signal_id, SignalBinding.status == "active"))
        binding.revision = binding.revision + 1
        db.commit()
        binding_id = binding.id
    changed = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{revision}/approve",
        headers=_auth("shift-lead-b", "stale-bind"),
        json={
            "expectedRevision": revision,
            "expectedCas": 0,
            "replayId": replay_body["replayId"],
            "reason": "Binding moved",
            "confirmDownstream": True,
        },
    )
    assert changed.status_code == 409
    with factory() as db:
        binding = db.get(SignalBinding, binding_id)
        binding.revision = binding.revision - 1
        db.commit()

    unconfirmed = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{revision}/approve",
        headers=_auth("shift-lead-b", "no-confirm"),
        json={
            "expectedRevision": revision,
            "expectedCas": 0,
            "replayId": replay_body["replayId"],
            "reason": "Missing confirmation",
            "confirmDownstream": False,
        },
    )
    assert unconfirmed.status_code == 422

    calls = {"n": 0}
    real = _persist_activation

    def boom(*args, **kwargs):
        calls["n"] += 1
        real(*args, **kwargs)
        raise V1Error(409, "conflict", "fail closed")

    monkeypatch.setattr("app.v1.ops.activation._persist_activation", boom)
    failed = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{revision}/approve",
        headers=_auth("shift-lead-b", "boom"),
        json={
            "expectedRevision": revision,
            "expectedCas": 0,
            "replayId": replay_body["replayId"],
            "reason": "This attempt must roll back",
            "confirmDownstream": True,
        },
    )
    assert failed.status_code == 409
    assert failed.json()["message"] == "fail closed"
    monkeypatch.undo()
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(OpsDeployment)) == 0
        assert db.scalar(select(func.count()).select_from(Version).where(Version.author_id != USER_LEAD_A_ID or Version.duration_s == 300))
        pipeline_cas = http.get(f"/v1/ops/pipelines/{press['pipelineId']}/activation", headers=_auth("meena", "cas-0"))
    assert pipeline_cas.json()["activationCas"] == 0

    approved = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{revision}/approve",
        headers=_auth("shift-lead-b", "approve-1"),
        json={
            "expectedRevision": revision,
            "expectedCas": 0,
            "replayId": replay_body["replayId"],
            "reason": "Independent approval of this digest",
            "confirmDownstream": True,
        },
    )
    assert approved.status_code == 200, approved.text
    deployment = approved.json()
    assert deployment["downstreamConfirmed"] is True
    assert deployment["summary"]["machineWrite"] is False
    assert "mock" in deployment["summary"]["mockErp"].lower()
    assert deployment["evaluation"]["highSince"] is None
    again = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{revision}/approve",
        headers=_auth("shift-lead-b", "approve-1"),
        json={
            "expectedRevision": revision,
            "expectedCas": 0,
            "replayId": replay_body["replayId"],
            "reason": "Independent approval of this digest",
            "confirmDownstream": True,
        },
    )
    assert again.status_code == 200
    assert again.json()["deploymentId"] == deployment["deploymentId"]
    second = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{revision}/approve",
        headers=_auth("shift-lead-b", "approve-2"),
        json={
            "expectedRevision": revision,
            "expectedCas": 0,
            "replayId": replay_body["replayId"],
            "reason": "Second approval must not activate",
            "confirmDownstream": True,
        },
    )
    assert second.status_code == 409
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(Version).where(Version.limit_id == limit_id)) == 1
        assert saved.json()["contentDigest"] == digest

    trace = http.get(f"/v1/ops/deployments/{deployment['deploymentId']}", headers=_auth("meena", "trace"))
    assert trace.status_code == 200
    assert trace.json()["revision"] == revision
    assert trace.json()["versionId"] == deployment["versionId"]
    assert trace.json()["incidents"] == []

    watermark = datetime.fromisoformat(deployment["watermarkAt"].replace("Z", "+00:00"))
    with factory() as db:
        for index, at in enumerate([watermark - timedelta(seconds=400), watermark - timedelta(seconds=100)]):
            db.add(
                Sample(
                    site_id=SITE1_ID,
                    signal_id=signal_id,
                    event_id=f"old-{index}",
                    observed_at=at,
                    value=Decimal("12"),
                    quality="good",
                )
            )
        db.commit()
        assert run_once(db) == 0
        assert db.scalar(select(func.count()).select_from(Incident).where(Incident.signal_id == signal_id)) == 0
        start = watermark + timedelta(seconds=10)
        at = start
        step = 0
        while at <= start + timedelta(seconds=300):
            db.add(
                Sample(
                    site_id=SITE1_ID,
                    signal_id=signal_id,
                    event_id=f"new-{step}",
                    observed_at=at,
                    value=Decimal("12"),
                    quality="good",
                )
            )
            step += 1
            at += timedelta(seconds=10)
        db.commit()
        assert run_once(db) == 1
        incident = db.scalar(select(Incident).where(Incident.signal_id == signal_id))
        assert incident.version_id == deployment["versionId"]
        assert incident.state == "open"
        owner = incident.owner_id
        outbox = db.scalar(select(func.count()).select_from(Outbox))

    state = http.get(f"/v1/ops/pipelines/{press['pipelineId']}/activation", headers=_auth("meena", "cas-now"))
    rolled = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/rollback",
        headers=_auth("shift-lead-b", "roll-1"),
        json={"expectedCas": state.json()["activationCas"], "deploymentId": deployment["deploymentId"], "confirm": True},
    )
    assert rolled.status_code == 200, rolled.text
    assert rolled.json()["deploymentId"] != deployment["deploymentId"]
    assert rolled.json()["versionId"] == deployment["versionId"]
    assert rolled.json()["incidents"][0]["state"] == "open"
    with factory() as db:
        incident = db.scalar(select(Incident).where(Incident.signal_id == signal_id))
        assert incident.state == "open"
        assert incident.owner_id == owner
        assert db.scalar(select(func.count()).select_from(Outbox)) == outbox
        stored = db.scalar(
            select(func.count()).select_from(Incident).where(Incident.signal_id == signal_id)
        )
        assert run_once(db) == 0
        assert db.scalar(select(func.count()).select_from(Incident).where(Incident.signal_id == signal_id)) == stored
        row = http.get(
            f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{revision}",
            headers=_auth("meena", "digest-still"),
        )
        assert row.json()["contentDigest"] == digest

    fresh = http.get(f"/v1/ops/pipelines/{press['pipelineId']}/activation", headers=_auth("meena", "cas-dis"))
    no_disable = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/disable",
        headers=_auth("shift-lead-b", "dis-1"),
        json={"expectedCas": fresh.json()["activationCas"], "confirm": False},
    )
    assert no_disable.status_code == 422
    disabled = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/disable",
        headers=_auth("shift-lead-b", "dis-2"),
        json={"expectedCas": fresh.json()["activationCas"], "confirm": True},
    )
    assert disabled.status_code == 200, disabled.text
    assert disabled.json()["status"] == "disabled"
    with factory() as db:
        version = db.get(Version, deployment["versionId"])
        assert version.status == "paused"
        incident = db.scalar(select(Incident).where(Incident.signal_id == signal_id))
        incident.state = "closed"
        incident.closed_at = as_utc(incident.opened_at)
        later = as_utc(datetime.fromisoformat(rolled.json()["watermarkAt"].replace("Z", "+00:00"))) + timedelta(seconds=20)
        at = later
        step = 0
        while at <= later + timedelta(seconds=300):
            db.add(
                Sample(
                    site_id=SITE1_ID,
                    signal_id=signal_id,
                    event_id=f"after-disable-{step}",
                    observed_at=at,
                    value=Decimal("12"),
                    quality="good",
                )
            )
            step += 1
            at += timedelta(seconds=10)
        db.commit()
        assert run_once(db) == 0
        assert db.scalar(select(func.count()).select_from(Incident).where(Incident.signal_id == signal_id, Incident.state != "closed")) == 0
