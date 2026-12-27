from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select

from app.engine import (
    EvaluationSample,
    evaluate_sustained_signal,
    open_incident_and_ticket_idempotent,
)
from app.models import DemoTicket, Incident, MonitoringRule


def _create_approved_active_rule(client) -> int:
    client.sign_in("Ravi", "operator")
    draft_resp = client.post(
        "/api/rules/draft",
        json={
            "machine_id": "M-12",
            "author_name": "Ravi Kumar",
            "language_code": "hi-IN",
            "raw_transcript": (
                "Kriyant, Machine 12 ka vibration 7.5 mm/s se upar 5 minute tak lagatar rahe "
                "toh maintenance ko notify karo aur demo ERP ticket kholo."
            ),
        },
    )
    client.sign_in("Meera", "supervisor")
    assert draft_resp.status_code == 200
    rule = draft_resp.json()
    assert rule["status"] == "validated"
    rule_id = rule["id"]

    replay_resp = client.post(f"/api/rules/{rule_id}/replay", json={"scenario": "acceptance_suite"})
    assert replay_resp.status_code == 200
    assert replay_resp.json()["replay_passed"] is True

    approve_resp = client.post(
        f"/api/rules/{rule_id}/approval",
        json={
            "supervisor_name": "Meera Nair",
            "supervisor_role": "supervisor",
            "decision": "approve",
        },
    )
    assert approve_resp.status_code == 200
    assert approve_resp.json()["status"] == "active"
    return rule_id


# ---------------------------------------------------------------------------
# 1. Rule validation & supervisor approval regression tests
# ---------------------------------------------------------------------------


