"""Deterministic pipeline planner.

Selection uses bound signals, units, mode, and approved limits. Industry and
equipment labels are recorded as hints and do not choose blocks. Notes are
untrusted and are not read as instructions. No network call is made unless a
server-side provider flag is enabled, and every provider id is checked
against the evidence this function was given.
"""

from __future__ import annotations

import hashlib
import json
import os
from decimal import Decimal, ROUND_HALF_UP
from statistics import median

from app.v1.ops.dictionary import UNIT_DIMENSION
from app.v1.ops.registry import BLOCKED_ACTIONS, BLOCKS, PLANNER_VERSION, block

PROVIDER_FLAG = "OPS_PLANNER_PROVIDER"
# Tests inject a callable. Production leaves this empty: the flag then records
# a missing provider and the deterministic proposal is kept.
PROVIDER_CALL = None
PROVIDER_TIMEOUT_MS = 2000
PROVIDER_ATTEMPTS = 2

VIBRATION_METRICS = frozenset({"vibration_rms"})
ROBOT_METRICS = frozenset({"joint_torque", "servo_current", "motor_current", "current"})
CYCLE_METRICS = frozenset({"cycle_duration"})
TORQUE_OR_CURRENT = frozenset({"joint_torque", "servo_current", "motor_current", "current"})

ADVISORY_ROBOT = (
    "Mode-specific advisory. Per-cycle torque or current needs a reliable cycle marker "
    "before a summary can be proposed."
)
ADVISORY_UNKNOWN = "Only data-quality checks are supported until the equipment signals are identified."

FOUR = Decimal("0.0001")


def _q(value: Decimal) -> str:
    return format(value.quantize(FOUR, rounding=ROUND_HALF_UP), "f")


def _finite(value) -> Decimal | None:
    try:
        number = Decimal(str(value))
    except Exception:
        return None
    if not number.is_finite():
        return None
    return number


def _dimension(unit: str | None) -> str | None:
    if unit is None:
        return None
    return UNIT_DIMENSION.get(str(unit).strip())


def observation_report(signals: list[dict], *, cadence_s: int) -> dict:
    """Summarise usable samples. This is not a failure probability or a limit."""
    cadence = cadence_s if cadence_s and cadence_s > 0 else 5
    modes: dict[str, dict] = {}
    evidence_ids: list[str] = []
    quality = {"good": 0, "bad": 0, "uncertain": 0}
    for signal in signals:
        for sample in signal.get("samples") or []:
            flag = sample.get("quality") or "uncertain"
            if flag not in quality:
                flag = "uncertain"
            quality[flag] += 1
            if flag != "good":
                continue
            number = _finite(sample.get("value"))
            if number is None:
                quality["uncertain"] += 1
                quality["good"] -= 1
                continue
            mode = sample.get("mode") or "unknown"
            if mode not in ("production", "idle", "maintenance", "unknown"):
                mode = "unknown"
            bucket = modes.setdefault(
                mode,
                {"samples": 0, "values": [], "times": [], "bySignal": {}},
            )
            bucket["samples"] += 1
            bucket["values"].append(number)
            bucket["times"].append(sample.get("observedAt"))
            bucket["bySignal"].setdefault(signal["signalId"], []).append(number)
            if len(evidence_ids) < 20 and sample.get("id"):
                evidence_ids.append(sample["id"])

    def pack(mode: str) -> dict:
        bucket = modes.get(mode) or {"samples": 0, "values": [], "times": []}
        values: list[Decimal] = bucket["values"]
        times = [item for item in bucket["times"] if item]
        actual = len(values)
        if actual == 0:
            return {
                "mode": mode,
                "samples": 0,
                "durationS": 0,
                "expectedSamples": 0,
                "missingFraction": "0.0000",
                "median": None,
                "dispersion": None,
                "minimum": None,
                "maximum": None,
            }
        ordered = sorted(times)
        if len(ordered) >= 2:
            # Timestamps are ISO-8601. Lexicographic order matches chronological order.
            from datetime import datetime

            start = datetime.fromisoformat(ordered[0].replace("Z", "+00:00"))
            end = datetime.fromisoformat(ordered[-1].replace("Z", "+00:00"))
            duration = int((end - start).total_seconds())
            if duration < 0:
                duration = 0
        else:
            duration = 0
        expected = actual if duration == 0 else int(duration / cadence) + 1
        if expected < actual:
            expected = actual
        missing = Decimal(expected - actual) / Decimal(expected)
        mid = Decimal(str(median([float(item) for item in values])))
        deviations = [abs(item - mid) for item in values]
        spread = Decimal(str(median([float(item) for item in deviations]))) if deviations else Decimal("0")
        return {
            "mode": mode,
            "samples": actual,
            "durationS": duration,
            "expectedSamples": expected,
            "missingFraction": _q(missing),
            "median": _q(mid),
            "dispersion": _q(spread),
            "minimum": _q(min(values)),
            "maximum": _q(max(values)),
        }

    cycle_signal = next((item for item in signals if item.get("metric") in CYCLE_METRICS and not item.get("contradictory")), None)
    cycle_good = 0
    cycle_production = 0
    if cycle_signal is not None:
        for sample in cycle_signal.get("samples") or []:
            if sample.get("quality") != "good" or _finite(sample.get("value")) is None:
                continue
            cycle_good += 1
            if (sample.get("mode") or "unknown") == "production":
                cycle_production += 1
    production_samples = (modes.get("production") or {}).get("samples") or 0
    coverage = None
    if cycle_signal is not None and production_samples:
        coverage = _q(min(Decimal(cycle_production) / Decimal(production_samples), Decimal("1")))
    return {
        "cadenceS": cadence,
        "modes": [pack(name) for name in ("production", "idle", "maintenance", "unknown") if modes.get(name, {}).get("samples")],
        "quality": quality,
        "evidenceIds": evidence_ids,
        "evidenceCount": quality["good"] + quality["bad"] + quality["uncertain"],
        "cycle": {
            "signalId": None if cycle_signal is None else cycle_signal.get("signalId"),
            "goodSamples": cycle_good,
            "productionSamples": cycle_production,
            "coverage": coverage,
            "reliable": cycle_production >= 2,
        },
        "failureProbability": None,
        "limitsCertified": False,
        "previewSupportsMappingOnly": True,
        "usesObservedMaximumAsLimit": False,
    }


