"""Versioned capability dictionary for tag mapping.

An alias matches a canonical metric only when the tag is listed here.
An opaque tag stays unresolved. This module does not invent a physical purpose.
"""

from __future__ import annotations

DICTIONARY_VERSION = "cap-1"

METRICS: dict[str, dict[str, str]] = {
    "vibration_rms": {"unit": "mm/s", "dimension": "velocity"},
    "oil_temperature": {"unit": "C", "dimension": "temperature"},
    "pressure": {"unit": "bar", "dimension": "pressure"},
    "throughput": {"unit": "pcs/min", "dimension": "rate"},
    "motor_current": {"unit": "A", "dimension": "current"},
    "speed": {"unit": "m/min", "dimension": "speed"},
    "current": {"unit": "A", "dimension": "current"},
    "joint_torque": {"unit": "N·m", "dimension": "torque"},
    "position_error": {"unit": "mm", "dimension": "length"},
    "servo_current": {"unit": "A", "dimension": "current"},
    "cycle_duration": {"unit": "s", "dimension": "time"},
    "reject_count": {"unit": "count", "dimension": "count"},
}

ALIASES: dict[str, str] = {
    "PRS_VIB_RMS": "vibration_rms",
    "PRS_OIL_T": "oil_temperature",
    "PRS_HYD_P": "pressure",
    "FEED_THRU": "throughput",
    "FDR_I_MOT": "motor_current",
    "CNV_SPD": "speed",
    "CNV_I": "current",
    "ARM_TQ_J2": "joint_torque",
    "ARM_POS_ERR": "position_error",
    "ARM_I_SRV": "servo_current",
    "ARM_CYC_S": "cycle_duration",
    "INS_REJ_N": "reject_count",
    "INS_CYC_S": "cycle_duration",
    "AX2_I": "motor_current",
}

# Scale is not assumed. The reviewer must pick the unit.
QUESTIONS: dict[str, str] = {
    "AX2_I": "Does AX2_I report motor current in A or mA?",
}

UNIT_DIMENSION: dict[str, str] = {
    "mm/s": "velocity",
    "in/s": "velocity",
    "C": "temperature",
    "bar": "pressure",
    "pcs/min": "rate",
    "A": "current",
    "mA": "current",
    "m/min": "speed",
    "N·m": "torque",
    "mm": "length",
    "s": "time",
    "count": "count",
}

SUPPORTED_TYPES = frozenset({"number"})


def canonical_unit(metric: str) -> str | None:
    row = METRICS.get(metric)
    return row["unit"] if row else None


def classify_tag(
    tag: str,
    unit: str | None,
    data_type: str | None = "number",
) -> dict:
    """Return band exact, suggested, or unresolved. Opaque tags are never guessed."""
    issues: list[str] = []
    if data_type not in SUPPORTED_TYPES:
        issues.append("unsupported_type")
    metric = ALIASES.get(tag)
    question = QUESTIONS.get(tag)
    if metric is None or "unsupported_type" in issues:
        if metric is None:
            issues.append("opaque_tag")
        return {
            "band": "unresolved",
            "canonical": None,
            "canonicalUnit": None,
            "issues": issues,
            "question": None,
            "reason": "No dictionary alias. Physical purpose is not inferred.",
            "dictionaryVersion": DICTIONARY_VERSION,
        }
    spec = METRICS[metric]
    if unit is None or str(unit).strip() == "":
        issues.append("missing_unit")
        return {
            "band": "suggested" if question else "unresolved",
            "canonical": metric if question else None,
            "canonicalUnit": spec["unit"],
            "issues": issues,
            "question": question,
            "reason": question or "Declared unit is missing.",
            "dictionaryVersion": DICTIONARY_VERSION,
        }
    declared = str(unit).strip()
    dimension = UNIT_DIMENSION.get(declared)
    if dimension is None or dimension != spec["dimension"]:
        issues.append("wrong_unit")
        return {
            "band": "unresolved",
            "canonical": metric,
            "canonicalUnit": spec["unit"],
            "issues": issues,
            "question": question,
            "reason": f"Unit {declared} is not a {spec['dimension']} unit for {metric}.",
            "dictionaryVersion": DICTIONARY_VERSION,
        }
    if declared == spec["unit"] and question is None:
        return {
            "band": "exact",
            "canonical": metric,
            "canonicalUnit": spec["unit"],
            "issues": [],
            "question": None,
            "reason": f"Alias {tag} matches {metric} in {declared}.",
            "dictionaryVersion": DICTIONARY_VERSION,
        }
    return {
        "band": "suggested",
        "canonical": metric,
        "canonicalUnit": spec["unit"],
        "issues": [],
        "question": question or f"Convert {declared} to {spec['unit']} for {metric}?",
        "reason": f"Alias matches {metric}. Unit {declared} converts to {spec['unit']}.",
        "dictionaryVersion": DICTIONARY_VERSION,
    }


def mark_collisions(rows: list[dict]) -> None:
    """Two live proposals for one canonical metric on one device collide."""
    groups: dict[str, list[dict]] = {}
    for row in rows:
        metric = row.get("canonical")
        if not metric or row.get("band") == "unresolved":
            continue
        if row.get("removed") or row.get("mappingState") == "rejected":
            continue
        groups.setdefault(str(metric), []).append(row)
    for group in groups.values():
        if len(group) < 2:
            continue
        for row in group:
            issues = list(row.get("issues") or [])
            if "collision" not in issues:
                issues.append("collision")
            row["issues"] = issues
            row["band"] = "unresolved"
            row["reason"] = "Two tags on this device propose the same canonical metric."
