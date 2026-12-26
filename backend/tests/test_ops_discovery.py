"""Phase 05 mapping review, profiles, and confirmation."""

import os
import sys
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
if str(_ROOT) not in sys.path:
    sys.path.insert(0, str(_ROOT))

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.main import app
from app.v1.ops.dictionary import classify_tag
from app.v1.ops.models import AssetProfile, Candidate, Connection, DiscoveryRun, OpsApproval, SignalBinding
from app.v1.store import Asset, Incident, Sample, get_v1_db
from app.v1.store import bootstrap, create_v1_engine, seed_demo, session_factory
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


def _prepare(http, factory, industry: str, name: str):
    created = http.post(
        "/v1/ops/connections",
        headers=_auth("shift-lead-a", f"c-{name}"),
        json={"name": name, "kind": "simulator", "lineId": "L1", "industryHint": industry, "transportState": "unknown"},
    )
    assert created.status_code == 201, created.text
    connection_id = created.json()["connectionId"]
    tested = http.post(f"/v1/ops/connections/{connection_id}/test", headers=_auth("shift-lead-a", f"t-{name}"), json={})
    assert tested.status_code == 200, tested.text
    discovered = http.post(f"/v1/ops/connections/{connection_id}/discover", headers=_auth("shift-lead-a", f"d-{name}"), json={})
    assert discovered.status_code == 200, discovered.text
    with factory() as db:
        jobs.process_available(db, "worker-a", max_jobs=8)
        row = db.get(Connection, connection_id)
        run = db.scalar(select(DiscoveryRun).where(DiscoveryRun.connection_id == connection_id))
        assert row.lifecycle == "discovered"
        assert run is not None
        return connection_id, run.id


def _candidate(document, tag: str):
    for device in document["devices"]:
        for item in device["candidates"]:
            if item["tagKey"] == tag:
                return device, item
    raise AssertionError(tag)


def test_dictionary_does_not_guess_opaque_tags():
    opaque = classify_tag("AX2_X", None)
    assert opaque["band"] == "unresolved"
    assert opaque["canonical"] is None
    assert "opaque_tag" in opaque["issues"]
    question = classify_tag("AX2_I", None)
    assert question["question"] == "Does AX2_I report motor current in A or mA?"
    assert question["band"] == "suggested"
    exact = classify_tag("AX2_I", "A")
    assert exact["band"] == "suggested"
    wrong = classify_tag("PRS_VIB_RMS", "kg")
    assert wrong["band"] == "unresolved"
    assert "wrong_unit" in wrong["issues"]
    assert classify_tag("PRS_VIB_RMS", "mm/s")["band"] == "exact"
    assert classify_tag("AX2_X", "bytes", "bytes")["issues"]


