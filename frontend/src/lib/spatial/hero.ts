/**
 * Pilot line geometry for the spatial floor.
 * Pure data and policy: no Three.js, no fetch, no texture URL, no animation clock.
 *
 * The pilot class is the automotive simulator's hydraulic press (PRS-1, equipmentClass
 * hydraulic_press). The same manifest declares feeder (FDR-1) and conveyor (CNV-1).
 * Those are the only reviewed family models. The M-12 name is the silhouette id of
 * that press family, shared by every asset that resolves to it.
 *
 * Blender is not used. There is no downloaded mesh and no asset-specific GLB.
 */

import type { FloorMarker } from "./floor";

export const TIER_ORDER = ["verified-asset", "reviewed-family", "generated", "schematic", "list"] as const;

export type ModelTier = (typeof TIER_ORDER)[number];

export type DetailLevel = "full" | "reduced";

export type PartShape = "box" | "cylinder" | "plane" | "cone" | "sphere" | "torus";

export type PartMaterial =
  | "brushed-metal"
  | "satin-paint"
  | "satin-dark"
  | "rubber"
  | "hazard-amber"
  | "hazard-black"
  | "guard"
  | "contact"
  | "lamp";

export interface RecipePart {
  name: string;
  shape: PartShape;
  /** box: w,h,d. cylinder: rTop,rBot,height,segments. plane: w,d. cone: r,h,segments. sphere: r,wSeg,hSeg. torus: r,tube,radial,tubular. */
  size: readonly number[];
  position: readonly [number, number, number];
  rotation: readonly [number, number, number];
  material: PartMaterial;
  detail: "always" | "full";
  pick: boolean;
}

export interface ModelBounds {
  width: number;
  height: number;
  depth: number;
}

export interface ModelRecipe {
  modelId: string;
  revision: number;
  tier: ModelTier;
  units: "metres";
  up: "Y";
  origin: "base-center";
  bounds: ModelBounds;
  parts: readonly RecipePart[];
  /** Design target for a compressed file. This checkout has no GLB, so callers measure buffer bytes instead. */
  downloads: false;
  motion: "static";
}

export interface ResolvedVisual {
  assetId: string;
  tier: ModelTier;
  modelId: string;
  revision: number;
  detail: DetailLevel;
  geometryKey: string;
  shortLabel: string;
  reason: string;
  illustrative: boolean;
  generated: boolean;
  downloads: false;
  motion: "static";
  drawn: boolean;
  labelY: number;
  bounds: ModelBounds;
  parts: readonly RecipePart[];
}

export interface VisualRequest {
  id: string;
  declaredClass?: string | null;
  classSource?: "declared" | "unavailable";
  generatedSpec?: unknown | null;
  placed: boolean;
}

export interface Disposable {
  dispose: () => void;
}

export interface RefCache<T extends Disposable> {
  acquire(key: string, shared: boolean, build: () => T): T;
  release(key: string, shared: boolean, value: T): void;
  size(): number;
  clear(): void;
}

export const TRIANGLE_BUDGET = 150_000;

/** Design target for a compressed hero file. Not a measured glTF size. */
export const COMPRESSED_MESH_BUDGET_BYTES = 3 * 1024 * 1024;

export const PIXEL_RATIO_CAP = 1.5;

export const REDUCED_PIXEL_RATIO_CAP = 1;

export const SELECTION_COLOR = 0x006e65;

export const HAZARD_AMBER = 0xc9a227;

export const PILOT_MODEL_ID = "kriyant.family.hydraulic-press.m12";

export const FEEDER_MODEL_ID = "kriyant.family.feeder";

export const CONVEYOR_MODEL_ID = "kriyant.family.conveyor";

export const SCHEMATIC_MODEL_ID = "kriyant.schematic.block";

export const FAMILY_REVISION = 1;

const MAX_PARTS = 48;

const MAX_EXTENT = 30;

const DENY_KEYS = new Set(["code", "script", "eval", "function", "import", "expression", "shader", "wasm"]);

const URL_VALUE = /^(https?:)?\/\/|^blob:|^data:|^javascript:/i;

const NONE_BOUNDS: ModelBounds = { width: 0, height: 0, depth: 0 };

let openCanvases = 0;

export function noteCanvasOpened(): number {
  openCanvases += 1;
  return openCanvases;
}

export function noteCanvasClosed(): number {
  openCanvases = Math.max(0, openCanvases - 1);
  return openCanvases;
}

