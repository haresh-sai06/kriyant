/**
 * Phase 10 — Understandable and defensible forecasts.
 *
 * Pure, deterministic presentation and verification layer for:
 *  - Enterprise predictive analytics (/intelligence, GET /v1/enterprise/intelligence/predictions)
 *  - Operations trend advisories (/ops/predictions, GET /v1/ops/predictions)
 *
 * No fetch, no timer, no backend ingestion trigger, and no cross-source merging.
 */

import type { PreviewPreference } from "./preview.ts";

export const FORECAST_PREVIEW_PATHS = ["/intelligence", "/ops/predictions"] as const;

export type ForecastSource = "enterprise-predictive" | "ops-advisory";

export type PriorityBucket =
  | "valid-warning"
  | "monitoring-normally"
  | "learning"
  | "unavailable";

export type ForecastFreshness = "fresh" | "stale" | "expired" | "unknown";

export type ForecastHealthTone = "nominal" | "caution" | "critical" | "stale" | "unavailable";

export type ForecastCondition =
  | "rising-below-limit"
  | "already-high"
  | "flat"
  | "negative-slope"
  | "learning"
  | "stale-input"
  | "changed-version"
  | "missing-unit"
  | "heuristic-default"
  | "unverified-provenance"
  | "unavailable";

export interface CalculationLineage {
  readonly id: ForecastSource | "enterprise-live-polling";
  readonly label: string;
  readonly ingestionPath: string;
  readonly readEndpoint: string;
  readonly workerOrModule: string;
  readonly providesForecast: boolean;
  readonly freshnessPolicy: string;
  readonly unavailableReason: string | null;
}

/**
 * Documented calculation lineage per verified backend path.
 * Never triggers ingestion to populate a blank chart.
 */
export const FORECAST_LINEAGES: Readonly<Record<CalculationLineage["id"], CalculationLineage>> = {
  "enterprise-predictive": {
    id: "enterprise-predictive",
    label: "Enterprise statistical estimate",
    ingestionPath: "POST /v1/enterprise/telemetry/ingest -> evaluate_and_persist_forecast",
    readEndpoint: "GET /v1/enterprise/intelligence/predictions",
    workerOrModule: "backend/app/enterprise/predictive.py (EWMA / Z-score / CUSUM / RUL)",
    providesForecast: true,
    freshnessPolicy: "Computed on telemetry ingest (up to 40 samples); stale if computed_at or latest sample exceeds expiry window.",
    unavailableReason: null,
  },
  "ops-advisory": {
    id: "ops-advisory",
    label: "Operations trend forecast",
    ingestionPath: "backend/worker/advisory.py (advisory-demo-1, 60 baseline + 24 current points at 5s cadence)",
    readEndpoint: "GET /v1/ops/predictions",
    workerOrModule: "backend/worker/advisory.py (OLS trend-to-limit & robust MAD deviation)",
    providesForecast: true,
    freshnessPolicy: "Bounded by explicit expiresAt and operating mode; never opens an incident or enqueues a ticket.",
    unavailableReason: null,
  },
  "enterprise-live-polling": {
    id: "enterprise-live-polling",
    label: "Enterprise live workspace polling",
    ingestionPath: "GET /v1/enterprise/live/workspace",
    readEndpoint: "GET /v1/enterprise/live/workspace",
    workerOrModule: "backend/app/enterprise/live.py",
    providesForecast: false,
    freshnessPolicy: "Live gateway polling only; does not compute or return predictive forecasts.",
    unavailableReason:
      "Live workspace polling (/v1/enterprise/live/workspace) does not compute or return forecasts. Forecasts require Enterprise telemetry ingestion (/v1/enterprise/telemetry/ingest) or Operations advisory evaluation (/v1/ops/predictions).",
  },
};

/**
 * Heuristic / fallback estimators in backend/app/enterprise/predictive.py that must
 * NEVER be shown as verified remaining-life estimates.
 */
export const HEURISTIC_ESTIMATORS = new Set<string>([
  "linear_ewma",
  "nominal_baseline",
  "proximity_heuristic",
  "threshold_breached",
]);

export const DEFAULT_ENTERPRISE_STALE_MS = 15 * 60 * 1000; // 15 minutes
export const DEFAULT_OPS_GAP_SECONDS = 10;
export const EXPECTED_OPS_CALCULATION_VERSION = "advisory-demo-1";

export function shouldMountForecast(pathname: string, preference: PreviewPreference): boolean {
  if (preference !== "preview") return false;
  const normalized = pathname.replace(/\/+$/, "") || "/";
  return (FORECAST_PREVIEW_PATHS as readonly string[]).includes(normalized);
}

export interface ForecastSeriesPoint {
  readonly timestamp: string;
  readonly epochMs: number;
  readonly value: number | null;
  readonly unit: string | null;
  readonly lowBound?: number | null;
  readonly highBound?: number | null;
}

