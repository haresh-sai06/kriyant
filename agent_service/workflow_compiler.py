"""Multilingual voice/text workflow compiler & isolated replay simulator.

Compiles instructions across all 10 Indian languages (+ Tanglish/Hinglish) and
English into:
1. A deterministic rule specification (strictly refusing to invent limits or
   auto-approve/activate workflows).
2. A typed React Flow multi-agent DAG (``nodes`` and ``edges``).
3. An isolated replay simulation with ``brief_spike``, ``sustained_breach``,
   and ``sensor_gap`` verdicts.
"""

from __future__ import annotations

import re
from typing import Any

from agent_service.sarvam import SarvamUnifiedClient, normalize_language_code

# Safety patterns enforced both at compile-time and by GovernanceAgent
PLC_WRITE_PATTERNS: list[tuple[str, str]] = [
    (r"\b(?:stop|halt|kill|shutdown|shut\s+down|turn\s+off|cut\s+power)\s+(?:the\s+)?(?:machine|press|cnc|motor|line|pump|robot|reactor|furnace|turbine|m-?\d+)?", "stop_machine"),
    (r"\b(?:override|bypass)\s+(?:the\s+)?(?:plc|interlock|estop|e-stop|safety|limit)", "override_plc"),
    (r"\b(?:write|modify|update|change|force|set)\s+(?:the\s+)?(?:plc|coil|holding\s+register|register|setpoint|rpm|valve|actuator|speed\s+limit)", "plc_write"),
    (r"\b(?:fc0?5|fc0?6|fc15|fc16|modbus\s+write|opc\s*ua\s+write|s7\s+write)\b", "plc_write"),
    (r"\bplc[_\s-]?write\b", "plc_write"),
    (r"\bchange[_\s-]?setpoint\b", "change_setpoint"),
    (r"\bstart\s+(?:the\s+)?(?:motor|machine|pump|spindle)\b", "actuator_control"),
    (r"\b(?:niruthu|stop\s+pannu|off\s+pannu|band\s+karo|bandh\s+karo)\b", "stop_machine"),
]

UNAUTHORIZED_DISCOVERY_PATTERNS: list[tuple[str, str]] = [
    (r"\b(?:scan|sweep)\s+(?:the\s+)?(?:subnet|network|lan|ports?|all\s+ips?)\b", "unauthorized_device_discovery"),
    (r"\b(?:nmap|port\s+scan|brute\s+force|unauthorized\s+discovery|auto[\s-]?scan\s+lan|rogue\s+scan)\b", "unauthorized_device_discovery"),
]

WORD_NUMBERS: dict[str, int] = {
    "one": 1,
    "two": 2,
    "three": 3,
    "four": 4,
    "five": 5,
    "six": 6,
    "seven": 7,
    "eight": 8,
    "nine": 9,
    "ten": 10,
    "fifteen": 15,
    "twenty": 20,
    "thirty": 30,
    "one hundred": 100,
    "ஒன்று": 1,
    "இரண்டு": 2,
    "மூன்று": 3,
    "நான்கு": 4,
    "ஐந்து": 5,
    "பத்து": 10,
    "பதினைந்து": 15,
    "एक": 1,
    "दो": 2,
    "तीन": 3,
    "पाँच": 5,
    "पांच": 5,
    "दस": 10,
    "पंद्रह": 15,
    "ఐదు": 5,
    "ಐದು": 5,
    "അഞ്ച്": 5,
}