export function openCanvasCount(): number {
  return openCanvases;
}

export function resetCanvasLedger(): void {
  openCanvases = 0;
}

export function isSharedModel(modelId: string): boolean {
  return modelId === PILOT_MODEL_ID || modelId === FEEDER_MODEL_ID || modelId === CONVEYOR_MODEL_ID || modelId === SCHEMATIC_MODEL_ID;
}

export function cappedPixelRatio(devicePixelRatio: number, detail: DetailLevel): number {
  const raw = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const cap = detail === "reduced" ? REDUCED_PIXEL_RATIO_CAP : PIXEL_RATIO_CAP;
  return Math.min(raw, cap);
}

export function initialDetail(saveData: boolean): DetailLevel {
  return saveData ? "reduced" : "full";
}

export function shouldDraw(input: { hidden: boolean; intersecting: boolean; contextLost: boolean }): boolean {
  return !input.contextLost && !input.hidden && input.intersecting;
}

export function cameraClipping(distance: number, span: number): { near: number; far: number } {
  const safeDistance = Number.isFinite(distance) && distance > 0 ? distance : 18;
  const safeSpan = Number.isFinite(span) && span > 0 ? span : 12;
  const near = Math.min(0.4, Math.max(0.05, safeDistance / 80));
  const far = Math.max(safeDistance + safeSpan * 8, safeDistance * 4, 40);
  return { near, far };
}

export function lampColor(marker: FloorMarker): number {
  switch (marker) {
    case "incident":
      return 0xa12424;
    case "warning":
      return 0x9a5b0a;
    case "healthy":
      return 0x1b6b4a;
    default:
      return 0x6d7c80;
  }
}

/** A connection, a class, or a sample on file is not a running motor. */
export function runningAppearance(_input: {
  placed: boolean;
  signal: "present" | "absent" | "unknown";
  declared: boolean;
}): { running: false; reason: string } {
  return {
    running: false,
    reason: "No verified operating mode is available. A declared class, a signal on file, or a connection is not a running motor.",
  };
}

export function motionPolicy(input: { operating: "running" | "stopped" | "unknown"; labeledPreview: boolean }): "static" | "labeled-preview" {
  if (input.labeledPreview && input.operating === "running") return "labeled-preview";
  return "static";
}

export function partTriangles(part: RecipePart): number {
  switch (part.shape) {
    case "box":
      return 12;
    case "plane":
      return 2;
    case "cylinder": {
      const seg = Math.max(3, Math.round(part.size[3] ?? 8));
      return part.size[0] === 0 || part.size[1] === 0 ? seg * 2 : seg * 4;
    }
    case "cone":
      return Math.max(3, Math.round(part.size[2] ?? 12)) * 2;
    case "sphere": {
      const width = Math.max(3, Math.round(part.size[1] ?? 8));
      const height = Math.max(2, Math.round(part.size[2] ?? 6));
      return width * Math.max(1, height - 1) * 2;
    }
    case "torus":
      return Math.max(3, Math.round(part.size[2] ?? 8)) * Math.max(3, Math.round(part.size[3] ?? 12)) * 2;
    default:
      return Number.POSITIVE_INFINITY;
  }
}

export function estimateTriangles(parts: readonly RecipePart[]): number {
  return parts.reduce((sum, part) => sum + partTriangles(part), 0);
}

export interface SceneStamp {
  placement: string;
  theme: "light" | "dark";
  detail: DetailLevel;
  models: string;
}

export interface LookStamp {
  selectedId: string | null;
  markers: string;
}

export function renderChange(
  prev: { scene: SceneStamp; look: LookStamp } | null,
  next: { scene: SceneStamp; look: LookStamp },
): "rebuild" | "materials" | "none" {
  if (!prev) return "rebuild";
  if (
    prev.scene.placement !== next.scene.placement
    || prev.scene.theme !== next.scene.theme
    || prev.scene.detail !== next.scene.detail
    || prev.scene.models !== next.scene.models
  ) {
    return "rebuild";
  }
  if (prev.look.selectedId !== next.look.selectedId || prev.look.markers !== next.look.markers) return "materials";
  return "none";
}

export function modelStamp(visuals: readonly Pick<ResolvedVisual, "assetId" | "tier" | "geometryKey">[]): string {
  return visuals.map((visual) => `${visual.assetId}:${visual.tier}:${visual.geometryKey}`).join("|");
}

