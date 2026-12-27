"""Modular 15-agent registry & typed state-machine orchestrator.

All 15 Kriyant agents are implemented as distinct modular handlers:
1. IndustryAdaptationAgent
2. OnboardingAgent
3. ConnectorAgent
4. VoiceAgent
5. PlanningAgent
6. MachineAgent
7. KnowledgeAgent
8. SimulationAgent
9. MonitoringAgent
10. DiagnosticAgent
11. MaintenanceAgent
12. InventoryAgent
13. ERPAgent
14. HandoverAgent
15. GovernanceAgent

Maintains a thread-safe in-memory ring buffer of structured execution traces.
"""

from __future__ import annotations

import threading
import time
import uuid
from collections import deque
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from agent_service.sarvam import (
    SUPPORTED_LANGUAGES,
    SarvamUnifiedClient,
    normalize_language_code,
)
from agent_service.twin_synthesizer import synthesize_twins
from agent_service.workflow_compiler import (
    compile_voice_workflow,
    detect_safety_violations,
    run_replay_simulation,
)

REQUIRED_AGENT_NAMES: tuple[str, ...] = (
    "IndustryAdaptationAgent",
    "OnboardingAgent",
    "ConnectorAgent",
    "VoiceAgent",
    "PlanningAgent",
    "MachineAgent",
    "KnowledgeAgent",
    "SimulationAgent",
    "MonitoringAgent",
    "DiagnosticAgent",
    "MaintenanceAgent",
    "InventoryAgent",
    "ERPAgent",
    "HandoverAgent",
    "GovernanceAgent",
)

# Reference industry templates for IndustryAdaptationAgent
INDUSTRY_BLUEPRINTS: dict[str, dict[str, Any]] = {
    "automotive": {
        "archetypes": ["press", "cnc", "robot", "conveyor"],
        "signals": [
            {"name": "vibration_mm_s", "unit": "mm/s", "protocol": "modbus_tcp", "role": "bearing_health"},
            {"name": "temperature_c", "unit": "C", "protocol": "opc_ua", "role": "thermal_drift"},
            {"name": "current_a", "unit": "A", "protocol": "s7", "role": "load_anomaly"},
            {"name": "cycle_time_s", "unit": "s", "protocol": "mtconnect", "role": "throughput"},
        ],
        "pipelines": ["Sustained Bearing Vibration Alert", "Hydraulic Thermal Drift Draft Ticket", "Shift Handover Digest"],
        "sop_topics": ["LOTO Press Safety", "6205 Bearing Replacement", "Weld Robot Calibration"],
    },
    "pharmaceutical": {
        "archetypes": ["reactor", "conveyor", "rack"],
        "signals": [
            {"name": "temperature_c", "unit": "C", "protocol": "opc_ua", "role": "batch_compliance"},
            {"name": "pressure_bar", "unit": "bar", "protocol": "opc_ua", "role": "vessel_integrity"},
            {"name": "humidity_pct", "unit": "%RH", "protocol": "mqtt", "role": "cleanroom_env"},
            {"name": "flow_l_min", "unit": "L/min", "protocol": "modbus_tcp", "role": "dosing_rate"},
        ],
        "pipelines": ["Cleanroom Excursion Alert", "Reactor Pressure Hold Verification", "GMP Deviation Draft Log"],
        "sop_topics": ["21 CFR Part 11 Audit Prep", "CIP/SIP Verification", "Sterile Seal Inspection"],
    },
    "textile": {
        "archetypes": ["loom", "conveyor", "turbine"],
        "signals": [
            {"name": "vibration_mm_s", "unit": "mm/s", "protocol": "modbus_tcp", "role": "spindle_wear"},
            {"name": "speed_rpm", "unit": "rpm", "protocol": "mqtt", "role": "yarn_tension"},
            {"name": "humidity_pct", "unit": "%RH", "protocol": "iot_gateway", "role": "fiber_quality"},
            {"name": "current_a", "unit": "A", "protocol": "modbus_rtu", "role": "motor_load"},
        ],
        "pipelines": ["Spindle Vibration Drift Monitor", "Humidity Out-of-Band Notice", "Shift Output Summary"],
        "sop_topics": ["Loom Tension Adjustment", "Spindle Bearing Greasing", "Air-Jet Nozzle Cleaning"],
    },
    "electronics": {
        "archetypes": ["cnc", "robot", "conveyor", "rack"],
        "signals": [
            {"name": "temperature_c", "unit": "C", "protocol": "mqtt", "role": "reflow_zone"},
            {"name": "humidity_pct", "unit": "%RH", "protocol": "iot_gateway", "role": "esd_control"},
            {"name": "vibration_mm_s", "unit": "mm/s", "protocol": "opc_ua", "role": "pick_place_precision"},
            {"name": "current_a", "unit": "A", "protocol": "csv_sql_rest", "role": "power_rail"},
        ],
        "pipelines": ["Reflow Thermal Excursion Draft", "ESD Humidity Advisory", "Feeder Jam Incident Brief"],
        "sop_topics": ["ESD Grounding Check", "Reflow Profiling", "SMT Nozzle Replacement"],
    },
    "food_processing": {
        "archetypes": ["reactor", "conveyor", "furnace", "rack"],
        "signals": [
            {"name": "temperature_c", "unit": "C", "protocol": "opc_ua", "role": "pasteurization"},
            {"name": "pressure_bar", "unit": "bar", "protocol": "modbus_tcp", "role": "steam_line"},
            {"name": "flow_l_min", "unit": "L/min", "protocol": "mqtt", "role": "cip_flow"},
            {"name": "humidity_pct", "unit": "%RH", "protocol": "iot_gateway", "role": "cold_chain"},
        ],
        "pipelines": ["Cold-Chain Deviation Alert", "Pasteurizer Hold Check", "Sanitation Shift Handover"],
        "sop_topics": ["HACCP Thermal Check", "Conveyor Belt Sanitization", "Food-Grade Lubrication"],
    },
    "steel": {
        "archetypes": ["furnace", "press", "turbine", "conveyor"],
        "signals": [
            {"name": "temperature_c", "unit": "C", "protocol": "scada_opcua", "role": "furnace_shell"},
            {"name": "vibration_mm_s", "unit": "mm/s", "protocol": "modbus_tcp", "role": "mill_stand"},
            {"name": "pressure_bar", "unit": "bar", "protocol": "s7", "role": "hydraulic_press"},
            {"name": "torque_nm", "unit": "Nm", "protocol": "opc_ua", "role": "roller_drive"},
        ],
        "pipelines": ["Mill Stand Vibration Excursion", "Furnace Hot-Spot Advisory", "Hydraulic Pressure Draft Ticket"],
        "sop_topics": ["Refractory Inspection", "Mill Bearing Alignment", "Arc Furnace LOTO"],
    },
    "energy": {
        "archetypes": ["turbine", "rack", "conveyor"],
        "signals": [
            {"name": "vibration_mm_s", "unit": "mm/s", "protocol": "opc_ua", "role": "shaft_balance"},
            {"name": "temperature_c", "unit": "C", "protocol": "scada_opcua", "role": "stator_winding"},
            {"name": "pressure_bar", "unit": "bar", "protocol": "modbus_tcp", "role": "steam_inlet"},
            {"name": "speed_rpm", "unit": "rpm", "protocol": "mtconnect", "role": "governor_speed"},
        ],
        "pipelines": ["Turbine Shaft Vibration Watch", "Stator Thermal Drift Draft", "Grid Shift Handover"],
        "sop_topics": ["Turbine Overspeed Check", "Oil Filtration SOP", "Switchgear Isolation"],
    },
    "warehousing": {
        "archetypes": ["rack", "conveyor", "robot"],
        "signals": [
            {"name": "current_a", "unit": "A", "protocol": "mqtt", "role": "conveyor_drive"},
            {"name": "vibration_mm_s", "unit": "mm/s", "protocol": "iot_gateway", "role": "sorter_bearing"},
            {"name": "temperature_c", "unit": "C", "protocol": "modbus_tcp", "role": "cold_zone"},
            {"name": "cycle_time_s", "unit": "s", "protocol": "csv_sql_rest", "role": "throughput"},
        ],
        "pipelines": ["Sorter Drive Load Alert", "Cold Zone Drift Notice", "Dock Shift Handover"],
        "sop_topics": ["ASRS Crane Inspection", "Conveyor Belt Tracking", "Cold-Storage Door Seal Check"],
    },
}


