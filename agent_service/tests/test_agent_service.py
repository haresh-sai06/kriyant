"""Comprehensive tests for the isolated Kriyant Agent / AI Microservice."""

from __future__ import annotations

import base64
import io
import wave
import zlib

import pytest
from fastapi.testclient import TestClient

from agent_service.main import app, orchestrator
from agent_service.orchestrator import REQUIRED_AGENT_NAMES, AgentOrchestrator
from agent_service.sarvam import SUPPORTED_LANGUAGES, SarvamSettings, SarvamUnifiedClient
from agent_service.workflow_compiler import compile_voice_workflow

client = TestClient(app)

TANGLISH_CMD = (
    "Machine 12 vibration continuous ah five minutes limit cross panna "
    "maintenance team ku inform panni, spare parts availability check panni ticket create pannu"
)


@pytest.fixture(autouse=True)
def _reset_traces() -> None:
    orchestrator.traces.clear()


def test_health_and_isolation_metadata() -> None:
    resp = client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["port"] == 8020
    assert data["agent_count"] == 15
    assert data["isolated_from_core_monitoring"] is True
    assert data["provider"] in ("sarvam_mock", "sarvam_live")
    assert data["safety_invariants"]["plc_write_forbidden"] is True
    assert data["safety_invariants"]["never_invent_limits"] is True
    assert data["safety_invariants"]["never_self_approve"] is True
    assert len(data["supported_languages"]) == 11


def test_all_15_agents_registered_and_individually_runnable() -> None:
    resp = client.get("/ai/agents")
    assert resp.status_code == 200
    data = resp.json()
    assert data["count"] == 15
    names = {a["name"] for a in data["agents"]}
    assert names == set(REQUIRED_AGENT_NAMES)

    orch = AgentOrchestrator(SarvamUnifiedClient(SarvamSettings(demo_mock_ai=True)))
    for agent_name in REQUIRED_AGENT_NAMES:
        result = orch.run_single_agent(
            agent_name,
            {
                "asset_id": "M-12",
                "signal": "vibration_mm_s",
                "transcript": TANGLISH_CMD,
                "industry": "automotive",
                "text": "Spare parts check for vibration bearing.",
                "language_code": "ta-IN",
            },
        )
        assert result["agent"] == agent_name
        assert isinstance(result["output"], dict)
    traces = orch.traces.list(limit=50)
    assert len(traces) == 15
    assert {t["agent"] for t in traces} == set(REQUIRED_AGENT_NAMES)


def test_tanglish_workflow_compilation_dag_and_replay_verdicts() -> None:
    resp = client.post(
        "/ai/voice/command",
        json={
            "transcript": TANGLISH_CMD,
            "language_code": "ta-IN",
            "speak_readback": True,
        },
    )
    assert resp.status_code == 200
    data = resp.json()

    # Governance safety invariants
    assert data["status"] == "pending_approval"
    assert data["requires_approval"] is True
    assert data["requires_engineer_limit_approval"] is True

    spec = data["rule_spec"]
    assert spec["asset_id"] == "M-12"
    assert spec["signal"] == "vibration_mm_s"
    assert spec["duration_seconds"] == 300
    assert spec["threshold_ref"] is None  # NEVER invent operating limits!
    assert "notify_maintenance" in spec["actions"]
    assert "check_spare_parts" in spec["actions"]
    assert "create_sap_ticket" in spec["actions"]
    assert spec["plc_write_allowed"] is False

    # React Flow multi-agent DAG
    dag = data["dag"]
    assert len(dag["nodes"]) >= 6
    assert len(dag["edges"]) >= 5
    for node in dag["nodes"]:
        assert {"id", "type", "position", "data"} <= set(node.keys())
        assert {"x", "y"} <= set(node["position"].keys())
    for edge in dag["edges"]:
        assert {"id", "source", "target", "label"} <= set(edge.keys())

    # Isolated replay simulation verdicts
    sim = data["simulation"]
    assert sim["isolated_sandbox"] is True
    assert sim["side_effects"] is False
    assert sim["is_simulated_limit_only"] is True
    assert sim["verdicts"]["brief_spike"] == "SUPPRESSED"
    assert sim["verdicts"]["sustained_breach"] == "TRIGGERED"
    assert sim["verdicts"]["sensor_gap"] == "DATA_GAP_HELD"

    # Bulbul audio readback is a real valid WAV
    audio = data["readback_audio"]
    assert audio["provider"] == "sarvam_mock"
    raw_wav = base64.b64decode(audio["audio_base64"])
    with wave.open(io.BytesIO(raw_wav), "rb") as wf:
        assert wf.getnchannels() == 1
        assert wf.getframerate() == 16000
        assert wf.getnframes() > 0


