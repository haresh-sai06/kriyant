from datetime import datetime, timezone

from app.services import agent_service, experience_service, machine_service, process_service


def test_domains_expose_only_their_own_endpoints():
    apps = [agent_service, machine_service, experience_service, process_service]
    route_sets = [set(app.openapi()["paths"]) for app in apps]
    assert "/api/agent/instructions" in route_sets[0]
    assert "/api/simulator/telemetry" in route_sets[1]
    assert "/api/twins/{machine_id}/experience" in route_sets[2]
    assert "/api/handovers" in route_sets[3]
    assert len(set.union(*route_sets)) == sum(map(len, route_sets))


def test_agent_runs_replay_before_approval(client):
    draft = client.post("/api/agent/instructions", json={
        "raw_transcript": "Watch Machine 12 vibration above 7.5 mm/s for 5 minutes and open a ticket."
    })
    assert draft.status_code == 201
    assert draft.json()["replay_passed"] is True
    assert draft.json()["status"] == "replayed"
    assert draft.json()["approved_by"] is None


def test_experience_review_and_search(client):
    endpoint = "/api/twins/M-12/experience"
    lesson = {"title": "Spindle observation", "summary": "Inspect the spindle after startup."}
    assert client.post(endpoint, json={**lesson, "consent_granted": False}).status_code == 422
    client.sign_in("Ravi", "technician")
    draft = client.post(endpoint, json={**lesson, "consent_granted": True})
    assert draft.status_code == 201
    client.sign_in("Meera", "supervisor")
    record_id = draft.json()["id"]
    assert client.post(f"{endpoint}/{record_id}/translate?language=ta-IN").status_code == 404
    review = f"{endpoint}/{record_id}/review"
    assert client.post(review, json={"reviewer": "Meera", "role": "operator"}).status_code == 403
    assert client.post(review, json={"reviewer": "Meera", "role": "supervisor"}).status_code == 200
    saved = client.get(endpoint, params={"q": record_id}).json()
    assert len(saved) == 1
    assert saved[0]["reviewed_by"] == "Meera"
    assert client.post(f"{endpoint}/{record_id}/retire", json={"reviewer": "Meera", "role": "supervisor"}).status_code == 200
    assert client.get(endpoint, params={"q": record_id}).json() == []


def test_machine_ingestion_rejects_wrong_units_and_deduplicates(client):
    endpoint = "/api/twins/M-12/machine/readings"
    sample = {
        "event_id": "machine12-sample1", "sensor_id": "vibration1", "metric": "vibration_mm_s",
        "unit": "mm/s", "value": 8.5, "recorded_at": datetime.now(timezone.utc).isoformat(),
    }
    assert client.post(endpoint, json={**sample, "unit": "rpm"}).status_code == 422
    first = client.post(endpoint, json=sample)
    repeat = client.post(endpoint, json=sample)
    assert first.status_code == repeat.status_code == 202
    assert repeat.json() == {"job_id": first.json()["job_id"], "duplicate": True}
    workspace = client.get("/api/workspace").json()
    assert sum(reading["source"] == "sensor:vibration1" for reading in workspace["readings"]) == 1


def test_gateway_includes_runtime_routes():
    from app.services import gateway
    from fastapi.testclient import TestClient

    paths = gateway.openapi()["paths"]
    assert {"/v1/incidents", "/v1/handovers", "/v1/queues", "/api/workspace/fleet"} <= paths.keys()
    response = TestClient(gateway).options("/v1/incidents", headers={
        "Origin": "http://localhost:3000",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Authorization,X-Demo-User,Idempotency-Key,Content-Type",
    })
    assert response.status_code == 200
