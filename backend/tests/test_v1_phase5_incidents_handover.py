"""Phase 5A incidents, runs and shift handover (T08 / T09, F17–F18)."""

from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.v1.store import (
    ASSET_M12_ID,
    LINE1_ID,
    QUEUE_SUP1_ID,
    SIGNAL_S12_ID,
    SITE1_ID,
    USER_LEAD_A_ID,
    USER_LEAD_B_ID,
    USER_MEENA_ID,
    USER_RAVI_ID,
    VERSION_ACTIVE_ID,
    Alert,
    Asset,
    Incident,
    Outbox,
    Run,
    Signal,
    Step,
    bootstrap,
    create_v1_engine,
    get_v1_db,
    seed_demo,
    session_factory,
)

INC_OWNED = "21212121-2121-4121-8121-212121210001"
INC_UNOWNED = "21212121-2121-4121-8121-212121210002"
ALERT_OWNED = "23232323-2323-4123-8123-232323230001"
ALERT_UNOWNED = "23232323-2323-4123-8123-232323230002"
RUN_OWNED = "24242424-2424-4124-8124-242424240001"
ASSET_M13_ID = "25252525-2525-4125-8125-252525250001"
SIGNAL_M13_ID = "26262626-2626-4126-8126-262626260001"
OPENED = datetime(2026, 1, 1, 10, 0, tzinfo=timezone.utc)

SITE1_MARKERS = (
    SITE1_ID,
    INC_OWNED,
    INC_UNOWNED,
    ALERT_OWNED,
    RUN_OWNED,
    ASSET_M12_ID,
    ASSET_M13_ID,
    "M12",
    "M13",
    "Meena",
    "locknut",
    "Site 1",
)


@pytest.fixture()
def v1():
    engine = bootstrap(create_v1_engine("sqlite://"))
    factory = session_factory(engine)
    with factory() as session:
        seed_demo(session)
        session.add_all(
            [
                Asset(
                    id=ASSET_M13_ID,
                    site_id=SITE1_ID,
                    line_id=LINE1_ID,
                    code="M13",
                    state="nominal",
                    created_at=OPENED,
                ),
            ]
        )
        session.flush()
        session.add(
            Signal(
                id=SIGNAL_M13_ID,
                site_id=SITE1_ID,
                asset_id=ASSET_M13_ID,
                code="S13_VIB",
                metric="vibration",
                unit="mm/s",
                stale_after_s=15,
                created_at=OPENED,
            )
        )
        session.flush()
        session.add_all(
            [
                Incident(
                    id=INC_OWNED,
                    site_id=SITE1_ID,
                    asset_id=ASSET_M12_ID,
                    signal_id=SIGNAL_S12_ID,
                    version_id=VERSION_ACTIVE_ID,
                    queue_id=QUEUE_SUP1_ID,
                    owner_id=USER_LEAD_A_ID,
                    state="open",
                    opened_at=OPENED,
                    ticket_status="pending",
                    created_at=OPENED,
                ),
                Incident(
                    id=INC_UNOWNED,
                    site_id=SITE1_ID,
                    asset_id=ASSET_M13_ID,
                    signal_id=SIGNAL_M13_ID,
                    version_id=VERSION_ACTIVE_ID,
                    queue_id=QUEUE_SUP1_ID,
                    owner_id=None,
                    state="open",
                    opened_at=datetime(2026, 1, 1, 11, 0, tzinfo=timezone.utc),
                    ticket_status="pending",
                    created_at=OPENED,
                ),
            ]
        )
        session.flush()
        session.add_all(
            [
                Alert(
                    id=ALERT_OWNED,
                    site_id=SITE1_ID,
                    incident_id=INC_OWNED,
                    queue_id=QUEUE_SUP1_ID,
                    delivered_at=OPENED,
                    created_at=OPENED,
                ),
                Alert(
                    id=ALERT_UNOWNED,
                    site_id=SITE1_ID,
                    incident_id=INC_UNOWNED,
                    queue_id=QUEUE_SUP1_ID,
                    delivered_at=OPENED,
                    created_at=OPENED,
                ),
                Run(
                    id=RUN_OWNED,
                    site_id=SITE1_ID,
                    version_id=VERSION_ACTIVE_ID,
                    incident_id=INC_OWNED,
                    status="Ticket pending",
                    correlation_id=INC_OWNED,
                    created_at=OPENED,
                ),
            ]
        )
        session.flush()
        session.add_all(
            [
                Step(
                    site_id=SITE1_ID,
                    run_id=RUN_OWNED,
                    name="evidence_collected",
                    attempt=1,
                    outcome="committed",
                    evidence_refs=[
                        {
                            "sources": {
                                "inventory": {
                                    "source": "inventory",
                                    "status": "unavailable",
                                    "label": "inventory lookup failed",
                                }
                            }
                        }
                    ],
                    finished_at=OPENED,
                    created_at=OPENED,
                ),
                Step(
                    site_id=SITE1_ID,
                    run_id=RUN_OWNED,
                    name="alert_delivered",
                    attempt=1,
                    outcome="committed",
                    evidence_refs=[
                        {
                            "languages": ["ta", "en"],
                            "summaries": {
                                "en": "Asset M12 stayed above its approved vibration limit.",
                                "ta": "சொத்து M12 அங்கீகரிக்கப்பட்ட அதிர்வு வரம்பை மீறியது.",
                            },
                        }
                    ],
                    finished_at=OPENED,
                    created_at=OPENED,
                ),
                Step(
                    site_id=SITE1_ID,
                    run_id=RUN_OWNED,
                    name="erp_ticket_delivered",
                    attempt=1,
                    outcome=None,
                    evidence_refs=[],
                    created_at=OPENED,
                ),
                Outbox(
                    site_id=SITE1_ID,
                    dedupe_key=f"evidence:{INC_OWNED}",
                    kind="incident",
                    payload={"incidentId": INC_OWNED, "runId": RUN_OWNED},
                    attempts=1,
                    due_at=OPENED,
                    state="pending",
                    created_at=OPENED,
                ),
            ]
        )
        session.commit()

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


