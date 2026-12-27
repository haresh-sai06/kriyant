"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertPlayback } from "@/components/AlertPlayback";
import { usePersona } from "@/components/ops/OpsChrome";
import { liveGet, livePost } from "@/lib/ops/client";
import { plantZone } from "@/lib/ops/machine";
import { TimeLabel } from "@/components/ops/TimeLabel";
import {
  STATUS_UNKNOWN,
  handoverDelta,
  isStatusUnknown,
} from "@/lib/ops/triage";
import {
  mocksForced,
  ownerLabel,
  type AssignmentItem,
  type HandoverList,
  type HandoverSnapshot,
  type IncidentSummary,
} from "@/lib/v1Api";
import { ShiftReplaySlot } from "@/components/spatial/ShiftReplaySlot";
import { buildHandoverComparison, buildShiftTimeline, type RawShiftEvent } from "@/lib/spatial/shiftReplay";
import styles from "./ops.module.css";

export function HandoverDesk() {
  const { persona } = usePersona();
  const [demo, setDemo] = useState(false);
  const [data, setData] = useState<HandoverList | null>(null);
  const [incidents, setIncidents] = useState<IncidentSummary[]>([]);
  const [lead, setLead] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [shiftEnd, setShiftEnd] = useState("");
  const [freezeKey, setFreezeKey] = useState("");
  const [acceptKey, setAcceptKey] = useState("");
  const canWrite = persona.role === "supervisor";
  const zone = plantZone("IN-SOUTH");

  useEffect(() => {
    setDemo(mocksForced() || window.sessionStorage.getItem("ops-demo-fixture") === "1");
  }, []);

  useEffect(() => {
    let stop = false;
    async function load() {
      if (demo) {
        setData({ items: [], nextCursor: null, live: { shiftEnd: null, incidentIds: ["demo-fixture-incident-1"], groups: [{ ownerId: null, unowned: true, incidentIds: ["demo-fixture-incident-1"] }], openIncidents: [{ incidentId: "demo-fixture-incident-1", ownerId: null, unowned: true, assetId: "demo-fixture-asset-m12", queueId: null, state: "open" }], unownedFirst: true } });
        setIncidents([]);
        setLead(null);
        setError("");
        return;
      }
      const signal = AbortSignal.timeout(12000);
      try {
        const [handover, queue, assignments] = await Promise.all([
          liveGet<HandoverList>(persona.subject, "/v1/handovers", signal),
          liveGet<{ items: IncidentSummary[] }>(persona.subject, "/v1/incidents", signal),
          liveGet<{ items: AssignmentItem[] }>(persona.subject, "/v1/assignments", signal),
        ]);
        if (stop) return;
        setData(handover.data);
        setIncidents(queue.data.items || []);
        const now = Date.now();
        const active = (assignments.data.items || []).find((item) => {
          const start = Date.parse(item.startsAt);
          const end = Date.parse(item.endsAt);
          return Number.isFinite(start) && Number.isFinite(end) && start <= now && now < end;
        });
        setLead(active?.ownerId ?? null);
        setError("");
      } catch (err) {
        if (!stop) setError(isStatusUnknown(err) ? STATUS_UNKNOWN : err instanceof Error ? err.message : "Could not load the handover.");
      }
    }
    void load();
    return () => {
      stop = true;
    };
  }, [demo, persona.subject, notice]);

  function lookup(id: string) {
    return incidents.find((item) => item.incidentId === id);
  }

  async function freeze() {
    setBusy("freeze");
    setNotice("");
    const key = freezeKey || crypto.randomUUID();
    setFreezeKey(key);
    try {
      if (demo) {
        setNotice("Demo fixture mode did not freeze a live snapshot.");
        return;
      }
      const end = shiftEnd ? new Date(shiftEnd).toISOString() : new Date().toISOString();
      const frozen = await livePost<HandoverSnapshot>(persona.subject, "/v1/handovers", { shiftEnd: end }, key, AbortSignal.timeout(12000));
      setFreezeKey("");
      setNotice(`Snapshot ${frozen.data.handoverId} froze ${frozen.data.incidentIds.length} open incident ids. Acceptance does not close them.`);
    } catch (err) {
      setError(isStatusUnknown(err) ? STATUS_UNKNOWN : err instanceof Error ? err.message : "Could not freeze the handover.");
    } finally {
      setBusy("");
    }
  }

  async function accept(id: string) {
    setBusy(id);
    setNotice("");
    const key = acceptKey || crypto.randomUUID();
    setAcceptKey(key);
    try {
      if (demo) {
        setNotice("Demo fixture mode did not accept a live snapshot. Open incidents stay open.");
        return;
      }
      const result = await livePost<{ acceptedBy: string; acceptedAt: string }>(
        persona.subject,
        `/v1/handovers/${encodeURIComponent(id)}/accept`,
        { confirmed: true },
        key,
        AbortSignal.timeout(12000),
      );
      setAcceptKey("");
      setNotice(`Accepted by ${result.data.acceptedBy} at ${result.data.acceptedAt}. Open incidents were not closed.`);
    } catch (err) {
      setError(isStatusUnknown(err) ? STATUS_UNKNOWN : err instanceof Error ? err.message : "Could not accept the handover.");
    } finally {
      setBusy("");
    }
  }

  const live = data?.live;
  const latest = data?.items?.[0];
  const delta = latest
    ? handoverDelta(latest.openIncidents || [], live?.openIncidents || [])
    : null;

  const replayEvents: RawShiftEvent[] = incidents.map((inc, idx) => ({
    id: inc.incidentId,
    source: "ops",
    occurredAt: inc.openedAt,
    sequence: idx,
    title: `Incident ${inc.incidentId}`,
    sentence: inc.alerts?.[0]?.summary?.en || `Recorded incident on ${inc.assetId}`,
    assetId: inc.assetId,
    assetName: inc.assetId,
    lineOrArea: persona.site,
    ownerLabel: inc.ownerId ? ownerLabel(inc) : null,
  }));
  const shiftTimeline = buildShiftTimeline({
    source: "ops",
    scopeId: persona.subject,
    boundary: {
      siteTimezone: zone?.iana || "Asia/Kolkata",
      shiftDate: new Date().toISOString().slice(0, 10),
      shiftStartIso: latest?.shiftEnd || new Date(Date.now() - 8 * 3600 * 1000).toISOString(),
      shiftEndIso: latest?.shiftEnd || new Date().toISOString(),
      overnight: false,
    },
    events: replayEvents,
    snapshotOnly: replayEvents.length === 0,
    snapshotRecap: latest
      ? `Frozen handover ${latest.handoverId} with ${latest.incidentIds.length} outgoing item(s).`
      : null,
  });
  const handoverComparison = buildHandoverComparison({
    source: "ops",
    handoverId: latest?.handoverId ?? null,
    outgoingSnapshotIds: latest?.incidentIds ?? [],
    currentlyUnresolvedIds: live?.incidentIds ?? [],
    incomingOwner: lead,
  });

  return (
    <ShiftReplaySlot
      timeline={shiftTimeline}
      comparison={handoverComparison}
      scopeLabel={persona.label}
    >
    <div className={styles.stack}>
      {demo && <p className={styles.demoBanner} role="status">Demo fixture mode. The live handover is not mixed with these ids.</p>}
      {error && <p className={styles.inlineError} role="alert">{error}</p>}
      {notice && <p className={styles.note} role="status">{notice}</p>}
      <section className={styles.panel} aria-labelledby="boundary-heading">
        <h2 id="boundary-heading">Shift boundary</h2>
        <p>Plant zone {zone?.label}. Times below show that zone, with UTC on demand.</p>
        <p>{lead ? `Incoming assignment owner ${lead}.` : "No incoming lead is assigned for the current window."}</p>
        <p>Unowned work stays on the supervisor queue. Acceptance never closes an incident.</p>
        <p><Link href="/agent">Open Studio voice</Link>. Studio keeps its own session and does not read this handover.</p>
      </section>
      <section className={styles.panel} aria-labelledby="live-heading">
        <h2 id="live-heading">Current live open set</h2>
        {(live?.groups.length ?? 0) === 0 && <p>No open incidents for {persona.site}.</p>}
        {live?.groups.map((group) => (
          <article key={group.ownerId ?? "unowned"}>
            <h3>{group.unowned || !group.ownerId ? "Unowned → Supervisor Queue" : ownerLabel({ owner: null, ownerId: group.ownerId })}</h3>
            <ul>
              {group.incidentIds.map((incidentId) => {
                const row = lookup(incidentId);
                const frozen = live.openIncidents.find((item) => item.incidentId === incidentId);
                return (
                  <li key={incidentId}>
                    <Link href={`/incidents/${incidentId}`}>{row?.assetCode || frozen?.assetId || incidentId}</Link>
                    <span className={styles.mono}> {incidentId}</span>
                    <span> · owner {frozen?.ownerId || "none"} · {frozen?.state || row?.state}</span>
                    {row?.alerts[0]?.summary.ta && <p className={styles.alertText} lang="ta">{row.alerts[0].summary.ta}</p>}
                    {row?.alerts[0]?.summary.en && <><p className={styles.alertText} lang="en">{row.alerts[0].summary.en}</p><AlertPlayback message={row.alerts[0].summary.en} /></>}
                  </li>
                );
              })}
            </ul>
          </article>
        ))}
        {canWrite ? (
          <form className={styles.stack} onSubmit={(event) => { event.preventDefault(); void freeze(); }}>
            <label className={styles.field}>Shift end
              <input type="datetime-local" value={shiftEnd} onChange={(event) => setShiftEnd(event.target.value)} />
            </label>
            <button className={styles.primary} type="submit" disabled={!!busy}>Freeze handover snapshot</button>
          </form>
        ) : <p className={styles.note}>Only a supervisor can freeze or accept a handover. You can still read the open list.</p>}
      </section>
      <section className={styles.panel} aria-labelledby="frozen-heading">
        <h2 id="frozen-heading">Frozen outgoing snapshot</h2>
        {(data?.items.length ?? 0) === 0 && <p>No snapshot has been frozen on this site yet.</p>}
        {delta && (
          <dl className={styles.facts}>
            <div><dt>Still open</dt><dd>{delta.stillOpen.join(", ") || "none"}</dd></div>
            <div><dt>New since snapshot</dt><dd>{delta.newSince.join(", ") || "none"}</dd></div>
            <div><dt>Reassigned</dt><dd>{delta.reassigned.join(", ") || "none"}</dd></div>
            <div><dt>Closed since snapshot</dt><dd>{delta.closedSince.join(", ") || "none"}</dd></div>
          </dl>
        )}
        <ul>
          {(data?.items ?? []).map((item) => (
            <li key={item.handoverId}>
              <strong className={styles.mono}>{item.handoverId}</strong>
              <p>Shift end {item.shiftEnd ? <TimeLabel iso={item.shiftEnd} zone={zone?.iana} /> : "not set"}. Outgoing open ids: {item.incidentIds.join(", ") || "none"}.</p>
              <p>{item.acceptedAt ? `Incoming owner ${item.acceptedBy} accepted at ` : "Not accepted yet. No incoming acceptance is recorded."}{item.acceptedAt && <TimeLabel iso={item.acceptedAt} zone={zone?.iana} />}</p>
              <ul>
                {item.openIncidents.map((open) => (
                  <li key={open.incidentId}>{open.incidentId} · owner {open.ownerId || "unowned"} · {open.state}</li>
                ))}
              </ul>
              {canWrite && (
                <button className={styles.secondaryBtn} type="button" disabled={!!busy} onClick={() => void accept(item.handoverId || "")}>
                  Accept handover
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
    </ShiftReplaySlot>
  );
}
