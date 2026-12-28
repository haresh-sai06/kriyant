"""Phase 08 editor: drafts stay immutable and monitoring stays untouched."""

import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.main import app
from app.v1.ops.models import Pipeline, PipelineRevision
from app.v1.store import Incident, RuleState, Sample, get_v1_db, bootstrap, create_v1_engine, seed_demo, session_factory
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
    return {"Authorization": f"Bearer {subject}", "Idempotency-Key": key, "Content-Type": "application/json"}


def _confirm(http, factory):
    from app.v1.ops.models import DiscoveryRun

    created = http.post(
        "/v1/ops/connections",
        headers=_auth("shift-lead-a", "c-edit"),
        json={"name": "edit-press", "kind": "simulator", "lineId": "L1", "industryHint": "automotive", "transportState": "unknown"},
    )
    assert created.status_code == 201, created.text
    connection_id = created.json()["connectionId"]
    assert http.post(f"/v1/ops/connections/{connection_id}/test", headers=_auth("shift-lead-a", "t-edit"), json={}).status_code == 200
    assert http.post(f"/v1/ops/connections/{connection_id}/discover", headers=_auth("shift-lead-a", "d-edit"), json={}).status_code == 200
    with factory() as db:
        jobs.process_available(db, "worker-edit", max_jobs=8)
        run = db.scalar(select(DiscoveryRun).where(DiscoveryRun.connection_id == connection_id))
        assert run is not None
        run_id = run.id
    confirmed = http.post(
        f"/v1/ops/discoveries/{run_id}/confirm",
        headers=_auth("shift-lead-a", "ok-edit"),
        json={"confirmExact": True, "productionConnectionConfirmed": False},
    )
    assert confirmed.status_code == 200, confirmed.text
    with factory() as db:
        jobs.process_available(db, "worker-plan", max_jobs=40)
    return connection_id


def _press(http):
    listed = http.get("/v1/ops/pipelines", headers=_auth("shift-lead-a", "list-edit"))
    assert listed.status_code == 200, listed.text
    return next(item for item in listed.json()["items"] if "PRS-1" in (item["assetCode"] or ""))


def _counts(factory):
    with factory() as db:
        return {
            "incidents": db.scalar(select(func.count()).select_from(Incident)),
            "samples": db.scalar(select(func.count()).select_from(Sample)),
            "rules": db.scalar(select(func.count()).select_from(RuleState)),
            "activated": [row.activated_revision for row in db.scalars(select(Pipeline))],
        }


