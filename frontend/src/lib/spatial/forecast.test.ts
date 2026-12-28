import assert from "node:assert/strict";
import test from "node:test";

import {
  FORECAST_LINEAGES,
  buildEnterpriseForecastItem,
  buildForecastChart,
  buildOpsForecastItem,
  groupForecastBoard,
  shouldMountForecast,
  type ForecastSeriesPoint,
} from "./forecast.ts";

const NOW_MS = Date.parse("2026-12-28T04:00:00.000Z");

function sampleSeries(values: (number | null)[], stepSeconds = 5, unit: string | null = "mm/s"): ForecastSeriesPoint[] {
  const start = NOW_MS - values.length * stepSeconds * 1000;
  return values.map((value, idx) => {
    const epochMs = start + idx * stepSeconds * 1000;
    return {
      timestamp: new Date(epochMs).toISOString(),
      epochMs,
      value,
      unit,
    };
  });
}

test("preview flag stays off by default and mounts only on /intelligence and /ops/predictions", () => {
  assert.equal(shouldMountForecast("/intelligence", "classic"), false);
  assert.equal(shouldMountForecast("/ops/predictions", "classic"), false);
  assert.equal(shouldMountForecast("/intelligence", "preview"), true);
  assert.equal(shouldMountForecast("/ops/predictions", "preview"), true);
  assert.equal(shouldMountForecast("/factory", "preview"), false);
});

test("recorded fixture: rising below limit (6.5 < 7.5) implies no incident and no ticket", () => {
  const item = buildOpsForecastItem(
    {
      predictionId: "pred-rising-65",
      assetId: "press-01",
      assetCode: "PRESS-01",
      signalId: "vibration_rms",
      kind: "trend_crossing",
      validity: "valid",
      reasonCode: "crossing_in_horizon",
      reasonText: "Rising toward 7.5 mm/s",
      estimateSeconds: 180,
      thresholdValue: 7.5,
      thresholdUnit: "mm/s",
      operatingMode: "production",
      ruleRevisionId: "rev-approved-4",
      generatedAt: new Date(NOW_MS - 10_000).toISOString(),
      expiresAt: new Date(NOW_MS + 120_000).toISOString(),
      latestObservedValue: 6.5,
      latestSampleTime: new Date(NOW_MS - 5_000).toISOString(),
      calculation: {
        version: "advisory-demo-1",
        fitR2: 0.88,
        slopePerSecond: 0.0055,
        windowSeconds: 115,
        latestValue: 6.5,
      },
      series: sampleSeries([5.6, 5.9, 6.1, 6.3, 6.5], 5, "mm/s"),
    },
    NOW_MS,
  );

  assert.equal(item.condition, "rising-below-limit");
  assert.equal(item.bucket, "valid-warning");
  assert.equal(item.verified, true);
  assert.equal(item.impliesIncident, false);
  assert.equal(item.ticketClaimed, false);
  assert.equal(item.quantities.observed.value, 6.5);
  assert.equal(item.quantities.threshold.value, 7.5);
  assert.equal(item.quantities.estimatedTimeToLimit.neverFailureDate, true);
  assert.equal(item.quantities.estimatedTimeToLimit.seconds, 180);
  assert.ok(item.chart.ready);
  assert.ok(item.chart.futureSegment !== null);
  assert.equal(item.chart.hasConfidenceRibbon, false);
  assert.equal(item.machineHref, "/ops/machines/press-01");
});

test("already high: observed >= limit emits no future time-to-limit or dashed projection", () => {
  const item = buildOpsForecastItem(
    {
      predictionId: "pred-high",
      assetId: "press-02",
      signalId: "vibration_rms",
      kind: "trend_crossing",
      validity: "invalid",
      reasonCode: "already_above_limit",
      reasonText: "Already above limit",
      estimateSeconds: null,
      thresholdValue: 7.5,
      thresholdUnit: "mm/s",
      operatingMode: "production",
      ruleRevisionId: "rev-4",
      generatedAt: new Date(NOW_MS - 5_000).toISOString(),
      expiresAt: new Date(NOW_MS + 60_000).toISOString(),
      latestObservedValue: 8.1,
      calculation: { version: "advisory-demo-1", latestValue: 8.1 },
      series: sampleSeries([7.2, 7.6, 8.1], 5, "mm/s"),
    },
    NOW_MS,
  );

  assert.equal(item.condition, "already-high");
  assert.equal(item.bucket, "valid-warning");
  assert.equal(item.quantities.estimatedTimeToLimit.seconds, null);
  assert.equal(item.chart.futureSegment, null);
});

