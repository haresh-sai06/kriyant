from unittest.mock import Mock
from app.briefing import briefing_chain
from app import mcp_server
from contextlib import nullcontext


def test_briefing_filters_records_and_skips_audio():
    client = Mock()
    client.generate_grounded_handover_summary.return_value = {"summary": "Ready"}
    result = briefing_chain(client, False).invoke({
        "language_code": "ta-IN", "citations": [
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