export function createRefCache<T extends Disposable>(): RefCache<T> {
  const map = new Map<string, { value: T; refs: number }>();
  return {
    acquire(key, shared, build) {
      if (!shared) return build();
      const hit = map.get(key);
      if (hit) {
        hit.refs += 1;
        return hit.value;
      }
      const value = build();
      map.set(key, { value, refs: 1 });
      return value;
    },
    release(key, shared, value) {
      if (!shared) {
        value.dispose();
        return;
      }
      const hit = map.get(key);
      if (!hit || hit.value !== value) return;
      hit.refs -= 1;
      if (hit.refs <= 0) {
        hit.value.dispose();
        map.delete(key);
      }
    },
    size() {
      return map.size;
    },
    clear() {
      for (const hit of map.values()) hit.value.dispose();
      map.clear();
    },
  };
}

export function selectionFromHit(hitAssetId: unknown, knownIds: readonly string[]): string | null {
  if (typeof hitAssetId !== "string" || !knownIds.includes(hitAssetId)) return null;
  return hitAssetId;
}

type SpecResult = { ok: true; parts: RecipePart[]; hash: string } | { ok: false; reason: string };

function classToken(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/** Reviewed family tokens. A label or an archetype string is not a declaration. */
export function reviewedFamily(
  declaredClass: string | null | undefined,
  classSource: string | null | undefined,
): "press" | "feeder" | "conveyor" | "unknown" {
  if (classSource !== "declared") return "unknown";
  if (!declaredClass || !declaredClass.trim()) return "unknown";
  const token = classToken(declaredClass);
  if (token === "hydraulicpress" || token === "press") return "press";
  if (token === "feeder") return "feeder";
  if (token === "conveyor") return "conveyor";
  return "unknown";
}

function declaredFamily(request: VisualRequest): "press" | "feeder" | "conveyor" | "unknown" {
  return reviewedFamily(request.declaredClass, request.classSource);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`).join(",")}}`;
}

function stableHash(value: string): string {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function walkDenied(value: unknown, depth: number): string | null {
  if (depth > 8 || value == null) return null;
  if (typeof value === "string") return URL_VALUE.test(value.trim()) ? "external-url" : null;
  if (typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const reason = walkDenied(item, depth + 1);
      if (reason) return reason;
    }
    return null;
  }
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (DENY_KEYS.has(key.toLowerCase())) return "denied-key";
    const reason = walkDenied(entry, depth + 1);
    if (reason) return reason;
  }
  return null;
}

function finiteNumber(value: unknown): number | null {
  const number = typeof value === "number" ? value : Number.NaN;
  return Number.isFinite(number) ? number : null;
}

function materialOf(value: unknown): PartMaterial {
  const token = typeof value === "string" ? value : "";
  if (token === "steel_brushed" || token === "copper_coil") return "brushed-metal";
  if (token === "rubber_conveyor") return "rubber";
  if (token === "safety_accent") return "hazard-amber";
  if (token === "glass") return "guard";
  if (token === "emissive_beacon") return "lamp";
  return "satin-paint";
}