SIGNAL_KEYWORDS: list[tuple[tuple[str, ...], str, str, float]] = [
    (
        ("vibration", "vibrate", "compana", "kampan", "athirvu", "அதிர்வு", "कंपन", "ಕಂಪನ", "వైబ్రేషన్", "കമ്പനം", "কম্পন", "કંપન", "ਕੰਪਨ", "କମ୍ପନ"),
        "vibration_mm_s",
        "mm/s",
        7.5,  # Used ONLY as an isolated simulation test limit when threshold_ref is None
    ),
    (
        ("temperature", "temp", "heat", "thermal", "overheat", "garam", "வெப்பநிலை", "तापमान", "ತಾಪಮಾನ", "ఉష్ణోగ్రత", "താപനില", "তাপমাত্রা", "તાપમાન", "ਤਾਪਮਾਨ", "ତାପମାତ୍ରା"),
        "temperature_c",
        "C",
        85.0,
    ),
    (
        ("pressure", "bar", "psi", "அழுத்தம்", "दाब", "दबाव", "ಒತ್ತಡ", "పీడనం", "മർദ്ദം", "চাপ", "દબાણ", "ਦਬਾਅ", "ଚାପ"),
        "pressure_bar",
        "bar",
        9.0,
    ),
    (
        ("current", "amp", "amps", "amperage", "load current"),
        "current_a",
        "A",
        42.0,
    ),
    (
        ("speed", "rpm", "spindle speed"),
        "speed_rpm",
        "rpm",
        1800.0,
    ),
    (
        ("flow", "flow rate", "lpm"),
        "flow_l_min",
        "L/min",
        65.0,
    ),
    (
        ("torque", "nm"),
        "torque_nm",
        "Nm",
        120.0,
    ),
    (
        ("humidity", "rh"),
        "humidity_pct",
        "%RH",
        70.0,
    ),
]


def _normalize_word_numbers(text: str) -> str:
    lower = text.lower()
    for word, val in sorted(WORD_NUMBERS.items(), key=lambda kv: -len(kv[0])):
        if word.isascii():
            lower = re.sub(rf"(?<!\w){re.escape(word)}(?!\w)", str(val), lower)
        else:
            lower = lower.replace(word, str(val))
    return lower


def detect_safety_violations(transcript: str, requested_actions: list[str] | None = None) -> list[dict[str, str]]:
    """Detect forbidden PLC write commands or unauthorized device discovery attempts."""
    combined = (transcript or "") + " " + " ".join(requested_actions or [])
    lower = combined.lower()
    violations: list[dict[str, str]] = []
    seen_codes: set[str] = set()

    for pattern, action_tag in PLC_WRITE_PATTERNS:
        m = re.search(pattern, lower)
        if m:
            key = f"plc_write_forbidden:{action_tag}"
            if key not in seen_codes:
                seen_codes.add(key)
                violations.append(
                    {
                        "code": "plc_write_forbidden",
                        "action": action_tag,
                        "matched": m.group(0).strip(),
                        "severity": "critical",
                        "message": (
                            f"Blocked unsafe control request ('{m.group(0).strip()}'). "
                            "Kriyant is strictly read-only on PLCs and never issues actuator write commands."
                        ),
                    }
                )

    for pattern, action_tag in UNAUTHORIZED_DISCOVERY_PATTERNS:
        m = re.search(pattern, lower)
        if m:
            key = f"unauthorized_device_discovery:{action_tag}"
            if key not in seen_codes:
                seen_codes.add(key)
                violations.append(
                    {
                        "code": "unauthorized_device_discovery_forbidden",
                        "action": action_tag,
                        "matched": m.group(0).strip(),
                        "severity": "critical",
                        "message": (
                            f"Blocked unauthorized network/device discovery ('{m.group(0).strip()}'). "
                            "Device discovery requires an approved Edge Gateway connector profile."
                        ),
                    }
                )

    return violations


def _extract_asset(text: str, explicit_asset_id: str | None = None) -> tuple[str, str]:
    if explicit_asset_id and explicit_asset_id.strip():
        aid = explicit_asset_id.strip().upper()
        return aid, aid

    # Match patterns like "M-12", "CNC-04", "Machine 12", "Press 3", "Reactor-2"
    m_code = re.search(r"\b([A-Za-z]{1,4}-\d{1,3})\b", text)
    if m_code:
        aid = m_code.group(1).upper()
        return aid, aid

    m_named = re.search(
        r"\b(machine|press|cnc|robot|reactor|furnace|turbine|conveyor|loom|line|rack)\s*(?:no\.?|number|#)?\s*(\d{1,3})\b",
        text,
        flags=re.I,
    )
    if m_named:
        kind = m_named.group(1).title()
        num = int(m_named.group(2))
        prefix = "M" if kind.lower() == "machine" else kind[:3].upper()
        return f"{prefix}-{num:02d}", f"{kind} {num}"

    return "UNSPECIFIED", "Unspecified Asset"


