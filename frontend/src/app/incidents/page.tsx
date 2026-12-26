"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { OpsChrome, ackBadge, ownerBadge, ticketBadge, usePersona } from "@/components/ops/OpsChrome";
import { IncidentSummary, listIncidents, ownerLabel, readStoredPersona } from "@/lib/v1Api";
import { opsGeneration } from "@/lib/ops/scope";

const POLL_MS = 5000;

export default function IncidentsPage() {
  const { persona } = usePersona();
  const [status, setStatus] = useState("");
  const [unownedOnly, setUnownedOnly] = useState(false);
  const [bundle, setBundle] = useState<{ subject: string; items: IncidentSummary[] } | null>(null);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState<string>("");
  const items = bundle?.subject === persona.subject ? bundle.items : [];

  useEffect(() => {
    setError("");
  }, [persona.subject]);

  useEffect(() => {
    let stop = false;
    const subject = persona.subject;
    const generation = opsGeneration();
    async function load() {
      try {
        const page = await listIncidents({ status: status || undefined, unownedOnly }, persona);
        if (stop || subject !== readStoredPersona().subject || generation !== opsGeneration()) return;
        const ranked = [...page.items].sort((a, b) => Number(b.unowned) - Number(a.unowned));
        setBundle({ subject, items: ranked });
        setError("");
        setUpdated(new Date().toLocaleTimeString());
      } catch (err) {
        if (!stop && subject === readStoredPersona().subject && generation === opsGeneration()) {
          setError(err instanceof Error ? err.message : "Could not load incidents.");
          setBundle(null);
        }
      }
    }
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [persona, status, unownedOnly]);

  return (
    <OpsChrome
      title="Incident queue"
      lede="Open and unowned alerts for the signed-in site. Acknowledgement is receipt only and does not close an incident."
    >
      <form className="ops-filters" onSubmit={(event) => event.preventDefault()}>
        <label>
          Status
          <select aria-label="Filter by status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="">All states</option>
            <option value="open">Open</option>
            <option value="acknowledged">Acknowledged</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        <label className="ops-check">
          <input type="checkbox" checked={unownedOnly} onChange={(event) => setUnownedOnly(event.target.checked)} />
          Unowned only
        </label>
        <p className="ops-meta">{updated ? `Updated ${updated} · refreshes every 5 seconds` : "Loading readings"}</p>
      </form>
      {error && <p className="ops-error" role="alert">{error}</p>}
      {!error && items.length === 0 && <p className="ops-empty">No incidents match these filters for {persona.site}.</p>}
      <div className="ops-table-wrap">
        <table className="ops-table">
          <caption className="sr-only">Incidents for {persona.site}, unowned rows first</caption>
          <thead>
            <tr>
              <th scope="col">Incident</th>
              <th scope="col">Asset / signal</th>
              <th scope="col">Excursion</th>
              <th scope="col">Owner</th>
              <th scope="col">ERP ticket</th>
              <th scope="col">Acknowledgement</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const fact = item.observedFacts[item.observedFacts.length - 1];
              const peak = item.observedFacts.reduce((best, row) => {
                const value = Number(row.value);
                return Number.isFinite(value) && value > best ? value : best;
              }, 0);
              const unit = fact?.unit || "";
              return (
                <tr key={item.incidentId} className={item.unowned ? "unowned" : undefined}>
                  <td>
                    <Link href={`/incidents/${item.incidentId}`}>{item.incidentId.slice(0, 8)}</Link>
                    <small>{item.state}</small>
                  </td>
                  <td>
                    <strong>{item.assetCode || item.assetId}</strong>
                    <small>{item.signalCode || fact?.signalCode || item.signalId} · {fact?.metric || "signal"}</small>
                  </td>
                  <td>
                    {peak > 0 ? <span className="ops-num">{peak} {unit}</span> : <span>No sample</span>}
                    <small>{fact?.threshold ? `Limit ${fact.threshold}` : "Limit on the approved record"} · {fact?.gap || fact?.quality || "no gap noted"}</small>
                  </td>
                  <td>{ownerBadge(item.unowned, ownerLabel(item))}</td>
                  <td>{ticketBadge(item.ticketStatus || item.ticketId)}</td>
                  <td>{ackBadge(item.acknowledgement?.acknowledged)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className="ops-cards">
        {items.map((item) => (
          <li key={item.incidentId} className={item.unowned ? "unowned" : undefined}>
            <Link href={`/incidents/${item.incidentId}`}>
              <strong>{item.assetCode || item.assetId}</strong>
              <span>{item.state}</span>
            </Link>
            <p>{item.alerts[0]?.summary.en || "Observed excursion is on the detail page."}</p>
            <div className="ops-row">
              {ownerBadge(item.unowned, ownerLabel(item))}
              {ticketBadge(item.ticketStatus)}
              {ackBadge(item.acknowledgement?.acknowledged)}
            </div>
          </li>
        ))}
      </ul>
    </OpsChrome>
  );
}