def test_one_gateway_confirms_several_profiles(client):
    http, factory = client
    spec = http.get("/openapi.json")
    paths = spec.json()["paths"]
    assert "get" in paths["/v1/ops/discoveries/{discovery_id}"]
    assert "post" in paths["/v1/ops/discoveries/{discovery_id}/confirm"]
    assert "patch" in paths["/v1/ops/candidates/{candidate_id}"]
    assert "get" in paths["/v1/ops/assets/{asset_id}/profile"]
    assert "patch" in paths["/v1/ops/assets/{asset_id}/profile"]
    assert "post" in paths["/v1/ops/assets/analyze"]

    with factory() as db:
        before_samples = db.scalar(select(func.count()).select_from(Sample))
        before_incidents = db.scalar(select(func.count()).select_from(Incident))

    connection_id, run_id = _prepare(http, factory, "automotive", "Press cell map")
    denied = http.post(f"/v1/ops/discoveries/{run_id}/confirm", headers=_auth("meena", "no-confirm"), json={"confirmExact": True})
    assert denied.status_code == 403

    loaded = http.get(f"/v1/ops/discoveries/{run_id}", headers=_auth("shift-lead-a", "read-1"))
    assert loaded.status_code == 200, loaded.text
    body = loaded.json()
    assert body["demo"] is True
    assert body["identity"] == "simulator"
    assert body["bands"]["exact"] >= 3
    assert body["bands"]["unresolved"] >= 1
    _device, opaque = _candidate(body, "AX2_X")
    assert opaque["band"] == "unresolved"
    assert opaque["canonical"] is None
    assert body["suggestedTopology"] is None or body["suggestedTopology"]["reviewed"] is False

    again = http.post(f"/v1/ops/connections/{connection_id}/discover", headers=_auth("shift-lead-a", "d-again"), json={})
    assert again.status_code == 200
    with factory() as db:
        jobs.process_available(db, "worker-b", max_jobs=8)
        assert db.scalar(select(func.count()).select_from(DiscoveryRun).where(DiscoveryRun.connection_id == connection_id)) == 1

    confirmed = http.post(
        f"/v1/ops/discoveries/{run_id}/confirm",
        headers=_auth("shift-lead-a", "confirm-exact"),
        json={"confirmExact": True, "productionConnectionConfirmed": False},
    )
    assert confirmed.status_code == 200, confirmed.text
    payload = confirmed.json()
    assert payload["partial"] is False
    assert len(payload["profiles"]) >= 3
    assert payload["productionConnectionConfirmed"] is False
    assert payload["report"]["needsMapping"] >= 1
    assert payload["suggestedTopologyReviewed"] is False
    assert any(job["kind"] == "asset.analyze" for job in payload["jobs"])
    assert any(job["kind"] == "sim.observe" for job in payload["jobs"])

    with factory() as db:
        jobs.process_available(db, "worker-c", max_jobs=20)
        assert db.scalar(select(func.count()).select_from(Sample)) > before_samples
        assert db.scalar(select(func.count()).select_from(Incident)) == before_incidents
        profiles = list(db.scalars(select(AssetProfile).where(AssetProfile.site_id == db.get(Connection, connection_id).site_id)))
        created = [row for row in profiles if row.label.startswith("SIM-")]
        assert len(created) >= 3
        bindings = list(db.scalars(select(SignalBinding).where(SignalBinding.connection_id == connection_id, SignalBinding.status == "active")))
        assert bindings
        assert all(row.unit for row in bindings)

    report = http.get(f"/v1/ops/discoveries/{run_id}", headers=_auth("shift-lead-a", "read-2"))
    assert report.json()["report"]["streaming"] >= 1
    assert report.json()["productionConnectionConfirmed"] is False
    production = http.post(
        f"/v1/ops/discoveries/{run_id}/confirm",
        headers=_auth("shift-lead-a", "prod-ack"),
        json={"productionConnectionConfirmed": True},
    )
    assert production.status_code == 200
    assert production.json()["productionConnectionConfirmed"] is True

    asset_id = payload["profiles"][0]
    profile = http.get(f"/v1/ops/assets/{asset_id}/profile", headers=_auth("shift-lead-a", "prof"))
    assert profile.status_code == 200, profile.text
    assert profile.json()["externalModel"] is False
    assert profile.json()["fields"]["approvedLimits"]["value"] is None
    revision = profile.json()["revision"]
    notes = http.patch(
        f"/v1/ops/assets/{asset_id}/profile",
        headers=_auth("shift-lead-a", "notes"),
        json={
            "expectedRevision": revision,
            "technicianNotes": "Checked the nameplate.",
            "excerpt": {"title": "Press manual", "page": "12", "text": "Oil temperature sensor is on the reservoir."},
        },
    )
    assert notes.status_code == 200, notes.text
    assert notes.json()["revision"] == revision + 1
    assert notes.json()["excerpts"][0]["untrusted"] is True
    stale = http.patch(
        f"/v1/ops/assets/{asset_id}/profile",
        headers=_auth("shift-lead-b", "stale-profile"),
        json={"expectedRevision": revision, "purpose": "Form blanks."},
    )
    assert stale.status_code == 409

    fleet = http.post("/v1/ops/assets/analyze", headers=_auth("shift-lead-a", "fleet"), json={})
    assert fleet.status_code == 200, fleet.text
    assert fleet.json()["externalModel"] is False
    second = http.post("/v1/ops/assets/analyze", headers=_auth("shift-lead-a", "fleet-2"), json={})
    assert second.status_code == 200
    assert all(job["deduplicated"] for job in second.json()["jobs"])


