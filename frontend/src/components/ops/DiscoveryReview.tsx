"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  OpsClientError,
  analyzeOpsFleet,
  confirmOpsDiscovery,
  getOpsDiscovery,
  patchOpsCandidate,
  type OpsDiscovery,
} from "@/lib/ops/client";
import { exampleValues, plantHref, sparklinePath, type ReviewCandidate } from "@/lib/ops/discovery";
import { opsGeneration, trackAbort } from "@/lib/ops/scope";
import styles from "./ops.module.css";

export function DiscoveryReview({
  subject,
  discoveryId,
  canCurate,
  onUpdated,
}: {
  subject: string;
  discoveryId: string;
  canCurate: boolean;
  onUpdated?: () => void;
}) {
  const [document, setDocument] = useState<OpsDiscovery | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [unit, setUnit] = useState("");
  const [reason, setReason] = useState("");
  const [manualKey, setManualKey] = useState("");
  const [manualTag, setManualTag] = useState("");
  const [manualUnit, setManualUnit] = useState("A");
  const [manualCanonical, setManualCanonical] = useState("current");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const generation = opsGeneration();
    const controller = new AbortController();
    const release = trackAbort(controller);
    getOpsDiscovery(subject, discoveryId, controller.signal)
      .then((result) => {
        if (generation !== opsGeneration()) return;
        setDocument(result.data);
        setError(null);
      })
      .catch((caught: unknown) => {
        if (generation !== opsGeneration()) return;
        if (caught instanceof OpsClientError && caught.code === "aborted") return;
        setError(caught instanceof OpsClientError ? caught.message : "Operations request failed.");
      })
      .finally(() => release());
    return () => controller.abort();
  }, [subject, discoveryId, reloadKey]);

  const candidates = document?.devices.flatMap((device) => device.candidates) ?? [];
  const current = candidates.find((item) => item.candidateId === selected) ?? null;

  async function refreshAfter(action: () => Promise<unknown>) {
    setPending(true);
    setError(null);
    try {
      await action();
      setReloadKey((value) => value + 1);
      onUpdated?.();
    } catch (caught) {
      setError(caught instanceof OpsClientError ? caught.message : "Operations request failed.");
    } finally {
      setPending(false);
    }
  }

  function onSelect(candidate: ReviewCandidate) {
    setSelected(candidate.candidateId);
    setUnit(candidate.declaredUnit ?? "");
    setReason("");
  }

  return (
    <section className={styles.stack} aria-labelledby="review-heading">
      <h2 id="review-heading">Review mappings</h2>
      <p className={styles.note}>
        Dictionary {document?.dictionaryVersion ?? "…"}. Demo source: {document?.identity ?? "unknown"}. Only checked exact mappings become live. Suggested topology stays unreviewed.
      </p>
      {error && <p role="alert">{error}</p>}
      {!document && !error && <p className={styles.note}>Loading stored discovery.</p>}
      {document && (
        <div className={styles.review}>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">Include</th>
                  <th scope="col">Device</th>
                  <th scope="col">Suggested class</th>
                  <th scope="col">Mapped tags</th>
                  <th scope="col">Evidence</th>
                  <th scope="col">Unresolved issues</th>
                </tr>
              </thead>
              <tbody>
                {document.devices.map((device) => {
                  const lead = device.candidates[0];
                  return (
                    <tr key={device.deviceKey}>
                      <td>
                        {lead && (
                          <input
                            type="checkbox"
                            aria-label={`Include ${device.displayLabel}`}
                            checked={lead.include}
                            disabled={!canCurate || pending || lead.mappingState === "confirmed"}
                            onChange={(event) => {
                              void refreshAfter(() =>
                                patchOpsCandidate(subject, lead.candidateId, {
                                  expectedRevision: lead.revision,
                                  include: event.target.checked,
                                }),
                              );
                            }}
                          />
                        )}
                      </td>
                      <td>
                        <button type="button" onClick={() => lead && onSelect(lead)}>
                          {device.displayLabel} <span className={styles.time}>{device.deviceKey}</span>
                        </button>
                        <ul>
                          {device.candidates.map((candidate) => (
                            <li key={candidate.candidateId}>
                              <button type="button" onClick={() => onSelect(candidate)}>
                                {candidate.tagKey} · {candidate.band}
                              </button>
                            </li>
                          ))}
                        </ul>
                      </td>
                      <td>{device.suggestedClass ?? "Unresolved"}</td>
                      <td>{device.mappedTags.length ? device.mappedTags.join(", ") : "None confirmed"}</td>
                      <td>{document.demo ? "Simulator preview" : "Declared"}</td>
                      <td>{device.unresolvedIssues.length ? device.unresolvedIssues.join(", ") : "None"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <aside className={styles.panel} aria-live="polite">
            {!current && <p>Select a tag to correct the mapping.</p>}
            {current && (
              <>
                <h3>
                  {current.rawPath} → {current.canonical ?? "unresolved"}
                </h3>
                <p>{current.reason}</p>
                {current.question && <p>{current.question}</p>}
                <svg className={styles.spark} viewBox="0 0 120 28" role="img" aria-label="Preview sparkline">
                  <path d={sparklinePath(exampleValues(current))} fill="none" stroke="currentColor" strokeWidth="1.5" />
                </svg>
                <p className={styles.note}>
                  Declared {current.declaredUnit ?? "missing"} · canonical {current.canonicalUnit ?? "unset"} · {current.examples.length} preview points
                </p>
                <label className={styles.field} htmlFor="unit-correction">
                  Unit correction
                  <input id="unit-correction" value={unit} onChange={(event) => setUnit(event.target.value)} maxLength={32} />
                </label>
                <button
                  type="button"
                  className={styles.secondaryBtn}
                  disabled={!canCurate || pending || !unit.trim()}
                  onClick={() =>
                    void refreshAfter(() =>
                      patchOpsCandidate(subject, current.candidateId, { expectedRevision: current.revision, declaredUnit: unit.trim() }),
                    )
                  }
                >
                  Save unit
                </button>
                <label className={styles.field} htmlFor="ignore-reason">
                  Ignore reason
                  <input id="ignore-reason" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={240} />
                </label>
                <button
                  type="button"
                  disabled={!canCurate || pending || !reason.trim()}
                  onClick={() =>
                    void refreshAfter(() =>
                      patchOpsCandidate(subject, current.candidateId, { expectedRevision: current.revision, ignoreReason: reason.trim() }),
                    )
                  }
                >
                  Ignore with reason
                </button>
              </>
            )}
          </aside>
        </div>
      )}
      <fieldset className={styles.stack}>
        <legend>Manual device</legend>
        <label className={styles.field} htmlFor="manual-key">
          Device key
          <input id="manual-key" value={manualKey} onChange={(event) => setManualKey(event.target.value)} />
        </label>
        <label className={styles.field} htmlFor="manual-tag">
          Tag
          <input id="manual-tag" value={manualTag} onChange={(event) => setManualTag(event.target.value)} />
        </label>
        <label className={styles.field} htmlFor="manual-unit">
          Unit
          <input id="manual-unit" value={manualUnit} onChange={(event) => setManualUnit(event.target.value)} />
        </label>
        <label className={styles.field} htmlFor="manual-canonical">
          Canonical metric
          <input id="manual-canonical" value={manualCanonical} onChange={(event) => setManualCanonical(event.target.value)} />
        </label>
      </fieldset>
      <div className={styles.row}>
        <button
          type="button"
          className={styles.primary}
          disabled={!canCurate || pending || !document}
          onClick={() =>
            void refreshAfter(() =>
              confirmOpsDiscovery(subject, discoveryId, {
                confirmExact: true,
                manualDevices:
                  manualKey.trim() && manualTag.trim()
                    ? [
                        {
                          deviceKey: manualKey.trim(),
                          label: manualKey.trim(),
                          machineClass: "manual",
                          tags: [{ tagKey: manualTag.trim(), unit: manualUnit.trim(), canonical: manualCanonical.trim() }],
                        },
                      ]
                    : [],
              }),
            )
          }
        >
          Confirm exact matches
        </button>
        <button
          type="button"
          disabled={!canCurate || pending || !document}
          onClick={() => void refreshAfter(() => confirmOpsDiscovery(subject, discoveryId, { productionConnectionConfirmed: true }))}
        >
          Confirm production connection
        </button>
        <button type="button" disabled={!canCurate || pending} onClick={() => void refreshAfter(() => analyzeOpsFleet(subject))}>
          Analyze machines
        </button>
      </div>
      {document && <Completion document={document} discoveryId={discoveryId} />}
    </section>
  );
}

function Completion({ document, discoveryId }: { document: OpsDiscovery; discoveryId: string }) {
  const report = document.report;
  const items = [
    ["streaming", "Streaming", report.streaming],
    ["awaiting", "Awaiting data", report.awaitingData],
    ["mapping", "Needs mapping", report.needsMapping],
    ["analysis", "Analysis queued", report.analysisQueued],
  ] as const;
  return (
    <section className={styles.card} aria-labelledby="complete-heading">
      <h2 id="complete-heading">Completion</h2>
      <p>
        {report.profiles} machine profiles. Production connection {report.productionConnectionConfirmed ? "confirmed" : "not confirmed"}. Topology suggestion{" "}
        {document.suggestedTopology?.reviewed ? "reviewed" : "not reviewed"}.
      </p>
      <div className={styles.counts}>
        {items.map(([bucket, label, count]) => (
          <Link key={bucket} href={plantHref(discoveryId, bucket)}>
            {label}: {count}
          </Link>
        ))}
      </div>
    </section>
  );
}
