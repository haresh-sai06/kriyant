"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import * as THREE from "three";
import { Check, Maximize2, OctagonAlert, TriangleAlert, Unlink } from "lucide-react";
import KnowledgeGraphCanvas from "@/components/twins/KnowledgeGraphCanvas";
import type { KnowledgeGraphData } from "@/lib/twinApi";
import type { TwinFetchMode } from "@/lib/spatial/preview";
import {
  applyContainsLine,
  cameraDecision,
  emptyPlantCopy,
  fetchFailureCopy,
  floorMarker,
  AMBER_MEANING,
  floorOrder,
  layoutFloor,
  markerCopy,
  priorityLead,
  placeLabels,
  placementCaption,
  poseForBounds,
  selectionStep,
  type CameraPose,
  type FloorAssetInput,
  type FloorEdgeInput,
  type FloorGraphView,
  type FloorMarker,
  type FloorNodeInput,
  type FloorPresentation,
  type PlacedAsset,
} from "@/lib/spatial/floor";
import {
  acknowledgeRestore,
  advanceFocus,
  clonePose,
  createFocusState,
  obstacleFromAsset,
  planTreatment,
  syncFocus,
  type FocusFilters,
  type FocusState,
  type PinCandidate,
  type SyncFocusInput,
} from "@/lib/spatial/focus";
import { initialDetail, modelStamp, resolveVisual, tierSummary, type DetailLevel, type ResolvedVisual } from "@/lib/spatial/hero";
import { mountStage, type StageTreatment } from "./stageScene";
import styles from "./spatial.module.css";

const NO_PINS: readonly PinCandidate[] = [];

function applyPose(target: CameraPose, pose: CameraPose) {
  target.target[0] = pose.target[0];
  target.target[1] = pose.target[1];
  target.target[2] = pose.target[2];
  target.yaw = pose.yaw;
  target.pitch = pose.pitch;
  target.distance = pose.distance;
}

function MarkerIcon({ kind }: { kind: FloorMarker }) {
  const copy = markerCopy(kind);
  const icon =
    kind === "healthy" ? (
      <Check size={16} aria-hidden="true" />
    ) : kind === "warning" ? (
      <TriangleAlert size={16} aria-hidden="true" />
    ) : kind === "incident" ? (
      <OctagonAlert size={16} aria-hidden="true" />
    ) : (
      <Unlink size={16} aria-hidden="true" />
    );
  return (
    <span className={styles.mark} data-marker={kind} title={copy.detail}>
      {icon}
      <span className={styles.markText}>{copy.label}</span>
    </span>
  );
}