export interface ChartPoint {
  readonly timestamp: string;
  readonly epochMs: number;
  readonly value: number;
  readonly lowBound: number | null;
  readonly highBound: number | null;
}

export interface ChartTableRow {
  readonly kind: "observed" | "gap" | "limit" | "future";
  readonly timestamp: string;
  readonly label: string;
  readonly value: number | null;
  readonly unit: string;
  readonly bounds: string | null;
}

export interface ForecastChartModel {
  readonly ready: boolean;
  readonly reason: string | null;
  readonly unit: string | null;
  readonly observedSegments: readonly (readonly ChartPoint[])[];
  readonly gapCount: number;
  readonly limitLine: { readonly value: number; readonly label: string; readonly unit: string } | null;
  readonly futureSegment: readonly [ChartPoint, ChartPoint] | null;
  readonly hasConfidenceRibbon: boolean;
  readonly yMin: number | null;
  readonly yMax: number | null;
  readonly tableRows: readonly ChartTableRow[];
}

export interface ForecastQuantities {
  readonly observed: {
    readonly value: number | null;
    readonly unit: string | null;
    readonly sampleTime: string | null;
  };
  readonly threshold: {
    readonly value: number | null;
    readonly unit: string | null;
    readonly ruleRevisionId: string | null;
    readonly approved: boolean;
  };
  readonly anomalyScore: {
    readonly value: number | null;
    readonly method: string | null;
    readonly note: string | null;
  };
  readonly estimatedTimeToLimit: {
    readonly seconds: number | null;
    readonly display: string | null;
    /** Hours/seconds to threshold must never be converted into a calendar failure date. */
    readonly neverFailureDate: true;
  };
  readonly modeledRemainingLife: {
    readonly hours: number | null;
    readonly lowHours: number | null;
    readonly highHours: number | null;
    readonly heuristicDefault: boolean;
    readonly verified: boolean;
    readonly label: string;
  };
}

export interface SapDraftNotice {
  readonly id: string;
  readonly label: string;
  readonly dispatched: false;
}

export interface WhyWarningExplanation {
  readonly headline: string;
  readonly observedSummary: string;
  readonly ruleSummary: string;
  readonly lineageSummary: string;
  readonly ticketNotice: string;
}

export interface ForecastItem {
  readonly id: string;
  readonly source: ForecastSource;
  readonly assetId: string;
  readonly assetLabel: string;
  readonly signalName: string;
  readonly scope: string;
  readonly bucket: PriorityBucket;
  readonly condition: ForecastCondition;
  readonly freshness: ForecastFreshness;
  readonly healthTone: ForecastHealthTone;
  readonly verified: boolean;
  readonly headline: string;
  readonly detail: string;
  readonly missingDataReason: string | null;
  readonly evidenceWindow: string | null;
  readonly calculationTime: string | null;
  readonly modelOrRevision: string | null;
  readonly operatingMode: string | null;
  readonly impliesIncident: boolean;
  readonly ticketClaimed: false;
  readonly quantities: ForecastQuantities;
  readonly sapDraft: SapDraftNotice | null;
  readonly machineHref: string;
  readonly why: WhyWarningExplanation;
  readonly chart: ForecastChartModel;
}

export interface ForecastPriorityBoard {
  readonly source: ForecastSource;
  readonly lineage: CalculationLineage;
  readonly groups: Readonly<Record<PriorityBucket, readonly ForecastItem[]>>;
  readonly total: number;
  readonly livePollingNote: string;
}

export interface EnterpriseForecastInput {
  readonly assetId: string;
  readonly assetName?: string;
  readonly scope?: string;
  readonly signalName: string;
  readonly unit?: string | null;
  readonly observedValue?: number | null;
  readonly sampleTime?: string | null;
  readonly thresholdValue?: number | null;
  readonly thresholdApproved?: boolean;
  readonly ruleRevisionId?: string | null;
  readonly healthScore?: number | null;
  readonly rulHours?: number | null;
  readonly rulLowHours?: number | null;
  readonly rulHighHours?: number | null;
  readonly driftScore?: number | null;
  readonly anomalyMethod?: string | null;
  readonly trendSlopePerHour?: number | null;
  readonly estimator?: string | null;
  readonly computedAt?: string | null;
  readonly evidenceWindow?: string | null;
  readonly sampleCount?: number | null;
  readonly expectedVersion?: string | null;
  readonly actualVersion?: string | null;
  readonly draftSapNotificationId?: string | null;
  readonly series?: readonly ForecastSeriesPoint[];
}