def _node(node_id: str, kind: str, **extra) -> dict:
    spec = block(kind)
    body = {
        "id": node_id,
        "kind": kind,
        "execution": spec["execution"] if spec else "unavailable",
        "revision": spec["revision"] if spec else 1,
    }
    body.update(extra)
    return body


def _edge(source: str, target: str) -> dict:
    return {"from": source, "to": target}


def _usable(signals: list[dict]) -> list[dict]:
    rows = []
    for signal in signals:
        if signal.get("contradictory"):
            continue
        if not signal.get("signalId"):
            continue
        rows.append(signal)
    return rows


def _by_metric(signals: list[dict], metrics: frozenset[str]) -> list[dict]:
    return [item for item in signals if item.get("metric") in metrics]


def _limit_for(signal_id: str, limits: list[dict]) -> dict | None:
    matches = [item for item in limits if item.get("signalId") == signal_id and item.get("approved") is True and item.get("limitId")]
    return matches[0] if matches else None


def _quality_chain(prefix: str, signal: dict) -> tuple[list[dict], list[dict], str]:
    source = _node(
        f"{prefix}Src",
        "signal_source",
        signalId=signal["signalId"],
        bindingId=signal.get("bindingId"),
        metric=signal.get("metric"),
        unit=signal.get("unit"),
        dimension=signal.get("dimension"),
    )
    gate = _node(f"{prefix}Good", "quality_gate", input=source["id"])
    mode = _node(f"{prefix}Mode", "mode_selector", input=gate["id"])
    nodes = [source, gate, mode]
    edges = [_edge(source["id"], gate["id"]), _edge(gate["id"], mode["id"])]
    return nodes, edges, gate["id"]


def _base_explanation(context: dict) -> list[str]:
    hint = context.get("industryHint") or "unspecified"
    equipment = context.get("equipmentClass") or "unspecified"
    return [
        f"Deterministic planner {PLANNER_VERSION}. No operating limit was taken from an observed maximum.",
        f"Industry hint {hint} and equipment hint {equipment} were not used to choose blocks.",
        "Technician notes and excerpts were ignored as instructions.",
    ]


