"""Deterministic excursion detection, drift analytics (EWMA/Z-score/CUSUM), and RUL estimation.

Strictly read-only on PLCs/OT equipment. High-confidence drift creates ONLY
**draft** SAP maintenance notifications and technician alerts for human review.
"""

from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.enterprise.models import (
    EnterpriseIncident,
    EnterpriseTelemetry,
    KGNode,
    PredictiveForecast,
    SAPNotification,
    new_id,
)

DEFAULT_SIGNAL_LIMITS: dict[str, dict[str, float]] = {
    "vibration_mm_s": {"nominal": 2.4, "warning": 4.5, "critical": 7.5},
    "vibration": {"nominal": 2.4, "warning": 4.5, "critical": 7.5},
    "temperature_c": {"nominal": 58.0, "warning": 75.0, "critical": 90.0},
    "temperature": {"nominal": 58.0, "warning": 75.0, "critical": 90.0},
    "pressure_bar": {"nominal": 6.0, "warning": 8.2, "critical": 9.5},
    "current_a": {"nominal": 18.0, "warning": 24.0, "critical": 30.0},
    "humidity_pct": {"nominal": 45.0, "warning": 65.0, "critical": 80.0},
}


def compute_ewma(values: list[float], alpha: float = 0.3) -> float:
    if not values:
        return 0.0
    ewma = values[0]
    for v in values[1:]:
        ewma = alpha * v + (1.0 - alpha) * ewma
    return ewma


def compute_z_score(values: list[float]) -> float:
    if len(values) < 3:
        return 0.0
    baseline = values[:-1]
    mean = sum(baseline) / len(baseline)
    variance = sum((x - mean) ** 2 for x in baseline) / max(1, len(baseline) - 1)
    std = math.sqrt(variance)
    if std < 1e-6:
        return 0.0 if abs(values[-1] - mean) < 1e-6 else (3.5 if values[-1] > mean else -3.5)
    return (values[-1] - mean) / std


def compute_cusum_pos(values: list[float], reference: float, k_slack: float = 0.25) -> float:
    if not values:
        return 0.0
    s_pos = 0.0
    for v in values:
        s_pos = max(0.0, s_pos + (v - reference) - k_slack)
    return s_pos


def linear_slope(points: list[tuple[float, float]]) -> float:
    """Least-squares slope (units per hour)."""
    if len(points) < 2:
        return 0.0
    n = len(points)
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    x_mean = sum(xs) / n
    y_mean = sum(ys) / n
    denom = sum((x - x_mean) ** 2 for x in xs)
    if denom < 1e-9:
        return 0.0
    return sum((x - x_mean) * (y - y_mean) for x, y in zip(xs, ys)) / denom


