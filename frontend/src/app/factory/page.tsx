"use client";

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Box, Columns2, Network, Radar, Sparkles } from "lucide-react";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import { SpatialPreviewSlot } from "@/components/spatial/SpatialPreviewSlot";
import { FactoryWalkthrough } from "@/components/walkthrough/Walkthrough";
import Factory3DCanvas from "@/components/twins/Factory3DCanvas";
import KnowledgeGraphCanvas from "@/components/twins/KnowledgeGraphCanvas";
import { LiveReadings } from "@/components/walkthrough/LiveReadings";
import TwinSynthesizer from "@/components/twins/TwinSynthesizer";
import {
  fetchBlastRadius,
  fetchIncidents,
  fetchKnowledgeGraph,
  fetchMachines,
  formatInr,
  subscribeOrgChanged,
  type BlastRadiusReport,
  type DataSourceMode,
  type KnowledgeGraphData,
  type MachineAsset,
} from "@/lib/twinApi";
import {
  latestEvidenceRaw,
  readSelectionId,
  revalidateSelection,
  selectionHistory,
  signalFromFactoryFields,
  writeSelectionId,
  type FloorIncidentRow,
} from "@/lib/spatial/floor";
import {
  bindEvidenceListener,
  createEvidenceRace,
  impactFromResponse,
  selectEvidence,
  type FactoryEvidenceMachine,
  type ImpactView,
} from "@/lib/spatial/focus";
import {
  FACTORY_TITLE_ID,
  PREVIEW_CHUNK_FAILURE,
  PREVIEW_FLAG_KEY,
  applyFocusRing,
  hrefWithSearch,
  presentFactoryAsset,
} from "@/lib/spatial/preview";
import { PreviewSearchSync } from "@/lib/spatial/usePreview";
import styles from "@/components/twins/twins.module.css";

type ViewMode = "3d" | "graph" | "split";

export default function FactoryPage() {
  const [mode,setMode]=useState<"floor"|"graph"|"preview"|null>(null);
  const selected=useRef<string|null>(null);
  useEffect(()=>{
    function readRoute(){
      const params=new URLSearchParams(location.search);
      selected.current=params.get("asset")||selected.current;
      setMode(location.hash==="#graph"?"graph":params.has("spatial")?"preview":"floor");
    }
    readRoute();
    window.addEventListener("hashchange",readRoute);
    window.addEventListener("popstate",readRoute);
    return ()=>{window.removeEventListener("hashchange",readRoute);window.removeEventListener("popstate",readRoute)};
  },[]);
  function switchMode(graph:boolean){
    const url=new URL(location.href);
    url.searchParams.delete("spatial");
    if(selected.current)url.searchParams.set("asset",selected.current);
    url.hash=graph?"graph":"";
    window.history.pushState(null,"",url);
    setMode(graph?"graph":"floor");
  }
  if(!mode)return null;
  if(mode==="floor")return <FactoryWalkthrough initial={selected.current} pick={id=>{selected.current=id}} advanced={()=>switchMode(true)}/>;
  return <AdvancedFactory key={mode} graphOnly={mode==="graph"} initial={selected.current} back={id=>{selected.current=id||selected.current;switchMode(false)}}/>;
}