function AssetList({
  assets,
  order,
  placement,
  visuals,
  selectedId,
  onSelect,
  heading,
}: {
  assets: ReadonlyMap<string, FloorAssetInput>;
  order: readonly string[];
  placement: ReadonlyMap<string, string>;
  visuals: ReadonlyMap<string, ResolvedVisual>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  heading: string;
}) {
  return (
    <div className={styles.assetList}>
      <h2 className={styles.listHeading}>{heading}</h2>
      {order.length === 0 ? (
        <p className={styles.muted}>No assets in this organisation.</p>
      ) : (
        <ul className={styles.assetRows}>
          {order.map((id) => {
            const asset = assets.get(id);
            const marker = floorMarker({
              openIncident: (asset?.openIncidentIds.length ?? 0) > 0,
              warning: asset?.warning ?? false,
              signal: asset?.signal ?? "unknown",
            });
            const place = placement.get(id) ?? "unplaced";
            return (
              <li key={id}>
                <button
                  type="button"
                  className={styles.assetButton}
                  aria-pressed={id === selectedId}
                  onClick={() => onSelect(id)}
                >
                  <MarkerIcon kind={marker} />
                  <span className={styles.assetName}>{asset?.name ?? id}</span>
                  <span className={styles.assetMeta}>{asset?.code ?? id}</span>
                  <span className={styles.assetMeta}>{place}</span>
                  <span className={styles.assetMeta}>{visuals.get(id)?.shortLabel ?? "Schematic"}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function FloorStage({
  placed,
  links,
  assets,
  visuals,
  selectedId,
  onSelect,
  order,
  scopeKey,
  ready,
  fitToken,
  onFit,
  caption,
  detail,
  onDetail,
  failed,
  onFailed,
  inspecting,
  cancelToken,
  signalId,
  pins,
  filters,
  onRestoreFocus,
  onRestoreFilters,
}: {
  placed: readonly PlacedAsset[];
  links: readonly { id: string; source: string; target: string }[];
  assets: ReadonlyMap<string, FloorAssetInput>;
  visuals: ReadonlyMap<string, ResolvedVisual>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  order: readonly string[];
  scopeKey: string;
  ready: boolean;
  fitToken: number;
  onFit: () => void;
  caption: string;
  detail: DetailLevel;
  onDetail: () => void;
  failed: boolean;
  onFailed: (failed: boolean) => void;
  inspecting: boolean;
  cancelToken: number;
  signalId: string | null;
  pins: readonly PinCandidate[];
  filters: FocusFilters;
  onRestoreFocus: (id: string | null) => void;
  onRestoreFilters: (filters: FocusFilters) => void;
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const poseRef = useRef<CameraPose>(poseForBounds(null));
  const fittedScope = useRef<string | null>(null);
  const seenFit = useRef(0);
  const selectedRef = useRef(selectedId);
  const onSelectRef = useRef(onSelect);
  const onFailedRef = useRef(onFailed);
  const assetsRef = useRef(assets);
  const labelRefs = useRef(new Map<string, HTMLButtonElement>());
  const projectRef = useRef(new THREE.Vector3());
  const onFrameRef = useRef<(camera: THREE.Camera) => void>(() => {});
  const focusRef = useRef<FocusState | null>(null);
  const treatmentRef = useRef<StageTreatment>({ phase: "line", assetId: null, outlineOnly: detail === "reduced", partName: null });
  const onUserPoseRef = useRef(() => {});
  const inputRef = useRef<SyncFocusInput | null>(null);
  const reducedRef = useRef(false);
  const rafRef = useRef(0);
  const seenCancel = useRef(cancelToken);
  const restoreFocusRef = useRef(onRestoreFocus);
  const restoreFiltersRef = useRef(onRestoreFilters);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  restoreFocusRef.current = onRestoreFocus;
  restoreFiltersRef.current = onRestoreFilters;
  onUserPoseRef.current = () => {
    const current = focusRef.current;
    const input = inputRef.current;
    if (!current?.transition || !input) return;
    const sampled = syncFocus(current, { ...input, cancel: "drag", now: performance.now() });
    focusRef.current = sampled;
    applyPose(poseRef.current, sampled.pose);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
  };
  selectedRef.current = selectedId;
  onSelectRef.current = onSelect;
  onFailedRef.current = onFailed;
  assetsRef.current = assets;

  const bounds = useMemo(() => {
    if (placed.length === 0) return null;
    return {
      minX: Math.min(...placed.map((item) => item.x)),
      maxX: Math.max(...placed.map((item) => item.x)),
      minZ: Math.min(...placed.map((item) => item.z)),
      maxZ: Math.max(...placed.map((item) => item.z)),
    };
  }, [placed]);

  const signature = `${placed.map((item) => `${item.id}@${item.x},${item.z}`).join("|")}#${links.map((link) => link.id).join(",")}`;
  const modelSignature = modelStamp(
    placed.map((item) => visuals.get(item.id) ?? resolveVisual({ id: item.id, placed: true }, detail)),
  );

  onFrameRef.current = (camera) => {
    const rect = mountRef.current?.getBoundingClientRect();
    if (!rect) return;
    const project = projectRef.current;
    const boxes = [];
    for (const item of placed) {
      const element = labelRefs.current.get(item.id);
      if (!element) continue;
      const labelY = visuals.get(item.id)?.labelY ?? 1.35;
      project.set(item.x, labelY, item.z).project(camera);
      const behind = project.z > 1;
      const x = (project.x * 0.5 + 0.5) * rect.width;
      const y = (-project.y * 0.5 + 0.5) * rect.height;
      element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -120%)`;
      if (behind || x < -40 || y < -40 || x > rect.width + 40 || y > rect.height + 40) {
        element.dataset.collision = "hide";
        continue;
      }
      const marker = element.dataset.marker;
      boxes.push({
        id: item.id,
        x,
        y,
        width: element.offsetWidth || 96,
        height: element.offsetHeight || 32,
        selected: item.id === selectedRef.current,
        urgent: marker === "incident" || marker === "warning",
      });
    }
    const resolved = new Map(placeLabels(boxes).map((item) => [item.id, item.visible]));
    for (const box of boxes) {
      const element = labelRefs.current.get(box.id);
      if (!element) continue;
      element.dataset.collision = resolved.get(box.id) ? "show" : "hide";
    }
  };

  useEffect(() => {
    const sync = () => {
      setTheme(document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light");
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const explicit = fitToken !== seenFit.current;
    const decision = cameraDecision({
      scopeKey,
      fittedScope: fittedScope.current,
      explicitFit: explicit,
      ready,
    });
    if (explicit) seenFit.current = fitToken;
    if (!decision.fit || decision.fittedScope == null) return;
    poseRef.current = poseForBounds(bounds);
    fittedScope.current = decision.fittedScope;
    if (focusRef.current) {
      focusRef.current = { ...focusRef.current, pose: clonePose(poseRef.current), transition: null };
    }
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
  }, [scopeKey, fitToken, ready, bounds]);

  const pinKey = pins.map((pin) => `${pin.signalId}\t${pin.partName}\t${pin.verified ? 1 : 0}\t${pin.label}`).join("\n");
  const frameKey = placed.map((item) => {
    const box = visuals.get(item.id)?.bounds;
    return `${item.id}:${item.x}:${item.z}:${box?.width ?? ""}:${box?.height ?? ""}:${box?.depth ?? ""}`;
  }).join("|");
  const presentation = filters.presentation;

  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => {
      reducedRef.current = media.matches;
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    if (!focusRef.current) focusRef.current = createFocusState(clonePose(poseRef.current), filters);
    const visual = selectedId ? visuals.get(selectedId) : undefined;
    const placedAsset = selectedId ? placed.find((item) => item.id === selectedId) : undefined;
    const assetFrame = placedAsset && visual
      ? { id: placedAsset.id, x: placedAsset.x, z: placedAsset.z, width: visual.bounds.width, height: visual.bounds.height, depth: visual.bounds.depth }
      : null;
    const obstacles = placed.flatMap((item) => {
      const bounds = visuals.get(item.id)?.bounds;
      if (!bounds) return [];
      return [obstacleFromAsset({ id: item.id, x: item.x, z: item.z, width: bounds.width, height: bounds.height, depth: bounds.depth })];
    });
    const rect = mountRef.current?.getBoundingClientRect();
    const width = rect?.width || 1440;
    const height = rect?.height || 700;
    const active = document.activeElement;
    const focusElementId = active instanceof HTMLElement && active.id ? active.id : null;
    // The sheet is a grid column, or a block under this stage below 1100px.
    // The measured stage is already the free region, so the pose is not shifted again.
    const baseInput: SyncFocusInput = {
      assetId: selectedId,
      signalId,
      inspecting,
      now: performance.now(),
      reducedMotion: reducedRef.current,
      focusElementId,
      frame: assetFrame,
      obstacles,
      viewport: { width, height },
      inspector: { edge: "none", sizePx: 0 },
      filters,
      pins,
      outlineOnly: detail === "reduced",
      cancel: null,
    };
    inputRef.current = baseInput;
    const priorTransition = focusRef.current.transition;
    let next = focusRef.current;
    if (!next.transition) next = { ...next, pose: clonePose(poseRef.current) };
    if (cancelToken !== seenCancel.current) {
      seenCancel.current = cancelToken;
      next = syncFocus(next, { ...baseInput, cancel: "escape", now: performance.now() });
    }
    next = syncFocus(next, { ...baseInput, cancel: null, now: performance.now() });
    if (next.restoreFocusId) restoreFocusRef.current(next.restoreFocusId);
    if (next.restoreFilters) restoreFiltersRef.current(next.restoreFilters);
    if (next.restoreFocusId || next.restoreFilters) next = acknowledgeRestore(next);
    const continuing = Boolean(next.transition && priorTransition && next.transition === priorTransition);
    focusRef.current = next;
    const plan = planTreatment({
      phase: next.phase,
      assetId: next.assetId,
      outlineOnly: next.outlineOnly,
      pin: next.pin,
      assetIds: placed.map((item) => item.id),
    });
    treatmentRef.current = {
      phase: next.phase,
      assetId: next.assetId,
      outlineOnly: next.outlineOnly,
      partName: plan.partName,
    };
    if (!continuing) applyPose(poseRef.current, next.pose);
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    if (!next.transition) return;
    const loop = (now: number) => {
      rafRef.current = 0;
      const current = focusRef.current;
      if (!current?.transition) return;
      const advanced = advanceFocus(current, now);
      focusRef.current = advanced;
      applyPose(poseRef.current, advanced.pose);
      if (advanced.transition) rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
    };
    // pinKey and frameKey stand in for pins, placement, and bounds.
    // Callbacks are read through refs. A new function or array identity does not restart the flight.
  }, [selectedId, inspecting, signalId, cancelToken, detail, presentation, pinKey, frameKey]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || failed) return;
    const drawn = placed.flatMap((item) => {
      const visual = visuals.get(item.id);
      return visual ? [visual] : [];
    });
    const controller = mountStage({
      container,
      theme,
      detail,
      placed,
      links,
      visuals: drawn,
      bounds,
      getPose: () => poseRef.current,
      getSelectedId: () => selectedRef.current,
      getTreatment: () => treatmentRef.current,
      onUserPose: () => onUserPoseRef.current(),
      getMarker: (id) => {
        const asset = assetsRef.current.get(id);
        return floorMarker({
          openIncident: (asset?.openIncidentIds.length ?? 0) > 0,
          warning: asset?.warning ?? false,
          signal: asset?.signal ?? "unknown",
        });
      },
      onSelect: (id) => onSelectRef.current(id),
      onFrame: (camera) => onFrameRef.current(camera),
      onLost: () => onFailedRef.current(true),
    });
    if (!controller) {
      onFailedRef.current(true);
      return;
    }
    return () => controller.dispose();
    // Placement, theme, detail, and model identity rebuild the scene.
    // Selection and signal lamps are read each frame and are not dependencies.
  }, [signature, theme, detail, modelSignature, failed]);

  function onStageKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      if (event.repeat) return;
      const current = focusRef.current;
      const input = inputRef.current;
      if (!current?.transition || !input) return;
      event.preventDefault();
      const sampled = syncFocus(current, { ...input, cancel: "escape", now: performance.now() });
      focusRef.current = sampled;
      applyPose(poseRef.current, sampled.pose);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      rafRef.current = 0;
      return;
    }
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft" && event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const direction = event.key === "ArrowRight" || event.key === "ArrowDown" ? "next" : "prev";
    const next = selectionStep(order, selectedId, direction);
    if (next) onSelect(next);
  }

  const activeLabel = selectedId ? `spatial-floor-label-${selectedId}` : undefined;

  return (
    <div className={styles.floorStage}>
      <div
        id="spatial-floor-stage"
        className={styles.stageHit}
        tabIndex={0}
        role="application"
        aria-label="Factory line. Arrow keys select the same asset as the labels. Escape stops a camera move and keeps the selection."
        aria-activedescendant={activeLabel}
        onKeyDown={onStageKey}
      >
        {failed ? (
          <div className={styles.stageFallback}>
            <p>WebGL is unavailable. The list selects the same assets.</p>
            <button type="button" className={styles.barButton} onClick={() => onFailed(false)}>
              Try the 3D stage again
            </button>
          </div>
        ) : (
          <div ref={mountRef} className={styles.stageMount} />
        )}
        <div className={styles.labelLayer} hidden={failed}>
          {placed.map((item) => {
            const asset = assets.get(item.id);
            const marker = floorMarker({
              openIncident: (asset?.openIncidentIds.length ?? 0) > 0,
              warning: asset?.warning ?? false,
              signal: asset?.signal ?? "unknown",
            });
            return (
              <button
                key={item.id}
                id={`spatial-floor-label-${item.id}`}
                type="button"
                className={styles.machineLabel}
                data-selected={item.id === selectedId ? "true" : "false"}
                data-marker={marker}
                data-collision="show"
                tabIndex={-1}
                ref={(node) => {
                  if (node) labelRefs.current.set(item.id, node);
                  else labelRefs.current.delete(item.id);
                }}
                onClick={() => onSelect(item.id)}
              >
                <MarkerIcon kind={marker} />
                <span>{asset?.name ?? item.id}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className={styles.stageTools}>
        <div className={styles.toolRow}>
          <button type="button" className={styles.barButton} onClick={onFit}>
            <Maximize2 size={16} aria-hidden="true" />
            Fit
          </button>
          <button
            type="button"
            className={styles.barButton}
            aria-pressed={detail === "reduced"}
            onClick={onDetail}
          >
            {detail === "reduced" ? "Full detail" : "Reduced detail"}
          </button>
        </div>
        <p className={styles.caption}>{caption}</p>
      </div>
    </div>
  );
}

export function SpatialFloor({
  orgId,
  fetchMode,
  errorDetail,
  assets,
  edges,
  nodes,
  graph,
  selectedId,
  onSelect,
  onShowLine,
  onRetry,
  presentation,
  attentionFeed,
  fitToken,
  onFit,
  inspecting = false,
  cancelToken = 0,
  signalId = null,
  pins = NO_PINS,
  onRestoreFocus,
  onRestoreFilters,
}: {
  orgId: string;
  fetchMode: TwinFetchMode;
  errorDetail: string | null;
  assets: readonly FloorAssetInput[];
  edges: readonly FloorEdgeInput[];
  nodes: readonly FloorNodeInput[];
  graph: FloorGraphView;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onShowLine: () => void;
  onRetry: () => void;
  presentation: FloorPresentation;
  attentionFeed: "loading" | "unavailable" | "ready";
  fitToken: number;
  onFit: () => void;
  inspecting?: boolean;
  cancelToken?: number;
  signalId?: string | null;
  pins?: readonly PinCandidate[];
  onRestoreFocus?: (id: string | null) => void;
  onRestoreFilters?: (filters: FocusFilters) => void;
}) {
  const prepared = useMemo(() => applyContainsLine(assets, edges, nodes), [assets, edges, nodes]);
  const layout = useMemo(() => layoutFloor(prepared, edges), [prepared, edges]);
  const order = useMemo(() => floorOrder(layout), [layout]);
  const byId = useMemo(() => new Map(prepared.map((asset) => [asset.id, asset])), [prepared]);
  const placement = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of layout.placed) map.set(item.id, item.placement === "verified" ? "Surveyed" : "Illustrative");
    for (const item of layout.unplaced) map.set(item.id, "Unplaced");
    return map;
  }, [layout]);
  const [detail, setDetail] = useState<DetailLevel>("full");
  const [stageFailed, setStageFailed] = useState(false);
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) setDetail(initialDetail(true));
  }, []);
  const visuals = useMemo(() => {
    const placedIds = new Set(layout.placed.map((item) => item.id));
    const map = new Map<string, ResolvedVisual>();
    for (const asset of prepared) {
      map.set(
        asset.id,
        resolveVisual(
          {
            id: asset.id,
            declaredClass: asset.declaredClass ?? null,
            classSource: asset.classSource ?? "unavailable",
            generatedSpec: asset.generatedSpec ?? null,
            placed: placedIds.has(asset.id),
          },
          detail,
        ),
      );
    }
    return map;
  }, [prepared, layout.placed, detail]);
  const filters = useMemo<FocusFilters>(() => ({ presentation }), [presentation]);
  const attention = useMemo(() => priorityLead({
    feed: attentionFeed,
    assets: prepared.map((asset) => {
      const bounds = visuals.get(asset.id)?.bounds;
      const span = bounds ? bounds.width * bounds.height * bounds.depth : undefined;
      return {
        id: asset.id,
        name: asset.name,
        code: asset.code,
        warning: asset.warning,
        openIncident: asset.openIncidentIds.length > 0,
        span,
      };
    }),
  }), [attentionFeed, prepared, visuals]);
  const caption = `${placementCaption(layout)} ${tierSummary([...visuals.values()])}`.trim();
  const failure = fetchFailureCopy(errorDetail);
  const empty = emptyPlantCopy(orgId);

  let body: ReactNode;
  if (fetchMode === "LOADING" && assets.length === 0) {
    body = (
      <div className={styles.emptyBlock} role="status">
        <h2>Loading factory assets</h2>
        <p>The factory page is still loading this organisation. No stand-in machines are shown.</p>
      </div>
    );
  } else if (assets.length === 0 && fetchMode === "OFFLINE") {
    body = (
      <div className={styles.emptyBlock}>
        <h2>{failure.title}</h2>
        <p>{failure.detail}</p>
        <button type="button" className={styles.barButton} onClick={onRetry}>
          Retry factory fetch
        </button>
      </div>
    );
  } else if (assets.length === 0) {
    body = (
      <div className={styles.emptyBlock}>
        <h2>{empty.title}</h2>
        <p>{empty.detail}</p>
        <Link className={styles.barButton} href={empty.href}>
          {empty.action}
        </Link>
      </div>
    );
  } else if (presentation === "list") {
    body = (
      <AssetList
        assets={byId}
        order={order}
        placement={placement}
        visuals={visuals}
        selectedId={selectedId}
        onSelect={onSelect}
        heading="All assets"
      />
    );
  } else if (presentation === "dependencies") {
    const graphData: KnowledgeGraphData = {
      nodes: graph.nodes,
      edges: graph.edges,
      source: graph.source,
      error: graph.error,
    };
    body = (
      <div className={styles.dependencyLayout}>
        <div className={styles.linkList}>
          <h2 className={styles.listHeading}>Production links</h2>
          {layout.links.length === 0 ? (
            <p className={styles.muted}>No confirmed production links. Unrelated edges are not drawn.</p>
          ) : (
            <ul className={styles.assetRows}>
              {layout.links.map((link) => (
                <li key={link.id} className={styles.linkRow}>
                  <button type="button" className={styles.textButton} aria-pressed={selectedId === link.source} onClick={() => onSelect(link.source)}>
                    {byId.get(link.source)?.name ?? link.source}
                  </button>
                  <span className={styles.assetMeta}>{link.relation}</span>
                  <button type="button" className={styles.textButton} aria-pressed={selectedId === link.target} onClick={() => onSelect(link.target)}>
                    {byId.get(link.target)?.name ?? link.target}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <KnowledgeGraphCanvas
          graph={graphData}
          selectedId={selectedId ?? undefined}
          onSelectNode={(id, kind) => {
            if (kind === "machine" && byId.has(id)) onSelect(id);
          }}
        />
      </div>
    );
  } else {
    body = (
      <>
        {layout.placed.length > 0 ? (
          <FloorStage
            placed={layout.placed}
            links={layout.links}
            assets={byId}
            visuals={visuals}
            selectedId={selectedId}
            onSelect={onSelect}
            order={order}
            scopeKey={orgId || "none"}
            ready={fetchMode !== "LOADING"}
            fitToken={fitToken}
            onFit={onFit}
            caption={caption}
            detail={detail}
            onDetail={() => setDetail((current) => (current === "reduced" ? "full" : "reduced"))}
            failed={stageFailed}
            onFailed={setStageFailed}
            inspecting={inspecting}
            cancelToken={cancelToken}
            signalId={signalId}
            pins={pins}
            filters={filters}
            onRestoreFocus={onRestoreFocus ?? (() => {})}
            onRestoreFilters={onRestoreFilters ?? (() => {})}
          />
        ) : (
          <div className={styles.emptyBlock}>
            <h2>No geometry on the line</h2>
            <p>{caption} Disconnected assets stay in the list.</p>
          </div>
        )}
        <div className={stageFailed ? styles.altListOpen : styles.altList}>
          <AssetList
            assets={byId}
            order={order}
            placement={placement}
            visuals={visuals}
            selectedId={selectedId}
            onSelect={onSelect}
            heading="Assets"
          />
        </div>
        {layout.unplaced.length > 0 && !stageFailed ? (
          <div className={styles.unplacedBlock}>
            <AssetList
              assets={byId}
              order={layout.unplaced.map((item) => item.id)}
              placement={placement}
              visuals={visuals}
              selectedId={selectedId}
              onSelect={onSelect}
              heading="Unplaced"
            />
          </div>
        ) : null}
      </>
    );
  }

  return (
    <div className={styles.floorWorkspace} data-spatial-floor="on">
      <div className={styles.priority} data-spatial-priority={attention.state}>
        <p>{attention.text}</p>
        <p>{AMBER_MEANING}</p>
        {attention.primary ? (
          <button type="button" className={styles.barButton} onClick={() => onSelect(attention.primary?.id ?? "")}>
            Show {attention.primary.name}
          </button>
        ) : null}
        {attention.alternatives.length > 0 ? (
          <ul className={styles.assetRows}>
            {attention.alternatives.map((item) => (
              <li key={item.id}>
                <button type="button" className={styles.textButton} onClick={() => onSelect(item.id)}>
                  Alternative: {item.name}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {fetchMode === "OFFLINE" && assets.length > 0 ? (
        <div className={styles.inlineNote} role="status">
          <p>
            <strong>{failure.title}.</strong> {failure.detail}
          </p>
          <button type="button" className={styles.barButton} onClick={onRetry}>
            Retry factory fetch
          </button>
        </div>
      ) : null}
      {selectedId ? (
        <button type="button" className={styles.textButton} onClick={onShowLine}>
          Show the line
        </button>
      ) : (
        <p className={styles.muted}>Line overview. Select a mesh, label, list row, or graph node.</p>
      )}
      {body}
    </div>
  );
}
