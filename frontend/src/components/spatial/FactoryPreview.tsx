"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AppWindow } from "lucide-react";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
import {
  panelFromFactory,
  schematicPinsFromSpec,
  type FactoryEvidenceMachine,
  type FocusFilters,
  type ImpactView,
} from "@/lib/spatial/focus";
import {
  censusCopy,
  demoNote,
  floorCensus,
  lineHeading,
  type FloorAssetInput,
  type FloorEdgeInput,
  type FloorGraphView,
  type FloorIncidentRow,
  type FloorNodeInput,
  type FloorPresentation,
} from "@/lib/spatial/floor";
import {
  CLASSIC_BUTTON_ID,
  INSPECTOR_ID,
  INSPECT_BUTTON_ID,
  escapeOwner,
  scopedPreviewAsset,
  type PreviewAssetRef,
  type TwinFetchMode,
} from "@/lib/spatial/preview";
import { voiceWorldFromFactory } from "@/lib/spatial/voice";
import { EvidenceInspector } from "./EvidenceInspector";
import { EvidenceTime } from "./EvidenceTime";
import { InspectorSheet } from "./InspectorSheet";
import { SourceLabel } from "./SourceLabel";
import { ProcessScene,sample } from "./ProcessScene";
import { layoutFloor } from "@/lib/spatial/floor";
import { SpatialFloor } from "./SpatialFloor";
import { StageFrame } from "./StageFrame";
import { VoiceDock } from "./VoiceDock";
import { Walkthrough } from "../walkthrough/Walkthrough";
import styles from "./spatial.module.css";

const PRESENTATIONS: { id: FloorPresentation; label: string }[] = [
  { id: "floor", label: "Floor" },
  { id: "list", label: "List" },
  { id: "dependencies", label: "Dependencies" },
];