function validateGeneratedSpec(spec: unknown, detail: DetailLevel): SpecResult {
  if (spec == null) return { ok: false, reason: "empty" };
  if (typeof spec !== "object" || Array.isArray(spec)) return { ok: false, reason: "not-an-object" };
  const denied = walkDenied(spec, 0);
  if (denied) return { ok: false, reason: denied };
  const primitives = (spec as { primitives?: unknown }).primitives;
  if (!Array.isArray(primitives) || primitives.length === 0) return { ok: false, reason: "empty" };
  if (primitives.length > MAX_PARTS) return { ok: false, reason: "too-many-parts" };
  const parts: RecipePart[] = [];
  for (let index = 0; index < primitives.length; index += 1) {
    const primitive = primitives[index];
    if (typeof primitive !== "object" || primitive == null || Array.isArray(primitive)) return { ok: false, reason: "invalid-part" };
    const record = primitive as Record<string, unknown>;
    const shape = typeof record.shape === "string" ? record.shape : "box";
    const dims = Array.isArray(record.dimensions) ? record.dimensions : [];
    const position = Array.isArray(record.position) ? record.position : [];
    const rotation = Array.isArray(record.rotation) ? record.rotation : [0, 0, 0];
    const component = (list: unknown[], index: number): number | null => {
      if (index >= list.length || list[index] == null) return 0;
      return typeof list[index] === "number" && Number.isFinite(list[index]) ? (list[index] as number) : null;
    };
    const px = component(position, 0);
    const py = component(position, 1);
    const pz = component(position, 2);
    const rx = component(rotation, 0);
    const ry = component(rotation, 1);
    const rz = component(rotation, 2);
    if (px == null || py == null || pz == null || rx == null || ry == null || rz == null) {
      return { ok: false, reason: "non-finite" };
    }
    if ([px, py, pz, rx, ry, rz].some((item) => Math.abs(item) > MAX_EXTENT)) {
      return { ok: false, reason: "non-finite" };
    }
    const place: [number, number, number] = [px, py, pz];
    const spin: [number, number, number] = [rx, ry, rz];
    const name = typeof record.id === "string" && record.id.trim() ? record.id.trim().slice(0, 64) : `part-${index}`;
    const fallbackSegments = detail === "reduced" ? 8 : 12;
    const asked = record.segments;
    let segments = fallbackSegments;
    if (asked != null) {
      const parsed = finiteNumber(asked);
      if (parsed == null || parsed < 3 || parsed > 256) return { ok: false, reason: "invalid-part" };
      segments = Math.round(parsed);
    }
    const askedTube = record.tubularSegments;
    let tubular = 12;
    if (askedTube != null) {
      const parsed = finiteNumber(askedTube);
      if (parsed == null || parsed < 3 || parsed > 256) return { ok: false, reason: "invalid-part" };
      tubular = Math.round(parsed);
    }
    let part: RecipePart | null = null;
    if (shape === "cylinder") {
      const radiusTop = finiteNumber(dims[0]);
      const radiusBottom = finiteNumber(dims[1] ?? dims[0]);
      const height = finiteNumber(dims[2]);
      if (radiusTop == null || radiusBottom == null || height == null || radiusTop < 0 || radiusBottom < 0 || height <= 0) {
        return { ok: false, reason: "invalid-part" };
      }
      if (Math.max(radiusTop, radiusBottom, height) > MAX_EXTENT) return { ok: false, reason: "invalid-part" };
      part = {
        name,
        shape: "cylinder",
        size: [radiusTop, radiusBottom, height, segments],
        position: place,
        rotation: spin,
        material: materialOf(record.material),
        detail: "always",
        pick: true,
      };
    } else if (shape === "cone") {
      const radius = finiteNumber(dims[0]);
      const height = finiteNumber(dims[1] ?? dims[2]);
      if (radius == null || height == null || radius <= 0 || height <= 0 || Math.max(radius, height) > MAX_EXTENT) {
        return { ok: false, reason: "invalid-part" };
      }
      part = {
        name,
        shape: "cone",
        size: [radius, height, segments],
        position: place,
        rotation: spin,
        material: materialOf(record.material),
        detail: "always",
        pick: true,
      };
    } else if (shape === "sphere") {
      const radius = finiteNumber(dims[0]);
      if (radius == null || radius <= 0 || radius > MAX_EXTENT) return { ok: false, reason: "invalid-part" };
      part = {
        name,
        shape: "sphere",
        size: [radius, segments, Math.max(2, Math.round(segments / 2))],
        position: place,
        rotation: [0, 0, 0],
        material: materialOf(record.material),
        detail: "always",
        pick: true,
      };
    } else if (shape === "torus") {
      const radius = finiteNumber(dims[0]);
      const tube = finiteNumber(dims[1]);
      if (radius == null || tube == null || radius <= 0 || tube <= 0 || radius > MAX_EXTENT) return { ok: false, reason: "invalid-part" };
      part = {
        name,
        shape: "torus",
        size: [radius, tube, segments, tubular],
        position: place,
        rotation: spin,
        material: materialOf(record.material),
        detail: "always",
        pick: true,
      };
    } else if (shape === "box" || shape === "") {
      const width = finiteNumber(dims[0]);
      const height = finiteNumber(dims[1]);
      const depth = finiteNumber(dims[2]);
      if (width == null || height == null || depth == null || width <= 0 || height <= 0 || depth <= 0) return { ok: false, reason: "invalid-part" };
      if (Math.max(width, height, depth) > MAX_EXTENT) return { ok: false, reason: "invalid-part" };
      part = {
        name,
        shape: "box",
        size: [width, height, depth],
        position: place,
        rotation: spin,
        material: materialOf(record.material),
        detail: "always",
        pick: true,
      };
    } else {
      return { ok: false, reason: "invalid-part" };
    }
    parts.push(part);
  }
  if (estimateTriangles(parts) > TRIANGLE_BUDGET) return { ok: false, reason: "triangle-budget" };
  let hash = "0";
  try {
    hash = stableHash(stableStringify(spec));
  } catch {
    return { ok: false, reason: "invalid-part" };
  }
  return { ok: true, parts, hash };
}