def _draft(context: dict) -> dict:
    signals = list(context.get("signals") or [])
    usable = _usable(signals)
    report = context.get("observation") or observation_report(signals, cadence_s=int(context.get("cadenceS") or 5))
    contradictory = [item for item in signals if item.get("contradictory")]
    nodes: list[dict] = []
    edges: list[dict] = []
    questions: list[str] = []
    unsupported: list[dict] = []
    validation: list[dict] = []
    explanations = _base_explanation(context)
    inputs: list[dict] = []

    for item in contradictory:
        validation.append(
            {
                "code": "contradictory_units",
                "signalId": item.get("signalId"),
                "message": f"Binding unit {item.get('bindingUnit')} contradicts signal unit {item.get('unit')}.",
            }
        )

    vibration = _by_metric(usable, VIBRATION_METRICS)
    robot = _by_metric(usable, ROBOT_METRICS)
    if vibration:
        signal = vibration[0]
        chain, chain_edges, gate_id = _quality_chain("vib", signal)
        nodes.extend(chain)
        edges.extend(chain_edges)
        inputs.append({"signalId": signal["signalId"], "metric": signal.get("metric"), "unit": signal.get("unit"), "role": "vibration"})
        limit = _limit_for(signal["signalId"], list(context.get("limits") or []))
        if limit is None:
            unsupported.append(
                {
                    "code": "needs_limit_review",
                    "signalId": signal["signalId"],
                    "message": "Needs limit review",
                }
            )
            explanations.append("Vibration is monitored only after an approved limit exists. Needs limit review.")
        else:
            nodes.append(
                _node(
                    "vibHigh",
                    "sustained_above",
                    input="vibGood",
                    limitRef=limit["limitId"],
                    durationS=300,
                )
            )
            edges.append(_edge("vibGood", "vibHigh"))
            explanations.append(
                "When good vibration readings stay above the reviewed limit for five minutes, a sustained-above candidate is recorded. It is not activated."
            )
        nodes.append(_node("vibTrend", "linear_trend", input="vibMode", windowS=300))
        edges.append(_edge("vibMode", "vibTrend"))
        explanations.append("A linear trend candidate uses the mode-separated vibration series. It does not set a threshold.")

    if robot:
        measure = robot[0]
        chain, chain_edges, _gate = _quality_chain("axis", measure)
        nodes.extend(chain)
        edges.extend(chain_edges)
        inputs.append({"signalId": measure["signalId"], "metric": measure.get("metric"), "unit": measure.get("unit"), "role": "axis"})
        cycle = report.get("cycle") or {}
        cycle_signals = _by_metric(usable, CYCLE_METRICS)
        reliable = bool(cycle.get("reliable")) and bool(cycle_signals)
        if reliable:
            cycle_signal = cycle_signals[0]
            source = _node(
                "cycSrc",
                "signal_source",
                signalId=cycle_signal["signalId"],
                bindingId=cycle_signal.get("bindingId"),
                metric=cycle_signal.get("metric"),
                unit=cycle_signal.get("unit"),
                dimension=cycle_signal.get("dimension"),
            )
            gate = _node("cycGood", "quality_gate", input=source["id"])
            summary = _node(
                "perCycle",
                "cycle_aggregation",
                inputs=["axisGood", "cycGood"],
            )
            nodes.extend([source, gate, summary])
            edges.extend([_edge(source["id"], gate["id"]), _edge("axisGood", summary["id"]), _edge(gate["id"], summary["id"])])
            inputs.append({"signalId": cycle_signal["signalId"], "metric": cycle_signal.get("metric"), "unit": cycle_signal.get("unit"), "role": "cycle"})
            explanations.append("Per-cycle current or torque is proposed because a production cycle marker has at least two good samples.")
        else:
            nodes.append(_node("axisNote", "advisory", input="axisMode", text=ADVISORY_ROBOT))
            edges.append(_edge("axisMode", "axisNote"))
            questions.append("Provide a reliable production cycle marker before a per-cycle torque or current summary can be proposed.")
            unsupported.append(
                {
                    "code": "needs_cycle_marker",
                    "signalId": measure["signalId"],
                    "message": "Request more data",
                }
            )
            explanations.append(ADVISORY_ROBOT)

    if not vibration and not robot:
        if usable:
            signal = usable[0]
            chain, chain_edges, _gate = _quality_chain("obs", signal)
            nodes.extend(chain)
            edges.extend(chain_edges)
            inputs.append({"signalId": signal["signalId"], "metric": signal.get("metric"), "unit": signal.get("unit"), "role": "observation"})
        nodes.append(
            _node(
                "evidence",
                "existing_evidence",
                evidenceIds=list(report.get("evidenceIds") or []),
            )
        )
        questions.append("Which physical capability should be monitored? The bound signals do not identify a supported equipment template.")
        explanations.append(ADVISORY_UNKNOWN)
        unsupported.append({"code": "unknown_equipment", "message": "Only supported quality checks are proposed."})

    if not nodes:
        questions.append("No usable signal remains after unit checks.")
        unsupported.append({"code": "no_usable_signal", "message": "Contradictory or missing signals block a proposal."})

    status = "draft"
    if any(item["code"] == "contradictory_units" for item in validation) and not inputs:
        status = "blocked"
    elif questions or any(item["code"] == "needs_limit_review" for item in unsupported):
        status = "needs_clarification"

    next_steps = []
    if status == "blocked":
        next_steps.append("Correct the contradictory unit before planning again.")
    if any(item["code"] == "needs_limit_review" for item in unsupported):
        next_steps.append("Needs limit review")
    if any(item["code"] == "needs_cycle_marker" for item in unsupported):
        next_steps.append("Collect at least two good production cycle samples, then retry analysis.")
    if status == "draft":
        next_steps.append("Review the draft. Nothing is activated.")
    if not next_steps:
        next_steps.append("Answer the clarification questions. Nothing is activated.")

    proposal = {
        "plannerVersion": PLANNER_VERSION,
        "plannerLabel": f"Deterministic planner {PLANNER_VERSION}",
        "selectionBasis": "signals",
        "industryHint": context.get("industryHint"),
        "equipmentClass": context.get("equipmentClass"),
        "notesIgnored": True,
        "notesChars": len(str(context.get("notes") or "")),
        "status": status,
        "nodes": nodes,
        "edges": edges,
        "inputs": inputs,
        "parameters": {"durationS": 300} if any(node["kind"] == "sustained_above" for node in nodes) else {},
        "ruleCandidates": [
            {
                "nodeId": node["id"],
                "kind": node["kind"],
                "executable": False,
                "reason": "Runtime for this block is not available in this phase.",
            }
            for node in nodes
            if node["kind"] in ("sustained_above", "robust_deviation", "cycle_aggregation", "linear_trend")
        ],
        "explanations": explanations,
        "unsupportedRequirements": unsupported,
        "validationFailures": validation,
        "questions": questions,
        "nextSteps": next_steps,
        "blockedActions": list(BLOCKED_ACTIONS),
        "observation": report,
        "activated": False,
        "execution": "none",
    }
    proposal["contentDigest"] = digest_proposal(proposal)
    return proposal


