import base64
import os
from typing import get_args
from unittest.mock import Mock

import pytest

from app.briefing import briefing_chain
from app.main import app, get_sarvam_client
from app.sarvam_client import SarvamClient
from app.schemas import LanguageCode

LANGUAGES = [code for code in get_args(LanguageCode) if code != "en-IN"]


@pytest.mark.parametrize("code", LANGUAGES)
def test_localized_briefing_fallback(code):
    service = Mock()
    service.generate_grounded_handover_summary.return_value = {"summary": "Wrong language"}
    result = briefing_chain(service, False).invoke({
        "language_code": code, "machine_id": "M-12", "incoming_owner": "Ravi",
        "tickets": [{"ticket_number": "ERP-1"}], "incidents": [{}],
        "citations": [{"record_id": "EXP-1", "title": "A", "summary": "B", "reviewed_by": "QA"}],
    })
    assert "ERP-1" in result["summary"] and "[EXP-1]" in result["summary"]
    assert any(ord(c) > 0x900 for c in result["summary"])


@pytest.mark.parametrize("code", LANGUAGES)
def test_language_routes(client, code, monkeypatch):
    monkeypatch.setattr(SarvamClient, "translate_lesson", lambda self, text, source, target: target)
    result = client.post("/api/twins/M-12/experience/EXP-101/translate", params={"language": code})
    assert result.json()["text"] == code
    result = client.post("/api/voice/speak", json={
        "text": "Check bearing", "language_code": code, "translate_from_english": True,
    })
    assert result.json()["text"] == code


@pytest.mark.skipif(os.getenv("LIVE_SARVAM_TEST") != "1", reason="Uses paid Sarvam APIs")
@pytest.mark.parametrize("code", LANGUAGES)
def test_live_voice_to_replay(client, code):
    service = SarvamClient()
    app.dependency_overrides[get_sarvam_client] = lambda: service
    audio = client.post("/api/voice/speak", json={
        "text": "If vibration exceeds 7.5 millimeters per second for 5 minutes, notify maintenance.",
        "translate_from_english": True, "language_code": code,
    }).json()
    assert audio.get("audio_base64")
    speech = client.post("/api/voice/transcribe-audio", data={"language_code": code},
                         files={"file": ("sample.wav", base64.b64decode(audio["audio_base64"]), "audio/wav")})
    assert speech.status_code == 200
    rule = client.post("/api/agent/instructions", json={
        "machine_id": "M-12", "raw_transcript": speech.json()["transcript"], "language_code": code,
    }).json()
    assert rule.get("status") == "replayed", rule
    assert rule["threshold"] == 7.5 and rule["duration_seconds"] == 300
    assert rule["draft_provider"] == "sarvam_105b_live"
