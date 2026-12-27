"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Box, Network, Radar, Sparkles, Columns2 } from "lucide-react";
import Factory3DCanvas from "@/components/twins/Factory3DCanvas";
import KnowledgeGraphCanvas from "@/components/twins/KnowledgeGraphCanvas";
import TelemetryChart from "@/components/twins/TelemetryChart";
import TwinSynthesizer from "@/components/twins/TwinSynthesizer";
import {
  SEED_MACHINES,
  buildKnowledgeGraphFromSeed,
  computeLocalBlastRadius,
  fetchKnowledgeGraph,
  fetchMachines,
  formatInr,
  type DataSourceMode,
  type KnowledgeGraphData,
  type MachineAsset,
} from "@/lib/twinApi";
import styles from "@/components/twins/twins.module.css";

type ViewMode = "3d" | "graph" | "split";

export default function FactoryPage() {
  const [machines, setMachines] = useState<MachineAsset[]>(SEED_MACHINES);
  const [graph, setGraph] = useState<KnowledgeGraphData>(() => buildKnowledgeGraphFromSeed(SEED_MACHINES));
  const [source, setSource] = useState<DataSourceMode>("DEMO FALLBACK");
  const [selectedId, setSelectedId] = useState<string>(SEED_MACHINES[0].id);
  const [viewMode, setViewMode] = useState<ViewMode>("split");
  const [blastAssetId, setBlastAssetId] = useState<string | null>(null);
  const [synthOpen, setSynthOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      const mRes = await fetchMachines();
      if (!active) return;
      setMachines(mRes.machines);
      setSource(mRes.source);
      const gRes = await fetchKnowledgeGraph(mRes.machines);
      if (!active) return;
      setGraph(gRes);
    })();
    return () => { active = false; };
  }, []);

  const selected = useMemo(
    () => machines.find((m) => m.id === selectedId) ?? machines[0],
    [machines, selectedId]
  );

  const blast = useMemo(
    () => (blastAssetId ? computeLocalBlastRadius(blastAssetId, machines) : null),
    [blastAssetId, machines]
  );

  const highlightedIds = useMemo(
    () => (blast ? [blast.assetId, ...blast.downstreamAssets.map((d) => d.id)] : []),
    [blast]
  );

  const handleMaterialized = (created: MachineAsset[], msg: string) => {
    const next = [...machines, ...created];
    setMachines(next);
    setGraph(buildKnowledgeGraphFromSeed(next));
    if (created[0]) setSelectedId(created[0].id);
    setToast(msg);
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>DIGITAL TWIN TOPOLOGY</span>
            <span className={`${styles.badge} ${source === "LIVE" ? styles.badgeLive : styles.badgeMuted}`}>
              {source}
            </span>
          </div>
          <h1 className={styles.title}>Factory Floor & Knowledge Graph</h1>
          <p className={styles.subtitle}>
            Synchronized Three.js 3D equipment floor and 2D plant dependency graph linking machines, production orders, and verified repair knowledge.
          </p>
        </div>

        <div className={styles.headerActions}>
          <div className={styles.segBar}>
            <button type="button" className={`${styles.segBtn} ${viewMode === "3d" ? styles.segBtnActive : ""}`} onClick={() => setViewMode("3d")}>
              <Box size={12} /> 3D Floor
            </button>
            <button type="button" className={`${styles.segBtn} ${viewMode === "split" ? styles.segBtnActive : ""}`} onClick={() => setViewMode("split")}>
              <Columns2 size={12} /> Split
            </button>
            <button type="button" className={`${styles.segBtn} ${viewMode === "graph" ? styles.segBtnActive : ""}`} onClick={() => setViewMode("graph")}>
              <Network size={12} /> 2D Graph
            </button>
          </div>
          <button
            type="button"
            className={`${styles.btn} ${blastAssetId === selected.id ? styles.btnAccent : ""}`}
            onClick={() => setBlastAssetId((cur) => (cur === selected.id ? null : selected.id))}
          >
            <Radar size={13} /> {blastAssetId === selected.id ? "Clear Blast Radius" : "Inspect Blast Radius"}
          </button>
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setSynthOpen(true)}>
            <Sparkles size={13} /> AI 3D Twin Generator
          </button>
        </div>
      </header>

      {toast && (
        <div className={styles.notice} style={{ marginBottom: 14 }}>
          <Sparkles size={14} color="var(--t-accent)" />
          <span>{toast}</span>
        </div>
      )}

      {/* Compact fleet status strip */}
      <div className={styles.kpiRow}>
        <div className={styles.kpiCell}>
          <div className={styles.kpiLabel}>Assets Online</div>
          <div className={styles.kpiValue}>{machines.length}</div>
          <div className={styles.kpiSub}>9 parametric archetypes</div>
        </div>
        <div className={styles.kpiCell}>
          <div className={styles.kpiLabel}>Fleet Avg Health</div>
          <div className={styles.kpiValue}>
            {Math.round(machines.reduce((a, b) => a + b.healthScore, 0) / machines.length)}%
          </div>
          <div className={styles.kpiSub}>Live EWMA/CUSUM scored</div>
        </div>
        <div className={styles.kpiCell}>
          <div className={styles.kpiLabel}>At-Risk Assets</div>
          <div className={styles.kpiValue} style={{ color: "var(--t-accent)" }}>
            {machines.filter((m) => m.status === "warning" || m.status === "critical").length}
          </div>
          <div className={styles.kpiSub}>Warning or critical state</div>
        </div>
        <div className={styles.kpiCell}>
          <div className={styles.kpiLabel}>Graph Links</div>
          <div className={styles.kpiValue}>{graph.edges.length}</div>
          <div className={styles.kpiSub}>Process ↔ Machine ↔ SOP</div>
        </div>
      </div>

      {/* Main synchronized view + telemetry drawer */}
      <div className={styles.splitMain}>
        <div className={styles.stack}>
          {viewMode === "split" ? (
            <div className={styles.grid2}>
              <div className={styles.panel}>
                <div className={styles.panelHead}>
                  <h2 className={styles.panelTitle}><Box size={13} /> 3D Factory Floor</h2>
                  <span className={styles.badge}>{machines.length} ASSETS</span>
                </div>
                <Factory3DCanvas
                  machines={machines}
                  selectedId={selected.id}
                  onSelect={setSelectedId}
                  highlightedIds={highlightedIds}
                  compact
                />
              </div>
              <div className={styles.panel}>
                <div className={styles.panelHead}>
                  <h2 className={styles.panelTitle}><Network size={13} /> 2D Knowledge Graph</h2>
                  <span className={styles.badge}>{graph.nodes.length} NODES</span>
                </div>
                <KnowledgeGraphCanvas
                  graph={graph}
                  selectedId={selected.id}
                  onSelectNode={(id, kind) => {
                    if (kind === "machine" && machines.some((m) => m.id === id)) setSelectedId(id);
                  }}
                  blastRootId={blastAssetId}
                  compact
                />
              </div>
            </div>
          ) : viewMode === "3d" ? (
            <div className={styles.panel}>
              <div className={styles.panelHead}>
                <h2 className={styles.panelTitle}><Box size={13} /> Procedural 3D Factory Floor</h2>
                <span className={styles.badge}>WEBGL · THREE.JS</span>
              </div>
              <Factory3DCanvas
                machines={machines}
                selectedId={selected.id}
                onSelect={setSelectedId}
                highlightedIds={highlightedIds}
              />
            </div>
          ) : (
            <div className={styles.panel}>
              <div className={styles.panelHead}>
                <h2 className={styles.panelTitle}><Network size={13} /> Plant Topology & Knowledge Graph</h2>
                <span className={styles.badge}>REACT FLOW · INTERACTIVE</span>
              </div>
              <KnowledgeGraphCanvas
                graph={graph}
                selectedId={selected.id}
                onSelectNode={(id, kind) => {
                  if (kind === "machine" && machines.some((m) => m.id === id)) setSelectedId(id);
                }}
                blastRootId={blastAssetId}
              />
            </div>
          )}

          {blast && (
            <div className={styles.panel}>
              <div className={styles.panelHead}>
                <h3 className={styles.panelTitle}><Radar size={13} /> Blast-Radius Summary · {blast.assetId}</h3>
                <span className={`${styles.badge} ${styles.badgeCritical}`}>{blast.severity}</span>
              </div>
              <div className={styles.panelBody}>
                <div className={styles.kpiRow} style={{ marginBottom: 0 }}>
                  <div className={styles.kpiCell}>
                    <div className={styles.kpiLabel}>Downstream Assets</div>
                    <div className={styles.kpiValue}>{blast.downstreamAssets.length}</div>
                  </div>
                  <div className={styles.kpiCell}>
                    <div className={styles.kpiLabel}>Orders At Risk</div>
                    <div className={styles.kpiValue}>{blast.ordersAtRisk.length}</div>
                  </div>
                  <div className={styles.kpiCell}>
                    <div className={styles.kpiLabel}>Total Exposure</div>
                    <div className={styles.kpiValue} style={{ color: "var(--t-accent)" }}>{formatInr(blast.totalExposureInr)}</div>
                  </div>
                  <div className={styles.kpiCell}>
                    <div className={styles.kpiLabel}>Spare Readiness</div>
                    <div className={styles.kpiValue}>
                      {blast.spareParts.filter((s) => s.readiness === "ready").length}/{blast.spareParts.length}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right live Machine telemetry drawer */}
        <aside className={styles.panel}>
          <div className={styles.panelHead}>
            <div>
              <div className={styles.kicker} style={{ marginBottom: 2 }}>{selected.site} · {selected.line}</div>
              <h2 className={styles.panelTitle}>{selected.id} · {selected.code}</h2>
            </div>
            <span className={`${styles.badge} ${selected.status === "critical" ? styles.badgeCritical : selected.status === "warning" ? styles.badgeAccent : ""}`}>
              {selected.status}
            </span>
          </div>
          <div className={styles.panelBody}>
            <div className={styles.stack}>
              <div>
                <div style={{ fontSize: 15, fontWeight: 650 }}>{selected.name}</div>
                <div className={styles.muted} style={{ marginTop: 2, fontFamily: "var(--t-mono)", fontSize: 11 }}>
                  {selected.protocol} · {selected.endpoint}
                </div>
              </div>

              <div className={styles.grid2}>
                <div style={{ border: "1px solid var(--t-rule)", padding: "8px 10px" }}>
                  <div className={styles.kpiLabel}>Health Score</div>
                  <div className={styles.num} style={{ fontSize: 22, fontWeight: 650 }}>{selected.healthScore}%</div>
                  <div className={styles.bar} style={{ marginTop: 5 }}>
                    <div className={`${styles.barFill} ${selected.healthScore < 72 ? styles.barFillAccent : ""}`} style={{ width: `${selected.healthScore}%` }} />
                  </div>
                </div>
                <div style={{ border: "1px solid var(--t-rule)", padding: "8px 10px" }}>
                  <div className={styles.kpiLabel}>Projected RUL</div>
                  <div className={styles.num} style={{ fontSize: 22, fontWeight: 650 }}>{selected.rulHours}h</div>
                  <div className={styles.muted} style={{ fontSize: 10.5, fontFamily: "var(--t-mono)" }}>
                    [{selected.rulLowHours}–{selected.rulHighHours}h band]
                  </div>
                </div>
              </div>

              {selected.signals[0] && <TelemetryChart signal={selected.signals[0]} height={175} />}

              <div>
                <div className={styles.label}>All Signals</div>
                {selected.signals.map((sig) => (
                  <div key={sig.name} className={styles.between} style={{ padding: "6px 0", borderBottom: "1px solid var(--t-rule)", fontSize: 12 }}>
                    <span>{sig.label}</span>
                    <span className={styles.num} style={{ fontWeight: 600, color: sig.value >= sig.warnLimit ? "var(--t-accent)" : undefined }}>
                      {sig.value} {sig.unit}
                    </span>
                  </div>
                ))}
              </div>

              <div>
                <div className={styles.label}>Downstream Dependencies</div>
                <div className={styles.row} style={{ gap: 6 }}>
                  {selected.dependencies.length > 0 ? (
                    selected.dependencies.map((d) => (
                      <button key={d} type="button" className={`${styles.btn} ${styles.btnSm}`} onClick={() => setSelectedId(d)}>
                        {d}
                      </button>
                    ))
                  ) : (
                    <span className={styles.muted}>Terminal station</span>
                  )}
                </div>
              </div>
            </div>
          </div>
        </aside>
      </div>

      <TwinSynthesizer
        open={synthOpen}
        onClose={() => setSynthOpen(false)}
        onMaterialized={handleMaterialized}
      />
    </div>
  );
}
