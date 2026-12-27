"use client";

import React from "react";
import type { TelemetrySignal } from "@/lib/twinApi";
import styles from "./twins.module.css";

interface TelemetryChartProps {
  signal: TelemetrySignal;
  height?: number;
}

export default function TelemetryChart({ signal, height = 190 }: TelemetryChartProps) {
  const width = 640;
  const padL = 46;
  const padR = 16;
  const padT = 16;
  const padB = 26;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const proj = signal.projected ?? [];
  const hasHistory = signal.history.length > 0;
  const warnLimit = signal.warnLimit ?? signal.maxExpected;
  const critLimit = signal.critLimit ?? signal.maxExpected;
  const allVals = hasHistory
    ? [
        ...signal.history.map((p) => p.value),
        ...(signal.warnLimit !== null ? [signal.warnLimit] : []),
        ...(signal.critLimit !== null ? [signal.critLimit] : []),
        ...proj.flatMap((p) => [p.low, p.high]),
      ]
    : [0, 100];
  const yMin = Math.min(...allVals) * 0.94;
  const yMax = Math.max(...allVals) * 1.04;
  const yRange = Math.max(0.001, yMax - yMin);

  const totalPts = signal.history.length + proj.length;
  const xFor = (i: number) => padL + (totalPts <= 1 ? plotW / 2 : (i / (totalPts - 1)) * plotW);
  const yFor = (v: number) => padT + plotH - ((v - yMin) / yRange) * plotH;

  const histPath = signal.history
    .map((p, i) => `${i === 0 ? "M" : "L"} ${xFor(i).toFixed(1)} ${yFor(p.value).toFixed(1)}`)
    .join(" ");

  const histLen = signal.history.length;
  const lastHist = signal.history[histLen - 1];
  const projPath =
    proj.length > 0 && lastHist
      ? [
          `M ${xFor(histLen - 1).toFixed(1)} ${yFor(lastHist.value).toFixed(1)}`,
          ...proj.map((p, i) => `L ${xFor(histLen + i).toFixed(1)} ${yFor(p.value).toFixed(1)}`),
        ].join(" ")
      : "";

  const projBandPath =
    proj.length > 0 && lastHist
      ? [
          `M ${xFor(histLen - 1).toFixed(1)} ${yFor(lastHist.value).toFixed(1)}`,
          ...proj.map((p, i) => `L ${xFor(histLen + i).toFixed(1)} ${yFor(p.high).toFixed(1)}`),
          ...[...proj].reverse().map((p, i) => `L ${xFor(histLen + (proj.length - 1 - i)).toFixed(1)} ${yFor(p.low).toFixed(1)}`),
          "Z",
        ].join(" ")
      : "";

  const warnY = yFor(warnLimit);
  const critY = yFor(critLimit);
  const latestBreach = signal.value !== null && signal.warnLimit !== null && signal.value >= signal.warnLimit;

  if (!hasHistory) {
    return (
      <div style={{ border: "1px solid var(--t-rule)", background: "var(--t-tile)", padding: "14px 12px" }}>
        <div className={styles.between} style={{ marginBottom: 8 }}>
          <strong style={{ fontSize: 12.5 }}>{signal.label}</strong>
          <span className={styles.badge}>AWAITING TELEMETRY</span>
        </div>
        <div className={styles.muted} style={{ fontSize: 12 }}>
          No live samples ingested yet for <span className={styles.num}>{signal.name}</span>.
          {signal.value !== null ? ` Latest forecast EWMA: ${signal.value.toFixed(2)} ${signal.unit}.` : ""}
        </div>
      </div>
    );
  }

  return (
    <div style={{ border: "1px solid var(--t-rule)", background: "var(--t-tile)", padding: "10px 12px" }}>
      <div className={styles.between} style={{ marginBottom: 6 }}>
        <div className={styles.row}>
          <strong style={{ fontSize: 12.5 }}>{signal.label}</strong>
          <span className={`${styles.badge} ${latestBreach ? styles.badgeAccent : styles.badgeMuted}`}>
            {signal.trend}
          </span>
          {proj.length > 0 && <span className={styles.badge}>RUL FORECAST</span>}
        </div>
        <div className={styles.num} style={{ fontSize: 15, fontWeight: 650, color: latestBreach ? "var(--t-accent)" : "var(--t-ink)" }}>
          {signal.value !== null ? signal.value.toFixed(2) : "—"}{" "}
          <span className={styles.muted} style={{ fontSize: 11 }}>
            {signal.unit}
          </span>
        </div>
      </div>

      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={`${signal.label} telemetry chart`}>
        {/* Warning band */}
        <rect
          x={padL}
          y={Math.max(padT, critY)}
          width={plotW}
          height={Math.max(0, Math.min(padT + plotH, warnY) - Math.max(padT, critY))}
          fill="var(--t-accent)"
          opacity="0.08"
        />

        {/* Horizontal grid ticks */}
        {[0, 0.33, 0.66, 1].map((f) => {
          const val = yMin + f * yRange;
          const y = yFor(val);
          return (
            <g key={f}>
              <line x1={padL} y1={y} x2={padL + plotW} y2={y} stroke="var(--t-rule)" strokeWidth="0.7" />
              <text x={padL - 6} y={y + 3} textAnchor="end" fontSize="9.5" fontFamily="monospace" fill="var(--t-muted)">
                {val >= 100 ? Math.round(val) : val.toFixed(1)}
              </text>
            </g>
          );
        })}

        {/* Limit lines */}
        {signal.warnLimit !== null && (
          <>
            <line x1={padL} y1={warnY} x2={padL + plotW} y2={warnY} stroke="var(--t-accent)" strokeDasharray="4 3" strokeWidth="1" />
            <text x={padL + 4} y={warnY - 3} fontSize="8.5" fontFamily="monospace" fill="var(--t-accent)">
              WARN {signal.warnLimit}
            </text>
          </>
        )}

        {signal.critLimit !== null && (
          <line x1={padL} y1={critY} x2={padL + plotW} y2={critY} stroke="var(--t-ink)" strokeDasharray="2 3" strokeWidth="0.9" opacity="0.65" />
        )}

        {/* Separator between observed and projected */}
        {proj.length > 0 && (
          <line x1={xFor(histLen - 1)} y1={padT} x2={xFor(histLen - 1)} y2={padT + plotH} stroke="var(--t-rule)" strokeDasharray="3 3" strokeWidth="1" />
        )}

        {/* Confidence band + forecast */}
        {projBandPath && <path d={projBandPath} fill="var(--t-accent)" opacity="0.14" />}
        {projPath && <path d={projPath} fill="none" stroke="var(--t-accent)" strokeWidth="1.6" strokeDasharray="5 3" />}

        {/* Observed history line */}
        <path d={histPath} fill="none" stroke="var(--t-ink)" strokeWidth="1.8" />

        {/* Anomaly markers */}
        {signal.history.map((p, i) =>
          p.anomaly ? (
            <circle key={i} cx={xFor(i)} cy={yFor(p.value)} r="3.2" fill="var(--t-accent)" stroke="var(--t-tile)" strokeWidth="1" />
          ) : null
        )}

        {/* Axis labels */}
        <text x={padL} y={height - 6} fontSize="9" fontFamily="monospace" fill="var(--t-muted)">
          {signal.history[0]?.t}
        </text>
        <text x={xFor(histLen - 1)} y={height - 6} textAnchor="middle" fontSize="9" fontFamily="monospace" fill="var(--t-muted)">
          NOW ({lastHist?.t})
        </text>
        {proj.length > 0 && (
          <text x={padL + plotW} y={height - 6} textAnchor="end" fontSize="9" fontFamily="monospace" fill="var(--t-accent)">
            {proj[proj.length - 1]?.t} PROJ
          </text>
        )}
      </svg>
    </div>
  );
}
