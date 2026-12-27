"use client";

import * as THREE from "three";
import { cameraOffset, type CameraPose, type FloorBounds, type FloorMarker } from "@/lib/spatial/floor";
import {
  cameraClipping,
  cappedPixelRatio,
  createRefCache,
  geometryCacheKey,
  isSharedModel,
  lampColor,
  noteCanvasClosed,
  noteCanvasOpened,
  SELECTION_COLOR,
  shouldDraw,
  type PartMaterial,
  type RecipePart,
  type ResolvedVisual,
} from "@/lib/spatial/hero";

const geometryCache = createRefCache<THREE.BufferGeometry>();

export interface StageTreatment {
  phase: "line" | "selected" | "inspecting";
  assetId: string | null;
  /** Reduced detail keeps the selection outline and does not clone transparent materials. */
  outlineOnly: boolean;
  partName: string | null;
}

export interface StageMountInput {
  container: HTMLElement;
  theme: "light" | "dark";
  detail: "full" | "reduced";
  placed: readonly { id: string; x: number; z: number }[];
  links: readonly { source: string; target: string }[];
  visuals: readonly ResolvedVisual[];
  bounds: FloorBounds | null;
  getPose: () => CameraPose;
  getSelectedId: () => string | null;
  getMarker: (id: string) => FloorMarker;
  getTreatment?: () => StageTreatment;
  onSelect: (id: string) => void;
  onUserPose?: () => void;
  onFrame: (camera: THREE.Camera) => void;
  onLost: () => void;
}

function createGeometry(part: RecipePart): THREE.BufferGeometry {
  switch (part.shape) {
    case "box":
      return new THREE.BoxGeometry(part.size[0] ?? 1, part.size[1] ?? 1, part.size[2] ?? 1);
    case "plane":
      return new THREE.PlaneGeometry(part.size[0] ?? 1, part.size[1] ?? 1);
    case "cylinder":
      return new THREE.CylinderGeometry(
        part.size[0] ?? 0.1,
        part.size[1] ?? 0.1,
        part.size[2] ?? 0.2,
        Math.max(3, Math.round(part.size[3] ?? 8)),
      );
    case "cone":
      return new THREE.ConeGeometry(part.size[0] ?? 0.1, part.size[1] ?? 0.2, Math.max(3, Math.round(part.size[2] ?? 12)));
    case "sphere":
      return new THREE.SphereGeometry(
        part.size[0] ?? 0.1,
        Math.max(3, Math.round(part.size[1] ?? 8)),
        Math.max(2, Math.round(part.size[2] ?? 6)),
      );
    case "torus":
      return new THREE.TorusGeometry(
        part.size[0] ?? 0.2,
        part.size[1] ?? 0.05,
        Math.max(3, Math.round(part.size[2] ?? 8)),
        Math.max(3, Math.round(part.size[3] ?? 12)),
      );
    default:
      return new THREE.BoxGeometry(0.2, 0.2, 0.2);
  }
}

function createMaterial(kind: PartMaterial, theme: "light" | "dark"): THREE.MeshStandardMaterial {
  const dark = theme === "dark";
  switch (kind) {
    case "brushed-metal":
      return new THREE.MeshStandardMaterial({ color: dark ? 0xaeb8bc : 0xc5ced2, metalness: 0.72, roughness: 0.34 });
    case "satin-paint":
      return new THREE.MeshStandardMaterial({ color: dark ? 0xd5ddd9 : 0xe4eae7, metalness: 0.08, roughness: 0.46 });
    case "satin-dark":
      return new THREE.MeshStandardMaterial({ color: dark ? 0x243330 : 0x3e5552, metalness: 0.12, roughness: 0.5 });
    case "rubber":
      return new THREE.MeshStandardMaterial({ color: dark ? 0x141817 : 0x1c2221, metalness: 0.02, roughness: 0.92 });
    case "hazard-amber":
      return new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.05, roughness: 0.55 });
    case "hazard-black":
      return new THREE.MeshStandardMaterial({ color: dark ? 0x101211 : 0x1a1c1b, metalness: 0.04, roughness: 0.7 });
    case "guard":
      return new THREE.MeshStandardMaterial({
        color: dark ? 0x7f9e9a : 0x9bb8b4,
        metalness: 0.05,
        roughness: 0.18,
        transparent: true,
        opacity: dark ? 0.34 : 0.38,
      });
    case "contact":
      return new THREE.MeshStandardMaterial({
        color: 0x000000,
        transparent: true,
        opacity: dark ? 0.42 : 0.18,
        depthWrite: false,
        roughness: 1,
        metalness: 0,
      });
    case "lamp":
      return new THREE.MeshStandardMaterial({ color: 0x6d7c80, metalness: 0.1, roughness: 0.4 });
    default:
      return new THREE.MeshStandardMaterial({ color: 0xc5ced2, roughness: 0.5 });
  }
}

