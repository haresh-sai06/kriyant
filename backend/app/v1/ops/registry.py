"""Typed block registry for pipeline proposals.

Blocks are data. This module does not import code, open sockets, or build
executable expressions. A block whose runtime has not landed is unavailable.
"""

from __future__ import annotations

PLANNER_VERSION = "planner-1"
REGISTRY_REVISION = 2

# read_only blocks only describe evidence. advisory_worker blocks run in worker.advisory.
EXECUTION_READ_ONLY = "read_only"
EXECUTION_UNAVAILABLE = "unavailable"
EXECUTION_ADVISORY = "advisory_worker"

SIDE_EFFECT_FREE = "none"
SIDE_INCIDENT = "incident"
SIDE_ERP = "mock_erp"
SIDE_PARAMETER = "parameter_write"

BLOCKED_ACTIONS = ("activate", "incident", "mock_erp", "parameter_write")

_NUMBER = "number"
_BOOLEAN = "boolean"
_MODES = ("production", "idle", "maintenance", "unknown")


def _block(
    block_id: str,
    *,
    inputs: list[dict],
    outputs: list[dict],
    dimensions: list[str],
    parameters: dict,
    evidence: list[str],
    side_effects: list[str],
    execution: str,
    executable: bool = False,
) -> dict:
    return {
        "id": block_id,
        "revision": REGISTRY_REVISION,
        "inputs": inputs,
        "outputs": outputs,
        "dimensions": dimensions,
        "parameters": parameters,
        "evidenceNeeds": evidence,
        "sideEffects": side_effects,
        "execution": execution,
        "executable": executable,
    }


def _value_in(dimensions: list[str]) -> list[dict]:
    return [{"name": "value", "type": _NUMBER, "dimensions": dimensions}]


BLOCKS: dict[str, dict] = {
    item["id"]: item
    for item in (
        _block(
            "signal_source",
            inputs=[],
            outputs=_value_in(["any"]),
            dimensions=["any"],
            parameters={},
            evidence=["binding", "signal"],
            side_effects=[SIDE_EFFECT_FREE],
            execution=EXECUTION_READ_ONLY,
        ),
        _block(
            "quality_gate",
            inputs=_value_in(["any"]),
            outputs=_value_in(["any"]),
            dimensions=["any"],
            parameters={},
            evidence=["samples"],
            side_effects=[SIDE_EFFECT_FREE],
            execution=EXECUTION_READ_ONLY,
        ),
        _block(
            "mode_selector",
            inputs=_value_in(["any"]),
            outputs=[{"name": "mode", "type": "mode", "modes": list(_MODES)}, *_value_in(["any"])],
            dimensions=["any"],
            parameters={},
            evidence=["sample_mode"],
            side_effects=[SIDE_EFFECT_FREE],
            execution=EXECUTION_READ_ONLY,
        ),
        _block(
            "sustained_above",
            inputs=_value_in(["velocity", "temperature", "pressure", "current", "torque"]),
            outputs=[{"name": "breach", "type": _BOOLEAN, "dimensions": []}],
            dimensions=["velocity", "temperature", "pressure", "current", "torque"],
            parameters={"durationS": {"type": "integer", "minimum": 1, "maximum": 86400}},
            evidence=["approved_limit", "samples"],
            side_effects=[SIDE_INCIDENT],
            execution=EXECUTION_UNAVAILABLE,
        ),
        _block(
            "robust_deviation",
            inputs=_value_in(["velocity", "temperature", "pressure", "current", "torque", "length"]),
            outputs=[{"name": "deviation", "type": _NUMBER, "dimensions": ["ratio"]}],
            dimensions=["velocity", "temperature", "pressure", "current", "torque", "length"],
            parameters={"window": {"type": "integer", "minimum": 4, "maximum": 500}},
            evidence=["samples"],
            side_effects=[SIDE_EFFECT_FREE],
            execution=EXECUTION_ADVISORY,
            executable=True,
        ),
        _block(
            "cycle_aggregation",
            inputs=[
                {"name": "measure", "type": _NUMBER, "dimensions": ["current", "torque"]},
                {"name": "cycle", "type": _NUMBER, "dimensions": ["time"]},
            ],
            outputs=[{"name": "perCycle", "type": _NUMBER, "dimensions": ["current", "torque"]}],
            dimensions=["current", "torque", "time"],
            parameters={},
            evidence=["cycle_marker", "samples"],
            side_effects=[SIDE_EFFECT_FREE],
            execution=EXECUTION_ADVISORY,
            executable=True,
        ),
        _block(
            "linear_trend",
            inputs=_value_in(["velocity", "temperature", "pressure", "current", "torque"]),
            outputs=[{"name": "slope", "type": _NUMBER, "dimensions": ["ratio"]}],
            dimensions=["velocity", "temperature", "pressure", "current", "torque"],
            parameters={"windowS": {"type": "integer", "minimum": 60, "maximum": 86400}},
            evidence=["samples"],
            side_effects=[SIDE_EFFECT_FREE],
            execution=EXECUTION_ADVISORY,
            executable=True,
        ),
        _block(
            "advisory",
            inputs=_value_in(["any"]),
            outputs=[{"name": "note", "type": "text", "dimensions": []}],
            dimensions=["any"],
            parameters={},
            evidence=["samples"],
            side_effects=[SIDE_EFFECT_FREE],
            execution=EXECUTION_UNAVAILABLE,
        ),
        _block(
            "incident",
            inputs=[{"name": "breach", "type": _BOOLEAN, "dimensions": []}],
            outputs=[{"name": "opened", "type": _BOOLEAN, "dimensions": []}],
            dimensions=[],
            parameters={},
            evidence=["approved_rule"],
            side_effects=[SIDE_INCIDENT],
            execution=EXECUTION_UNAVAILABLE,
        ),
        _block(
            "existing_evidence",
            inputs=[],
            outputs=[{"name": "evidence", "type": "reference", "dimensions": []}],
            dimensions=[],
            parameters={},
            evidence=["sample_ids"],
            side_effects=[SIDE_EFFECT_FREE],
            execution=EXECUTION_READ_ONLY,
        ),
        _block(
            "mock_erp",
            inputs=[{"name": "opened", "type": _BOOLEAN, "dimensions": []}],
            outputs=[{"name": "ticket", "type": "reference", "dimensions": []}],
            dimensions=[],
            parameters={},
            evidence=["incident"],
            side_effects=[SIDE_ERP],
            execution=EXECUTION_UNAVAILABLE,
        ),
    )
}


def block(block_id: str) -> dict | None:
    row = BLOCKS.get(block_id)
    return dict(row) if row else None


def compatible(block_id: str, dimension: str) -> bool:
    row = BLOCKS.get(block_id)
    if row is None:
        return False
    allowed = row["dimensions"]
    return "any" in allowed or dimension in allowed


def registry_document() -> dict:
    return {
        "revision": REGISTRY_REVISION,
        "plannerVersion": PLANNER_VERSION,
        "blocks": [BLOCKS[key] for key in sorted(BLOCKS)],
        "blockedActions": list(BLOCKED_ACTIONS),
        "executionSupported": sorted(
            key for key, row in BLOCKS.items() if row["execution"] == EXECUTION_ADVISORY and row["executable"]
        ),
    }
