"""Authenticated Studio → worker → operations regression, isolated from local data."""
import os
from pathlib import Path
import subprocess
import sys


def test_signed_in_pipeline(tmp_path):
    root = Path(__file__).resolve().parents[2]
    env = dict(os.environ, PYTHONPATH=os.pathsep.join([str(root), str(root / "backend")]),
               DEMO_MOCK_AI="true", SARVAM_API_KEY="", MOCK_ERP_URL="", INITIAL_ACCOUNTS="",
               KRIYANT_LOCAL_OPEN="0", EMBEDDED_WORKER="false",
               DATABASE_URL="sqlite:///" + (tmp_path / "studio.db").as_posix(),
               V1_DATABASE_URL="sqlite:///" + (tmp_path / "ops.db").as_posix(),
               KRIYANT_SUBJECTS='{"a@test":"shift-lead-a","b@test":"shift-lead-b","r@test":"ravi","m@test":"meena","s@test":"site2-user"}')
    subprocess.run([sys.executable, __file__], env=env, check=True, timeout=120)


def run():
    from datetime import datetime, timezone
    from secrets import token_urlsafe
    from fastapi.testclient import TestClient
    from app.main import app
    from app.provision import provision
    from app.database import SessionLocal
    from app.queue import process_one_job
    from app.v1.store import init_v1
    from worker.main import run_once

    def login(name, role):
        password = token_urlsafe(16)
        email = name + "@test"
        provision(email, name, role, password)
        c = TestClient(app)
        assert c.post("/api/auth/login", json=dict(email=email, password=password)).is_success
        return c

    def send(client, path, **data):
        return client.post(path, json=data, headers={"Idempotency-Key": token_urlsafe(16)})

    with TestClient(app) as anonymous:
        assert anonymous.get("/v1/incidents", headers={"X-Demo-User": "ravi"}).status_code == 401
        lead, incoming = login("a", "supervisor"), login("b", "supervisor")
        operator, tech = login("m", "operator"), login("r", "technician")
        remote = login("s", "supervisor")
        assert remote.get("/api/workspace?machine_id=M-12").status_code == 404
        lesson = "/api/twins/M-12/experience"
        record = send(tech, lesson, title="Bearing QA", summary="Look for scoring.", consent_granted=True).json()
        path = lesson + "/" + record["id"]
        assert send(lead, path + "/review", role="supervisor").is_success
        rule = send(lead, "/api/agent/instructions", language_code="en-IN", machine_id="M-12",
                    raw_transcript="Vibration above 7.5 mm/s for 5 minutes notify maintenance and create ERP ticket").json()
        assert rule["status"] == "replayed"
        base = "/api/rules/" + str(rule["id"])
        assert send(lead, base + "/approval").status_code == 403
        assert send(operator, base + "/approval").status_code == 403
        assert send(incoming, base + "/approval").is_success
        for scenario, expected in [("brief_spike", 0), ("data_gap_reset", 0),
                                   ("sustained_breach", 1), ("recovery_repeat", 1)]:
            assert send(operator, "/api/simulator/telemetry", scenario=scenario).is_success
            with SessionLocal() as db:
                process_one_job(db)
            with init_v1()() as ledger:
                run_once(ledger)
            items = operator.get("/v1/incidents").json()["items"]
            assert len(items) == expected
        incident = items[0]
        assert incident["alertId"] and incident["ticketId"]
        iid = incident["incidentId"]
        detail = "/v1/incidents/" + iid
        assert remote.get(detail).status_code == 404
        assert "Look for scoring" in operator.get(detail).text
        assert operator.get("/api/workspace").json()["incidents"][0]["id"] == iid
        assert send(operator, detail + "/ack", alertId=incident["alertId"]).is_success
        assert operator.get(detail).json()["state"] == "acknowledged"
        frozen = send(lead, "/v1/handovers", shiftEnd=datetime.now(timezone.utc).isoformat()).json()
        assert frozen["incidentIds"] == [iid]
        accept = "/v1/handovers/" + frozen["handoverId"] + "/accept"
        assert send(lead, accept, confirmed=True).status_code == 403
        assert send(incoming, accept, confirmed=True).is_success
        assert send(tech, detail + "/close", findings="Inspected the bearing.").is_success
        assert operator.get("/api/workspace").json()["incidents"][0]["status"] == "closed"
        assert send(incoming, base + "/pause").is_success
        assert send(lead, path + "/retire", role="supervisor").is_success
        assert record["id"] not in operator.get(lesson).text


if __name__ == "__main__":
    run()
