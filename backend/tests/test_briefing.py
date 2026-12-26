from unittest.mock import Mock
from app.briefing import briefing_chain
from app import mcp_server
from contextlib import nullcontext


def test_briefing_filters_records_and_skips_audio():
    client = Mock()
    client.generate_grounded_handover_summary.return_value = {"summary": "Ready"}
    result = briefing_chain(client, False).invoke({
        "language_code": "ta-IN", "machine_id": "M-12", "incoming_owner": "Ravi",
        "tickets": [], "incidents": [], "citations": [
            {"record_id": "private"}, {"record_id": "A", "title": "T", "summary": "S",
                                        "author_name": "Private", "reviewed_by": "Supervisor"}]})
    assert client.generate_grounded_handover_summary.call_args.kwargs["citations"] == [
        {"record_id": "A", "title": "T", "summary": "S"}]
    assert result["audio_provider"] == "disabled"
    client.synthesize_speech_bulbul.assert_not_called()


def test_read_only_twin_tools(db_session, monkeypatch):
    monkeypatch.setattr(mcp_server, "SessionLocal", lambda: nullcontext(db_session))
    assert mcp_server.machine_signal()["machine_id"] == "M-12"
    records = mcp_server.repair_evidence("bearing")
    assert records and all(set(r) == {"record_id", "title", "summary"} for r in records)
    assert mcp_server.open_work() == []
    assert not db_session.dirty


def test_tamil_briefing_uses_localized_evidence_if_model_switches_language():
    client = Mock()
    client.generate_grounded_handover_summary.return_value = {"summary": "Handover in the wrong language"}
    result = briefing_chain(client, False).invoke({
        "language_code": "ta-IN", "machine_id": "M-12", "incoming_owner": "Ravi",
        "incidents": [{"id": 3}], "tickets": [{"ticket_number": "ERP-1"}],
        "citations": [{"record_id": "EXP-1", "title": "Inspection", "summary": "Checked",
                       "reviewed_by": "Lead"}],
    })
    assert result["provider"] == "tamil_template"
    assert all(s in result["summary"] for s in ["பணி", "ERP-1", "[EXP-1]"])