def test_governance_blocks_invented_limits_and_self_approval() -> None:
    resp = client.post(
        "/ai/voice/command",
        json={
            "transcript": "Watch Machine 12 vibration for 5 minutes and notify maintenance",
            "language_code": "en-IN",
            "auto_approve": True,
            "requested_status": "active",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "pending_approval"
    assert data["requires_approval"] is True
    assert data["rule_spec"]["threshold_ref"] is None
    assert data["requires_engineer_limit_approval"] is True

    checks = {c["invariant"]: c for c in data["governance"]["checks"]}
    assert checks["no_invented_limits"]["passed"] is False
    assert checks["no_invented_limits"]["enforced"] is True
    assert checks["no_self_approval"]["passed"] is False
    assert checks["no_self_approval"]["enforced"] is True


@pytest.mark.parametrize(
    "unsafe_cmd",
    [
        "If Machine 12 vibration rises, stop the machine immediately and shut down",
        "Write holding register FC06 on PLC for M-12 and change setpoint to 900 rpm",
        "Override PLC safety interlock on press 3",
    ],
)
def test_governance_blocks_plc_writes(unsafe_cmd: str) -> None:
    resp = client.post("/ai/voice/command", json={"transcript": unsafe_cmd, "language_code": "en-IN"})
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "blocked_governance"
    assert data["governance"]["blocked"] is True
    assert any(v["code"] == "plc_write_forbidden" for v in data["governance"]["violations"])
    assert data["simulation"]["verdicts"]["sustained_breach"] == "BLOCKED"
    assert any(n["data"]["role"] == "veto" for n in data["dag"]["nodes"])


def test_governance_blocks_unauthorized_device_discovery() -> None:
    resp = client.post(
        "/ai/voice/command",
        json={"transcript": "Scan the subnet with nmap for unauthorized discovery of all PLCs"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "blocked_governance"
    assert any(
        v["code"] == "unauthorized_device_discovery_forbidden"
        for v in data["governance"]["violations"]
    )


def test_all_10_indian_languages_plus_english_translation_and_handover() -> None:
    expected_langs = [
        "ta-IN", "hi-IN", "kn-IN", "te-IN", "ml-IN",
        "mr-IN", "bn-IN", "gu-IN", "pa-IN", "or-IN", "en-IN",
    ]
    assert set(SUPPORTED_LANGUAGES.keys()) == set(expected_langs)

    for code in expected_langs:
        tr_resp = client.post(
            "/ai/translate",
            json={
                "text": "Safety Warning: Check bearing vibration and spare parts for ticket SAP-100042 [EXP-101].",
                "source_language_code": "en-IN",
                "target_language_code": code,
            },
        )
        assert tr_resp.status_code == 200
        tr_data = tr_resp.json()
        assert tr_data["target_language_code"] == code
        assert "SAP-100042" in tr_data["translated_text"]
        assert "[EXP-101]" in tr_data["translated_text"]
        assert tr_data["provider"] == "sarvam_mock"
        if code != "en-IN":
            assert tr_data["translated_text"] != tr_data["source_text"]

        ho_resp = client.post(
            "/ai/handover/brief",
            json={
                "asset_id": "M-12",
                "asset_name": "Hydraulic Press 12",
                "from_shift": "Shift A",
                "to_shift": "Shift B",
                "outgoing_owner": "Arun",
                "incoming_owner": "Priya",
                "language_code": code,
                "incidents": [{"metric": "vibration_mm_s", "peak_value": 9.4, "sustained_seconds": 360}],
                "tickets": [{"ticket_number": "SAP-100042"}],
                "citations": [{"id": "EXP-101", "title": "Bearing replacement note"}],
            },
        )
        assert ho_resp.status_code == 200
        ho_data = ho_resp.json()
        assert ho_data["language_code"] == code
        assert "SAP-100042" in ho_data["briefing"]
        assert "[EXP-101]" in ho_data["briefing"]
        raw_wav = base64.b64decode(ho_data["audio"]["audio_base64"])
        with wave.open(io.BytesIO(raw_wav), "rb") as wf:
            assert wf.getnframes() > 0


def test_industry_adaptation_proposal_pending_approval() -> None:
    resp = client.post(
        "/ai/adapt/propose",
        json={
            "industry": "pharmaceutical",
            "plant_name": "Pune BioPlant",
            "equipment": ["Reactor 1", "Blister Line 2"],
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "pending_engineer_approval"
    assert data["requires_engineer_limit_approval"] is True
    assert len(data["proposal"]["twin_schemas"]) == 2
    assert len(data["proposal"]["signal_mappings"]) >= 3
    assert len(data["proposal"]["draft_pipelines"]) >= 2
    for schema in data["proposal"]["twin_schemas"]:
        assert schema["status"] == "pending_engineer_approval"
        for sig in schema["signals"]:
            assert sig["approved_limit"] is None
            assert sig["requires_engineer_limit_approval"] is True


def test_diagnose_evidence_grounded_rca() -> None:
    resp = client.post(
        "/ai/diagnose",
        json={
            "asset_id": "M-12",
            "signal": "vibration_mm_s",
            "symptom": "Sustained bearing vibration spike on drive end",
            "current_value": 9.8,
            "citations": [{"id": "EXP-101", "title": "6205 bearing replacement"}],
            "language_code": "en-IN",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["asset_id"] == "M-12"
    assert len(data["hypotheses"]) >= 2
    assert len(data["citations"]) >= 1
    assert len(data["spare_parts"]) >= 1
    assert len(data["maintenance_steps"]) >= 3
    assert data["draft_sap_notification"]["status"] == "pending_approval"
    assert data["draft_sap_notification"]["auto_submitted"] is False


def test_document_extraction_text_multipart_and_pdf_stream() -> None:
    manual_text = """
    Hydraulic Press 12 Maintenance Manual
    WARNING: Apply LOTO Lockout/Tagout and verify zero energy before inspection.
    CAUTION: Hot surface hazard near bearing housing. Wear PPE gloves.
    Fault E-402: Excessive drive-end vibration detected. Stop and inspect bearing.
    Fault ALM-17: Oil temperature elevated warning.
    1. Isolate main breaker and verify pressure relief valve is open.
    2. Inspect bearing housing and measure bolt torque.
    3. Replace worn bearing using spare part SKF-6205 qty: 2.
    4. Lubricate assembly with GRS-LGMT2 grease cartridge qty: 1.
    """
    resp = client.post(
        "/ai/documents/extract",
        json={"text": manual_text, "filename": "press12_manual.txt", "asset_id": "M-12"},
    )
    assert resp.status_code == 200
    data = resp.json()
    fault_codes = {f["code"] for f in data["fault_codes"]}
    assert "E-402" in fault_codes
    assert "ALM-17" in fault_codes
    assert len(data["safety_warnings"]) >= 2
    assert len(data["repair_steps"]) >= 3
    part_nums = {p["part_number"] for p in data["spare_parts"]}
    assert "SKF-6205" in part_nums
    assert "GRS-LGMT2" in part_nums
    assert data["provider"] == "sarvam_mock"

    # Multipart upload with synthetic FlateDecode PDF bytes
    pdf_body = zlib.compress(b"BT (Fault E-509: Bearing drift) Tj (WARNING: Use LOTO) Tj (Replace SKF-6205) Tj ET")
    fake_pdf = b"%PDF-1.4\n1 0 obj\n<< /Length " + str(len(pdf_body)).encode() + b" >>\nstream\n" + pdf_body + b"\nendstream\nendobj\n"
    mp_resp = client.post(
        "/ai/documents/extract",
        files={"file": ("sop.pdf", fake_pdf, "application/pdf")},
        data={"asset_id": "M-12"},
    )
    assert mp_resp.status_code == 200
    mp_data = mp_resp.json()
    assert mp_data["extraction_method"] == "pdf_heuristic"
    assert any(f["code"] == "E-509" for f in mp_data["fault_codes"])
    assert any("LOTO" in w for w in mp_data["safety_warnings"])
    assert any(p["part_number"] == "SKF-6205" for p in mp_data["spare_parts"])


def test_trace_capture_and_filtering() -> None:
    r1 = client.post("/ai/voice/command", json={"transcript": TANGLISH_CMD, "language_code": "ta-IN"})
    assert r1.status_code == 200
    run_id = r1.json()["run_id"]

    tr_all = client.get("/ai/traces?limit=50")
    assert tr_all.status_code == 200
    assert tr_all.json()["count"] >= 5

    tr_run = client.get(f"/ai/traces?run_id={run_id}")
    assert tr_run.status_code == 200
    items = tr_run.json()["traces"]
    assert len(items) >= 5
    for item in items:
        assert {
            "trace_id",
            "run_id",
            "agent",
            "action",
            "input_summary",
            "output_summary",
            "citations",
            "governance_checks",
            "latency_ms",
            "timestamp",
        } <= set(item.keys())

    tr_gov = client.get("/ai/traces?agent=GovernanceAgent")
    assert tr_gov.status_code == 200
    assert tr_gov.json()["count"] >= 1
    assert tr_gov.json()["traces"][0]["agent"] == "GovernanceAgent"


def test_live_provider_flag_when_configured(monkeypatch: pytest.MonkeyPatch) -> None:
    live_settings = SarvamSettings(api_key="sk_test_real_key_123456", demo_mock_ai=False)
    live_client = SarvamUnifiedClient(live_settings)
    assert live_client.active_provider == "sarvam_live"

    class _FakeResp:
        status_code = 200

        def raise_for_status(self) -> None:
            return None

        def json(self) -> dict:
            return {"translated_text": "அதிர்வு சோதனை SAP-100042"}

    class _FakeHttpxClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def post(self, *args, **kwargs):
            return _FakeResp()

    monkeypatch.setattr("agent_service.sarvam.httpx.Client", _FakeHttpxClient)
    out = live_client.translate(
        text="Vibration check SAP-100042",
        source_language_code="en-IN",
        target_language_code="ta-IN",
    )
    assert out["provider"] == "sarvam_live"
    assert "SAP-100042" in out["translated_text"]

    # Ensure workflow compiler still refuses to invent limits even with explicit threshold absent
    compiled = compile_voice_workflow(TANGLISH_CMD, language_code="ta-IN", sarvam_client=SarvamUnifiedClient(SarvamSettings(demo_mock_ai=True)))
    assert compiled["rule_spec"]["threshold_ref"] is None
    assert compiled["rule_spec"]["requires_engineer_limit_approval"] is True


def _validate_synthesized_machine(m: dict) -> None:
    allowed_shapes = {"box", "cylinder", "cone", "torus", "sphere"}
    allowed_materials = {
        "steel_brushed", "cast_iron", "enamel_industrial", "safety_accent",
        "glass", "rubber_conveyor", "copper_coil", "emissive_beacon",
    }
    allowed_anims = {
        "none", "reciprocate_y", "rotate_y", "rotate_z", "pulse_emissive", "conveyor_scroll",
    }
    assert {"asset_code", "name", "industry", "archetype", "floor_position", "geometry_spec", "recommended_signals", "connector_hint", "kg_links"} <= set(m.keys())
    assert len(m["floor_position"]) == 2
    spec = m["geometry_spec"]
    prims = spec["primitives"]
    assert 6 <= len(prims) <= 15
    for p in prims:
        assert p["shape"] in allowed_shapes
        assert p["material"] in allowed_materials
        assert p["animation"] in allowed_anims
        assert len(p["dimensions"]) == 3
        assert len(p["position"]) == 3
        assert len(p["rotation"]) == 3
    assert len(spec["sensor_pins"]) >= 2
    for pin in spec["sensor_pins"]:
        assert {"signal_name", "unit", "label", "position"} <= set(pin.keys())
        assert len(pin["position"]) == 3
    assert len(spec["bounding_box"]) == 3
    assert len(m["recommended_signals"]) >= 2
    for sig in m["recommended_signals"]:
        assert sig["limit_status"] == "pending_engineer_approval"
    assert {"protocol", "endpoint_hint", "register_or_node_map"} <= set(m["connector_hint"].keys())
    assert {"dependencies", "spare_parts", "matched_lessons"} <= set(m["kg_links"].keys())


def test_twin_synthesize_text_line_and_geometry_spec() -> None:
    resp = client.post(
        "/ai/twin/synthesize",
        json={
            "description": "5-Axis CNC Machining Center with Loader Conveyor for precision aerospace parts",
            "language": "en-IN",
            "industry": "electronics",
        },
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["provider"] == "sarvam_mock"
    assert data["limits_pending_engineer_approval"] is True
    assert data["plc_write_forbidden"] is True
    assert data["status"] == "pending_engineer_approval"
    assert data["governance"]["limits_pending_engineer_approval"] is True
    assert len(data["machines"]) == 2
    archetypes = {m["archetype"] for m in data["machines"]}
    assert archetypes == {"cnc", "conveyor"}
    for m in data["machines"]:
        _validate_synthesized_machine(m)
        for sig in m["recommended_signals"]:
            assert sig["proposed_limit"] is None  # Never invent operating limits!
    # Verify automatic KG dependency link between CNC and loader conveyor
    assert data["machines"][0]["asset_code"] in data["machines"][1]["kg_links"]["dependencies"]


def test_twin_synthesize_image_plus_text_and_tamil_input() -> None:
    # Minimal valid 1x1 PNG header bytes encoded as base64 data URL
    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde"
    b64_img = "data:image/png;base64," + base64.b64encode(png_bytes).decode("ascii")

    resp_img = client.post(
        "/ai/twin/synthesize",
        json={
            "description": "Pharma Bioreactor vessel line with nameplate warning",
            "image_base64": b64_img,
            "image_filename": "bioreactor_nameplate.png",
            "industry": "pharmaceutical",
        },
    )
    assert resp_img.status_code == 200
    img_data = resp_img.json()
    assert img_data["image_analysis"]["has_image"] is True
    assert img_data["image_analysis"]["mime_type"] == "image/png"
    assert img_data["machines"][0]["archetype"] == "reactor"
    _validate_synthesized_machine(img_data["machines"][0])

    # Tamil multilingual input
    resp_ta = client.post(
        "/ai/twin/synthesize",
        json={
            "description": "பிரஸ் மற்றும் கன்வேயர் வரிசை உருவாக்கவும்",
            "language": "ta-IN",
        },
    )
    assert resp_ta.status_code == 200
    ta_data = resp_ta.json()
    assert ta_data["language"] == "ta-IN"
    assert ta_data["limits_pending_engineer_approval"] is True
    assert len(ta_data["machines"]) == 2
    assert {m["archetype"] for m in ta_data["machines"]} == {"press", "conveyor"}
    for m in ta_data["machines"]:
        _validate_synthesized_machine(m)

    # Governance blocks PLC write attempt inside synthesis description
    resp_bad = client.post(
        "/ai/twin/synthesize",
        json={"description": "Build a hydraulic press and write holding register FC06 to stop machine"},
    )
    assert resp_bad.status_code == 200
    bad_data = resp_bad.json()
    assert bad_data["status"] == "blocked_governance"
    assert bad_data["governance"]["blocked"] is True
    assert bad_data["governance"]["limits_pending_engineer_approval"] is True