def _auth(subject: str, **extra) -> dict:
    headers = {"Authorization": f"Bearer {subject}"}
    headers.update(extra)
    return headers


def _no_site1(blob: str) -> None:
    for marker in SITE1_MARKERS:
        assert marker not in blob


def test_t08_ack_does_not_close_and_handover_keeps_owner(v1):
    client, _factory = v1
    listed = client.get("/v1/incidents", headers=_auth("meena"))
    assert listed.status_code == 200
    ids = [item["incidentId"] for item in listed.json()["items"]]
    assert ids[0] == INC_UNOWNED
    assert INC_OWNED in ids
    unowned = listed.json()["items"][0]
    assert unowned["unowned"] is True
    assert unowned["ownerId"] is None
    assert unowned["ticketStatus"] == "Ticket pending"
    assert unowned["alerts"][0]["summary"]["ta"]
    assert unowned["alerts"][0]["summary"]["en"]
    assert unowned["evidence"]["inventory"]["status"] == "unavailable"

    owned_only = client.get("/v1/incidents", headers=_auth("meena"), params={"owner_id": USER_LEAD_A_ID})
    assert [item["incidentId"] for item in owned_only.json()["items"]] == [INC_OWNED]
    unowned_only = client.get("/v1/incidents", headers=_auth("meena"), params={"unowned_only": True})
    assert [item["incidentId"] for item in unowned_only.json()["items"]] == [INC_UNOWNED]

    detail = client.get(f"/v1/incidents/{INC_OWNED}", headers=_auth("ravi"))
    assert detail.status_code == 200
    body = detail.json()
    assert set(body["sections"]) >= {
        "observedFacts",
        "historicalEvidence",
        "technicianFindings",
        "alerts",
        "erpTicket",
    }
    assert body["sections"]["historicalEvidence"]["inventory"]["badge"] == "unavailable"
    assert body["sections"]["historicalEvidence"]["lessons"]
    assert body["sections"]["erpTicket"]["statusLabel"] == "Ticket pending"
    assert body["sections"]["technicianFindings"]["findings"] is None
    assert body["state"] == "open"

    ack = client.post(
        f"/v1/incidents/{INC_OWNED}/ack",
        headers=_auth("meena", **{"Idempotency-Key": "t08-ack"}),
        json={"alertId": ALERT_OWNED},
    )
    assert ack.status_code == 200
    assert ack.json()["ackBy"] == USER_MEENA_ID
    assert ack.json()["state"] != "closed"
    assert ack.json()["closedAt"] is None
    replay = client.post(
        f"/v1/incidents/{INC_OWNED}/ack",
        headers=_auth("meena", **{"Idempotency-Key": "t08-ack"}),
        json={"alertId": ALERT_OWNED},
    )
    assert replay.status_code == 200
    assert replay.json() == ack.json()

    still = client.get(f"/v1/incidents/{INC_OWNED}", headers=_auth("meena"))
    assert still.json()["state"] == "acknowledged"
    assert still.json()["sections"]["technicianFindings"]["closedAt"] is None
    assert still.json()["acknowledgement"]["acknowledged"] is True
    assert still.json()["acknowledgement"]["closesIncident"] is False

    live = client.get("/v1/handovers", headers=_auth("shift-lead-a"))
    assert live.status_code == 200
    snapshot = live.json()["live"]
    assert snapshot["incidentIds"][0] == INC_UNOWNED
    assert INC_OWNED in snapshot["incidentIds"]
    assert snapshot["groups"][0]["unowned"] is True
    assert snapshot["groups"][0]["incidentIds"] == [INC_UNOWNED]
    owned_group = next(group for group in snapshot["groups"] if group["ownerId"] == USER_LEAD_A_ID)
    assert owned_group["incidentIds"] == [INC_OWNED]

    created = client.post(
        "/v1/handovers",
        headers=_auth("shift-lead-a", **{"Idempotency-Key": "t08-handover"}),
        json={"shiftEnd": "2026-01-01T16:00:00Z"},
    )
    assert created.status_code == 201
    frozen = created.json()
    assert frozen["incidentIds"] == snapshot["incidentIds"]
    assert frozen["openIncidents"][0]["ownerId"] is None
    owned_frozen = next(item for item in frozen["openIncidents"] if item["incidentId"] == INC_OWNED)
    assert owned_frozen["ownerId"] == USER_LEAD_A_ID

    accepted = client.post(
        f"/v1/handovers/{frozen['handoverId']}/accept",
        headers=_auth("shift-lead-b", **{"Idempotency-Key": "t08-accept"}),
        json={"confirmed": True},
    )
    assert accepted.status_code == 200
    assert accepted.json()["acceptedBy"] == USER_LEAD_B_ID

    denied = client.post(
        f"/v1/incidents/{INC_OWNED}/close",
        headers=_auth("meena", **{"Idempotency-Key": "t08-operator-close"}),
        json={"findings": "Operator must not close this."},
    )
    assert denied.status_code == 403
    still_open = client.get(f"/v1/incidents/{INC_OWNED}", headers=_auth("ravi"))
    assert still_open.json()["state"] == "acknowledged"

    assigned = client.post(
        f"/v1/incidents/{INC_UNOWNED}/assign",
        headers=_auth("shift-lead-b", **{"Idempotency-Key": "t08-assign"}),
        json={"ownerId": "ravi"},
    )
    assert assigned.status_code == 200
    assert assigned.json()["ownerId"] == USER_RAVI_ID
    assert assigned.json()["state"] != "closed"

    closed = client.post(
        f"/v1/incidents/{INC_OWNED}/close",
        headers=_auth("ravi", **{"Idempotency-Key": "t08-close"}),
        json={"findings": "Re-torqued the drive-end locknut.", "rootCause": "Loose locknut"},
    )
    assert closed.status_code == 200
    assert closed.json()["state"] == "closed"
    assert closed.json()["closedBy"] == USER_RAVI_ID
    final = client.get(f"/v1/incidents/{INC_OWNED}", headers=_auth("shift-lead-a"))
    assert final.json()["state"] == "closed"
    assert "Loose locknut" in final.json()["sections"]["technicianFindings"]["findings"]
    assert final.json()["sections"]["technicianFindings"]["closedBy"] == USER_RAVI_ID

    traced = client.get(f"/v1/runs/{RUN_OWNED}", headers=_auth("ravi"))
    assert traced.status_code == 200
    trace = traced.json()
    assert trace["steps"][:2] == ["evidence_collected", "alert_delivered"]
    assert "erp_ticket_delivered" in trace["steps"]
    assert trace["status"] == "Ticket pending"
    assert trace["lease"]["attempts"] == 1
    assert trace["lease"]["state"] == "pending"


