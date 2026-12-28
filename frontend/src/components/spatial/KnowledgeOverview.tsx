"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  queryContextualLessons,
  type ExperienceItem,
  type KnowledgeActor,
} from "@/lib/spatial/knowledge";
import styles from "./spatial.module.css";

export function KnowledgeOverview({
  records,
  actor,
  scopeLabel,
  notice,
  onClassic,
}: {
  records: ExperienceItem[];
  actor: KnowledgeActor;
  scopeLabel: string;
  notice?: string | null;
  onClassic: () => void;
}) {
  const assetIds = useMemo(() => {
    const set = new Set<string>();
    for (const r of records) {
      for (const a of r.assetIds) set.add(a);
    }
    return [...set];
  }, [records]);

  const [machineId, setMachineId] = useState<string>(assetIds[0] ?? "");
  const [symptomQuery, setSymptomQuery] = useState("");

  const searchResult = useMemo(
    () =>
      machineId
        ? queryContextualLessons({ records, machineId, symptomQuery, actor })
        : { offered: true, matches: [], hiddenCount: 0 },
    [records, machineId, symptomQuery, actor],
  );

  return (
    <section className={styles.automationWrap} aria-label="Contextual knowledge preview">
      <header className={styles.automationHeader}>
        <div>
          <span className={styles.automationBadge}>
            SPATIAL PREVIEW · CONTEXTUAL KNOWLEDGE · SCOPE: {scopeLabel}
          </span>
          <h2 className={styles.automationTitle}>What Happened Last Time?</h2>
          <p className={styles.automationSub}>
            Cited lessons are matched by exact verified asset ID only. Retired, rejected, or
            unconsented content is hidden and underlying records are never altered by inspection.
          </p>
        </div>
        <div className={styles.automationActions}>
          <select
            aria-label="Select verified machine ID"
            value={machineId}
            onChange={(e) => setMachineId(e.target.value)}
            className={styles.automationSelect}
          >
            <option value="">Select verified asset…</option>
            {assetIds.map((id) => (
              <option key={id} value={id}>{id}</option>
            ))}
          </select>
          <input
            aria-label="Filter by symptom"
            placeholder="Filter symptom…"
            value={symptomQuery}
            onChange={(e) => setSymptomQuery(e.target.value)}
            className={styles.automationSelect}
          />
          <button type="button" className={styles.automationSecondaryBtn} onClick={onClassic}>
            Open classic editor
          </button>
        </div>
      </header>

      {notice && <div role="status" className={styles.automationNotice}>{notice}</div>}

      {!searchResult.offered ? (
        <p className={styles.automationEmpty}>{searchResult.reason}</p>
      ) : searchResult.matches.length === 0 ? (
        <p className={styles.automationEmpty}>
          No verified lessons match this exact asset ID and symptom filter.
        </p>
      ) : (
        <div className={styles.automationList}>
          {searchResult.matches.map((m) => (
            <article key={m.record.id} className={styles.automationRow}>
              <div className={styles.automationRowTop}>
                <strong>{m.record.title}</strong>
                <span className={styles.automationPill}>
                  {m.record.reviewState} · Consent: {m.record.consentState}
                </span>
              </div>
              <div className={styles.automationMeta}>
                <span>Asset: {m.record.assetDisplayName}</span>
                <span>Source ID: {m.record.sourceRecordId}</span>
                <span>Language: {m.record.originalLanguage}</span>
                <span>Recorded: {m.record.recordedAt}</span>
              </div>
              <p className={styles.automationSub}>{m.displayText}</p>
              <div className={styles.automationWarn}>{m.cautionNote}</div>
              <div className={styles.automationActions}>
                <Link href={m.record.originalHref} className={styles.automationSecondaryBtn}>
                  Open original
                </Link>
                {m.audioAllowed && m.record.audioUrl && (
                  <audio controls src={m.record.audioUrl} style={{ height: 32 }} />
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
