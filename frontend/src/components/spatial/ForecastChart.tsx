"use client";

import React, { useState } from "react";
import type { ForecastChartModel } from "@/lib/spatial/forecast";
import styles from "./spatial.module.css";

const VIEW_W = 560;
const VIEW_H = 190;
const PAD_L = 48;
const PAD_R = 16;
const PAD_T = 16;
const PAD_B = 28;

export function ForecastChart({
  chart,
  title,
}: {
  chart: ForecastChartModel;
  title: string;
}) {
  const [showTable, setShowTable] = useState(false);

  if (!chart.ready || chart.yMin === null || chart.yMax === null || !chart.unit) {
    return (
      <div className={styles.fcChartEmpty} role="status">
        <p>{chart.reason ?? "Chart unavailable."}</p>
      </div>
    );
  }

  const allPts = [
    ...chart.observedSegments.flat(),
    ...(chart.futureSegment ? [chart.futureSegment[1]] : []),
  ];
  const minT = Math.min(...allPts.map((p) => p.epochMs));
  const maxT = Math.max(...allPts.map((p) => p.epochMs));
  const spanT = Math.max(1, maxT - minT);
  const spanY = Math.max(0.001, chart.yMax - chart.yMin);

  const plotW = VIEW_W - PAD_L - PAD_R;
  const plotH = VIEW_H - PAD_T - PAD_B;

  const xOf = (epochMs: number) => PAD_L + ((epochMs - minT) / spanT) * plotW;
  const yOf = (val: number) => PAD_T + plotH - ((val - chart.yMin!) / spanY) * plotH;

  return (
    <div className={styles.fcChartBox}>
      <div className={styles.fcChartHeader}>
        <span className={styles.fcChartTitle}>{title} ({chart.unit})</span>
        <button
          type="button"
          className={styles.fcToggleBtn}
          aria-pressed={showTable}
          onClick={() => setShowTable((v) => !v)}
        >
          {showTable ? "Show chart" : "Table alternative"}
        </button>
      </div>

      {showTable ? (
        <div className={styles.fcTableWrap}>
          <table className={styles.fcTable}>
            <caption>{title} ({chart.unit})</caption>
            <thead>
              <tr>
                <th>Kind</th>
                <th>Time / Horizon</th>
                <th>Value ({chart.unit})</th>
                <th>Notes</th>
              </tr>
            </thead>
            <tbody>
              {chart.tableRows.map((row, idx) => (
                <tr key={`${row.kind}-${idx}`}>
                  <td>{row.kind}</td>
                  <td className={styles.fcNum}>{row.timestamp}</td>
                  <td className={styles.fcNum}>{row.value !== null ? `${row.value} ${row.unit}` : "—"}</td>
                  <td>{row.bounds ? `${row.label} (${row.bounds})` : row.label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
          className={styles.fcSvg}
          role="img"
          aria-label={`${title} chart in ${chart.unit}`}
        >
          {/* Y-axis min/max ticks */}
          <line x1={PAD_L} y1={PAD_T} x2={PAD_L} y2={VIEW_H - PAD_B} stroke="currentColor" strokeOpacity="0.25" />
          <line x1={PAD_L} y1={VIEW_H - PAD_B} x2={VIEW_W - PAD_R} y2={VIEW_H - PAD_B} stroke="currentColor" strokeOpacity="0.25" />
          <text x={PAD_L - 6} y={PAD_T + 8} textAnchor="end" fontSize="10" fill="currentColor" opacity="0.7">
            {chart.yMax.toFixed(1)}
          </text>
          <text x={PAD_L - 6} y={VIEW_H - PAD_B} textAnchor="end" fontSize="10" fill="currentColor" opacity="0.7">
            {chart.yMin.toFixed(1)}
          </text>

          {/* Confidence ribbon ONLY when explicit bounds exist */}
          {chart.hasConfidenceRibbon &&
            chart.observedSegments.map((seg, sIdx) => {
              const bounded = seg.filter((p) => p.lowBound !== null && p.highBound !== null);
              if (bounded.length < 2) return null;
              const upper = bounded.map((p) => `${xOf(p.epochMs).toFixed(1)},${yOf(p.highBound!).toFixed(1)}`).join(" ");
              const lower = [...bounded]
                .reverse()
                .map((p) => `${xOf(p.epochMs).toFixed(1)},${yOf(p.lowBound!).toFixed(1)}`)
                .join(" ");
              return (
                <polygon
                  key={`ribbon-${sIdx}`}
                  points={`${upper} ${lower}`}
                  fill="var(--sp-accent, #63D7C6)"
                  fillOpacity="0.16"
                />
              );
            })}

          {/* Labeled horizontal limit */}
          {chart.limitLine && (
            <g>
              <line
                x1={PAD_L}
                y1={yOf(chart.limitLine.value)}
                x2={VIEW_W - PAD_R}
                y2={yOf(chart.limitLine.value)}
                stroke="var(--sp-warn, #F0C36A)"
                strokeWidth="1.5"
                strokeDasharray="5 4"
              />
              <text
                x={VIEW_W - PAD_R - 4}
                y={Math.max(PAD_T + 10, yOf(chart.limitLine.value) - 4)}
                textAnchor="end"
                fontSize="10"
                fill="var(--sp-warn, #F0C36A)"
              >
                {chart.limitLine.label}
              </text>
            </g>
          )}

          {/* Solid observed segments (gaps left open) */}
          {chart.observedSegments.map((seg, sIdx) => {
            const pts = seg.map((p) => `${xOf(p.epochMs).toFixed(1)},${yOf(p.value).toFixed(1)}`).join(" ");
            return (
              <g key={`seg-${sIdx}`}>
                {seg.length > 1 && (
                  <polyline
                    points={pts}
                    fill="none"
                    stroke="var(--sp-accent, #63D7C6)"
                    strokeWidth="2"
                  />
                )}
                {seg.map((p, pIdx) => (
                  <circle
                    key={`pt-${sIdx}-${pIdx}`}
                    cx={xOf(p.epochMs)}
                    cy={yOf(p.value)}
                    r="2.8"
                    fill="var(--sp-accent, #63D7C6)"
                  />
                ))}
              </g>
            );
          })}

          {/* Dashed future portion ONLY when verified and fresh */}
          {chart.futureSegment && (
            <line
              x1={xOf(chart.futureSegment[0].epochMs)}
              y1={yOf(chart.futureSegment[0].value)}
              x2={xOf(chart.futureSegment[1].epochMs)}
              y2={yOf(chart.futureSegment[1].value)}
              stroke="var(--sp-fault, #F27B76)"
              strokeWidth="2"
              strokeDasharray="6 4"
            />
          )}
        </svg>
      )}

      <div className={styles.fcChartLegend}>
        <span>Solid: observed</span>
        {chart.gapCount > 0 && <span>Gaps: {chart.gapCount}</span>}
        {chart.limitLine && <span>Dashed amber: {chart.limitLine.label}</span>}
        {chart.futureSegment && <span>Dashed coral: trend projection (not a failure date)</span>}
        {!chart.hasConfidenceRibbon && <span>No confidence ribbon (no bounds returned)</span>}
      </div>
    </div>
  );
}
