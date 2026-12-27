"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ackBadge, ownerBadge, ticketBadge, usePersona } from "@/components/ops/OpsChrome";
import { getOpsSnapshot, liveGet, type OpsSnapshot } from "@/lib/ops/client";
import { ownerLabel, mocksForced, type IncidentSummary } from "@/lib/v1Api";
import {
  EMPTY_FILTERS,
  STATUS_UNKNOWN,
  demoIncidents,
  elapsedLabel,
  filterIncidents,
  filtersToQuery,
  incidentHref,
  isStatusUnknown,
  parseFilters,
  visibleIds,
} from "@/lib/ops/triage";
import { IncidentSlot } from "@/components/spatial/IncidentSlot";
import type { UnifiedIncidentRecord } from "@/lib/spatial/incidents";
import styles from "./ops.module.css";

export function IncidentQueue() {
  const { persona } = usePersona();
  const router = useRouter();
  const search = useSearchParams();
  const filters = useMemo(() => parseFilters(new URLSearchParams(search.toString())), [search]);
  const [demo, setDemo] = useState(false);
  const [rows, setRows] = useState<IncidentSummary[]>([]);
  const [lines, setLines] = useState<Record<string, string>>({});
  const [lineOptions, setLineOptions] = useState<{ id: string; code: string }[]>([]);
  const [error, setError] = useState("");
  const [unknown, setUnknown] = useState(false);
  const [loadedAt, setLoadedAt] = useState("");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setDemo(mocksForced() || window.sessionStorage.getItem("ops-demo-fixture") === "1");
  }, []);

  useEffect(() => {
    let stop = false;
    const subject = persona.subject;
    async function load() {
      if (demo) {
        if (stop) return;
        setRows(demoIncidents());
        setLines({ "demo-fixture-asset-m12": "DEMO" });
        setLineOptions([{ id: "DEMO", code: "Demo line" }]);
        setError("");
        setUnknown(false);
        setLoadedAt(new Date().toISOString());
        return;
      }
      const signal = AbortSignal.timeout(12000);
      try {
        const page = await liveGet<{ items: IncidentSummary[] }>(subject, "/v1/incidents", signal);
        const snap = await getOpsSnapshot(subject, signal).catch(() => null);
        if (stop) return;
        const items = (page.data.items || []).filter((item) => visibleIds("live", [item.incidentId]).length === 1);
        setRows(items);
        const map: Record<string, string> = {};
        const options = new Map<string, string>();
        const assets = (snap?.data as OpsSnapshot | undefined)?.assets || [];
        for (const asset of assets) {
          map[asset.assetId] = asset.lineId;
          options.set(asset.lineId, asset.lineId);
        }
        setLines(map);
        setLineOptions([...options.entries()].map(([id, code]) => ({ id, code })));
        setError("");
        setUnknown(false);
        setLoadedAt(new Date().toISOString());
      } catch (err) {
        if (stop) return;
        setRows([]);
        if (isStatusUnknown(err)) {
          setUnknown(true);
          setError(STATUS_UNKNOWN);
        } else {
          setUnknown(false);
          setError(err instanceof Error ? err.message : "Could not load incidents.");
        }
      }
    }
    void load();
    const timer = window.setInterval(() => {
      setNow(Date.now());
      void load();
    }, 15000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [persona.subject, demo]);

  function write(next: typeof filters) {
    router.replace(`/incidents${filtersToQuery(next)}`, { scroll: false });
  }

  const shown = filterIncidents(rows, filters, now, persona.subject, null, lines);
  const owners = [...new Map(rows.filter((row) => row.ownerId).map((row) => [row.ownerId, ownerLabel(row)])).entries()];

  const spatialIncidents: UnifiedIncidentRecord[] = shown.map((item) => ({
    id: item.incidentId,
    source: "ops",
    scopeId: persona.subject,
    revision: 1,
    title: item.incidentId,
    whatHappened: item.signalId ? `Signal ${item.signalId} incident` : "Recorded incident",
    assetId: item.assetId || "unknown-asset",
    assetName: item.assetId || "Unknown asset",
    assetOnline: true,
    lineOrArea: (item.assetId && lines[item.assetId]) || "Line",
    evidenceTime: item.openedAt || loadedAt || "",
    updatedAt: item.openedAt || loadedAt || "",
    freshness: unknown ? "stale" : "fresh",
    severity: item.status === "open" ? "high" : "medium",
    lifecycleState: item.status === "closed" ? "closed" : item.acknowledgement?.acknowledged ? "acknowledged" : "open",
    ownerId: item.ownerId ?? null,
    ownerLabel: item.ownerId ? ownerLabel(item) : null,
    technicianOnlyClose: true,
    observedFacts: [],
    advisories: [],
    supportingLessonIds: [],
    findings: null,
    erpTicketState: item.ticketStatus === "sent" ? "sent" : item.ticketStatus === "queued" ? "queued" : "none",
    erpTicketRef: null,
    traceHref: item.assetId ? `/ops/machines/${item.assetId}` : null,
    deepLinkHref: incidentHref(item.incidentId, filters),
    isDemoFixture: demo,
  }));

  return (
    <IncidentSlot
      records={spatialIncidents}
      scopeLabel={persona.label}
      sourceHeading="Operations Incidents (/v1/incidents)"
      readOnlySnapshot={Boolean(error && rows.length > 0)}
      snapshotCapturedAt={loadedAt || null}
    >
    <div className={styles.stack}>
      <form className={styles.filters} onSubmit={(event) => event.preventDefault()} aria-label="Incident filters">
        <label className={styles.field}>
          Line
          <select aria-label="Filter by line" value={filters.line} onChange={(event) => write({ ...filters, line: event.target.value })}>
            <option value="">All lines</option>
            {lineOptions.map((line) => (
              <option key={line.id} value={line.id}>{line.code}</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          Machine
          <input aria-label="Filter by machine" value={filters.machine} onChange={(event) => write({ ...filters, machine: event.target.value })} />
        </label>
        <label className={styles.field}>
          Owner
          <select aria-label="Filter by owner" value={filters.owner} onChange={(event) => write({ ...filters, owner: event.target.value })}>
            <option value="">All owners</option>
            {owners.map(([id, label]) => (
              <option key={id} value={id || ""}>{label}</option>
            ))}
          </select>
        </label>
        <label className={styles.field}>
          Status
          <select aria-label="Filter by status" value={filters.status} onChange={(event) => write({ ...filters, status: event.target.value })}>
            <option value="">All states</option>
            <option value="open">Open</option>
            <option value="acknowledged">Acknowledged</option>
            <option value="closed">Closed</option>
          </select>
        </label>
        <label className={styles.field}>
          Age
          <select aria-label="Filter by age" value={filters.age} onChange={(event) => write({ ...filters, age: event.target.value as typeof filters.age })}>
            <option value="">Any age</option>
            <option value="1h">Under 1 hour</option>
            <option value="8h">Under 8 hours</option>
            <option value="24h">Under 24 hours</option>
            <option value="older">Older than 24 hours</option>
          </select>
        </label>
        <label className={styles.choice}>
          <input type="checkbox" checked={filters.mine} onChange={(event) => write({ ...filters, mine: event.target.checked })} />
          Mine
        </label>
        <label className={styles.choice}>
          <input type="checkbox" checked={filters.unassigned} onChange={(event) => write({ ...filters, unassigned: event.target.checked })} />
          Unassigned
        </label>
        <button type="button" className={styles.secondaryBtn} onClick={() => write(EMPTY_FILTERS)}>Clear filters</button>
        <label className={styles.choice}>
          <input
            type="checkbox"
            checked={demo}
            disabled={mocksForced()}
            onChange={(event) => {
              const next = event.target.checked;
              window.sessionStorage.setItem("ops-demo-fixture", next ? "1" : "0");
              setRows([]);
              setDemo(next);
            }}
          />
          Demo fixture mode
        </label>
      </form>
      {demo && (
        <p className={styles.demoBanner} role="status">
          Demo fixture mode is on. These rows are labelled fixtures and are not live asset ids.
          {mocksForced() ? " NEXT_PUBLIC_USE_MOCKS keeps this mode selected." : ""}
        </p>
      )}
      <p className={styles.note}>{loadedAt ? `Loaded ${loadedAt} UTC. The list re-reads every 15 seconds.` : "Loading the queue."}</p>
      {error && <p className={styles.inlineError} role="alert">{unknown ? STATUS_UNKNOWN : error} Reload the queue before acting on a row.</p>}
      {!error && shown.length === 0 && <p className={styles.note}>No incidents match these filters for {persona.site}.</p>}
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <caption className={styles.srOnly}>Incidents for {persona.site}</caption>
          <thead>
            <tr>
              <th scope="col">Incident</th>
              <th scope="col">Machine</th>
              <th scope="col">Observed fact</th>
              <th scope="col">Owner</th>
              <th scope="col">Age</th>
              <th scope="col">Acknowledgement</th>
              <th scope="col">Ticket</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((item) => {
              const fact = item.observedFacts[item.observedFacts.length - 1];
              return (
                <tr key={item.incidentId}>
                  <td>
                    <Link href={incidentHref(item.incidentId, filters)}>{item.incidentId}</Link>
                    <small> {item.state}</small>
                  </td>
                  <td>{item.assetCode || item.assetId}<small> {item.signalCode || fact?.signalCode || item.signalId}</small></td>
                  <td>{fact ? `${fact.value ?? "—"} ${fact.unit || ""}`.trim() : "No sample"}</td>
                  <td>{ownerBadge(item.unowned, ownerLabel(item))}</td>
                  <td>{elapsedLabel(item.openedAt, now)}</td>
                  <td>{ackBadge(item.acknowledgement?.acknowledged)}</td>
                  <td>{ticketBadge(item.ticketStatus || item.ticketId)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <ul className={styles.cards}>
        {shown.map((item) => (
          <li key={item.incidentId}>
            <Link href={incidentHref(item.incidentId, filters)}>{item.assetCode || item.assetId}</Link>
            <p>{item.incidentId}</p>
            <p>{item.alerts[0]?.summary.en || "Observed fact is on the detail page."}</p>
            <p>Age {elapsedLabel(item.openedAt, now)} · {item.state}</p>
            <div className={styles.tagRow}>
              {ownerBadge(item.unowned, ownerLabel(item))}
              {ackBadge(item.acknowledgement?.acknowledged)}
              {ticketBadge(item.ticketStatus)}
            </div>
          </li>
        ))}
      </ul>
    </div>
    </IncidentSlot>
  );
}