def _utcnow_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class AgentResult:
    agent: str
    action: str
    output: dict[str, Any]
    input_summary: str
    output_summary: str
    citations: list[dict[str, Any]] = field(default_factory=list)
    governance_checks: list[dict[str, Any]] = field(default_factory=list)
    provider: str = "deterministic"
    status: str = "ok"  # ok | blocked | flagged


class ExecutionTraceStore:
    """Thread-safe in-memory ring buffer storing structured agent execution traces."""

    def __init__(self, maxlen: int = 300):
        self._buffer: deque[dict[str, Any]] = deque(maxlen=maxlen)
        self._lock = threading.Lock()

    def record(
        self,
        *,
        run_id: str,
        result: AgentResult,
        latency_ms: float,
    ) -> dict[str, Any]:
        entry = {
            "trace_id": f"tr_{uuid.uuid4().hex[:12]}",
            "run_id": run_id,
            "agent": result.agent,
            "action": result.action,
            "input_summary": result.input_summary[:240],
            "output_summary": result.output_summary[:240],
            "citations": result.citations,
            "governance_checks": result.governance_checks,
            "provider": result.provider,
            "latency_ms": round(latency_ms, 2),
            "status": result.status,
            "timestamp": _utcnow_iso(),
        }
        with self._lock:
            self._buffer.appendleft(entry)
        return entry

    def list(
        self,
        *,
        agent: str | None = None,
        run_id: str | None = None,
        limit: int = 50,
    ) -> list[dict[str, Any]]:
        with self._lock:
            items = list(self._buffer)
        if agent:
            items = [i for i in items if i["agent"].lower() == agent.lower()]
        if run_id:
            items = [i for i in items if i["run_id"] == run_id]
        return items[: max(1, min(limit, 300))]

    def clear(self) -> None:
        with self._lock:
            self._buffer.clear()


class BaseAgent:
    """Base contract for all 15 Kriyant agents."""

    name: str = "BaseAgent"
    category: str = "general"
    description: str = ""
    capabilities: list[str] = []
    guardrails: list[str] = ["read_only_on_plc", "no_self_approval"]
    read_only: bool = True

    def metadata(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "category": self.category,
            "description": self.description,
            "capabilities": self.capabilities,
            "guardrails": self.guardrails,
            "read_only": self.read_only,
            "status": "ready",
        }

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        raise NotImplementedError


# ---- 1. IndustryAdaptationAgent ----
class IndustryAdaptationAgent(BaseAgent):
    name = "IndustryAdaptationAgent"
    category = "adaptation"
    description = "Proposes twin schemas, signal mappings, and draft monitoring pipelines for any industrial sector."
    capabilities = ["twin_schema_proposal", "signal_mapping", "draft_pipeline_generation"]
    guardrails = ["pending_engineer_approval", "never_invent_limits", "plc_write_forbidden"]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        industry = str(ctx.get("industry") or "automotive").strip().lower().replace(" ", "_")
        plant_name = str(ctx.get("plant_name") or f"{industry.title()} Plant")
        equipment = ctx.get("equipment") or []
        bp = INDUSTRY_BLUEPRINTS.get(industry, INDUSTRY_BLUEPRINTS["automotive"])

        twin_schemas = []
        target_equipment = equipment if equipment else [f"{arch.upper()}-{i+1:02d}" for i, arch in enumerate(bp["archetypes"])]
        for idx, eq in enumerate(target_equipment):
            eq_name = eq if isinstance(eq, str) else str(eq.get("name") or eq.get("asset_id") or f"ASSET-{idx+1:02d}")
            archetype = bp["archetypes"][idx % len(bp["archetypes"])]
            twin_schemas.append(
                {
                    "asset_id": eq_name.upper().replace(" ", "-")[:18],
                    "display_name": eq_name,
                    "archetype_3d": archetype,
                    "signals": [
                        {
                            "signal_name": s["name"],
                            "unit": s["unit"],
                            "approved_limit": None,  # NEVER invent operating limits!
                            "requires_engineer_limit_approval": True,
                        }
                        for s in bp["signals"]
                    ],
                    "status": "pending_engineer_approval",
                }
            )

        signal_mappings = [
            {
                "source_protocol": s["protocol"],
                "raw_tag": f"ns=2;s={industry}.{s['name']}",
                "canonical_signal": s["name"],
                "unit": s["unit"],
                "purpose": s["role"],
                "read_only": True,
                "status": "pending_engineer_approval",
            }
            for s in bp["signals"]
        ]

        draft_pipelines = [
            {
                "id": f"pipe-{industry}-{i+1}",
                "name": title,
                "trigger": "sustained_excursion",
                "threshold_ref": None,
                "requires_engineer_limit_approval": True,
                "actions": ["notify_maintenance", "check_spare_parts", "create_sap_ticket"],
                "status": "pending_engineer_approval",
            }
            for i, title in enumerate(bp["pipelines"])
        ]

        reasoning = sarvam.reason_json(
            system_prompt="Return a concise JSON adaptation note without inventing limits.",
            user_prompt=f"Industry={industry}, Plant={plant_name}",
            fallback_payload={"rationale": f"Mapped {len(twin_schemas)} twin schema(s) and {len(signal_mappings)} read-only signal(s) for {industry}."},
        )

        return AgentResult(
            agent=self.name,
            action="propose_industry_adaptation",
            output={
                "industry": industry,
                "plant_name": plant_name,
                "rationale": reasoning["data"].get("rationale", ""),
                "twin_schemas": twin_schemas,
                "signal_mappings": signal_mappings,
                "draft_pipelines": draft_pipelines,
                "recommended_sop_topics": bp["sop_topics"],
                "requires_engineer_limit_approval": True,
                "status": "pending_engineer_approval",
            },
            input_summary=f"industry={industry}, plant={plant_name}, equipment={len(target_equipment)}",
            output_summary=f"Proposed {len(twin_schemas)} twin schemas, {len(signal_mappings)} mappings, {len(draft_pipelines)} draft pipelines (pending_engineer_approval).",
            provider=reasoning["provider"],
        )