def test_edit_reload_conflict_reject_and_leave_monitoring(client):
    http, factory = client
    paths = http.get("/openapi.json").json()["paths"]
    assert "post" in paths["/v1/ops/pipelines/{pipeline_id}/revisions"]
    assert "post" in paths["/v1/ops/pipelines/{pipeline_id}/revisions/{revision}/reject"]
    assert "get" in paths["/v1/ops/analyses"]
    _confirm(http, factory)
    before = _counts(factory)
    press = _press(http)
    original = http.get(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{press['revision']}",
        headers=_auth("meena", "read-edit"),
    )
    assert original.status_code == 200, original.text
    body = original.json()
    assert body["demo"] is True
    assert body["deployable"] is False
    assert body["execution"] == "none"
    assert all(step["runs"] is False for step in body["executionPreview"])
    assert "incident" in body["summary"] or "does not open an incident" in body["summary"]
    denied = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions",
        headers=_auth("meena", "op-edit"),
        json={"expectedRevision": body["headRevision"], "baseRevision": body["revision"], "nodes": body["nodes"], "edges": body["edges"]},
    )
    assert denied.status_code == 403

    nodes = [dict(node) for node in body["nodes"]]
    trend = next(node for node in nodes if node["kind"] == "linear_trend")
    trend["windowS"] = 600
    saved = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions",
        headers=_auth("ravi", "save-1"),
        json={
            "expectedRevision": body["headRevision"],
            "baseRevision": body["revision"],
            "nodes": nodes,
            "edges": body["edges"],
        },
    )
    assert saved.status_code == 200, saved.text
    assert saved.json()["revision"] == body["revision"] + 1
    assert saved.json()["activatedRevision"] is None
    assert saved.json()["deployable"] is False
    assert any(node.get("windowS") == 600 for node in saved.json()["nodes"])
    reloaded = http.get(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{saved.json()['revision']}",
        headers=_auth("meena", "reload"),
    )
    assert reloaded.status_code == 200
    assert any(node.get("windowS") == 600 for node in reloaded.json()["nodes"])
    compared = http.get(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{saved.json()['revision']}?compare={body['revision']}",
        headers=_auth("meena", "compare"),
    )
    assert compared.status_code == 200
    assert any(item.get("field") == "windowS" for item in compared.json()["compare"])

    stale = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions",
        headers=_auth("shift-lead-a", "stale"),
        json={
            "expectedRevision": body["headRevision"],
            "baseRevision": body["revision"],
            "nodes": body["nodes"],
            "edges": body["edges"],
        },
    )
    assert stale.status_code == 409
    assert stale.json()["code"] == "stale_revision"
    assert stale.json()["details"]["headRevision"] == saved.json()["revision"]

    extra = [dict(node) for node in body["nodes"]]
    extra.append({"id": "note2", "kind": "advisory", "input": "vibMode", "text": "Request more data before treating this as a limit."})
    extra_edges = list(body["edges"]) + [{"from": "vibMode", "to": "note2"}]
    reapplied = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions",
        headers=_auth("shift-lead-a", "reapply"),
        json={
            "expectedRevision": body["headRevision"],
            "baseRevision": body["revision"],
            "reapply": True,
            "nodes": extra,
            "edges": extra_edges,
        },
    )
    assert reapplied.status_code == 200, reapplied.text
    kinds = [node["kind"] for node in reapplied.json()["nodes"]]
    assert "advisory" in kinds
    assert any(node.get("windowS") == 600 for node in reapplied.json()["nodes"])

    clash_nodes = [dict(node) for node in body["nodes"]]
    clash_trend = next(node for node in clash_nodes if node["kind"] == "linear_trend")
    clash_trend["windowS"] = 120
    clash = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions",
        headers=_auth("shift-lead-a", "clash"),
        json={
            "expectedRevision": body["headRevision"],
            "baseRevision": body["revision"],
            "reapply": True,
            "nodes": clash_nodes,
            "edges": body["edges"],
        },
    )
    assert clash.status_code == 409
    assert clash.json()["code"] == "conflict"

    cycled = list(body["edges"]) + [{"from": "vibMode", "to": "vibGood"}]
    cycle = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions",
        headers=_auth("ravi", "cycle"),
        json={
            "expectedRevision": reapplied.json()["headRevision"],
            "baseRevision": reapplied.json()["revision"],
            "nodes": reapplied.json()["nodes"],
            "edges": cycled,
        },
    )
    assert cycle.status_code == 422
    assert cycle.json()["details"]["fieldErrors"][0]["code"] == "cycle"

    rejected = http.post(
        f"/v1/ops/pipelines/{press['pipelineId']}/revisions/{reapplied.json()['revision']}/reject",
        headers=_auth("shift-lead-a", "reject"),
        json={"expectedRevision": reapplied.json()["headRevision"], "reason": "The trend window was not reviewed."},
    )
    assert rejected.status_code == 200, rejected.text
    assert rejected.json()["status"] == "rejected"
    assert rejected.json()["recordKind"] == "rejected"
    assert rejected.json()["activatedRevision"] is None

    after = _counts(factory)
    assert after["incidents"] == before["incidents"]
    assert after["samples"] == before["samples"]
    assert after["rules"] == before["rules"]
    assert after["activated"] == before["activated"]
    assert all(value is None for value in after["activated"])

    with factory() as db:
        stored = db.scalar(
            select(PipelineRevision).where(
                PipelineRevision.pipeline_id == press["pipelineId"],
                PipelineRevision.revision == body["revision"],
            )
        )
        assert stored is not None
        assert any(node.get("kind") == "linear_trend" and node.get("windowS") != 600 for node in stored.body_json["nodes"])

    fleet = http.get("/v1/ops/analyses", headers=_auth("meena", "fleet"))
    assert fleet.status_code == 200
    assert fleet.json()["items"]
    assert all(item["recordKind"] == "analysis" for item in fleet.json()["items"])
    filtered = http.get(f"/v1/ops/pipelines?status=rejected", headers=_auth("meena", "filt"))
    assert filtered.status_code == 200
    assert any(item["pipelineId"] == press["pipelineId"] for item in filtered.json()["items"])
