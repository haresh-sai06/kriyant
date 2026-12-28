"use client";

import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, FileAudio2, Radio, Volume2 } from "lucide-react";
import {
  SUPPORTED_LANGUAGES,
  createHandover,
  fetchHandovers,
  fetchIncidents,
  formatInr,
  generateHandoverBrief,
  patchIncident,
  subscribeOrgChanged,
  type DataSourceMode,
  type HandoverRecord,
  type IncidentRecord,
} from "@/lib/twinApi";
import { IncidentSlot } from "@/components/spatial/IncidentSlot";
import type { UnifiedIncidentRecord } from "@/lib/spatial/incidents";
import {TwinMark} from "@/components/twins/TwinMark";
import styles from "@/components/twins/twins.module.css";

export default function OperationsPage() {
  const [incidents, setIncidents] = useState<IncidentRecord[]>([]);
  const [handovers, setHandovers] = useState<HandoverRecord[]>([]);
  const [source, setSource] = useState<DataSourceMode>("LIVE");
  const [loading, setLoading] = useState(true);
  const [language, setLanguage] = useState("en-IN");
  const [fromShift, setFromShift] = useState("");
  const [toShift, setToShift] = useState("");
  const [shiftNote, setShiftNote] = useState("");
  const [briefBusy, setBriefBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [iRes, hRes] = await Promise.all([fetchIncidents(), fetchHandovers()]);
    setIncidents(iRes.incidents);
    setHandovers(hRes.handovers);
    setSource(iRes.source === "OFFLINE" || hRes.source === "OFFLINE" ? "OFFLINE" : "LIVE");
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
    return subscribeOrgChanged(() => { void loadData(); });
  }, [loadData]);

  const updateIncident = async (id: string, status: IncidentRecord["status"]) => {
    const res = await patchIncident(id, { status });
    if (!res.ok) {
      setNotice(`Incident update failed: ${res.error}`);
      return;
    }
    setNotice(`Incident ${id} marked ${status}.`);
    void loadData();
  };

  const handleCreateHandover = async () => {
    setBriefBusy(true);
    setNotice(null);
    let summaryText = shiftNote.trim();
    let audioBase64: string | null = null;
    if (!summaryText) {
      const brief = await generateHandoverBrief(language, shiftNote);
      if (brief.ok && brief.summary) {
        summaryText = brief.summary;
        audioBase64 = brief.audioBase64 ?? null;
      } else {
        setNotice(`Could not generate brief: ${brief.error ?? "enter summary notes manually"}`);
        setBriefBusy(false);
        return;
      }
    }
    const saved = await createHandover({
      from_shift: fromShift,
      to_shift: toShift,
      language_code: language,
      summary: summaryText,
      audio_base64: audioBase64,
    });
    if (!saved.ok) {
      setNotice(`Could not save handover: ${saved.error}`);
    } else {
      setShiftNote("");
      setNotice("Shift handover saved to database.");
      if (audioBase64) setAudioUrl(`data:audio/wav;base64,${audioBase64}`);
      void loadData();
    }
    setBriefBusy(false);
  };

  const [search,setSearch]=useState("");
  const [status,setStatus]=useState("");
  const matches=incidents.filter(i=>(!status||i.status===status)&&
    [i.id,i.assetId,i.title,i.triggerReason,i.sapNotificationId].join(" ").toLowerCase().includes(search.trim().toLowerCase()));
  const openCount = incidents.filter((i) => i.status === "open").length;
  const ackCount = incidents.filter((i) => i.status === "acknowledged").length;

  const spatialIncidents: UnifiedIncidentRecord[] = incidents.map((inc) => ({
    id: inc.id,
    source: "enterprise",
    scopeId: "enterprise-org",
    revision: 1,
    title: inc.title,
    whatHappened: inc.title,
    assetId: inc.assetId,
    assetName: inc.assetName || inc.assetId,
    assetOnline: source === "LIVE",
    lineOrArea: "Enterprise",
    evidenceTime: inc.detectedAt,
    updatedAt: inc.detectedAt,
    freshness: source === "LIVE" ? "fresh" : "offline-evidence",
    severity: inc.severity === "critical" ? "critical" : inc.severity === "high" ? "high" : "medium",
    lifecycleState:
      inc.status === "resolved"
        ? "resolved"
        : inc.status === "acknowledged"
          ? "acknowledged"
          : "open",
    ownerId: inc.assignedTo || null,
    ownerLabel: inc.assignedTo || null,
    technicianOnlyClose: false,
    observedFacts: [],
    advisories: inc.triggerReason
      ? [{ kind: "suggested-explanation", text: inc.triggerReason, sourceLabel: "Enterprise trigger summary" }]
      : [],
    supportingLessonIds: [],
    findings: null,
    erpTicketState:
      inc.sapSyncStatus === "synced"
        ? "synced"
        : inc.sapNotificationId
          ? "sap-draft"
          : "none",
    erpTicketRef: inc.sapNotificationId ?? null,
    traceHref: `/machine-twin?asset=${encodeURIComponent(inc.assetId)}`,
    deepLinkHref: "/operations",
    isDemoFixture: false,
  }));

  return (
    <IncidentSlot
      records={spatialIncidents}
      scopeLabel={`Enterprise (${source})`}
      sourceHeading="Enterprise Incidents (/v1/enterprise/incidents)"
    >
    <div className={styles.page} data-studio="operations">
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>INCIDENTS & SHIFT CONTINUITY</span>
            <span className={`${styles.badge} ${source === "LIVE" ? styles.badgeLive : styles.badgeCritical}`}>{source}</span>
          </div>
          <h1 className={styles.title}>Incidents & handovers</h1>
          <p className={styles.subtitle}>Triage incidents, check SAP notifications and brief the next shift.</p>
        </div>
        <TwinMark surface="operations"/>
      </header>

      {notice && <div className={styles.notice} style={{ marginBottom: 14 }}><span>{notice}</span></div>}

      <div className={styles.kpiRow}>
        <div className={styles.kpiCell}><div className={styles.kpiLabel}>Open Incidents</div><div className={styles.kpiValue} style={{ color: openCount > 0 ? "var(--t-accent)" : undefined }}>{openCount}</div></div>
        <div className={styles.kpiCell}><div className={styles.kpiLabel}>Acknowledged</div><div className={styles.kpiValue}>{ackCount}</div></div>
        <div className={styles.kpiCell}><div className={styles.kpiLabel}>SAP Synced</div><div className={styles.kpiValue}>{incidents.filter((i) => i.sapSyncStatus === "synced").length}</div></div>
        <div className={styles.kpiCell}><div className={styles.kpiLabel}>Handover Briefs</div><div className={styles.kpiValue}>{handovers.length}</div></div>
      </div>

      <div className={styles.panel} style={{ marginBottom: 14 }}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}><AlertTriangle size={13} /> Incident Command Center</h2>
          <span className={styles.badge}>SAP S/4HANA</span>
        </div>
        <div className={styles.reviewBar}>
          <input type="search" className={styles.input} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Find incident, asset or SAP number" aria-label="Find incident, asset or SAP number"/>
          <select className={styles.select} value={status} onChange={e=>setStatus(e.target.value)} aria-label="Filter by status">
            <option value="">All statuses</option><option value="open">Open</option><option value="acknowledged">Acknowledged</option><option value="resolved">Resolved</option>
          </select>
          <small role="status">{matches.length} of {incidents.length}</small>
          {(status||search)&&<button className={styles.btn} onClick={()=>{setSearch("");setStatus("")}}>Reset filters</button>}
        </div>
        {!loading && incidents.length === 0 ? (
          <div className={styles.panelBody} style={{ padding: "28px 18px" }}>
            <div className={styles.muted}>No incidents recorded in this workspace.</div>
          </div>
        ) : (
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr><th>Incident</th><th>Asset & Trigger</th><th>SAP Notification</th><th>Status</th><th>Lifecycle</th></tr>
              </thead>
              <tbody>
                {!matches.length&&!loading&&<tr><td colSpan={5}>No matching incidents.</td></tr>}
                {matches.map((inc) => (
                  <tr key={inc.id}>
                    <td>
                      <strong className={styles.num}>{inc.id}</strong>
                      <div className={styles.muted} style={{ fontSize: 11 }}>{inc.detectedAt}</div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{inc.title}</div>
                      <div className={styles.muted} style={{ fontSize: 12 }}>
                        {inc.assetId} · {inc.triggerReason}
                        {inc.costPerHrInr > 0 ? ` · ${formatInr(inc.costPerHrInr)}/hr` : ""}
                      </div>
                    </td>
                    <td className={styles.num}>{inc.sapNotificationId}</td>
                    <td><span className={`${styles.badge} ${inc.status === "open" ? styles.badgeCritical : inc.status === "acknowledged" ? styles.badgeAccent : styles.badgeLive}`}>{inc.status}</span></td>
                    <td>
                      <div className={styles.row} style={{ gap: 5 }}>
                        <button type="button" className={`${styles.btn} ${styles.btnSm}`} disabled={inc.status !== "open"} onClick={() => updateIncident(inc.id, "acknowledged")}>Ack</button>
                        <button type="button" className={`${styles.btn} ${styles.btnSm} ${styles.btnPrimary}`} disabled={inc.status !== "acknowledged"} onClick={() => updateIncident(inc.id, "resolved")}>
                          <CheckCircle2 size={10} /> Resolve
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className={styles.splitMain}>
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}><FileAudio2 size={13} /> Shift Handover Log</h2>
          </div>
          <div className={styles.panelBody}>
            {!loading && handovers.length === 0 ? (
              <div className={styles.muted}>No shift handovers recorded yet. Compose one on the right.</div>
            ) : (
              <div className={styles.stack}>
                {handovers.map((h) => (
                  <div key={h.id} style={{ border: "1px solid var(--t-rule)", padding: 14, background: "var(--t-subtle)" }}>
                    <div className={styles.between} style={{ marginBottom: 6 }}>
                      <div className={styles.row}>
                        <strong className={styles.num}>{h.id}</strong>
                        <span className={styles.badge}>{h.shiftFrom} → {h.shiftTo}</span>
                        <span className={styles.badge}>{h.language}</span>
                      </div>
                      <span className={styles.muted}>{h.createdAt}</span>
                    </div>
                    <p style={{ fontSize: 13, lineHeight: 1.5, margin: "6px 0" }}>{h.summary}</p>
                    {h.openRisks.map((risk,index)=><p key={index} className={styles.muted}>{risk}</p>)}
                    {h.audioBase64 && (
                      <button type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setAudioUrl(`data:audio/wav;base64,${h.audioBase64}`)}>
                        <Volume2 size={11} /> Play Audio
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h3 id="handover" className={styles.panelTitle}><Radio size={13} /> Create Shift Handover</h3>
          </div>
          <div className={styles.panelBody}>
            <div className={styles.stack}>
              <div className={styles.grid2}>
                <div><label className={styles.label}>From Shift</label><input className={styles.input} aria-label="From shift" value={fromShift} onChange={(e) => setFromShift(e.target.value)} /></div>
                <div><label className={styles.label}>To Shift</label><input className={styles.input} aria-label="To shift" value={toShift} onChange={(e) => setToShift(e.target.value)} /></div>
              </div>
              <div>
                <label className={styles.label}>Language</label>
                <select className={styles.select} value={language} onChange={(e) => setLanguage(e.target.value)}>
                  {SUPPORTED_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
                </select>
              </div>
              <div>
                <label className={styles.label}>Handover Summary / Notes (leave blank to auto-draft via Token Factory)</label>
                <textarea className={styles.textarea} aria-label="Handover notes" value={shiftNote} onChange={(e) => setShiftNote(e.target.value)} placeholder="Summarize open risks, maintenance progress, or leave empty to generate via AI…" />
              </div>
              <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={briefBusy || !fromShift.trim() || !toShift.trim() || fromShift.trim()===toShift.trim()} onClick={handleCreateHandover}>
                <Volume2 size={13} /> {briefBusy ? "Saving…" : shiftNote.trim() ? "Save Shift Handover" : "Generate AI Brief & Save"}
              </button>
              {audioUrl && <audio controls src={audioUrl} style={{ width: "100%", height: 34 }} />}
            </div>
          </div>
        </div>
      </div>
    </div>
    </IncidentSlot>
  );
}