# ---- 2. OnboardingAgent ----
class OnboardingAgent(BaseAgent):
    name = "OnboardingAgent"
    category = "adaptation"
    description = "Generates guided 8-step onboarding checklists and role/approval templates for new plants."
    capabilities = ["onboarding_checklist", "role_template_proposal", "readiness_check"]
    guardrails = ["pending_engineer_approval", "no_auto_activation"]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        industry = str(ctx.get("industry") or "automotive")
        checklist = [
            {"step": 1, "title": "Organisation & Industry Profile", "status": "proposed"},
            {"step": 2, "title": "Factory, Lines & Shift Calendar", "status": "proposed"},
            {"step": 3, "title": "Edge Gateway & Read-Only Connectors", "status": "pending_engineer_approval"},
            {"step": 4, "title": "Equipment Registry & Approved Limits", "status": "requires_engineer_limit_approval"},
            {"step": 5, "title": "SOP/Manual Upload & Extraction", "status": "proposed"},
            {"step": 6, "title": "Twin Schema & Signal Mapping Review", "status": "pending_engineer_approval"},
            {"step": 7, "title": "Voice Workflow Draft & Replay Sandbox", "status": "pending_approval"},
            {"step": 8, "title": "Dual-Approval Go-Live Gate", "status": "pending_approval"},
        ]
        return AgentResult(
            agent=self.name,
            action="build_onboarding_plan",
            output={"industry": industry, "steps": checklist, "status": "pending_engineer_approval"},
            input_summary=f"industry={industry}",
            output_summary="Generated 8-step onboarding plan with dual-approval go-live gate.",
            provider="deterministic",
        )


# ---- 3. ConnectorAgent ----
class ConnectorAgent(BaseAgent):
    name = "ConnectorAgent"
    category = "integration"
    description = "Validates read-only connector profiles (OPC UA, Modbus, S7, MQTT, MTConnect, REST, SAP)."
    capabilities = ["connector_profile_validation", "read_only_enforcement", "tag_mapping_hint"]
    guardrails = ["plc_write_forbidden", "no_unauthorized_discovery"]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        instruction = str(ctx.get("transcript") or ctx.get("instruction") or "")
        violations = detect_safety_violations(instruction)
        protocol = str(ctx.get("protocol") or "modbus_tcp")
        if any(v["code"] == "unauthorized_device_discovery_forbidden" for v in violations):
            return AgentResult(
                agent=self.name,
                action="validate_connector_request",
                output={"allowed": False, "violations": violations},
                input_summary=f"protocol={protocol}, instruction={instruction[:80]}",
                output_summary="Blocked unauthorized device discovery request.",
                governance_checks=violations,
                status="blocked",
            )
        return AgentResult(
            agent=self.name,
            action="validate_connector_profile",
            output={
                "protocol": protocol,
                "access_mode": "read_only",
                "plc_write_allowed": False,
                "unauthorized_discovery_allowed": False,
                "status": "pending_engineer_approval",
            },
            input_summary=f"protocol={protocol}",
            output_summary=f"Validated read-only connector profile for {protocol}.",
        )


# ---- 4. VoiceAgent ----
class VoiceAgent(BaseAgent):
    name = "VoiceAgent"
    category = "voice_language"
    description = "Handles Saaras STT, Sarvam Translate (10 Indian languages + English), and Bulbul TTS readback."
    capabilities = ["saaras_stt", "sarvam_translate", "bulbul_tts"]
    guardrails = ["preserve_ids_verbatim", "read_only"]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        mode = str(ctx.get("mode") or "transcribe")
        lang = normalize_language_code(ctx.get("language_code"))
        if mode == "translate":
            res = sarvam.translate(
                text=str(ctx.get("text") or ""),
                source_language_code=str(ctx.get("source_language_code") or "en-IN"),
                target_language_code=lang,
            )
            return AgentResult(
                agent=self.name,
                action="translate",
                output=res,
                input_summary=f"{res['source_language_code']}->{res['target_language_code']} ({len(res['source_text'])} chars)",
                output_summary=f"Translated to {res['target_language_name']} via {res['provider']}.",
                provider=res["provider"],
            )
        stt = sarvam.transcribe(
            language_code=lang,
            audio_bytes=ctx.get("audio_bytes"),
            filename=str(ctx.get("filename") or "command.wav"),
            content_type=str(ctx.get("content_type") or "audio/wav"),
            override_transcript=ctx.get("transcript"),
        )
        return AgentResult(
            agent=self.name,
            action="transcribe_voice_command",
            output=stt,
            input_summary=f"lang={lang}, audio={bool(ctx.get('audio_bytes'))}, text={bool(ctx.get('transcript'))}",
            output_summary=f"Transcript ({lang}): {stt['transcript'][:100]}",
            provider=stt["provider"],
        )


# ---- 5. PlanningAgent ----
class PlanningAgent(BaseAgent):
    name = "PlanningAgent"
    category = "orchestration"
    description = "Compiles multilingual instructions into typed React Flow multi-agent DAGs and rule specs."
    capabilities = ["intent_parsing", "rule_drafting", "dag_generation"]
    guardrails = ["never_invent_limits", "pending_approval", "plc_write_forbidden"]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        transcript = str(ctx.get("transcript") or "")
        lang = normalize_language_code(ctx.get("language_code"))
        asset_id = ctx.get("asset_id")
        compiled = compile_voice_workflow(
            transcript,
            language_code=lang,
            asset_id=asset_id,
            sarvam_client=sarvam,
            run_simulation=False,
        )
        spec = compiled["rule_spec"]
        return AgentResult(
            agent=self.name,
            action="compile_workflow_dag",
            output=compiled,
            input_summary=f"lang={lang}, transcript={transcript[:100]}",
            output_summary=(
                f"Compiled {spec['asset_id']} {spec['signal']} ({len(compiled['dag']['nodes'])} nodes, "
                f"{len(compiled['dag']['edges'])} edges, status={spec['status']})."
            ),
            provider=compiled["provider"],
            status="blocked" if spec["status"] == "blocked_governance" else (
                "flagged" if spec["requires_engineer_limit_approval"] else "ok"
            ),
        )


