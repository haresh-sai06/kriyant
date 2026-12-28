"use client";

import { CircleHelp, TriangleAlert, Unlink, Check } from "lucide-react";
import type { EvidenceCondition, EvidencePanel, ImpactView } from "@/lib/spatial/focus";
import styles from "./spatial.module.css";

const CONDITION_LABEL: Record<EvidenceCondition, string> = {
  normal: "Normal",
  warning: "Warning",
  disconnected: "Disconnected",
  unknown: "Unknown",
};

function ConditionIcon({ condition }: { condition: EvidenceCondition }) {
  if (condition === "warning") return <TriangleAlert size={16} aria-hidden="true" />;
  if (condition === "disconnected") return <Unlink size={16} aria-hidden="true" />;
  if (condition === "unknown") return <CircleHelp size={16} aria-hidden="true" />;
  return <Check size={16} aria-hidden="true" />;
}

function TrendChart({
  points,
  limit,
  cursorT,
  onPickPoint,
}: {
  points: { t: number; value: number }[];
  limit: number | null;
  cursorT: number | null;
  onPickPoint?: (t: number) => void;
}) {
  const width = 320;
  const height = 88;
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;
  const values = points.map((point) => point.value);
  if (limit !== null) values.push(limit);
  const minV = Math.min(...values);
  const maxV = Math.max(...values);
  const spanV = maxV - minV || 1;
  const spanT = last.t - first.t || 1;
  const placed = points.map((point) => {
    const x = ((point.t - first.t) / spanT) * (width - 16) + 8;
    const y = height - 8 - ((point.value - minV) / spanV) * (height - 16);
    return { point, x, y };
  });
  const plot = placed.map((item) => `${item.x},${item.y}`).join(" ");
  const limitY = limit === null ? null : height - 8 - ((limit - minV) / spanV) * (height - 16);
  return (
    <svg className={styles.trendChart} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Recorded points for the selected signal">
      {limitY !== null ? <line x1="8" x2={width - 8} y1={limitY} y2={limitY} className={styles.trendLimit} /> : null}
      <polyline points={plot} className={styles.trendLine} />
      {onPickPoint ? placed.map((item) => {
        const selected = cursorT === item.point.t;
        return (
          <circle
            key={item.point.t}
            cx={item.x}
            cy={item.y}
            r={selected ? 5 : 3.5}
            className={selected ? styles.cursorPoint : styles.chartPoint}
            role="button"
            tabIndex={0}
            aria-label={`Chart point ${item.point.t}`}
            aria-pressed={selected}
            onClick={() => onPickPoint(item.point.t)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") {
                event.preventDefault();
                onPickPoint(item.point.t);
              }
            }}
          />
        );
      }) : null}
    </svg>
  );
}

