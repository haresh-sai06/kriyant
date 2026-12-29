"""Fresh workspaces with a real host probe and isolated machine telemetry."""

from datetime import timedelta
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.database import Base, get_db
from app.enterprise import live
from app.enterprise.models import utcnow
from app.enterprise.sources import Sample
from app.main import app


@pytest.fixture
def api(tmp_path, monkeypatch):
    monkeypatch.setenv("KRIYANT_LOCAL_OPEN", "1")
    monkeypatch.delenv("RENDER", raising=False)
    engine = create_engine(f"sqlite:///{tmp_path.as_posix()}/workspace.db")
    Base.metadata.create_all(engine)
    sessions = sessionmaker(engine, expire_on_commit=False, autoflush=False)
    monkeypatch.setattr(live, "SessionLocal", sessions)

    def session():
        with sessions() as db:
            yield db

    app.dependency_overrides[get_db] = session
    try:
        yield TestClient(
            app, base_url="http://localhost/v1/enterprise/", client=("127.0.0.1", 50000)
        )
    finally:
        app.dependency_overrides.pop(get_db)
        engine.dispose()


def onboard(api, industry):
    response = api.post(
        "orgs/onboard",
        json={
            "organisation": {"name": industry, "industry": industry},
            "factory": {"name": "Test", "lines": ["Zone"]},
        },
    )
    assert response.status_code == 201, response.text
    api.headers["X-Org-Id"] = response.json()["org_id"]
    return response.json()["lines"][0]


@pytest.mark.parametrize("industry,source", [("it", "host"), ("manufacturing", "sim")])
def test_pipeline(api, monkeypatch, industry, source):
    line = onboard(api, industry)
    if source == "sim":
        row = Sample("pump", "Pump", "load", "%", 10, utcnow())
        monkeypatch.setattr(live, "read", lambda _: {("pump", "load"): row})
    assert api.get("live/workspace").json()["assets"] == []
    found = api.get("live/discover/" + source).json()[0]
    body = dict(line=line, source=source, keys=[found["key"]])
    asset = api.post("live/connect", json=body).json()[0]
    assert api.post("live/connect", json=body).status_code == 409
    signal = found["signals"][0]
    payload = dict(
        asset=asset,
        signal=signal["name"],
        operator="above",
        threshold=-1,
        duration_seconds=2,
    )
    draft = api.post("live/rules", json=payload)
    assert draft.status_code == 201, draft.text
    path = "workflows/" + draft.json()["id"]
    assert api.post(path + "/approve", json={}).status_code == 403
    api.headers["X-Dev-Role"] = "operator"
    assert api.post(path + "/approve", json={}).status_code == 403
    api.headers["X-Dev-Role"] = "supervisor"
    assert api.post(path + "/approve", json={}).is_success
    assert api.post(path + "/activate").is_success
    at = utcnow()
    rows = {}
    monkeypatch.setattr(live, "read", lambda _: rows)
    for t in [0, 1, 2, 2, 3, 4]:
        rows[found["key"], signal["name"]] = Sample(
            found["key"],
            found["label"],
            signal["name"],
            signal["unit"],
            15,
            at + timedelta(seconds=t),
        )
        live.poll_once()
        if t < 2:
            assert not api.get("live/workspace").json()["incidents"]
    snapshot = api.get("live/workspace").json()
    assert len(snapshot["incidents"]) == 1
    assert len(snapshot["chart"]) == 6
    incident = snapshot["incidents"][0]["id"]
    update = "incidents/" + incident
    assert api.patch(update, json={"status": "resolved"}).status_code == 409
    assert api.patch(update, json={"status": "acknowledged"}).is_success
    shifts = {"from_shift": "Outgoing", "to_shift": "Incoming", "summary": "Review"}
    assert api.post("handovers", json=shifts).status_code == 201
    assert api.patch(update, json={"status": "resolved"}).is_success
    handover = api.get("handovers").json()["handovers"][0]
    assert handover["incident_ids"] == [incident]
    assert "(acknowledged)" in handover["open_risks"][0]
    rows.clear()
    live.poll_once()
    assert not api.get("live/workspace").json()["assets"][0]["signals"][0]["fresh"]
    assert api.post("live/pause/" + draft.json()["id"]).is_success
    api.headers["X-Dev-Role"] = "org_admin"
    onboard(api, industry)
    assert not api.get("live/workspace").json()["incidents"]
    assert api.post("live/rules", json=payload).status_code == 404


def test_timer_resets_and_rearms():
    spec = dict(operator="below", threshold=2, duration_seconds=300)
    state = {}
    fires = []
    for t in range(0, 1100, 10):
        if t == 100:
            continue
        value = None if t == 300 else 2 if t == 700 else 1
        state, fired = live.advance(state, spec, t, value)
        if fired:
            fires.append(t)
    assert fires == [610, 1010]


def test_modbus_register_against_standalone_server():
    from machine_simulator.profiles import SimulationEngine
    from machine_simulator.protocols import ModbusTCPServer
    from app.enterprise.sources import read

    engine = SimulationEngine()
    engine.step()
    asset = next(iter(engine.latest_telemetry()["machines"].values()))
    name, signal = next(iter(asset["signals"].items()))
    server = ModbusTCPServer(engine, port=0)
    port = server.start()
    try:
        register = dict(
            unit_id=asset["unit_id"],
            address=signal["register_addr"],
            asset=asset["asset_id"],
            signal=name,
            unit=signal["unit"],
            scale=1 / signal["scale"],
        )
        rows = read(
            dict(kind="modbus_tcp", host="127.0.0.1", port=port, registers=[register])
        )
        assert rows[asset["asset_id"], name].value == pytest.approx(
            signal["register_raw"] / signal["scale"]
        )
    finally:
        server.stop()


