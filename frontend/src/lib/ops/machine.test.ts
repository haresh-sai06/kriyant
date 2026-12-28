import assert from "node:assert/strict";
import test from "node:test";
import {
  chartPaths,
  dashedForecast,
  formatPlant,
  learningCopy,
  machineHref,
  modeBands,
  plantZone,
  rangeBounds,
  safeReturn,
  schematicKind,
  segments,
  sortAdvisories,
  toPlot,
  type AdvisoryRow,
} from "./machine.ts";

test("plant clock labels the India date boundary in Asia/Kolkata", () => {
  const zone = plantZone("IN-SOUTH");
  assert.equal(zone?.iana, "Asia/Kolkata");
  const before = formatPlant("2025-12-31T18:29:00.000Z", "Asia/Kolkata");
  const after = formatPlant("2025-12-31T18:30:00.000Z", "Asia/Kolkata");
  assert.match(before.local, /31\/12\/2025/);
  assert.match(after.local, /01\/01\/2026/);
  assert.match(after.local, /00:00:00/);
  assert.match(after.utc, /2025-12-31T18:30:00Z UTC/);
});

test("series does not connect across a quality gap and forecast stays dashed", () => {
  const points = toPlot([
    { observedAt: "2026-01-01T00:00:00Z", value: "1", quality: "good", gapBefore: false, mode: "production" },
    { observedAt: "2026-01-01T00:00:05Z", value: "2", quality: "good", gapBefore: false, mode: "production" },
    { observedAt: "2026-01-01T00:01:00Z", value: "3", quality: "good", gapBefore: true, mode: "idle" },
    { observedAt: "2026-01-01T00:01:05Z", value: "9", quality: "bad", gapBefore: false, mode: "idle" },
  ]);
  const groups = segments(points);
  assert.equal(groups.length, 2);
  assert.equal(groups[0]?.length, 2);
  assert.equal(groups[1]?.length, 1);
  assert.equal(groups[1]?.[0]?.value, 3);
  const last = groups[1]?.[0];
  assert.ok(last);
  const forecast = dashedForecast(last, 0.02, 50);
  assert.equal(forecast.length, 4);
  assert.equal(forecast[0]?.quality, "forecast");
  assert.ok(forecast[0] && forecast[0].t > last.t);
  const geometry = chartPaths(points, forecast, 7.5);
  assert.equal(geometry.solid.length, 2);
  assert.ok(geometry.dashed.includes(","));
  assert.equal(modeBands(points).map((band) => band.mode).join(","), "production,idle");
  const window = rangeBounds("15m", Date.parse("2026-01-01T01:00:00Z"), null, null);
  assert.equal(window?.from, "2026-01-01T00:45:00.000Z");
});

test("advisories prefer a valid near-term estimate over learning and blocked rows", () => {
  const base = {
    assetId: "a",
    signalId: "s",
    pipelineId: "p",
    revision: 4,
    kind: "linear_trend",
    asOf: "2026-01-01T00:00:00Z",
    validUntil: "2026-01-01T00:10:00Z",
    unit: "mm/s",
    limitValue: "7.5",
    slope: "0.02",
    fitR2: "0.9",
    expired: false,
  };
  const rows: AdvisoryRow[] = [
    { ...base, predictionId: "blocked", validity: "invalid", reasonCode: "stale", reasonText: "Stale", estimateSeconds: null },
    {
      ...base,
      predictionId: "learn",
      validity: "learning",
      reasonCode: "insufficient_history",
      reasonText: "Collecting",
      estimateSeconds: null,
      calculation: { collected: 42, required: 60 },
    },
    {
      ...base,
      predictionId: "live",
      validity: "valid",
      reasonCode: "crossing_estimated",
      reasonText: "Crossing",
      estimateSeconds: "50",
    },
  ];
  assert.deepEqual(sortAdvisories(rows).map((row) => row.predictionId), ["live", "learn", "blocked"]);
  assert.equal(learningCopy(rows[1]?.calculation), "42 of 60 baseline readings collected");
  assert.equal(schematicKind("hydraulic_press"), "press");
  assert.equal(schematicKind("articulated_arm"), "arm");
  assert.equal(schematicKind(null), "generic");
  assert.equal(safeReturn("https://evil.example/ops"), "/ops/plant");
  assert.equal(machineHref("m-1", { tab: "telemetry", return: "/ops/plant?asset=M12" }), "/ops/machines/m-1?tab=telemetry&return=%2Fops%2Fplant%3Fasset%3DM12");
});