test("flat signal abstains from crossing and monitors normally", () => {
  const item = buildOpsForecastItem(
    {
      predictionId: "pred-flat",
      assetId: "press-03",
      signalId: "temperature_c",
      kind: "trend_crossing",
      validity: "invalid",
      reasonCode: "flat",
      reasonText: "Flat trend",
      estimateSeconds: null,
      thresholdValue: 90,
      thresholdUnit: "°C",
      operatingMode: "production",
      ruleRevisionId: "rev-2",
      generatedAt: new Date(NOW_MS - 5_000).toISOString(),
      expiresAt: new Date(NOW_MS + 60_000).toISOString(),
      latestObservedValue: 58.0,
      calculation: { version: "advisory-demo-1", slopePerSecond: 0, latestValue: 58.0 },
      series: sampleSeries([58.0, 58.0, 58.0], 5, "°C"),
    },
    NOW_MS,
  );

  assert.equal(item.condition, "flat");
  assert.equal(item.bucket, "monitoring-normally");
  assert.equal(item.chart.futureSegment, null);
});

test("no baseline / learning goes to learning bucket with exact count copy", () => {
  const item = buildOpsForecastItem(
    {
      predictionId: "pred-learn",
      assetId: "press-04",
      signalId: "vibration_rms",
      kind: "trend_crossing",
      validity: "invalid",
      reasonCode: "learning",
      reasonText: "18 of 60 baseline readings collected",
      estimateSeconds: null,
      thresholdValue: 7.5,
      thresholdUnit: "mm/s",
      operatingMode: "production",
      ruleRevisionId: "rev-4",
      generatedAt: new Date(NOW_MS - 5_000).toISOString(),
      expiresAt: new Date(NOW_MS + 60_000).toISOString(),
      calculation: { version: "advisory-demo-1", baselineCount: 18, baselineRequired: 60 },
    },
    NOW_MS,
  );

  assert.equal(item.condition, "learning");
  assert.equal(item.bucket, "learning");
  assert.match(item.headline, /18 of 60/);
});

test("stale input invalidates future-facing headline and suppresses green health score", () => {
  const item = buildEnterpriseForecastItem(
    {
      assetId: "cnc-01",
      assetName: "CNC Mill 01",
      signalName: "vibration_mm_s",
      unit: "mm/s",
      observedValue: 6.5,
      sampleTime: new Date(NOW_MS - 30 * 60 * 1000).toISOString(),
      thresholdValue: 7.5,
      healthScore: 92,
      rulHours: 40,
      trendSlopePerHour: 0.4,
      estimator: "linear_exponential_blend",
      computedAt: new Date(NOW_MS - 30 * 60 * 1000).toISOString(),
      series: sampleSeries([5.8, 6.2, 6.5], 60, "mm/s"),
    },
    NOW_MS,
  );

  assert.equal(item.condition, "stale-input");
  assert.equal(item.freshness, "stale");
  assert.equal(item.bucket, "unavailable");
  assert.notEqual(item.healthTone, "nominal");
  assert.equal(item.healthTone, "stale");
  assert.equal(item.quantities.estimatedTimeToLimit.seconds, null);
  assert.equal(item.chart.futureSegment, null);
});

test("changed calculation version removes item from priority warnings", () => {
  const item = buildOpsForecastItem(
    {
      predictionId: "pred-ver",
      assetId: "press-05",
      signalId: "vibration_rms",
      kind: "trend_crossing",
      validity: "valid",
      reasonCode: "crossing_in_horizon",
      reasonText: "Old version",
      estimateSeconds: 90,
      thresholdValue: 7.5,
      thresholdUnit: "mm/s",
      operatingMode: "production",
      ruleRevisionId: "rev-1",
      generatedAt: new Date(NOW_MS - 5_000).toISOString(),
      expiresAt: new Date(NOW_MS + 60_000).toISOString(),
      calculation: { version: "advisory-legacy-0" },
    },
    NOW_MS,
  );

  assert.equal(item.condition, "changed-version");
  assert.equal(item.bucket, "unavailable");
  assert.equal(item.verified, false);
});

test("missing unit disables chart and marks forecast unavailable", () => {
  const item = buildEnterpriseForecastItem(
    {
      assetId: "cnc-02",
      signalName: "vibration_mm_s",
      unit: "",
      observedValue: 6.5,
      thresholdValue: 7.5,
      trendSlopePerHour: 0.2,
      estimator: "linear_exponential_blend",
      computedAt: new Date(NOW_MS - 60_000).toISOString(),
      series: sampleSeries([6.0, 6.5], 60, null),
    },
    NOW_MS,
  );

  assert.equal(item.condition, "missing-unit");
  assert.equal(item.bucket, "unavailable");
  assert.equal(item.chart.ready, false);
});