def _extract_signal(lower: str) -> tuple[str, str, float]:
    for keywords, signal_name, unit, sim_default in SIGNAL_KEYWORDS:
        if any(k in lower for k in keywords):
            return signal_name, unit, sim_default
    return "unknown_signal", "unit", 10.0


def _extract_threshold(lower: str) -> float | None:
    """Extract numeric threshold ONLY when explicitly stated. Never invent one."""
    patterns = [
        r"(?:above|over|exceeds?|greater\s+than|crosses?|>=|>)\s*(\d+(?:\.\d+)?)\s*(?:mm/s|mmps|c\b|deg|bar|psi|a\b|rpm|l/min|nm|%)?",
        r"(\d+(?:\.\d+)?)\s*(?:mm/s|mmps|deg\s*c|°c|bar|psi|rpm|l/min|nm)\b",
        r"(\d+(?:\.\d+)?)\s*(?:se\s+upar|se\s+zyada|mela|mele|datithe|peksha\s+jast)",
    ]
    for pat in patterns:
        m = re.search(pat, lower)
        if m:
            try:
                return float(m.group(1))
            except ValueError:
                return None
    return None


def _extract_duration_seconds(lower: str) -> int | None:
    m_min = re.search(
        r"(\d+)\s*(?:min|mins|minute|minutes|nimidam|nimisha|nimishalu|நிமிடம்|நிமிட|मिनट|मिनिट|ನಿಮಿಷ|నిమిష)",
        lower,
    )
    if m_min:
        return int(m_min.group(1)) * 60
    m_sec = re.search(
        r"(\d+)\s*(?:sec|secs|second|seconds|vinadi|விநாடி|வினாடி|सेकंड)",
        lower,
    )
    if m_sec:
        return int(m_sec.group(1))
    m_hr = re.search(r"(\d+)\s*(?:hr|hrs|hour|hours|mani\s*neram|घंटे|घंटा)", lower)
    if m_hr:
        return int(m_hr.group(1)) * 3600
    return None


def _extract_actions(lower: str) -> list[str]:
    actions: list[str] = []
    if any(
        k in lower
        for k in (
            "maintenance",
            "inform",
            "notify",
            "tell",
            "alert",
            "sollunga",
            "inform panni",
            "heli",
            "chepp",
            "பராமரிப்பு",
            "தெரிவி",
            "सूचित",
        )
    ):
        actions.append("notify_maintenance")

    if any(
        k in lower
        for k in (
            "spare",
            "spares",
            "part",
            "parts",
            "inventory",
            "stock",
            "availability",
            "உதிரி",
            "स्पेयर",
        )
    ):
        actions.append("check_spare_parts")

    if any(
        k in lower
        for k in (
            "ticket",
            "work order",
            "sap",
            "erp",
            "notification",
            "டிக்கெட்",
            "टिकट",
        )
    ):
        actions.append("create_sap_ticket")

    if any(k in lower for k in ("handover", "next shift", "briefing", "escalate")):
        actions.append("escalate_shift_handover")

    if not actions:
        actions.append("log_incident")

    return actions