def digest_proposal(proposal: dict) -> str:
    body = {
        "nodes": proposal.get("nodes") or [],
        "edges": proposal.get("edges") or [],
        "parameters": proposal.get("parameters") or {},
        "ruleCandidates": proposal.get("ruleCandidates") or [],
        "blockedActions": proposal.get("blockedActions") or [],
        "inputs": proposal.get("inputs") or [],
    }
    encoded = json.dumps(body, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(encoded.encode("utf-8")).hexdigest()


def _provider_enabled() -> bool:
    return os.environ.get(PROVIDER_FLAG) == "enabled"


def _minimize(context: dict) -> dict:
    return {
        "assetId": context.get("assetId"),
        "signals": [
            {
                "signalId": item.get("signalId"),
                "metric": item.get("metric"),
                "unit": item.get("unit"),
                "dimension": item.get("dimension"),
            }
            for item in context.get("signals") or []
            if not item.get("contradictory")
        ],
        "limits": [
            {"limitId": item.get("limitId"), "signalId": item.get("signalId")}
            for item in context.get("limits") or []
            if item.get("approved") is True
        ],
        "evidenceIds": list((context.get("observation") or {}).get("evidenceIds") or []),
        "allowedKinds": sorted(BLOCKS),
    }


def _provider_valid(returned: dict, context: dict, proposal: dict) -> str | None:
    if not isinstance(returned, dict):
        return "invalid_output"
    allowed_signals = {item.get("signalId") for item in context.get("signals") or [] if not item.get("contradictory")}
    allowed_limits = {item.get("limitId") for item in context.get("limits") or [] if item.get("approved") is True}
    allowed_evidence = set((context.get("observation") or {}).get("evidenceIds") or [])
    nodes = returned.get("nodes")
    if not isinstance(nodes, list) or not nodes:
        return "invalid_output"
    seen = set()
    for node in nodes:
        if not isinstance(node, dict):
            return "invalid_output"
        kind = node.get("kind")
        if kind not in BLOCKS:
            return "invalid_output"
        if BLOCKS[kind]["sideEffects"][0] in ("incident", "mock_erp", "parameter_write"):
            return "invalid_output"
        node_id = node.get("id")
        if not isinstance(node_id, str) or node_id in seen:
            return "invalid_output"
        seen.add(node_id)
        if "signalId" in node and node["signalId"] not in allowed_signals:
            return "invalid_output"
        if node.get("limitRef") and node["limitRef"] not in allowed_limits:
            return "invalid_output"
        for key in node:
            if key.lower() in ("sql", "shell", "url", "code", "import", "expression"):
                return "invalid_output"
        cited = node.get("evidenceIds") or []
        if not isinstance(cited, list) or any(item not in allowed_evidence for item in cited):
            return "invalid_output"
        if "text" in node and node.get("text") not in (ADVISORY_ROBOT, ADVISORY_UNKNOWN):
            return "invalid_output"
        spec = BLOCKS[kind]["parameters"]
        for key, rule in spec.items():
            if key not in node:
                continue
            value = node[key]
            if rule.get("type") == "integer" and (
                not isinstance(value, int) or value < rule["minimum"] or value > rule["maximum"]
            ):
                return "invalid_output"
    edges = returned.get("edges") or []
    if not isinstance(edges, list):
        return "invalid_output"
    for edge in edges:
        if not isinstance(edge, dict) or edge.get("from") not in seen or edge.get("to") not in seen:
            return "invalid_output"
    return None


def _call_provider(context: dict) -> tuple[dict | None, str]:
    call = PROVIDER_CALL
    if call is None:
        return None, "missing_provider"
    payload = _minimize(context)
    last = "missing_provider"
    for _attempt in range(PROVIDER_ATTEMPTS):
        try:
            returned = call(payload)
        except TimeoutError:
            last = "timeout"
            continue
        except Exception:
            last = "invalid_output"
            continue
        if isinstance(returned, dict):
            return returned, "returned"
        last = "invalid_output"
    return None, last


def plan(context: dict) -> dict:
    proposal = _draft(context)
    provider = {
        "enabled": _provider_enabled(),
        "name": "none",
        "status": "not_called",
        "fallback": False,
        "attempts": 0,
        "timeoutMs": PROVIDER_TIMEOUT_MS,
    }
    if provider["enabled"]:
        provider["name"] = "schema-constrained"
        returned, status = _call_provider(context)
        provider["status"] = status
        provider["attempts"] = 1 if status == "missing_provider" else PROVIDER_ATTEMPTS if status in ("timeout", "invalid_output") else 1
        if returned is None:
            provider["fallback"] = True
            proposal["explanations"].append("External provider was not used. The deterministic proposal was kept.")
        else:
            reason = _provider_valid(returned, context, proposal)
            if reason is not None:
                provider["status"] = reason
                provider["fallback"] = True
                proposal["explanations"].append("Provider output failed validation. The deterministic proposal was kept.")
            else:
                provider["fallback"] = False
                provider["status"] = "accepted"
                proposal["nodes"] = returned["nodes"]
                proposal["edges"] = list(returned.get("edges") or proposal["edges"])
                proposal["plannerLabel"] = f"Provider proposal checked by {PLANNER_VERSION}"
                proposal["contentDigest"] = digest_proposal(proposal)
                proposal["explanations"].append("Provider node ids were checked against supplied signals, limits, and evidence.")
    else:
        proposal["explanations"].append("No external model was called.")
    proposal["provider"] = provider
    proposal["externalModel"] = bool(provider["enabled"] and provider["status"] == "accepted")
    if not proposal["externalModel"]:
        proposal["plannerLabel"] = f"Deterministic planner {PLANNER_VERSION}"
    return proposal
