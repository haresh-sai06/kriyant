"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import {
  OpsClientError,
  getOpsPipeline,
  getOpsPipelineRevision,
  postOpsRevision,
  rejectOpsRevision,
  type OpsPipelineRevision,
} from "@/lib/ops/client";
import {
  addStepAfter,
  blockLibrary,
  clampZoom,
  connectNodes,
  disconnectNodes,
  fitScale,
  graphsEqual,
  layoutFlow,
  moveEarlier,
  patchNode,
  pipelineStatusLabel,
  recordKindLabel,
  removeNode,
  supportFor,
  technicianSummary,
  type FlowGraph,
} from "@/lib/ops/pipeline";
import { opsGeneration, trackAbort } from "@/lib/ops/scope";
import { ActivationDesk } from "./ActivationDesk";
import { ConfirmDialog } from "./ConfirmDialog";
import { EmptyState } from "./EmptyState";
import { ErrorState } from "./ErrorState";
import { usePersona } from "./OpsChrome";
import { SourceBadge } from "./SourceBadge";
import { StatusLabel, type StatusKind } from "./StatusLabel";
import styles from "./ops.module.css";
import { RuleSentenceSlot } from "@/components/spatial/RuleSentenceSlot";
import type { SimpleOpsGraph } from "@/lib/spatial/ruleSentence";

const STATUS_KIND: Record<string, StatusKind> = {
  draft: "info",
  needs_clarification: "attention",
  blocked: "fault",
  rejected: "fault",
};

function graphOf(detail: OpsPipelineRevision): FlowGraph {
  return { nodes: detail.nodes.map((node) => ({ ...node })), edges: (detail.edges ?? []).map((edge) => ({ ...edge })) };
}

