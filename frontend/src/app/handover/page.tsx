"use client";
import { AlertPlayback } from "@/components/AlertPlayback";

import Link from "next/link";
import { useEffect, useState } from "react";
import { OpsChrome, usePersona } from "@/components/ops/OpsChrome";
import {
  HandoverList,
  IncidentSummary,
  acceptHandover,
  freezeHandover,
  listHandovers,
  listIncidents,
  ownerLabel,
  readStoredPersona,
} from "@/lib/v1Api";
import { opsGeneration } from "@/lib/ops/scope";

export default function HandoverPage() {
  const { persona } = usePersona();
  const [bundle, setBundle] = useState<{ subject: string; data: HandoverList; incidents: IncidentSummary[] } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [shiftEnd, setShiftEnd] = useState("");
  const canWrite = persona.role === "supervisor";

  useEffect(() => {
    let stop = false;
    const subject = persona.subject;
    const generation = opsGeneration();
    function current() {
      return !stop && subject === readStoredPersona().subject && generation === opsGeneration();
    }
    async function load() {
      try {
        const [handover, queue] = await Promise.all([
          listHandovers(persona),
          listIncidents({}, persona),
        ]);
        if (!current()) return;
        setBundle({ subject, data: handover, incidents: queue.items });
        setError("");
      } catch (err) {
        if (current()) {
          setBundle(null);
          setError(err instanceof Error ? err.message : "Could not load the handover.");
        }
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [persona]);

  useEffect(() => {
    setError("");
    setNotice("");
  }, [persona.subject]);

  const data = bundle?.subject === persona.subject ? bundle.data : null;
  const incidents = bundle?.subject === persona.subject ? bundle.incidents : [];

  function lookup(id: string) {
    return incidents.find((item) => item.incidentId === id);
  }

  function ownerName(ownerId: string | null, unowned: boolean) {
    if (unowned || !ownerId) return "Unowned → Supervisor Queue";
    const sample = incidents.find((item) => item.ownerId === ownerId);
    if (sample) return ownerLabel(sample);
    return ownerId;
  }

  async function freeze() {
    setBusy("freeze");
    setNotice("");
    try {
      const end = shiftEnd ? new Date(shiftEnd).toISOString() : new Date().toISOString();
      const frozen = await freezeHandover(end, persona);
      setNotice(`Snapshot ${frozen.handoverId} froze ${frozen.incidentIds.length} open incident ids and their owners.`);
      const subject = persona.subject;
      const next = await listHandovers(persona);
      if (subject === readStoredPersona().subject) {
        setBundle((prev) => prev && prev.subject === subject ? { ...prev, data: next } : { subject, data: next, incidents: [] });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not freeze the handover.");
    } finally {
      setBusy("");
    }
  }

  async function accept(id: string) {
    setBusy(id);
    setNotice("");
    try {
      const result = await acceptHandover(id, persona);
      setNotice(`Accepted by ${result.acceptedBy} at ${result.acceptedAt}. Open incidents were not closed.`);
      const subject = persona.subject;
      const next = await listHandovers(persona);
      if (subject === readStoredPersona().subject) {
        setBundle((prev) => prev && prev.subject === subject ? { ...prev, data: next } : { subject, data: next, incidents: [] });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not accept the handover.");
    } finally {
      setBusy("");
    }
  }

  const live = data?.live;
  const groups = live?.groups ?? [];

  return (
    <OpsChrome
      title="Shift handover"
      lede="Open incidents stay with their current owner across the shift boundary. Unowned work is listed first. Accepting a snapshot records the incoming supervisor and does not close incidents."
    >
      {error && <p className="ops-error" role="alert">{error}</p>}
      {notice && <p className="ops-banner" role="status">{notice}</p>}
      <section className="ops-section" aria-labelledby="live-heading">
        <div className="ops-section-head">
          <h2 id="live-heading">Live open work</h2>
          <p className="ops-meta">Refreshes every 5 seconds. {live ? `${live.incidentIds.length} open incident ids preserved.` : "Loading readings"}</p>
        </div>
        {groups.length === 0 && <p className="ops-empty">No open incidents for {persona.site}.</p>}
        {groups.map((group) => (
          <article key={group.ownerId ?? "unowned"} className={group.unowned ? "ops-group unowned" : "ops-group"}>
            <h3>{ownerName(group.ownerId, group.unowned)}</h3>
            <ul className="ops-list">
              {group.incidentIds.map((incidentId) => {
                const row = lookup(incidentId);
                const frozen = live?.openIncidents.find((item) => item.incidentId === incidentId);
                return (
                  <li key={incidentId}>
                    <Link href={`/incidents/${incidentId}`}>{row?.assetCode || frozen?.assetId || incidentId}</Link>
                    <span className="ops-meta"> {incidentId}</span>
                    <span className="ops-meta"> · owner {frozen?.ownerId || "none"} · {frozen?.state || row?.state}</span>
                    {row?.alerts[0]?.summary.en && <><p>{row.alerts[0].summary.en}</p><AlertPlayback message={row.alerts[0].summary.en}/></>}
                  </li>
                );
              })}
            </ul>
          </article>
        ))}
        {canWrite ? (
          <form className="ops-form" onSubmit={(event) => { event.preventDefault(); void freeze(); }}>
            <label>
              Shift end
              <input type="datetime-local" value={shiftEnd} onChange={(event) => setShiftEnd(event.target.value)} />
            </label>
            <button className="ops-button primary" type="submit" disabled={!!busy}>Freeze Handover Snapshot</button>
          </form>
        ) : (
          <p className="ops-meta">Only a supervisor can freeze or accept a handover. You can still read the open list.</p>
        )}
      </section>
      <section className="ops-section" aria-labelledby="frozen-heading">
        <h2 id="frozen-heading">Frozen snapshots</h2>
        {(data?.items.length ?? 0) === 0 && <p>No snapshot has been frozen on this site yet.</p>}
        <ul className="ops-list">
          {(data?.items ?? []).map((item) => (
            <li key={item.handoverId}>
              <strong>{item.handoverId}</strong>
              <p>Shift end {item.shiftEnd}. Open ids: {item.incidentIds.join(", ") || "none"}.</p>
              <p className="ops-meta">
                {item.acceptedAt
                  ? `accepted_by ${item.acceptedBy} · accepted_at ${item.acceptedAt}`
                  : "Not accepted yet."}
              </p>
              <ul>
                {item.openIncidents.map((open) => (
                  <li key={open.incidentId}>{open.incidentId} · owner {open.ownerId || "unowned"} · {open.state}</li>
                ))}
              </ul>
              {canWrite && (
                <button className="ops-button" type="button" disabled={!!busy} onClick={() => void accept(item.handoverId || "")}>
                  Accept Handover (Incoming Supervisor)
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </OpsChrome>
  );
}
