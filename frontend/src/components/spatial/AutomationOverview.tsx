"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  buildCrossSourceImportProposal,
  buildStateDiagram,
  isReplayFreshForDraft,
  type AutomationRecord,
  type AutomationSource,
} from "@/lib/spatial/automation";
import styles from "./spatial.module.css";

const SOURCE_LABELS: Record<AutomationSource, string> = {
  "enterprise-live-monitor": "Enterprise Live Monitor (monitor-*)",
  "enterprise-workflow": "Enterprise Workflow (wf-* · Studio)",
  "ops-pipeline": "Operations Pipeline (/v1/ops)",
};

export function AutomationOverview({
  records,
  scopeLabel,
  sourceHeading,
  notice,
  onOpenClassicGraph,
  onClassic,
}: {
  records: AutomationRecord[];
  scopeLabel: string;
  sourceHeading: string;
  notice?: string | null;
  onOpenClassicGraph?: (recordId: string) => void;
  onClassic: () => void;
}) {
  const [selectedId, setSelectedId] = useState<string>(records[0]?.id ?? "");
  const [sourceFilter, setSourceFilter] = useState<string>("all");

  const visible = useMemo(
    () =>
      sourceFilter === "all"
        ? records
        : records.filter((r) => r.source === sourceFilter),
    [records, sourceFilter],
  );

  const selected = visible.find((r) => r.id === selectedId) ?? visible[0] ?? null;
  const diagram = selected
    ? buildStateDiagram(selected.source, selected.monitoringState)
    : [];
  const replayFresh = selected ? isReplayFreshForDraft(selected) : false;
  const proposal = selected
    ? buildCrossSourceImportProposal({
        record: selected,
        targetSystem:
          selected.source === "ops-pipeline"
            ? "enterprise-live-monitor"
            : "ops-pipeline",
        verifiedAssetMappingId: null,
      })
    : null;

  return (
    <section
      className={styles.automationWrap}
      aria-label="Spatial automation governance preview"
    >
      <header className={styles.automationHeader}>
        <div>
          <span className={styles.automationBadge}>
            SPATIAL PREVIEW · {sourceHeading} · SCOPE: {scopeLabel}
          </span>
          <h2 className={styles.automationTitle}>
            Automation Governance & Approval Gates
          </h2>
          <p className={styles.automationSub}>
            Enterprise live monitors (monitor-*), Studio workflows (wf-*), and Operations
            pipelines remain separate sources of truth. Viewing this preview starts no
            monitor and submits no ticket.
          </p>
        </div>
        <div className={styles.automationActions}>
          <select
            aria-label="Filter by automation source"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            className={styles.automationSelect}
          >
            <option value="all">All sources ({records.length})</option>
            <option value="enterprise-live-monitor">Enterprise Live Monitor</option>
            <option value="enterprise-workflow">Enterprise Workflow (wf-*)</option>
            <option value="ops-pipeline">Operations Pipeline</option>
          </select>
          <button
            type="button"
            className={styles.automationSecondaryBtn}
            onClick={onClassic}
          >
            Back to classic view
          </button>
        </div>
      </header>

      {notice && (
        <div role="status" className={styles.automationNotice}>
          {notice}
        </div>
      )}

      {visible.length === 0 ? (
        <p className={styles.automationEmpty}>
          No automation records are loaded in this scope yet.
        </p>
      ) : (
        <div className={styles.automationGrid}>
          <div className={styles.automationList} role="listbox" aria-label="Automation records">
            {visible.map((rec) => {
              const isSelected = rec.id === selected?.id;
              const rowClass = isSelected
                ? [styles.automationRow, styles.automationRowActive].join(" ")
                : styles.automationRow;
              return (
                <button
                  key={rec.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => setSelectedId(rec.id)}
                  className={rowClass}
                >
                  <div className={styles.automationRowTop}>
                    <strong>{rec.name}</strong>
                    <span className={styles.automationPill}>
                      {rec.kind === "recommendation"
                        ? "Recommendation (Not Deployed)"
                        : rec.kind === "deployed-monitor"
                          ? "Deployed Monitor"
                          : "Draft"}
                    </span>
                  </div>
                  <div className={styles.automationMeta}>
                    <span>Machine: {rec.machine}</span>
                    <span>Owner: {rec.owner}</span>
                    <span>Rev {rec.revision}</span>
                  </div>
                  <div className={styles.automationMeta}>
                    <span>{SOURCE_LABELS[rec.source]}</span>
                    <span>State: {rec.monitoringState}</span>
                  </div>
                  {rec.failedPrerequisite && (
                    <div className={styles.automationWarn}>
                      Prerequisite: {rec.failedPrerequisite}
                    </div>
                  )}
                  <div className={styles.automationNext}>Next: {rec.nextAction}</div>
                </button>
              );
            })}
          </div>

          {selected && (
            <aside className={styles.automationInspector} aria-label="Selected automation details">
              <div className={styles.automationInspectorHead}>
                <div>
                  <span className={styles.automationPill}>{SOURCE_LABELS[selected.source]}</span>
                  <h3>{selected.name}</h3>
                  <p className={styles.automationSub}>
                    Scope: {selected.scopeLabel} · ID: <code>{selected.id}</code> · Revision{" "}
                    {selected.revision}
                  </p>
                </div>
                {onOpenClassicGraph ? (
                  <button
                    type="button"
                    className={styles.automationSecondaryBtn}
                    onClick={() => onOpenClassicGraph(selected.id)}
                  >
                    Open native graph editor
                  </button>
                ) : (
                  <Link href={selected.editorHref} className={styles.automationSecondaryBtn}>
                    Open native editor
                  </Link>
                )}
              </div>

              <div className={styles.automationSection}>
                <h4>Native State Machine</h4>
                <ol className={styles.automationSteps}>
                  {diagram.map((step) => (
                    <li
                      key={step.state}
                      className={
                        step.current
                          ? styles.automationStepCurrent
                          : step.reached
                            ? styles.automationStepDone
                            : styles.automationStepPending
                      }
                    >
                      <span>{step.label}</span>
                      {step.note && <small>{step.note}</small>}
                    </li>
                  ))}
                </ol>
              </div>

              <div className={styles.automationSection}>
                <h4>Replay & Review Gate</h4>
                {selected.lastReplay ? (
                  <div className={styles.automationKv}>
                    <p>
                      Replay rev {selected.lastReplay.revision} ·{" "}
                      {selected.lastReplay.passed ? "Passed" : "Failed"} ·{" "}
                      {replayFresh ? "Fresh for current draft" : "Stale (re-run required)"}
                    </p>
                    <p>
                      Samples: {selected.lastReplay.recordedSamples} · Ignored:{" "}
                      {selected.lastReplay.ignoredReadings}
                    </p>
                    {selected.lastReplay.resetReasons.length > 0 && (
                      <p>Resets: {selected.lastReplay.resetReasons.join("; ")}</p>
                    )}
                  </div>
                ) : (
                  <p className={styles.automationSub}>
                    No replay recorded for revision {selected.revision}.
                  </p>
                )}
                {selected.serverReviewError && (
                  <div role="alert" className={styles.automationWarn}>
                    Server review failure: {selected.serverReviewError}
                  </div>
                )}
                <p className={styles.automationSub}>
                  Approval and activation stay separate native mutations in the classic editor
                  with two-person review and revision checks.
                </p>
              </div>

              <div className={styles.automationSection}>
                <h4>Runtime Evidence</h4>
                <p>
                  <strong>Status:</strong> {selected.runtime.status}
                </p>
                <p className={styles.automationSub}>{selected.runtime.explanation}</p>
                <div className={styles.automationMeta}>
                  <span>Active version: {selected.runtime.activeVersion ?? "None"}</span>
                  <span>
                    Last evaluation: {selected.runtime.lastEvaluationAt ?? "Unobserved"}
                  </span>
                  <span>Worker: {selected.runtime.connectedWorker ?? "Not exposed"}</span>
                </div>
              </div>

              {proposal && (
                <div className={styles.automationSection}>
                  <h4>Cross-Source Interoperability (Proposal Only)</h4>
                  <p className={styles.automationSub}>
                    Automated cross-source imports are disabled. Moving from{" "}
                    {selected.source} to {proposal.targetSystem} requires a verified mapping,
                    source revision {proposal.sourceRevision}, and native approval.
                  </p>
                </div>
              )}
            </aside>
          )}
        </div>
      )}
    </section>
  );
}
