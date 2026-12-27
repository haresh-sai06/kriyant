/**
 * Machine detail and prediction presentation.
 * Chart breaks, forecast dashes, and ranks are pure. No health percentage.
 */

export type MachineTab = "overview" | "telemetry" | "intelligence" | "history" | "configuration";
export type RangePreset = "15m" | "1h" | "8h" | "custom";
export type SchematicKind = "press" | "arm" | "generic";

export interface SeriesPoint {
  observedAt: string;
  value: string | null;
  quality: string | null;
  gapBefore?: boolean;
  mode?: string | null;
}

export interface PlotPoint {
  t: number;
  value: number;
  quality: string;
  gapBefore: boolean;
  mode: string | null;
  observedAt: string;
}

export interface AdvisoryRow {
  predictionId: string;
  assetId: string;
  signalId: string;
  pipelineId: string | null;
  revision: number | null;
  kind: string;
  validity: string;
  reasonCode: string | null;
  reasonText: string | null;
  expired: boolean;
  estimateSeconds: string | null;
  asOf: string;
  validUntil: string | null;
  unit: string | null;
  limitValue: string | null;
  slope: string | null;
  fitR2: string | null;
  demoReference?: boolean;
  calculation?: { collected?: number; required?: number; message?: string };
}

const TABS: MachineTab[] = ["overview", "telemetry", "intelligence", "history", "configuration"];

export function parseTab(value: string | null): MachineTab {
  return TABS.includes(value as MachineTab) ? (value as MachineTab) : "overview";
}

export function safeReturn(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.includes("://")) {
    return "/ops/plant";
  }
  const path = value.split("?")[0] ?? "";
  if (path.startsWith("/ops") || path.startsWith("/incidents") || path.startsWith("/handover")) {
    return value;
  }
  return "/ops/plant";
}

export function machineHref(assetId: string, extra?: Record<string, string | null | undefined>): string {
  const params = new URLSearchParams();
  for (const [key, item] of Object.entries(extra ?? {})) {
    if (item) params.set(key, item);
  }
  const query = params.toString();
  return `/ops/machines/${encodeURIComponent(assetId)}${query ? `?${query}` : ""}`;
}

export function plantZone(code: string | null | undefined): { iana: string; label: string } | null {
  if (!code) return null;
  if (code === "IN-SOUTH" || code === "IN-NORTH" || code === "Asia/Kolkata") {
    const label = code === "Asia/Kolkata" ? "Asia/Kolkata" : `${code} · Asia/Kolkata`;
    return { iana: "Asia/Kolkata", label };
  }
  try {
    new Intl.DateTimeFormat("en-GB", { timeZone: code }).format(new Date());
    return { iana: code, label: code };
  } catch {
    return null;
  }
}

export function formatPlant(iso: string, timeZone: string): { local: string; utc: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { local: "Invalid timestamp", utc: "Invalid timestamp" };
  const utc = `${date.toISOString().replace(".000Z", "Z")} UTC`;
  const local = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).format(date);
  return { local: `${local} ${timeZone}`, utc };
}

export function rangeBounds(preset: RangePreset, nowMs: number, customFrom: string | null, customTo: string | null): { from: string; to: string } | null {
  if (preset === "custom") {
    if (!customFrom || !customTo) return null;
    const from = Date.parse(customFrom);
    const to = Date.parse(customTo);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) return null;
    return { from: new Date(from).toISOString(), to: new Date(to).toISOString() };
  }
  const span = preset === "15m" ? 15 * 60_000 : preset === "1h" ? 3_600_000 : 8 * 3_600_000;
  return { from: new Date(nowMs - span).toISOString(), to: new Date(nowMs).toISOString() };
}

export function toPlot(points: SeriesPoint[]): PlotPoint[] {
  const rows: PlotPoint[] = [];
  for (const point of points) {
    if (point.value == null || point.observedAt == null) continue;
    const value = Number(point.value);
    const t = Date.parse(point.observedAt);
    if (!Number.isFinite(value) || !Number.isFinite(t)) continue;
    rows.push({
      t,
      value,
      quality: point.quality ?? "uncertain",
      gapBefore: Boolean(point.gapBefore),
      mode: point.mode ?? null,
      observedAt: point.observedAt,
    });
  }
  return rows;
}

/** A gap or a non-good sample ends the solid line. Missing time is not bridged. */
export function segments(points: PlotPoint[]): PlotPoint[][] {
  const groups: PlotPoint[][] = [];
  let current: PlotPoint[] = [];
  for (const point of points) {
    const broken = point.gapBefore || point.quality !== "good";
    if (broken && current.length) {
      groups.push(current);
      current = [];
    }
    if (point.quality === "good" && Number.isFinite(point.value)) {
      if (!broken || current.length === 0) current.push(point);
    }
  }
  if (current.length) groups.push(current);
  return groups;
}