function box(
  name: string,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  material: PartMaterial,
  detail: "always" | "full" = "always",
  pick = true,
): RecipePart {
  return { name, shape: "box", size: [w, h, d], position: [x, y, z], rotation: [0, 0, 0], material, detail, pick };
}

function cylinder(
  name: string,
  radiusTop: number,
  radiusBottom: number,
  height: number,
  segments: number,
  x: number,
  y: number,
  z: number,
  material: PartMaterial,
  rotation: readonly [number, number, number] = [0, 0, 0],
  detail: "always" | "full" = "always",
): RecipePart {
  return {
    name,
    shape: "cylinder",
    size: [radiusTop, radiusBottom, height, segments],
    position: [x, y, z],
    rotation,
    material,
    detail,
    pick: true,
  };
}

function plane(name: string, width: number, depth: number, y: number): RecipePart {
  return {
    name,
    shape: "plane",
    size: [width, depth],
    position: [0, y, 0],
    rotation: [-Math.PI / 2, 0, 0],
    material: "contact",
    detail: "always",
    pick: false,
  };
}

function applyDetail(parts: readonly RecipePart[], detail: DetailLevel): readonly RecipePart[] {
  const kept = detail === "full" ? parts : parts.filter((part) => part.detail === "always");
  if (detail === "full") return kept;
  return kept.map((part) => {
    if (part.shape !== "cylinder") return part;
    const segments = Math.min(part.size[3] ?? 8, 8);
    return { ...part, size: [part.size[0], part.size[1], part.size[2], segments] };
  });
}