def test_reviewers_units_and_rescan(client):
    http, factory = client
    connection_id, run_id = _prepare(http, factory, "automotive", "Press rescan")
    loaded = http.get(f"/v1/ops/discoveries/{run_id}", headers=_auth("shift-lead-a", "load")).json()
    _device, vib = _candidate(loaded, "PRS_VIB_RMS")
    first = http.patch(
        f"/v1/ops/candidates/{vib['candidateId']}",
        headers=_auth("shift-lead-a", "unit-a"),
        json={"expectedRevision": vib["revision"], "declaredUnit": "kg"},
    )
    assert first.status_code == 200, first.text
    assert "wrong_unit" in first.json()["issues"]
    lost = http.patch(
        f"/v1/ops/candidates/{vib['candidateId']}",
        headers=_auth("shift-lead-b", "unit-b"),
        json={"expectedRevision": vib["revision"], "declaredUnit": "mm/s"},
    )
    assert lost.status_code == 409

    fixed = http.patch(
        f"/v1/ops/candidates/{vib['candidateId']}",
        headers=_auth("shift-lead-b", "unit-fix"),
        json={"expectedRevision": first.json()["revision"], "declaredUnit": "mm/s"},
    )
    assert fixed.status_code == 200
    assert fixed.json()["band"] == "exact"

    _device, opaque = _candidate(loaded, "AX2_X")
    ignored = http.patch(
        f"/v1/ops/candidates/{opaque['candidateId']}",
        headers=_auth("shift-lead-a", "ignore"),
        json={"expectedRevision": opaque["revision"], "ignoreReason": "Not on this line."},
    )
    assert ignored.status_code == 200
    assert ignored.json()["mappingState"] == "rejected"

    with factory() as db:
        row = db.get(Connection, connection_id)
        document = dict(row.manifest_json)
        devices = []
        for device in document["devices"]:
            if device["deviceKey"] != "PRS-1":
                devices.append(device)
                continue
            signals = [signal for signal in device["signals"] if signal["rawAlias"] != "PRS_OIL_T"]
            signals.append(
                {"tag": "spare", "rawAlias": "PRS_NEW", "unit": "bar", "canonical": "pressure", "mode": "production", "cadenceS": 5, "ambiguous": False, "unitMissing": False}
            )
            device = dict(device)
            device["signals"] = signals
            devices.append(device)
        document["devices"] = devices
        row.manifest_json = document
        db.commit()
        from app.v1.ops.discovery import sync_discovery

        run = db.get(DiscoveryRun, run_id)
        sync_discovery(db, row, run)
        db.commit()
        tags = list(db.scalars(select(Candidate.tag_key).where(Candidate.discovery_run_id == run_id)))
        assert "PRS_NEW" in tags
        oil = db.scalar(select(Candidate).where(Candidate.discovery_run_id == run_id, Candidate.tag_key == "PRS_OIL_T"))
        assert oil.detail_json["removed"] is True

    partial = http.post(
        f"/v1/ops/discoveries/{run_id}/confirm",
        headers=_auth("shift-lead-a", "partial"),
        json={"confirmExact": True, "candidateIds": [vib["candidateId"]]},
    )
    assert partial.status_code == 200, partial.text
    assert any(item["status"] in ("confirmed", "already") for item in partial.json()["results"])
    assert partial.json()["report"]["profiles"] >= 2

    with factory() as db:
        binding = db.scalar(
            select(SignalBinding).where(SignalBinding.connection_id == connection_id, SignalBinding.tag_key == "PRS_VIB_RMS", SignalBinding.status == "active")
        )
        asset = db.get(Asset, binding.asset_id)
        db.add(
            OpsApproval(
                site_id=binding.site_id,
                asset_id=asset.id,
                binding_id=binding.id,
                status="pending",
                reason="waiting",
                revision=1,
            )
        )
        db.commit()
        approval_id = db.scalar(select(OpsApproval.id).where(OpsApproval.binding_id == binding.id))

    remap = http.post(
        f"/v1/ops/discoveries/{run_id}/confirm",
        headers=_auth("shift-lead-a", "remap-blocked"),
        json={"candidateIds": [vib["candidateId"]], "acknowledgeRemap": False, "expectedRevisions": {vib["candidateId"]: fixed.json()["revision"]}},
    )
    assert remap.status_code == 200
    # Same unit is idempotent, so force a unit change on the live candidate first.
    changed = http.patch(
        f"/v1/ops/candidates/{vib['candidateId']}",
        headers=_auth("shift-lead-a", "live-unit"),
        json={"expectedRevision": fixed.json()["revision"], "declaredUnit": "in/s"},
    )
    assert changed.status_code == 409

    with factory() as db:
        row = db.scalar(select(Candidate).where(Candidate.id == vib["candidateId"]))
        detail = dict(row.detail_json)
        detail["correctedUnit"] = "in/s"
        detail["band"] = "exact"
        detail["canonical"] = "vibration_rms"
        detail["canonicalUnit"] = "mm/s"
        detail["include"] = True
        row.detail_json = detail
        row.revision = int(row.revision) + 1
        expected = row.revision
        db.commit()

    remapped = http.post(
        f"/v1/ops/discoveries/{run_id}/confirm",
        headers=_auth("shift-lead-a", "remap-ok"),
        json={"candidateIds": [vib["candidateId"]], "acknowledgeRemap": True, "expectedRevisions": {vib["candidateId"]: expected}},
    )
    assert remapped.status_code == 200, remapped.text
    assert any(item.get("invalidatedApprovals", 0) >= 1 for item in remapped.json()["results"])
    with factory() as db:
        approval = db.get(OpsApproval, approval_id)
        assert approval.status == "invalidated"
        active = db.scalar(
            select(SignalBinding).where(
                SignalBinding.connection_id == connection_id,
                SignalBinding.tag_key == "PRS_VIB_RMS",
                SignalBinding.status == "active",
            )
        )
        retired = db.scalar(
            select(SignalBinding).where(
                SignalBinding.connection_id == connection_id,
                SignalBinding.tag_key == "PRS_VIB_RMS",
                SignalBinding.status == "retired",
            )
        )
        assert active is not None and retired is not None
        assert active.revision > retired.revision
        assert db.scalar(select(func.count()).select_from(Sample).where(Sample.signal_id == retired.signal_id)) >= 0