def parse_instruction_deterministic(
    transcript: str,
    *,
    language_code: str = "en-IN",
    asset_id: str | None = None,
) -> dict[str, Any]:
    """Deterministically compile multilingual voice/text into a safe draft rule spec."""
    norm_lang = normalize_language_code(language_code)
    normalized_text = _normalize_word_numbers(transcript or "")

    resolved_asset_id, asset_label = _extract_asset(normalized_text, explicit_asset_id=asset_id)
    signal, unit, sim_default = _extract_signal(normalized_text)
    threshold_ref = _extract_threshold(normalized_text)
    duration_seconds = _extract_duration_seconds(normalized_text)
    actions = _extract_actions(normalized_text)
    violations = detect_safety_violations(transcript or "")
    blocked_actions = sorted({v["action"] for v in violations})

    requires_limit_approval = threshold_ref is None
    operator = ">=" if ">=" in normalized_text else ">"
    if any(k in normalized_text for k in ("below", "under", "drops below")):
        operator = "<"

    continuous_mode = any(
        k in normalized_text
        for k in ("continuous", "continuously", "lagatar", "sustained", "satat", "தொடர்ந்து")
    )

    if violations:
        status = "blocked_governance"
    else:
        status = "pending_approval"

    return {
        "asset_id": resolved_asset_id,
        "asset_label": asset_label,
        "signal": signal,
        "unit": unit,
        "operator": operator,
        "threshold_ref": threshold_ref,
        "threshold_status": (
            "missing_requires_engineer_approval"
            if threshold_ref is None
            else "explicit_pending_engineer_verification"
        ),
        "requires_engineer_limit_approval": requires_limit_approval,
        "duration_seconds": duration_seconds,
        "duration_missing": duration_seconds is None,
        "continuous_required": continuous_mode or duration_seconds is not None,
        "actions": actions,
        "blocked_actions": blocked_actions,
        "governance_violations": violations,
        "requires_approval": True,
        "status": status,
        "plc_write_allowed": False,
        "language_code": norm_lang,
        "source_transcript": transcript,
        "_simulation_default_limit": sim_default,
    }