function pressParts(): RecipePart[] {
  const alongX: [number, number, number] = [0, 0, Math.PI / 2];
  return [
    plane("contact", 2.7, 1.85, 0.012),
    box("plinth", 2.3, 0.22, 1.5, 0, 0.11, 0, "satin-dark"),
    box("foot-fl", 0.22, 0.06, 0.28, -0.95, 0.03, 0.5, "rubber", "full", false),
    box("foot-fr", 0.22, 0.06, 0.28, 0.95, 0.03, 0.5, "rubber", "full", false),
    box("foot-bl", 0.22, 0.06, 0.28, -0.95, 0.03, -0.5, "rubber", "full", false),
    box("foot-br", 0.22, 0.06, 0.28, 0.95, 0.03, -0.5, "rubber", "full", false),
    box("bolster", 1.7, 0.2, 1.1, 0, 0.32, 0, "brushed-metal"),
    box("die", 1.15, 0.12, 0.72, 0, 0.48, 0, "satin-paint"),
    box("upright-left", 0.34, 2.55, 1.2, -0.9, 1.7, 0, "satin-paint"),
    box("upright-right", 0.34, 2.55, 1.2, 0.9, 1.7, 0, "satin-paint"),
    box("crown", 2.2, 0.42, 1.28, 0, 3.12, 0, "satin-paint"),
    box("crosshead", 1.5, 0.1, 0.9, 0, 2.86, 0, "brushed-metal", "full"),
    box("crown-bevel", 2.05, 0.03, 0.04, 0, 2.9, 0.64, "brushed-metal", "full", false),
    cylinder("ram", 0.18, 0.18, 0.7, 16, 0, 2.4, 0, "brushed-metal"),
    cylinder("ram-rod", 0.1, 0.1, 0.5, 12, 0, 1.9, 0, "brushed-metal"),
    box("platen", 1.35, 0.16, 0.85, 0, 1.55, 0, "brushed-metal"),
    cylinder("guide-left", 0.07, 0.07, 1.2, 12, -0.48, 1.9, 0.12, "brushed-metal"),
    cylinder("guide-right", 0.07, 0.07, 1.2, 12, 0.48, 1.9, 0.12, "brushed-metal"),
    box("gib-left", 0.05, 0.55, 0.16, -0.62, 1.85, 0.4, "brushed-metal", "full"),
    box("gib-right", 0.05, 0.55, 0.16, 0.62, 1.85, 0.4, "brushed-metal", "full"),
    box("drive-housing", 0.55, 0.36, 0.46, 0.55, 3.5, -0.28, "satin-dark"),
    cylinder("drive-motor", 0.14, 0.14, 0.22, 12, 0.55, 3.78, -0.28, "brushed-metal"),
    box("tank", 0.4, 0.46, 0.34, 1.22, 0.45, -0.32, "satin-dark"),
    cylinder("pump", 0.1, 0.1, 0.16, 10, 1.22, 0.76, -0.32, "brushed-metal", [0, 0, 0], "full"),
    cylinder("hose-up", 0.035, 0.035, 1.7, 8, 1.12, 1.7, 0.48, "rubber"),
    cylinder("hose-across", 0.035, 0.035, 0.7, 8, 0.75, 2.95, 0.48, "rubber", alongX, "full"),
    cylinder("hose-drop", 0.03, 0.03, 0.4, 8, 1.18, 0.85, 0.05, "rubber", [0, 0, 0], "full"),
    box("guard-post-left", 0.05, 1.15, 0.05, -0.72, 0.95, 0.82, "satin-dark"),
    box("guard-post-right", 0.05, 1.15, 0.05, 0.72, 0.95, 0.82, "satin-dark"),
    box("guard-rail", 1.5, 0.05, 0.05, 0, 1.5, 0.82, "satin-dark"),
    box("guard-midrail", 1.5, 0.04, 0.04, 0, 0.55, 0.82, "satin-dark", "full"),
    box("guard-panel", 1.4, 0.85, 0.02, 0, 1.02, 0.84, "guard"),
    box("hazard-1", 0.12, 0.08, 0.03, -0.5, 0.16, 0.77, "hazard-amber", "full"),
    box("hazard-2", 0.12, 0.08, 0.03, -0.3, 0.16, 0.77, "hazard-black", "full"),
    box("hazard-3", 0.12, 0.08, 0.03, -0.1, 0.16, 0.77, "hazard-amber", "full"),
    box("hazard-4", 0.12, 0.08, 0.03, 0.1, 0.16, 0.77, "hazard-black", "full"),
    box("hazard-5", 0.12, 0.08, 0.03, 0.3, 0.16, 0.77, "hazard-amber", "full"),
    box("hazard-6", 0.12, 0.08, 0.03, 0.5, 0.16, 0.77, "hazard-black", "full"),
    box("lamp", 0.08, 0.08, 0.08, 0.78, 1.72, 0.88, "lamp"),
  ];
}

function feederParts(): RecipePart[] {
  return [
    plane("contact", 1.8, 1.15, 0.012),
    box("frame", 1.3, 0.14, 0.85, 0, 0.1, 0, "satin-dark"),
    box("hopper", 0.9, 0.55, 0.7, 0, 0.85, 0, "satin-paint"),
    box("hopper-lip", 1.05, 0.12, 0.85, 0, 1.18, 0, "satin-paint"),
    box("chute", 0.48, 0.1, 0.36, 0.78, 0.42, 0, "brushed-metal"),
    cylinder("drive", 0.12, 0.12, 0.36, 12, -0.55, 0.42, 0, "brushed-metal", [0, 0, Math.PI / 2]),
    box("lamp", 0.07, 0.07, 0.07, 0.4, 1.32, 0.4, "lamp"),
  ];
}

function conveyorParts(): RecipePart[] {
  const alongX: [number, number, number] = [0, 0, Math.PI / 2];
  return [
    plane("contact", 2.95, 0.95, 0.012),
    box("leg-fl", 0.08, 0.5, 0.08, -1.15, 0.25, 0.28, "satin-dark"),
    box("leg-fr", 0.08, 0.5, 0.08, 1.15, 0.25, 0.28, "satin-dark"),
    box("leg-bl", 0.08, 0.5, 0.08, -1.15, 0.25, -0.28, "satin-dark"),
    box("leg-br", 0.08, 0.5, 0.08, 1.15, 0.25, -0.28, "satin-dark"),
    box("deck", 2.6, 0.08, 0.72, 0, 0.54, 0, "satin-dark"),
    box("belt", 2.5, 0.05, 0.58, 0, 0.6, 0, "rubber"),
    box("rail-left", 2.5, 0.08, 0.04, 0, 0.68, 0.34, "brushed-metal"),
    box("rail-right", 2.5, 0.08, 0.04, 0, 0.68, -0.34, "brushed-metal"),
    cylinder("roller-a", 0.05, 0.05, 0.56, 8, -0.8, 0.56, 0, "brushed-metal", alongX),
    cylinder("roller-b", 0.05, 0.05, 0.56, 8, 0, 0.56, 0, "brushed-metal", alongX),
    cylinder("roller-c", 0.05, 0.05, 0.56, 8, 0.8, 0.56, 0, "brushed-metal", alongX, "full"),
    box("lamp", 0.07, 0.07, 0.07, 1.2, 0.82, 0.28, "lamp"),
  ];
}

