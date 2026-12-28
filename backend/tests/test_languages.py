import base64
import os
from typing import get_args
from unittest.mock import Mock

import pytest

from app.briefing import BRIEFINGS, briefing_chain
from app.config import Settings
from app.languages import BULBUL_TTS_CODES, SUPPORTED_LANGUAGES, get_language_prompt_label, resolve_tts_language
from app.main import app, get_sarvam_client
from app.sarvam_client import SarvamClient
from app.schemas import LanguageCode

LANGUAGES = [code for code in get_args(LanguageCode) if code != "en-IN"]


def test_language_catalog(client):
    payload = client.get("/api/languages").json()
    codes = [item["code"] for item in payload["languages"]]
    assert payload["total"] == 23
    assert payload["indian_languages"] == 22
    assert payload["tts_native_count"] == 11
    assert len(codes) == 23
    assert codes == list(get_args(LanguageCode))
    assert sum(code != "en-IN" for code in codes) == 22
    native = {item["code"] for item in payload["languages"] if item["tts_native"]}
    assert native == set(BULBUL_TTS_CODES)
    assert len(native) == 11
    assert len(SUPPORTED_LANGUAGES) == len(codes)
    for item in payload["languages"]:
        assert item["stt_supported"] and item["llm_supported"] and item["translate_supported"]
        assert get_language_prompt_label(item["code"])
        if item["tts_native"]:
            assert resolve_tts_language(item["code"]) == item["code"]
        else:
            assert item["code"] not in BULBUL_TTS_CODES
            assert resolve_tts_language(item["code"]) == item["tts_fallback_code"]
            assert item["tts_fallback_code"] in BULBUL_TTS_CODES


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
    assert any(ord(c) > 0x05FF for c in result["summary"])
    if code == "ta-IN":
        assert any("\u0B80" <= char <= "\u0BFF" for char in result["summary"])
    else:
        start, end, *_labels = BRIEFINGS[code]
        assert any(start <= ord(char) < end for char in result["summary"])


@pytest.mark.parametrize("code", LANGUAGES)
def test_language_routes(client, code, monkeypatch):
    monkeypatch.setattr(SarvamClient, "translate_lesson", lambda self, text, source, target: target)
    result = client.post("/api/twins/M-12/experience/EXP-101/translate", params={"language": code})
    assert result.json()["text"] == code
    result = client.post("/api/voice/speak", json={
        "text": "Check bearing", "language_code": code, "translate_from_english": True,
    })
    assert result.json()["text"] == code


def test_resolve_tts_language_and_bulbul_payload(monkeypatch):
    captured: list[dict] = []

    class FakeResponse:
        def raise_for_status(self):
            return None

        def json(self):
            return {"audios": ["QUJD"]}

    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def post(self, url, headers=None, json=None):
            captured.append(json)
            return FakeResponse()

    monkeypatch.setattr("app.sarvam_client.httpx.Client", FakeClient)
    service = SarvamClient(Settings(demo_mock_ai=False, sarvam_api_key="live-test-key"))
    assert service.settings.has_live_sarvam_key
    for spec in SUPPORTED_LANGUAGES:
        result = service.synthesize_speech_bulbul(text="Check the bearing", language_code=spec["code"])
        expected = spec["code"] if spec["tts_native"] else spec["tts_fallback_code"]
        assert resolve_tts_language(spec["code"]) == expected
        assert expected in BULBUL_TTS_CODES
        assert result["tts_language_code"] == expected
        assert result["language_code"] == spec["code"]
        assert result["audio_base64"] and result["provider"] == "sarvam_bulbul_live"
        assert result["model"] and result["speaker"]
    assert [row["target_language_code"] for row in captured] == [
        resolve_tts_language(spec["code"]) for spec in SUPPORTED_LANGUAGES
    ]
    assert resolve_tts_language("not-a-language") == "en-IN"

    offline = SarvamClient(Settings(demo_mock_ai=True, sarvam_api_key="your_sarvam_api_key_here"))
    fallback = offline.synthesize_speech_bulbul(text="Check the bearing", language_code="as-IN")
    assert fallback["language_code"] == "as-IN"
    assert fallback["tts_language_code"] == "bn-IN"
    assert fallback["audio_base64"] is None
    assert fallback["provider"] == "browser_tts_fallback"
    assert fallback["speaker"]

    extended = offline.transcribe(language_code="sat-IN", sample_scenario="ravi_complete_rule")
    english = offline.transcribe(language_code="en-IN", sample_scenario="ravi_complete_rule")
    assert extended["transcript"] == english["transcript"]
    assert extended["language_code"] == "sat-IN"


@pytest.mark.skipif(os.getenv("LIVE_SARVAM_TEST") != "1", reason="Uses paid Sarvam APIs")
@pytest.mark.parametrize("code", [code for code in LANGUAGES if code in BULBUL_TTS_CODES])
def test_live_voice_to_replay(client, code, monkeypatch):
    from collections import deque
    from app import main

    monkeypatch.setattr(main, "live_ai_requests", deque())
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