def test_t09_site2_cannot_read_site1_incidents_runs_or_handovers(v1):
    client, _factory = v1
    created = client.post(
        "/v1/handovers",
        headers=_auth("shift-lead-a", **{"Idempotency-Key": "t09-handover"}),
        json={"shiftEnd": "2026-01-01T16:00:00Z"},
    )
    assert created.status_code == 201
    handover_id = created.json()["handoverId"]

    listing = client.get("/v1/incidents", headers=_auth("site2-user"))
    assert listing.status_code == 200
    assert listing.json()["items"] == []
    _no_site1(listing.text)

    handovers = client.get("/v1/handovers", headers=_auth("site2-user"))
    assert handovers.status_code == 200
    assert handovers.json()["items"] == []
    assert handovers.json()["live"]["incidentIds"] == []
    _no_site1(handovers.text)

    probes = [
        client.get(f"/v1/incidents/{INC_OWNED}", headers=_auth("site2-user")),
        client.get(f"/v1/runs/{RUN_OWNED}", headers=_auth("site2-user")),
        client.post(
            f"/v1/incidents/{INC_OWNED}/ack",
            headers=_auth("site2-user", **{"Idempotency-Key": "t09-ack"}),
            json={"alertId": ALERT_OWNED},
        ),
        client.post(
            f"/v1/incidents/{INC_UNOWNED}/assign",
            headers=_auth("site2-user", **{"Idempotency-Key": "t09-assign"}),
            json={"ownerId": "site2-user"},
        ),
        client.post(
            f"/v1/incidents/{INC_OWNED}/close",
            headers=_auth("site2-user", **{"Idempotency-Key": "t09-close"}),
            json={"findings": "should not apply"},
        ),
        client.post(
            f"/v1/handovers/{handover_id}/accept",
            headers=_auth("site2-user", **{"Idempotency-Key": "t09-accept"}),
            json={"confirmed": True},
        ),
    ]
    for response in probes:
        assert response.status_code in (403, 404)
        _no_site1(response.text)
        assert response.json()["code"] in {"forbidden", "not_found"}

    untouched = client.get(f"/v1/incidents/{INC_OWNED}", headers=_auth("meena"))
    assert untouched.status_code == 200
    assert untouched.json()["state"] == "open"
    assert untouched.json()["ownerId"] == USER_LEAD_A_ID
