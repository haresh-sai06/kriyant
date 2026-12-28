"use client";

import Link from "next/link";
import { FormEvent, useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ConfirmDialog } from "@/components/ops/ConfirmDialog";
import { ackBadge, ownerBadge, ticketBadge, usePersona } from "@/components/ops/OpsChrome";
import { TelemetryChart } from "@/components/ops/TelemetryChart";
import { TimeLabel } from "@/components/ops/TimeLabel";
import { API_BASE_URL } from "@/lib/api";
import { LANGUAGE_LABELS } from "@/lib/languages";
import { liveGet, livePost, postAdvisoryFeedback } from "@/lib/ops/client";
import { plantZone } from "@/lib/ops/machine";
import {
  STATUS_UNKNOWN,
  demoIncidents,
  filtersToQuery,
  isStatusUnknown,
  parseFilters,
  permittedActions,
  queueHref,
  seriesFromFacts,
  thresholdNumber,
  visibleIds,
  type LoadedIncident,
} from "@/lib/ops/triage";
import {
  mocksForced,
  ownerLabel,
  speakAlert,
  stopSpeech,
  type IncidentDetail,
  type RunTrace,
} from "@/lib/v1Api";
import styles from "./ops.module.css";

const ASSIGNEES = [
  { subject: "ravi", label: "Ravi (technician)" },
  { subject: "shift-lead-a", label: "Shift Lead A" },
  { subject: "shift-lead-b", label: "Shift Lead B" },
  { subject: "meena", label: "Meena (operator)" },
];

