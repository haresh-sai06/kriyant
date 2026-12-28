"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import type { ForecastItem, ForecastPriorityBoard, PriorityBucket } from "@/lib/spatial/forecast";
import { ForecastChart } from "./ForecastChart";
import styles from "./spatial.module.css";

const BUCKET_META: ReadonlyArray<{ key: PriorityBucket; title: string; empty: string }> = [
  { key: "valid-warning", title: "Valid warnings", empty: "No verified near-term warnings." },
  { key: "monitoring-normally", title: "Monitoring normally", empty: "No signals in normal monitoring." },
  { key: "learning", title: "Learning baseline", empty: "No signals currently collecting baseline." },
  { key: "unavailable", title: "Unavailable / unverified", empty: "No unavailable or unverified estimates." },
];

export function ForecastInspector({
  board,
  onClassic,
  notice,
}: {
  board: ForecastPriorityBoard;
  onClassic: () => void;
  notice?: string | null;
}) {
  const allItems = useMemo(
    () => [
      ...board.groups["valid-warning"],
      ...board.groups["monitoring-normally"],
      ...board.groups.learning,
      ...board.groups.unavailable,
    ],
    [board],
  );

  const [selectedId, setSelectedId] = useState<string | null>(allItems[0]?.id ?? null);
  const [whyOpen, setWhyOpen] = useState(false);

  const selected: ForecastItem | null =
    allItems.find((item) => item.id === selectedId) ?? allItems[0] ?? null;

  return (
    <section
      className={styles.fcRoot}
      aria-label={`${board.lineage.label} workspace`}
      data-forecast-source={board.source}
    >
      <div className={styles.fcTopBar}>
        <div>
          <span className={styles.fcSourceTag}>{board.lineage.label}</span>
          <p className={styles.fcLineageMeta}>
            Ingestion: <code>{board.lineage.ingestionPath}</code> · Read: <code>{board.lineage.readEndpoint}</code>
          </p>
        </div>
        <button type="button" className={styles.fcClassicBtn} onClick={onClassic}>
          Classic view
        </button>
      </div>

      {notice && (
        <p className={styles.fcNotice} role="status">
          {notice}
        </p>
      )}

      <p className={styles.fcLiveNote}>{board.livePollingNote}</p>

      <div className={styles.fcLayout}>
        <div className={styles.fcGroups}>
          {BUCKET_META.map(({ key, title, empty }) => {
            const list = board.groups[key];
            return (
              <div key={key} className={styles.fcGroup}>
                <h3 className={styles.fcGroupTitle}>
                  {title} <span className={styles.fcCount}>{list.length}</span>
                </h3>
                {list.length === 0 ? (
                  <p className={styles.fcMuted}>{empty}</p>
                ) : (
                  <ul className={styles.fcList}>
                    {list.map((item) => {
                      const active = selected?.id === item.id;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            className={active ? `${styles.fcRow} ${styles.fcRowActive}` : styles.fcRow}
                            onClick={() => {
                              setSelectedId(item.id);
                              setWhyOpen(false);
                            }}
                          >
                            <span className={styles.fcRowMain}>
                              <strong>{item.assetLabel}</strong> · <span>{item.signalName}</span>
                            </span>
                            <span className={styles.fcRowHeadline}>{item.headline}</span>
                            <span className={styles.fcRowMeta}>
                              Freshness: {item.freshness} · {item.verified ? "Verified" : "Unverified"}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>

        <aside className={styles.fcDetail} aria-label="Forecast evidence inspector">
          {!selected ? (
            <p className={styles.fcMuted}>
              No forecast rows are stored for this source. Blank charts do not trigger backend ingestion.
            </p>
          ) : (
            <div className={styles.fcDetailStack}>
              <div className={styles.fcDetailHead}>
                <div>
                  <h3>{selected.assetLabel} · {selected.signalName}</h3>
                  <p className={styles.fcHeadline}>{selected.headline}</p>
                </div>
                <Link href={selected.machineHref} className={styles.fcLink}>
                  Open machine
                </Link>
              </div>

              <p className={styles.fcMuted}>{selected.detail}</p>

              <dl className={styles.fcQuantities}>
                <div>
                  <dt>Observed reading</dt>
                  <dd>
                    {selected.quantities.observed.value !== null && selected.quantities.observed.unit
                      ? `${selected.quantities.observed.value} ${selected.quantities.observed.unit}`
                      : "Unavailable"}
                    {selected.quantities.observed.sampleTime ? ` (${selected.quantities.observed.sampleTime})` : ""}
                  </dd>
                </div>
                <div>
                  <dt>Active threshold</dt>
                  <dd>
                    {selected.quantities.threshold.value !== null && selected.quantities.threshold.unit
                      ? `${selected.quantities.threshold.value} ${selected.quantities.threshold.unit}`
                      : "None"}
                    {selected.quantities.threshold.ruleRevisionId ? ` · ${selected.quantities.threshold.ruleRevisionId}` : ""}
                  </dd>
                </div>
                <div>
                  <dt>Anomaly / fit score</dt>
                  <dd>
                    {selected.quantities.anomalyScore.value !== null
                      ? `${selected.quantities.anomalyScore.value} (${selected.quantities.anomalyScore.method ?? "score"})`
                      : "Unavailable"}
                  </dd>
                </div>
                <div>
                  <dt>Estimated time to limit</dt>
                  <dd>{selected.quantities.estimatedTimeToLimit.display ?? "Not estimated (never converted to failure date)"}</dd>
                </div>
                <div>
                  <dt>Modeled remaining life</dt>
                  <dd>{selected.quantities.modeledRemainingLife.label}</dd>
                </div>
                <div>
                  <dt>Provenance & freshness</dt>
                  <dd>
                    Scope: {selected.scope} · Window: {selected.evidenceWindow ?? "unset"} · Computed: {selected.calculationTime ?? "unset"} · Model/Rev: {selected.modelOrRevision ?? "unset"}
                    {selected.missingDataReason ? ` · Reason: ${selected.missingDataReason}` : ""}
                  </dd>
                </div>
              </dl>

              {selected.sapDraft && (
                <div className={styles.fcSapDraft} role="note">
                  {selected.sapDraft.label}
                </div>
              )}

              <ForecastChart chart={selected.chart} title={`${selected.assetLabel} — ${selected.signalName}`} />

              <div className={styles.fcWhyBox}>
                <button
                  type="button"
                  className={styles.fcToggleBtn}
                  aria-expanded={whyOpen}
                  onClick={() => setWhyOpen((v) => !v)}
                >
                  {whyOpen ? "Hide evidence" : "Why this warning?"}
                </button>
                {whyOpen && (
                  <div className={styles.fcWhyBody}>
                    <p><strong>Observed:</strong> {selected.why.observedSummary}</p>
                    <p><strong>Rule:</strong> {selected.why.ruleSummary}</p>
                    <p><strong>Lineage:</strong> {selected.why.lineageSummary}</p>
                    <p><strong>Ticket status:</strong> {selected.why.ticketNotice}</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
