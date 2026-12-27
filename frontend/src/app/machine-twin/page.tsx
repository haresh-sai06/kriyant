"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Activity, Cpu, Link2, Sparkles } from "lucide-react";
import TelemetryChart from "@/components/twins/TelemetryChart";
import SimulatorPanel from "@/components/twins/SimulatorPanel";
import TwinSynthesizer from "@/components/twins/TwinSynthesizer";
import {
  SEED_MACHINES,
  fetchMachines,
  formatInr,
  type DataSourceMode,
  type FaultType,
  type MachineAsset,
} from "@/lib/twinApi";
import styles from "@/components/twins/twins.module.css";

export default function MachineTwinPage() {
  const [machines, setMachines] = useState<MachineAsset[]>(SEED_MACHINES);
  const [source, setSource] = useState<DataSourceMode>("DEMO FALLBACK");
  const [selectedId, setSelectedId] = useState<string>(SEED_MACHINES[0].id);
  const [synthOpen, setSynthOpen] = useState(false);
  const [banner, setBanner] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetchMachines().then((res) => {
      if (!active) return;
      setMachines(res.machines);
      setSource(res.source);
    });
    return () => { active = false; };
  }, []);

  const selected = useMemo(
    () => machines.find((m) => m.id === selectedId) ?? machines[0],
    [machines, selectedId]
  );

  const handleFaultApplied = (fault: FaultType, message: string) => {
    setBanner(message);
    setMachines((prev) =>
      prev.map((m) => {
        if (m.id !== selected.id) return m;
        if (fault === "reset") {
          return { ...m, healthScore: 93, rulHours: 420, rulLowHours: 360, rulHighHours: 490, driftScore: 0.12, status: "healthy", activeFault: null };
        }
        const severe = fault === "thermal_runaway" || fault === "sustained_breach";
        return {
          ...m,
          healthScore: severe ? 48 : 66,
          rulHours: severe ? 16 : 39,
          rulLowHours: severe ? 9 : 28,
          rulHighHours: severe ? 25 : 54,
          driftScore: severe ? 0.92 : 0.78,
          status: severe ? "critical" : "warning",
          activeFault: fault,
        };
      })
    );
  };

  const handleMaterialized = (created: MachineAsset[], msg: string) => {
    setMachines((prev) => [...prev, ...created]);
    if (created[0]) setSelectedId(created[0].id);
    setBanner(msg);
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>ASSET DIGITAL TWINS</span>
            <span className={`${styles.badge} ${source === "LIVE" ? styles.badgeLive : styles.badgeMuted}`}>
              {source}
            </span>
          </div>
          <h1 className={styles.title}>Machine Twin Telemetry & RUL</h1>
          <p className={styles.subtitle}>
            Multi-signal live instrumentation, operating limit bands, connector provenance, dependency links, and fault injection simulator.
          </p>
        </div>
        <div className={styles.headerActions}>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setSynthOpen(true)}>
            <Sparkles size={13} /> Synthesize New 3D Twin
          </button>
        </div>
      </header>

      {banner && (
        <div className={styles.notice} style={{ marginBottom: 14 }}>
          <Activity size={14} color="var(--t-accent)" />
          <span>{banner}</span>
        </div>
      )}

      {/* Embedded Simulator Control Bar */}
      <div style={{ marginBottom: 14 }}>
        <SimulatorPanel assetId={selected.id} onFaultApplied={handleFaultApplied} />
      </div>

      <div className={styles.splitSide}>
        {/* Fleet Selector */}
        <aside className={styles.panel}>
          <div className={styles.panelHead}>
            <h2 className={styles.panelTitle}><Cpu size={13} /> Asset Fleet ({machines.length})</h2>
          </div>
          <div>
            {machines.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`${styles.listItem} ${m.id === selected.id ? styles.listItemActive : ""}`}
                onClick={() => setSelectedId(m.id)}
              >
                <div style={{ minWidth: 0 }}>
                  <div className={styles.num} style={{ fontSize: 12, fontWeight: 650 }}>
                    {m.id} · {m.code}
                  </div>
                  <div className={styles.muted} style={{ fontSize: 11, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {m.name}
                  </div>
                </div>
                <div style={{ textAlign: "right", flexShrink: 0 }}>
                  <div className={styles.num} style={{ fontSize: 13, fontWeight: 650, color: m.healthScore < 72 ? "var(--t-accent)" : undefined }}>
                    {m.healthScore}%
                  </div>
                  <div className={styles.muted} style={{ fontSize: 10, fontFamily: "var(--t-mono)" }}>
                    {m.rulHours}h
                  </div>
                </div>
              </button>
            ))}
          </div>
        </aside>

        {/* Main Asset Detail */}
        <div className={styles.stack}>
          <div className={styles.panel}>
            <div className={styles.panelHead}>
              <div>
                <div className={styles.kicker} style={{ marginBottom: 2 }}>
                  {selected.site} · {selected.department} · {selected.line}
                </div>
                <h2 style={{ fontSize: 19, fontWeight: 650, margin: 0 }}>{selected.name}</h2>
              </div>
              <div className={styles.row}>
                <span className={styles.badge}>
                  <Link2 size={10} /> {selected.protocol} · {selected.endpoint}
                </span>
                <span className={`${styles.badge} ${selected.status === "critical" ? styles.badgeCritical : selected.status === "warning" ? styles.badgeAccent : styles.badgeLive}`}>
                  {selected.status}
                </span>
              </div>
            </div>

            <div className={styles.panelBody}>
              <div className={styles.kpiRow} style={{ marginBottom: 14 }}>
                <div className={styles.kpiCell}>
                  <div className={styles.kpiLabel}>Health Score</div>
                  <div className={styles.kpiValue} style={{ color: selected.healthScore < 72 ? "var(--t-accent)" : undefined }}>
                    {selected.healthScore}<span style={{ fontSize: 13 }}>/100</span>
                  </div>
                  <div className={styles.bar} style={{ marginTop: 6 }}>
                    <div className={`${styles.barFill} ${selected.healthScore < 72 ? styles.barFillAccent : ""}`} style={{ width: `${selected.healthScore}%` }} />
                  </div>
                </div>
                <div className={styles.kpiCell}>
                  <div className={styles.kpiLabel}>RUL Forecast</div>
                  <div className={styles.kpiValue}>{selected.rulHours}h</div>
                  <div className={styles.kpiSub}>CI [{selected.rulLowHours}h – {selected.rulHighHours}h]</div>
                </div>
                <div className={styles.kpiCell}>
                  <div className={styles.kpiLabel}>Drift Score</div>
                  <div className={styles.kpiValue}>{selected.driftScore.toFixed(2)}</div>
                  <div className={styles.kpiSub}>CUSUM / EWMA index</div>
                </div>
                <div className={styles.kpiCell}>
                  <div className={styles.kpiLabel}>Downtime Cost</div>
                  <div className={styles.kpiValue}>{formatInr(selected.downtimeCostPerHr)}</div>
                  <div className={styles.kpiSub}>per hour of stoppage</div>
                </div>
              </div>

              <div className={styles.grid2}>
                {selected.signals.map((sig) => (
                  <TelemetryChart key={sig.name} signal={sig} />
                ))}
              </div>
            </div>
          </div>

          {/* Provenance & Limits Table */}
          <div className={styles.panel}>
            <div className={styles.panelHead}>
              <h3 className={styles.panelTitle}>Signal Operating Limits & Connector Provenance</h3>
              <span className={styles.badge}>READ-ONLY PLC CONTRACT</span>
            </div>
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Signal</th>
                    <th>Current</th>
                    <th>Warning Limit</th>
                    <th>Critical Limit</th>
                    <th>Connector</th>
                    <th>Last Seen</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.signals.map((sig) => (
                    <tr key={sig.name}>
                      <td className={styles.num}><strong>{sig.name}</strong></td>
                      <td className={styles.num} style={{ color: sig.value >= sig.warnLimit ? "var(--t-accent)" : undefined, fontWeight: 600 }}>
                        {sig.value} {sig.unit}
                      </td>
                      <td className={styles.num}>{sig.warnLimit} {sig.unit}</td>
                      <td className={styles.num}>{sig.critLimit} {sig.unit}</td>
                      <td className={styles.num}>{selected.connectorId}</td>
                      <td className={styles.muted}>{selected.lastSeen}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Dependencies & Linked Spares */}
          <div className={styles.grid2}>
            <div className={styles.panel}>
              <div className={styles.panelHead}>
                <h3 className={styles.panelTitle}>Downstream Asset Dependencies</h3>
              </div>
              <div className={styles.panelBody}>
                <div className={styles.row}>
                  {selected.dependencies.length > 0 ? (
                    selected.dependencies.map((d) => (
                      <button key={d} type="button" className={styles.btn} onClick={() => setSelectedId(d)}>
                        {d}
                      </button>
                    ))
                  ) : (
                    <span className={styles.muted}>No downstream equipment links.</span>
                  )}
                </div>
              </div>
            </div>

            <div className={styles.panel}>
              <div className={styles.panelHead}>
                <h3 className={styles.panelTitle}>Linked Spares & Repair SOPs</h3>
              </div>
              <div className={styles.panelBody}>
                <div className={styles.row}>
                  {selected.sparePartIds.map((sp) => (
                    <span key={sp} className={styles.badge}>{sp}</span>
                  ))}
                  {selected.lessonIds.map((ls) => (
                    <span key={ls} className={`${styles.badge} ${styles.badgeAccent}`}>{ls}</span>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <TwinSynthesizer
        open={synthOpen}
        onClose={() => setSynthOpen(false)}
        onMaterialized={handleMaterialized}
      />
    </div>
  );
}
