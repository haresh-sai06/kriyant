"""Trend-to-limit advisories and robust deviation.

This is not an equipment-failure probability and not a remaining-life estimate.
The demo window is a fixed demonstration configuration. It is not validated
plant behavior. Replay rows never enter the live sample query.

Score = 0.6745 * (value - baseline median) / MAD, the Iglewicz modified
z-score. MAD is the median of absolute deviations from the median. A zero MAD
abstains with ``insufficient_variation``. There is no substituted resolution
that would invent a score. R² is the ordinary-least-squares coefficient of
determination. It is not a confidence score.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta
from decimal import Decimal

from app.v1.ops.dictionary import UNIT_DIMENSION

MODEL_REVISION = "advisory-demo-1"
EXECUTES = "worker.advisory"

# Greater than this gap starts a new window. Equal to two cadences stays.
DEMO_CONFIG: dict = {
    "version": MODEL_REVISION,
    "notice": "Demonstration window. These lengths are not validated plant behavior.",
    "baselinePoints": 60,
    "baselineCoverage": 0.9,
    "currentPoints": 24,
    "cadenceS": 5,
    "gapBreakS": 10,
    "expectedBaselineElapsedS": 295,
    "expectedCurrentElapsedS": 115,
    "scoreScale": 0.6745,
    "scoreThreshold": 3.5,
    "consecutive": 3,
    "hysteresis": 2.0,
    "cooldownS": 60,
    "minFitR2": 0.7,
    "minSlopePerSecond": 0.0001,
    "matchToleranceS": 15,
}

REASON_TEXT = {
    "crossing_estimated": "The fitted line reaches the approved limit inside the observed window.",
    "already_above_limit": "Already above limit",
    "downward_slope": "The fitted slope is downward.",
    "flat_trend": "The fitted slope is flat.",
    "noisy_fit": "The line does not meet the fit gate.",
    "beyond_horizon": "The estimated crossing is outside the observed trend window.",
    "learning": "Baseline readings are still being collected.",
    "insufficient_history": "The current window does not have enough accepted points.",
    "insufficient_variation": "Insufficient variation",
    "changed_operating_mode": "The operating mode changed. Production and idle are not combined.",
    "stale": "The latest accepted sample is older than the freshness limit.",
    "invalid_data": "The latest sample is not a finite good reading.",
    "invalid_units": "The sample unit is not compatible with the confirmed signal.",
    "needs_cycle_signal": "Needs cycle signal",
    "incomplete_cycle": "The latest cycle has no confirmed end.",
    "cooldown": "A deviation advisory cleared and is inside the cooldown.",
    "robust_deviation": "Repeated robust scores passed the demo threshold. No ticket is opened.",
    "cleared": "The robust score fell below the hysteresis level.",
    "within_band": "Recent scores stay inside the demo threshold.",
    "disconnected": "The source is disconnected. The estimate is invalidated.",
    "mapping_changed": "The confirmed mapping revision changed.",
    "profile_changed": "The machine profile revision changed.",
}


def config_document() -> dict:
    return dict(DEMO_CONFIG)


def _finite(value) -> float | None:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number):
        return None
    return number


def _median(values: list[float]) -> float:
    ordered = sorted(values)
    count = len(ordered)
    mid = count // 2
    if count % 2:
        return ordered[mid]
    return (ordered[mid - 1] + ordered[mid]) / 2


def _coverage(times: list[datetime], cadence_s: float) -> float:
    if len(times) < 2:
        return 1.0 if times else 0.0
    span = (times[-1] - times[0]).total_seconds()
    slots = int(round(span / cadence_s)) + 1
    if slots <= 0:
        return 0.0
    return len(times) / slots


def _compatible(sample_unit: str | None, signal_unit: str) -> bool:
    if not sample_unit or sample_unit == signal_unit:
        return True
    left = UNIT_DIMENSION.get(sample_unit)
    right = UNIT_DIMENSION.get(signal_unit)
    if left is None or right is None:
        return False
    return left == right


def prepare(readings: list[dict], *, mode: str, unit: str, config: dict, as_of: datetime) -> dict:
    """Keep confirmed, good, finite, in-order points for one mode. No future rows."""
    kept: list[dict] = []
    excluded = 0
    invalid_unit = False
    for row in readings:
        if row.get("origin") == "replay" and row.get("liveFeed") is True:
            excluded += 1
            continue
        observed = row.get("observedAt")
        if not isinstance(observed, datetime) or observed > as_of:
            excluded += 1
            continue
        if not _compatible(row.get("unit"), unit):
            invalid_unit = True
            excluded += 1
            continue
        if str(row.get("quality") or "") != "good":
            excluded += 1
            continue
        value = _finite(row.get("value"))
        if value is None:
            excluded += 1
            continue
        kept.append(
            {
                "id": str(row.get("id") or ""),
                "observedAt": observed,
                "value": value,
                "mode": str(row.get("mode") or "unknown"),
                "unit": str(row.get("unit") or unit),
            }
        )
    kept.sort(key=lambda item: (item["observedAt"], item["id"]))
    deduped: list[dict] = []
    for item in kept:
        if deduped and item["observedAt"] == deduped[-1]["observedAt"]:
            excluded += 1
            continue
        deduped.append(item)
    if not deduped:
        return {
            "ok": False,
            "reason": "invalid_units" if invalid_unit else "invalid_data",
            "excluded": excluded,
            "points": [],
            "baseline": [],
            "window": [],
        }
    latest = deduped[-1]
    if invalid_unit and latest["unit"] != unit and not _compatible(latest["unit"], unit):
        return {"ok": False, "reason": "invalid_units", "excluded": excluded, "points": deduped, "baseline": [], "window": []}
    if latest["mode"] != mode:
        return {
            "ok": False,
            "reason": "changed_operating_mode",
            "excluded": excluded,
            "points": deduped,
            "baseline": [],
            "window": [],
            "latest": latest,
        }
    same = [item for item in deduped if item["mode"] == mode]
    # A short gap that only exists because the mode changed is not a data gap.
    for previous, current in zip(deduped, deduped[1:]):
        gap = (current["observedAt"] - previous["observedAt"]).total_seconds()
        if previous["mode"] != current["mode"] and gap <= float(config["gapBreakS"]) and current is latest:
            return {
                "ok": False,
                "reason": "changed_operating_mode",
                "excluded": excluded,
                "points": deduped,
                "baseline": [],
                "window": [],
                "latest": latest,
            }
    segments: list[list[dict]] = []
    bucket: list[dict] = []
    for item in same:
        if bucket:
            gap = (item["observedAt"] - bucket[-1]["observedAt"]).total_seconds()
            if gap > float(config["gapBreakS"]):
                segments.append(bucket)
                bucket = []
        bucket.append(item)
    if bucket:
        segments.append(bucket)
    current = segments[-1] if segments else []
    need_window = int(config["currentPoints"])
    need_base = int(config["baselinePoints"])
    window = current[-need_window:] if len(current) >= need_window else list(current)
    if len(current) >= need_window + need_base:
        baseline = current[-(need_window + need_base) : -need_window]
    elif len(current) > len(window) and len(segments) == 1:
        baseline = current[: len(current) - len(window)]
        baseline = baseline[-need_base:]
    elif len(segments) >= 2:
        baseline = segments[-2][-need_base:]
    else:
        baseline = []
    return {
        "ok": True,
        "reason": None,
        "excluded": excluded,
        "points": same,
        "baseline": baseline,
        "window": window,
        "latest": latest,
        "segmentCount": len(segments),
    }


def _window_ok(points: list[dict], expected: int, coverage_min: float, cadence_s: float) -> bool:
    if len(points) < expected:
        return False
    return _coverage([item["observedAt"] for item in points], cadence_s) + 1e-9 >= coverage_min


def robust_scores(baseline: list[dict], window: list[dict], config: dict) -> dict:
    if len(baseline) < int(config["baselinePoints"]):
        return {
            "reason": "learning",
            "message": f"{len(baseline)} of {int(config['baselinePoints'])} baseline readings collected",
            "median": None,
            "mad": None,
            "scores": [],
        }
    if not _window_ok(baseline, int(config["baselinePoints"]), float(config["baselineCoverage"]), float(config["cadenceS"])):
        return {
            "reason": "insufficient_history",
            "message": "Baseline coverage is below the demo gate.",
            "median": None,
            "mad": None,
            "scores": [],
        }
    values = [item["value"] for item in baseline]
    median = _median(values)
    mad = _median([abs(value - median) for value in values])
    if mad == 0:
        return {
            "reason": "insufficient_variation",
            "message": REASON_TEXT["insufficient_variation"],
            "median": median,
            "mad": 0.0,
            "scores": [],
            "baselineStart": baseline[0]["observedAt"],
            "baselineEnd": baseline[-1]["observedAt"],
        }
    scale = float(config["scoreScale"])
    scores = []
    for item in window:
        score = scale * (item["value"] - median) / mad
        scores.append({"id": item["id"], "observedAt": item["observedAt"], "value": item["value"], "score": score})
    return {
        "reason": None,
        "median": median,
        "mad": mad,
        "scores": scores,
        "baselineStart": baseline[0]["observedAt"],
        "baselineEnd": baseline[-1]["observedAt"],
    }


def apply_deviation(score_row: dict, state: dict | None, config: dict, as_of: datetime) -> tuple[dict, dict]:
    """Repeat-deviation advisory with hysteresis and cooldown. Never a ticket."""
    previous = dict(state or {})
    if score_row.get("reason"):
        return (
            {
                "reason": score_row["reason"],
                "message": score_row.get("message") or REASON_TEXT.get(score_row["reason"], score_row["reason"]),
                "active": False,
                "evidence": [],
                "median": score_row.get("median"),
                "mad": score_row.get("mad"),
                "baselineStart": score_row.get("baselineStart"),
                "baselineEnd": score_row.get("baselineEnd"),
                "opensTicket": False,
            },
            previous,
        )
    scores = list(score_row.get("scores") or [])
    threshold = float(config["scoreThreshold"])
    hysteresis = float(config["hysteresis"])
    need = int(config["consecutive"])
    streak: list[dict] = []
    for item in reversed(scores):
        if abs(item["score"]) > threshold:
            streak.append(item)
        else:
            break
    streak.reverse()
    latest = scores[-1] if scores else None
    active = bool(previous.get("active"))
    frozen = previous.get("frozen")
    if frozen and score_row.get("median") is not None:
        # Suspected anomaly: keep the earlier baseline that raised the advisory.
        pass
    cooldown_until = previous.get("cooldownUntil")
    if isinstance(cooldown_until, str):
        cooldown_until = datetime.fromisoformat(cooldown_until)
    next_state = {
        "active": active,
        "frozen": frozen or {
            "median": score_row.get("median"),
            "mad": score_row.get("mad"),
            "baselineStart": _iso(score_row.get("baselineStart")),
            "baselineEnd": _iso(score_row.get("baselineEnd")),
        },
        "cooldownUntil": _iso(cooldown_until) if cooldown_until else None,
        "clearedAt": previous.get("clearedAt"),
    }
    if active:
        if latest is not None and abs(latest["score"]) < hysteresis:
            cleared = as_of
            cooldown = as_of + timedelta(seconds=float(config["cooldownS"]))
            next_state.update({"active": False, "clearedAt": _iso(cleared), "cooldownUntil": _iso(cooldown)})
            return (
                _deviation_body("cleared", score_row, [], cleared_at=cleared),
                next_state,
            )
        evidence = streak or ([latest] if latest else [])
        next_state["active"] = True
        return (_deviation_body("robust_deviation", score_row, evidence), next_state)
    if len(streak) >= need:
        if cooldown_until is not None and as_of < cooldown_until:
            return (_deviation_body("cooldown", score_row, streak), next_state)
        next_state["active"] = True
        next_state["frozen"] = {
            "median": score_row.get("median"),
            "mad": score_row.get("mad"),
            "baselineStart": _iso(score_row.get("baselineStart")),
            "baselineEnd": _iso(score_row.get("baselineEnd")),
        }
        next_state["since"] = _iso(streak[0]["observedAt"])
        return (_deviation_body("robust_deviation", score_row, streak), next_state)
    return (_deviation_body("within_band", score_row, []), next_state)


def _deviation_body(reason: str, score_row: dict, evidence: list[dict], cleared_at: datetime | None = None) -> dict:
    return {
        "reason": reason,
        "message": REASON_TEXT.get(reason, reason),
        "active": reason == "robust_deviation",
        "evidence": [
            {"id": item["id"], "observedAt": item["observedAt"], "value": item["value"], "score": item["score"]}
            for item in evidence
        ],
        "median": score_row.get("median"),
        "mad": score_row.get("mad"),
        "baselineStart": score_row.get("baselineStart"),
        "baselineEnd": score_row.get("baselineEnd"),
        "clearedAt": cleared_at,
        "opensTicket": False,
    }


def linear_trend(window: list[dict], *, limit: float, unit: str, config: dict) -> dict:
    """OLS on elapsed seconds. Crossing uses (limit - latest) / slope."""
    expected = int(config["currentPoints"])
    if len(window) < expected or not _window_ok(window, expected, float(config["baselineCoverage"]), float(config["cadenceS"])):
        return _trend_abstain("insufficient_history", window, unit, limit)
    start = window[0]["observedAt"]
    elapsed = [(item["observedAt"] - start).total_seconds() for item in window]
    values = [item["value"] for item in window]
    latest = values[-1]
    span = elapsed[-1] - elapsed[0]
    if latest >= limit:
        body = _trend_abstain("already_above_limit", window, unit, limit)
        body["message"] = "Already above limit"
        body["latest"] = latest
        return body
    fit = _ols(elapsed, values)
    if fit is None or span <= 0:
        return _trend_abstain("flat_trend", window, unit, limit)
    slope, intercept, r2 = fit
    calculation = {
        "method": "ordinary_least_squares",
        "x": "elapsed seconds from the first point in the current window",
        "formula": "(limit - latest) / slope",
        "slope": slope,
        "slopeUnit": f"{unit}/s",
        "intercept": intercept,
        "fitR2": r2,
        "fitR2Meaning": "Coefficient of determination for this line. Not a confidence score.",
        "latest": latest,
        "limit": limit,
        "unit": unit,
        "dataRange": {"from": window[0]["observedAt"], "to": window[-1]["observedAt"]},
        "latestTimestamp": window[-1]["observedAt"],
        "windowSpanS": span,
    }
    if slope < 0:
        return _trend_abstain("downward_slope", window, unit, limit, calculation)
    if slope < float(config["minSlopePerSecond"]):
        return _trend_abstain("flat_trend", window, unit, limit, calculation)
    if r2 < float(config["minFitR2"]):
        return _trend_abstain("noisy_fit", window, unit, limit, calculation)
    seconds = (limit - latest) / slope
    calculation["secondsToLimit"] = seconds
    if seconds <= 0 or not math.isfinite(seconds):
        return _trend_abstain("implausible", window, unit, limit, calculation)
    if seconds > span:
        return _trend_abstain("beyond_horizon", window, unit, limit, calculation)
    crossing = window[-1]["observedAt"] + timedelta(seconds=seconds)
    return {
        "reason": "crossing_estimated",
        "message": REASON_TEXT["crossing_estimated"],
        "estimateS": seconds,
        "estimateAt": crossing,
        "slope": slope,
        "fitR2": r2,
        "latest": latest,
        "limit": limit,
        "unit": unit,
        "calculation": calculation,
        "baselineStart": window[0]["observedAt"],
        "baselineEnd": window[-1]["observedAt"],
    }


def _ols(elapsed: list[float], values: list[float]) -> tuple[float, float, float] | None:
    count = len(values)
    if count < 2:
        return None
    mean_x = sum(elapsed) / count
    mean_y = sum(values) / count
    var_x = sum((item - mean_x) ** 2 for item in elapsed)
    if var_x == 0:
        return None
    cov = sum((x - mean_x) * (y - mean_y) for x, y in zip(elapsed, values))
    slope = cov / var_x
    intercept = mean_y - slope * mean_x
    residual = sum((y - (intercept + slope * x)) ** 2 for x, y in zip(elapsed, values))
    total = sum((y - mean_y) ** 2 for y in values)
    r2 = 1.0 if total == 0 else 1 - residual / total
    return slope, intercept, r2


def _trend_abstain(reason: str, window: list[dict], unit: str, limit: float, calculation: dict | None = None) -> dict:
    return {
        "reason": reason,
        "message": REASON_TEXT.get(reason, reason),
        "estimateS": None,
        "estimateAt": None,
        "slope": None if not calculation else calculation.get("slope"),
        "fitR2": None if not calculation else calculation.get("fitR2"),
        "latest": None if not window else window[-1]["value"],
        "limit": limit,
        "unit": unit,
        "calculation": calculation,
        "baselineStart": None if not window else window[0]["observedAt"],
        "baselineEnd": None if not window else window[-1]["observedAt"],
    }


def aggregate_cycles(measures: list[dict], markers: list[dict] | None, *, as_of: datetime) -> dict:
    """Complete cycles only. Missing markers abstain with a fixed sentence."""
    if not markers:
        return {
            "reason": "needs_cycle_signal",
            "message": "Needs cycle signal",
            "cycles": [],
            "coverage": None,
        }
    points = [row for row in markers if isinstance(row.get("observedAt"), datetime) and row["observedAt"] <= as_of]
    points.sort(key=lambda row: row["observedAt"])
    if not points:
        return {"reason": "needs_cycle_signal", "message": "Needs cycle signal", "cycles": [], "coverage": None}
    measures_ok = [
        row
        for row in measures
        if isinstance(row.get("observedAt"), datetime) and row["observedAt"] <= as_of and _finite(row.get("value")) is not None
    ]
    cycles = []
    open_at: datetime | None = None
    previous = 0.0
    for row in points:
        level = _finite(row.get("value")) or 0.0
        high = level >= 0.5
        if high and previous < 0.5:
            open_at = row["observedAt"]
        elif not high and previous >= 0.5 and open_at is not None:
            cycles.append((open_at, row["observedAt"]))
            open_at = None
        previous = level
    if not cycles:
        return {
            "reason": "incomplete_cycle",
            "message": REASON_TEXT["incomplete_cycle"],
            "cycles": [],
            "coverage": 0.0,
            "openCycle": open_at is not None,
        }
    summaries = []
    covered = 0
    for start, end in cycles:
        inside = [row for row in measures_ok if start <= row["observedAt"] <= end and str(row.get("quality") or "good") == "good"]
        covered += len(inside)
        if not inside:
            continue
        values = [_finite(row["value"]) for row in inside]
        summaries.append(
            {
                "start": start,
                "end": end,
                "samples": len(inside),
                "mean": sum(value for value in values if value is not None) / len(inside),
            }
        )
    span_samples = [row for row in measures_ok if cycles[0][0] <= row["observedAt"] <= cycles[-1][1]]
    coverage = None if not span_samples else covered / len(span_samples)
    return {
        "reason": "cycles_aggregated" if summaries else "incomplete_cycle",
        "message": "Complete cycles only." if summaries else REASON_TEXT["incomplete_cycle"],
        "cycles": summaries,
        "coverage": coverage,
        "ignoredOpenCycle": open_at is not None,
    }


def evaluate_readings(
    readings: list[dict],
    *,
    mode: str,
    unit: str,
    limit: float,
    config: dict | None = None,
    as_of: datetime | None = None,
    now: datetime | None = None,
    stale_after_s: float = 30,
    state: dict | None = None,
    markers: list[dict] | None = None,
    want_cycle: bool = False,
    frozen_baseline: dict | None = None,
) -> dict:
    """One as-of evaluation. ``now`` is only the freshness clock, not a feature."""
    chosen = dict(DEMO_CONFIG if config is None else config)
    if as_of is None:
        times = [row["observedAt"] for row in readings if isinstance(row.get("observedAt"), datetime)]
        as_of = max(times) if times else datetime.min.replace(tzinfo=None)
    prepared = prepare(readings, mode=mode, unit=unit, config=chosen, as_of=as_of)
    latest_at = None if not prepared.get("latest") else prepared["latest"]["observedAt"]
    if prepared.get("window"):
        latest_at = prepared["window"][-1]["observedAt"]
    age = None if latest_at is None or now is None else (now - latest_at).total_seconds()
    stale = age is not None and age > stale_after_s
    if not prepared["ok"]:
        reason = "stale" if stale else prepared["reason"]
        return {
            "asOf": as_of,
            "stale": stale,
            "deviation": {"reason": reason, "message": REASON_TEXT.get(reason, reason), "opensTicket": False, "active": False},
            "trend": _trend_abstain(reason, [], unit, limit),
            "cycle": aggregate_cycles(readings, markers, as_of=as_of) if want_cycle else None,
            "excluded": prepared.get("excluded") or 0,
            "state": state or {},
        }
    baseline = list(prepared["baseline"])
    window = list(prepared["window"])
    if frozen_baseline and frozen_baseline.get("values"):
        baseline = list(frozen_baseline["values"])
    scores = robust_scores(baseline, window, chosen)
    if frozen_baseline and frozen_baseline.get("median") is not None and scores.get("scores") is not None and not scores.get("reason"):
        median = float(frozen_baseline["median"])
        mad = float(frozen_baseline["mad"])
        if mad == 0:
            scores = {**scores, "reason": "insufficient_variation", "message": REASON_TEXT["insufficient_variation"], "scores": []}
        else:
            scale = float(chosen["scoreScale"])
            scores = {
                **scores,
                "median": median,
                "mad": mad,
                "scores": [
                    {
                        "id": item["id"],
                        "observedAt": item["observedAt"],
                        "value": item["value"],
                        "score": scale * (item["value"] - median) / mad,
                    }
                    for item in window
                ],
                "baselineStart": frozen_baseline.get("baselineStart"),
                "baselineEnd": frozen_baseline.get("baselineEnd"),
            }
    deviation, next_state = apply_deviation(scores, state, chosen, as_of)
    trend = linear_trend(window, limit=limit, unit=unit, config=chosen)
    if len(prepared["baseline"]) < int(chosen["baselinePoints"]) and trend["reason"] == "insufficient_history":
        trend = {
            **trend,
            "reason": "learning",
            "message": f"{len(prepared['baseline'])} of {int(chosen['baselinePoints'])} baseline readings collected",
        }
    if stale:
        trend = {
            **trend,
            "reason": "stale",
            "message": REASON_TEXT["stale"],
            "estimateS": None,
            "estimateAt": None,
        }
        deviation = {**deviation, "reason": "stale", "message": REASON_TEXT["stale"], "active": False}
    learning_n = len(prepared["baseline"])
    if learning_n < int(chosen["baselinePoints"]):
        message = f"{learning_n} of {int(chosen['baselinePoints'])} baseline readings collected"
        if deviation["reason"] in {"learning", "insufficient_history"}:
            deviation = {**deviation, "reason": "learning", "message": message}
    cycle = aggregate_cycles(readings, markers, as_of=as_of) if want_cycle else None
    return {
        "asOf": as_of,
        "stale": stale,
        "mode": mode,
        "unit": unit,
        "configVersion": chosen["version"],
        "deviation": deviation,
        "trend": trend,
        "cycle": cycle,
        "excluded": prepared["excluded"],
        "windowPoints": len(window),
        "baselinePoints": len(prepared["baseline"]),
        "state": next_state,
        "demoNotice": chosen["notice"],
    }


def walk_forward(readings: list[dict], *, mode: str, unit: str, limit: float, events: list[datetime], config: dict | None = None, stale_after_s: float = 10**9) -> dict:
    """Score each prefix with no later observation. Synthetic only."""
    chosen = dict(DEMO_CONFIG if config is None else config)
    ordered = sorted(
        [row for row in readings if isinstance(row.get("observedAt"), datetime)],
        key=lambda row: row["observedAt"],
    )
    false_alerts = 0
    matched = []
    abstentions = 0
    eligible = 0
    estimates = []
    tolerance = float(chosen["matchToleranceS"])
    for index in range(len(ordered)):
        as_of = ordered[index]["observedAt"]
        result = evaluate_readings(
            ordered[: index + 1],
            mode=mode,
            unit=unit,
            limit=limit,
            config=chosen,
            as_of=as_of,
            now=as_of,
            stale_after_s=stale_after_s,
        )
        trend = result["trend"]
        if result.get("windowPoints") != int(chosen["currentPoints"]) or result.get("baselinePoints", 0) < int(chosen["baselinePoints"]):
            continue
        eligible += 1
        if trend.get("reason") != "crossing_estimated":
            abstentions += 1
            continue
        estimate_at = trend.get("estimateAt")
        estimates.append(estimate_at)
        hit = None
        for event in events:
            if estimate_at is not None and abs((estimate_at - event).total_seconds()) <= tolerance and as_of <= event:
                hit = event
                break
        if hit is None:
            horizon = trend.get("calculation") or {}
            span = float(horizon.get("windowSpanS") or 0)
            future_hit = any(as_of <= event <= as_of + timedelta(seconds=span + tolerance) for event in events)
            if not future_hit:
                false_alerts += 1
        else:
            matched.append((estimate_at - hit).total_seconds())
    missed = 0
    for event in events:
        if not any(estimate is not None and abs((estimate - event).total_seconds()) <= tolerance for estimate in estimates):
            missed += 1
    errors = [abs(item) for item in matched]
    return {
        "synthetic": True,
        "realValidation": False,
        "matchToleranceS": tolerance,
        "eligibleWindows": eligible,
        "abstentions": abstentions,
        "falseAlerts": false_alerts,
        "missedCrossings": missed,
        "matched": len(matched),
        "meanAbsoluteTimeErrorS": None if not errors else sum(errors) / len(errors),
        "notice": "Synthetic walk-forward on a fixture. This is not plant validation.",
    }


def _iso(value) -> str | None:
    if value is None:
        return None
    if isinstance(value, str):
        return value
    if isinstance(value, datetime):
        return value.isoformat()
    return str(value)


def rising_fixture(*, end: datetime, end_value: float = 6.5, slope_per_s: float = 0.02, points: int = 84, cadence_s: int = 5, unit: str = "mm/s", mode: str = "production") -> list[dict]:
    """Clean line. The last 24 points end at ``end_value`` with the given slope."""
    rows = []
    start_index = points - 1
    for index in range(points):
        observed = end - timedelta(seconds=(start_index - index) * cadence_s)
        value = end_value - slope_per_s * ((start_index - index) * cadence_s)
        rows.append(
            {
                "id": f"fx-{index}",
                "observedAt": observed,
                "value": f"{value:.6f}",
                "quality": "good",
                "mode": mode,
                "unit": unit,
                "origin": "live",
            }
        )
    return rows


def register_handlers() -> None:
    from worker.ops_jobs import register

    register("advisory.evaluate", run_job)


def run_job(db, job) -> None:
    from app.v1.store import as_utc

    payload = dict(job.payload or {})
    if payload.get("evaluated") is True:
        return
    moment = as_utc(datetime.fromisoformat(payload["now"])) if payload.get("now") else None
    evaluate_deployment(db, str(payload["deploymentId"]), now=moment)
    job.payload = {**dict(job.payload or {}), "evaluated": True}
    if payload.get("once") is True:
        return
    schedule_next(db, job, now=moment)


def schedule_next(db, job, *, now: datetime | None) -> None:
    from app.v1.ops.models import OpsJob
    from app.v1.store import as_utc, utcnow
    from sqlalchemy import select

    moment = as_utc(now or utcnow())
    dedup = f"advisory-next:{job.payload.get('deploymentId')}:{_iso(moment)}"
    existing = db.scalar(
        select(OpsJob).where(
            OpsJob.site_id == job.site_id,
            OpsJob.dedup_key == dedup,
            OpsJob.status.in_(("queued", "leased")),
        )
    )
    if existing is not None:
        return
    db.add(
        OpsJob(
            site_id=job.site_id,
            line_id=job.line_id,
            kind="advisory.evaluate",
            status="queued",
            dedup_key=dedup,
            payload={"deploymentId": job.payload.get("deploymentId"), "once": False},
            attempts=0,
            not_before=moment + timedelta(seconds=float(DEMO_CONFIG["cadenceS"])),
        )
    )


def enqueue(db, deployment, *, now: datetime | None = None, once: bool = False) -> None:
    from app.v1.ops.models import OpsJob
    from app.v1.store import as_utc, utcnow
    from sqlalchemy import select

    moment = as_utc(now or utcnow())
    dedup = f"advisory:{deployment.id}:{_iso(moment)}:{int(once)}"
    existing = db.scalar(
        select(OpsJob).where(
            OpsJob.site_id == deployment.site_id,
            OpsJob.dedup_key == dedup,
            OpsJob.status.in_(("queued", "leased")),
        )
    )
    if existing is not None:
        return
    db.add(
        OpsJob(
            site_id=deployment.site_id,
            line_id=deployment.line_id,
            kind="advisory.evaluate",
            status="queued",
            dedup_key=dedup,
            payload={"deploymentId": deployment.id, "now": _iso(moment), "once": once},
            attempts=0,
            not_before=moment,
        )
    )


def evaluate_deployment(db, deployment_id: str, *, now: datetime | None = None) -> dict:
    """Persist one live result per kind and watermark. A second call deduplicates."""
    from sqlalchemy import select

    from app.v1.ops.models import (
        AssetProfile,
        Connection,
        OpsAdvisoryDeployment,
        OpsPrediction,
        SampleExtension,
        SignalBinding,
    )
    from app.v1.store import Limit, Sample, Signal, as_utc, new_id, utcnow

    row = db.get(OpsAdvisoryDeployment, deployment_id)
    if row is None or row.status != "active":
        return {"skipped": True}
    moment = as_utc(now or utcnow())
    signal = db.get(Signal, row.signal_id)
    binding = db.get(SignalBinding, row.binding_id)
    connection = None if binding is None else db.get(Connection, binding.connection_id)
    profile = db.scalar(select(AssetProfile).where(AssetProfile.site_id == row.site_id, AssetProfile.asset_id == row.asset_id))
    limit = None if row.limit_id is None else db.get(Limit, row.limit_id)
    invalidate = None
    if connection is None or connection.status != "active":
        invalidate = "disconnected"
    elif binding is None or binding.status != "active" or int(binding.revision) != int(row.mapping_revision):
        invalidate = "mapping_changed"
    elif profile is None or int(profile.revision) != int(row.profile_revision):
        invalidate = "profile_changed"
    if invalidate:
        _invalidate(db, row, invalidate)
        return {"invalidated": invalidate}
    samples = list(
        db.scalars(
            select(Sample)
            .where(Sample.site_id == row.site_id, Sample.signal_id == row.signal_id, Sample.observed_at <= moment)
            .order_by(Sample.observed_at.asc())
        )
    )
    extensions = {
        item.sample_id: item
        for item in db.scalars(select(SampleExtension).where(SampleExtension.site_id == row.site_id, SampleExtension.signal_id == row.signal_id))
    }
    readings = []
    for sample in samples:
        extension = extensions.get(sample.id)
        if extension is not None and extension.origin == "replay":
            continue
        readings.append(
            {
                "id": sample.id,
                "observedAt": as_utc(sample.observed_at),
                "value": sample.value,
                "quality": sample.quality,
                "mode": None if extension is None else extension.mode,
                "unit": signal.unit if extension is None else extension.original_unit,
                "origin": "live",
                "liveFeed": True,
            }
        )
    markers = None
    if row.cycle_signal_id:
        marker_samples = list(
            db.scalars(
                select(Sample)
                .where(Sample.site_id == row.site_id, Sample.signal_id == row.cycle_signal_id, Sample.observed_at <= moment)
                .order_by(Sample.observed_at.asc())
            )
        )
        markers = [
            {"id": item.id, "observedAt": as_utc(item.observed_at), "value": item.value, "quality": item.quality}
            for item in marker_samples
        ]
    if not readings:
        result = evaluate_readings([], mode=row.mode, unit=signal.unit, limit=float(limit.value) if limit is not None else 0, as_of=moment, now=moment, stale_after_s=signal.stale_after_s, want_cycle=bool(row.want_cycle), markers=markers)
    else:
        as_of = readings[-1]["observedAt"]
        frozen = None
        state = dict(row.anomaly_json or {})
        if state.get("active") and state.get("frozen"):
            frozen = state["frozen"]
        result = evaluate_readings(
            readings,
            mode=row.mode,
            unit=signal.unit,
            limit=float(limit.value) if limit is not None else 0,
            as_of=as_of,
            now=moment,
            stale_after_s=signal.stale_after_s,
            state=state,
            frozen_baseline=frozen,
            want_cycle=bool(row.want_cycle),
            markers=markers,
        )
        row.anomaly_json = _jsonable(result.get("state") or {})
    wrote = []
    for kind, body in (("robust_deviation", result["deviation"]), ("linear_trend", result["trend"])):
        if body is None:
            continue
        stored = _insert_prediction(
            db,
            row,
            kind=kind,
            body=body,
            result=result,
            signal=signal,
            binding=binding,
            connection=connection,
            limit=limit,
            now=moment,
        )
        if stored is not None:
            wrote.append(stored.id)
    if result.get("cycle") is not None:
        stored = _insert_prediction(
            db,
            row,
            kind="cycle_aggregation",
            body=result["cycle"],
            result=result,
            signal=signal,
            binding=binding,
            connection=connection,
            limit=limit,
            now=moment,
        )
        if stored is not None:
            wrote.append(stored.id)
    db.flush()
    return {"wrote": wrote, "stale": result.get("stale"), "trend": result["trend"].get("reason"), "deviation": result["deviation"].get("reason")}


def _invalidate(db, row, reason: str) -> None:
    from sqlalchemy import update

    from app.v1.ops.models import OpsPrediction

    db.execute(
        update(OpsPrediction)
        .where(
            OpsPrediction.site_id == row.site_id,
            OpsPrediction.deployment_id == row.id,
            OpsPrediction.validity == "valid",
            OpsPrediction.source == "live",
        )
        .values(validity="invalidated", reason_code=reason, reason_text=REASON_TEXT.get(reason, reason), estimate_seconds=None)
    )
    row.status = "invalidated"


def _insert_prediction(db, row, *, kind: str, body: dict, result: dict, signal, binding, connection, limit, now: datetime):
    from app.v1.ops.models import OpsPrediction
    from app.v1.store import new_id
    from sqlalchemy import select

    reason = str(body.get("reason") or "abstain")
    validity = "stale" if result.get("stale") or reason == "stale" else "valid"
    if reason in {"disconnected", "mapping_changed", "profile_changed"}:
        validity = "invalidated"
    as_of = result.get("asOf")
    watermark = f"{_iso(as_of)}|{kind}"
    dedup = f"{row.id}|{kind}|{watermark}|{validity}|{reason}"
    existing = db.scalar(select(OpsPrediction).where(OpsPrediction.site_id == row.site_id, OpsPrediction.dedup_key == dedup))
    if existing is not None:
        return None
    estimate_s = body.get("estimateS")
    valid_until = None if as_of is None else as_of + timedelta(seconds=int(signal.stale_after_s))
    if validity != "valid":
        estimate_s = None
    stored = OpsPrediction(
        id=new_id(),
        site_id=row.site_id,
        line_id=row.line_id,
        asset_id=row.asset_id,
        signal_id=row.signal_id,
        deployment_id=row.id,
        pipeline_id=row.pipeline_id,
        revision=row.revision,
        kind=kind,
        source="live",
        as_of=as_of or now,
        valid_until=valid_until,
        validity=validity,
        mode=row.mode,
        connection_id=None if connection is None else connection.id,
        binding_id=binding.id,
        mapping_revision=row.mapping_revision,
        profile_revision=row.profile_revision,
        model_revision=MODEL_REVISION,
        config_version=DEMO_CONFIG["version"],
        watermark=watermark,
        dedup_key=dedup,
        baseline_start=_as_dt(body.get("baselineStart")),
        baseline_end=_as_dt(body.get("baselineEnd")),
        slope=None if body.get("slope") is None else Decimal(str(body["slope"])),
        fit_r2=None if body.get("fitR2") is None else Decimal(str(body["fitR2"])),
        estimate_seconds=None if estimate_s is None else Decimal(str(estimate_s)),
        estimate_at=body.get("estimateAt") if validity == "valid" else None,
        limit_value=None if limit is None else limit.value,
        unit=signal.unit,
        quality_json={"windowPoints": result.get("windowPoints"), "baselinePoints": result.get("baselinePoints"), "excluded": result.get("excluded"), "stale": bool(result.get("stale"))},
        evidence_json=_jsonable({"calculation": body.get("calculation"), "evidence": body.get("evidence"), "cycles": body.get("cycles"), "coverage": body.get("coverage"), "median": body.get("median"), "mad": body.get("mad"), "clearedAt": body.get("clearedAt"), "demoNotice": result.get("demoNotice")}),
        reason_code=reason,
        reason_text=str(body.get("message") or REASON_TEXT.get(reason, reason)),
        opens_ticket=False,
    )
    db.add(stored)
    return stored


def _as_dt(value):
    if isinstance(value, datetime):
        return value
    return None


def _jsonable(value):
    if isinstance(value, datetime):
        return value.isoformat()
    if isinstance(value, Decimal):
        return format(value, "f")
    if isinstance(value, dict):
        return {str(key): _jsonable(item) for key, item in value.items()}
    if isinstance(value, list):
        return [_jsonable(item) for item in value]
    if isinstance(value, float):
        if not math.isfinite(value):
            return None
        return value
    return value