export interface OpsForecastInput {
  readonly predictionId: string;
  readonly assetId: string;
  readonly assetCode?: string;
  readonly scope?: string;
  readonly signalId: string;
  readonly kind: string;
  readonly validity: string;
  readonly reasonCode: string;
  readonly reasonText: string;
  readonly estimateSeconds: number | null;
  readonly thresholdValue: number | null;
  readonly thresholdUnit: string | null;
  readonly operatingMode: string | null;
  readonly ruleRevisionId: string | null;
  readonly generatedAt: string | null;
  readonly expiresAt: string | null;
  readonly latestObservedValue?: number | null;
  readonly latestSampleTime?: string | null;
  readonly calculation?: {
    readonly version?: string;
    readonly fitR2?: number;
    readonly slopePerSecond?: number;
    readonly baselineCount?: number;
    readonly baselineRequired?: number;
    readonly currentCount?: number;
    readonly currentRequired?: number;
    readonly windowSeconds?: number;
    readonly latestValue?: number;
    readonly latestSampleTime?: string;
    readonly robustScore?: number;
  };
  readonly expectedVersion?: string;
  readonly series?: readonly ForecastSeriesPoint[];
}

function parseIsoMs(iso: string | null | undefined): number | null {
  if (!iso || typeof iso !== "string") return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function finiteNumber(v: unknown): number | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return v;
}

