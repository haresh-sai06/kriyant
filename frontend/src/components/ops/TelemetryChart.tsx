"use client";

import { useMemo, useState } from "react";
import { chartPaths, cursorAt, dashedForecast, modeBands, segments, toPlot, type SeriesPoint } from "@/lib/ops/machine";
import styles from "./ops.module.css";

export function TelemetryChart({
  points,
  unit,
  zoneLabel,
  threshold,
  slopePerSecond,
  forecastSeconds,
  liveFollow,
  onToggleFollow,
}: {
  points: SeriesPoint[];
  unit: string;
  zoneLabel: string;
  threshold: number | null;
  slopePerSecond: number | null;
  forecastSeconds: number | null;
  liveFollow: boolean;
  onToggleFollow: (value: boolean) => void;
}) {
  const plot = useMemo(() => toPlot(points), [points]);
  const groups = useMemo(() => segments(plot), [plot]);
  const last = groups.at(-1)?.at(-1) ?? null;
  const forecast = useMemo(
    () => (last && slopePerSecond != null && forecastSeconds != null ? dashedForecast(last, slopePerSecond, forecastSeconds) : []),
    [last, slopePerSecond, forecastSeconds],
  );
  const geometry = useMemo(() => chartPaths(plot, forecast, threshold), [plot, forecast, threshold]);
  const bands = useMemo(() => modeBands(plot), [plot]);
  const [cursor, setCursor] = useState<number | null>(null);
  const active = cursor == null ? last : cursorAt(plot, cursor);
  const minT = plot[0]?.t ?? 0;
  const maxT = Math.max(plot.at(-1)?.t ?? 0, forecast.at(-1)?.t ?? 0);

  return (
    <div className={styles.chartBlock}>
      <div className={styles.row}>
        <p className={styles.note}>Observed values are solid. A forecast, when the advisory supplies a slope, is dashed from the last good point. {unit}. {zoneLabel}.</p>
        <label className={styles.choice}>
          <input type="checkbox" checked={liveFollow} onChange={(event) => onToggleFollow(event.target.checked)} />
          Follow live readings
        </label>
      </div>
      {plot.length === 0 ? (
        <p>No samples in this window.</p>
      ) : (
        <svg
          viewBox={`0 0 ${geometry.width} ${geometry.height}`}
          className={styles.chart}
          role="img"
          aria-label={`Time series in ${unit}`}
          onPointerMove={(event) => {
            const rect = event.currentTarget.getBoundingClientRect();
            const ratio = (event.clientX - rect.left) / Math.max(1, rect.width);
            setCursor(minT + ratio * Math.max(1, maxT - minT));
          }}
        >
          {bands.map((band) => (
            <title key={`${band.mode}-${band.from}`}>{band.mode}</title>
          ))}
          {geometry.thresholdY != null && (
            <line x1="28" x2={geometry.width - 28} y1={geometry.thresholdY} y2={geometry.thresholdY} stroke="var(--ops-attention)" strokeDasharray="4 4" />
          )}
          {geometry.solid.map((line) => (
            <polyline key={line.slice(0, 24)} points={line} fill="none" stroke="var(--ops-accent)" strokeWidth="2" />
          ))}
          {geometry.dashed && (
            <polyline points={geometry.dashed} fill="none" stroke="var(--ops-info)" strokeWidth="2" strokeDasharray="6 4" />
          )}
        </svg>
      )}
      <p className={styles.time}>
        {active ? `${active.value} ${unit} at ${active.observedAt}` : "No cursor value"}
        {active?.quality === "forecast" ? " · forecast" : ""}
        {threshold != null ? ` · approved threshold ${threshold} ${unit}` : " · no approved threshold"}
      </p>
      <p className={styles.note}>Mode bands: {bands.length ? bands.map((band) => band.mode).join(", ") : "not recorded"}.</p>
      <table className={styles.table}>
        <caption>Table alternative for the series</caption>
        <thead>
          <tr>
            <th>Observed</th>
            <th>Value ({unit})</th>
            <th>Quality</th>
            <th>Gap before</th>
            <th>Mode</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.observedAt}>
              <td>{point.observedAt}</td>
              <td>{point.value ?? "—"}</td>
              <td>{point.quality ?? "missing"}</td>
              <td>{point.gapBefore ? "Gap" : "Continuous"}</td>
              <td>{point.mode ?? "Not recorded"}</td>
            </tr>
          ))}
          {forecast.map((point) => (
            <tr key={point.observedAt}>
              <td>{point.observedAt}</td>
              <td>{point.value.toFixed(4)}</td>
              <td>forecast</td>
              <td>From last good point</td>
              <td>Not observed</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
