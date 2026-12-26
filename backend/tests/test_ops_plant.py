"""Phase 06 topology revisions and monitor precedence."""

from sqlalchemy import func, select

from app.v1.ops.health import SAMPLE_CLASSES, derive_health, monitor_for
from app.v1.store import LINE1_ID, LINE2_ID, SITE1_ID, Asset, Sample, new_id, utcnow
from tests.test_ops_foundations import _auth, factory, v1_client

assert factory and v1_client


def test_every_health_combination():
    seen = 0
    for configured in (False, True):
        for incident in (False, True):
            for sample in sorted(SAMPLE_CLASSES):
                for advisory in (False, True):
                    for transport in (False, True):
                        seen += 1
                        body = derive_health(
                            configured=configured,
                            incident_open=incident,
                            sample=sample,
                            advisory=advisory,
                            transport_down=transport,
                        )
                        if incident:
                            assert body["primary"] == "incident"
                            assert body["stale"] is (sample == "stale")
                        elif not configured:
                            assert body["primary"] == "observing"
                            assert body["stale"] is False
                        elif sample != "fresh" or transport:
                            assert body["primary"] == "unknown"
                            assert body["stale"] is (sample == "stale")
                        elif advisory:
                            assert body["primary"] == "warning"
                            assert body["stale"] is False
                        else:
                            assert body["primary"] == "normal"
                            assert body["stale"] is False
                        assert body["primary"] != "normal" or (
                            configured and not incident and sample == "fresh" and not advisory and not transport
                        )
    assert seen == 2 * 2 * 4 * 2 * 2


def test_uncertain_and_pending_are_warnings_only_with_fresh_evidence():
    warning = monitor_for(
        [{"status": "uncertain", "source": {"transport": "reachable"}}],
        incident_open=False,
        pending_excursion=False,
    )
    assert warning["primary"] == "warning"
    pending = monitor_for(
        [{"status": "good", "source": {"transport": "reachable"}}],
        incident_open=False,
        pending_excursion=True,
    )
    assert pending["primary"] == "warning"
    assert pending["pendingExcursion"] is True
    outage = monitor_for(
        [{"status": "good", "source": {"transport": "offline"}}],
        incident_open=True,
        pending_excursion=True,
    )
    assert outage["primary"] == "incident"
    assert outage["label"] == "Incident"
    quiet = monitor_for([], incident_open=False, pending_excursion=False)
    assert quiet["primary"] == "observing"
    missing = monitor_for([{"status": "missing", "source": None}], incident_open=False, pending_excursion=False)
    assert missing["primary"] == "unknown"


def test_topology_is_versioned_and_separate_from_samples(v1_client):
    http, local = v1_client
    with local() as db:
        before = db.scalar(select(func.count()).select_from(Sample))
        db.add(Asset(id=new_id(), site_id=SITE1_ID, line_id=LINE1_ID, code="M12C", state="nominal", created_at=utcnow()))
        db.commit()
    denied = http.patch(
        "/v1/ops/topology",
        headers=_auth("meena", key="place-denied"),
        json={"expectedRevision": 0, "placements": [{"assetId": "M12", "x": 10, "y": 20}]},
    )
    assert denied.status_code == 403
    other = http.get("/v1/ops/topology", headers=_auth("meena"), params={"lineId": LINE2_ID})
    assert other.status_code in (403, 404)
    first = http.get("/v1/ops/topology", headers=_auth("meena"))
    assert first.status_code == 200
    body = first.json()
    assert body["suggested"] is False
    assert body["structuralRevision"] == 0
    assert body["edges"] == []
    assert any(node["code"] == "M12" for node in body["nodes"])
    assert "M12" in {node["code"] for node in body["nodes"] if node["assetId"] in body["unlinkedAssetIds"]} or body["unlinkedAssetIds"]
    stale = http.patch(
        "/v1/ops/topology",
        headers=_auth("ravi", key="place-stale"),
        json={"expectedRevision": 4, "placements": [{"assetId": "M12", "x": 1, "y": 2}]},
    )
    assert stale.status_code == 409
    assert stale.json()["code"] == "stale_revision"
    placed = http.patch(
        "/v1/ops/topology",
        headers=_auth("ravi", key="place-1"),
        json={"expectedRevision": 0, "placements": [{"assetId": "M12", "x": 48, "y": 64}]},
    )
    assert placed.status_code == 200
    assert placed.json()["structuralRevision"] == 1
    again = http.get("/v1/ops/topology", headers=_auth("meena"))
    assert again.status_code == 200
    saved = again.json()["placements"]
    assert saved == [{"assetId": placed.json()["placements"][0]["assetId"], "x": 48.0, "y": 64.0}]
    edge = http.post(
        "/v1/ops/topology-edges",
        headers=_auth("ravi", key="edge-plant"),
        json={"fromAssetId": "M12", "toAssetId": "M12C", "relation": "feeds", "expectedRevision": 0},
    )
    assert edge.status_code == 201
    assert edge.json()["structuralRevision"] == 2
    listed = http.get("/v1/ops/topology", headers=_auth("meena"))
    assert listed.status_code == 200
    assert len(listed.json()["edges"]) == 1
    assert listed.json()["edges"][0]["relation"] == "feeds"
    assert listed.json()["structuralRevision"] == 2
    assert listed.json()["placements"] == []
    with local() as db:
        assert db.scalar(select(func.count()).select_from(Sample)) == before
    snap = http.get("/v1/ops/snapshot", headers=_auth("meena"))
    assert snap.status_code == 200
    for asset in snap.json()["assets"]:
        monitor = asset["monitor"]
        if monitor["primary"] == "normal":
            assert any(signal["status"] == "good" for signal in asset["signals"])
        assert monitor["primary"] in {"incident", "observing", "unknown", "warning", "normal"}