export function IncidentDesk({ id }: { id: string }) {
  const { persona } = usePersona();
  const search = useSearchParams();
  const filters = parseFilters(new URLSearchParams(search.toString()));
  const back = queueHref(filters);
  const [demo, setDemo] = useState(false);
  const [bundle, setBundle] = useState<LoadedIncident | null>(null);
  const [predictions, setPredictions] = useState<{ predictionId: string; reasonText: string; kind: string }[]>([]);
  const [error, setError] = useState("");
  const [unknown, setUnknown] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [ownerId, setOwnerId] = useState("ravi");
  const [findings, setFindings] = useState("");
  const [explanation, setExplanation] = useState("");
  const [confirm, setConfirm] = useState<null | "assign" | "close">(null);
  const [keys, setKeys] = useState({ ack: "", assign: "", close: "" });
  const [voiceNote, setVoiceNote] = useState("");
  const [speechLanguage, setSpeechLanguage] = useState("ta-IN");
  const [rating, setRating] = useState<"useful" | "incorrect" | "unclear">("useful");
  const [findingRef, setFindingRef] = useState("");
  const [feedbackNote, setFeedbackNote] = useState("");
  const alertRef = useRef<HTMLParagraphElement>(null);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const formId = useId();
  const zone = plantZone("IN-SOUTH");

  useEffect(() => {
    setDemo(mocksForced() || window.sessionStorage.getItem("ops-demo-fixture") === "1");
  }, []);

  useEffect(() => {
    let stop = false;
    async function load() {
      if (demo) {
        const row = demoIncidents().find((item) => item.incidentId === id) || null;
        if (!stop) {
          setBundle(row ? { incident: row, run: null } : null);
          setPredictions([]);
          setError(row ? "" : "This demo fixture id is not in the fixture set.");
          setUnknown(false);
        }
        return;
      }
      if (!visibleIds("live", [id]).length) {
        setError("This id belongs to the demo fixture. Turn on demo fixture mode to open it.");
        setBundle(null);
        return;
      }
      const signal = AbortSignal.timeout(12000);
      try {
        const detail = await liveGet<IncidentDetail>(persona.subject, `/v1/incidents/${encodeURIComponent(id)}`, signal);
        let run: RunTrace | null = null;
        if (detail.data.runId) {
          try {
            const trace = await liveGet<RunTrace>(persona.subject, `/v1/runs/${encodeURIComponent(detail.data.runId)}`, signal);
            run = trace.data;
          } catch {
            run = null;
          }
        }
        let advisory: { predictionId: string; reasonText: string; kind: string }[] = [];
        if (detail.data.assetId && !detail.data.assetId.startsWith("demo-fixture-")) {
          try {
            const body = await liveGet<{ live?: { predictionId: string; reasonText: string; kind: string }[] }>(
              persona.subject,
              `/v1/ops/assets/${encodeURIComponent(detail.data.assetId)}/predictions`,
              signal,
            );
            advisory = body.data.live || [];
          } catch {
            advisory = [];
          }
        }
        if (stop) return;
        setBundle({ incident: detail.data, run });
        setPredictions(advisory);
        setError("");
        setUnknown(false);
      } catch (err) {
        if (stop) return;
        setBundle(null);
        if (isStatusUnknown(err)) {
          setUnknown(true);
          setError(STATUS_UNKNOWN);
        } else {
          setUnknown(false);
          setError(err instanceof Error ? err.message : "Could not load this incident.");
        }
      }
    }
    void load();
    return () => {
      stop = true;
    };
  }, [demo, id, persona.subject]);

  useEffect(() => {
    if (error) alertRef.current?.focus();
    else if (notice) noticeRef.current?.focus();
  }, [error, notice]);

  const incident = bundle?.incident ?? null;
  const run = bundle?.run ?? null;
  const actions = permittedActions(persona.role, incident?.state || "closed", Boolean(incident?.alertId || incident?.alerts?.[0]));
  const facts = incident?.sections.observedFacts ?? incident?.observedFacts ?? [];
  const evidence = incident?.sections.historicalEvidence ?? incident?.evidence;
  const alerts = incident?.sections.alerts ?? incident?.alerts ?? [];
  const primary = alerts[alerts.length - 1];
  const ticket = incident?.sections.erpTicket;
  const findingsText = incident?.sections.technicianFindings;
  const points = seriesFromFacts(facts);
  const threshold = thresholdNumber(facts.find((row) => row.threshold)?.threshold);

  function keyFor(action: "ack" | "assign" | "close") {
    const current = keys[action];
    if (current) return current;
    const next = crypto.randomUUID();
    setKeys((prev) => ({ ...prev, [action]: next }));
    return next;
  }

  async function reload() {
    const signal = AbortSignal.timeout(12000);
    const detail = await liveGet<IncidentDetail>(persona.subject, `/v1/incidents/${encodeURIComponent(id)}`, signal);
    setBundle((prev) => ({ incident: detail.data, run: prev?.run ?? null }));
    setUnknown(false);
  }

  async function mutate(action: "ack" | "assign" | "close", path: string, body: unknown) {
    setBusy(action);
    setNotice("");
    setError("");
    const idempotencyKey = keyFor(action);
    try {
      if (unknown) await reload();
      if (demo) {
        setNotice("Demo fixture mode recorded this action in the browser only. It did not call the API.");
        return;
      }
      await livePost(persona.subject, path, body, idempotencyKey, AbortSignal.timeout(12000));
      await reload();
      setKeys((prev) => ({ ...prev, [action]: "" }));
      setNotice(action === "ack" ? "Receipt recorded. The incident was not closed." : action === "assign" ? "Owner updated. The incident stays open." : "Incident closed with technician findings.");
    } catch (err) {
      if (isStatusUnknown(err)) {
        setUnknown(true);
        setError(STATUS_UNKNOWN);
        try {
          await reload();
        } catch {
          setError(STATUS_UNKNOWN);
        }
      } else {
        setError(err instanceof Error ? err.message : "The action failed.");
      }
    } finally {
      setBusy("");
      setConfirm(null);
    }
  }

  function voiceStatus(label: string, mode: "server" | "browser" | "unavailable") {
    setVoiceNote(mode === "unavailable" ? "Voice playback is unavailable. The written alert remains on screen." : `Playing ${label} (${mode}).`);
  }

  async function play(language: "ta" | "en") {
    const text = language === "ta" ? primary?.summary.ta : primary?.summary.en;
    if (!text) return;
    const mode = await speakAlert(text, language === "ta" ? "ta-IN" : "en-IN");
    voiceStatus(language === "ta" ? "Tamil" : "English", mode);
  }

  async function playSelected(code: string) {
    const english = primary?.summary.en;
    if (!english) return;
    const label = LANGUAGE_LABELS[code] ?? code;
    if (code === "en-IN") {
      voiceStatus(label, await speakAlert(english, "en-IN"));
      return;
    }
    try {
      const response = await fetch(`${API_BASE_URL}/api/voice/speak`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ text: english, language_code: code, translate_from_english: true }),
      });
      if (response.ok) {
        const payload = (await response.json()) as { audio_base64?: string | null; text?: string };
        if (payload.audio_base64 && typeof Audio !== "undefined") {
          const audio = new Audio(`data:audio/wav;base64,${payload.audio_base64}`);
          await audio.play();
          voiceStatus(label, "server");
          return;
        }
        if (typeof window !== "undefined" && window.speechSynthesis) {
          window.speechSynthesis.cancel();
          const utterance = new SpeechSynthesisUtterance(payload.text || english);
          utterance.lang = code;
          window.speechSynthesis.speak(utterance);
          voiceStatus(label, "browser");
          return;
        }
      }
    } catch {
      /* speakAlert below covers a translation or network miss */
    }
    voiceStatus(label, await speakAlert(english, code));
  }

  async function sendFeedback(event: FormEvent) {
    event.preventDefault();
    const prediction = predictions[0];
    if (!prediction || demo) {
      setError(demo ? "Feedback is not stored in demo fixture mode." : "No advisory is available to review.");
      return;
    }
    setBusy("feedback");
    setError("");
    try {
      const result = await postAdvisoryFeedback(
        persona.subject,
        prediction.predictionId,
        { rating, findingRef: findingRef || undefined, note: feedbackNote || undefined },
        crypto.randomUUID(),
        AbortSignal.timeout(12000),
      );
      setNotice(`Feedback stored for review history. Retrain: ${String(result.data.retrains)}. Lessons edited: ${String(result.data.editsLessons)}.`);
    } catch (err) {
      setError(isStatusUnknown(err) ? STATUS_UNKNOWN : err instanceof Error ? err.message : "Feedback failed.");
    } finally {
      setBusy("");
    }
  }

  const duration = facts.find((row) => row.excursionSeconds)?.excursionSeconds;

  return (
    <div className={styles.stack}>
      <p><Link href={back}>Back to the queue</Link></p>
      {demo && <p className={styles.demoBanner} role="status">Demo fixture mode. This record is not a live incident.</p>}
      {error && <p ref={alertRef} className={styles.inlineError} role="alert" tabIndex={-1}>{error}</p>}
      {notice && <p ref={noticeRef} className={styles.note} role="status" tabIndex={-1}>{notice}</p>}
      {!incident && !error && <p>Loading the incident.</p>}
      {incident && (
        <>
          <section className={styles.panel} aria-labelledby="event-heading">
            <h2 id="event-heading">Observed event</h2>
            <dl className={styles.facts}>
              <div><dt>Incident</dt><dd className={styles.mono}>{incident.incidentId}</dd></div>
              <div><dt>Signal</dt><dd>{incident.signalCode || facts[0]?.signalCode || incident.signalId} · {facts[0]?.metric || "signal"} {facts[0]?.unit ? `(${facts[0].unit})` : ""}</dd></div>
              <div><dt>Threshold</dt><dd>{facts.find((row) => row.threshold)?.threshold || "Approved limit is on the signal record"}</dd></div>
              <div><dt>Duration</dt><dd>{duration != null ? `${duration} s recorded on a sample` : "Duration not measured on this payload"}</dd></div>
              <div><dt>Owner</dt><dd>{ownerBadge(incident.unowned, ownerLabel(incident))}</dd></div>
              <div><dt>Next action</dt><dd>{actions.acknowledge ? "Acknowledge alert" : actions.assign ? "Assign owner" : actions.close ? "Record findings and close" : "No further action on this state"}</dd></div>
              <div><dt>Opened</dt><dd>{incident.openedAt ? <TimeLabel iso={incident.openedAt} zone={zone?.iana || "UTC"} /> : "Unknown"}</dd></div>
            </dl>
            {points.length > 0 && (
              <TelemetryChart
                points={points}
                unit={facts[0]?.unit || ""}
                zoneLabel={zone?.label || "UTC"}
                threshold={threshold}
                slopePerSecond={null}
                forecastSeconds={null}
                liveFollow={false}
                onToggleFollow={() => undefined}
              />
            )}
            <table className={styles.table}>
              <caption>Samples used for this alert</caption>
              <thead><tr><th scope="col">Time</th><th scope="col">Value</th><th scope="col">Quality</th></tr></thead>
              <tbody>
                {facts.map((row) => (
                  <tr key={row.sampleId || row.observedAt}>
                    <td>{row.observedAt ? <TimeLabel iso={row.observedAt} zone={zone?.iana || "UTC"} /> : "—"}</td>
                    <td>{row.value} {row.unit}</td>
                    <td>{row.quality || "recorded"}{row.gap ? ` · ${row.gap}` : ""}</td>
                  </tr>
                ))}
                {facts.length === 0 && <tr><td colSpan={3}>No sensor data received</td></tr>}
              </tbody>
            </table>
          </section>

          <section className={styles.panel} aria-labelledby="evidence-heading">
            <h2 id="evidence-heading">Evidence</h2>
            <h3>Reviewed lessons</h3>
            {evidence && evidence.lessons.length > 0 ? (
              <ul>{evidence.lessons.map((lesson) => <li key={lesson.lessonId}>{lesson.status} revision {lesson.revision}. {lesson.body}</li>)}</ul>
            ) : <p>No reviewed lesson is attached.</p>}
            <h3>Repair references</h3>
            {evidence && evidence.repairs.length > 0 ? (
              <ul>{evidence.repairs.map((repair) => <li key={repair.repairId || repair.summary}>{repair.repairId}: {repair.summary}</li>)}</ul>
            ) : <p>No repair reference is attached.</p>}
            <h3>Inventory source</h3>
            <p>{evidence?.inventory.label || "Inventory was checked."} Status {evidence?.inventory.status || "unknown"}.</p>
          </section>

          <section className={styles.panel} aria-labelledby="separate-heading">
            <h2 id="separate-heading">Separate statements</h2>
            <h3>Observed facts</h3>
            <p>The samples and threshold above are the recorded observations.</p>
            <h3>Model advisories</h3>
            {predictions.length === 0 ? <p>No current advisory is stored for this asset.</p> : (
              <ul>{predictions.map((item) => <li key={item.predictionId}>{item.kind}: {item.reasonText} This is an estimate, not a cause.</li>)}</ul>
            )}
            <h3>Suggested explanations</h3>
            <p>A suggested explanation is not a verified root cause until a technician records findings.</p>
            {actions.close && (
              <form id={formId} className={styles.stack} onSubmit={(event) => { event.preventDefault(); setConfirm("close"); }}>
                <label className={styles.field}>Findings<textarea required value={findings} onChange={(event) => setFindings(event.target.value)} /></label>
                <label className={styles.field}>Suggested explanation, stored with the existing findings note<input value={explanation} onChange={(event) => setExplanation(event.target.value)} /></label>
              </form>
            )}
            {findingsText?.findings && <p>Recorded findings: {findingsText.findings}</p>}
          </section>

          <section className={styles.panel} aria-labelledby="alert-heading">
            <h2 id="alert-heading">Alert text</h2>
            <p className={styles.alertText} lang="ta">{primary?.summary.ta || "தமிழ் எச்சரிக்கை இன்னும் இல்லை."}</p>
            <p className={styles.alertText} lang="en">{primary?.summary.en || "English summary is not available yet."}</p>
            <div className={styles.tagRow}>
              <label className={`${styles.field} ${styles.languagePick}`}>Read aloud in
                <select aria-label="Alert language" value={speechLanguage} onChange={(event) => setSpeechLanguage(event.target.value)}>
                  {Object.entries(LANGUAGE_LABELS).map(([code, name]) => <option value={code} key={code}>{name}</option>)}
                </select>
              </label>
              <button type="button" className={styles.secondaryBtn} onClick={() => void playSelected(speechLanguage)}>Play selected language</button>
              <button type="button" className={styles.secondaryBtn} onClick={() => void play("ta")}>Play Tamil audio</button>
              <button type="button" className={styles.secondaryBtn} onClick={() => void play("en")}>Play English audio</button>
              <button type="button" className={styles.secondaryBtn} onClick={stopSpeech}>Pause speech</button>
            </div>
            {voiceNote && <p className={styles.note}>{voiceNote}</p>}
            <p className={styles.note}>Studio voice is a separate workflow. <Link href="/agent">Open Studio voice</Link>. Studio does not read this incident.</p>
          </section>

          <section className={styles.panel} aria-labelledby="trace-heading">
            <h2 id="trace-heading">Mock ERP, retry, and trace</h2>
            <p>{ticketBadge(ticket?.statusLabel || incident.ticketStatus)} {ticket?.externalId ? `External id ${ticket.externalId}` : "No external id yet."}</p>
            {ackBadge(incident.acknowledgement.acknowledged)}
            {incident.acknowledgement.acknowledged && <p className={styles.note}>Acknowledged at {incident.acknowledgement.ackAt}. Receipt only. Closes incident: {String(incident.acknowledgement.closesIncident)}.</p>}
            <ol>
              {(run?.stepDetails ?? []).map((step) => (
                <li key={`${step.name}-${step.attempt}`}>{step.name}: {step.outcome || "in progress"} · attempt {step.attempt}{step.finishedAt ? ` · ${step.finishedAt}` : ""}</li>
              ))}
              {!run && <li>No run trace is linked yet.</li>}
            </ol>
            {run?.lease && <p className={styles.note}>Outbox {run.lease.state}, attempts {run.lease.attempts}. Worker lease {run.lease.leasedBy || "none"}.</p>}
          </section>

          <section className={styles.panel} aria-labelledby="actions-heading">
            <h2 id="actions-heading">Actions</h2>
            {actions.acknowledge && (
              <button type="button" className={styles.primary} disabled={!!busy} onClick={() => void mutate("ack", `/v1/incidents/${incident.incidentId}/ack`, { alertId: primary?.alertId })}>
                {busy === "ack" ? "Recording receipt…" : "Acknowledge alert"}
              </button>
            )}
            <p className={styles.note}>Acknowledge alert records receipt only. It does not close the incident.</p>
            {actions.assign && (
              <form className={styles.stack} onSubmit={(event) => { event.preventDefault(); setConfirm("assign"); }}>
                <h3>Assign owner</h3>
                <label className={styles.field}>Owner
                  <select aria-label="Assign owner" value={ownerId} onChange={(event) => setOwnerId(event.target.value)}>
                    {ASSIGNEES.map((item) => <option key={item.subject} value={item.subject}>{item.label}</option>)}
                  </select>
                </label>
                <button className={styles.secondaryBtn} type="submit" disabled={!!busy}>Assign owner</button>
              </form>
            )}
            {actions.close ? (
              <button className={styles.primary} type="submit" form={formId} disabled={!!busy || !findings.trim()}>Record findings and close</button>
            ) : (
              <p className={styles.note}>Operators can acknowledge an alert. Closing stays with technicians and supervisors.</p>
            )}
            {error && busy === "" && (keys.ack || keys.assign || keys.close) && (
              <button type="button" className={styles.secondaryBtn} onClick={() => {
                const action = keys.close ? "close" : keys.assign ? "assign" : "ack";
                const path = action === "ack" ? `/v1/incidents/${incident.incidentId}/ack` : action === "assign" ? `/v1/incidents/${incident.incidentId}/assign` : `/v1/incidents/${incident.incidentId}/close`;
                const body = action === "ack" ? { alertId: primary?.alertId } : action === "assign" ? { ownerId } : { findings, rootCause: explanation || undefined };
                void mutate(action, path, body);
              }}>Retry with the same idempotency key</button>
            )}
          </section>

          <section className={styles.panel} aria-labelledby="feedback-heading">
            <h2 id="feedback-heading">Advisory feedback</h2>
            <p>Useful, incorrect, or unclear. Optional verified finding reference. This is review history only. It does not retrain a model or edit a reviewed lesson.</p>
            <form className={styles.stack} onSubmit={(event) => void sendFeedback(event)}>
              <fieldset className={styles.tagRow}>
                <legend className={styles.srOnly}>Rating</legend>
                {(["useful", "incorrect", "unclear"] as const).map((item) => (
                  <label key={item} className={styles.choice}><input type="radio" name="rating" checked={rating === item} onChange={() => setRating(item)} />{item}</label>
                ))}
              </fieldset>
              <label className={styles.field}>Verified finding reference<input value={findingRef} onChange={(event) => setFindingRef(event.target.value)} /></label>
              <label className={styles.field}>Note<textarea value={feedbackNote} onChange={(event) => setFeedbackNote(event.target.value)} /></label>
              <button className={styles.secondaryBtn} type="submit" disabled={!!busy}>Save feedback</button>
            </form>
          </section>
        </>
      )}
      <ConfirmDialog
        open={confirm === "assign"}
        title="Assign owner"
        body="This changes the current owner. It does not close the incident."
        confirmLabel="Assign owner"
        onCancel={() => setConfirm(null)}
        onConfirm={() => void mutate("assign", `/v1/incidents/${incident?.incidentId}/assign`, { ownerId })}
      />
      <ConfirmDialog
        open={confirm === "close"}
        title="Close incident"
        body="Closing records the findings on the existing contract. A suggested explanation is not a verified root cause by itself."
        confirmLabel="Close incident"
        onCancel={() => setConfirm(null)}
        onConfirm={() => void mutate("close", `/v1/incidents/${incident?.incidentId}/close`, { findings, rootCause: explanation || undefined })}
      />
    </div>
  );
}