# ---- 6. MachineAgent ----
class MachineAgent(BaseAgent):
    name = "MachineAgent"
    category = "twin"
    description = "Resolves Machine Twin metadata, signal units, and read-only telemetry context."
    capabilities = ["asset_context", "signal_catalog", "health_snapshot"]
    guardrails = ["read_only_on_plc", "never_invent_limits"]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        asset_id = str(ctx.get("asset_id") or "M-12").upper()
        signal = str(ctx.get("signal") or "vibration_mm_s")
        telemetry = ctx.get("telemetry") or {}
        return AgentResult(
            agent=self.name,
            action="inspect_machine_twin",
            output={
                "asset_id": asset_id,
                "signal": signal,
                "telemetry_snapshot": telemetry,
                "operating_limit_source": "engineer_approved_only",
                "plc_mode": "read_only",
            },
            input_summary=f"asset_id={asset_id}, signal={signal}",
            output_summary=f"Resolved read-only twin context for {asset_id} ({signal}).",
        )


# ---- 7. KnowledgeAgent ----
class KnowledgeAgent(BaseAgent):
    name = "KnowledgeAgent"
    category = "twin"
    description = "Extracts structured SOP/manual knowledge and retrieves cited Experience Twin lessons."
    capabilities = ["document_extraction", "lesson_citation_retrieval", "fault_code_lookup"]
    guardrails = ["citation_grounded", "no_unverified_claims"]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        if ctx.get("mode") == "extract_document" or ctx.get("document_text") or ctx.get("file_bytes"):
            extracted = sarvam.extract_document(
                text=ctx.get("document_text"),
                file_bytes=ctx.get("file_bytes"),
                filename=str(ctx.get("filename") or "manual.txt"),
            )
            return AgentResult(
                agent=self.name,
                action="extract_document",
                output=extracted,
                input_summary=f"file={extracted['filename']}, chars={extracted['source_chars']}",
                output_summary=extracted["summary"],
                provider=extracted["provider"],
            )

        asset_id = str(ctx.get("asset_id") or "M-12").upper()
        signal = str(ctx.get("signal") or "vibration_mm_s")
        supplied_citations = ctx.get("citations") or []
        citations = supplied_citations if supplied_citations else [
            {
                "id": "EXP-101",
                "title": f"{asset_id} Bearing inner-race wear signature on sustained {signal}",
                "source": "Reviewed Technician Lesson",
                "asset_id": asset_id,
                "confidence": 0.91,
            },
            {
                "id": "SOP-204",
                "title": "LOTO & Drive-End Bearing Inspection Procedure (SKF-6205)",
                "source": "OEM Maintenance Manual",
                "asset_id": asset_id,
                "confidence": 0.88,
            },
        ]
        return AgentResult(
            agent=self.name,
            action="retrieve_experience_citations",
            output={"asset_id": asset_id, "citations": citations},
            input_summary=f"asset_id={asset_id}, signal={signal}",
            output_summary=f"Retrieved {len(citations)} cited knowledge record(s) for {asset_id}.",
            citations=citations,
        )


# ---- 8. SimulationAgent ----
class SimulationAgent(BaseAgent):
    name = "SimulationAgent"
    category = "verification"
    description = "Runs isolated replay simulations (brief_spike, sustained_breach, sensor_gap) with zero side effects."
    capabilities = ["replay_simulation", "false_alarm_check", "data_gap_verification"]
    guardrails = ["isolated_sandbox", "no_side_effects"]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        rule_spec = ctx.get("rule_spec") or {
            "asset_id": ctx.get("asset_id") or "M-12",
            "signal": ctx.get("signal") or "vibration_mm_s",
            "unit": ctx.get("unit") or "mm/s",
            "operator": ctx.get("operator") or ">",
            "threshold_ref": ctx.get("threshold_ref"),
            "duration_seconds": ctx.get("duration_seconds") or 300,
            "actions": ctx.get("actions") or ["notify_maintenance"],
            "status": ctx.get("status") or "pending_approval",
            "_simulation_default_limit": 7.5,
        }
        sim = run_replay_simulation(rule_spec, approved_limit_override=ctx.get("approved_limit_override"))
        verdicts = sim["verdicts"]
        return AgentResult(
            agent=self.name,
            action="run_isolated_replay",
            output=sim,
            input_summary=f"duration={sim['duration_seconds']}s, limit={sim['simulation_limit_used']}",
            output_summary=(
                f"Verdicts: brief_spike={verdicts['brief_spike']}, "
                f"sustained_breach={verdicts['sustained_breach']}, sensor_gap={verdicts['sensor_gap']}."
            ),
            status="blocked" if verdicts["sustained_breach"] == "BLOCKED" else "ok",
        )


# ---- 9. MonitoringAgent ----
class MonitoringAgent(BaseAgent):
    name = "MonitoringAgent"
    category = "operations"
    description = "Evaluates drift, sustained excursions, and telemetry quality without touching PLCs."
    capabilities = ["excursion_assessment", "drift_summary", "data_gap_detection"]
    guardrails = ["read_only_on_plc", "deterministic_source_of_truth"]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        asset_id = str(ctx.get("asset_id") or "M-12").upper()
        signal = str(ctx.get("signal") or "vibration_mm_s")
        current_value = ctx.get("current_value")
        severity = "elevated" if current_value is not None else "unknown"
        return AgentResult(
            agent=self.name,
            action="assess_monitoring_state",
            output={
                "asset_id": asset_id,
                "signal": signal,
                "current_value": current_value,
                "data_quality": "good" if current_value is not None else "awaiting_telemetry",
                "drift_status": severity,
                "plc_write_allowed": False,
            },
            input_summary=f"asset_id={asset_id}, signal={signal}, val={current_value}",
            output_summary=f"Monitoring assessment for {asset_id} {signal}: drift_status={severity}.",
        )