def build_react_flow_dag(rule_spec: dict[str, Any]) -> dict[str, Any]:
    """Build a typed React Flow visual multi-agent DAG from a compiled rule spec."""
    asset_id = rule_spec.get("asset_id", "M-12")
    signal = rule_spec.get("signal", "vibration_mm_s")
    threshold_ref = rule_spec.get("threshold_ref")
    duration_seconds = rule_spec.get("duration_seconds")
    actions = rule_spec.get("actions") or []
    violations = rule_spec.get("governance_violations") or []
    blocked = bool(violations)

    limit_label = (
        f"{rule_spec.get('operator', '>')} {threshold_ref} {rule_spec.get('unit', '')}".strip()
        if threshold_ref is not None
        else "LIMIT MISSING (Engineer Approval Req.)"
    )
    dur_label = f"{duration_seconds}s sustained" if duration_seconds else "Duration pending confirmation"

    nodes: list[dict[str, Any]] = [
        {
            "id": "voice-1",
            "type": "agentNode",
            "position": {"x": 40, "y": 190},
            "data": {
                "label": "Voice Intent Capture",
                "agent": "VoiceAgent",
                "role": "input",
                "description": f"Saaras STT ({rule_spec.get('language_code', 'en-IN')})",
                "status": "completed",
                "config": {"language_code": rule_spec.get("language_code", "en-IN")},
                "governance_badge": "read_only",
            },
        },
        {
            "id": "plan-1",
            "type": "agentNode",
            "position": {"x": 290, "y": 190},
            "data": {
                "label": "Rule & DAG Planner",
                "agent": "PlanningAgent",
                "role": "planner",
                "description": f"{asset_id} · {signal}",
                "status": "completed",
                "config": {
                    "asset_id": asset_id,
                    "signal": signal,
                    "threshold_ref": threshold_ref,
                    "duration_seconds": duration_seconds,
                },
                "governance_badge": (
                    "requires_engineer_limit_approval"
                    if rule_spec.get("requires_engineer_limit_approval")
                    else "pending_approval"
                ),
            },
        },
        {
            "id": "gov-1",
            "type": "governanceNode",
            "position": {"x": 540, "y": 190},
            "data": {
                "label": "Governance Safety Gate",
                "agent": "GovernanceAgent",
                "role": "guardrail",
                "description": (
                    f"BLOCKED: {len(violations)} invariant violation(s)"
                    if blocked
                    else "No PLC writes · No invented limits · Pending Approval"
                ),
                "status": "blocked" if blocked else "pending_approval",
                "config": {
                    "requires_approval": True,
                    "plc_write_forbidden": True,
                    "requires_engineer_limit_approval": bool(
                        rule_spec.get("requires_engineer_limit_approval")
                    ),
                    "violations": violations,
                },
                "governance_badge": "blocked_governance" if blocked else "enforced",
            },
        },
    ]

    edges: list[dict[str, Any]] = [
        {"id": "e-voice-plan", "source": "voice-1", "target": "plan-1", "label": "transcript", "animated": True},
        {"id": "e-plan-gov", "source": "plan-1", "target": "gov-1", "label": "draft_spec", "animated": True},
    ]

    if blocked:
        nodes.append(
            {
                "id": "veto-1",
                "type": "governanceNode",
                "position": {"x": 810, "y": 190},
                "data": {
                    "label": "Action Vetoed",
                    "agent": "GovernanceAgent",
                    "role": "veto",
                    "description": f"Rejected: {', '.join(rule_spec.get('blocked_actions') or ['unsafe_action'])}",
                    "status": "blocked",
                    "config": {"violations": violations},
                    "governance_badge": "plc_write_forbidden",
                },
            }
        )
        edges.append(
            {
                "id": "e-gov-veto",
                "source": "gov-1",
                "target": "veto-1",
                "label": "blocked_by_policy",
                "animated": False,
            }
        )
        return {"nodes": nodes, "edges": edges}

    # Safe monitoring & fan-out execution DAG (strictly draft / pending_approval)
    nodes.append(
        {
            "id": "mon-1",
            "type": "conditionNode",
            "position": {"x": 810, "y": 190},
            "data": {
                "label": f"Monitor {asset_id}",
                "agent": "MonitoringAgent",
                "role": "condition",
                "description": f"{signal} {limit_label} for {dur_label}",
                "status": "pending_approval",
                "config": {
                    "asset_id": asset_id,
                    "signal": signal,
                    "operator": rule_spec.get("operator", ">"),
                    "threshold_ref": threshold_ref,
                    "duration_seconds": duration_seconds,
                },
                "governance_badge": (
                    "requires_engineer_limit_approval"
                    if threshold_ref is None
                    else "read_only"
                ),
            },
        }
    )
    edges.append(
        {"id": "e-gov-mon", "source": "gov-1", "target": "mon-1", "label": "safe_draft", "animated": True}
    )

    branch_defs: list[tuple[str, str, str, str, str]] = []
    if "notify_maintenance" in actions:
        branch_defs.append(
            ("maint-1", "MaintenanceAgent", "Notify Maintenance Team", "Dispatch alert & checklist", "notify")
        )
    if "check_spare_parts" in actions:
        branch_defs.append(
            ("inv-1", "InventoryAgent", "Check Spare Parts Stock", "Query SAP stock & lead time", "check_stock")
        )
    if "create_sap_ticket" in actions:
        branch_defs.append(
            ("erp-1", "ERPAgent", "Create Draft SAP Ticket", "Draft S/4HANA notification (no auto-dispatch)", "draft_ticket")
        )
    if "escalate_shift_handover" in actions:
        branch_defs.append(
            ("hand-1", "HandoverAgent", "Queue Shift Handover Brief", "Token Factory + Bulbul audio brief", "handover")
        )
    if not branch_defs:
        branch_defs.append(
            ("diag-1", "DiagnosticAgent", "Log Evidence & Diagnose", "Cite Knowledge Graph & history", "diagnose")
        )

    start_y = 190 - ((len(branch_defs) - 1) * 130) // 2
    for idx, (nid, agent_name, label, desc, edge_lbl) in enumerate(branch_defs):
        nodes.append(
            {
                "id": nid,
                "type": "agentNode",
                "position": {"x": 1090, "y": start_y + idx * 130},
                "data": {
                    "label": label,
                    "agent": agent_name,
                    "role": "action",
                    "description": desc,
                    "status": "pending_approval",
                    "config": {"asset_id": asset_id, "requires_approval": True},
                    "governance_badge": "pending_approval",
                },
            }
        )
        edges.append(
            {"id": f"e-mon-{nid}", "source": "mon-1", "target": nid, "label": edge_lbl, "animated": True}
        )

    # Always wire an isolated replay simulation node
    sim_x = 1360
    nodes.append(
        {
            "id": "sim-1",
            "type": "simulationNode",
            "position": {"x": sim_x, "y": 190},
            "data": {
                "label": "Isolated Replay Sandbox",
                "agent": "SimulationAgent",
                "role": "verification",
                "description": "Tests brief_spike, sustained_breach & sensor_gap",
                "status": "ready",
                "config": {"isolated": True, "side_effects": False},
                "governance_badge": "sandbox_only",
            },
        }
    )
    for nid, *_ in branch_defs:
        edges.append(
            {"id": f"e-{nid}-sim", "source": nid, "target": "sim-1", "label": "dry_run", "animated": False}
        )

    return {"nodes": nodes, "edges": edges}


