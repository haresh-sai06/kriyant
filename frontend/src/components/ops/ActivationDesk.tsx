"use client";

import { useEffect, useId, useState } from "react";
import { OpsClientError, getOpsActivation, createOpsLimitReview, decideOpsLimitReview, replayOpsRevision, submitOpsRevision, approveOpsRevision, reviewRejectOpsRevision, disableOpsPipeline, rollbackOpsPipeline, type OpsActivation, type OpsReplay } from "@/lib/ops/client";
import { activationHeadline, replayNotice, visibleTimeline } from "@/lib/ops/activation";
import { opsGeneration, trackAbort } from "@/lib/ops/scope";
import { usePersona } from "./OpsChrome";
import { ErrorState } from "./ErrorState";
import styles from "./ops.module.css";

export function ActivationDesk({ pipelineId, revision }: { pipelineId: string; revision: number }) {
  const { persona } = usePersona();
  const formId = useId();
  const [state, setState] = useState<OpsActivation | null>(null);
  const [replay, setReplay] = useState<OpsReplay | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [offline, setOffline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [value, setValue] = useState("");
  const [unit, setUnit] = useState("mm/s");
  const [citation, setCitation] = useState("");
  const [duration, setDuration] = useState("300");
  const [signalId, setSignalId] = useState("");
  const [reason, setReason] = useState("");
  const [confirmDownstream, setConfirmDownstream] = useState(false);
  const [confirmDisable, setConfirmDisable] = useState(false);
  const reviewer = persona.role === "supervisor";
  const curator = reviewer || persona.role === "technician";

  function reload(generation = opsGeneration()) {
    const controller = new AbortController();
    const release = trackAbort(controller);
    setLoading(true);
    setOffline(false);
    setDenied(false);
    getOpsActivation(persona.subject, pipelineId, controller.signal)
      .then((result) => {
        if (generation !== opsGeneration()) return;
        setState(result.data);
        const first = result.data.limitReviews[0];
        if (first && !signalId) setSignalId(first.signalId);
        const target = result.data.compile?.targets?.[0];
        if (target && !signalId) setSignalId(target.signalId);
        if (target) setUnit(target.unit);
      })
      .catch((caught) => {
        if (generation !== opsGeneration()) return;
        if (caught instanceof OpsClientError && caught.code === "aborted") return;
        if (caught instanceof OpsClientError && (caught.status === 403 || caught.status === 401)) {
          setDenied(true);
          return;
        }
        if (caught instanceof OpsClientError && caught.status === 0) {
          setOffline(true);
          return;
        }
        setError(caught instanceof Error ? caught.message : "Activation state failed.");
      })
      .finally(() => {
        release();
        if (generation === opsGeneration()) setLoading(false);
      });
    return () => {
      controller.abort();
      release();
    };
  }

  useEffect(() => {
    return reload();
  }, [persona.subject, pipelineId, revision]);

  async function run<T>(work: () => Promise<T>) {
    setError(null);
    try {
      await work();
      reload();
    } catch (caught) {
      if (caught instanceof OpsClientError && caught.status === 0) setOffline(true);
      else if (caught instanceof OpsClientError && (caught.status === 403 || caught.status === 401)) setDenied(true);
      else setError(caught instanceof Error ? caught.message : "The request failed.");
    }
  }

  const acceptable = Boolean(state?.compile?.acceptable);
  const points = replay?.timeline ?? [];
  const shown = visibleTimeline(points, expanded);

  return (
    <section className={styles.activation} aria-labelledby={formId}>
      <h2 id={formId}>{state ? activationHeadline({ acceptable, demoReference: state.compile?.demoReference, activatedRevision: state.activatedRevision }) : "Replay and approval"}</h2>
      {loading ? <p>Loading activation state.</p> : null}
      {offline ? <ErrorState title="Offline">The activation request did not reach the server. <button type="button" onClick={() => reload()}>Retry</button></ErrorState> : null}
      {denied ? <p>Permission denied for this line.</p> : null}
      {error ? <ErrorState title="Activation notice">{error}</ErrorState> : null}
      {state?.compile?.demoNotice ? <p>{state.compile.demoNotice}</p> : null}
      {state?.compile?.errors?.length ? (
        <ul>
          {state.compile.errors.map((item) => (
            <li key={item.message}>{item.message}</li>
          ))}
        </ul>
      ) : null}
      {state?.compile?.deferred?.length ? (
        <p>{state.compile.deferred.length} advisory steps stay out of this runtime.</p>
      ) : null}

      <form
        className={styles.trace}
        onSubmit={(event) => {
          event.preventDefault();
          if (!curator || !signalId) return;
          void run(() =>
            createOpsLimitReview(persona.subject, {
              signalId,
              value,
              unit,
              citation,
              durationS: Number(duration),
            }),
          );
        }}
      >
        <h3>Limit review</h3>
        <label className={styles.field}>
          Signal
          <input value={signalId} onChange={(event) => setSignalId(event.target.value)} aria-label="Signal" required />
        </label>
        <label className={styles.field}>
          Value
          <input inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} required />
        </label>
        <label className={styles.field}>
          Unit
          <input value={unit} onChange={(event) => setUnit(event.target.value)} required />
        </label>
        <label className={styles.field}>
          Source citation
          <input value={citation} onChange={(event) => setCitation(event.target.value)} minLength={8} required />
        </label>
        <label className={styles.field}>
          Duration in seconds
          <input inputMode="numeric" value={duration} onChange={(event) => setDuration(event.target.value)} required />
        </label>
        <button type="submit" disabled={!curator}>Record limit review</button>
      </form>

      {state?.limitReviews?.map((item) => (
        <p key={item.limitReviewId}>
          {item.demoReference ? "Demo reference. " : ""}
          {item.value} {item.unit} for {item.durationS}s. {item.status}. {item.citation}
          {reviewer && item.status === "pending" ? (
            <button
              type="button"
              onClick={() =>
                void run(() =>
                  decideOpsLimitReview(persona.subject, item.limitReviewId, {
                    decision: "approve",
                    reason: reason || "Reviewed citation",
                  }),
                )
              }
            >
              Approve limit revision
            </button>
          ) : null}
        </p>
      ))}

      <div className={styles.trace}>
        <button
          type="button"
          disabled={!curator}
          onClick={() =>
            void run(async () => {
              const result = await replayOpsRevision(persona.subject, pipelineId, revision, {
                source: "fixture",
                samples: [],
                limitReviewId: state?.limitReviews?.find((item) => item.status === "approved")?.limitReviewId,
              });
              setReplay(result.data);
            })
          }
        >
          Replay draft
        </button>
        {replay ? (
          <>
            <p>{replay.inputLabel}</p>
            <p>
              Window {replay.inputWindow ? `${replay.inputWindow.from} to ${replay.inputWindow.to}` : "empty"}. Excluded {replay.samplesExcludedCount}. Time above threshold {replay.timeAboveThresholdS}s. Resets {replay.resets.length}. Would-open {replay.wouldOpen.length}.
            </p>
            <p>{replayNotice(replay.wouldOpen.length)}</p>
            {replay.comparison?.activeVersionId ? <p>Compared with active version {replay.comparison.activeVersionId}.</p> : <p>{replay.comparison?.reason || "No active version to compare."}</p>}
            <button type="button" aria-expanded={expanded} onClick={() => setExpanded((current) => !current)}>
              {expanded ? "Collapse sample timeline" : "Expand sample timeline"}
            </button>
            <ol className={styles.timeline}>
              {shown.map((point) => (
                <li key={`${point.observedAt}-${point.value}`}>
                  {point.observedAt} {point.value} {point.quality}
                  {point.wouldOpen ? " would open" : ""}
                  {point.reset ? ` reset ${point.reset}` : ""}
                  {point.excluded ? " excluded" : ""}
                </li>
              ))}
            </ol>
          </>
        ) : (
          <p>Replay has not been run for this visit. An empty result would not prove the draft.</p>
        )}
      </div>

      <form
        className={styles.trace}
        onSubmit={(event) => {
          event.preventDefault();
          if (!replay || !state) return;
          void run(() =>
            submitOpsRevision(persona.subject, pipelineId, revision, {
              expectedRevision: state.headRevision || revision,
              replayId: replay.replayId,
              reason,
            }),
          );
        }}
      >
        <label className={styles.field}>
          Review reason
          <input value={reason} onChange={(event) => setReason(event.target.value)} minLength={3} required />
        </label>
        <button type="submit" disabled={!curator || !replay}>Submit for approval</button>
        {reviewer ? (
          <>
            <label className={styles.field}>
              <input type="checkbox" checked={confirmDownstream} onChange={(event) => setConfirmDownstream(event.target.checked)} />
              Confirm downstream mock actions. This can open an incident and enqueue a mock ERP ticket. It does not write to a machine.
            </label>
            <button
              type="button"
              disabled={!replay || !confirmDownstream}
              onClick={() => {
                if (!replay) return;
                const replayId = replay.replayId;
                void run(() =>
                  approveOpsRevision(persona.subject, pipelineId, revision, {
                    expectedRevision: state?.headRevision || revision,
                    expectedCas: state?.activationCas || 0,
                    replayId,
                    reason,
                    confirmDownstream: true,
                  }),
                );
              }}
            >
              Approve revision {revision}
            </button>
            <button
              type="button"
              disabled={!replay}
              onClick={() => {
                if (!replay) return;
                const replayId = replay.replayId;
                void run(() =>
                  reviewRejectOpsRevision(persona.subject, pipelineId, revision, {
                    expectedRevision: state?.headRevision || revision,
                    replayId,
                    reason,
                  }),
                );
              }}
            >
              Reject this review
            </button>
          </>
        ) : null}
      </form>

      {state?.deployment ? (
        <div className={styles.trace}>
          <h3>Deployment trace</h3>
          <p>
            Revision {state.deployment.revision} → version {state.deployment.versionId} → {state.deployment.evaluation?.armed ? "armed" : "not armed"} → {state.deployment.incidents.length} incidents. Watermark {state.deployment.watermarkAt}.
          </p>
          <p>{state.deployment.summary?.mockErp}</p>
          {state.deployment.incidents.map((item) => (
            <p key={item.incidentId}>
              <a href={`/incidents/${item.incidentId}`}>View incident</a> {item.state} {item.openedAt}
            </p>
          ))}
          {reviewer ? (
            <>
              <label className={styles.field}>
                <input type="checkbox" checked={confirmDisable} onChange={(event) => setConfirmDisable(event.target.checked)} />
                Confirm disable. Open incidents stay.
              </label>
              <button
                type="button"
                disabled={!confirmDisable}
                onClick={() =>
                  void run(() => disableOpsPipeline(persona.subject, pipelineId, { expectedCas: state.activationCas, confirm: true }))
                }
              >
                Disable monitoring
              </button>
              <button
                type="button"
                onClick={() =>
                  void run(() =>
                    rollbackOpsPipeline(persona.subject, pipelineId, {
                      expectedCas: state.activationCas,
                      deploymentId: state.deployment!.deploymentId,
                      confirm: true,
                    }),
                  )
                }
              >
                Roll back to this deployment
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
