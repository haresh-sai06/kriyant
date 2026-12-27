"""In-memory excursion clock. Same decisions as ``worker.excursion``.

The native worker counts a sample only when it is strictly above the approved
limit and quality is ``good``. A gap of more than 15 seconds, equality, a
lower value, or any other quality clears the clock. The duration is measured
from the first sample of the current stretch to the current sample. This
module does not write samples, incidents, rule state, or the outbox.

A result with no would-open events does not prove the rule is correct.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from decimal import Decimal

from app.v1.store import as_utc, iso_z

# Must match worker.excursion.GAP_S. The worker resets only when the gap is greater than this.
GAP_S = 15

COMPILER_VERSION = "compiler-1"
NATIVE_ACTIONS = ("history", "ticket", "alert")


def evaluate_series(samples: list[dict], limit_value: Decimal, duration_s: int) -> dict:
    """Replay ``samples`` on a virtual clock. ``samples`` need observedAt, value, quality."""
    high_since: datetime | None = None
    armed = True
    virtual_open = False
    previous: datetime | None = None
    timeline: list[dict] = []
    resets: list[dict] = []
    would_open: list[dict] = []
    excluded: list[dict] = []
    stretches: list[dict] = []
    stretch_start: datetime | None = None

    ordered = sorted(samples, key=lambda item: (as_utc(item["observedAt"]), str(item.get("id") or "")))
    for sample in ordered:
        observed = as_utc(sample["observedAt"])
        quality = str(sample.get("quality") or "")
        value = Decimal(str(sample["value"]))
        sample_id = sample.get("id")
        if previous is not None and observed <= previous:
            row = {
                "id": sample_id,
                "observedAt": iso_z(observed),
                "value": format(value, "f"),
                "quality": quality,
                "excluded": True,
                "reason": "out_of_order",
            }
            excluded.append({"id": sample_id, "observedAt": iso_z(observed), "reason": "out_of_order"})
            timeline.append(row)
            continue

        gap = previous is not None and (observed - previous) > timedelta(seconds=GAP_S)
        reset_reason = None
        if gap:
            high_since = None
            stretch_start = None
            reset_reason = "gap_gt_15s"

        good = quality == "good"
        above = good and value > limit_value
        normal = good and value <= limit_value
        if not above:
            if high_since is not None and reset_reason is None:
                reset_reason = "not_strictly_above" if good else f"quality_{quality}"
            if stretch_start is not None and high_since is not None:
                stretches.append(
                    {
                        "start": iso_z(stretch_start),
                        "end": iso_z(previous) if previous is not None else iso_z(observed),
                        "seconds": (previous - stretch_start).total_seconds() if previous is not None else 0,
                    }
                )
            high_since = None
            stretch_start = None

        if virtual_open:
            armed = False
        elif normal:
            armed = True
            high_since = None
            stretch_start = None

        opened = False
        elapsed = None
        if above:
            if high_since is None:
                high_since = observed
                stretch_start = observed
            elapsed = (observed - high_since).total_seconds()
            if armed and not virtual_open and elapsed >= duration_s:
                opened = True
                virtual_open = True
                armed = False
                would_open.append(
                    {
                        "observedAt": iso_z(observed),
                        "elapsedS": elapsed,
                        "sampleId": sample_id,
                    }
                )
                if stretch_start is not None:
                    stretches.append({"start": iso_z(stretch_start), "end": iso_z(observed), "seconds": elapsed, "wouldOpen": True})
                    stretch_start = None
                    high_since = None

        if reset_reason:
            resets.append({"at": iso_z(observed), "reason": reset_reason})

        timeline.append(
            {
                "id": sample_id,
                "observedAt": iso_z(observed),
                "value": format(value, "f"),
                "quality": quality,
                "above": above,
                "excluded": False,
                "gapReset": gap,
                "elapsedS": elapsed,
                "wouldOpen": opened,
                "reset": reset_reason,
            }
        )
        previous = observed

    if stretch_start is not None and previous is not None and high_since is not None:
        stretches.append(
            {
                "start": iso_z(stretch_start),
                "end": iso_z(previous),
                "seconds": (previous - stretch_start).total_seconds(),
            }
        )

    included = [row for row in timeline if not row.get("excluded")]
    window = None
    if included:
        window = {"from": included[0]["observedAt"], "to": included[-1]["observedAt"]}
    return {
        "compilerVersion": COMPILER_VERSION,
        "gapReset": "gt_15s",
        "gapSeconds": GAP_S,
        "compare": "strictly_above",
        "quality": "good",
        "durationS": duration_s,
        "threshold": format(Decimal(limit_value), "f"),
        "virtualClock": True,
        "inputWindow": window,
        "samplesRead": len(ordered),
        "samplesExcluded": excluded,
        "samplesExcludedCount": len(excluded),
        "timeAboveThresholdS": sum(float(item["seconds"]) for item in stretches),
        "resets": resets,
        "wouldOpen": would_open,
        "timeline": timeline,
        "noActivationIsNotProof": True,
        "notice": "No activations in this window. That does not prove the rule is correct."
        if not would_open
        else "A would-open event disarms the clock while that incident would stay open. Closing it is a separate live action.",
    }