function schematicParts(): RecipePart[] {
  return [
    plane("contact", 1.8, 1.5, 0.012),
    box("block", 1.5, 1.15, 1.25, 0, 0.575, 0, "satin-paint"),
    box("lamp", 0.08, 0.08, 0.08, 0.55, 1.19, 0.5, "lamp"),
  ];
}

const PRESS_BOUNDS: ModelBounds = { width: 3.05, height: 4.02, depth: 1.95 };

const FEEDER_BOUNDS: ModelBounds = { width: 2.15, height: 1.45, depth: 1.15 };

const CONVEYOR_BOUNDS: ModelBounds = { width: 3.05, height: 0.95, depth: 0.95 };

const SCHEMATIC_BOUNDS: ModelBounds = { width: 1.5, height: 1.15, depth: 1.25 };

export function familyRecipe(modelId: string, detail: DetailLevel): ModelRecipe | null {
  if (modelId === PILOT_MODEL_ID) {
    return {
      modelId,
      revision: FAMILY_REVISION,
      tier: "reviewed-family",
      units: "metres",
      up: "Y",
      origin: "base-center",
      bounds: PRESS_BOUNDS,
      parts: applyDetail(pressParts(), detail),
      downloads: false,
      motion: "static",
    };
  }
  if (modelId === FEEDER_MODEL_ID) {
    return {
      modelId,
      revision: FAMILY_REVISION,
      tier: "reviewed-family",
      units: "metres",
      up: "Y",
      origin: "base-center",
      bounds: FEEDER_BOUNDS,
      parts: applyDetail(feederParts(), detail),
      downloads: false,
      motion: "static",
    };
  }
  if (modelId === CONVEYOR_MODEL_ID) {
    return {
      modelId,
      revision: FAMILY_REVISION,
      tier: "reviewed-family",
      units: "metres",
      up: "Y",
      origin: "base-center",
      bounds: CONVEYOR_BOUNDS,
      parts: applyDetail(conveyorParts(), detail),
      downloads: false,
      motion: "static",
    };
  }
  if (modelId === SCHEMATIC_MODEL_ID) {
    return {
      modelId,
      revision: FAMILY_REVISION,
      tier: "schematic",
      units: "metres",
      up: "Y",
      origin: "base-center",
      bounds: SCHEMATIC_BOUNDS,
      parts: applyDetail(schematicParts(), detail),
      downloads: false,
      motion: "static",
    };
  }
  return null;
}

function boundsAround(parts: readonly RecipePart[]): ModelBounds {
  let maxX = 0.4;
  let maxY = 0.4;
  let maxZ = 0.4;
  for (const part of parts) {
    const reach = Math.max(...part.size.filter((value) => value > 0 && value <= MAX_EXTENT), 0.1);
    maxX = Math.max(maxX, Math.abs(part.position[0]) + reach);
    maxY = Math.max(maxY, Math.abs(part.position[1]) + reach);
    maxZ = Math.max(maxZ, Math.abs(part.position[2]) + reach);
  }
  return { width: maxX * 2, height: maxY, depth: maxZ * 2 };
}

function schematicVisual(request: VisualRequest, detail: DetailLevel, reason: string): ResolvedVisual {
  const recipe = familyRecipe(SCHEMATIC_MODEL_ID, detail);
  const parts = recipe?.parts ?? [];
  return {
    assetId: request.id,
    tier: "schematic",
    modelId: SCHEMATIC_MODEL_ID,
    revision: FAMILY_REVISION,
    detail,
    geometryKey: `${SCHEMATIC_MODEL_ID}@${FAMILY_REVISION}/${detail}`,
    shortLabel: "Schematic",
    reason,
    illustrative: true,
    generated: false,
    downloads: false,
    motion: "static",
    drawn: true,
    labelY: (recipe?.bounds.height ?? 1.15) + 0.25,
    bounds: recipe?.bounds ?? SCHEMATIC_BOUNDS,
    parts,
  };
}