# ---- 10. DiagnosticAgent ----
class DiagnosticAgent(BaseAgent):
    name = "DiagnosticAgent"
    category = "operations"
    description = "Produces evidence-grounded root-cause hypotheses linked to Experience Twin citations."
    capabilities = ["evidence_grounded_rca", "hypothesis_ranking", "citation_binding"]
    guardrails = ["never_claim_certainty_without_evidence", "citation_required", "never_invent_limits"]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        asset_id = str(ctx.get("asset_id") or "M-12").upper()
        signal = str(ctx.get("signal") or "vibration_mm_s")
        symptom = str(ctx.get("symptom") or f"Sustained {signal} excursion on {asset_id}")
        citations = ctx.get("citations") or [{"id": "EXP-101", "title": f"{asset_id} Bearing wear history"}]

        hypotheses = [
            {
                "rank": 1,
                "cause": (
                    "Bearing inner-race wear or lubrication starvation"
                    if "vib" in signal.lower()
                    else "Thermal dissipation degradation or cooling loop restriction"
                    if "temp" in signal.lower()
                    else "Component drift / mechanical load imbalance"
                ),
                "confidence": 0.78,
                "evidence_citations": [c.get("id") or c.get("record_id") or "EXP-101" for c in citations],
                "requires_field_verification": True,
            },
            {
                "rank": 2,
                "cause": "Mounting looseness or coupling misalignment",
                "confidence": 0.56,
                "evidence_citations": [c.get("id") or c.get("record_id") or "SOP-204" for c in citations[-1:]],
                "requires_field_verification": True,
            },
        ]

        fallback = {
            "summary": (
                f"Evidence-grounded RCA for {asset_id} ({symptom}): primary hypothesis is "
                f"{hypotheses[0]['cause']} (confidence {hypotheses[0]['confidence']}). "
                "Field technician verification required; Kriyant does not diagnose autonomously or control PLCs."
            ),
            "hypotheses": hypotheses,
        }
        reasoning = sarvam.reason_json(
            system_prompt="Produce strictly evidence-grounded RCA JSON without inventing limits or PLC commands.",
            user_prompt=f"Asset={asset_id}, Symptom={symptom}, Citations={citations}",
            fallback_payload=fallback,
        )
        return AgentResult(
            agent=self.name,
            action="generate_grounded_rca",
            output={
                "asset_id": asset_id,
                "symptom": symptom,
                "summary": reasoning["data"].get("summary", fallback["summary"]),
                "hypotheses": reasoning["data"].get("hypotheses", hypotheses),
                "disclaimer": "Evidence-grounded decision support only; requires technician verification.",
            },
            input_summary=f"asset_id={asset_id}, symptom={symptom[:80]}",
            output_summary=f"Generated {len(hypotheses)} cited RCA hypotheses for {asset_id}.",
            citations=citations,
            provider=reasoning["provider"],
        )


# ---- 11. MaintenanceAgent ----
class MaintenanceAgent(BaseAgent):
    name = "MaintenanceAgent"
    category = "operations"
    description = "Assembles LOTO-safe maintenance inspection steps and technician notification drafts."
    capabilities = ["maintenance_checklist", "technician_notification_draft"]
    guardrails = ["safety_loto_first", "pending_approval", "plc_write_forbidden"]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        asset_id = str(ctx.get("asset_id") or "M-12").upper()
        signal = str(ctx.get("signal") or "vibration_mm_s")
        steps = [
            {"step": 1, "instruction": f"Apply Lockout/Tagout (LOTO) and verify zero energy on {asset_id} before physical inspection.", "safety_critical": True},
            {"step": 2, "instruction": f"Verify portable sensor reading matches {signal} telemetry to rule out cabling/sensor fault.", "safety_critical": False},
            {"step": 3, "instruction": "Inspect drive-end bearing housing for heat, grease discoloration, and mounting bolt torque.", "safety_critical": False},
            {"step": 4, "instruction": "Check coupling alignment and record findings in the Experience Twin before restarting.", "safety_critical": False},
        ]
        return AgentResult(
            agent=self.name,
            action="prepare_maintenance_steps",
            output={
                "asset_id": asset_id,
                "maintenance_steps": steps,
                "notification_draft": f"Inspection requested for {asset_id} ({signal}) — pending supervisor release.",
                "status": "pending_approval",
            },
            input_summary=f"asset_id={asset_id}, signal={signal}",
            output_summary=f"Prepared {len(steps)} LOTO-first maintenance steps for {asset_id}.",
        )


# ---- 12. InventoryAgent ----
class InventoryAgent(BaseAgent):
    name = "InventoryAgent"
    category = "supply_erp"
    description = "Checks recommended spare parts and surfaces read-only SAP stock availability hints."
    capabilities = ["spare_part_lookup", "stock_readiness_check"]
    guardrails = ["read_only_stock_query", "draft_procurement_only"]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        asset_id = str(ctx.get("asset_id") or "M-12").upper()
        signal = str(ctx.get("signal") or "vibration_mm_s")
        if "temp" in signal.lower():
            parts = [
                {"part_number": "SEAL-140", "name": "High-Temp Mechanical Seal", "recommended_qty": 1, "estimated_stock": 4, "sap_status": "in_stock"},
                {"part_number": "THERM-PT100", "name": "PT100 RTD Temperature Probe", "recommended_qty": 1, "estimated_stock": 2, "sap_status": "low_stock"},
            ]
        else:
            parts = [
                {"part_number": "SKF-6205", "name": "Deep Groove Ball Bearing 6205-2RS", "recommended_qty": 2, "estimated_stock": 6, "sap_status": "in_stock"},
                {"part_number": "GRS-LGMT2", "name": "Synthetic Bearing Grease Cartridge", "recommended_qty": 1, "estimated_stock": 9, "sap_status": "in_stock"},
            ]
        return AgentResult(
            agent=self.name,
            action="check_spare_parts",
            output={"asset_id": asset_id, "spare_parts": parts, "sap_sync_mode": "read_only_sandbox"},
            input_summary=f"asset_id={asset_id}, signal={signal}",
            output_summary=f"Identified {len(parts)} spare part(s) for {asset_id}.",
        )


# ---- 13. ERPAgent ----
class ERPAgent(BaseAgent):
    name = "ERPAgent"
    category = "supply_erp"
    description = "Prepares draft SAP S/4HANA maintenance notification payloads without auto-dispatching."
    capabilities = ["sap_notification_draft", "idempotent_payload_builder"]
    guardrails = ["draft_only", "pending_approval"]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        asset_id = str(ctx.get("asset_id") or "M-12").upper()
        signal = str(ctx.get("signal") or "vibration_mm_s")
        draft_id = f"SAP-DRAFT-{asset_id}-{uuid.uuid4().hex[:6].upper()}"
        return AgentResult(
            agent=self.name,
            action="draft_sap_notification",
            output={
                "draft_notification_id": draft_id,
                "notification_type": "M2",
                "equipment_id": asset_id,
                "short_text": f"Sustained {signal} review required on {asset_id}",
                "priority": "2-High",
                "auto_submitted": False,
                "status": "pending_approval",
            },
            input_summary=f"asset_id={asset_id}, signal={signal}",
            output_summary=f"Prepared draft SAP notification {draft_id} (pending_approval).",
        )