export function dashedForecast(last: PlotPoint, slopePerSecond: number, seconds: number): PlotPoint[] {
  if (!Number.isFinite(slopePerSecond) || !Number.isFinite(seconds) || seconds <= 0 || seconds > 86_400) return [];
  const steps = 4;
  const rows: PlotPoint[] = [];
  for (let index = 1; index <= steps; index += 1) {
    const dt = (seconds * index) / steps;
    rows.push({
      t: last.t + dt * 1000,
      value: last.value + slopePerSecond * dt,
      quality: "forecast",
      gapBefore: false,
      mode: null,
      observedAt: new Date(last.t + dt * 1000).toISOString(),
    });
  }
  return rows;
}

export function cursorAt(points: PlotPoint[], t: number): PlotPoint | null {
  let best: PlotPoint | null = null;
  let distance = Infinity;
  for (const point of points) {
    const next = Math.abs(point.t - t);
    if (next < distance) {
      distance = next;
      best = point;
    }
  }
  return best;
}

export function sameUnit(left: string | null | undefined, right: string | null | undefined): boolean {
  if (!left || !right) return false;
  return left.trim() === right.trim();
}

export function schematicKind(machineClass: string | null | undefined): SchematicKind {
  const text = (machineClass ?? "").toLowerCase();
  if (text.includes("press")) return "press";
  if (text.includes("arm") || text.includes("robot")) return "arm";
  return "generic";
}

export function learningCopy(calculation: AdvisoryRow["calculation"] | undefined): string | null {
  const collected = calculation?.collected;
  const required = calculation?.required;
  if (typeof collected === "number" && typeof required === "number" && required > 0) {
    return `${collected} of ${required} baseline readings collected`;
  }
  return null;
}

export function rankAdvisory(row: AdvisoryRow): number {
  const near =
    row.validity === "valid" &&
    !row.expired &&
    (row.reasonCode === "crossing_estimated" || row.reasonCode === "robust_deviation");
  if (near) return 0;
  if (
    row.validity === "learning" ||
    (row.reasonCode ?? "").includes("insufficient") ||
    learningCopy(row.calculation) != null
  ) {
    return 1;
  }
  return 2;
}

export function sortAdvisories<T extends AdvisoryRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) => rankAdvisory(a) - rankAdvisory(b) || a.asOf.localeCompare(b.asOf));
}

export interface ChartGeometry {
  width: number;
  height: number;
  solid: string[];
  dashed: string;
  thresholdY: number | null;
}

export function chartPaths(
  observed: PlotPoint[],
  forecast: PlotPoint[],
  threshold: number | null,
  width = 640,
  height = 220,
): ChartGeometry {
  const pad = 28;
  const usable = observed.filter((point) => point.quality === "good");
  const all = [...usable, ...forecast];
  if (!all.length) return { width, height, solid: [], dashed: "", thresholdY: null };
  const minT = Math.min(...all.map((point) => point.t));
  const maxT = Math.max(...all.map((point) => point.t));
  const values = all.map((point) => point.value);
  if (threshold != null && Number.isFinite(threshold)) values.push(threshold);
  let minV = Math.min(...values);
  let maxV = Math.max(...values);
  if (minV === maxV) {
    minV -= 1;
    maxV += 1;
  }
  const x = (t: number) => pad + ((t - minT) / Math.max(1, maxT - minT)) * (width - pad * 2);
  const y = (value: number) => height - pad - ((value - minV) / (maxV - minV)) * (height - pad * 2);
  const solid = segments(observed).map((group) => group.map((point) => `${x(point.t)},${y(point.value)}`).join(" "));
  const last = usable.at(-1);
  const dashed = last ? [`${x(last.t)},${y(last.value)}`, ...forecast.map((point) => `${x(point.t)},${y(point.value)}`)].join(" ") : "";
  return {
    width,
    height,
    solid,
    dashed: forecast.length ? dashed : "",
    thresholdY: threshold != null && Number.isFinite(threshold) ? y(threshold) : null,
  };
}

export function modeBands(points: PlotPoint[]): { mode: string; from: number; to: number }[] {
  const bands: { mode: string; from: number; to: number }[] = [];
  for (const point of points) {
    const mode = point.mode ?? "unknown";
    const last = bands.at(-1);
    if (!last || last.mode !== mode) bands.push({ mode, from: point.t, to: point.t });
    else last.to = point.t;
  }
  return bands;
}
