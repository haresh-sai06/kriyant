from datetime import datetime, timezone

import pytest

from app.import_log import import_log
from app.routes.workspace import SIGNALS


def register(client, code, metric, source):
    return client.post("/api/workspace/machine", json={
        "id": code, "name": "Pump", "site": "South", "line": "Cooling",
        "industry": "Food", "metric": metric, "source": source, "limit": 1.1,
    })


@pytest.mark.parametrize("metric", SIGNALS)
def test_asset_log(client, tmp_path, metric):
    assert register(client, "P1", metric, "gateway").status_code == 201
    assert register(client, "P1", metric, "gateway").status_code == 409
    assert register(client, "P2", metric, "simulation").status_code == 201
    assert client.post("/api/simulator/telemetry", json={
        "machine_id": "P1", "scenario": "brief_spike"}).status_code == 409
    path = tmp_path / "readings.csv"
    unit = SIGNALS[metric][1]
    path.write_text("machine_id,event_id,sensor_id,metric,unit,value,recorded_at\n"
                    f"P1,evt1,tag1,{metric},{unit},1.5,{datetime.now(timezone.utc).isoformat()}\n")
    assert import_log(client, path, "P1") == {"accepted": 1, "duplicates": 0}
    assert import_log(client, path, "P1") == {"accepted": 0, "duplicates": 1}
    with pytest.raises(ValueError):
        import_log(client, path, "P2")
    rows = {a["id"]: a for a in client.get("/api/workspace/fleet").json()}
    assert rows["P1"]["latest"]["metric"] == metric
    assert rows["P2"]["latest"] is None
    assert client.get("/api/workspace?machine_id=P2").json()["jobs"] == []
    assert client.post("/api/twins/P1/machine/samples", json={
        "event_id": "evt2", "sensor_id": "tag1", "metric": metric, "unit": "bad",
        "value": 5, "recorded_at": datetime.now(timezone.utc).isoformat(),
    }).status_code == 422
    result = client.post("/api/agent/instructions", json={
        "machine_id": "P2", "raw_transcript": f"{SIGNALS[metric][0]} above 1.1 {unit} for 5 minutes notify maintenance",
        "language_code": "en-IN",
    }).json()
    assert result["status"] == "replayed", result