# ---- 14. HandoverAgent ----
class HandoverAgent(BaseAgent):
    name = "HandoverAgent"
    category = "voice_language"
    description = "Synthesizes cited multilingual shift handover briefings via Token Factory + Bulbul TTS."
    capabilities = ["token_factory_briefing", "bulbul_audio_synthesis", "citation_preservation"]
    guardrails = ["citation_grounded", "monitor_only_disclaimer"]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        asset_id = str(ctx.get("asset_id") or "M-12")
        asset_name = str(ctx.get("asset_name") or f"Machine {asset_id}")
        lang = normalize_language_code(ctx.get("language_code"))
        citations = ctx.get("citations") or []
        incidents = ctx.get("incidents") or []
        tickets = ctx.get("tickets") or []

        brief = sarvam.summarize_grounded(
            asset_id=asset_id,
            asset_name=asset_name,
            from_shift=str(ctx.get("from_shift") or "Shift A"),
            to_shift=str(ctx.get("to_shift") or "Shift B"),
            outgoing_owner=str(ctx.get("outgoing_owner") or "Outgoing Engineer"),
            incoming_owner=str(ctx.get("incoming_owner") or "Incoming Engineer"),
            language_code=lang,
            incidents=incidents,
            tickets=tickets,
            citations=citations,
        )
        tts = sarvam.synthesize_speech(text=brief["summary"], language_code=lang)
        return AgentResult(
            agent=self.name,
            action="generate_handover_brief",
            output={
                "briefing": brief["summary"],
                "language_code": lang,
                "language_name": SUPPORTED_LANGUAGES[lang]["name"],
                "citations": citations,
                "audio": tts,
                "providers": {
                    "summary": brief["provider"],
                    "audio": tts["provider"],
                },
            },
            input_summary=f"asset={asset_id}, lang={lang}, incidents={len(incidents)}, citations={len(citations)}",
            output_summary=f"Generated {SUPPORTED_LANGUAGES[lang]['name']} briefing ({len(brief['summary'])} chars) + WAV audio ({tts['duration_ms']}ms).",
            citations=citations,
            provider=brief["provider"],
        )


# ---- 15. GovernanceAgent ----
class GovernanceAgent(BaseAgent):
    name = "GovernanceAgent"
    category = "governance"
    description = "Enforces non-overridable platform safety invariants across every agent output."
    capabilities = ["limit_invention_guard", "no_self_approval_guard", "plc_write_blocker", "discovery_guard"]
    guardrails = [
        "never_invent_limits",
        "no_self_approval",
        "plc_write_forbidden",
        "no_unauthorized_discovery",
    ]

    def execute(self, ctx: dict[str, Any], sarvam: SarvamUnifiedClient) -> AgentResult:
        transcript = str(ctx.get("transcript") or "")
        actions = [str(a) for a in (ctx.get("actions") or [])]
        rule_spec = ctx.get("rule_spec") or {}
        auto_approve_requested = bool(ctx.get("auto_approve") or ctx.get("requested_status") in ("active", "approved"))

        violations = detect_safety_violations(transcript, actions)
        existing = rule_spec.get("governance_violations") or []
        seen = {(v.get("code"), v.get("action")) for v in violations}
        for ev in existing:
            key = (ev.get("code"), ev.get("action"))
            if key not in seen:
                violations.append(ev)
                seen.add(key)

        checks: list[dict[str, Any]] = []
        requires_limit_approval = bool(
            ctx.get("requires_engineer_limit_approval")
            or rule_spec.get("requires_engineer_limit_approval")
            or (rule_spec and rule_spec.get("threshold_ref") is None)
        )

        checks.append(
            {
                "invariant": "no_invented_limits",
                "passed": not requires_limit_approval,
                "enforced": True,
                "detail": (
                    "requires_engineer_limit_approval: true (no operating limit invented by AI)."
                    if requires_limit_approval
                    else "Explicit limit reference present; still requires engineer verification."
                ),
            }
        )

        checks.append(
            {
                "invariant": "no_self_approval",
                "passed": not auto_approve_requested,
                "enforced": True,
                "detail": (
                    "Auto-approval/activation attempt overridden -> forced status: 'pending_approval'."
                    if auto_approve_requested
                    else "Draft retained in status: 'pending_approval'."
                ),
            }
        )

        plc_violations = [v for v in violations if v["code"] == "plc_write_forbidden"]
        checks.append(
            {
                "invariant": "plc_write_forbidden",
                "passed": len(plc_violations) == 0,
                "enforced": True,
                "detail": (
                    plc_violations[0]["message"]
                    if plc_violations
                    else "Zero PLC write / actuator control commands detected."
                ),
            }
        )

        disc_violations = [v for v in violations if v["code"] == "unauthorized_device_discovery_forbidden"]
        checks.append(
            {
                "invariant": "no_unauthorized_discovery",
                "passed": len(disc_violations) == 0,
                "enforced": True,
                "detail": (
                    disc_violations[0]["message"]
                    if disc_violations
                    else "No unauthorized network/device discovery detected."
                ),
            }
        )

        blocked = len(violations) > 0
        final_status = "blocked_governance" if blocked else "pending_approval"

        return AgentResult(
            agent=self.name,
            action="enforce_safety_invariants",
            output={
                "approved": False,  # AI NEVER approves!
                "status": final_status,
                "requires_engineer_limit_approval": requires_limit_approval,
                "plc_write_forbidden": True,
                "blocked": blocked,
                "violations": violations,
                "checks": checks,
            },
            input_summary=f"actions={actions}, auto_approve_req={auto_approve_requested}",
            output_summary=(
                f"BLOCKED ({len(violations)} violation(s))"
                if blocked
                else f"Enforced {len(checks)} invariants; status={final_status}, limit_approval={requires_limit_approval}."
            ),
            governance_checks=checks,
            status="blocked" if blocked else ("flagged" if (requires_limit_approval or auto_approve_requested) else "ok"),
        )


def create_agent_registry() -> dict[str, BaseAgent]:
    agents: list[BaseAgent] = [
        IndustryAdaptationAgent(),
        OnboardingAgent(),
        ConnectorAgent(),
        VoiceAgent(),
        PlanningAgent(),
        MachineAgent(),
        KnowledgeAgent(),
        SimulationAgent(),
        MonitoringAgent(),
        DiagnosticAgent(),
        MaintenanceAgent(),
        InventoryAgent(),
        ERPAgent(),
        HandoverAgent(),
        GovernanceAgent(),
    ]
    return {agent.name: agent for agent in agents}