export function EvidenceInspector({
  panel,
  signals,
  onSelectSignal,
  impact,
  knownIds,
  onSelectAsset,
  onShowLine,
  onRetry,
  offline,
  empty,
  identityHeading = "Machine",
  subjectNoun = "machine",
  showImpact = true,
  cursorT = null,
  onPickPoint,
}: {
  panel: EvidencePanel | null;
  signals: readonly { id: string; name: string }[];
  onSelectSignal: (signalId: string) => void;
  impact: ImpactView;
  knownIds: readonly string[];
  onSelectAsset: (id: string) => void;
  onShowLine: () => void;
  onRetry: () => void;
  offline: boolean;
  empty?: string;
  /** Defaults to Machine. Inspection passes Host when the session industry is IT. */
  identityHeading?: string;
  subjectNoun?: string;
  showImpact?: boolean;
  cursorT?: number | null;
  onPickPoint?: (t: number) => void;
}) {
  if (!panel) {
    return <p className={styles.muted}>{empty ?? "Nothing is selected in this organisation."}</p>;
  }
  const activeSignal = panel.signalId;
  return (
    <div className={styles.evidence} data-condition={panel.condition}>
      <p className={styles.condition} data-condition={panel.condition}>
        <ConditionIcon condition={panel.condition} />
        <span>{CONDITION_LABEL[panel.condition]}</span>
      </p>
      <section>
        <h3 className={styles.evidenceHeading}>{identityHeading}</h3>
        <p className={styles.identityTitle}>{panel.identityTitle}</p>
        <p className={styles.muted}>{panel.identityDetail}</p>
      </section>
      <section>
        <h3 className={styles.evidenceHeading}>Operating state</h3>
        <p>{panel.operating}</p>
      </section>
      <section>
        <h3 className={styles.evidenceHeading}>Source and sample age</h3>
        <p>{panel.source}</p>
        <p>{panel.sampleAge}</p>
      </section>
      {signals.length > 1 ? (
        <div role="radiogroup" aria-label="Signal" className={styles.signalRow}>
          {signals.map((signal) => (
            <button
              key={signal.id}
              type="button"
              role="radio"
              aria-checked={signal.id === activeSignal}
              className={styles.barButton}
              onClick={() => onSelectSignal(signal.id)}
            >
              {signal.name}
            </button>
          ))}
        </div>
      ) : null}
      <section>
        <h3 className={styles.evidenceHeading}>Observation</h3>
        <p>{panel.observation}</p>
      </section>
      <section>
        <h3 className={styles.evidenceHeading}>Value</h3>
        <p className={styles.reading}>{panel.reading}</p>
      </section>
      <section>
        <h3 className={styles.evidenceHeading}>Approved limit</h3>
        <p>{panel.limit}</p>
      </section>
      <section>
        <h3 className={styles.evidenceHeading}>Trend</h3>
        <p>{panel.trend}</p>
        {panel.history ? (
          <TrendChart points={panel.history} limit={panel.limitValue} cursorT={cursorT} onPickPoint={onPickPoint} />
        ) : null}
        {panel.history ? (
          <table className={styles.trendTable}>
            <caption className={styles.srOnly}>Selected signal history</caption>
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Value</th>
              </tr>
            </thead>
            <tbody>
              {panel.history.map((point) => (
                <tr key={point.t} data-cursor={cursorT === point.t ? "true" : "false"}>
                  <td>
                    {onPickPoint ? (
                      <button
                        type="button"
                        className={styles.textButton}
                        aria-pressed={cursorT === point.t}
                        onClick={() => onPickPoint(point.t)}
                      >
                        {new Date(point.t).toISOString()}
                      </button>
                    ) : new Date(point.t).toISOString()}
                  </td>
                  <td>{point.value}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </section>
      <section>
        <h3 className={styles.evidenceHeading}>Evidence</h3>
        <ul className={styles.evidenceList}>
          {panel.evidence.map((item) => (
            <li key={item.label}>
              <span>{item.label}</span>
              <span className={styles.muted}>{item.detail}</span>
            </li>
          ))}
        </ul>
        {panel.pin.kind === "part" ? (
          <p>Highlighted part: {panel.pin.partName}. The same signal is used in the text and on the {subjectNoun}.</p>
        ) : panel.pin.illustrative ? (
          <p>Schematic pin: {panel.pin.illustrative.label}. The whole asset stays highlighted.</p>
        ) : (
          <p>No verified part map. The whole asset is highlighted.</p>
        )}
        <p className={styles.muted}>Model inspection. A translucent mesh is not a camera view of the machine.</p>
      </section>
      <section>
        <h3 className={styles.evidenceHeading}>Actions</h3>
        <div className={styles.actionRow}>
          {panel.actions.map((action) => action.href ? (
            <a key={action.label} className={styles.barButton} href={action.href}>
              {action.label}
            </a>
          ) : (
            <p key={action.label}>{action.label}. {action.detail}</p>
          ))}
          <button type="button" className={styles.barButton} onClick={onShowLine}>
            Show the line
          </button>
          {offline ? (
            <button type="button" className={styles.barButton} onClick={onRetry}>
              Retry factory fetch
            </button>
          ) : null}
        </div>
        {panel.actions[0]?.detail ? <p className={styles.muted}>{panel.actions[0].detail}</p> : null}
      </section>
      {showImpact ? <section aria-label="Affected equipment">
        <h3 className={styles.evidenceHeading}>Affected equipment</h3>
        <p className={styles.muted}>Possible impact lists documented downstream dependencies. It is not an observed incident.</p>
        {impact.state === "idle" ? <p>Dependency impact has not been requested.</p> : null}
        {impact.state === "loading" ? <p role="status">Loading dependency impact.</p> : null}
        {impact.state === "unavailable" ? (
          <p role="status">Dependency impact is unavailable. {impact.detail} The machine record above is unchanged.</p>
        ) : null}
        {impact.state === "ready" && impact.downstream.length === 0 ? <p>No documented downstream dependencies.</p> : null}
        {impact.state === "ready" && impact.downstream.length > 0 ? (
          <ul className={styles.evidenceList}>
            {impact.downstream.map((item) => (
              <li key={item.id}>
                {knownIds.includes(item.id) ? (
                  <button type="button" className={styles.textButton} onClick={() => onSelectAsset(item.id)}>
                    {item.name}
                  </button>
                ) : (
                  <span>{item.name}</span>
                )}
                <span className={styles.muted}>{item.relation}{item.line ? ` · ${item.line}` : ""} · possible impact</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section> : null}
      <p className={styles.muted}>{panel.withheld}</p>
    </div>
  );
}
