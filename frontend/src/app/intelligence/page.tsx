"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { AlertCircle, BrainCircuit, Lock, Radar, Sparkles, TrendingDown } from "lucide-react";
import {
  INDUSTRIES,
  fetchBlastRadius,
  fetchMachines,
  fetchPredictions,
  formatInr,
  generateAdaptationProposal,
  subscribeOrgChanged,
  type AdaptationProposal,
  type BlastRadiusReport,
  type DataSourceMode,
  type IndustryId,
  type MachineAsset,
  type PredictionRecord,
} from "@/lib/twinApi";
import {TwinMark} from "@/components/twins/TwinMark";
import styles from "@/components/twins/twins.module.css";
import { ForecastSlot } from "@/components/spatial/ForecastSlot";
import { buildEnterpriseForecastItem, groupForecastBoard } from "@/lib/spatial/forecast";

export default function IntelligencePage() {
  const [machines, setMachines] = useState<MachineAsset[]>([]);
  const [rank,setRank]=useState("default");
  const [predictions, setPredictions] = useState<PredictionRecord[]>([]);
  const [source, setSource] = useState<DataSourceMode>("LIVE");
  const [loading, setLoading] = useState(true);
  const [selectedAssetId, setSelectedAssetId] = useState<string>("");
  const [blast, setBlast] = useState<BlastRadiusReport | null>(null);

  const [adaptIndustry, setAdaptIndustry] = useState<IndustryId>("automotive");
  const [adaptDesc, setAdaptDesc] = useState("");
  const [proposal, setProposal] = useState<AdaptationProposal | null>(null);
  const [adaptBusy, setAdaptBusy] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const mRes = await fetchMachines();
    setMachines(mRes.machines);
    const pRes = await fetchPredictions(mRes.machines);
    setPredictions(pRes.predictions);
    setSource(mRes.source === "OFFLINE" || pRes.source === "OFFLINE" ? "OFFLINE" : "LIVE");
    setSelectedAssetId((prev) =>
      mRes.machines.some((m) => m.id === prev) ? prev : mRes.machines[0]?.id ?? ""
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
    return subscribeOrgChanged(() => { void loadData(); });
  }, [loadData]);

  useEffect(() => {
    if (!selectedAssetId) {
      setBlast(null);
      return;
    }
    let active = true;
    void fetchBlastRadius(selectedAssetId).then((rep) => {
      if (active) setBlast(rep);
    });
    return () => { active = false; };
  }, [selectedAssetId]);

  const ranked=useMemo(()=>rank==="default"?predictions:[...predictions].sort((a,b)=>
    rank==="drift"?b.driftScore-a.driftScore:rank==="health"?a.healthScore-b.healthScore:a.rulHours-b.rulHours),[rank,predictions]);
  const selectedPred = useMemo(
    () => predictions.find((p) => p.assetId === selectedAssetId) ?? predictions[0] ?? null,
    [predictions, selectedAssetId]
  );

  const enterpriseBoard = useMemo(() => {
    const now = Date.now();
    const items = predictions.map((p) =>
      buildEnterpriseForecastItem(
        {
          assetId: p.assetId,
          assetName: p.assetName,
          scope: p.line || "Enterprise workspace",
          signalName: p.primarySignal,
          healthScore: p.healthScore,
          rulHours: p.rulHours,
          rulLowHours: p.rulLowHours,
          rulHighHours: p.rulHighHours,
          driftScore: p.driftScore,
          anomalyMethod: p.anomalyMethod,
          estimator: p.evidenceCitations?.[0] ?? null,
          draftSapNotificationId: p.sapDraftId ?? null,
        },
        now,
      ),
    );
    return groupForecastBoard("enterprise-predictive", items);
  }, [predictions]);

  const handlePropose = async () => {
    setAdaptBusy(true);
    const out = await generateAdaptationProposal(adaptIndustry, adaptDesc);
    setProposal(out);
    setAdaptBusy(false);
  };

  return (
    <div className={styles.page} data-studio="intelligence">
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>PREDICTIVE INTELLIGENCE & IMPACT</span>
            <span className={`${styles.badge} ${source === "LIVE" ? styles.badgeLive : styles.badgeCritical}`}>{source}</span>
          </div>
          <h1 className={styles.title}>Predictive maintenance</h1>
          <p className={styles.subtitle}>Compare forecasts and trace the impact of a machine stopping.</p>
        </div>
        <TwinMark surface="intelligence"/>
      </header>

      {!loading && machines.length === 0 ? (
        <div className={styles.panel} style={{ marginBottom: 14 }}>
          <div className={styles.panelBody} style={{ padding: "40px 24px", textAlign: "center" }}>
            <Radar size={26} color="var(--t-muted)" />
            <h2 style={{ fontSize: 22, fontWeight: 600, margin: "10px 0 6px" }}>No assets available for predictive analysis yet</h2>
            <p className={styles.muted} style={{ maxWidth: 460, margin: "0 auto 14px" }}>
              Onboard your organisation and connect live telemetry to populate RUL rankings and What-If failure simulations.
            </p>
            <Link href="/organisation?mode=onboarding" className={`${styles.btn} ${styles.btnPrimary}`}>Open Onboarding Wizard</Link>
          </div>
        </div>
      ) : (
        <>
          <section className={styles.panel} style={{ marginBottom: 14, borderColor: "var(--t-ink)" }}>
            <div className={styles.panelHead}>
              <h2 id="blast-radius" className={styles.panelTitle}><Radar size={13} /> Simulate a machine stop</h2>
              <div className={styles.row}>
                <select className={styles.select} style={{ width: 250, height: 28, padding: "0 8px" }} value={selectedAssetId} onChange={(e) => setSelectedAssetId(e.target.value)} aria-label="Select machine for blast-radius simulation">
                  {machines.map((m) => <option key={m.id} value={m.id}>{m.id} · {m.name}</option>)}
                </select>
                {blast && (
                  <span className={`${styles.badge} ${blast.severity === "critical" ? styles.badgeCritical : styles.badgeAccent}`}>{blast.severity} impact</span>
                )}
              </div>
            </div>
            {blast && (
              <div className={styles.panelBody}>
                <div className={styles.kpiRow} style={{ marginBottom: 12 }}>
                  <div className={styles.kpiCell}><div className={styles.kpiLabel}>Total Exposure</div><div className={styles.kpiValue} style={{ color: "var(--t-accent)" }}>{blast.totalExposureInr > 0 ? formatInr(blast.totalExposureInr) : "—"}</div></div>
                  <div className={styles.kpiCell}><div className={styles.kpiLabel}>Downtime Rate</div><div className={styles.kpiValue}>{blast.downtimeCostPerHrInr > 0 ? formatInr(blast.downtimeCostPerHrInr) : "—"}</div></div>
                  <div className={styles.kpiCell}><div className={styles.kpiLabel}>Downstream Assets</div><div className={styles.kpiValue}>{blast.downstreamAssets.length}</div></div>
                  <div className={styles.kpiCell}><div className={styles.kpiLabel}>Orders At Risk</div><div className={styles.kpiValue}>{blast.ordersAtRisk.length}</div></div>
                </div>
                <div className={styles.grid3}>
                  <div style={{ border: "1px solid var(--t-rule)", padding: 12, background: "var(--t-subtle)" }}>
                    <div className={styles.label}>Downstream Dependencies</div>
                    {blast.downstreamAssets.length > 0 ? blast.downstreamAssets.map((d) => (
                      <div key={d.id} className={styles.between} style={{ padding: "4px 0", fontSize: 12 }}><strong>{d.id}</strong><span className={styles.muted}>{d.impactType}</span></div>
                    )) : <div className={styles.muted}>No downstream equipment linked.</div>}
                  </div>
                  <div style={{ border: "1px solid var(--t-rule)", padding: 12, background: "var(--t-subtle)" }}>
                    <div className={styles.label}>On-Shift Technicians</div>
                    {blast.qualifiedTechnicians.length > 0 ? blast.qualifiedTechnicians.map((t) => (
                      <div key={t.id} style={{ fontSize: 12, padding: "4px 0" }}>{t.name} · {t.shift}</div>
                    )) : <div className={styles.muted}>No shifts linked yet.</div>}
                  </div>
                  <div style={{ border: "1px solid var(--t-rule)", padding: 12, background: "var(--t-subtle)" }}>
                    <div className={styles.label}>Spare Parts & Lessons</div>
                    {blast.spareParts.length > 0 ? blast.spareParts.map((sp) => (
                      <div key={sp.id} className={styles.between} style={{ fontSize: 12, padding: "4px 0" }}><span>{sp.sku}</span><span className={styles.badge}>{sp.readiness}</span></div>
                    )) : <div className={styles.muted}>No spare parts linked yet.</div>}
                  </div>
                </div>
              </div>
            )}
          </section>

          <ForecastSlot board={enterpriseBoard}>
          <div className={styles.splitMain} style={{ marginBottom: 14 }}>
            <div className={styles.panel}>
              <div className={styles.panelHead}>
                <h2 id="drift" className={styles.panelTitle}><TrendingDown size={13} /> Maintenance forecasts</h2>
                <select className={styles.select} value={rank} onChange={e=>setRank(e.target.value)} aria-label="Sort forecasts">
                  <option value="default">Default order</option><option value="life">Shortest life first</option>
                  <option value="health">Lowest health first</option><option value="drift">Highest drift first</option>
                </select>
                <span className={styles.badge}>{predictions.length} FORECASTS</span>
              </div>
              {predictions.length === 0 ? (
                <div className={styles.panelBody}><div className={styles.muted}>No predictive forecasts computed yet. Ingest telemetry to generate live EWMA/CUSUM/RUL rankings.</div></div>
              ) : (
                <div className={styles.tableWrap}>
                  <table className={styles.table}>
                    <thead><tr><th>Asset</th><th>Signal</th><th>Health</th><th>RUL (CI)</th><th>Drift</th><th>SAP Draft</th></tr></thead>
                    <tbody>
                      {ranked.map((p, idx) => (
                        <tr key={`${p.assetId}-${p.primarySignal}-${idx}`} onClick={() => setSelectedAssetId(p.assetId)} style={{ cursor: "pointer" }} className={p.assetId === selectedAssetId ? styles.rowSelected : undefined}>
                          <td><strong className={styles.num}>{p.assetId}</strong></td>
                          <td className={styles.num}>{p.primarySignal}</td>
                          <td className={styles.num}>{p.healthScore}%<progress className={styles.orderProgress} aria-label="Machine health" max={100} value={p.healthScore}/></td>
                          <td className={styles.num}>{p.rulHours}h <span className={styles.muted}>[{p.rulLowHours}–{p.rulHighHours}]</span></td>
                          <td className={styles.num}>{p.driftScore.toFixed(2)}</td>
                          <td>{p.sapDraftId ? <span className={`${styles.badge} ${styles.badgeAccent}`}>{p.sapDraftId}</span> : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <aside className={styles.panel}>
              <div className={styles.panelHead}><h3 className={styles.panelTitle}><AlertCircle size={13} /> Root Cause Explorer</h3></div>
              <div className={styles.panelBody}>
                {selectedPred ? (
                  <div className={styles.stack}>
                    <div className={styles.row}><span className={styles.badge}>{selectedPred.primarySignal}</span><span className={styles.badge}>{selectedPred.anomalyMethod}</span></div>
                    <p style={{ fontSize: 13, margin: 0 }}>{selectedPred.rootCauseHypothesis || "No excursion detected."}</p>
                    <p className={styles.muted} style={{ fontSize: 12, margin: 0 }}>{selectedPred.recommendedAction}</p>
                  </div>
                ) : (
                  <div className={styles.muted}>Select a forecast row to inspect root cause evidence.</div>
                )}
              </div>
            </aside>
          </div>
          </ForecastSlot>
        </>
      )}

      <section className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 id="adapt" className={styles.panelTitle}><BrainCircuit size={13} /> Industry Adaptation Agent</h2>
          <span className={`${styles.badge} ${styles.badgeAccent}`}><Lock size={9} /> PENDING ENGINEER APPROVAL</span>
        </div>
        <div className={styles.panelBody}>
          <div className={styles.row} style={{ marginBottom: 12, alignItems: "flex-end" }}>
            <div style={{ width: 210 }}>
              <label className={styles.label}>Target Sector</label>
              <select className={styles.select} value={adaptIndustry} onChange={(e) => setAdaptIndustry(e.target.value as IndustryId)}>
                {INDUSTRIES.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
              </select>
            </div>
            <div style={{ flex: 1, minWidth: 240 }}>
              <label className={styles.label}>Facility / Process Description</label>
              <input className={styles.input} value={adaptDesc} onChange={(e) => setAdaptDesc(e.target.value)} placeholder="Describe your plant lines, equipment, and protocols…" />
            </div>
            <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={adaptBusy || !adaptDesc.trim()} onClick={handlePropose}>
              <Sparkles size={13} /> {adaptBusy ? "Generating…" : "Generate Proposal"}
            </button>
          </div>
          {proposal?.error && <div className={styles.notice}><span>{proposal.error}</span></div>}
          {proposal && !proposal.error && (
            <div className={styles.grid3}>
              <div style={{ border: "1px solid var(--t-rule)", padding: 12, background: "var(--t-subtle)" }}>
                <div className={styles.label}>Proposed Twin Schemas</div>
                {proposal.proposedTwins.map((tw) => <div key={tw.assetName} style={{ fontSize: 12, padding: "4px 0" }}><strong>{tw.assetName}</strong> ({tw.archetype})</div>)}
              </div>
              <div style={{ border: "1px solid var(--t-rule)", padding: 12, background: "var(--t-subtle)" }}>
                <div className={styles.label}>Signal Mappings</div>
                {proposal.signalMappings.map((sm) => <div key={sm.rawTag} style={{ fontSize: 12, padding: "4px 0" }}>{sm.rawTag} → {sm.canonicalSignal}</div>)}
              </div>
              <div style={{ border: "1px solid var(--t-rule)", padding: 12, background: "var(--t-subtle)" }}>
                <div className={styles.label}>Draft Pipelines</div>
                {proposal.draftPipelines.map((dp) => <div key={dp.name} style={{ fontSize: 12, padding: "4px 0" }}><strong>{dp.name}</strong></div>)}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