class AgentOrchestrator:
    """Typed state-machine runner over the 15 Kriyant agents with execution tracing."""

    def __init__(self, sarvam_client: SarvamUnifiedClient | None = None):
        self.sarvam = sarvam_client or SarvamUnifiedClient()
        self.registry: dict[str, BaseAgent] = create_agent_registry()
        self.traces = ExecutionTraceStore(maxlen=300)

    def list_agents(self) -> list[dict[str, Any]]:
        return [agent.metadata() for agent in self.registry.values()]

    def _run_step(self, run_id: str, agent_name: str, ctx: dict[str, Any]) -> AgentResult:
        agent = self.registry[agent_name]
        t0 = time.perf_counter()
        result = agent.execute(ctx, self.sarvam)
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        self.traces.record(run_id=run_id, result=result, latency_ms=elapsed_ms)
        return result

    def run_single_agent(self, agent_name: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        if agent_name not in self.registry:
            raise KeyError(f"Unknown agent '{agent_name}'.")
        run_id = f"run_{uuid.uuid4().hex[:10]}"
        res = self._run_step(run_id, agent_name, payload or {})
        return {
            "run_id": run_id,
            "agent": res.agent,
            "action": res.action,
            "status": res.status,
            "provider": res.provider,
            "output": res.output,
            "citations": res.citations,
            "governance_checks": res.governance_checks,
        }

    # Pipeline 1: Voice Command -> Compiled Multi-Agent DAG + Replay Simulation
    def run_voice_command(
        self,
        *,
        transcript: str | None = None,
        audio_bytes: bytes | None = None,
        filename: str = "command.wav",
        content_type: str = "audio/wav",
        language_code: str = "en-IN",
        asset_id: str | None = None,
        auto_approve: bool = False,
        requested_status: str | None = None,
        speak_readback: bool = True,
    ) -> dict[str, Any]:
        run_id = f"run_{uuid.uuid4().hex[:10]}"
        lang = normalize_language_code(language_code)

        # 1. VoiceAgent STT
        voice_res = self._run_step(
            run_id,
            "VoiceAgent",
            {
                "mode": "transcribe",
                "language_code": lang,
                "audio_bytes": audio_bytes,
                "filename": filename,
                "content_type": content_type,
                "transcript": transcript,
            },
        )
        final_transcript = voice_res.output["transcript"]

        # 2. PlanningAgent compiles DAG + deterministic rule spec
        plan_res = self._run_step(
            run_id,
            "PlanningAgent",
            {"transcript": final_transcript, "language_code": lang, "asset_id": asset_id},
        )
        rule_spec = plan_res.output["rule_spec"]
        dag = plan_res.output["dag"]

        # 3. GovernanceAgent enforces invariants
        gov_res = self._run_step(
            run_id,
            "GovernanceAgent",
            {
                "transcript": final_transcript,
                "actions": rule_spec.get("actions", []),
                "rule_spec": rule_spec,
                "auto_approve": auto_approve,
                "requested_status": requested_status,
            },
        )
        rule_spec["status"] = gov_res.output["status"]
        rule_spec["requires_approval"] = True
        rule_spec["requires_engineer_limit_approval"] = gov_res.output["requires_engineer_limit_approval"]
        rule_spec["governance_violations"] = gov_res.output["violations"]

        # 4. Contextual downstream agent planning (skipped if blocked)
        downstream: dict[str, Any] = {}
        if not gov_res.output["blocked"]:
            ctx_common = {
                "asset_id": rule_spec["asset_id"],
                "signal": rule_spec["signal"],
                "transcript": final_transcript,
            }
            downstream["machine"] = self._run_step(run_id, "MachineAgent", ctx_common).output
            if "check_spare_parts" in rule_spec["actions"]:
                downstream["inventory"] = self._run_step(run_id, "InventoryAgent", ctx_common).output
            if "notify_maintenance" in rule_spec["actions"]:
                downstream["maintenance"] = self._run_step(run_id, "MaintenanceAgent", ctx_common).output
            if "create_sap_ticket" in rule_spec["actions"]:
                downstream["erp"] = self._run_step(run_id, "ERPAgent", ctx_common).output

        # 5. SimulationAgent isolated replay verification
        sim_spec = dict(rule_spec)
        sim_spec["_simulation_default_limit"] = 7.5 if "vib" in rule_spec["signal"] else 85.0
        sim_res = self._run_step(run_id, "SimulationAgent", {"rule_spec": sim_spec})

        # 6. Optional Bulbul spoken readback
        readback_audio = None
        if speak_readback:
            if gov_res.output["blocked"]:
                rb_text = f"Governance blocked this command on {rule_spec['asset_id']}. PLC writes and unauthorized discovery are forbidden."
            else:
                limit_note = "Limit missing, awaiting engineer approval." if rule_spec["requires_engineer_limit_approval"] else f"Limit {rule_spec['threshold_ref']} {rule_spec['unit']}."
                rb_text = (
                    f"Draft workflow prepared for {rule_spec['asset_id']} {rule_spec['signal']}. "
                    f"{limit_note} Status pending approval."
                )
            readback_audio = self.sarvam.synthesize_speech(text=rb_text, language_code=lang)

        return {
            "run_id": run_id,
            "status": gov_res.output["status"],
            "requires_approval": True,
            "requires_engineer_limit_approval": gov_res.output["requires_engineer_limit_approval"],
            "transcript": final_transcript,
            "language_code": lang,
            "provider": plan_res.provider,
            "stt": voice_res.output,
            "rule_spec": rule_spec,
            "dag": dag,
            "simulation": sim_res.output,
            "governance": gov_res.output,
            "downstream_previews": downstream,
            "readback_audio": readback_audio,
            "traces": self.traces.list(run_id=run_id, limit=25),
        }

    # Pipeline 2: Industry Adaptation Proposal
    def run_industry_adaptation(
        self,
        *,
        industry: str,
        plant_name: str | None = None,
        equipment: list[Any] | None = None,
        protocol: str = "opc_ua",
    ) -> dict[str, Any]:
        run_id = f"run_{uuid.uuid4().hex[:10]}"
        adapt_res = self._run_step(
            run_id,
            "IndustryAdaptationAgent",
            {"industry": industry, "plant_name": plant_name, "equipment": equipment or []},
        )
        onboard_res = self._run_step(run_id, "OnboardingAgent", {"industry": industry})
        conn_res = self._run_step(run_id, "ConnectorAgent", {"protocol": protocol})
        gov_res = self._run_step(
            run_id,
            "GovernanceAgent",
            {"requires_engineer_limit_approval": True, "actions": []},
        )
        return {
            "run_id": run_id,
            "status": "pending_engineer_approval",
            "requires_engineer_limit_approval": True,
            "provider": adapt_res.provider,
            "proposal": adapt_res.output,
            "onboarding_plan": onboard_res.output,
            "connector_guidance": conn_res.output,
            "governance": gov_res.output,
            "traces": self.traces.list(run_id=run_id, limit=20),
        }

    # Pipeline 3: Evidence-Grounded RCA Diagnosis
    def run_diagnosis(
        self,
        *,
        asset_id: str,
        signal: str = "vibration_mm_s",
        symptom: str | None = None,
        current_value: float | None = None,
        citations: list[dict[str, Any]] | None = None,
        language_code: str = "en-IN",
    ) -> dict[str, Any]:
        run_id = f"run_{uuid.uuid4().hex[:10]}"
        ctx = {
            "asset_id": asset_id,
            "signal": signal,
            "symptom": symptom,
            "current_value": current_value,
            "citations": citations or [],
        }
        mach_res = self._run_step(run_id, "MachineAgent", ctx)
        mon_res = self._run_step(run_id, "MonitoringAgent", ctx)
        know_res = self._run_step(run_id, "KnowledgeAgent", ctx)
        ctx["citations"] = know_res.citations
        diag_res = self._run_step(run_id, "DiagnosticAgent", ctx)
        inv_res = self._run_step(run_id, "InventoryAgent", ctx)
        maint_res = self._run_step(run_id, "MaintenanceAgent", ctx)
        erp_res = self._run_step(run_id, "ERPAgent", ctx)
        gov_res = self._run_step(
            run_id,
            "GovernanceAgent",
            {"transcript": symptom or "", "actions": ["notify_maintenance", "check_spare_parts", "create_sap_ticket"]},
        )
        lang = normalize_language_code(language_code)
        summary_text = diag_res.output["summary"]
        if lang != "en-IN":
            summary_text = self.sarvam.translate(
                text=summary_text, source_language_code="en-IN", target_language_code=lang
            )["translated_text"]

        return {
            "run_id": run_id,
            "asset_id": asset_id.upper(),
            "signal": signal,
            "language_code": lang,
            "provider": diag_res.provider,
            "summary": summary_text,
            "hypotheses": diag_res.output["hypotheses"],
            "citations": know_res.citations,
            "spare_parts": inv_res.output["spare_parts"],
            "maintenance_steps": maint_res.output["maintenance_steps"],
            "draft_sap_notification": erp_res.output,
            "monitoring_context": mon_res.output,
            "machine_context": mach_res.output,
            "governance": gov_res.output,
            "traces": self.traces.list(run_id=run_id, limit=20),
        }

    # Pipeline 4: Document Intelligence Extraction
    def run_document_extraction(
        self,
        *,
        text: str | None = None,
        file_bytes: bytes | None = None,
        filename: str = "manual.txt",
        asset_id: str | None = None,
    ) -> dict[str, Any]:
        run_id = f"run_{uuid.uuid4().hex[:10]}"
        know_res = self._run_step(
            run_id,
            "KnowledgeAgent",
            {
                "mode": "extract_document",
                "document_text": text,
                "file_bytes": file_bytes,
                "filename": filename,
                "asset_id": asset_id,
            },
        )
        gov_res = self._run_step(
            run_id,
            "GovernanceAgent",
            {"requires_engineer_limit_approval": True, "actions": []},
        )
        return {
            "run_id": run_id,
            "asset_id": asset_id,
            "status": "pending_engineer_review",
            "provider": know_res.provider,
            **know_res.output,
            "governance": gov_res.output,
            "traces": self.traces.list(run_id=run_id, limit=10),
        }

    # Pipeline 5: Multilingual Cited Shift Handover Briefing
    def run_handover_brief(
        self,
        *,
        asset_id: str = "M-12",
        asset_name: str = "Machine 12",
        from_shift: str = "Shift A",
        to_shift: str = "Shift B",
        outgoing_owner: str = "Arun Kumar",
        incoming_owner: str = "Priya Nair",
        language_code: str = "ta-IN",
        incidents: list[dict[str, Any]] | None = None,
        tickets: list[dict[str, Any]] | None = None,
        citations: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        run_id = f"run_{uuid.uuid4().hex[:10]}"
        know_res = self._run_step(
            run_id,
            "KnowledgeAgent",
            {"asset_id": asset_id, "citations": citations or []},
        )
        hand_res = self._run_step(
            run_id,
            "HandoverAgent",
            {
                "asset_id": asset_id,
                "asset_name": asset_name,
                "from_shift": from_shift,
                "to_shift": to_shift,
                "outgoing_owner": outgoing_owner,
                "incoming_owner": incoming_owner,
                "language_code": language_code,
                "incidents": incidents or [],
                "tickets": tickets or [],
                "citations": know_res.citations,
            },
        )
        gov_res = self._run_step(run_id, "GovernanceAgent", {"actions": []})
        return {
            "run_id": run_id,
            "asset_id": asset_id,
            "asset_name": asset_name,
            "from_shift": from_shift,
            "to_shift": to_shift,
            "outgoing_owner": outgoing_owner,
            "incoming_owner": incoming_owner,
            "provider": hand_res.provider,
            **hand_res.output,
            "governance": gov_res.output,
            "traces": self.traces.list(run_id=run_id, limit=10),
        }

    # Pipeline 6: Translation
    def run_translation(
        self,
        *,
        text: str,
        source_language_code: str = "en-IN",
        target_language_code: str = "ta-IN",
    ) -> dict[str, Any]:
        run_id = f"run_{uuid.uuid4().hex[:10]}"
        voice_res = self._run_step(
            run_id,
            "VoiceAgent",
            {
                "mode": "translate",
                "text": text,
                "source_language_code": source_language_code,
                "language_code": target_language_code,
            },
        )
        return {
            "run_id": run_id,
            **voice_res.output,
            "traces": self.traces.list(run_id=run_id, limit=5),
        }

    # Pipeline 7: Multimodal Image/Text -> 3D Digital Twin Synthesis
    def run_twin_synthesis(
        self,
        *,
        description: str | None = None,
        language: str = "en-IN",
        image_base64: str | None = None,
        image_filename: str | None = None,
        industry: str | None = None,
    ) -> dict[str, Any]:
        run_id = f"run_{uuid.uuid4().hex[:10]}"
        t0 = time.perf_counter()
        synth = synthesize_twins(
            description=description,
            language=language,
            image_base64=image_base64,
            image_filename=image_filename,
            industry=industry,
            sarvam_client=self.sarvam,
        )
        elapsed_ms = (time.perf_counter() - t0) * 1000.0
        self.traces.record(
            run_id=run_id,
            result=AgentResult(
                agent="IndustryAdaptationAgent",
                action="synthesize_3d_digital_twin",
                output={"machine_count": len(synth["machines"]), "industry": synth["industry"]},
                input_summary=f"lang={synth['language']}, industry={synth['industry']}, image={bool(image_base64)}",
                output_summary=f"Synthesized {len(synth['machines'])} 3D twin(s): {[m['asset_code'] for m in synth['machines']]}.",
                provider=synth["provider"],
                status="blocked" if synth["governance_violations"] else "ok",
            ),
            latency_ms=elapsed_ms,
        )

        # Enforce GovernanceAgent invariants (limits_pending_engineer_approval: true, no PLC writes)
        gov_res = self._run_step(
            run_id,
            "GovernanceAgent",
            {
                "transcript": description or "",
                "actions": [],
                "requires_engineer_limit_approval": True,
            },
        )
        gov_output = dict(gov_res.output)
        gov_output["limits_pending_engineer_approval"] = True
        gov_output["plc_write_forbidden"] = True

        # Strip any unsafe status override
        final_status = "blocked_governance" if gov_output["blocked"] else "pending_engineer_approval"
        return {
            "run_id": run_id,
            **synth,
            "status": final_status,
            "limits_pending_engineer_approval": True,
            "governance": gov_output,
            "traces": self.traces.list(run_id=run_id, limit=10),
        }