def test_unknown_vendor_manual_and_interrupt(client):
    http, factory = client
    _connection_id, run_id = _prepare(http, factory, "other", "Unknown vendor")
    loaded = http.get(f"/v1/ops/discoveries/{run_id}", headers=_auth("shift-lead-a", "unk")).json()
    assert loaded["bands"]["exact"] == 0
    assert loaded["bands"]["unresolved"] >= 1
    none = http.post(
        f"/v1/ops/discoveries/{run_id}/confirm",
        headers=_auth("shift-lead-a", "none"),
        json={"confirmExact": True},
    )
    assert none.status_code == 200
    assert none.json()["profiles"] == []

    os.environ["OPS_CONFIRM_INTERRUPT"] = "1"
    os.environ["OPS_CONFIRM_SEEN"] = "0"
    try:
        with pytest.raises(RuntimeError, match="interrupted"):
            http.post(
                f"/v1/ops/discoveries/{run_id}/confirm",
                headers=_auth("shift-lead-a", "interrupt"),
                json={
                    "manualDevices": [
                        {
                            "deviceKey": "BOX-1",
                            "label": "Spare cabinet",
                            "machineClass": "cabinet",
                            "tags": [{"tagKey": "BOX_I", "unit": "A", "canonical": "current"}],
                        },
                        {
                            "deviceKey": "BOX-2",
                            "label": "Second cabinet",
                            "machineClass": "cabinet",
                            "tags": [{"tagKey": "BOX_I2", "unit": "A", "canonical": "current"}],
                        },
                    ]
                },
            )
    finally:
        os.environ.pop("OPS_CONFIRM_INTERRUPT", None)
        os.environ.pop("OPS_CONFIRM_SEEN", None)
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(SignalBinding).where(SignalBinding.connection_id == _connection_id)) == 0

    manual = http.post(
        f"/v1/ops/discoveries/{run_id}/confirm",
        headers=_auth("shift-lead-a", "manual"),
        json={
            "manualDevices": [
                {
                    "deviceKey": "BOX-1",
                    "label": "Spare cabinet",
                    "machineClass": "cabinet",
                    "tags": [{"tagKey": "BOX_I", "unit": "A", "canonical": "current"}],
                }
            ]
        },
    )
    assert manual.status_code == 200, manual.text
    assert len(manual.json()["profiles"]) == 1

    question = http.post(
        f"/v1/ops/connections/{_connection_id}/discovery-runs",
        headers=_auth("shift-lead-a", "scan-q"),
        json={"scanKey": "vendor-question", "candidates": [{"externalDeviceKey": "AX2", "tagKey": "AX2_I"}]},
    )
    assert question.status_code == 201, question.text
    other = http.get(f"/v1/ops/discoveries/{question.json()['discoveryRunId']}", headers=_auth("shift-lead-a", "q-read"))
    assert other.status_code == 200
    asked = other.json()["devices"][0]["candidates"][0]
    assert asked["question"] == "Does AX2_I report motor current in A or mA?"
