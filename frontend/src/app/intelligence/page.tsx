"use client";

import React, { useEffect, useMemo, useState } from "react";
import { AlertCircle, BrainCircuit, Lock, Radar, Sparkles, TrendingDown } from "lucide-react";
import {
  INDUSTRIES,
  SEED_MACHINES,
  buildPredictionsFromMachines,
  computeLocalBlastRadius,
  fetchBlastRadius,
  fetchMachines,
  fetchPredictions,
  formatInr,
  generateAdaptationProposal,
  type AdaptationProposal,
  type BlastRadiusReport,
  type DataSourceMode,
  type IndustryId,
  type MachineAsset,
  type PredictionRecord,
} from "@/lib/twinApi";
import styles from "@/components/twins/twins.module.css";

export default function IntelligencePage() {
  const [machines, setMachines] = useState<MachineAsset[]>(SEED_MACHINES);
  const [predictions, setPredictions] = useState<PredictionRecord[]>(() => buildPredictionsFromMachines(SEED_MACHINES));
  const [source, setSource] = useState<DataSourceMode>("DEMO FALLBACK");
  const [selectedAssetId, setSelectedAssetId] = useState<string>("M-12");
  const [blast, setBlast] = useState<BlastRadiusReport>(() => computeLocalBlastRadius("M-12", SEED_MACHINES));

  const [adaptIndustry, setAdaptIndustry] = useState<IndustryId>("automotive");
  const [adaptDesc, setAdaptDesc] = useState("Dual-line EV stamping & robotic body assembly with Modbus TCP presses and OPC UA weld cells");
  const [proposal, setProposal] = useState<AdaptationProposal | null>(null);
  const [adaptBusy, setAdaptBusy] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const mRes = await fetchMachines();
      if (!active) return;
      setMachines(mRes.machines);
      const pRes = await fetchPredictions(mRes.machines);
      if (!active) return;
      setPredictions(pRes.predictions);
      setSource(pRes.source);
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    let active = true;
    fetchBlastRadius(selectedAssetId, machines).then((rep) => {
      if (active) setBlast(rep);
    });
    return () => { active = false; };
  }, [selectedAssetId, machines]);

  const selectedPred = useMemo(
    () => predictions.find((p) => p.assetId === selectedAssetId) ?? predictions[0],
    [predictions, selectedAssetId]
  );

  const handlePropose = async () => {
    setAdaptBusy(true);
    const out = await generateAdaptationProposal(adaptIndustry, adaptDesc);
    setProposal(out);
    setAdaptBusy(false);
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>PREDICTIVE INTELLIGENCE & IMPACT</span>
            <span className={`${styles.badge} ${source === "LIVE" ? styles.badgeLive : styles.badgeMuted}`}>
              {source}
            </span>
          </div>
          <h1 className={styles.title}>Intelligence, RUL & What-If Simulator</h1>
          <p className={styles.subtitle}>
            Fleet RUL rankings, EWMA/CUSUM/Z-Score drift workbench, root-cause evidence explorer, interactive failure blast-radius simulation, and Industry Adaptation Agent proposals.
          </p>
        </div>
      </header>

      {/* Interactive What-If Failure Blast-Radius Simulator */}
      <section className={styles.panel} style={{ marginBottom: 14, borderColor: "var(--t-ink)" }}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}><Radar size={13} /> Interactive What-If Failure Blast-Radius Simulator</h2>
          <div className={styles.row}>
            <span className={styles.muted} style={{ fontFamily: "var(--t-mono)", fontSize: 10.5 }}>SIMULATE FAILURE ON:</span>
            <select
              className={styles.select}
              style={{ width: 250, height: 28, padding: "0 8px" }}
              value={selectedAssetId}
              onChange={(e) => setSelectedAssetId(e.target.value)}
              aria-label="Select machine for blast-radius simulation"
            >
              {machines.map((m) => (
                <option key={m.id} value={m.id}>{m.id} · {m.name}</option>
              ))}
            </select>
            <span className={`${styles.badge} ${blast.severity === "critical" ? styles.badgeCritical : styles.badgeAccent}`}>
              {blast.severity} impact
            </span>
          </div>
        </div>
        <div className={styles.panelBody}>
          <div className={styles.kpiRow} style={{ marginBottom: 14 }}>
            <div className={styles.kpiCell}>
              <div className={styles.kpiLabel}>Total Exposure</div>
              <div className={styles.kpiValue} style={{ color: "var(--t-accent)" }}>{formatInr(blast.totalExposureInr)}</div>
              <div className={styles.kpiSub}>{blast.estimatedStoppageHours}h est. stoppage</div>
            </div>
            <div className={styles.kpiCell}>
              <div className={styles.kpiLabel}>Downtime Rate</div>
              <div className={styles.kpiValue}>{formatInr(blast.downtimeCostPerHrInr)}</div>
              <div className={styles.kpiSub}>per hour halted</div>
            </div>
            <div className={styles.kpiCell}>
              <div className={styles.kpiLabel}>Downstream Assets</div>
              <div className={styles.kpiValue}>{blast.downstreamAssets.length}</div>
              <div className={styles.kpiSub}>cascading line impact</div>
            </div>
            <div className={styles.kpiCell}>
              <div className={styles.kpiLabel}>Orders At Risk</div>
              <div className={styles.kpiValue}>{blast.ordersAtRisk.length}</div>
              <div className={styles.kpiSub}>production schedule exposure</div>
            </div>
          </div>

          <div className={styles.grid3}>
            <div style={{ border: "1px solid var(--t-rule)", padding: 12, background: "var(--t-subtle)" }}>
              <div className={styles.label}>Downstream Impact & Orders</div>
              {blast.downstreamAssets.length > 0 ? (
                blast.downstreamAssets.map((d) => (
                  <div key={d.id} className={styles.between} style={{ padding: "5px 0", borderBottom: "1px solid var(--t-rule)", fontSize: 12 }}>
                    <strong>{d.id} · {d.line}</strong>
                    <span className={styles.muted}>{d.impactType}</span>
                  </div>
                ))
              ) : (
                <div className={styles.muted}>No downstream equipment starved.</div>
              )}
              <div style={{ marginTop: 8 }}>
                {blast.ordersAtRisk.map((o) => (
                  <div key={o.id} style={{ fontSize: 12, marginTop: 4 }}>
                    <span className={styles.badge}>{o.id}</span> {o.product} · {formatInr(o.valueInr)}
                  </div>
                ))}
              </div>
            </div>

            <div style={{ border: "1px solid var(--t-rule)", padding: 12, background: "var(--t-subtle)" }}>
              <div className={styles.label}>Qualified On-Shift Technicians</div>
              {blast.qualifiedTechnicians.map((t) => (
                <div key={t.id} className={styles.between} style={{ padding: "5px 0", borderBottom: "1px solid var(--t-rule)", fontSize: 12 }}>
                  <span>
                    <strong>{t.name}</strong>
                    <span className={styles.muted}> · {t.shift} ({t.language})</span>
                  </span>
                  <span className={`${styles.badge} ${t.available ? styles.badgeLive : styles.badgeMuted}`}>
                    {t.available ? "ready" : "off-shift"}
                  </span>
                </div>
              ))}
            </div>

            <div style={{ border: "1px solid var(--t-rule)", padding: 12, background: "var(--t-subtle)" }}>
              <div className={styles.label}>Spare Parts & Repair Lessons</div>
              {blast.spareParts.map((sp) => (
                <div key={sp.id} className={styles.between} style={{ padding: "5px 0", borderBottom: "1px solid var(--t-rule)", fontSize: 12 }}>
                  <span>{sp.sku} ({sp.inStock}/{sp.required})</span>
                  <span className={`${styles.badge} ${sp.readiness === "ready" ? styles.badgeLive : sp.readiness === "low" ? styles.badgeAccent : styles.badgeCritical}`}>
                    {sp.readiness}
                  </span>
                </div>
              ))}
              <div style={{ marginTop: 8 }}>
                {blast.lessons.map((l) => (
                  <div key={l.id} style={{ fontSize: 11.5, marginTop: 4 }}>
                    <span className={`${styles.badge} ${l.verified ? styles.badgeLive : styles.badgeAccent}`}>{l.id}</span> {l.title}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Fleet RUL Rankings + Root Cause Explorer */}
      <div className={styles.splitMain} style={{ marginBottom: 14 }}>
        <div className={styles.panel}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}><TrendingDown size={13} /> Predictive Maintenance RUL Rankings</h2>
            <span className={styles.badge}>LOWEST RUL FIRST</span>
          </div>
          <div className={styles.tableWrap}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Asset</th>
                  <th>Health</th>
                  <th>RUL (CI Band)</th>
                  <th>Method</th>
                  <th>Drift</th>
                  <th>SAP Draft</th>
                </tr>
              </thead>
              <tbody>
                {predictions.map((p) => (
                  <tr
                    key={p.assetId}
                    className={p.assetId === selectedAssetId ? styles.rowSelected : undefined}
                    onClick={() => setSelectedAssetId(p.assetId)}
                    style={{ cursor: "pointer" }}
                  >
                    <td>
                      <strong className={styles.num}>{p.assetId}</strong>
                      <div className={styles.muted} style={{ fontSize: 11 }}>{p.assetName}</div>
                    </td>
                    <td className={styles.num}>{p.healthScore}%</td>
                    <td className={styles.num} style={{ color: p.rulHours < 60 ? "var(--t-accent)" : undefined, fontWeight: 600 }}>
                      {p.rulHours}h <span className={styles.muted} style={{ fontSize: 10.5 }}>[{p.rulLowHours}–{p.rulHighHours}]</span>
                    </td>
                    <td><span className={styles.badge}>{p.anomalyMethod}</span></td>
                    <td className={styles.num}>{p.driftScore.toFixed(2)}</td>
                    <td>
                      {p.sapDraftId ? (
                        <span className={`${styles.badge} ${styles.badgeAccent}`}>{p.sapDraftId}</span>
                      ) : (
                        <span className={styles.muted}>—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <aside className={styles.panel}>
          <div className={styles.panelHead}>
            <h3 className={styles.panelTitle}><AlertCircle size={13} /> Root Cause Evidence Explorer</h3>
            {selectedPred && <span className={styles.badge}>{selectedPred.assetId}</span>}
          </div>
          <div className={styles.panelBody}>
            {selectedPred && (
              <div className={styles.stack}>
                <div>
                  <div className={styles.label}>Primary Signal & Detector</div>
                  <div className={styles.row}>
                    <span className={styles.badge}>{selectedPred.primarySignal}</span>
                    <span className={`${styles.badge} ${styles.badgeAccent}`}>{selectedPred.anomalyMethod}</span>
                    <span className={styles.badge}>CONF {Math.round(selectedPred.confidence * 100)}%</span>
                  </div>
                </div>
                <div>
                  <div className={styles.label}>Hypothesis</div>
                  <p style={{ fontSize: 12.5, lineHeight: 1.5, margin: 0 }}>{selectedPred.rootCauseHypothesis}</p>
                </div>
                <div>
                  <div className={styles.label}>Recommended Action</div>
                  <p style={{ fontSize: 12.5, lineHeight: 1.5, margin: 0 }}>{selectedPred.recommendedAction}</p>
                </div>
                <div>
                  <div className={styles.label}>Grounded Citations</div>
                  <div className={styles.row} style={{ gap: 5 }}>
                    {selectedPred.evidenceCitations.map((c) => <span key={c} className={styles.badge}>{c}</span>)}
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* Industry Adaptation Agent Proposal Generator */}
      <section className={styles.panel}>
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}><BrainCircuit size={13} /> Industry Adaptation Agent</h2>
          <span className={`${styles.badge} ${styles.badgeAccent}`}>
            <Lock size={9} /> PENDING ENGINEER APPROVAL
          </span>
        </div>
        <div className={styles.panelBody}>
          <div className={styles.row} style={{ marginBottom: 12, alignItems: "flex-end" }}>
            <div style={{ width: 210 }}>
              <label className={styles.label}>Target Sector</label>
              <select className={styles.select} value={adaptIndustry} onChange={(e) => setAdaptIndustry(e.target.value as IndustryId)}>
                {INDUSTRIES.map((i) => <option key={i.id} value={i.id}>{i.label}</option>)}
              </select>
            </div>
            <div style={{ flex: 1, minWidth: 260 }}>
              <label className={styles.label}>Facility / Process Description</label>
              <input className={styles.input} value={adaptDesc} onChange={(e) => setAdaptDesc(e.target.value)} />
            </div>
            <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} disabled={adaptBusy} onClick={handlePropose}>
              <Sparkles size={13} /> {adaptBusy ? "Generating…" : "Generate Adaptation Proposal"}
            </button>
          </div>

          {proposal && (
            <div className={styles.grid3}>
              <div style={{ border: "1px solid var(--t-rule)", padding: 12, background: "var(--t-subtle)" }}>
                <div className={styles.label}>Proposed Twin Schemas</div>
                {proposal.proposedTwins.map((tw) => (
                  <div key={tw.assetName} style={{ padding: "6px 0", borderBottom: "1px solid var(--t-rule)", fontSize: 12 }}>
                    <strong>{tw.assetName}</strong> <span className={styles.badge}>{tw.archetype}</span>
                    <div className={styles.muted} style={{ fontSize: 11 }}>{tw.protocol} · {tw.signals.join(", ")}</div>
                  </div>
                ))}
              </div>
              <div style={{ border: "1px solid var(--t-rule)", padding: 12, background: "var(--t-subtle)" }}>
                <div className={styles.label}>Signal Mappings (Unapproved Limits)</div>
                {proposal.signalMappings.map((sm) => (
                  <div key={sm.rawTag} style={{ padding: "6px 0", borderBottom: "1px solid var(--t-rule)", fontSize: 12 }}>
                    <span className={styles.num}>{sm.rawTag} → {sm.canonicalSignal} ({sm.unit})</span>
                    <div><span className={`${styles.badge} ${styles.badgeAccent}`} style={{ marginTop: 3 }}>Pending Engineer Approval</span></div>
                  </div>
                ))}
              </div>
              <div style={{ border: "1px solid var(--t-rule)", padding: 12, background: "var(--t-subtle)" }}>
                <div className={styles.label}>Draft Monitoring Pipelines</div>
                {proposal.draftPipelines.map((dp) => (
                  <div key={dp.name} style={{ padding: "6px 0", borderBottom: "1px solid var(--t-rule)", fontSize: 12 }}>
                    <strong>{dp.name}</strong>
                    <div className={styles.muted} style={{ fontSize: 11 }}>{dp.trigger}</div>
                    <div className={styles.row} style={{ marginTop: 4, gap: 4 }}>
                      {dp.actions.map((a) => <span key={a} className={styles.badge}>{a}</span>)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