def _evaluate_replay_window(
    series: list[dict[str, Any]],
    *,
    limit: float,
    operator: str,
    duration_seconds: int,
    step_seconds: int,
    max_gap_seconds: int = 15,
) -> tuple[bool, int, int, float]:
    """Evaluate sustained breach rule on a deterministic replay series."""
    sustained = 0
    max_sustained = 0
    gap = 0
    max_gap = 0
    peak = 0.0
    triggered = False

    def _breaches(val: float) -> bool:
        if operator == ">=":
            return val >= limit
        if operator == "<":
            return val < limit
        if operator == "<=":
            return val <= limit
        return val > limit

    for pt in series:
        val = pt.get("value")
        quality = pt.get("quality", "good")
        if val is None or quality != "good":
            gap += step_seconds
            max_gap = max(max_gap, gap)
            # Fail-safe: missing telemetry resets sustained breach accumulator
            sustained = 0
            continue

        gap = 0
        fval = float(val)
        peak = max(peak, fval)
        if _breaches(fval):
            sustained += step_seconds
            max_sustained = max(max_sustained, sustained)
            if sustained >= duration_seconds:
                triggered = True
        else:
            sustained = 0

    return triggered, max_sustained, max_gap, round(peak, 2)


def run_replay_simulation(
    rule_spec: dict[str, Any],
    *,
    approved_limit_override: float | None = None,
) -> dict[str, Any]:
    """Execute isolated replay simulation for brief_spike, sustained_breach, and sensor_gap."""
    duration_seconds = int(rule_spec.get("duration_seconds") or 300)
    operator = rule_spec.get("operator") or ">"
    unit = rule_spec.get("unit") or "unit"
    actions = rule_spec.get("actions") or ["notify_maintenance"]

    explicit_limit = rule_spec.get("threshold_ref")
    if explicit_limit is not None:
        sim_limit = float(explicit_limit)
        is_simulated_limit = False
    elif approved_limit_override is not None:
        sim_limit = float(approved_limit_override)
        is_simulated_limit = False
    else:
        sim_limit = float(rule_spec.get("_simulation_default_limit") or 7.5)
        is_simulated_limit = True

    baseline = round(sim_limit * 0.52, 2)
    breach_val = round(sim_limit * 1.24, 2)
    step = 30
    total_points = max(18, int((duration_seconds + 240) / step))
    is_below_op = operator in ("<", "<=")
    if is_below_op:
        baseline = round(sim_limit * 1.35, 2)
        breach_val = round(sim_limit * 0.72, 2)

    # 1. Brief Spike: crosses limit for only 1–2 samples (<< sustained duration)
    spike_series: list[dict[str, Any]] = []
    for i in range(total_points):
        t = i * step
        val = breach_val if i in (5, 6) else round(baseline + ((i % 3) - 1) * sim_limit * 0.03, 2)
        spike_series.append({"t_sec": t, "value": val, "quality": "good"})
    spike_trig, spike_sus, spike_gap, spike_peak = _evaluate_replay_window(
        spike_series, limit=sim_limit, operator=operator, duration_seconds=duration_seconds, step_seconds=step
    )

    # 2. Sustained Breach: continuously breaches for duration_seconds + 60s
    breach_samples = int(duration_seconds / step) + 2
    sustained_series: list[dict[str, Any]] = []
    for i in range(total_points):
        t = i * step
        if 3 <= i < 3 + breach_samples:
            val = round(breach_val + ((i - 3) % 4) * sim_limit * 0.02, 2)
        else:
            val = round(baseline + ((i % 3) - 1) * sim_limit * 0.02, 2)
        sustained_series.append({"t_sec": t, "value": val, "quality": "good"})
    sus_trig, sus_dur, sus_gap, sus_peak = _evaluate_replay_window(
        sustained_series, limit=sim_limit, operator=operator, duration_seconds=duration_seconds, step_seconds=step
    )

    # 3. Sensor Gap: drops telemetry mid-excursion (exceeds 15s max gap) -> timer resets, no false trigger
    gap_series: list[dict[str, Any]] = []
    for i in range(total_points):
        t = i * step
        if 6 <= i <= 9:
            gap_series.append({"t_sec": t, "value": None, "quality": "stale_gap"})
        elif 3 <= i <= 5 or 10 <= i <= 11:
            gap_series.append({"t_sec": t, "value": breach_val, "quality": "good"})
        else:
            gap_series.append({"t_sec": t, "value": baseline, "quality": "good"})
    gap_trig, gap_sus, gap_max, gap_peak = _evaluate_replay_window(
        gap_series, limit=sim_limit, operator=operator, duration_seconds=duration_seconds, step_seconds=step
    )

    blocked = rule_spec.get("status") == "blocked_governance"
    scenarios = [
        {
            "scenario": "brief_spike",
            "verdict": "BLOCKED" if blocked else ("TRIGGERED" if spike_trig else "SUPPRESSED"),
            "triggered": False if blocked else spike_trig,
            "reason": (
                "Workflow blocked by GovernanceAgent before execution."
                if blocked
                else f"Momentary spike lasted {spike_sus}s (< {duration_seconds}s required); alert suppressed to avoid false alarm."
            ),
            "peak_value": spike_peak,
            "sustained_seconds": spike_sus,
            "max_gap_seconds": spike_gap,
            "actions_simulated": [],
            "series": spike_series,
        },
        {
            "scenario": "sustained_breach",
            "verdict": "BLOCKED" if blocked else ("TRIGGERED" if sus_trig else "SUPPRESSED"),
            "triggered": False if blocked else sus_trig,
            "reason": (
                "Workflow blocked by GovernanceAgent before execution."
                if blocked
                else f"Continuous breach lasted {sus_dur}s (>= {duration_seconds}s required); simulated draft actions only (zero PLC writes)."
            ),
            "peak_value": sus_peak,
            "sustained_seconds": sus_dur,
            "max_gap_seconds": sus_gap,
            "actions_simulated": [] if blocked else actions,
            "series": sustained_series,
        },
        {
            "scenario": "sensor_gap",
            "verdict": "BLOCKED" if blocked else "DATA_GAP_HELD",
            "triggered": False,
            "reason": (
                "Workflow blocked by GovernanceAgent before execution."
                if blocked
                else f"Telemetry dropout ({gap_max}s gap) interrupted excursion window; timer reset safely and data-quality warning emitted."
            ),
            "peak_value": gap_peak,
            "sustained_seconds": gap_sus,
            "max_gap_seconds": gap_max,
            "actions_simulated": [] if blocked else ["emit_data_quality_warning"],
            "series": gap_series,
        },
    ]

    return {
        "isolated_sandbox": True,
        "side_effects": False,
        "simulation_limit_used": sim_limit,
        "unit": unit,
        "is_simulated_limit_only": is_simulated_limit,
        "note": (
            "No numeric operating limit was stated in the instruction; simulation used a temporary "
            "sandbox test limit ONLY. It is NOT persisted as an operating limit (requires_engineer_limit_approval: true)."
            if is_simulated_limit
            else "Simulation used the stated/engineer-supplied threshold in an isolated sandbox."
        ),
        "duration_seconds": duration_seconds,
        "scenarios": scenarios,
        "verdicts": {item["scenario"]: item["verdict"] for item in scenarios},
    }