def test_missing_limit_leaves_draft_inactive_and_blocks_activation(client):
    resp = client.post(
        "/api/rules/draft",
        json={
            "machine_id": "M-12",
            "author_name": "Ravi Kumar",
            "language_code": "hi-IN",
            "raw_transcript": "Kriyant, Machine 12 ka vibration 5 minute tak dekho aur maintenance ko inform karo.",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["threshold"] is None
    assert data["status"] == "needs_clarification"
    assert any("Missing threshold limit" in err for err in data["validation_errors_json"])

    # Cannot replay or approve an ambiguous draft
    replay_resp = client.post(f"/api/rules/{data['id']}/replay", json={"scenario": "acceptance_suite"})
    assert replay_resp.status_code == 400

    approve_resp = client.post(
        f"/api/rules/{data['id']}/approval",
        json={"supervisor_name": "Meera Nair", "supervisor_role": "supervisor", "decision": "approve"},
    )
    assert approve_resp.status_code == 400


def test_disallowed_machine_control_action_and_out_of_range_limit_rejected(client):
    resp = client.post(
        "/api/rules/draft",
        json={
            "machine_id": "M-12",
            "author_name": "Ravi Kumar",
            "language_code": "en-IN",
            "raw_transcript": "Watch Machine 12 vibration above 25.0 mm/s for 5 minutes and stop machine immediately.",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "needs_clarification"
    errors = " ".join(data["validation_errors_json"])
    assert "outside the approved plant envelope" in errors
    assert "not allowlisted" in errors


def test_supervisor_role_and_replay_gate_enforced(client):
    client.sign_in("Ravi", "operator")
    draft_resp = client.post(
        "/api/rules/draft",
        json={
            "machine_id": "M-12",
            "author_name": "Ravi Kumar",
            "language_code": "en-IN",
            "raw_transcript": "Watch Machine 12 vibration above 7.5 mm/s for 5 minutes and notify maintenance.",
        },
    )
    client.sign_in("Meera", "supervisor")
    rule_id = draft_resp.json()["id"]

    # Approval before replay must fail
    pre_replay = client.post(
        f"/api/rules/{rule_id}/approval",
        json={"supervisor_name": "Meera Nair", "supervisor_role": "supervisor", "decision": "approve"},
    )
    assert pre_replay.status_code == 400

    # Replay succeeds
    replay_resp = client.post(f"/api/rules/{rule_id}/replay", json={"scenario": "acceptance_suite"})
    assert replay_resp.status_code == 200
    assert replay_resp.json()["replay_passed"] is True

    # Operator role cannot approve
    non_sup = client.post(
        f"/api/rules/{rule_id}/approval",
        json={"supervisor_name": "Ravi Kumar", "supervisor_role": "operator", "decision": "approve"},
    )
    assert non_sup.status_code == 403

    # Supervisor can deny activation
    reject_resp = client.post(
        f"/api/rules/{rule_id}/approval",
        json={
            "supervisor_name": "Meera Nair",
            "supervisor_role": "supervisor",
            "decision": "reject",
            "notes": "Wait until bearing inspection finishes.",
        },
    )
    assert reject_resp.status_code == 200
    assert reject_resp.json()["status"] == "rejected"


# ---------------------------------------------------------------------------
# 2. Data gap reset & brief spike regression tests
# ---------------------------------------------------------------------------


def test_data_gap_resets_sustained_timer():
    base = datetime(2026, 12, 25, 10, 0, 0, tzinfo=timezone.utc)
    # 3 minutes above threshold (0s..180s), then a 240s gap (>90s), then 3 more minutes (420s..600s).
    # Total breaching time across both halves is 360s (>300s), but the gap MUST reset the timer.
    samples = [
        EvaluationSample(base + timedelta(seconds=0), 8.2),
        EvaluationSample(base + timedelta(seconds=60), 8.4),
        EvaluationSample(base + timedelta(seconds=120), 8.5),
        EvaluationSample(base + timedelta(seconds=180), 8.3),
        # 240s telemetry gap here!
        EvaluationSample(base + timedelta(seconds=420), 8.6),
        EvaluationSample(base + timedelta(seconds=480), 8.7),
        EvaluationSample(base + timedelta(seconds=540), 8.5),
        EvaluationSample(base + timedelta(seconds=600), 8.4),
    ]

    result = evaluate_sustained_signal(
        samples,
        threshold=7.5,
        operator=">",
        duration_seconds=300,
        max_gap_seconds=90,
    )
    assert result.triggered is False
    assert result.gap_resets == 1
    assert result.sustained_seconds == 180


def test_brief_spike_and_gap_telemetry_open_no_ticket(client, db_session):
    _create_approved_active_rule(client)

    # Brief spike -> no incident, no ticket
    spike_resp = client.post(
        "/api/simulator/telemetry",
        json={"machine_id": "M-12", "scenario": "brief_spike", "process_immediately": True},
    )
    assert spike_resp.status_code == 200
    assert spike_resp.json()["worker_result"]["triggered"] is False

    # Data gap reset -> no incident, no ticket
    gap_resp = client.post(
        "/api/simulator/telemetry",
        json={"machine_id": "M-12", "scenario": "data_gap_reset", "process_immediately": True},
    )
    assert gap_resp.status_code == 200
    assert gap_resp.json()["worker_result"]["triggered"] is False
    assert gap_resp.json()["worker_result"]["gap_resets"] >= 1

    assert db_session.scalar(select(func.count()).select_from(Incident)) == 0
    assert db_session.scalar(select(func.count()).select_from(DemoTicket)) == 0


# ---------------------------------------------------------------------------
# 3. Duplicate ticket prevention, crash recovery, and handover regression tests
# ---------------------------------------------------------------------------


def test_sustained_signal_opens_single_evidence_backed_ticket_and_blocks_duplicates(client, db_session):
    _create_approved_active_rule(client)

    first = client.post(
        "/api/simulator/telemetry",
        json={"machine_id": "M-12", "scenario": "sustained_breach", "process_immediately": True},
    )
    assert first.status_code == 200
    first_res = first.json()["worker_result"]
    assert first_res["triggered"] is True
    assert first_res["incident_created"] is True
    assert first_res["ticket_created"] is True
    first_ticket = first_res["ticket_number"]

    # Simulate worker retry / recovery repeat on the ongoing episode -> MUST NOT duplicate ticket
    second = client.post(
        "/api/simulator/telemetry",
        json={
            "machine_id": "M-12",
            "scenario": "recovery_repeat",
            "clear_previous_readings": False,
            "process_immediately": True,
        },
    )
    assert second.status_code == 200
    second_res = second.json()["worker_result"]
    assert second_res["triggered"] is True
    assert second_res["incident_created"] is False
    assert second_res["ticket_created"] is False
    assert second_res["ticket_number"] == first_ticket

    assert db_session.scalar(select(func.count()).select_from(Incident)) == 1
    assert db_session.scalar(select(func.count()).select_from(DemoTicket)) == 1

    # Verify only consented + reviewed records are cited (EXP-104 must never appear)
    incident = db_session.scalar(select(Incident))
    cited_ids = {c["record_id"] for c in incident.evidence_citations_json}
    assert "EXP-101" in cited_ids
    assert "EXP-104" not in cited_ids


def test_uncertain_ticket_write_recovery_creates_ticket_without_duplicating_incident(client, db_session):
    rule_id = _create_approved_active_rule(client)
    rule = db_session.get(MonitoringRule, rule_id)
    now = datetime(2026, 12, 25, 11, 0, 0, tzinfo=timezone.utc)
    samples = [EvaluationSample(now + timedelta(seconds=i * 60), 8.6) for i in range(6)]
    ev = evaluate_sustained_signal(samples, threshold=7.5, operator=">", duration_seconds=300, max_gap_seconds=90)
    assert ev.triggered is True

    # First call creates incident + ticket
    inc1, tkt1, inc_created1, tkt_created1 = open_incident_and_ticket_idempotent(db_session, rule=rule, eval_result=ev)
    db_session.commit()
    assert inc_created1 is True
    assert tkt_created1 is True

    # Simulate an uncertain crash where ticket row was never persisted
    db_session.delete(tkt1)
    db_session.commit()

    # Retry recovers missing ticket without duplicating the incident
    inc2, tkt2, inc_created2, tkt_created2 = open_incident_and_ticket_idempotent(db_session, rule=rule, eval_result=ev)
    db_session.commit()
    assert inc2.id == inc1.id
    assert inc_created2 is False
    assert tkt_created2 is True
    assert tkt2 is not None

    # Second retry creates neither
    inc3, tkt3, inc_created3, tkt_created3 = open_incident_and_ticket_idempotent(db_session, rule=rule, eval_result=ev)
    assert inc3.id == inc1.id
    assert tkt3.id == tkt2.id
    assert inc_created3 is False
    assert tkt_created3 is False


def test_unresolved_shift_handover_uses_grounded_summary_and_carries_ownership(client, db_session):
    _create_approved_active_rule(client)
    client.post(
        "/api/simulator/telemetry",
        json={"machine_id": "M-12", "scenario": "sustained_breach", "process_immediately": True},
    )

    handover_resp = client.post(
        "/api/handovers",
        json={
            "machine_id": "M-12",
            "from_shift": "Shift A",
            "to_shift": "Shift B",
            "outgoing_owner": "Ravi Kumar",
            "incoming_owner": "Karthik Iyer",
            "language_code": "hi-IN",
            "speak_aloud": True,
        },
    )
    assert handover_resp.status_code == 200
    ho = handover_resp.json()
    assert len(ho["unresolved_incident_ids_json"]) == 1
    assert "ERP-M-12-" in ho["grounded_summary"]
    assert "[EXP-101]" in ho["grounded_summary"]
    # The mock provider returns English. The Hindi request must use the grounded fallback.
    assert ho["summary_provider"] == "localized_template"
    assert "अनसुलझी घटनाएँ" in ho["grounded_summary"]

    # Verify Process Twin ownership transferred to Shift B / Karthik Iyer
    incident = db_session.scalar(select(Incident))
    assert incident.assigned_shift == "Shift B"
    assert incident.owner_name == "Karthik Iyer"

def test_handover_rejects_concurrent_transfer(client, db_session, monkeypatch):
    from app.sarvam_client import SarvamClient
    from sqlalchemy import update

    _create_approved_active_rule(client)
    client.post("/api/simulator/telemetry", json={
        "machine_id": "M-12", "scenario": "sustained_breach", "process_immediately": True,
    })
    original = SarvamClient.generate_grounded_handover_summary

    def concurrent_transfer(self, **context):
        db_session.execute(update(Incident).values(owner_name="New owner")
                           .execution_options(synchronize_session=False))
        return original(self, **context)

    monkeypatch.setattr(SarvamClient, "generate_grounded_handover_summary", concurrent_transfer)
    response = client.post("/api/handovers", json={"speak_aloud": False})
    assert response.status_code == 409