function AdvancedFactory({graphOnly,initial,back}:{graphOnly:boolean;initial:string|null;back:(id:string)=>void}) {
  const { orgId, orgs } = useEnterprise();
  const orgName = orgs.find((org) => org.id === orgId)?.name ?? "Workspace";
  const [machines, setMachines] = useState<MachineAsset[]>([]);
  const [graph, setGraph] = useState<KnowledgeGraphData>({ nodes: [], edges: [], source: "LIVE" });
  const [source, setSource] = useState<DataSourceMode>("LIVE");
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string>(initial||"");
  const [viewMode, setViewMode] = useState<ViewMode>(graphOnly?"graph":"split");
  useEffect(() => {
    function followRibbon() { setViewMode(location.hash === "#graph" ? "graph" : "split"); }
    followRibbon();
    window.addEventListener("hashchange", followRibbon);
    return () => window.removeEventListener("hashchange", followRibbon);
  }, []);
  const [blastAssetId, setBlastAssetId] = useState<string | null>(null);
  const [blast, setBlast] = useState<BlastRadiusReport | null>(null);
  const impactRace = useRef(createEvidenceRace());
  const impactListener = useRef(false);
  if (!impactListener.current) impactListener.current = bindEvidenceListener(impactRace.current).ok;
  const [spatialImpact, setSpatialImpact] = useState<ImpactView>({ state: "idle" });
  const orgRef = useRef(orgId);
  orgRef.current = orgId;
  const [synthOpen, setSynthOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [previewOn, setPreviewOn] = useState(false);
  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  const [chunkFailed, setChunkFailed] = useState(false);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [incidentFeed, setIncidentFeed] = useState<{ state: "idle" | "ready" | "unavailable"; rows: FloorIncidentRow[] }>({
    state: "idle",
    rows: [],
  });
  const [floorReload, setFloorReload] = useState(0);
  const disableRef = useRef<(() => void) | null>(null);
  const restoreFocus = useRef(false);
  const previewRef = useRef(false);
  const machinesRef = useRef(machines);
  const loadingRef = useRef(loading);
  previewRef.current = previewOn;
  machinesRef.current = machines;
  loadingRef.current = loading;
  const onActive = useCallback((active: boolean) => {
    setPreviewOn(active);
  }, []);
  const onStorageNotice = useCallback((notice: string | null) => {
    setStorageNotice(notice);
  }, []);
  const onChunkUnavailable = useCallback(() => {
    setChunkFailed(true);
  }, []);
  const onPreviewReady = useCallback(() => {
    setChunkFailed(false);
  }, []);
  const exitPreview = useCallback(() => {
    restoreFocus.current = true;
    disableRef.current?.();
  }, []);

  useEffect(() => {
    if (previewOn || !restoreFocus.current) return;
    restoreFocus.current = false;
    const title = document.getElementById(FACTORY_TITLE_ID);
    if (title instanceof HTMLElement) applyFocusRing(title);
  }, [previewOn]);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [mRes, gRes] = await Promise.all([fetchMachines(), fetchKnowledgeGraph()]);
    setMachines(mRes.machines);
    setGraph(gRes);
    setSource(mRes.source === "OFFLINE" || gRes.source === "OFFLINE" ? "OFFLINE" : "LIVE");
    setErrorMsg(mRes.error ?? gRes.error ?? null);
    setSelectedId((prev) => {
      if (prev && mRes.machines.some((machine) => machine.id === prev)) return prev;
      let preview = previewRef.current;
      if (!preview && typeof window !== "undefined") {
        try {
          preview = window.sessionStorage.getItem(PREVIEW_FLAG_KEY) === "1";
        } catch {
          preview = false;
        }
      }
      if (preview) {
        const requested = typeof window !== "undefined" ? readSelectionId(window.location.search) : null;
        if (requested && mRes.machines.some((machine) => machine.id === requested)) return requested;
        return "";
      }
      return mRes.machines[0]?.id ?? "";
    });
    setFloorReload((value) => value + 1);
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadData();
    return subscribeOrgChanged(() => {
      setBlastAssetId(null);
      setBlast(null);
      impactRace.current.generation += 1;
      impactRace.current.assetId = null;
      setSpatialImpact({ state: "idle" });
      void loadData();
    });
  }, [loadData]);

  const selectMachine = useCallback((id: string) => {
    setSelectedId(id);
    if (!previewRef.current || typeof window === "undefined") return;
    const current = readSelectionId(window.location.search);
    const nextId = id || null;
    const write = selectionHistory("user", current, nextId);
    if (write === "none") return;
    const next = writeSelectionId(window.location.search, nextId);
    const href = hrefWithSearch(window.location.pathname, next, window.location.hash);
    if (write === "push") window.history.pushState(window.history.state, "", href);
    else window.history.replaceState(window.history.state, "", href);
  }, []);

  useEffect(() => {
    if (!previewOn) {
      setIncidentFeed({ state: "idle", rows: [] });
      return;
    }
    let cancelled = false;
    const scope = orgId;
    setIncidentFeed({ state: "idle", rows: [] });
    void fetchIncidents()
      .then((result) => {
        if (cancelled || scope !== orgId) return;
        if (result.source !== "LIVE") {
          setIncidentFeed({ state: "unavailable", rows: [] });
          return;
        }
        setIncidentFeed({
          state: "ready",
          rows: result.incidents.map((row) => ({
            id: row.id,
            assetId: row.assetId,
            status: row.status,
            text: row.title.trim() ? row.title.trim() : null,
          })),
        });
      })
      .catch(() => {
        if (cancelled || scope !== orgId) return;
        setIncidentFeed({ state: "unavailable", rows: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [previewOn, orgId, floorReload]);

  useEffect(() => {
    if (!previewOn) return;
    function onPop() {
      const requested = readSelectionId(window.location.search);
      const decision = revalidateSelection({
        requestedId: requested,
        knownIds: machinesRef.current.map((machine) => machine.id),
        scopeReady: !loadingRef.current,
      });
      setSelectedId(decision.id ?? "");
      if (decision.write === "replace") {
        const next = writeSelectionId(window.location.search, null);
        window.history.replaceState(
          window.history.state,
          "",
          hrefWithSearch(window.location.pathname, next, window.location.hash),
        );
      }
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [previewOn]);

  useEffect(() => {
    if (!previewOn || loading) return;
    const requested = readSelectionId(window.location.search);
    const decision = revalidateSelection({
      requestedId: requested,
      knownIds: machines.map((machine) => machine.id),
      scopeReady: true,
    });
    setSelectedId((current) => {
      if (decision.reason === "kept") return decision.id ?? "";
      if (decision.reason === "missing") return "";
      if (current && machines.some((machine) => machine.id === current)) return current;
      return "";
    });
    if (decision.write === "replace") {
      const next = writeSelectionId(window.location.search, null);
      window.history.replaceState(
        window.history.state,
        "",
        hrefWithSearch(window.location.pathname, next, window.location.hash),
      );
    }
  }, [previewOn, loading, machines]);

  useEffect(() => {
    if (!blastAssetId) {
      setBlast(null);
      return;
    }
    let active = true;
    void fetchBlastRadius(blastAssetId).then((rep) => {
      if (active) setBlast(rep);
    });
    return () => { active = false; };
  }, [blastAssetId]);

  const requestSpatialImpact = useCallback((assetId: string | null) => {
    const race = impactRace.current;
    if (!assetId || !previewRef.current) {
      race.generation += 1;
      race.assetId = null;
      setSpatialImpact({ state: "idle" });
      return;
    }
    const ticket = selectEvidence(race, assetId);
    const scope = orgRef.current;
    setSpatialImpact({ state: "loading", assetId, generation: ticket.generation });
    void fetchBlastRadius(assetId)
      .then((rep) => {
        if (orgRef.current !== scope) return;
        const view = impactFromResponse(race, ticket, rep ? {
          assetId: rep.assetId || assetId,
          source: rep.source,
          error: rep.error,
          downstreamAssets: rep.downstreamAssets,
        } : {
          assetId,
          source: "OFFLINE",
          error: "The dependency impact query returned nothing.",
          downstreamAssets: [],
        });
        if (view !== "ignore") setSpatialImpact(view);
      })
      .catch(() => {
        if (orgRef.current !== scope) return;
        const view = impactFromResponse(race, ticket, {
          assetId,
          source: "OFFLINE",
          error: "The dependency impact query failed before a response.",
          downstreamAssets: [],
        });
        if (view !== "ignore") setSpatialImpact(view);
      });
  }, []);

  const selected = useMemo(
    () => (selectedId ? machines.find((m) => m.id === selectedId) ?? null : null),
    [machines, selectedId]
  );

  const highlightedIds = useMemo(
    () => (blast ? [blast.assetId, ...blast.downstreamAssets.map((d) => d.id)] : []),
    [blast]
  );

  const handleMaterialized = (_created: MachineAsset[], msg: string) => {
    setToast(msg);
    void loadData();
  };

  const avgHealth = useMemo(() => {
    const scored = machines.filter((m) => m.healthScore !== null);
    if (scored.length === 0) return null;
    return Math.round(scored.reduce((a, b) => a + (b.healthScore ?? 0), 0) / scored.length);
  }, [machines]);

  const previewAsset = presentFactoryAsset(
    selectedId ? machines.find((machine) => machine.id === selectedId) ?? null : null,
  );
  const fetchMode = loading && machines.length === 0 ? "LOADING" as const : source;
  const floorAssets = useMemo(() => {
    const openByAsset = new Map<string, string[]>();
    if (incidentFeed.state === "ready") {
      for (const row of incidentFeed.rows) {
        if (row.status !== "open" && row.status !== "acknowledged") continue;
        const list = openByAsset.get(row.assetId) ?? [];
        list.push(row.id);
        openByAsset.set(row.assetId, list);
      }
    }
    return machines.map((machine) => ({
      id: machine.id,
      code: machine.code,
      name: machine.name,
      lineId: machine.line || null,
      lineLabel: machine.line || null,
      verified: null,
      signal: signalFromFactoryFields({
        status: machine.status,
        lastSeen: machine.lastSeen,
        signals: machine.signals.map((signal) => ({ value: signal.value, historyLength: signal.history.length })),
      }),
      warning: false,
      openIncidentIds: openByAsset.get(machine.id) ?? [],
      // G20: MachineAsset.archetype is "press" when the payload omitted one. Do not read it.
      declaredClass: null,
      classSource: "unavailable" as const,
      generatedSpec: machine.geometrySpec ?? null,
    }));
  }, [machines, incidentFeed]);
  const floorEdges = useMemo(
    () => graph.edges.map((edge) => ({ id: edge.id, source: edge.source, target: edge.target, relation: edge.relation })),
    [graph.edges],
  );
  const floorNodes = useMemo(
    () => graph.nodes.map((node) => ({ id: node.id, label: node.label, kind: node.kind })),
    [graph.nodes],
  );
  const updatedRaw = useMemo(() => latestEvidenceRaw(machines.map((machine) => machine.lastSeen)), [machines]);
  const evidenceMachines = useMemo<FactoryEvidenceMachine[]>(() => machines.map((machine) => ({
    id: machine.id,
    code: machine.code,
    name: machine.name,
    line: machine.line,
    lastSeen: machine.lastSeen,
    healthScore: machine.healthScore,
    limitsPendingApproval: machine.limitsPendingApproval,
    signals: machine.signals.map((signal) => ({
      name: signal.name,
      value: signal.value,
      unit: signal.unit,
    })),
    geometrySpec: machine.geometrySpec
      ? {
          sensor_pins: machine.geometrySpec.sensor_pins.map((pin) => ({
            signal_name: pin.signal_name,
            label: pin.label,
          })),
        }
      : null,
  })), [machines]);
  const knownIds = useMemo(() => machines.map((machine) => machine.id), [machines]);
  const incidentProp = !previewOn || incidentFeed.state === "idle"
    ? "loading" as const
    : incidentFeed.state === "unavailable"
      ? "unavailable" as const
      : incidentFeed.rows;

  return (
    <>
      <Suspense fallback={null}>
        {!graphOnly&&<PreviewSearchSync onActive={onActive} onNotice={onStorageNotice} disableRef={disableRef} />}
      </Suspense>
      <SpatialPreviewSlot
        enabled={previewOn}
        orgId={orgId}
        orgName={orgName}
        asset={previewAsset}
        fetchMode={fetchMode}
        onClassic={exitPreview}
        onSelect={selectMachine}
        onShowLine={() => selectMachine("")}
        onRetry={() => void loadData()}
        demo={false}
        assets={floorAssets}
        edges={floorEdges}
        nodes={floorNodes}
        graph={graph}
        selectedId={selectedId || null}
        incidents={incidentProp}
        updatedRaw={updatedRaw}
        errorDetail={errorMsg}
        machines={evidenceMachines}
        impact={spatialImpact}
        onRequestImpact={requestSpatialImpact}
        knownIds={knownIds}
        loadAttempt={loadAttempt}
        onUnavailable={onChunkUnavailable}
        onReady={onPreviewReady}
      >
    <div className={styles.page}>
      {(storageNotice || chunkFailed) && (
        <div className={`${styles.notice} ${styles.mbMd}`} role="status">
          <span>{chunkFailed ? PREVIEW_CHUNK_FAILURE : storageNotice}</span>
          {chunkFailed && (
            <button type="button" className={styles.btn} onClick={() => setLoadAttempt((value) => value + 1)}>
              Try again
            </button>
          )}
        </div>
      )}
      <header className={styles.header}>
        <div>
          <div className={styles.kicker}>
            <span>DIGITAL TWIN TOPOLOGY</span>
            <span className={`${styles.badge} ${source === "LIVE" ? styles.badgeLive : styles.badgeCritical}`}>
              {source}
            </span>
          </div>
          <h1 id={FACTORY_TITLE_ID} tabIndex={-1} className={styles.title}>Factory Floor & Knowledge Graph</h1>
          <p className={styles.subtitle}>
            Synchronized Three.js 3D equipment floor and 2D plant dependency graph backed strictly by your active organisation&apos;s Knowledge Graph.
          </p>
        </div>

        <div className={styles.headerActions}>
          <button type="button" className={styles.btn} onClick={()=>back(selectedId)}>← 3D walkthrough</button>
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
          {selected && (
            <button
              type="button"
              className={`${styles.btn} ${blastAssetId === selected.id ? styles.btnAccent : ""}`}
              onClick={() => setBlastAssetId((cur) => (cur === selected.id ? null : selected.id))}
            >
              <Radar size={13} /> {blastAssetId === selected.id ? "Clear Blast Radius" : "Inspect Blast Radius"}
            </button>
          )}
          <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setSynthOpen(true)}>
            <Sparkles size={13} /> AI 3D Twin Generator
          </button>
        </div>
      </header>

      {errorMsg && (
        <div className={`${styles.notice} ${styles.mbMd}`}>
          <span>Backend unreachable ({errorMsg}). Start the Core API or refresh once connected.</span>
        </div>
      )}

      {toast && (
        <div className={`${styles.notice} ${styles.mbMd}`}>
          <Sparkles size={14} color="var(--t-accent)" />
          <span>{toast}</span>
        </div>
      )}

      {loading && machines.length === 0 ? (
        <div className={styles.stack} aria-label="Loading factory floor">
          <div className={styles.skeletonGrid}>
            <div className={styles.skeleton} style={{ height: 76 }} />
            <div className={styles.skeleton} style={{ height: 76 }} />
            <div className={styles.skeleton} style={{ height: 76 }} />
            <div className={styles.skeleton} style={{ height: 76 }} />
          </div>
          <div className={styles.grid2}>
            <div className={styles.skeleton} style={{ height: 360 }} />
            <div className={styles.skeleton} style={{ height: 360 }} />
          </div>
        </div>
      ) : !loading && machines.length === 0 ? (
        <div className={styles.panel}>
          <div className={`${styles.panelBody} ${styles.emptyState}`}>
            <Box size={28} color="var(--t-muted)" />
            <h2 className={styles.emptyTitle}>
              No machines registered in this factory yet
            </h2>
            <p className={styles.emptyCopy}>
              Complete the 8-step onboarding wizard to configure your organisation and lines, or synthesize your first 3D machine twin directly from text or a photo.
            </p>
            <div className={styles.row} style={{ justifyContent: "center" }}>
              <button type="button" className={`${styles.btn} ${styles.btnPrimary}`} onClick={() => setSynthOpen(true)}>
                <Sparkles size={13} /> Generate 3D Machine Twin (Sarvam AI)
              </button>
              <Link href="/organisation?mode=onboarding" className={styles.btn}>
                Open Onboarding Wizard
              </Link>
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className={styles.kpiRow}>
            <div className={styles.kpiCell}>
              <div className={styles.kpiLabel}>Assets Online</div>
              <div className={styles.kpiValue}>{machines.length}</div>
              <div className={styles.kpiSub}>Active organisation twins</div>
            </div>
            <div className={styles.kpiCell}>
              <div className={styles.kpiLabel}>Fleet Avg Health</div>
              <div className={styles.kpiValue}>{avgHealth !== null ? `${avgHealth}%` : "—"}</div>
              <div className={styles.kpiSub}>{avgHealth !== null ? "Live scored forecasts" : "No fleet score available"}</div>
            </div>
            <div className={styles.kpiCell}>
              <div className={styles.kpiLabel}>At-Risk Assets</div>
              <div className={`${styles.kpiValue} ${styles.accentValue}`}>
                {machines.filter((m) => m.status === "warning" || m.status === "critical").length}
              </div>
              <div className={styles.kpiSub}>Warning or critical state</div>
            </div>
            <div className={styles.kpiCell}>
              <div className={styles.kpiLabel}>Graph Links</div>
              <div className={styles.kpiValue}>{graph.edges.length}</div>
              <div className={styles.kpiSub}>{graph.nodes.length} nodes in KG</div>
            </div>
          </div>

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
                      selectedId={selected?.id ?? ""}
                      onSelect={selectMachine}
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
                      selectedId={selected?.id}
                      onSelectNode={(id, kind) => {
                        if (kind === "machine" && machines.some((m) => m.id === id)) selectMachine(id);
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
                    selectedId={selected?.id ?? ""}
                    onSelect={selectMachine}
                    highlightedIds={highlightedIds}
                  />
                </div>
              ) : (
                <div className={styles.panel}>
                  <div className={styles.panelHead}>
                    <h2 className={styles.panelTitle}><Network size={13} /> Plant Topology & Knowledge Graph</h2>
                    <span className={styles.badge}>REACT FLOW · LIVE KG</span>
                  </div>
                  <KnowledgeGraphCanvas
                    graph={graph}
                    selectedId={selected?.id}
                    onSelectNode={(id, kind) => {
                      if (kind === "machine" && machines.some((m) => m.id === id)) selectMachine(id);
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

            {selected && (
              <aside className={styles.panel}>
                <div className={styles.panelHead}>
                  <div>
                    <div className={styles.kicker} style={{ marginBottom: 2 }}>{selected.site || "Plant"} · {selected.line || "Line"}</div>
                    <h2 className={styles.panelTitle}>{selected.id} · {selected.code}</h2>
                  </div>
                  <span className={`${styles.badge} ${selected.status === "critical" ? styles.badgeCritical : selected.status === "warning" ? styles.badgeAccent : ""}`}>
                    {selected.healthScore===null&&selected.status==="healthy"?"Unscored":selected.status}
                  </span>
                </div>
                <div className={styles.panelBody}>
                  <div className={styles.stack}>
                    <div>
                      <div style={{ fontSize: 16, fontWeight: 600 }}>{selected.name}</div>
                      <div className={styles.muted} style={{ marginTop: 2, fontFamily: "var(--t-mono)", fontSize: 11 }}>
                        {selected.protocol} · {selected.endpoint}
                      </div>
                    </div>

                    <div className={styles.grid2}>
                      <div style={{ border: "1px solid var(--t-rule)", padding: "8px 10px" }}>
                        <div className={styles.kpiLabel}>Health Score</div>
                        <div className={styles.num} style={{ fontSize: 22, fontWeight: 600 }}>
                          {selected.healthScore !== null ? `${selected.healthScore}%` : "—"}
                        </div>
                        {selected.healthScore !== null && (
                          <div className={styles.bar} style={{ marginTop: 5 }}>
                            <div className={`${styles.barFill} ${selected.healthScore < 72 ? styles.barFillAccent : ""}`} style={{ width: `${selected.healthScore}%` }} />
                          </div>
                        )}
                      </div>
                      <div style={{ border: "1px solid var(--t-rule)", padding: "8px 10px" }}>
                        <div className={styles.kpiLabel}>Projected RUL</div>
                        <div className={styles.num} style={{ fontSize: 22, fontWeight: 600 }}>
                          {selected.rulHours !== null ? `${selected.rulHours}h` : "—"}
                        </div>
                        {selected.rulLowHours !== null && selected.rulHighHours !== null && (
                          <div className={styles.muted} style={{ fontSize: 11, fontFamily: "var(--t-mono)" }}>
                            [{selected.rulLowHours}–{selected.rulHighHours}h band]
                          </div>
                        )}
                      </div>
                    </div>

                    <LiveReadings key={selected.id} assetId={selected.id} />

                    {selected.limitsPendingApproval && (
                      <div className={styles.notice}>
                        <span>Proposed signal limits are pending independent engineer approval.</span>
                      </div>
                    )}
                  </div>
                </div>
              </aside>
            )}
          </div>
        </>
      )}

      <TwinSynthesizer
        open={synthOpen}
        onClose={() => setSynthOpen(false)}
        onMaterialized={handleMaterialized}
      />
    </div>
      </SpatialPreviewSlot>
    </>
  );
}