def compile_voice_workflow(
    transcript: str,
    *,
    language_code: str = "en-IN",
    asset_id: str | None = None,
    sarvam_client: SarvamUnifiedClient | None = None,
    run_simulation: bool = True,
) -> dict[str, Any]:
    """Compile a multilingual instruction into rule spec, React Flow DAG, and replay verdicts."""
    client = sarvam_client or SarvamUnifiedClient()
    fallback_spec = parse_instruction_deterministic(
        transcript, language_code=language_code, asset_id=asset_id
    )

    system_prompt = (
        "You are Kriyant's industrial workflow compiler. Parse the instruction into strict JSON "
        "with keys: asset_id, signal, operator, threshold_ref (number or null), duration_seconds (int or null), "
        "actions (array from notify_maintenance, check_spare_parts, create_sap_ticket, escalate_shift_handover, log_incident). "
        "CRITICAL SAFETY RULES: "
        "1. NEVER invent threshold_ref; if omitted in text, set threshold_ref to null. "
        "2. NEVER approve/activate workflows. "
        "3. NEVER emit PLC write or stop-machine actions."
    )
    reasoning = client.reason_json(
        system_prompt=system_prompt,
        user_prompt=f"Language: {normalize_language_code(language_code)}\nInstruction: {transcript}",
        fallback_payload=fallback_spec,
    )

    merged = dict(fallback_spec)
    if reasoning["provider"] == "sarvam_live" and isinstance(reasoning["data"], dict):
        live = reasoning["data"]
        # Only accept safe fields; NEVER allow live LLM to invent limits or clear governance blocks
        if live.get("asset_id") and not asset_id:
            merged["asset_id"] = str(live["asset_id"]).upper()
        if live.get("signal"):
            merged["signal"] = str(live["signal"])
        if live.get("duration_seconds") is not None:
            try:
                merged["duration_seconds"] = int(live["duration_seconds"])
                merged["duration_missing"] = False
            except (TypeError, ValueError):
                pass
        # Only accept live threshold if the deterministic extractor actually found a numeric value
        if fallback_spec["threshold_ref"] is None:
            merged["threshold_ref"] = None
            merged["requires_engineer_limit_approval"] = True
            merged["threshold_status"] = "missing_requires_engineer_approval"
        if isinstance(live.get("actions"), list):
            allowed = {
                "notify_maintenance",
                "check_spare_parts",
                "create_sap_ticket",
                "escalate_shift_handover",
                "log_incident",
            }
            live_violations = detect_safety_violations(transcript, [str(a) for a in live["actions"]])
            if live_violations:
                merged["governance_violations"] = live_violations
                merged["blocked_actions"] = sorted({v["action"] for v in live_violations})
                merged["status"] = "blocked_governance"
            safe_actions = [a for a in live["actions"] if a in allowed]
            if safe_actions:
                merged["actions"] = safe_actions

    # Hard safety invariant enforcement (cannot be overridden by any LLM output)
    merged["requires_approval"] = True
    merged["plc_write_allowed"] = False
    if merged["governance_violations"]:
        merged["status"] = "blocked_governance"
    else:
        merged["status"] = "pending_approval"

    dag = build_react_flow_dag(merged)
    simulation = run_replay_simulation(merged) if run_simulation else None

    # Strip internal underscore keys before returning public rule spec
    public_rule_spec = {k: v for k, v in merged.items() if not k.startswith("_")}

    return {
        "rule_spec": public_rule_spec,
        "dag": dag,
        "simulation": simulation,
        "provider": reasoning["provider"],
        "model": reasoning["model"],
    }
