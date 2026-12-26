"use client";

import { useEffect, useId, useState } from "react";
import {
  OpsClientError,
  getOpsPipelineRevision,
  listOpsPipelines,
  type OpsPipelineRevision,
  type OpsPipelineSummary,
} from "@/lib/ops/client";
import { pipelineBlocksActivation, pipelineStatusLabel } from "@/lib/ops/pipeline";
import { opsGeneration, trackAbort } from "@/lib/ops/scope";
import { EmptyState } from "./EmptyState";
import { ErrorState } from "./ErrorState";
import { usePersona } from "./OpsChrome";
import { SourceBadge } from "./SourceBadge";
import { StatusLabel, type StatusKind } from "./StatusLabel";
import styles from "./ops.module.css";

const STATUS_KIND: Record<string, StatusKind> = {
  draft: "info",
  needs_clarification: "attention",
  blocked: "fault",
  failed: "fault",
  waiting_baseline: "offline",
  cancelled: "offline",
  queued: "info",
  running: "info",
};

function messageOf(caught: unknown): string {
  if (caught instanceof OpsClientError) {
    if (caught.code === "aborted") return "";
    if (caught.status === 403) return "You do not have access to these proposals.";
    return caught.message;
  }
  return "Operations request failed.";
}

export function PipelineBoard() {
  const { persona } = usePersona();
  const headingId = useId();
  const [items, setItems] = useState<OpsPipelineSummary[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<OpsPipelineRevision | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const generation = opsGeneration();
    const controller = new AbortController();
    const release = trackAbort(controller);
    setLoading(true);
    setError(null);
    setDenied(false);
    setDetail(null);
    listOpsPipelines(persona.subject, controller.signal)
      .then((result) => {
        if (generation !== opsGeneration()) return;
        setItems(result.data.items);
        setSelected((current) => current && result.data.items.some((item) => item.pipelineId === current) ? current : result.data.items[0]?.pipelineId ?? null);
      })
      .catch((caught: unknown) => {
        if (generation !== opsGeneration()) return;
        const message = messageOf(caught);
        if (!message) return;
        setItems(null);
        setError(message);
        setDenied(caught instanceof OpsClientError && caught.status === 403);
      })
      .finally(() => {
        if (generation === opsGeneration()) setLoading(false);
        release();
      });
    return () => {
      controller.abort();
      release();
    };
  }, [persona.subject]);

  useEffect(() => {
    const item = items?.find((row) => row.pipelineId === selected);
    if (!item || item.revision == null) {
      setDetail(null);
      return;
    }
    const generation = opsGeneration();
    const controller = new AbortController();
    const release = trackAbort(controller);
    getOpsPipelineRevision(persona.subject, item.pipelineId, item.revision, controller.signal)
      .then((result) => {
        if (generation !== opsGeneration()) return;
        setDetail(result.data);
      })
      .catch((caught: unknown) => {
        if (generation !== opsGeneration()) return;
        const message = messageOf(caught);
        if (message) setError(message);
      })
      .finally(release);
    return () => {
      controller.abort();
      release();
    };
  }, [items, persona.subject, selected]);

  if (loading && !items) return <p>Loading proposals.</p>;
  if (denied) {
    return <ErrorState title="Permission denied" denied>{error || "You do not have access to these proposals."}</ErrorState>;
  }
  if (error && !items) return <ErrorState title="Proposals unavailable">{error}</ErrorState>;
  if (!items || items.length === 0) {
    return (
      <EmptyState title="No proposals yet">
        Confirm a source and run analysis. This list stays empty until a draft is stored. Nothing here is activated.
      </EmptyState>
    );
  }

  const active = items.find((item) => item.pipelineId === selected) ?? items[0];
  return (
    <div className={styles.board}>
      {error ? <ErrorState title="Could not refresh a proposal">{error}</ErrorState> : null}
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption id={headingId}>Pipeline proposals. Activation is not available.</caption>
          <thead>
            <tr>
              <th scope="col">Asset</th>
              <th scope="col">Status</th>
              <th scope="col">Revision</th>
              <th scope="col">Source</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const isSelected = item.pipelineId === active.pipelineId;
              return (
                <tr key={item.pipelineId} aria-selected={isSelected}>
                  <td>
                    <button
                      type="button"
                      className={styles.linkButton}
                      aria-current={isSelected ? "true" : undefined}
                      onClick={() => setSelected(item.pipelineId)}
                    >
                      {item.assetCode || item.assetId}
                    </button>
                  </td>
                  <td>
                    <StatusLabel kind={STATUS_KIND[item.status || ""] || "offline"}>
                      {pipelineStatusLabel(item.status || "")}
                    </StatusLabel>
                  </td>
                  <td className={styles.num}>{item.revision ?? "—"}</td>
                  <td>{item.demo ? <SourceBadge kind="simulator" /> : item.sourceIdentity || "Source"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <section className={styles.inspector} aria-label="Proposal detail">
        <h2>{active.assetCode || "Proposal"}</h2>
        <p>{detail?.plannerLabel || active.plannerLabel || "Deterministic planner"}</p>
        {detail?.demo ? <p>Simulator fixture. This proposal does not certify a limit or a failure probability.</p> : null}
        {active.reason ? <p>{active.reason}</p> : null}
        {detail ? (
          <>
            <h3>Steps</h3>
            <ol>
              {detail.nodes.map((node) => (
                <li key={node.id}>
                  <span className={styles.tag}>{node.kind}</span>
                  {node.execution ? ` · ${node.execution}` : ""}
                  {node.limitRef ? ` · limit ${node.limitRef}` : ""}
                </li>
              ))}
            </ol>
            <h3>Why this draft</h3>
            <ul>
              {detail.explanations.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {detail.questions.length > 0 ? (
              <>
                <h3>Questions</h3>
                <ul>
                  {detail.questions.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </>
            ) : null}
            <h3>Next</h3>
            <ul>
              {detail.nextSteps.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            <p>
              {pipelineBlocksActivation(detail.blockedActions)
                ? "Activate, incident, and mock ERP actions are blocked."
                : "Side effects stay unavailable."}
            </p>
            <p className={styles.tag}>
              Revision {detail.revision} · {detail.contentDigest.slice(0, 12)}
            </p>
          </>
        ) : (
          <p>Loading the stored revision.</p>
        )}
      </section>
    </div>
  );
}
