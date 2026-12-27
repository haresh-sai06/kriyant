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
  cameraOffset,
  emptyPlantCopy,
  fetchFailureCopy,
  floorMarker,
  floorOrder,
  layoutFloor,
  markerCopy,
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
import styles from "./spatial.module.css";

const SELECT_COLOR = 0x006e65;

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
  selectedId,
  onSelect,
  heading,
}: {
  assets: ReadonlyMap<string, FloorAssetInput>;
  order: readonly string[];
  placement: ReadonlyMap<string, string>;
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
  selectedId,
  onSelect,
  order,
  scopeKey,
  ready,
  fitToken,
  onFit,
  caption,
}: {
  placed: readonly PlacedAsset[];
  links: readonly { id: string; source: string; target: string }[];
  assets: ReadonlyMap<string, FloorAssetInput>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  order: readonly string[];
  scopeKey: string;
  ready: boolean;
  fitToken: number;
  onFit: () => void;
  caption: string;
}) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const poseRef = useRef<CameraPose>(poseForBounds(null));
  const fittedScope = useRef<string | null>(null);
  const seenFit = useRef(0);
  const selectedRef = useRef(selectedId);
  const onSelectRef = useRef(onSelect);
  const outlines = useRef(new Map<string, THREE.Object3D>());
  const labelRefs = useRef(new Map<string, HTMLButtonElement>());
  const [failed, setFailed] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  selectedRef.current = selectedId;
  onSelectRef.current = onSelect;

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
  }, [scopeKey, fitToken, ready, bounds]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container || failed) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "default" });
    } catch {
      setFailed(true);
      return;
    }
    const gl = renderer.getContext();
    if (!gl || gl.isContextLost()) {
      renderer.dispose();
      setFailed(true);
      return;
    }

    const dark = theme === "dark";
    const width = Math.max(container.clientWidth || 0, 320);
    const height = Math.max(container.clientHeight || 0, 240);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.setAttribute("aria-hidden", "true");
    container.replaceChildren(renderer.domElement);

    const scene = new THREE.Scene();
    const background = dark ? 0x10181a : 0xf4f6f5;
    scene.background = new THREE.Color(background);
    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 4000);
    scene.add(new THREE.AmbientLight(0xffffff, dark ? 0.7 : 0.85));
    const hemi = new THREE.HemisphereLight(0xffffff, dark ? 0x243034 : 0xc5ccc9, 0.7);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 0.9);
    sun.position.set(12, 22, 10);
    scene.add(sun);

    const disposables: Array<{ dispose: () => void }> = [];
    const interactive: THREE.Object3D[] = [];
    outlines.current = new Map();
    const at = new Map(placed.map((item) => [item.id, item]));

    const floorGeo = new THREE.PlaneGeometry(Math.max(40, (bounds ? bounds.maxX - bounds.minX : 10) + 24), Math.max(24, (bounds ? bounds.maxZ - bounds.minZ : 8) + 16));
    const floorMat = new THREE.MeshStandardMaterial({ color: dark ? 0x182224 : 0xe7ecea, roughness: 0.95, metalness: 0 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    if (bounds) {
      floor.position.set((bounds.minX + bounds.maxX) / 2, 0, (bounds.minZ + bounds.maxZ) / 2);
    }
    scene.add(floor);
    disposables.push(floorGeo, floorMat);

    for (const link of links) {
      const from = at.get(link.source);
      const to = at.get(link.target);
      if (!from || !to) continue;
      const geometry = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(from.x, 0.04, from.z),
        new THREE.Vector3(to.x, 0.04, to.z),
      ]);
      const material = new THREE.LineBasicMaterial({ color: dark ? 0x6d7c80 : 0x5e6b6e });
      scene.add(new THREE.Line(geometry, material));
      disposables.push(geometry, material);
    }

    const bodyGeo = new THREE.BoxGeometry(1.5, 1.15, 1.25);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: dark ? 0x8e9aa0 : 0xd5dbd8,
      roughness: 0.55,
      metalness: 0.2,
    });
    const outlineSource = new THREE.BoxGeometry(1.72, 1.38, 1.46);
    const edgeGeo = new THREE.EdgesGeometry(outlineSource);
    outlineSource.dispose();
    const edgeMat = new THREE.LineBasicMaterial({ color: SELECT_COLOR });
    disposables.push(bodyGeo, bodyMat, edgeGeo, edgeMat);

    for (const item of placed) {
      const group = new THREE.Group();
      group.position.set(item.x, 0.58, item.z);
      group.userData.machineId = item.id;
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.userData.machineId = item.id;
      body.castShadow = false;
      group.add(body);
      const outline = new THREE.LineSegments(edgeGeo, edgeMat);
      outline.visible = item.id === selectedRef.current;
      outline.userData.machineId = item.id;
      group.add(outline);
      outlines.current.set(item.id, outline);
      group.traverse((child) => {
        child.userData.machineId = item.id;
        if (child instanceof THREE.Mesh) interactive.push(child);
      });
      scene.add(group);
    }

    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let dragging = false;
    let dragDist = 0;
    let lastX = 0;
    let lastY = 0;
    const onDown = (event: PointerEvent) => {
      dragging = true;
      dragDist = 0;
      lastX = event.clientX;
      lastY = event.clientY;
    };
    const onMove = (event: PointerEvent) => {
      if (!dragging) return;
      const dx = event.clientX - lastX;
      const dy = event.clientY - lastY;
      dragDist += Math.hypot(dx, dy);
      lastX = event.clientX;
      lastY = event.clientY;
      poseRef.current.yaw -= dx * 0.006;
      poseRef.current.pitch = Math.max(0.2, Math.min(1.25, poseRef.current.pitch + dy * 0.006));
    };
    const onUp = (event: PointerEvent) => {
      const wasDrag = dragDist >= 5;
      dragging = false;
      if (wasDrag) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(interactive, false)[0]?.object;
      const hitId = hit?.userData?.machineId;
      if (typeof hitId === "string") onSelectRef.current(hitId);
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      poseRef.current.distance = Math.max(8, poseRef.current.distance + event.deltaY * 0.02);
    };
    const onLost = (event: Event) => {
      event.preventDefault();
      setFailed(true);
    };
    renderer.domElement.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
    renderer.domElement.addEventListener("webglcontextlost", onLost);

    const resize = () => {
      const nextWidth = container.clientWidth || width;
      const nextHeight = container.clientHeight || height;
      camera.aspect = nextWidth / Math.max(nextHeight, 1);
      camera.updateProjectionMatrix();
      renderer.setSize(nextWidth, nextHeight);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);

    const project = new THREE.Vector3();
    let frame = 0;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      const pose = poseRef.current;
      const eye = cameraOffset(pose);
      camera.position.set(eye.x, eye.y, eye.z);
      camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
      const rect = renderer.domElement.getBoundingClientRect();
      const boxes = [];
      for (const item of placed) {
        const element = labelRefs.current.get(item.id);
        if (!element) continue;
        project.set(item.x, 1.35, item.z).project(camera);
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
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      renderer.domElement.removeEventListener("wheel", onWheel);
      renderer.domElement.removeEventListener("webglcontextlost", onLost);
      disposables.forEach((item) => item.dispose());
      outlines.current = new Map();
      renderer.dispose();
    };
  }, [signature, theme, failed]);

  useEffect(() => {
    for (const [id, outline] of outlines.current) outline.visible = id === selectedId;
  }, [selectedId, signature]);

  function onStageKey(event: KeyboardEvent<HTMLDivElement>) {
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
        className={styles.stageHit}
        tabIndex={0}
        role="application"
        aria-label="Factory line. Arrow keys select the same asset as the labels."
        aria-activedescendant={activeLabel}
        onKeyDown={onStageKey}
      >
        {failed ? (
          <p className={styles.stageFallback}>WebGL is unavailable. The list below selects the same assets.</p>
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
        <button type="button" className={styles.barButton} onClick={onFit}>
          <Maximize2 size={16} aria-hidden="true" />
          Fit
        </button>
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
  fitToken,
  onFit,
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
  fitToken: number;
  onFit: () => void;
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
  const caption = placementCaption(layout);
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
            selectedId={selectedId}
            onSelect={onSelect}
            order={order}
            scopeKey={orgId || "none"}
            ready={fetchMode !== "LOADING"}
            fitToken={fitToken}
            onFit={onFit}
            caption={caption}
          />
        ) : (
          <div className={styles.emptyBlock}>
            <h2>No geometry on the line</h2>
            <p>{caption} Disconnected assets stay in the list.</p>
          </div>
        )}
        <div className={styles.altList}>
          <AssetList
            assets={byId}
            order={order}
            placement={placement}
            selectedId={selectedId}
            onSelect={onSelect}
            heading="Assets"
          />
        </div>
        {layout.unplaced.length > 0 ? (
          <div className={styles.unplacedBlock}>
            <AssetList
              assets={byId}
              order={layout.unplaced.map((item) => item.id)}
              placement={placement}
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
