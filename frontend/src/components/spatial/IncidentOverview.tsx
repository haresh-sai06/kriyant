"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  INCIDENT_CAPABILITY_MATRIX,
  filterIncidentQueue,
  formatIncidentFirstLine,
  type UnifiedIncidentRecord,
} from "@/lib/spatial/incidents";
import styles from "./spatial.module.css";

export function IncidentOverview({
  records,
  scopeLabel,
  sourceHeading,
  readOnlySnapshot,
  snapshotCapturedAt,
  notice,
  onClassic,
}: {
  records: UnifiedIncidentRecord[];
  scopeLabel: string;
  sourceHeading: string;
  readOnlySnapshot?: boolean;
  snapshotCapturedAt?: string | null;
  notice?: string | null;
  onClassic: () => void;
}) {
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [awaitingAckOnly, setAwaitingAckOnly] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string>("");

  const ordered = useMemo(
    () => filterIncidentQueue(records, { urgentOnly, unassignedOnly, awaitingAckOnly }),
    [records, urgentOnly, unassignedOnly, awaitingAckOnly],
  );

  const selected =
    ordered.find((r) => `${r.source}::${r.id}` === selectedKey) ?? ordered[0] ?? null;

  return (
    <section className={styles.automationWrap} aria-label="Unified incident preview">
      <header className={styles.automationHeader}>
        <div>
          <span className={styles.automationBadge}>
            SPATIAL PREVIEW · {sourceHeading} · SCOPE: {scopeLabel}
          </span>
          <h2 className={styles.automationTitle}>Unified Incident Presentation</h2>
          <p className={styles.automationSub}>
            Source records remain separate and native IDs are never merged. Observed facts are
            kept distinct from advisory predictions and ERP drafts.
          </p>
        </div>
        <div className={styles.automationActions}>
          <label className={styles.automationMeta}>
            <input type="checkbox" checked={urgentOnly} onChange={(e) => setUrgentOnly(e.target.checked)} />
            Urgent
          </label>
          <label className={styles.automationMeta}>
            <input type="checkbox" checked={awaitingAckOnly} onChange={(e) => setAwaitingAckOnly(e.target.checked)} />
            Awaiting ack
          </label>
          <label className={styles.automationMeta}>
            <input type="checkbox" checked={unassignedOnly} onChange={(e) => setUnassignedOnly(e.target.checked)} />
            Unassigned
          </label>
          <button type="button" className={styles.automationSecondaryBtn} onClick={onClassic}>
            Back to classic view
          </button>
        </div>
      </header>

      {readOnlySnapshot && (
        <div role="alert" className={styles.automationNotice}>
          Source refresh failed — showing read-only snapshot captured at{" "}
          {snapshotCapturedAt ?? "unknown time"}. Writes are disabled until server state refreshes.
        </div>
      )}
      {notice && <div role="status" className={styles.automationNotice}>{notice}</div>}

      {ordered.length === 0 ? (
        <p className={styles.automationEmpty}>No incidents match the current filter.</p>
      ) : (
        <div className={styles.automationGrid}>
          <div className={styles.automationList} role="listbox" aria-label="Incident queue">
            {ordered.map((inc) => {
              const key = `${inc.source}::${inc.id}`;
              const isSelected = selected && `${selected.source}::${selected.id}` === key;
              const rowClass = isSelected
                ? [styles.automationRow, styles.automationRowActive].join(" ")
                : styles.automationRow;
              return (
                <button
                  key={key}
                  type="button"
                  role="option"
                  aria-selected={Boolean(isSelected)}
                  onClick={() => setSelectedKey(key)}
                  className={rowClass}
                >
                  <div className={styles.automationRowTop}>
                    <strong>{inc.title}</strong>
                    <span className={styles.automationPill}>
                      {inc.source} · {inc.lifecycleState}
                    </span>
                  </div>
                  <p className={styles.automationSub}>{formatIncidentFirstLine(inc)}</p>
                  <div className={styles.automationMeta}>
                    <span>Freshness: {inc.freshness}</span>
                    <span>ERP: {inc.erpTicketState}</span>
                    {inc.isDemoFixture && <span>DEMO FIXTURE</span>}
                  </div>
                </button>
              );
            })}
          </div>

          {selected && (
            <aside className={styles.automationInspector} aria-label="Incident details">
              <div className={styles.automationInspectorHead}>
                <div>
                  <span className={styles.automationPill}>
                    {selected.source} · ID: {selected.id} · {selected.lifecycleState}
                  </span>
                  <h3>{selected.title}</h3>
                  <p className={styles.automationSub}>{formatIncidentFirstLine(selected)}</p>
                </div>
                <div className={styles.automationActions}>
                  {selected.traceHref && (
                    <Link href={selected.traceHref} className={styles.automationSecondaryBtn}>
                      Equipment trace
                    </Link>
                  )}
                  <Link href={selected.deepLinkHref} className={styles.automationSecondaryBtn}>
                    Open native record
                  </Link>
                </div>
              </div>

              <div className={styles.automationSection}>
                <h4>Observed Facts</h4>
                {selected.observedFacts.length === 0 ? (
                  <p className={styles.automationSub}>No sensor readings attached to this summary.</p>
                ) : (
                  selected.observedFacts.map((f, idx) => (
                    <p key={idx} className={styles.automationSub}>
                      <strong>{f.label}:</strong> {f.value} ({f.recordedAt})
                    </p>
                  ))
                )}
              </div>

              <div className={styles.automationSection}>
                <h4>Advisory & Suggested Explanations (Non-Observed)</h4>
                {selected.advisories.length === 0 ? (
                  <p className={styles.automationSub}>None attached.</p>
                ) : (
                  selected.advisories.map((a, idx) => (
                    <p key={idx} className={styles.automationSub}>
                      [{a.kind}] {a.text} — {a.sourceLabel}
                    </p>
                  ))
                )}
              </div>

              <div className={styles.automationSection}>
                <h4>Source Capabilities & Governance</h4>
                <p className={styles.automationSub}>
                  ERP path: {INCIDENT_CAPABILITY_MATRIX[selected.source].erp} · Ticket state:{" "}
                  {selected.erpTicketState}
                  {selected.erpTicketRef ? ` (${selected.erpTicketRef})` : ""}
                </p>
                <p className={styles.automationSub}>
                  {selected.technicianOnlyClose
                    ? "Technician-only closure enforced: operators cannot close this record."
                    : "Native role checks apply in the classic incident handler."}
                </p>
              </div>
            </aside>
          )}
        </div>
      )}
    </section>
  );
}