function disposeMaterial(material: THREE.Material): void {
  const textured = material as THREE.MeshStandardMaterial;
  textured.map?.dispose();
  textured.normalMap?.dispose();
  textured.roughnessMap?.dispose();
  textured.metalnessMap?.dispose();
  textured.emissiveMap?.dispose();
  textured.alphaMap?.dispose();
  material.dispose();
}

function backgroundColor(element: HTMLElement, theme: "light" | "dark"): number {
  let node: HTMLElement | null = element;
  while (node) {
    const value = getComputedStyle(node).backgroundColor;
    const match = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (match) {
      const alpha = match[4] == null ? 1 : Number(match[4]);
      if (alpha > 0.5) {
        return (Number(match[1]) << 16) + (Number(match[2]) << 8) + Number(match[3]);
      }
    }
    node = node.parentElement;
  }
  return theme === "dark" ? 0x0f1215 : 0xf5f7f6;
}

/**
 * One WebGL stage. Geometry for reviewed family models is cached by model and revision.
 * Generated specs are not cached. Selection and marker changes recolor the lamp and the
 * outline; they do not rebuild meshes. Nothing in this module animates, loads a texture
 * URL, or downloads a model.
 */
export function mountStage(input: StageMountInput): { dispose: () => void } | null {
  noteCanvasOpened();
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      antialias: input.detail === "full",
      alpha: false,
      powerPreference: "default",
      failIfMajorPerformanceCaveat: false,
    });
  } catch {
    noteCanvasClosed();
    return null;
  }
  const gl = renderer.getContext();
  if (!gl || gl.isContextLost()) {
    renderer.dispose();
    renderer.domElement.remove();
    noteCanvasClosed();
    return null;
  }

  const held: { key: string; shared: boolean; geo: THREE.BufferGeometry }[] = [];
  const materials: THREE.Material[] = [];
  const sharedMaterials = new Map<PartMaterial, THREE.MeshStandardMaterial>();
  const records: { id: string; edges: THREE.LineSegments; lamp: THREE.MeshStandardMaterial | null; marker: FloorMarker | null }[] = [];
  const interactive: THREE.Object3D[] = [];
  const treatable: { mesh: THREE.Mesh; assetId: string; partName: string; baseMaterial: THREE.Material; lamp: boolean }[] = [];
  const clones: THREE.Material[] = [];
  let partOutline: THREE.LineSegments | null = null;
  let treatmentKey = "";
  let disposed = false;

  const restoreTreatment = () => {
    for (const item of treatable) item.mesh.material = item.baseMaterial;
    for (const material of clones) material.dispose();
    clones.length = 0;
    if (partOutline) {
      partOutline.removeFromParent();
      partOutline.geometry.dispose();
      const outlineMaterial = partOutline.material;
      if (!Array.isArray(outlineMaterial)) outlineMaterial.dispose();
      partOutline = null;
    }
  };

  const takeGeometry = (modelId: string, geometryKey: string, part: RecipePart): THREE.BufferGeometry => {
    const shared = isSharedModel(modelId);
    const key = geometryCacheKey(modelId, geometryKey, part);
    const geo = geometryCache.acquire(key, shared, () => createGeometry(part));
    held.push({ key, shared, geo });
    return geo;
  };

  const takeEdges = (visual: ResolvedVisual): THREE.BufferGeometry => {
    const shared = isSharedModel(visual.modelId);
    const key = `${visual.modelId}|${visual.geometryKey}|edges|${visual.bounds.width}|${visual.bounds.height}|${visual.bounds.depth}`;
    const geo = geometryCache.acquire(key, shared, () => {
      const source = new THREE.BoxGeometry(visual.bounds.width + 0.08, visual.bounds.height + 0.08, visual.bounds.depth + 0.08);
      const edges = new THREE.EdgesGeometry(source);
      source.dispose();
      return edges;
    });
    held.push({ key, shared, geo });
    return geo;
  };

  const materialFor = (kind: PartMaterial): THREE.MeshStandardMaterial => {
    if (kind === "lamp") {
      const material = createMaterial(kind, input.theme);
      materials.push(material);
      return material;
    }
    const existing = sharedMaterials.get(kind);
    if (existing) return existing;
    const material = createMaterial(kind, input.theme);
    sharedMaterials.set(kind, material);
    materials.push(material);
    return material;
  };

  let frame = 0;
  let running = true;
  let hidden = typeof document !== "undefined" && document.hidden;
  let intersecting = true;
  let contextLost = false;
  let resizeObserver: ResizeObserver | null = null;
  let intersection: IntersectionObserver | null = null;
  let onVisibility: (() => void) | null = null;
  let onDown: ((event: PointerEvent) => void) | null = null;
  let onMove: ((event: PointerEvent) => void) | null = null;
  let onUp: ((event: PointerEvent) => void) | null = null;
  let onWheel: ((event: WheelEvent) => void) | null = null;
  let onLost: ((event: Event) => void) | null = null;

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    running = false;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    resizeObserver?.disconnect();
    intersection?.disconnect();
    if (onVisibility) document.removeEventListener("visibilitychange", onVisibility);
    if (onDown) renderer.domElement.removeEventListener("pointerdown", onDown);
    if (onMove) window.removeEventListener("pointermove", onMove);
    if (onUp) window.removeEventListener("pointerup", onUp);
    if (onWheel) renderer.domElement.removeEventListener("wheel", onWheel);
    if (onLost) renderer.domElement.removeEventListener("webglcontextlost", onLost);
    restoreTreatment();
    for (const item of held) geometryCache.release(item.key, item.shared, item.geo);
    for (const material of materials) disposeMaterial(material);
    renderer.dispose();
    renderer.domElement.remove();
    noteCanvasClosed();
  };

  const width = Math.max(input.container.clientWidth || 0, 320);
  const height = Math.max(input.container.clientHeight || 0, 240);
  renderer.setPixelRatio(cappedPixelRatio(window.devicePixelRatio || 1, input.detail));
  renderer.setSize(width, height, false);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.domElement.style.display = "block";
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  renderer.domElement.setAttribute("aria-hidden", "true");
  input.container.replaceChildren(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(backgroundColor(input.container, input.theme));
  const span = input.bounds
    ? Math.max(8, Math.hypot(input.bounds.maxX - input.bounds.minX, input.bounds.maxZ - input.bounds.minZ))
    : 12;
  const opening = cameraClipping(input.getPose().distance, span);
  const camera = new THREE.PerspectiveCamera(40, width / Math.max(height, 1), opening.near, opening.far);

  const dark = input.theme === "dark";
  scene.add(new THREE.AmbientLight(0xffffff, dark ? 0.55 : 0.72));
  scene.add(new THREE.HemisphereLight(0xffffff, dark ? 0x243034 : 0xc5ccc9, 0.65));
  const sun = new THREE.DirectionalLight(0xffffff, dark ? 1.05 : 0.9);
  sun.position.set(8, 14, 10);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xffffff, 0.35);
  fill.position.set(-6, 6, -4);
  scene.add(fill);

  const floorWidth = Math.max(16, (input.bounds ? input.bounds.maxX - input.bounds.minX : 8) + 14);
  const floorDepth = Math.max(12, (input.bounds ? input.bounds.maxZ - input.bounds.minZ : 6) + 10);
  const floorGeo = new THREE.PlaneGeometry(floorWidth, floorDepth);
  const floorMat = new THREE.MeshStandardMaterial({ color: dark ? 0x181c20 : 0xe7ecea, roughness: 0.96, metalness: 0 });
  materials.push(floorMat);
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  if (input.bounds) floor.position.set((input.bounds.minX + input.bounds.maxX) / 2, 0, (input.bounds.minZ + input.bounds.maxZ) / 2);
  floor.receiveShadow = false;
  scene.add(floor);
  held.push({ key: "floor", shared: false, geo: floorGeo });

  const at = new Map(input.placed.map((item) => [item.id, item]));
  const linkMat = new THREE.LineBasicMaterial({ color: dark ? 0x6d7c80 : 0x5e6b6e });
  materials.push(linkMat);
  for (const link of input.links) {
    const from = at.get(link.source);
    const to = at.get(link.target);
    if (!from || !to) continue;
    const geometry = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(from.x, 0.03, from.z),
      new THREE.Vector3(to.x, 0.03, to.z),
    ]);
    scene.add(new THREE.Line(geometry, linkMat));
    held.push({ key: `link-${link.source}-${link.target}`, shared: false, geo: geometry });
  }

  const edgeMat = new THREE.LineBasicMaterial({ color: SELECTION_COLOR });
  materials.push(edgeMat);

  try {
    for (const visual of input.visuals) {
      if (!visual.drawn) continue;
      const place = at.get(visual.assetId);
      if (!place) continue;
      const group = new THREE.Group();
      group.position.set(place.x, 0, place.z);
      group.name = visual.assetId;
      let lamp: THREE.MeshStandardMaterial | null = null;
      for (const part of visual.parts) {
        const geometry = takeGeometry(visual.modelId, visual.geometryKey, part);
        const material = materialFor(part.material);
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = part.name;
        mesh.position.set(part.position[0], part.position[1], part.position[2]);
        mesh.rotation.set(part.rotation[0], part.rotation[1], part.rotation[2]);
        mesh.userData.assetId = visual.assetId;
        mesh.userData.baseMaterial = material;
        mesh.userData.partName = part.name;
        treatable.push({
          mesh,
          assetId: visual.assetId,
          partName: part.name,
          baseMaterial: material,
          lamp: part.material === "lamp",
        });
        if (part.pick) {
          interactive.push(mesh);
        } else {
          mesh.raycast = () => undefined;
        }
        if (part.material === "lamp") lamp = material;
        group.add(mesh);
      }
      const edges = new THREE.LineSegments(takeEdges(visual), edgeMat);
      edges.position.y = visual.bounds.height / 2;
      edges.visible = false;
      edges.raycast = () => undefined;
      group.add(edges);
      records.push({ id: visual.assetId, edges, lamp, marker: null });
      scene.add(group);
    }
  } catch {
    dispose();
    return null;
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let dragging = false;
  let dragDist = 0;
  let lastX = 0;
  let lastY = 0;
  let userPoseSent = false;
  onDown = (event: PointerEvent) => {
    dragging = true;
    dragDist = 0;
    userPoseSent = false;
    lastX = event.clientX;
    lastY = event.clientY;
  };
  onMove = (event: PointerEvent) => {
    if (!dragging) return;
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    dragDist += Math.hypot(dx, dy);
    lastX = event.clientX;
    lastY = event.clientY;
    if (dragDist >= 5 && !userPoseSent) {
      userPoseSent = true;
      input.onUserPose?.();
    }
    const pose = input.getPose();
    pose.yaw -= dx * 0.006;
    pose.pitch = Math.max(0.2, Math.min(1.25, pose.pitch + dy * 0.006));
  };
  onUp = (event: PointerEvent) => {
    const wasDrag = dragDist >= 5;
    dragging = false;
    if (wasDrag || disposed) return;
    const rect = renderer.domElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(interactive, false);
    for (const hit of hits) {
      const id = hit.object.userData.assetId;
      if (typeof id === "string") {
        input.onSelect(id);
        break;
      }
    }
  };
  onWheel = (event: WheelEvent) => {
    event.preventDefault();
    input.onUserPose?.();
    const pose = input.getPose();
    pose.distance = Math.max(8, Math.min(4000, pose.distance + event.deltaY * 0.02));
  };
  onLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    input.onLost();
  };

  renderer.domElement.addEventListener("pointerdown", onDown);
  window.addEventListener("pointermove", onMove);
  window.addEventListener("pointerup", onUp);
  renderer.domElement.addEventListener("wheel", onWheel, { passive: false });
  renderer.domElement.addEventListener("webglcontextlost", onLost);

  const resize = () => {
    if (disposed) return;
    const nextWidth = Math.max(input.container.clientWidth || width, 1);
    const nextHeight = Math.max(input.container.clientHeight || height, 1);
    camera.aspect = nextWidth / nextHeight;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(cappedPixelRatio(window.devicePixelRatio || 1, input.detail));
    renderer.setSize(nextWidth, nextHeight, false);
  };
  resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(input.container);

  const draw = () => {
    if (disposed) return;
    const pose = input.getPose();
    const eye = cameraOffset(pose);
    camera.position.set(eye.x, eye.y, eye.z);
    camera.lookAt(pose.target[0], pose.target[1], pose.target[2]);
    const clip = cameraClipping(pose.distance, span);
    if (camera.near !== clip.near || camera.far !== clip.far) {
      camera.near = clip.near;
      camera.far = clip.far;
      camera.updateProjectionMatrix();
    }
    const treatment = input.getTreatment?.() ?? null;
    const treatmentNow = `${treatment?.phase ?? "line"}|${treatment?.assetId ?? ""}|${treatment?.outlineOnly ?? ""}|${treatment?.partName ?? ""}`;
    if (treatmentNow !== treatmentKey) {
      treatmentKey = treatmentNow;
      restoreTreatment();
      if (treatment && treatment.phase === "inspecting" && treatment.assetId && !treatment.outlineOnly) {
        for (const item of treatable) {
          if (item.lamp) continue;
          const selectedPart = item.assetId === treatment.assetId;
          const clone = (item.baseMaterial as THREE.MeshStandardMaterial).clone();
          clone.transparent = true;
          clone.depthWrite = false;
          if (selectedPart && treatment.partName && item.partName === treatment.partName) clone.opacity = 0.92;
          else if (selectedPart) clone.opacity = 0.34;
          else clone.opacity = 0.4;
          clones.push(clone);
          item.mesh.material = clone;
        }
        if (treatment.partName) {
          const part = treatable.find((item) => item.assetId === treatment.assetId && item.partName === treatment.partName);
          if (part) {
            const edges = new THREE.EdgesGeometry(part.mesh.geometry);
            const outlineMaterial = new THREE.LineBasicMaterial({ color: SELECTION_COLOR });
            partOutline = new THREE.LineSegments(edges, outlineMaterial);
            partOutline.raycast = () => undefined;
            part.mesh.add(partOutline);
          }
        }
      }
    }
    const selected = treatment && treatment.phase !== "line" ? treatment.assetId : input.getSelectedId();
    const showCage = !treatment?.partName;
    for (const record of records) {
      record.edges.visible = record.id === selected && showCage;
      if (!record.lamp) continue;
      const marker = input.getMarker(record.id);
      if (record.marker !== marker) {
        record.marker = marker;
        record.lamp.color.setHex(lampColor(marker));
      }
    }
    camera.updateMatrixWorld();
    input.onFrame(camera);
    renderer.render(scene, camera);
  };

  const schedule = () => {
    if (!running || frame || disposed) return;
    frame = requestAnimationFrame(tick);
  };
  const tick = () => {
    frame = 0;
    if (!running || disposed) return;
    if (!shouldDraw({ hidden, intersecting, contextLost })) return;
    draw();
    schedule();
  };
  onVisibility = () => {
    hidden = document.hidden;
    if (shouldDraw({ hidden, intersecting, contextLost })) schedule();
  };
  document.addEventListener("visibilitychange", onVisibility);
  intersection = new IntersectionObserver((entries) => {
    intersecting = entries.some((entry) => entry.isIntersecting);
    if (shouldDraw({ hidden, intersecting, contextLost })) schedule();
  });
  intersection.observe(input.container);

  if (shouldDraw({ hidden, intersecting, contextLost })) {
    draw();
    schedule();
  }

  return { dispose };
}
