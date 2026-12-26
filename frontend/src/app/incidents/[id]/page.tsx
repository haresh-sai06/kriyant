"use client";

import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { OpsChrome, ackBadge, ownerBadge, ticketBadge, usePersona } from "@/components/ops/OpsChrome";
import {
  IncidentDetail,
  RunTrace,
  acknowledgeIncident,
  assignIncident,
  closeIncident,
  getIncident,
  getRun,
  ownerLabel,
  readStoredPersona,
  speakAlert,
  stopSpeech,
} from "@/lib/v1Api";
import { opsGeneration } from "@/lib/ops/scope";

const ASSIGNEES = [
  { subject: "ravi", label: "Ravi (technician)" },
  { subject: "shift-lead-a", label: "Shift Lead A" },
  { subject: "shift-lead-b", label: "Shift Lead B" },
  { subject: "meena", label: "Meena (operator)" },
];

export default function IncidentDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const { persona } = usePersona();
  const [bundle, setBundle] = useState<{ subject: string; incident: IncidentDetail; run: RunTrace | null } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [ownerId, setOwnerId] = useState("ravi");
  const [findings, setFindings] = useState("");
  const [rootCause, setRootCause] = useState("");
  const [voiceNote, setVoiceNote] = useState("");

  useEffect(() => {
    let stop = false;
    const subject = persona.subject;
    const generation = opsGeneration();
    function current() {
      return !stop && subject === readStoredPersona().subject && generation === opsGeneration();
    }
    async function load() {
      try {
        const detail = await getIncident(id, persona);
        if (!current()) return;
        let trace: RunTrace | null = null;
        if (detail.runId) {
          try {
            trace = await getRun(detail.runId, persona);
          } catch {
            trace = null;
          }
        }
        if (!current()) return;
        setBundle({ subject, incident: detail, run: trace });
        setError("");
      } catch (err) {
        if (current()) {
          setBundle(null);
          setError(err instanceof Error ? err.message : "Could not load this incident.");
        }
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [id, persona]);

  useEffect(() => {
    setError("");
    setNotice("");
  }, [persona.subject]);

  const incident = bundle?.subject === persona.subject ? bundle.incident : null;
  const run = bundle?.subject === persona.subject ? bundle.run : null;
  const canAssign = persona.role === "supervisor";
  const canClose = persona.role === "technician" || persona.role === "supervisor";
  const facts = incident?.sections.observedFacts ?? incident?.observedFacts ?? [];
  const evidence = incident?.sections.historicalEvidence ?? incident?.evidence;
  const alerts = incident?.sections.alerts ?? incident?.alerts ?? [];
  const primary = alerts[alerts.length - 1];
  const ticket = incident?.sections.erpTicket;
  const inventoryUnavailable = evidence?.inventory?.status === "unavailable" || evidence?.inventory?.badge === "unavailable";

  async function acknowledge() {
    if (!incident || !primary) return;
    setBusy("ack");
    setNotice("");
    try {
      const result = await acknowledgeIncident(incident.incidentId, primary.alertId, persona);
      setNotice(`Receipt recorded by ${result.ackBy}. Incident state is ${result.state}. This did not close the incident.`);
      const subject = persona.subject;
      const next = await getIncident(incident.incidentId, persona);
      if (subject === readStoredPersona().subject) setBundle((prev) => prev && prev.subject === subject ? { ...prev, incident: next } : { subject, incident: next, run: null });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Acknowledge failed.");
    } finally {
      setBusy("");
    }
  }

  async function assign(event: FormEvent) {
    event.preventDefault();
    if (!incident) return;
    setBusy("assign");
    setNotice("");
    try {
      await assignIncident(incident.incidentId, ownerId, persona);
      setNotice("Owner updated. The incident stays open until a technician records findings.");
      const subject = persona.subject;
      const next = await getIncident(incident.incidentId, persona);
      if (subject === readStoredPersona().subject) setBundle((prev) => prev && prev.subject === subject ? { ...prev, incident: next } : { subject, incident: next, run: null });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Assign failed.");
    } finally {
      setBusy("");
    }
  }

  async function close(event: FormEvent) {
    event.preventDefault();
    if (!incident) return;
    setBusy("close");
    setNotice("");
    try {
      await closeIncident(incident.incidentId, { findings, rootCause: rootCause || undefined }, persona);
      setNotice("Incident closed with technician findings.");
      const subject = persona.subject;
      const next = await getIncident(incident.incidentId, persona);
      if (subject === readStoredPersona().subject) setBundle((prev) => prev && prev.subject === subject ? { ...prev, incident: next } : { subject, incident: next, run: null });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Close failed.");
    } finally {
      setBusy("");
    }
  }

  async function play(language: "ta" | "en") {
    const text = language === "ta" ? primary?.summary.ta : primary?.summary.en;
    if (!text) return;
    setVoiceNote("Playing alert.");
    const mode = await speakAlert(text, language === "ta" ? "ta-IN" : "en-IN");
    setVoiceNote(mode === "unavailable" ? "Voice playback is unavailable. The written alert remains on screen." : `Playing ${language === "ta" ? "Tamil" : "English"} (${mode}).`);
  }

  const firstAt = facts[0]?.observedAt;
  const lastAt = facts[facts.length - 1]?.observedAt;
  const duration = facts.find((row) => row.excursionSeconds)?.excursionSeconds;
  const span = firstAt && lastAt && firstAt !== lastAt
    ? `${Math.max(0, Math.round((Date.parse(lastAt) - Date.parse(firstAt)) / 1000))} s between first and last sample`
    : duration != null
      ? `${duration} s`
      : "Duration not measured on this payload";

  return (
    <OpsChrome title="Incident detail" lede="Observed facts stay separate from historical evidence and from technician findings.">
      <p className="ops-meta"><Link href="/incidents">Back to the queue</Link></p>
      {error && <p className="ops-error" role="alert">{error}</p>}
      {notice && <p className="ops-banner" role="status">{notice}</p>}
      {!incident && !error && <p>Loading readings</p>}
      {incident && (
        <div className="ops-stack">
          <section className="ops-section" aria-labelledby="facts-heading">
            <h2 id="facts-heading">Observed facts</h2>
            <dl className="ops-dl">
              <div><dt>Asset</dt><dd>{incident.assetCode || incident.assetId}</dd></div>
              <div><dt>Signal</dt><dd>{incident.signalCode || facts[0]?.signalCode || incident.signalId} · {facts[0]?.metric || "signal"} {facts[0]?.unit ? `(${facts[0].unit})` : ""}</dd></div>
              <div><dt>Threshold</dt><dd>{facts.find((row) => row.threshold)?.threshold || "Approved limit is on the signal record"}</dd></div>
              <div><dt>Excursion duration</dt><dd>{span}</dd></div>
              <div><dt>Gap / status</dt><dd>{facts.map((row) => row.gap || row.quality).filter(Boolean).join(" · ") || "No gap recorded"} · incident {incident.state}</dd></div>
              <div><dt>Owner</dt><dd>{ownerBadge(incident.unowned, ownerLabel(incident))}</dd></div>
            </dl>
            <table className="ops-table">
              <caption>Samples used for this alert</caption>
              <thead>
                <tr><th scope="col">Time</th><th scope="col">Value</th><th scope="col">Quality</th></tr>
              </thead>
              <tbody>
                {facts.map((row) => (
                  <tr key={row.sampleId || row.observedAt}>
                    <td>{row.observedAt ? new Date(row.observedAt).toLocaleString() : "—"}</td>
                    <td className="ops-num">{row.value} {row.unit}</td>
                    <td>{row.quality || "recorded"}{row.gap ? ` · ${row.gap}` : ""}</td>
                  </tr>
                ))}
                {facts.length === 0 && <tr><td colSpan={3}>No sensor data received</td></tr>}
              </tbody>
            </table>
          </section>

          <section className="ops-section" aria-labelledby="evidence-heading">
            <h2 id="evidence-heading">Historical evidence</h2>
            <h3>Approved lessons</h3>
            {evidence && evidence.lessons.length > 0 ? (
              <ul className="ops-list">
                {evidence.lessons.map((lesson) => (
                  <li key={lesson.lessonId}><span className="ops-pill ok">{lesson.status}</span> {lesson.body}</li>
                ))}
              </ul>
            ) : <p>No approved lesson is attached.</p>}
            <h3>Repair references</h3>
            {evidence && evidence.repairs.length > 0 ? (
              <ul className="ops-list">
                {evidence.repairs.map((repair) => (
                  <li key={repair.repairId || repair.summary}>{repair.repairId}: {repair.summary}</li>
                ))}
              </ul>
            ) : <p>No repair reference is attached.</p>}
            <h3>Inventory</h3>
            {inventoryUnavailable ? (
              <p><span className="ops-pill fault">Unavailable</span> {evidence?.inventory.label || "Inventory source timed out. This is not zero stock."}</p>
            ) : (
              <p>{evidence?.inventory.label || "Inventory was checked."}</p>
            )}
          </section>

          <section className="ops-section" aria-labelledby="alert-heading">
            <h2 id="alert-heading">Multilingual alert</h2>
            <p className="ops-lang" lang="ta">{primary?.summary.ta || "தமிழ் எச்சரிக்கை இன்னும் இல்லை."}</p>
            <p className="ops-lang" lang="en">{primary?.summary.en || "English summary is not available yet."}</p>
            <div className="ops-actions">
              <button type="button" className="ops-button" onClick={() => void play("ta")}>Play Tamil audio</button>
              <button type="button" className="ops-button" onClick={() => void play("en")}>Play English audio</button>
              <button type="button" className="ops-button" onClick={stopSpeech}>Pause speech</button>
            </div>
            {voiceNote && <p className="ops-meta">{voiceNote}</p>}
          </section>

          <section className="ops-section" aria-labelledby="ticket-heading">
            <h2 id="ticket-heading">ERP ticket and run trace</h2>
            <p>{ticketBadge(ticket?.statusLabel || incident.ticketStatus)} {ticket?.externalId ? `External id ${ticket.externalId}` : ""}</p>
            {ackBadge(incident.acknowledgement.acknowledged)}
            {incident.acknowledgement.acknowledged && (
              <p className="ops-meta">Acknowledged at {incident.acknowledgement.ackAt}. Receipt only. Closes incident: {String(incident.acknowledgement.closesIncident)}.</p>
            )}
            <ol className="ops-steps">
              {(run?.stepDetails ?? []).map((step) => (
                <li key={`${step.name}-${step.attempt}`}>
                  <strong>{step.name}</strong>
                  <span>{step.outcome || "in progress"} · attempt {step.attempt}</span>
                </li>
              ))}
              {!run && <li>No run trace is linked yet.</li>}
            </ol>
            {run?.lease && <p className="ops-meta">Outbox {run.lease.state}, attempts {run.lease.attempts}. Status {run.status}.</p>}
          </section>

          <section className="ops-section" aria-labelledby="actions-heading">
            <h2 id="actions-heading">Actions</h2>
            <button type="button" className="ops-button primary" disabled={!!busy || !primary || incident.state === "closed"} onClick={() => void acknowledge()}>
              {busy === "ack" ? "Recording receipt…" : "Acknowledge Alert"}
            </button>
            <p className="ops-meta">Acknowledge Alert records receipt only. It does not close the incident.</p>
            {canAssign && incident.state !== "closed" && (
              <form className="ops-form" onSubmit={(event) => void assign(event)}>
                <h3>Assign owner</h3>
                <label>
                  Owner
                  <select aria-label="Assign owner" value={ownerId} onChange={(event) => setOwnerId(event.target.value)}>
                    {ASSIGNEES.map((item) => <option key={item.subject} value={item.subject}>{item.label}</option>)}
                  </select>
                </label>
                <button className="ops-button" type="submit" disabled={!!busy}>Assign Owner</button>
              </form>
            )}
            {canClose ? (
              <form className="ops-form" onSubmit={(event) => void close(event)}>
                <h3>Technician findings and close incident</h3>
                {incident.sections.technicianFindings.findings && (
                  <p>Recorded findings: {incident.sections.technicianFindings.findings}</p>
                )}
                <label>
                  Findings
                  <textarea required value={findings} onChange={(event) => setFindings(event.target.value)} disabled={incident.state === "closed"} />
                </label>
                <label>
                  Root cause
                  <input value={rootCause} onChange={(event) => setRootCause(event.target.value)} disabled={incident.state === "closed"} />
                </label>
                <button className="ops-button primary" type="submit" disabled={!!busy || incident.state === "closed" || !findings.trim()}>
                  Technician Findings & Close Incident
                </button>
              </form>
            ) : (
              <p className="ops-meta">Operators can acknowledge an alert. Closing stays with technicians and supervisors.</p>
            )}
          </section>
        </div>
      )}
    </OpsChrome>
  );
}
