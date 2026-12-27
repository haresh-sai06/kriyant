"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AppWindow } from "lucide-react";
import { useEnterprise } from "@/components/chrome/EnterpriseProvider";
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
  WITHHELD_REASON,
  escapeOwner,
  scopedPreviewAsset,
  type PreviewAssetRef,
  type TwinFetchMode,
} from "@/lib/spatial/preview";
import { EvidenceTime } from "./EvidenceTime";
import { InlineRecovery } from "./InlineRecovery";
import { InspectorSheet } from "./InspectorSheet";
import { SourceLabel } from "./SourceLabel";
import { SpatialFloor } from "./SpatialFloor";
import { StageFrame } from "./StageFrame";
import { StateMarker } from "./StateMarker";
import { StatusMessage } from "./StatusMessage";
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
  children: ReactNode;
}) {
  const { commandOpen, terminalOpen } = useEnterprise();
  const [bound, setBound] = useState<{ orgId: string; droppedId: string | null }>({ orgId, droppedId: null });
  const [open, setOpen] = useState(false);
  const [presentation, setPresentation] = useState<FloorPresentation>("floor");
  const [advanced, setAdvanced] = useState(false);
  const [fitToken, setFitToken] = useState(0);
  const openerRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLElement>(null);

  if (bound.orgId !== orgId) {
    setBound({ orgId, droppedId: asset?.id ?? null });
    setOpen(false);
    setPresentation("floor");
    setAdvanced(false);
    setFitToken(0);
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
      setOpen(false);
      openerRef.current?.focus();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sheetOpen, commandOpen, terminalOpen]);

  function closeInspector() {
    setOpen(false);
    openerRef.current?.focus();
  }

  function choosePresentation(next: FloorPresentation) {
    setPresentation(next);
    setAdvanced(false);
  }

  return (
    <StageFrame
      toolbar={
        <div className={styles.floorHead}>
          <div className={styles.identity}>
            <p className={styles.kicker}>{orgName}</p>
            <h1 className={styles.lineTitle}>{line}</h1>
            <div className={styles.metaRow}>
              <SourceLabel mode={fetchMode} />
              <EvidenceTime raw={updatedRaw} />
              {demoLabel ? <span className={styles.demoChip}>{demoLabel}</span> : null}
            </div>
            <p className={styles.census}>{censusCopy(census)}</p>
          </div>
          <div className={styles.switcher} role="group" aria-label="Factory presentation">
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
              onClick={() => setAdvanced(true)}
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
              id={INSPECT_BUTTON_ID}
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
              fitToken={fitToken}
              onFit={() => setFitToken((value) => value + 1)}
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
          <SourceLabel mode={fetchMode} />
          <EvidenceTime raw={scoped ? scoped.lastSeen : null} />
          <StateMarker asset={scoped} />
          {scoped ? (
            <StatusMessage tone="unavailable">{WITHHELD_REASON}</StatusMessage>
          ) : (
            <StatusMessage tone="empty">Nothing is selected in this organisation.</StatusMessage>
          )}
          {fetchMode === "OFFLINE" ? (
            <InlineRecovery
              title="Factory fetch is offline"
              detail="Retry uses the factory page load. This preview did not start a second poller."
              actionLabel="Retry factory fetch"
              onAction={onRetry}
            />
          ) : null}
          {!scoped ? (
            <InlineRecovery
              title="Nothing is selected"
              detail="Choose an asset on the floor, in the list, or in the dependency graph. Switching organisation closes this inspector."
              actionLabel="Close"
              onAction={closeInspector}
            />
          ) : null}
        </InspectorSheet>
      </div>
    </StageFrame>
  );
}