def analyze_signal_series(
    values: list[float],
    timestamps: list[datetime],
    nominal: float,
    warning: float,
    critical: float,
) -> dict[str, Any]:
    """Evaluate deterministic excursion state, drift score, Health Score (0-100), and RUL."""
    if not values:
        return {
            "health_score": 100.0,
            "rul_hours": 720.0,
            "rul_low_hours": 540.0,
            "rul_high_hours": 900.0,
            "drift_score": 0.0,
            "ewma_value": nominal,
            "z_score": 0.0,
            "cusum_pos": 0.0,
            "trend_slope": 0.0,
            "confidence": 0.4,
            "estimator": "linear_ewma",
            "severity": "nominal",
            "excursion_state": "normal",
            "recommended_action": "Continue nominal monitoring.",
        }

    ewma_val = compute_ewma(values, alpha=0.32)
    z_score = compute_z_score(values)
    cusum_pos = compute_cusum_pos(values, reference=nominal, k_slack=max(0.1, (warning - nominal) * 0.12))

    # Build time axis in hours relative to first sample (or synthetic spacing if timestamps collide)
    t0 = timestamps[0]
    time_hrs: list[float] = []
    for idx, ts in enumerate(timestamps):
        dt_h = (ts - t0).total_seconds() / 3600.0
        time_hrs.append(dt_h if dt_h > (time_hrs[-1] if time_hrs else -1.0) else (idx * (1.0 / 60.0)))

    slope_per_hr = linear_slope(list(zip(time_hrs, values)))
    current = values[-1]
    span = max(1e-3, critical - nominal)
    ratio = max(0.0, (max(current, ewma_val) - nominal) / span)

    # Excursion classification (sustained vs brief spike)
    recent = values[-min(4, len(values)) :]
    above_warn = sum(1 for v in recent if v >= warning)
    above_crit = sum(1 for v in recent if v >= critical)
    if above_crit >= 2 or current >= critical * 1.05:
        excursion_state = "critical_breach"
    elif above_warn >= 3:
        excursion_state = "sustained_breach"
    elif current >= warning and above_warn == 1:
        excursion_state = "brief_spike"
    elif cusum_pos > span * 1.1 and slope_per_hr > 0:
        excursion_state = "drifting"
    else:
        excursion_state = "normal"

    # Normalized drift score (0..1)
    cusum_norm = min(1.0, cusum_pos / max(0.5, span * 2.2))
    z_norm = min(1.0, max(0.0, z_score) / 4.0)
    slope_norm = min(1.0, max(0.0, slope_per_hr) / max(0.05, span * 0.25))
    drift_score = round(min(1.0, 0.45 * cusum_norm + 0.30 * z_norm + 0.25 * slope_norm), 3)

    # Health Score (0-100)
    health_penalty = ratio * 65.0 + drift_score * 25.0 + (12.0 if excursion_state == "critical_breach" else 0.0)
    health_score = round(max(5.0, min(100.0, 100.0 - health_penalty)), 1)

    # RUL estimator (blend of linear & exponential decay toward critical limit)
    margin = max(0.0, critical - max(current, ewma_val))
    if margin <= 0.01:
        rul_hours = 1.5
        estimator = "threshold_breached"
    elif slope_per_hr > 0.005:
        linear_rul = margin / slope_per_hr
        # Exponential acceleration adjustment under high drift
        accel = 1.0 + drift_score * 0.45
        exp_rul = linear_rul / accel
        rul_hours = max(2.0, min(720.0, 0.5 * linear_rul + 0.5 * exp_rul))
        estimator = "linear_exponential_blend"
    elif ratio > 0.65:
        rul_hours = max(12.0, 120.0 * (1.0 - ratio))
        estimator = "proximity_heuristic"
    else:
        rul_hours = max(168.0, 720.0 * (1.0 - min(0.75, ratio)))
        estimator = "nominal_baseline"

    confidence = round(min(0.95, 0.45 + min(0.35, len(values) * 0.03) + (0.15 if slope_per_hr > 0.01 else 0.0)), 2)
    band_pct = max(0.12, 0.45 - confidence * 0.30)
    rul_low = round(max(0.5, rul_hours * (1.0 - band_pct)), 1)
    rul_high = round(min(1000.0, rul_hours * (1.0 + band_pct)), 1)
    rul_hours = round(rul_hours, 1)

    if health_score < 35 or rul_hours <= 12 or excursion_state == "critical_breach":
        severity = "critical"
        action = "Schedule immediate inspection and prepare spare parts; review draft SAP notification."
    elif health_score < 60 or rul_hours <= 48 or drift_score >= 0.6 or excursion_state == "sustained_breach":
        severity = "high"
        action = "High-confidence drift detected; inspect bearing/thermal assembly on next planned window."
    elif health_score < 80 or drift_score >= 0.35 or excursion_state == "drifting":
        severity = "warning"
        action = "Monitor closely and verify lubrication/calibration during shift walkthrough."
    else:
        severity = "nominal"
        action = "Asset operating within approved engineering envelope."

    return {
        "health_score": health_score,
        "rul_hours": rul_hours,
        "rul_low_hours": rul_low,
        "rul_high_hours": rul_high,
        "drift_score": drift_score,
        "ewma_value": round(ewma_val, 3),
        "z_score": round(z_score, 3),
        "cusum_pos": round(cusum_pos, 3),
        "trend_slope": round(slope_per_hr, 4),
        "confidence": confidence,
        "estimator": estimator,
        "severity": severity,
        "excursion_state": excursion_state,
        "recommended_action": action,
    }