export function FactoryPreview({
  orgId,
  orgName,
  asset,
  fetchMode,
  onClassic,
  onSelect,
  onShowLine,
  onRetry,
  demo,
  assets,
  edges,
  nodes,
  graph,
  selectedId,
  incidents,
  updatedRaw,
  errorDetail,
  machines,
  impact,
  onRequestImpact,
  knownIds,
  children,
}: {
  orgId: string;
  orgName: string;
  asset: PreviewAssetRef | null;
  fetchMode: TwinFetchMode;
  onClassic: () => void;
  onSelect: (id: string) => void;
  onShowLine: () => void;
  onRetry: () => void;
  demo: boolean;
  assets: readonly FloorAssetInput[];
  edges: readonly FloorEdgeInput[];
  nodes: readonly FloorNodeInput[];
  graph: FloorGraphView;
  selectedId: string | null;
  incidents: "loading" | "unavailable" | readonly FloorIncidentRow[];
  updatedRaw: string | null;
  errorDetail: string | null;
  machines: readonly FactoryEvidenceMachine[];
  impact: ImpactView;
  onRequestImpact: (assetId: string | null) => void;
  knownIds: readonly string[];
  children: ReactNode;
}) {
  const { commandOpen, terminalOpen, session, devRole, language } = useEnterprise();
  const [bound, setBound] = useState<{ orgId: string; droppedId: string | null }>({ orgId, droppedId: null });
  const [open, setOpen] = useState(false);
  const [presentation, setPresentation] = useState<FloorPresentation>("floor");
  const [simulation,setSimulation]=useState(false);
  const [sampleId,setSampleId]=useState("sample-1");
  const [technical,setTechnical]=useState(false);
  const connections=useMemo(()=>layoutFloor(assets,edges).links,[assets,edges]);
  const [advanced, setAdvanced] = useState(false);
  const [fitToken, setFitToken] = useState(0);
  const [signalByAsset, setSignalByAsset] = useState<Record<string, string>>({});
  const [cancelToken, setCancelToken] = useState(0);
  const openerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLElement>(null);
  const lineMemory = useRef<{ presentation: FloorPresentation; focusId: string | null } | null>(null);

  if (bound.orgId !== orgId) {
    setBound({ orgId, droppedId: asset?.id ?? null });
    setOpen(false);
    setPresentation("floor");
    setAdvanced(false);
    setFitToken(0);
    setSignalByAsset({});
    setCancelToken(0);
    lineMemory.current = null;
  }

  const scoped = scopedPreviewAsset({
    orgId,
    boundOrg: bound.orgId,
    droppedId: bound.orgId === orgId ? bound.droppedId : asset?.id ?? null,
    asset,
  });
  const sheetOpen = bound.orgId === orgId && open;
  const census = floorCensus({
    assets,
    incidents,
    assetIds: assets.map((item) => item.id),
  });
  const demoLabel = demoNote(demo);
  const line = lineHeading(assets);
  const voiceWorld = useMemo(() => voiceWorldFromFactory({
    orgId,
    fetchMode,
    machines,
    incidents,
    edges,
    graphSource: graph.source,
  }), [orgId, fetchMode, machines, incidents, edges, graph.source]);
  const voiceScope = {
    orgId,
    userId: session?.user_id ?? "",
    membershipId: `${session?.role ?? ""}\u001f${devRole}`,
  };
  const simulatedWorld:typeof voiceWorld={...voiceWorld,incidentFeed:"ready",graphSource:"LIVE",
    assets:sample.map(m=>({id:m.id,name:m.name,code:m.id,line:"Process line 01",signals:[],incidents:[],warning:!!m.status})),
    edges:sample.slice(1).map((m,i)=>({id:m.id,source:sample[i].id,target:m.id,relation:"feeds"}))};
  const voiceKey = `${voiceScope.orgId}\u001f${voiceScope.userId}\u001f${voiceScope.membershipId}`;

  useEffect(() => {
    if (!sheetOpen) return;
    sheetRef.current?.focus();
  }, [sheetOpen]);

  useEffect(() => {
    if (!sheetOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.repeat) return;
      const owner = escapeOwner({
        accountDialog: document.querySelector("dialog[open]") !== null,
        commandPalette: commandOpen,
        terminal: terminalOpen,
        inspector: true,
      });
      if (owner !== "spatial-inspector") return;
      event.preventDefault();
      setCancelToken((value) => value + 1);
      setOpen(false);
      openerRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sheetOpen, commandOpen, terminalOpen]);

  const scopedId = scoped?.id ?? null;
  useEffect(() => {
    if (scopedId) {
      if (!lineMemory.current) {
        const active = document.activeElement;
        lineMemory.current = {
          presentation,
          focusId: active instanceof HTMLElement && active.id ? active.id : null,
        };
      }
      return;
    }
    const stored = lineMemory.current;
    if (!stored) return;
    lineMemory.current = null;
    setPresentation(stored.presentation);
    const node = stored.focusId ? document.getElementById(stored.focusId) : null;
    const target = node instanceof HTMLElement ? node : document.getElementById("spatial-floor-stage");
    target?.focus();
  }, [scopedId, presentation]);

  useEffect(() => {
    onRequestImpact(sheetOpen ? scopedId : null);
    return () => onRequestImpact(null);
  }, [sheetOpen, scopedId, onRequestImpact]);

  const evidenceMachine = useMemo(
    () => (scopedId ? machines.find((item) => item.id === scopedId) ?? null : null),
    [machines, scopedId],
  );
  const pins = useMemo(
    () => (evidenceMachine ? schematicPinsFromSpec(evidenceMachine.id, evidenceMachine.geometrySpec) : []),
    [evidenceMachine],
  );
  const selectedSignalId = evidenceMachine ? signalByAsset[evidenceMachine.id] ?? null : null;
  const incidentFeed = incidents === "loading" || incidents === "unavailable" ? incidents : "ready";
  const assetIncidents = evidenceMachine && incidents !== "loading" && incidents !== "unavailable"
    ? incidents.filter((row) => row.assetId === evidenceMachine.id).map((row) => ({
        id: row.id,
        status: row.status,
        text: row.text ?? null,
      }))
    : [];
  const panel = evidenceMachine && orgId.trim()
    ? panelFromFactory({
        orgId,
        machine: evidenceMachine,
        fetchMode,
        incidents: assetIncidents,
        selectedSignalId,
        nowMs: Date.now(),
        generation: orgId,
        incidentFeed,
      })
    : null;
  const shownImpact: ImpactView = !sheetOpen || !scopedId || impact.state === "idle" || impact.assetId !== scopedId
    ? { state: "idle" }
    : impact;
  const signalChoices = evidenceMachine
    ? evidenceMachine.signals.flatMap((signal) => {
        const name = signal.name.trim();
        if (!name) return [];
        return [{ id: `${evidenceMachine.id}\u001f${name}`, name }];
      })
    : [];
  const restoreFocusElement = useCallback((id: string | null) => {
    const node = id ? document.getElementById(id) : null;
    const target = node instanceof HTMLElement ? node : document.getElementById("spatial-floor-stage");
    target?.focus();
  }, []);
  const restoreFilters = useCallback((next: FocusFilters) => {
    setPresentation(next.presentation);
  }, []);

  function closeInspector() {
    setOpen(false);
    openerRef.current?.focus();
  }

  function choosePresentation(next: FloorPresentation) {
    setSimulation(false);
    setTechnical(false);
    setPresentation(next);
    setAdvanced(false);
  }

  return (
    <StageFrame
      toolbar={
        <div className={styles.floorHead}>
          <div className={styles.identity}>
            <p className={styles.kicker}>{orgName}</p>
            <h1 className={styles.lineTitle}>{simulation?"Process line 01":line}</h1>
            {simulation?<span>Simulation · 4 stations · 1 warning</span>:<><div className={styles.metaRow}>
              <SourceLabel mode={fetchMode} />
              <EvidenceTime raw={updatedRaw} />
              {demoLabel ? <span className={styles.demoChip}>{demoLabel}</span> : null}
            </div>
            <p className={styles.census}>{censusCopy(census)}</p></>}
          </div>
          <div className={styles.switcher} role="group" aria-label="Factory presentation">
            <Walkthrough selected={scopedId} onSelect={onSelect} className={styles.barButton} />
            {!assets.length && fetchMode==="LIVE" && !simulation && !advanced && presentation==="floor" && <button className={styles.barButton} onClick={()=>{setTechnical(false);setSimulation(true)}}>Try simulation</button>}
            {PRESENTATIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`${styles.barButton} ${!advanced && presentation === item.id ? styles.segOn : ""}`}
                aria-pressed={!advanced && presentation === item.id}
                onClick={() => choosePresentation(item.id)}
              >
                {item.label}
              </button>
            ))}
            <button
              type="button"
              className={`${styles.barButton} ${advanced ? styles.segOn : ""}`}
              aria-pressed={advanced}
              onClick={() => {setSimulation(false);setAdvanced(true)}}
            >
              Advanced
            </button>
            <button
              type="button"
              id={CLASSIC_BUTTON_ID}
              className={`${styles.barButton} ${styles.classic}`}
              onClick={onClassic}
            >
              <AppWindow size={16} aria-hidden="true" />
              Classic view
            </button>
            <button
              type="button"
              id={INSPECT_BUTTON_ID} disabled={simulation}
              className={styles.barButton}
              ref={openerRef}
              aria-expanded={sheetOpen}
              aria-controls={INSPECTOR_ID}
              onClick={() => {
                if (sheetOpen) closeInspector();
                else setOpen(true);
              }}
            >
              Inspect selection
            </button>
          </div>
        </div>
      }
    >
      <div className={sheetOpen ? styles.layoutOpen : styles.layout}>
        <div className={styles.child}>
          {advanced ? (
            children
          ) : !technical && presentation==="floor" && (assets.length>0||simulation) && fetchMode!=="OFFLINE" ? (
            <ProcessScene demo={simulation} setDemo={setSimulation} picked={sampleId} setPicked={setSampleId} assets={assets} links={connections} selected={scoped ? selectedId : null} onSelect={onSelect}
              onInspect={()=>setOpen(true)} onList={()=>{setSimulation(false);setTechnical(true)}} inspecting={sheetOpen}/>
          ) : (
            <SpatialFloor
              key={orgId}
              orgId={orgId}
              fetchMode={fetchMode}
              errorDetail={errorDetail}
              assets={assets}
              edges={edges}
              nodes={nodes}
              graph={graph}
              selectedId={scoped ? selectedId : null}
              onSelect={onSelect}
              onShowLine={onShowLine}
              onRetry={onRetry}
              presentation={presentation}
              attentionFeed={incidentFeed}
              fitToken={fitToken}
              onFit={() => setFitToken((value) => value + 1)}
              inspecting={sheetOpen && Boolean(scoped)}
              cancelToken={cancelToken}
              signalId={selectedSignalId}
              pins={pins}
              onRestoreFocus={restoreFocusElement}
              onRestoreFilters={restoreFilters}
            />
          )}
        </div>
        <InspectorSheet
          id={INSPECTOR_ID}
          open={sheetOpen}
          title={scoped ? scoped.name : "No asset selected"}
          subtitle={scoped ? `${scoped.code} · ${scoped.id}` : null}
          onClose={closeInspector}
          sheetRef={sheetRef}
        >
          <EvidenceInspector
            panel={panel}
            signals={signalChoices}
            onSelectSignal={(signalId) => {
              if (!evidenceMachine) return;
              const assetId = evidenceMachine.id;
              setSignalByAsset((current) => ({ ...current, [assetId]: signalId }));
            }}
            impact={shownImpact}
            knownIds={knownIds}
            onSelectAsset={onSelect}
            onShowLine={onShowLine}
            onRetry={onRetry}
            offline={fetchMode === "OFFLINE"}
            empty={scoped ? "The selected asset is not in the loaded factory list." : "Nothing is selected in this organisation."}
          />
        </InspectorSheet>
      </div>
      <VoiceDock
        key={voiceKey+String(simulation)}
        scope={voiceScope}
        world={simulation?simulatedWorld:voiceWorld}
        language={language}
        stageMounted
        selectedId={simulation?sampleId:scoped?.id ?? null}
        preferredSignalByAsset={signalByAsset}
        onFocus={simulation?setSampleId:onSelect}
        onClear={simulation?()=>setSampleId(""):onShowLine}
        onSignal={(assetId, signalId) => {
          setSignalByAsset((current) => ({ ...current, [assetId]: signalId }));
        }}
        onPresentation={simulation?()=>{}:choosePresentation}
      />
    </StageFrame>
  );
}