function cleanUnit(unit: string | null | undefined): string | null {
  if (!unit || typeof unit !== "string") return null;
  const trimmed = unit.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function formatDurationSeconds(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return null;
  if (seconds < 60) return `${Math.round(seconds)} s to limit`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min to limit`;
  const hours = seconds / 3600;
  return `${hours.toFixed(1)} h to limit`;
}

/**
 * Builds a single-unit synchronized chart model.
 * - Solid observed segments split at missing values or time gaps > gapThresholdSeconds.
 * - Labeled horizontal limit line when a finite threshold with matching unit exists.
 * - Dashed future segment ONLY when forecastValid && !stale && futurePoint is documented.
 * - Confidence ribbon ONLY when explicit lowBound and highBound exist on observed/future points.
 * - Rejects mixed-unit axes.
 */
export function buildForecastChart(params: {
  series: readonly ForecastSeriesPoint[];
  unit: string | null;
  limitValue: number | null;
  limitLabel?: string;
  gapThresholdSeconds?: number;
  allowFutureProjection: boolean;
  futureDeltaSeconds?: number | null;
  futureTargetValue?: number | null;
}): ForecastChartModel {
  const unit = cleanUnit(params.unit);
  if (!unit) {
    return {
      ready: false,
      reason: "Unit is missing. Chart disabled to avoid an unlabelled or mixed-unit axis.",
      unit: null,
      observedSegments: [],
      gapCount: 0,
      limitLine: null,
      futureSegment: null,
      hasConfidenceRibbon: false,
      yMin: null,
      yMax: null,
      tableRows: [],
    };
  }

  // Enforce single unit across all series points
  for (const pt of params.series) {
    const ptUnit = cleanUnit(pt.unit);
    if (ptUnit && ptUnit !== unit) {
      return {
        ready: false,
        reason: `Mixed units detected (${unit} vs ${ptUnit}). Separate charts are required per unit.`,
        unit: null,
        observedSegments: [],
        gapCount: 0,
        limitLine: null,
        futureSegment: null,
        hasConfidenceRibbon: false,
        yMin: null,
        yMax: null,
        tableRows: [],
      };
    }
  }

  const gapMs = (params.gapThresholdSeconds ?? DEFAULT_OPS_GAP_SECONDS) * 1000;
  const sorted = [...params.series].sort((a, b) => a.epochMs - b.epochMs);
  const segments: ChartPoint[][] = [];
  let current: ChartPoint[] = [];
  let gapCount = 0;
  let lastValidMs: number | null = null;
  let hasConfidenceRibbon = false;
  const tableRows: ChartTableRow[] = [];

  for (const pt of sorted) {
    const val = finiteNumber(pt.value);
    if (val === null || !Number.isFinite(pt.epochMs)) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      gapCount += 1;
      tableRows.push({
        kind: "gap",
        timestamp: pt.timestamp,
        label: "Missing sample (gap)",
        value: null,
        unit,
        bounds: null,
      });
      continue;
    }

    if (lastValidMs !== null && pt.epochMs - lastValidMs > gapMs) {
      if (current.length > 0) {
        segments.push(current);
        current = [];
      }
      gapCount += 1;
      tableRows.push({
        kind: "gap",
        timestamp: pt.timestamp,
        label: `Data gap (${Math.round((pt.epochMs - lastValidMs) / 1000)}s)`,
        value: null,
        unit,
        bounds: null,
      });
    }

    const low = finiteNumber(pt.lowBound);
    const high = finiteNumber(pt.highBound);
    if (low !== null && high !== null && high >= low) {
      hasConfidenceRibbon = true;
    }
    const cPt: ChartPoint = {
      timestamp: pt.timestamp,
      epochMs: pt.epochMs,
      value: val,
      lowBound: low !== null && high !== null ? low : null,
      highBound: low !== null && high !== null ? high : null,
    };
    current.push(cPt);
    lastValidMs = pt.epochMs;
    tableRows.push({
      kind: "observed",
      timestamp: pt.timestamp,
      label: "Observed",
      value: val,
      unit,
      bounds: cPt.lowBound !== null && cPt.highBound !== null ? `${cPt.lowBound}–${cPt.highBound} ${unit}` : null,
    });
  }
  if (current.length > 0) segments.push(current);

  const limitVal = finiteNumber(params.limitValue);
  const limitLine =
    limitVal !== null
      ? {
          value: limitVal,
          label: params.limitLabel ?? `Limit ${limitVal} ${unit}`,
          unit,
        }
      : null;

  if (limitLine) {
    tableRows.push({
      kind: "limit",
      timestamp: "—",
      label: limitLine.label,
      value: limitLine.value,
      unit,
      bounds: null,
    });
  }

  let futureSegment: readonly [ChartPoint, ChartPoint] | null = null;
  const lastSeg = segments[segments.length - 1];
  const lastPt = lastSeg && lastSeg.length > 0 ? lastSeg[lastSeg.length - 1] : null;
  const deltaSec = finiteNumber(params.futureDeltaSeconds);
  const targetVal = finiteNumber(params.futureTargetValue);

  if (
    params.allowFutureProjection &&
    lastPt !== null &&
    deltaSec !== null &&
    deltaSec > 0 &&
    targetVal !== null
  ) {
    const endMs = lastPt.epochMs + deltaSec * 1000;
    const endIso = new Date(endMs).toISOString();
    const endPt: ChartPoint = {
      timestamp: endIso,
      epochMs: endMs,
      value: targetVal,
      lowBound: null,
      highBound: null,
    };
    futureSegment = [lastPt, endPt];
    tableRows.push({
      kind: "future",
      timestamp: formatDurationSeconds(deltaSec) ?? `+${Math.round(deltaSec)}s`,
      label: "Dashed trend projection to limit (not a failure date)",
      value: targetVal,
      unit,
      bounds: null,
    });
  }

  const allValues: number[] = [];
  for (const seg of segments) {
    for (const pt of seg) {
      allValues.push(pt.value);
      if (pt.lowBound !== null) allValues.push(pt.lowBound);
      if (pt.highBound !== null) allValues.push(pt.highBound);
    }
  }
  if (limitLine) allValues.push(limitLine.value);
  if (futureSegment) allValues.push(futureSegment[1].value);

  if (allValues.length === 0) {
    return {
      ready: false,
      reason: "No observed readings available for this signal.",
      unit,
      observedSegments: [],
      gapCount,
      limitLine,
      futureSegment: null,
      hasConfidenceRibbon: false,
      yMin: null,
      yMax: null,
      tableRows,
    };
  }

  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const pad = Math.max((rawMax - rawMin) * 0.12, 0.5);

  return {
    ready: true,
    reason: null,
    unit,
    observedSegments: segments,
    gapCount,
    limitLine,
    futureSegment,
    hasConfidenceRibbon,
    yMin: Number((rawMin - pad).toFixed(3)),
    yMax: Number((rawMax + pad).toFixed(3)),
    tableRows,
  };
}

/**
 * Adapts an Enterprise predictive record into a defensible ForecastItem.
 * Kept strictly separate from Operations trend advisories.
 */
export function buildEnterpriseForecastItem(
  input: EnterpriseForecastInput,
  nowMs: number,
  staleThresholdMs: number = DEFAULT_ENTERPRISE_STALE_MS,
): ForecastItem {
  const unit = cleanUnit(input.unit);
  const observedVal = finiteNumber(input.observedValue);
  const thresholdVal = finiteNumber(input.thresholdValue);
  const slopePerHr = finiteNumber(input.trendSlopePerHour);
  const rulHours = finiteNumber(input.rulHours);
  const rulLow = finiteNumber(input.rulLowHours);
  const rulHigh = finiteNumber(input.rulHighHours);
  const driftScore = finiteNumber(input.driftScore);
  const estimator = input.estimator?.trim() || null;

  const computedMs = parseIsoMs(input.computedAt);
  const sampleMs = parseIsoMs(input.sampleTime);
  const refMs = sampleMs ?? computedMs;

  let freshness: ForecastFreshness = "unknown";
  if (refMs !== null) {
    freshness = nowMs - refMs > staleThresholdMs ? "stale" : "fresh";
  }

  const versionMismatch =
    Boolean(input.expectedVersion) &&
    Boolean(input.actualVersion) &&
    input.expectedVersion !== input.actualVersion;

  const isHeuristic = estimator !== null && HEURISTIC_ESTIMATORS.has(estimator);
  const hasProvenance = computedMs !== null && estimator !== null;

  let bucket: PriorityBucket = "unavailable";
  let condition: ForecastCondition = "unavailable";
  let verified = false;
  let headline = "Forecast unavailable";
  let detail = "Provenance is incomplete.";
  let missingDataReason: string | null = null;
  let healthTone: ForecastHealthTone = "unavailable";
  let estSeconds: number | null = null;
  let allowFuture = false;

  if (!unit) {
    bucket = "unavailable";
    condition = "missing-unit";
    headline = "Unavailable — missing engineering unit";
    detail = "Signal unit is absent; numeric readings and limits cannot be compared safely.";
    missingDataReason = "missing_unit";
    healthTone = "unavailable";
  } else if (versionMismatch) {
    bucket = "unavailable";
    condition = "changed-version";
    headline = "Unavailable — calculation version changed";
    detail = `Expected model ${input.expectedVersion}, received ${input.actualVersion}. Re-evaluate before ranking.`;
    missingDataReason = "changed_version";
    healthTone = "unavailable";
  } else if (freshness === "stale") {
    bucket = "unavailable";
    condition = "stale-input";
    headline = "Stale telemetry — future estimate invalidated";
    detail = "Input telemetry expired before this view refreshed. No future crossing headline or green score is shown.";
    missingDataReason = "stale_telemetry";
    healthTone = "stale";
  } else if (!hasProvenance) {
    bucket = "unavailable";
    condition = "unverified-provenance";
    headline = "Unverified estimate — provenance unavailable";
    detail = "Calculation time or estimator is missing from this response; removed from priority warning ranking.";
    missingDataReason = "missing_provenance";
    healthTone = "unavailable";
  } else if (isHeuristic) {
    bucket = "unavailable";
    condition = "heuristic-default";
    headline = `Unverified heuristic default (${estimator})`;
    detail = "Default or proximity RUL heuristic is not a verified trend estimate and is excluded from priority warnings.";
    missingDataReason = `heuristic_${estimator}`;
    healthTone = "unavailable";
  } else if (input.sampleCount !== null && input.sampleCount !== undefined && input.sampleCount < 3) {
    bucket = "learning";
    condition = "learning";
    headline = `Learning baseline (${input.sampleCount} samples)`;
    detail = "Insufficient telemetry history for an Enterprise trend estimate.";
    missingDataReason = "insufficient_baseline";
    healthTone = "unavailable";
  } else if (observedVal !== null && thresholdVal !== null && observedVal >= thresholdVal) {
    verified = true;
    bucket = "valid-warning";
    condition = "already-high";
    headline = `Observed ${observedVal} ${unit} is already at or above limit (${thresholdVal} ${unit})`;
    detail = "Already above limit — no future time-to-limit estimate is projected.";
    healthTone = "critical";
  } else if (slopePerHr !== null && slopePerHr < -0.0001) {
    verified = true;
    bucket = "monitoring-normally";
    condition = "negative-slope";
    headline = `Trend moving away from limit (${slopePerHr.toFixed(4)} ${unit}/h)`;
    detail = "Negative slope; no upward limit crossing is projected.";
    healthTone = "nominal";
  } else if (slopePerHr !== null && Math.abs(slopePerHr) <= 0.005) {
    verified = true;
    bucket = "monitoring-normally";
    condition = "flat";
    headline = "Flat trend — no crossing estimated";
    detail = "Slope is within flat tolerance; monitoring normally.";
    healthTone = "nominal";
  } else if (
    observedVal !== null &&
    thresholdVal !== null &&
    observedVal < thresholdVal &&
    slopePerHr !== null &&
    slopePerHr > 0.005
  ) {
    verified = true;
    estSeconds = Math.round(((thresholdVal - observedVal) / slopePerHr) * 3600);
    bucket = "valid-warning";
    condition = "rising-below-limit";
    headline = `Rising below limit: ${observedVal} ${unit} toward ${thresholdVal} ${unit} (${formatDurationSeconds(estSeconds)})`;
    detail = "Observed reading is still below the limit. No incident or ticket is implied by this forecast alone.";
    healthTone = "caution";
    allowFuture = true;
  } else {
    bucket = "unavailable";
    condition = "unavailable";
    headline = "Estimate unavailable";
    detail = "Observed value, threshold, or slope is incomplete.";
    missingDataReason = "incomplete_inputs";
    healthTone = "unavailable";
  }

  const sapDraft: SapDraftNotice | null = input.draftSapNotificationId
    ? {
        id: input.draftSapNotificationId,
        label: `Draft SAP notification ${input.draftSapNotificationId} (human review required — not a dispatched work order)`,
        dispatched: false,
      }
    : null;

  const rulLabel = !verified || isHeuristic
    ? "Unverified / heuristic RUL (not displayed as verified estimate)"
    : rulHours !== null
      ? `${rulHours} h${rulLow !== null && rulHigh !== null ? ` (${rulLow}–${rulHigh} h)` : ""}`
      : "No RUL returned";

  const chart = buildForecastChart({
    series: input.series ?? [],
    unit,
    limitValue: thresholdVal,
    limitLabel: thresholdVal !== null && unit ? `Threshold ${thresholdVal} ${unit}` : undefined,
    gapThresholdSeconds: 3600,
    allowFutureProjection: allowFuture && freshness === "fresh" && verified,
    futureDeltaSeconds: estSeconds,
    futureTargetValue: thresholdVal,
  });

  const lineage = FORECAST_LINEAGES["enterprise-predictive"];
  const assetLabel = input.assetName?.trim() || input.assetId;

  return {
    id: `ent-${input.assetId}-${input.signalName}`,
    source: "enterprise-predictive",
    assetId: input.assetId,
    assetLabel,
    signalName: input.signalName,
    scope: input.scope ?? "Enterprise workspace",
    bucket,
    condition,
    freshness,
    healthTone,
    verified,
    headline,
    detail,
    missingDataReason,
    evidenceWindow: input.evidenceWindow ?? (input.sampleCount ? `${input.sampleCount} ingested samples` : null),
    calculationTime: input.computedAt ?? null,
    modelOrRevision: estimator ? `${estimator}${input.actualVersion ? ` (${input.actualVersion})` : ""}` : null,
    operatingMode: null,
    impliesIncident: false,
    ticketClaimed: false,
    quantities: {
      observed: { value: observedVal, unit, sampleTime: input.sampleTime ?? null },
      threshold: {
        value: thresholdVal,
        unit,
        ruleRevisionId: input.ruleRevisionId ?? null,
        approved: Boolean(input.thresholdApproved),
      },
      anomalyScore: {
        value: driftScore,
        method: input.anomalyMethod ?? null,
        note: "Enterprise drift score (EWMA/CUSUM/Z-score); separate from Operations MAD score.",
      },
      estimatedTimeToLimit: {
        seconds: allowFuture ? estSeconds : null,
        display: allowFuture ? formatDurationSeconds(estSeconds) : null,
        neverFailureDate: true,
      },
      modeledRemainingLife: {
        hours: verified && !isHeuristic ? rulHours : null,
        lowHours: verified && !isHeuristic ? rulLow : null,
        highHours: verified && !isHeuristic ? rulHigh : null,
        heuristicDefault: isHeuristic,
        verified: verified && !isHeuristic,
        label: rulLabel,
      },
    },
    sapDraft,
    machineHref: "/machine-twin",
    why: {
      headline,
      observedSummary:
        observedVal !== null && unit
          ? `Observed ${observedVal} ${unit}${input.sampleTime ? ` at ${input.sampleTime}` : ""}`
          : "Observed reading unavailable.",
      ruleSummary:
        thresholdVal !== null && unit
          ? `Active limit ${thresholdVal} ${unit}${input.ruleRevisionId ? ` (rule ${input.ruleRevisionId})` : " (default/node limit)"}`
          : "No active threshold recorded.",
      lineageSummary: `${lineage.ingestionPath} · ${lineage.workerOrModule}`,
      ticketNotice: sapDraft
        ? `${sapDraft.label}. A forecast alone does not mean a dispatched work order or open incident exists.`
        : "A forecast alone does not create an incident or prove that a ticket exists.",
    },
    chart,
  };
}

/**
 * Adapts an Operations advisory document (/v1/ops/predictions) into a defensible ForecastItem.
 * Kept strictly separate from Enterprise statistical estimates.
 */
export function buildOpsForecastItem(
  input: OpsForecastInput,
  nowMs: number,
): ForecastItem {
  const unit = cleanUnit(input.thresholdUnit);
  const thresholdVal = finiteNumber(input.thresholdValue);
  const calc = input.calculation;
  const observedVal = finiteNumber(input.latestObservedValue ?? calc?.latestValue);
  const sampleTime = input.latestSampleTime ?? calc?.latestSampleTime ?? null;
  const slopePerSec = finiteNumber(calc?.slopePerSecond);
  const fitR2 = finiteNumber(calc?.fitR2);
  const estSeconds = finiteNumber(input.estimateSeconds);
  const expectedVer = input.expectedVersion ?? EXPECTED_OPS_CALCULATION_VERSION;
  const actualVer = calc?.version ?? null;

  const expiresMs = parseIsoMs(input.expiresAt);
  const generatedMs = parseIsoMs(input.generatedAt);
  const isExpired = expiresMs !== null && nowMs > expiresMs;
  const reasonCode = (input.reasonCode || "").toLowerCase();
  const isStaleReason = reasonCode.includes("stale");

  let freshness: ForecastFreshness = "unknown";
  if (isExpired) freshness = "expired";
  else if (isStaleReason) freshness = "stale";
  else if (generatedMs !== null) freshness = "fresh";

  const versionMismatch = actualVer !== null && actualVer !== expectedVer;

  let bucket: PriorityBucket = "unavailable";
  let condition: ForecastCondition = "unavailable";
  let verified = false;
  let headline = input.reasonText || "Advisory unavailable";
  let detail = input.reasonText || "";
  let missingDataReason: string | null = null;
  let healthTone: ForecastHealthTone = "unavailable";
  let allowFuture = false;

  if (!unit) {
    bucket = "unavailable";
    condition = "missing-unit";
    headline = "Unavailable — missing signal unit";
    detail = "Threshold unit is absent; advisory cannot be charted or ranked.";
    missingDataReason = "missing_unit";
    healthTone = "unavailable";
  } else if (versionMismatch) {
    bucket = "unavailable";
    condition = "changed-version";
    headline = `Unavailable — advisory version changed (${actualVer})`;
    detail = `Expected ${expectedVer}; received ${actualVer}. Removed from priority ranking until re-evaluated.`;
    missingDataReason = "changed_version";
    healthTone = "unavailable";
  } else if (freshness === "expired" || freshness === "stale") {
    bucket = "unavailable";
    condition = "stale-input";
    headline = "Expired or stale advisory — future headline invalidated";
    detail = "Advisory expired or input samples went stale; no future crossing or green health score is shown.";
    missingDataReason = isExpired ? "expired" : input.reasonCode;
    healthTone = "stale";
  } else if (
    reasonCode === "learning" ||
    reasonCode === "insufficient_history" ||
    reasonCode === "no_baseline"
  ) {
    bucket = "learning";
    condition = "learning";
    const collected = calc?.baselineCount;
    const required = calc?.baselineRequired;
    headline =
      collected !== undefined && required !== undefined
        ? `Learning baseline (${collected} of ${required} readings collected)`
        : "Learning baseline";
    detail = input.reasonText || "Collecting baseline readings in one operating mode.";
    missingDataReason = input.reasonCode;
    healthTone = "unavailable";
  } else if (
    reasonCode === "already_above_limit" ||
    (observedVal !== null && thresholdVal !== null && observedVal >= thresholdVal)
  ) {
    verified = true;
    bucket = "valid-warning";
    condition = "already-high";
    headline =
      observedVal !== null && thresholdVal !== null
        ? `Already above limit: ${observedVal} ${unit} vs ${thresholdVal} ${unit}`
        : "Already above approved limit";
    detail = "No future time-to-limit estimate is emitted when already at or above the limit.";
    healthTone = "critical";
  } else if (reasonCode === "downward" || reasonCode === "negative_slope" || (slopePerSec !== null && slopePerSec < 0)) {
    verified = true;
    bucket = "monitoring-normally";
    condition = "negative-slope";
    headline = "Downward trend — monitoring normally";
    detail = "Signal is moving away from the upward limit; no crossing projected.";
    healthTone = "nominal";
  } else if (reasonCode === "flat" || reasonCode === "insufficient_variation") {
    verified = true;
    bucket = "monitoring-normally";
    condition = "flat";
    headline = "Flat signal — no crossing estimated";
    detail = input.reasonText || "Slope is flat or MAD is zero; monitoring normally.";
    healthTone = "nominal";
  } else if (input.validity === "valid" && estSeconds !== null && estSeconds > 0) {
    verified = true;
    bucket = "valid-warning";
    condition = "rising-below-limit";
    headline =
      observedVal !== null && thresholdVal !== null
        ? `Rising below limit: ${observedVal} ${unit} toward ${thresholdVal} ${unit} (${formatDurationSeconds(estSeconds)})`
        : `Trend crossing advisory: ${formatDurationSeconds(estSeconds)}`;
    detail = "Advisory only — not an equipment-failure probability, not RUL, and does not open an incident or ticket.";
    healthTone = "caution";
    allowFuture = true;
  } else if (input.validity === "valid") {
    verified = true;
    bucket = "monitoring-normally";
    condition = "flat";
    headline = input.reasonText || "Monitoring normally";
    detail = "No near-term crossing within the observed trend window.";
    healthTone = "nominal";
  } else {
    bucket = "unavailable";
    condition = "unavailable";
    headline = input.reasonText || "Advisory unavailable";
    detail = `Blocked (${input.reasonCode || "unknown"}).`;
    missingDataReason = input.reasonCode || "invalid";
    healthTone = "unavailable";
  }

  const chart = buildForecastChart({
    series: input.series ?? [],
    unit,
    limitValue: thresholdVal,
    limitLabel: thresholdVal !== null && unit ? `Approved limit ${thresholdVal} ${unit}` : undefined,
    gapThresholdSeconds: DEFAULT_OPS_GAP_SECONDS,
    allowFutureProjection: allowFuture && freshness === "fresh" && verified,
    futureDeltaSeconds: estSeconds,
    futureTargetValue: thresholdVal,
  });

  const lineage = FORECAST_LINEAGES["ops-advisory"];
  const assetLabel = input.assetCode?.trim() || input.assetId;
  const windowStr = calc?.windowSeconds ? `${calc.windowSeconds}s trend window` : null;

  return {
    id: input.predictionId,
    source: "ops-advisory",
    assetId: input.assetId,
    assetLabel,
    signalName: input.signalId,
    scope: input.scope ?? "Operations line",
    bucket,
    condition,
    freshness,
    healthTone,
    verified,
    headline,
    detail,
    missingDataReason,
    evidenceWindow: windowStr,
    calculationTime: input.generatedAt,
    modelOrRevision: [actualVer, input.ruleRevisionId].filter(Boolean).join(" · ") || null,
    operatingMode: input.operatingMode,
    impliesIncident: false,
    ticketClaimed: false,
    quantities: {
      observed: { value: observedVal, unit, sampleTime },
      threshold: {
        value: thresholdVal,
        unit,
        ruleRevisionId: input.ruleRevisionId,
        approved: Boolean(input.ruleRevisionId),
      },
      anomalyScore: {
        value: finiteNumber(calc?.robustScore ?? fitR2),
        method: calc?.robustScore !== undefined ? "Robust MAD score" : fitR2 !== null ? "OLS fit R²" : null,
        note:
          fitR2 !== null
            ? `OLS fit R² = ${fitR2.toFixed(2)} (goodness of linear fit, not a confidence score or failure probability).`
            : "Robust MAD deviation score; never opens an incident.",
      },
      estimatedTimeToLimit: {
        seconds: allowFuture ? estSeconds : null,
        display: allowFuture ? formatDurationSeconds(estSeconds) : null,
        neverFailureDate: true,
      },
      modeledRemainingLife: {
        hours: null,
        lowHours: null,
        highHours: null,
        heuristicDefault: false,
        verified: false,
        label: "Not an RUL model (Operations advisory estimates time-to-limit only)",
      },
    },
    sapDraft: null,
    machineHref: `/ops/machines/${encodeURIComponent(input.assetId)}`,
    why: {
      headline,
      observedSummary:
        observedVal !== null && unit
          ? `Observed ${observedVal} ${unit}${sampleTime ? ` at ${sampleTime}` : ""}${input.operatingMode ? ` in ${input.operatingMode} mode` : ""}`
          : "Observed reading unavailable.",
      ruleSummary:
        thresholdVal !== null && unit
          ? `Approved rule ${input.ruleRevisionId ?? "unassigned"}: limit ${thresholdVal} ${unit}`
          : "No approved threshold on this advisory.",
      lineageSummary: `${lineage.ingestionPath} · ${lineage.readEndpoint}`,
      ticketNotice: "Operations advisories never open an incident or enqueue a ticket.",
    },
    chart,
  };
}

export function groupForecastBoard(
  source: ForecastSource,
  items: readonly ForecastItem[],
): ForecastPriorityBoard {
  const validWarning: ForecastItem[] = [];
  const monitoringNormally: ForecastItem[] = [];
  const learning: ForecastItem[] = [];
  const unavailable: ForecastItem[] = [];

  for (const item of items) {
    if (item.source !== source) continue;
    if (item.bucket === "valid-warning" && item.verified && item.freshness === "fresh") {
      validWarning.push(item);
    } else if (item.bucket === "monitoring-normally" && item.freshness === "fresh") {
      monitoringNormally.push(item);
    } else if (item.bucket === "learning") {
      learning.push(item);
    } else {
      unavailable.push(item);
    }
  }

  // Sort valid warnings by shortest time-to-limit first (already-high first)
  validWarning.sort((a, b) => {
    const aSec = a.condition === "already-high" ? -1 : (a.quantities.estimatedTimeToLimit.seconds ?? Number.POSITIVE_INFINITY);
    const bSec = b.condition === "already-high" ? -1 : (b.quantities.estimatedTimeToLimit.seconds ?? Number.POSITIVE_INFINITY);
    return aSec - bSec;
  });

  return {
    source,
    lineage: FORECAST_LINEAGES[source],
    groups: {
      "valid-warning": validWarning,
      "monitoring-normally": monitoringNormally,
      learning,
      unavailable,
    },
    total: validWarning.length + monitoringNormally.length + learning.length + unavailable.length,
    livePollingNote: FORECAST_LINEAGES["enterprise-live-polling"].unavailableReason ?? "",
  };
}
