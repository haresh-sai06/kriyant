"use client";

import React, { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, FileAudio2, Radio, Volume2 } from "lucide-react";
import {
  SEED_HANDOVERS,
  SEED_INCIDENTS,
  SUPPORTED_LANGUAGES,
  fetchHandovers,
  fetchIncidents,
  formatInr,
  generateHandoverBrief,
  synthesizeToneWavDataUrl,
  type DataSourceMode,
  type HandoverRecord,
  type IncidentRecord,
} from "@/lib/twinApi";
import styles from "@/components/twins/twins.module.css";

export default function OperationsPage() {
  const [incidents, setIncidents] = useState<IncidentRecord[]>(SEED_INCIDENTS);
  const [handovers, setHandovers] = useState<HandoverRecord[]>(SEED_HANDOVERS);
  const [source, setSource] = useState<DataSourceMode>("DEMO FALLBACK");
  const [language, setLanguage] = useState("ta-IN");
  const [shiftNote, setShiftNote] = useState("");
  const [briefBusy, setBriefBusy] = useState(false);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const [iRes, hRes] = await Promise.all([fetchIncidents(), fetchHandovers()]);
      if (!active) return;
      setIncidents(iRes.incidents);
      setHandovers(hRes.handovers);
      setSource(iRes.source === "LIVE" || hRes.source === "LIVE" ? "LIVE" : "DEMO FALLBACK");
    })();
    return () => { active = false; };
  }, []);

  const updateIncident = (id: string, status: IncidentRecord["status"]) => {
    setIncidents((prev) =>
      prev.map((inc) =>
        inc.id === id
          ? {
              ...inc,
              status,
              acknowledgedBy: status === "acknowledged" ? "Meena Narayanan" : inc.acknowledgedBy,
              resolvedNote: status === "resolved" ? "Verified post-maintenance baseline within calibrated limits." : inc.resolvedNote,
            }
          : inc
      )
    );
  };

  const handleGenerateBrief = async () => {
    setBriefBusy(true);
    const brief = await generateHandoverBrief(language, shiftNote);
    setHandovers((prev) => [brief, ...prev]);
    setShiftNote("");
    if (brief.audioBase64) {
      setAudioUrl(`data:${brief.audioMime ?? "audio/wav"};base64,${brief.audioBase64}`);
    } else {
      setAudioUrl(synthesizeToneWavDataUrl(0.7));
    }
    setBriefBusy(false);
  };

  const openCount = incidents.filter((i) => i.status === "open").length;
  const ackCount = incidents.filter((i) => i.status === "acknowledged").length;

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>INCIDENTS & SHIFT CONTINUITY</span>
            <span className={`${styles.badge} ${source === "LIVE" ? styles.badgeLive : styles.badgeMuted}`}>
              {source}
            </span>
          </div>
          <h1 className={styles.title}>Operations Command & Shift Handover</h1>
          <p className={styles.subtitle}>
            Blast-radius enriched incidents synchronized with SAP S/4HANA maintenance notifications, plus multilingual spoken shift handovers via Token Factory + Bulbul TTS.
          </p>
        </div>
      </header>

      <div className={styles.kpiRow}>
        <div className={styles.kpiCell}>
          <div className={styles.kpiLabel}>Open Incidents</div>
          <div className={styles.kpiValue} style={{ color: "var(--t-accent)" }}>{openCount}</div>
          <div className={styles.kpiSub}>Require acknowledgement</div>
        </div>
        <div className={styles.kpiCell}>
          <div className={styles.kpiLabel}>Acknowledged</div>
          <div className={styles.kpiValue}>{ackCount}</div>
          <div className={styles.kpiSub}>Assigned on-shift</div>
        </div>
        <div className={styles.kpiCell}>
          <div className={styles.kpiLabel}>SAP Synced</div>
          <div className={styles.kpiValue}>{incidents.filter((i) => i.sapSyncStatus === "synced").length}/{incidents.length}</div>
          <div className={styles.kpiSub}>OData API_MAINTNOTIFICATION</div>
        </div>
        <div className={styles.kpiCell}>
          <div className={styles.kpiLabel}>Handover Briefs</div>
          <div className={styles.kpiValue}>{handovers.length}</div>
          <div className={styles.kpiSub}>Cited & spoken-ready</div>
        </div>
      </div>

      {/* Incident Command Center */}
      <div className={styles.panel} style={{ marginBottom: 14 }}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}><AlertTriangle size={13} /> Incident Command Center</h2>
          <span className={styles.badge}>SAP S/4HANA SYNC</span>
        </div>
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Incident</th>
                <th>Asset & Trigger</th>
                <th>Blast-Radius Impact</th>
                <th>SAP Notification</th>
                <th>Status</th>
                <th>Lifecycle</th>
              </tr>
            </thead>
            <tbody>
              {incidents.map((inc) => (
                <tr key={inc.id}>
                  <td>
                    <strong className={styles.num}>{inc.id}</strong>
                    <div className={styles.muted} style={{ fontSize: 11 }}>{inc.detectedAt}</div>
                    <span className={`${styles.badge} ${inc.severity === "critical" ? styles.badgeCritical : inc.severity === "high" ? styles.badgeAccent : ""}`} style={{ marginTop: 4 }}>
                      {inc.severity}
                    </span>
                  </td>
                  <td style={{ maxWidth: 260 }}>
                    <div style={{ fontWeight: 600 }}>{inc.title}</div>
                    <div className={styles.muted} style={{ fontSize: 11.5 }}>{inc.assetId} · {inc.triggerReason}</div>
                  </td>
                  <td style={{ maxWidth: 240 }}>
                    <div style={{ fontSize: 12 }}>{inc.blastRadiusSummary}</div>
                    <div className={styles.num} style={{ fontSize: 11, color: "var(--t-accent)", marginTop: 2 }}>
                      {formatInr(inc.costPerHrInr)}/hr exposure
                    </div>
                  </td>
                  <td>
                    <div className={styles.num} style={{ fontWeight: 600 }}>{inc.sapNotificationId}</div>
                    <span className={`${styles.badge} ${inc.sapSyncStatus === "synced" ? styles.badgeLive : styles.badgeAccent}`} style={{ marginTop: 3 }}>
                      {inc.sapSyncStatus.replace("_", " ")}
                    </span>
                  </td>
                  <td>
                    <span className={`${styles.badge} ${inc.status === "open" ? styles.badgeCritical : inc.status === "acknowledged" ? styles.badgeAccent : styles.badgeLive}`}>
                      {inc.status}
                    </span>
                  </td>
                  <td>
                    <div className={styles.row} style={{ gap: 5 }}>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSm}`}
                        disabled={inc.status !== "open"}
                        onClick={() => updateIncident(inc.id, "acknowledged")}
                      >
                        Ack
                      </button>
                      <button
                        type="button"
                        className={`${styles.btn} ${styles.btnSm} ${styles.btnPrimary}`}
                        disabled={inc.status === "resolved"}
                        onClick={() => updateIncident(inc.id, "resolved")}
                      >
                        <CheckCircle2 size={10} /> Resolve
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Multilingual Spoken Shift Handover Studio */}
      <div className={styles.splitMain}>
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}><FileAudio2 size={13} /> Spoken Shift Handover Briefs</h2>
            <span className={styles.badge}>TOKEN FACTORY + BULBUL</span>
          </div>
          <div className={styles.panelBody}>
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
                  <p style={{ fontSize: 12.5, lineHeight: 1.5, margin: "6px 0 10px" }}>{h.summary}</p>
                  <div className={styles.grid2} style={{ marginBottom: 10 }}>
                    <div>
                      <div className={styles.label}>Open Risks</div>
                      <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, lineHeight: 1.5 }}>
                        {h.openRisks.map((r, i) => <li key={i}>{r}</li>)}
                      </ul>
                    </div>
                    <div>
                      <div className={styles.label}>Actions for Incoming Shift</div>
                      <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, lineHeight: 1.5 }}>
                        {h.actionsNextShift.map((a, i) => <li key={i}>{a}</li>)}
                      </ul>
                    </div>
                  </div>
                  <div className={styles.between} style={{ flexWrap: "wrap" }}>
                    <div className={styles.row} style={{ gap: 5 }}>
                      <span className={styles.label} style={{ margin: 0 }}>Citations:</span>
                      {h.citations.map((c) => <span key={c} className={styles.badge}>{c}</span>)}
                    </div>
                    <button
                      type="button"
                      className={`${styles.btn} ${styles.btnSm}`}
                      onClick={() => setAudioUrl(h.audioBase64 ? `data:${h.audioMime ?? "audio/wav"};base64,${h.audioBase64}` : synthesizeToneWavDataUrl(0.65))}
                    >
                      <Volume2 size={11} /> Play Bulbul Audio
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h3 className={styles.panelTitle}><Radio size={13} /> Compose New Shift Brief</h3>
          </div>
          <div className={styles.panelBody}>
            <div className={styles.stack}>
              <div>
                <label className={styles.label}>Target Briefing Language</label>
                <select className={styles.select} value={language} onChange={(e) => setLanguage(e.target.value)}>
                  {SUPPORTED_LANGUAGES.map((l) => (
                    <option key={l.code} value={l.code}>{l.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={styles.label}>Outgoing Supervisor Notes</label>
                <textarea
                  className={styles.textarea}
                  value={shiftNote}
                  onChange={(e) => setShiftNote(e.target.value)}
                  placeholder="Optional observation for incoming shift (e.g. bearing kit staged near Line A gate)…"
                />
              </div>
              <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={briefBusy} onClick={handleGenerateBrief}>
                <Volume2 size={13} /> {briefBusy ? "Generating Brief…" : "Generate Cited Brief + Audio"}
              </button>
              {audioUrl && (
                <div>
                  <div className={styles.label}>Bulbul TTS Playback</div>
                  <audio controls src={audioUrl} style={{ width: "100%", height: 34 }} />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