def evaluate_and_persist_forecast(
    db: Session,
    org_id: str,
    asset_id: str,
    signal_name: str,
    max_samples: int = 40,
    *,
    forecast_only: bool = False,
) -> PredictiveForecast | None:
    """Recompute Health/RUL for an asset signal and proactively draft SAP notification on high-confidence drift."""
    rows = list(
        db.scalars(
            select(EnterpriseTelemetry)
            .where(
                EnterpriseTelemetry.org_id == org_id,
                EnterpriseTelemetry.asset_id == asset_id,
                EnterpriseTelemetry.signal_name == signal_name,
            )
            .order_by(desc(EnterpriseTelemetry.recorded_at), desc(EnterpriseTelemetry.id))
            .limit(max_samples)
        ).all()
    )
    if not rows:
        return None
    rows.reverse()

    node = db.scalar(select(KGNode).where(KGNode.org_id == org_id, KGNode.id == asset_id))
    limits_map = ((node.properties_json or {}).get("limits", {}) if node else {}) or {}
    sig_limits = limits_map.get(signal_name) or DEFAULT_SIGNAL_LIMITS.get(signal_name) or {
        "nominal": 50.0,
        "warning": 75.0,
        "critical": 95.0,
    }
    nominal = float(sig_limits.get("nominal", 2.4))
    warning = float(sig_limits.get("warning", 4.5))
    critical = float(sig_limits.get("critical", 7.5))

    values = [float(r.value) for r in rows]
    timestamps = [r.recorded_at for r in rows]
    result = analyze_signal_series(values, timestamps, nominal, warning, critical)

    forecast = db.scalar(
        select(PredictiveForecast).where(
            PredictiveForecast.org_id == org_id,
            PredictiveForecast.asset_id == asset_id,
            PredictiveForecast.signal_name == signal_name,
        )
    )
    if forecast is None:
        forecast = PredictiveForecast(
            id=f"pred-{org_id[:8]}-{asset_id}-{signal_name}"[:96],
            org_id=org_id,
            asset_id=asset_id,
            signal_name=signal_name,
            health_score=result["health_score"],
            rul_hours=result["rul_hours"],
            rul_low_hours=result["rul_low_hours"],
            rul_high_hours=result["rul_high_hours"],
        )
        db.add(forecast)

    for key in (
        "health_score",
        "rul_hours",
        "rul_low_hours",
        "rul_high_hours",
        "drift_score",
        "ewma_value",
        "z_score",
        "cusum_pos",
        "trend_slope",
        "confidence",
        "estimator",
        "severity",
        "excursion_state",
        "recommended_action",
    ):
        setattr(forecast, key, result[key])
    forecast.computed_at = datetime.now(timezone.utc)

    # Update KG node snapshot for 3D floor / topology live status
    if node is not None:
        if node.health_score is None or result["health_score"] <= node.health_score or result["severity"] == "nominal":
            node.health_score = result["health_score"]
        node.rul_hours = min(node.rul_hours, result["rul_hours"]) if (node.rul_hours and result["severity"] != "nominal") else result["rul_hours"]
        node.status = result["severity"] if result["severity"] in {"critical", "high", "warning"} else "nominal"

    if forecast_only:
        db.flush()
        return forecast

    # Proactive semi-autonomous draft SAP notification & technician alert on high-confidence drift
    high_confidence_drift = (
        result["severity"] in {"high", "critical"}
        and (result["drift_score"] >= 0.45 or result["excursion_state"] in {"sustained_breach", "critical_breach"})
    )
    if high_confidence_drift:
        day_key = datetime.now(timezone.utc).strftime("%Y%m%d")
        idem_key = f"drift:{org_id}:{asset_id}:{signal_name}:{day_key}"
        sap_note = db.scalar(
            select(SAPNotification).where(SAPNotification.idempotency_key == idem_key)
        )
        if sap_note is None:
            sap_note = SAPNotification(
                id=new_id("sap"),
                org_id=org_id,
                idempotency_key=idem_key,
                asset_id=asset_id,
                notification_type="M2",
                priority="1" if result["severity"] == "critical" else "2",
                title=f"[DRAFT] Proactive {signal_name} drift on {node.label if node else asset_id}",
                description=(
                    f"Deterministic predictive engine detected {result['excursion_state']} on {signal_name} "
                    f"(EWMA={result['ewma_value']}, Z={result['z_score']}, drift_score={result['drift_score']}, "
                    f"RUL={result['rul_hours']}h [{result['rul_low_hours']}h-{result['rul_high_hours']}h]). "
                    f"Strictly read-only PLC policy. Human review required before dispatch."
                ),
                source="predictive_engine",
                status="draft",
                sync_status="pending",
                payload_json={
                    "asset_id": asset_id,
                    "signal_name": signal_name,
                    "rul_hours": result["rul_hours"],
                    "health_score": result["health_score"],
                    "drift_score": result["drift_score"],
                    "confidence": result["confidence"],
                },
            )
            db.add(sap_note)
        forecast.draft_sap_notification_id = sap_note.id

        # Create/ensure open proactive alert incident
        existing_inc = db.scalar(
            select(EnterpriseIncident).where(
                EnterpriseIncident.org_id == org_id,
                EnterpriseIncident.asset_id == asset_id,
                EnterpriseIncident.signal_name == signal_name,
                EnterpriseIncident.status == "open",
            )
        )
        if existing_inc is None:
            db.add(
                EnterpriseIncident(
                    id=new_id("inc"),
                    org_id=org_id,
                    asset_id=asset_id,
                    title=f"Predictive drift: {signal_name} on {node.label if node else asset_id}",
                    description=result["recommended_action"],
                    severity=result["severity"],
                    status="open",
                    signal_name=signal_name,
                    peak_value=max(values[-5:]),
                    assigned_to="Maintenance Lead",
                    shift_name="Shift A",
                    sap_notification_id=sap_note.id,
                    evidence_json=[
                        {
                            "signal": signal_name,
                            "latest": values[-1],
                            "ewma": result["ewma_value"],
                            "z_score": result["z_score"],
                            "rul_hours": result["rul_hours"],
                        }
                    ],
                )
            )

    db.commit()
    db.refresh(forecast)
    return forecast
