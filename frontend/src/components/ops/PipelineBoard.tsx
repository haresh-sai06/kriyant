"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import {
  OpsClientError,
  getOpsPipelineRevision,
  listOpsAnalyses,
  listOpsPipelines,
  type OpsAnalysisSummary,
  type OpsPipelineRevision,
  type OpsPipelineSummary,
} from "@/lib/ops/client";
import { nextUnresolved, pipelineBlocksActivation, pipelineStatusLabel, recordKindLabel } from "@/lib/ops/pipeline";
import { opsGeneration, trackAbort } from "@/lib/ops/scope";
import { EmptyState } from "./EmptyState";
import { ErrorState } from "./ErrorState";
import { usePersona } from "./OpsChrome";
import { SourceBadge } from "./SourceBadge";
import { StatusLabel, type StatusKind } from "./StatusLabel";
import { AutomationSlot } from "@/components/spatial/AutomationSlot";
import { classifyExecutionEvidence, type AutomationRecord, type MonitoringState } from "@/lib/spatial/automation";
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
  const [analyses, setAnalyses] = useState<OpsAnalysisSummary[]>([]);
  const [connection, setConnection] = useState("");
  const [machine, setMachine] = useState("");
  const [status, setStatus] = useState("");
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
    Promise.all([
      listOpsPipelines(persona.subject, controller.signal),
      listOpsAnalyses(persona.subject, controller.signal).catch(() => ({ data: { items: [] as OpsAnalysisSummary[] } })),
    ])
      .then(([result, runs]) => {
        if (generation !== opsGeneration()) return;
        setItems(result.data.items);
        setAnalyses(runs.data.items);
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

  const filtered = items.filter((item) => {
    if (connection && item.connectionId !== connection) return false;
    if (machine && item.assetId !== machine) return false;
    if (status && item.status !== status) return false;
    return true;
  });
  const review = nextUnresolved(filtered);
  const active = filtered.find((item) => item.pipelineId === selected) ?? filtered[0];
  const spatialRecords: AutomationRecord[] = filtered.map((item) => {
    const state = (item.status || "draft") as MonitoringState;
    return {
      id: item.pipelineId,
      name: `${item.assetCode || item.assetId} · ${recordKindLabel(item.recordKind)}`,
      machine: item.assetCode || item.assetId,
      machineId: item.assetId,
      owner: persona.label,
      authorId: persona.subject,
      source: "ops-pipeline",
      scopeId: persona.subject,
      scopeLabel: persona.label,
      revision: item.revision ?? 1,
      draftDigest: `ops-${item.pipelineId}-r${item.revision ?? 1}`,
      kind: state === "active" ? "deployed-monitor" : "draft",
      monitoringState: state,
      lastReplay: null,
      failedPrerequisite: item.status === "blocked" || item.status === "needs_clarification"
        ? pipelineStatusLabel(item.status || "")
        : null,
      nextAction: `Open /ops/pipelines/${item.pipelineId}`,
      approvedBy: null,
      activeVersion: state === "active" ? (item.revision ?? 1) : null,
      runtime: classifyExecutionEvidence({
        id: item.pipelineId,
        source: "ops-pipeline",
        monitoringState: state,
        activeVersion: state === "active" ? (item.revision ?? 1) : null,
      }),
      serverReviewError: null,
      hasGraphEditor: true,
      editorHref: `/ops/pipelines/${item.pipelineId}`,
    };
  });
  return (
    <AutomationSlot
      records={spatialRecords}
      scopeLabel={persona.label}
      sourceHeading="Operations Pipelines (/v1/ops)"
    >
    <div className={styles.board}>
      {error ? <ErrorState title="Could not refresh a proposal">{error}</ErrorState> : null}
      <section className={styles.fleetPanel} aria-label="Analysis jobs">
        <h2>Analysis jobs</h2>
        {analyses.length === 0 ? <p>No analysis job is stored for this line.</p> : (
          <ul>
            {analyses.slice(0, 6).map((run) => (
              <li key={run.analysisId}>
                <StatusLabel kind={STATUS_KIND[run.status] || "offline"}>{pipelineStatusLabel(run.status)}</StatusLabel>
                {" "}
                {recordKindLabel(run.recordKind)}
                {" "}
                <span className={styles.tag}>{Object.entries(run.counts).map(([key, count]) => `${count} ${pipelineStatusLabel(key)}`).join(", ") || "No assets"}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <div className={styles.toolbar}>
        <label className={styles.field}>Connection
          <select value={connection} onChange={(event) => setConnection(event.target.value)}>
            <option value="">All connections</option>
            {[...new Set(items.map((item) => item.connectionId).filter(Boolean))].map((id) => (
              <option key={id} value={id || ""}>{id}</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>Machine
          <select value={machine} onChange={(event) => setMachine(event.target.value)}>
            <option value="">All machines</option>
            {items.map((item) => (
              <option key={item.assetId} value={item.assetId}>{item.assetCode || item.assetId}</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>Status
          <select value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All statuses</option>
            <option value="draft">Draft</option>
            <option value="needs_clarification">Needs clarification</option>
            <option value="blocked">Blocked</option>
            <option value="rejected">Rejected</option>
          </select>
        </label>
        {review ? <Link className={styles.primary} href={`/ops/pipelines/${review.pipelineId}`}>Review next</Link> : <p>No unresolved proposal in this filter.</p>}
      </div>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption id={headingId}>Pipeline proposals. Activation is not available.</caption>
          <thead>
            <tr>
              <th scope="col">Asset</th>
              <th scope="col">Record</th>
              <th scope="col">Status</th>
              <th scope="col">Revision</th>
              <th scope="col">Source</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((item) => {
              const isSelected = item.pipelineId === active?.pipelineId;
              return (
                <tr key={item.pipelineId} aria-selected={isSelected}>
                  <td>
                    <Link href={`/ops/pipelines/${item.pipelineId}`}>{item.assetCode || item.assetId}</Link>
                    <button
                      type="button"
                      className={styles.linkButton}
                      aria-current={isSelected ? "true" : undefined}
                      onClick={() => setSelected(item.pipelineId)}
                    >
                      Show here
                    </button>
                  </td>
                  <td>{recordKindLabel(item.recordKind)}</td>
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
        {filtered.length === 0 ? <p>No proposal matches this filter.</p> : null}
      </div>
      {active ? <section className={styles.inspector} aria-label="Proposal detail">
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
            <p><Link href={`/ops/pipelines/${active.pipelineId}`}>Open editor</Link></p>
          </>
        ) : (
          <p>Loading the stored revision.</p>
        )}
      </section> : null}
    </div>
    </AutomationSlot>
  );
}