test("heuristic default RUL is never displayed as verified and is excluded from priority warnings", () => {
  const item = buildEnterpriseForecastItem(
    {
      assetId: "cnc-03",
      signalName: "temperature_c",
      unit: "°C",
      observedValue: 62,
      sampleTime: new Date(NOW_MS - 60_000).toISOString(),
      thresholdValue: 90,
      rulHours: 720,
      rulLowHours: 540,
      rulHighHours: 900,
      estimator: "nominal_baseline",
      computedAt: new Date(NOW_MS - 60_000).toISOString(),
      draftSapNotificationId: "SAP-DRAFT-99",
    },
    NOW_MS,
  );

  assert.equal(item.condition, "heuristic-default");
  assert.equal(item.bucket, "unavailable");
  assert.equal(item.quantities.modeledRemainingLife.heuristicDefault, true);
  assert.equal(item.quantities.modeledRemainingLife.verified, false);
  assert.equal(item.quantities.modeledRemainingLife.hours, null);
  assert.equal(item.sapDraft?.dispatched, false);
  assert.match(item.sapDraft?.label ?? "", /not a dispatched work order/i);
});

test("negative slope abstains from upward crossing and monitors normally", () => {
  const item = buildEnterpriseForecastItem(
    {
      assetId: "cnc-04",
      signalName: "vibration_mm_s",
      unit: "mm/s",
      observedValue: 4.1,
      sampleTime: new Date(NOW_MS - 60_000).toISOString(),
      thresholdValue: 7.5,
      trendSlopePerHour: -0.35,
      estimator: "linear_exponential_blend",
      computedAt: new Date(NOW_MS - 60_000).toISOString(),
      series: sampleSeries([4.8, 4.4, 4.1], 60, "mm/s"),
    },
    NOW_MS,
  );

  assert.equal(item.condition, "negative-slope");
  assert.equal(item.bucket, "monitoring-normally");
  assert.equal(item.chart.futureSegment, null);
});

test("chart renders gaps for missing data, rejects mixed units, and omits confidence ribbon without bounds", () => {
  const t0 = NOW_MS - 60_000;
  const gapped = buildForecastChart({
    series: [
      { timestamp: new Date(t0).toISOString(), epochMs: t0, value: 4.0, unit: "mm/s" },
      { timestamp: new Date(t0 + 5_000).toISOString(), epochMs: t0 + 5_000, value: 4.2, unit: "mm/s" },
      { timestamp: new Date(t0 + 30_000).toISOString(), epochMs: t0 + 30_000, value: 4.9, unit: "mm/s" },
    ],
    unit: "mm/s",
    limitValue: 7.5,
    gapThresholdSeconds: 10,
    allowFutureProjection: false,
  });

  assert.equal(gapped.ready, true);
  assert.equal(gapped.observedSegments.length, 2);
  assert.equal(gapped.gapCount, 1);
  assert.equal(gapped.hasConfidenceRibbon, false);
  assert.ok(gapped.tableRows.some((r) => r.kind === "gap"));

  const mixed = buildForecastChart({
    series: [
      { timestamp: new Date(t0).toISOString(), epochMs: t0, value: 4.0, unit: "mm/s" },
      { timestamp: new Date(t0 + 5_000).toISOString(), epochMs: t0 + 5_000, value: 65.0, unit: "°C" },
    ],
    unit: "mm/s",
    limitValue: 7.5,
    allowFutureProjection: false,
  });
  assert.equal(mixed.ready, false);
  assert.match(mixed.reason ?? "", /Mixed units/i);
});

test("source separation & live polling lineage: Enterprise and Ops never merge on one board", () => {
  const ent = buildEnterpriseForecastItem(
    {
      assetId: "cnc-1",
      signalName: "vibration_mm_s",
      unit: "mm/s",
      observedValue: 6.5,
      sampleTime: new Date(NOW_MS - 30_000).toISOString(),
      thresholdValue: 7.5,
      trendSlopePerHour: 0.5,
      estimator: "linear_exponential_blend",
      computedAt: new Date(NOW_MS - 30_000).toISOString(),
    },
    NOW_MS,
  );
  const ops = buildOpsForecastItem(
    {
      predictionId: "ops-1",
      assetId: "press-1",
      signalId: "vibration_rms",
      kind: "trend_crossing",
      validity: "valid",
      reasonCode: "crossing_in_horizon",
      reasonText: "Rising",
      estimateSeconds: 200,
      thresholdValue: 7.5,
      thresholdUnit: "mm/s",
      operatingMode: "production",
      ruleRevisionId: "rev-1",
      generatedAt: new Date(NOW_MS - 5_000).toISOString(),
      expiresAt: new Date(NOW_MS + 60_000).toISOString(),
      latestObservedValue: 6.5,
      calculation: { version: "advisory-demo-1" },
    },
    NOW_MS,
  );

  const entBoard = groupForecastBoard("enterprise-predictive", [ent, ops]);
  const opsBoard = groupForecastBoard("ops-advisory", [ent, ops]);

  assert.equal(entBoard.total, 1);
  assert.equal(opsBoard.total, 1);
  assert.equal(FORECAST_LINEAGES["enterprise-live-polling"].providesForecast, false);
  assert.ok(entBoard.livePollingNote.includes("/v1/enterprise/live/workspace"));
});