def test_prometheus_http_and_stale_data():
    import json
    import threading
    from http.server import HTTPServer, BaseHTTPRequestHandler
    from app.enterprise.sources import read

    ts = utcnow().timestamp()

    class Exporter(BaseHTTPRequestHandler):
        def do_GET(self):
            assert self.path == "/api/v1/query?query=up"
            self.send_response(200)
            self.end_headers()
            self.wfile.write(
                json.dumps(
                    dict(
                        status="success",
                        data=dict(
                            resultType="vector",
                            result=[
                                dict(metric={"instance": "test-node"}, value=[ts, "1"])
                            ],
                        ),
                    )
                ).encode()
            )

    server = HTTPServer(("127.0.0.1", 0), Exporter)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    try:
        spec = dict(
            kind="prometheus",
            url=f"http://127.0.0.1:{server.server_port}/api/v1/query",
            query="up",
            asset_label="instance",
            signal="up",
            unit="",
        )
        assert read(spec)["test-node", "up"].value == 1
        ts -= 30
        with pytest.raises(ValueError, match="No current readings"):
            read(spec)
    finally:
        server.shutdown()
        thread.join()
        server.server_close()


def test_cookie_cannot_select_another_tenant(api, monkeypatch):
    import hashlib
    import time
    from app.models import Account, LoginSession

    monkeypatch.setenv("KRIYANT_LOCAL_OPEN", "0")
    with live.SessionLocal.begin() as db:
        for name in ["alpha", "beta"]:
            db.add(
                Account(email=name, name=name, role="operator", password_hash="unused")
            )
            db.add(
                LoginSession(
                    email=name,
                    digest=hashlib.sha256(name.encode()).hexdigest(),
                    expires=int(time.time()) + 600,
                )
            )
    api.cookies.set("kriyant_session", "alpha")
    onboard(api, "it")
    assert api.get("live/workspace").is_success
    assert len(api.get("orgs").json()["organisations"]) == 1
    api.cookies.set("kriyant_session", "beta")
    assert api.get("live/workspace").status_code == 403
    del api.headers["X-Org-Id"]
    assert not api.get("orgs").json()["organisations"]


def test_native_terminal_requires_account_membership(api, monkeypatch):
    from kriyant_cli import run
    import secrets

    monkeypatch.setenv("KRIYANT_LOCAL_OPEN", "0")
    monkeypatch.setenv("KRIYANT_WORKSTATION", "1")
    credentials = dict(email="ops@example.invalid", password=secrets.token_urlsafe(20))
    assert api.get("session").status_code == 401
    api.base_url = "http://localhost/"
    assert (
        api.post("/api/auth/register", json={**credentials, "name": "Ops"}).status_code
        == 201
    )
    created = api.post(
        "/v1/enterprise/orgs/onboard",
        json={
            "organisation": {"name": "Ops", "industry": "it"},
            "factory": {"name": "Test", "lines": ["QA"]},
        },
    )
    assert created.status_code == 201
    assert api.post("/api/auth/logout").is_success
    assert (
        api.post(
            "/v1/enterprise/terminal/command", json={"command": "doctor"}
        ).status_code
        == 401
    )
    commands = iter(["doctor", "status", "exit"])
    run(
        api,
        credentials["email"],
        credentials["password"],
        None,
        lambda _: next(commands),
    )
    assert api.get("/api/auth/me").status_code == 401


def test_geometry_validation():
    from agent_service.live_geometry import scene

    part = ["Base", "box", "steel", 1, 1, 1, 0, 0.5, 0]
    assert len(scene({"parts": [part, part]})["primitives"]) == 2
    with pytest.raises(ValueError):
        scene({"parts": [part, part[:-1] + [float("nan")]]})
    with pytest.raises(ValueError):
        scene({"parts": [part, ["Label", "script", *part[2:]]]})


@pytest.mark.parametrize("industry,dataset,count", [("manufacturing","food",5), ("it","it",3)])
def test_starter(api, industry, dataset, count):
    result = api.post("orgs/onboard", json={"organisation":{"name":"Test","industry":industry},
        "factory":{"name":"B", "lines":["Z"]}, "starter":dataset})
    assert result.status_code == 201, result.text
    org = result.json()
    api.headers["X-Org-Id"] = org["org_id"]
    ws = api.get("live/workspace").json()
    assert len(ws["assets"]) == count
    assert all(a["mode"]=="simulated" and len(a["signals"])==2 for a in ws["assets"])
    assert len(ws["chart"]) >= 10
    line = org["lines"][0]
    assert api.post("live/starter", json={"line":line,"dataset":dataset}).status_code == 409
    assert api.post("live/starter", json={"line":"other","dataset":dataset}).status_code == 404
    assert api.post("live/starter", json={"line":line,"dataset":"single","name":"Unit 42"}).status_code == 201
    live.poll_once()
    assert len(api.get("live/workspace").json()["assets"]) == count+1