export function PipelineEditor({ pipelineId }: { pipelineId: string }) {
  const { persona } = usePersona();
  const readOnly = persona.role === "operator";
  const libraryId = useId();
  const [indexRev, setIndexRev] = useState<number | null>(null);
  const [revisions, setRevisions] = useState<{ revision: number; status: string }[]>([]);
  const [assetCode, setAssetCode] = useState("");
  const [detail, setDetail] = useState<OpsPipelineRevision | null>(null);
  const [draft, setDraft] = useState<FlowGraph | null>(null);
  const [saved, setSaved] = useState<FlowGraph | null>(null);
  const [past, setPast] = useState<FlowGraph[]>([]);
  const [future, setFuture] = useState<FlowGraph[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [connectFrom, setConnectFrom] = useState("");
  const [zoom, setZoom] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const [stale, setStale] = useState<number | null>(null);
  const [compareWith, setCompareWith] = useState<number | "">("");
  const [pendingDelete, setPendingDelete] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [panelOpen, setPanelOpen] = useState(true);
  const [saving, setSaving] = useState(false);

  function load(revision: number | null, generation = opsGeneration()) {
    const controller = new AbortController();
    const release = trackAbort(controller);
    setLoading(true);
    setError(null);
    setDenied(false);
    setOffline(false);
    getOpsPipeline(persona.subject, pipelineId, controller.signal)
      .then(async (index) => {
        if (generation !== opsGeneration()) return;
        setAssetCode(index.data.assetCode || index.data.assetId);
        setRevisions(index.data.revisions);
        const target = revision ?? index.data.headRevision;
        setIndexRev(target);
        if (!target) {
          setDetail(null);
          setDraft(null);
          return;
        }
        const body = await getOpsPipelineRevision(
          persona.subject,
          pipelineId,
          target,
          controller.signal,
          compareWith === "" ? undefined : compareWith,
        );
        if (generation !== opsGeneration()) return;
        const graph = graphOf(body.data);
        setDetail(body.data);
        setDraft(graph);
        setSaved(graph);
        setPast([]);
        setFuture([]);
        setStale(null);
      })
      .catch((caught: unknown) => {
        if (generation !== opsGeneration()) return;
        if (caught instanceof OpsClientError && caught.code === "aborted") return;
        if (caught instanceof OpsClientError && (caught.code === "network" || caught.status === 0)) {
          setOffline(true);
          setError("The operations service is offline.");
          return;
        }
        if (caught instanceof OpsClientError && caught.status === 403) {
          setDenied(true);
          setError("You do not have access to this pipeline.");
          return;
        }
        setError(caught instanceof OpsClientError ? caught.message : "Operations request failed.");
      })
      .finally(() => {
        if (generation === opsGeneration()) setLoading(false);
        release();
      });
    return () => {
      controller.abort();
      release();
    };
  }

  useEffect(() => load(null), [persona.subject, pipelineId]);

  const dirty = draft && saved ? !graphsEqual(draft, saved) : false;
  useEffect(() => {
    if (!dirty) return;
    const onLeave = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [dirty]);

  function edit(next: FlowGraph) {
    if (!draft || readOnly) return;
    setPast((items) => [...items.slice(-49), draft]);
    setFuture([]);
    setDraft(next);
  }

  function undo() {
    if (!draft || past.length === 0) return;
    const previous = past[past.length - 1];
    setPast((items) => items.slice(0, -1));
    setFuture((items) => [draft, ...items]);
    setDraft(previous);
  }

  function redo() {
    if (!draft || future.length === 0) return;
    const [next, ...rest] = future;
    setPast((items) => [...items, draft]);
    setFuture(rest);
    setDraft(next);
  }

  async function save(reapply: boolean) {
    if (!draft || !detail || readOnly || detail.headRevision == null) return;
    setSaving(true);
    setError(null);
    try {
      const result = await postOpsRevision(persona.subject, pipelineId, {
        expectedRevision: stale && reapply ? detail.headRevision : detail.headRevision,
        baseRevision: detail.revision,
        nodes: draft.nodes,
        edges: draft.edges,
        reapply,
      });
      const graph = graphOf(result.data);
      setDetail(result.data);
      setDraft(graph);
      setSaved(graph);
      setIndexRev(result.data.revision);
      setStale(null);
      setRevisions((items) => [...items, { revision: result.data.revision, status: result.data.status }]);
    } catch (caught: unknown) {
      if (caught instanceof OpsClientError && caught.status === 409) {
        setStale(caught.details?.headRevision ?? null);
        setError(caught.message);
      } else if (caught instanceof OpsClientError && caught.status === 422) {
        const field = caught.details?.fieldErrors?.[0];
        setError(field?.message || caught.message);
        if (field?.nodeId) setSelected(field.nodeId);
      } else if (caught instanceof OpsClientError && caught.status === 403) {
        setDenied(true);
        setError("You do not have access to edit this pipeline.");
      } else if (caught instanceof OpsClientError && caught.status === 0) {
        setOffline(true);
        setError("The operations service is offline.");
      } else {
        setError(caught instanceof Error ? caught.message : "Save failed.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function reject() {
    if (!detail || readOnly || detail.headRevision == null || rejectReason.trim().length < 3) return;
    setSaving(true);
    try {
      const result = await rejectOpsRevision(persona.subject, pipelineId, detail.revision, {
        expectedRevision: detail.headRevision,
        reason: rejectReason.trim(),
      });
      setDetail(result.data);
      const graph = graphOf(result.data);
      setDraft(graph);
      setSaved(graph);
      setIndexRev(result.data.revision);
      setRejectReason("");
    } catch (caught: unknown) {
      setError(caught instanceof OpsClientError ? caught.message : "Reject failed.");
    } finally {
      setSaving(false);
    }
  }

  if (loading && !detail) return <p>Loading the pipeline.</p>;
  if (denied) return <ErrorState title="Permission denied" denied>{error || "You do not have access to this pipeline."}</ErrorState>;
  if (offline && !detail) return <ErrorState title="Offline">{error || "The operations service is offline."}</ErrorState>;
  if (error && !detail) return <ErrorState title="Pipeline unavailable">{error}</ErrorState>;
  if (!detail || !draft) {
    return <EmptyState title="No revision stored">Analysis has not stored a draft for this pipeline.</EmptyState>;
  }

  const laid = layoutFlow(draft);
  const scale = zoom === 1 ? fitScale(laid.width, laid.height, 720, 480) : clampZoom(zoom);
  const selectedNode = draft.nodes.find((node) => node.id === selected) ?? null;
  const summary = technicianSummary(draft);
  const preview = detail.executionPreview ?? draft.nodes.map((node) => ({ nodeId: node.id, ...supportFor(node.kind) }));
  const fieldError = (detail.fieldErrors ?? []).find((item) => item.nodeId === selectedNode?.id);

  const primaryInput = detail.inputs?.[0];
  return (
    <RuleSentenceSlot
      graph={draft as unknown as SimpleOpsGraph}
      context={{
        assetLabel: assetCode || detail.assetId || pipelineId,
        signalLabel: primaryInput?.metric || primaryInput?.signalId || "signal",
        boundUnit: primaryInput?.unit || "",
        source: "ops-pipeline",
        approvalStatus: detail.status,
        revision: detail.revision,
        readOnly,
      }}
      dirty={saved ? !graphsEqual(draft, saved) : false}
      onApplyGraph={(next) => edit(next as unknown as FlowGraph)}
    >
    <div className={styles.studio}>
      <nav className={styles.crumbRow} aria-label="Pipeline">
        <Link href="/ops/pipelines">Pipelines</Link>
        <span aria-hidden="true"> / </span>
        <span>{assetCode}</span>
        <label className={styles.field}>Revision
          <select
            value={indexRev ?? detail.revision}
            onChange={(event) => {
              if (dirty && !window.confirm("Leave this draft? Unsaved changes stay in this tab until you reload.")) return;
              load(Number(event.target.value));
            }}
          >
            {revisions.map((row) => (
              <option key={row.revision} value={row.revision}>
                {row.revision} · {pipelineStatusLabel(row.status)}
              </option>
            ))}
          </select>
        </label>
        <StatusLabel kind={STATUS_KIND[detail.status] || "offline"}>{pipelineStatusLabel(detail.status)}</StatusLabel>
        <span>{recordKindLabel(detail.recordKind)}</span>
        {detail.demo ? <SourceBadge kind="simulator" /> : null}
        {dirty ? <span>Unsaved changes</span> : <span>Saved revision {detail.revision}</span>}
      </nav>

      {error ? <ErrorState title="Editor notice">{error}</ErrorState> : null}
      {stale != null ? (
        <div className={styles.staleOverlay}>
          <p>Revision {stale} is now the head. Refresh it, or reapply your edits where the steps do not overlap.</p>
          <button type="button" onClick={() => load(stale)}>Refresh stale revision</button>
          <button type="button" disabled={readOnly || saving} onClick={() => save(true)}>Reapply onto head</button>
        </div>
      ) : null}
      {readOnly ? <p>Operator access is read only. Drafts are not changed from this account.</p> : null}
      {detail ? <ActivationDesk pipelineId={pipelineId} revision={detail.revision} /> : null}

      <div className={styles.library} aria-labelledby={libraryId}>
        <h2 id={libraryId}>Steps</h2>
        <ul>
          {blockLibrary().map((kind) => (
            <li key={kind}>
              <button
                type="button"
                disabled={readOnly}
                draggable={!readOnly}
                onDragStart={(event) => event.dataTransfer.setData("text/plain", kind)}
                onClick={() => edit(addStepAfter(draft, selected, kind))}
              >
                {kind}
              </button>
            </li>
          ))}
        </ul>
      </div>

      <div className={styles.canvasColumn}>
        <div className={styles.toolbar}>
          <button type="button" disabled={readOnly || !selected} onClick={() => selected && edit(addStepAfter(draft, selected, "quality_gate"))}>Add step after</button>
          <button type="button" disabled={past.length === 0} onClick={undo}>Undo</button>
          <button type="button" disabled={future.length === 0} onClick={redo}>Redo</button>
          <button type="button" onClick={() => setZoom(1)}>Fit</button>
          <button type="button" onClick={() => setZoom((value) => clampZoom(value + 0.1))}>Zoom in</button>
          <button type="button" onClick={() => setZoom((value) => clampZoom(value - 0.1))}>Zoom out</button>
          <button type="button" disabled={readOnly || !selected} onClick={() => setPendingDelete(true)}>Delete step</button>
          <button type="button" disabled={readOnly || saving || !dirty} onClick={() => save(false)}>Save draft</button>
        </div>
        <div
          className={styles.viewport}
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => {
            const kind = event.dataTransfer.getData("text/plain");
            if (kind) edit(addStepAfter(draft, selected, kind));
          }}
        >
          <div className={styles.plane} style={{ width: laid.width * scale, height: laid.height * scale, transform: `scale(${scale})` }}>
            <svg className={styles.edgeLayer} width={laid.width} height={laid.height} aria-hidden="true">
              {laid.edges.map((edge) => (
                <polyline key={`${edge.from}-${edge.to}`} points={edge.points} fill="none" stroke="currentColor" strokeWidth="1.5" />
              ))}
            </svg>
            {laid.nodes.map((node) => {
              const source = draft.nodes.find((item) => item.id === node.id);
              return (
                <button
                  key={node.id}
                  type="button"
                  className={node.id === selected ? `${styles.graphNode} ${styles.graphNodeOn}` : styles.graphNode}
                  style={{ left: node.x, top: node.y, width: node.width, minHeight: node.height }}
                  onClick={() => setSelected(node.id)}
                >
                  <span className={styles.tag}>{source?.kind}</span>
                  <span>{node.id}</span>
                  <span>{supportFor(source?.kind || "").support}</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className={styles.listFallback}>
          <h2>Ordered steps</h2>
          <ol>
            {draft.nodes.map((node, index) => (
              <li key={node.id}>
                <button type="button" onClick={() => setSelected(node.id)} aria-current={node.id === selected ? "true" : undefined}>
                  {index + 1}. {node.kind} {node.id}
                </button>
                <button type="button" disabled={readOnly || index === 0} onClick={() => edit(moveEarlier(draft, node.id))}>Move earlier</button>
                <button type="button" disabled={readOnly} onClick={() => selected && edit(connectNodes(draft, node.id, selected))}>Connect to selection</button>
              </li>
            ))}
          </ol>
        </div>
      </div>

      <aside className={styles.stepConfig} aria-label="Selected step">
        {selectedNode ? (
          <>
            <h2>{selectedNode.kind}</h2>
            <p>{supportFor(selectedNode.kind).reason}</p>
            <h3>Why this step?</h3>
            <p>{summary}</p>
            <dl className={styles.facts}>
              <dt>Input signal</dt>
              <dd>{selectedNode.signalId || selectedNode.input || "Uses the connected step"}</dd>
              <dt>Unit</dt>
              <dd>{selectedNode.unit || "From the connected signal"}</dd>
              <dt>Expected output</dt>
              <dd>{supportFor(selectedNode.kind).support}</dd>
              <dt>Data coverage</dt>
              <dd>{detail.observation ? "Stored with the proposal evidence." : "No observation report on this revision."}</dd>
            </dl>
            {fieldError ? <p>{fieldError.message}</p> : null}
            {selectedNode.kind === "sustained_above" ? (
              <label className={styles.field}>Duration seconds
                <input
                  inputMode="numeric"
                  disabled={readOnly}
                  value={selectedNode.durationS ?? ""}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (Number.isInteger(value)) edit(patchNode(draft, selectedNode.id, { durationS: value }));
                  }}
                />
              </label>
            ) : null}
            {selectedNode.kind === "linear_trend" ? (
              <label className={styles.field}>Window seconds
                <input
                  inputMode="numeric"
                  disabled={readOnly}
                  value={selectedNode.windowS ?? ""}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    if (Number.isInteger(value)) edit(patchNode(draft, selectedNode.id, { windowS: value }));
                  }}
                />
              </label>
            ) : null}
            {selectedNode.kind === "advisory" ? (
              <label className={styles.field}>Note
                <input disabled={readOnly} value={selectedNode.text ?? ""} onChange={(event) => edit(patchNode(draft, selectedNode.id, { text: event.target.value }))} />
              </label>
            ) : null}
            <label className={styles.field}>Connect from
              <select value={connectFrom} onChange={(event) => setConnectFrom(event.target.value)}>
                <option value="">Choose a step</option>
                {draft.nodes.filter((node) => node.id !== selectedNode.id).map((node) => (
                  <option key={node.id} value={node.id}>{node.id}</option>
                ))}
              </select>
            </label>
            <button type="button" disabled={readOnly || !connectFrom} onClick={() => edit(connectNodes(draft, connectFrom, selectedNode.id))}>Connect</button>
            <ul>
              {draft.edges.filter((edge) => edge.to === selectedNode.id || edge.from === selectedNode.id).map((edge) => (
                <li key={`${edge.from}-${edge.to}`}>
                  {edge.from} → {edge.to}
                  <button type="button" disabled={readOnly} onClick={() => edit(disconnectNodes(draft, edge.from, edge.to))}>Disconnect</button>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p>Select a step to see why it is here, its signal, and whether the worker can run it.</p>
        )}
        <h3>Evidence</h3>
        <ul>
          {(detail.inputs ?? []).map((input) => (
            <li key={input.signalId}>{input.metric || "signal"} {input.unit || ""} {input.signalId}</li>
          ))}
        </ul>
        {(detail.explanations ?? []).slice(0, 4).map((line) => <p key={line}>{line}</p>)}
      </aside>

      <section className={styles.validatePanel}>
        <button type="button" aria-expanded={panelOpen} onClick={() => setPanelOpen((open) => !open)}>
          {panelOpen ? "Hide validation" : "Show validation"}
        </button>
        {panelOpen ? (
          <>
            <p>{summary}</p>
            <p>Deployable: no. Saving a draft does not change active monitoring.</p>
            <h3>Execution preview</h3>
            <ul>
              {preview.map((step) => {
                const kind = "kind" in step ? String(step.kind) : draft.nodes.find((node) => node.id === step.nodeId)?.kind;
                return (
                  <li key={step.nodeId}>
                    <span className={styles.tag}>{kind}</span> {step.support}. Runs: no. {step.reason}
                  </li>
                );
              })}
            </ul>
            {(detail.fieldErrors ?? []).length > 0 ? (
              <ul>
                {detail.fieldErrors?.map((item, index) => (
                  <li key={`${item.nodeId}-${index}`}>{item.nodeId ? `${item.nodeId}: ` : ""}{item.message}</li>
                ))}
              </ul>
            ) : <p>No stored field error on this revision.</p>}
            <label className={styles.field}>Compare with revision
              <select value={compareWith} onChange={(event) => setCompareWith(event.target.value === "" ? "" : Number(event.target.value))}>
                <option value="">None</option>
                {revisions.filter((row) => row.revision !== detail.revision).map((row) => (
                  <option key={row.revision} value={row.revision}>{row.revision}</option>
                ))}
              </select>
            </label>
            <button type="button" disabled={compareWith === ""} onClick={() => load(detail.revision)}>Compare changed fields</button>
            {(detail.compare ?? []).length > 0 ? (
              <ul>
                {detail.compare?.map((item, index) => (
                  <li key={index}>{item.nodeId || item.field} {item.field} {item.change || ""}</li>
                ))}
              </ul>
            ) : null}
            <label className={styles.field}>Reject reason
              <input value={rejectReason} disabled={readOnly} onChange={(event) => setRejectReason(event.target.value)} />
            </label>
            <button type="button" disabled={readOnly || saving || rejectReason.trim().length < 3} onClick={reject}>Reject revision</button>
            <button
              type="button"
              disabled={readOnly || saving}
              onClick={() => detail.headRevision != null && postOpsRevision(persona.subject, pipelineId, {
                expectedRevision: detail.headRevision,
                baseRevision: detail.revision,
                nodes: draft.nodes,
                edges: draft.edges,
                duplicate: true,
              }).then((result) => {
                setDetail(result.data);
                setIndexRev(result.data.revision);
              }).catch((caught: unknown) => setError(caught instanceof Error ? caught.message : "Duplicate failed."))}
            >
              Duplicate as draft
            </button>
          </>
        ) : null}
      </section>
      <ConfirmDialog
        open={pendingDelete}
        title="Delete this step?"
        body="The step leaves this unsaved draft. The stored revision stays until you save."
        confirmLabel="Delete step"
        onCancel={() => setPendingDelete(false)}
        onConfirm={() => {
          if (selected) edit(removeNode(draft, selected));
          setSelected(null);
          setPendingDelete(false);
        }}
      />
    </div>
    </RuleSentenceSlot>
  );
}