export function resolveVisual(request: VisualRequest, detail: DetailLevel): ResolvedVisual {
  if (!request.placed) {
    return {
      assetId: request.id,
      tier: "list",
      modelId: "none",
      revision: 0,
      detail,
      geometryKey: "none",
      shortLabel: "Not drawn",
      reason: "No production link. The asset stays in the list and is not shown as equipment on the line.",
      illustrative: false,
      generated: false,
      downloads: false,
      motion: "static",
      drawn: false,
      labelY: 0,
      bounds: NONE_BOUNDS,
      parts: [],
    };
  }
  const family = declaredFamily(request);
  const modelId = family === "press" ? PILOT_MODEL_ID : family === "feeder" ? FEEDER_MODEL_ID : family === "conveyor" ? CONVEYOR_MODEL_ID : null;
  if (modelId) {
    const recipe = familyRecipe(modelId, detail);
    if (recipe) {
      return {
        assetId: request.id,
        tier: "reviewed-family",
        modelId,
        revision: recipe.revision,
        detail,
        geometryKey: `${modelId}@${recipe.revision}/${detail}`,
        shortLabel: "Family model",
        reason: family === "press"
          ? "Reviewed hydraulic-press family. Illustrative geometry, not a surveyed asset model."
          : "Reviewed family model from the automotive fixture. Illustrative geometry.",
        illustrative: true,
        generated: false,
        downloads: false,
        motion: "static",
        drawn: true,
        labelY: recipe.bounds.height + 0.25,
        bounds: recipe.bounds,
        parts: recipe.parts,
      };
    }
  }
  const generated = validateGeneratedSpec(request.generatedSpec ?? null, detail);
  if (generated.ok) {
    const bounds = boundsAround(generated.parts);
    return {
      assetId: request.id,
      tier: "generated",
      modelId: "kriyant.generated",
      revision: 0,
      detail,
      geometryKey: `kriyant.generated@${generated.hash}/${detail}`,
      shortLabel: "Generated",
      reason: "Validated generated geometry. Illustrative. Provider animation and code were not run.",
      illustrative: true,
      generated: true,
      downloads: false,
      motion: "static",
      drawn: true,
      labelY: bounds.height + 0.25,
      bounds,
      parts: generated.parts,
    };
  }
  const rejected = request.generatedSpec != null && generated.reason !== "empty";
  const reason = rejected
    ? "Generated geometry was rejected. Schematic block shown."
    : "No declared equipment class. Schematic block shown. A missing archetype is not treated as a press.";
  return schematicVisual(request, detail, reason);
}

export function tierSummary(visuals: readonly ResolvedVisual[]): string {
  if (visuals.length === 0) return "";
  let family = 0;
  let generated = 0;
  let schematic = 0;
  let hidden = 0;
  let rejected = 0;
  for (const visual of visuals) {
    if (visual.tier === "reviewed-family") family += 1;
    else if (visual.tier === "generated") generated += 1;
    else if (visual.tier === "schematic") schematic += 1;
    else hidden += 1;
    if (visual.reason.startsWith("Generated geometry was rejected")) rejected += 1;
  }
  const parts: string[] = [];
  if (family) parts.push(`${family} reviewed family ${family === 1 ? "model" : "models"} (illustrative)`);
  if (generated) parts.push(`${generated} generated`);
  if (schematic) parts.push(`${schematic} schematic`);
  if (hidden) parts.push(`${hidden} not drawn`);
  let text = parts.join(", ");
  if (text) text += ".";
  if (rejected) text += " A geometry spec was rejected and was not drawn.";
  if (family === 0 && generated === 0) {
    text += " No declared class, so blocks stay schematic.";
  }
  const hazardPaint = visuals.some((visual) =>
    visual.parts.some((part) => part.material === "hazard-amber" || part.material === "hazard-black"),
  );
  if (hazardPaint) text += " Amber and black stripes are hazard paint, not a warning.";
  return text.trim();
}

export function geometryCacheKey(modelId: string, geometryKey: string, part: RecipePart): string {
  return `${modelId}|${geometryKey}|${part.shape}|${part.size.join(",")}`;
}
