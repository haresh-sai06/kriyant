/**
 * Factory floor layout for the spatial preview.
 * Pure: no fetch, no timer, no Three.js, no history writes.
 * MachineAsset.position is not a survey. Callers pass verified coordinates
 * only when a layout document says they were surveyed. This module never
 * invents that flag.
 */

export const SELECTION_PARAM = "asset";

export const PRODUCTION_RELATIONS = ["feeds", "supplies", "depends_on", "drives", "outputs_to"] as const;

export const ACTIVE_INCIDENT_STATUSES = ["open", "acknowledged"] as const;

export const FLOOR_STEP_X = 4.8;

export const FLOOR_LANE_Z = 3.6;

export const FLOOR_LINE_GAP = 5;

export type FloorPresentation = "floor" | "list" | "dependencies";

export type FloorSignal = "present" | "absent" | "unknown";

export type FloorMarker = "healthy" | "warning" | "incident" | "no-signal";

export type FloorPlacementKind = "verified" | "illustrative" | "unplaced";

export interface FloorPoint {
  x: number;
  z: number;
}

export interface FloorAssetInput {
  id: string;
  code: string;
  name: string;
  lineId: string | null;
  lineLabel: string | null;
  /** Surveyed plant coordinates only. Never MachineAsset.position. */
  verified: FloorPoint | null;
  signal: FloorSignal;
  /** True only when a caller has a warning that is not MachineAsset.status. */
  warning: boolean;
  openIncidentIds: readonly string[];
  /**
   * Equipment class only when a source declared it.
   * MachineAsset.archetype is not this field: the factory client fills a missing archetype with "press".
   */
  declaredClass?: string | null;
  classSource?: "declared" | "unavailable";
  /** Server geometry spec, unvalidated. Never a class declaration. */
  generatedSpec?: unknown | null;
}

export interface FloorEdgeInput {
  id: string;
  source: string;
  target: string;
  relation: string;
}

export interface FloorNodeInput {
  id: string;
  label: string;
  kind: string;
}

export interface FloorGraphNode {
  id: string;
  label: string;
  kind: "machine" | "experience" | "process";
  subtitle: string;
  status: "healthy" | "watch" | "warning" | "critical" | "offline" | "verified" | "pending";
  x: number;
  y: number;
}

/** Structural view of the factory knowledge graph. Not a second fetch. */
export interface FloorGraphView {
  nodes: FloorGraphNode[];
  edges: FloorEdgeInput[];
  source: "LIVE" | "OFFLINE";
  error?: string;
}

export interface PlacedAsset {
  id: string;
  lineKey: string;
  x: number;
  z: number;
  placement: "verified" | "illustrative";
  depth: number;
  lane: number;
  cycle: boolean;
}

export interface UnplacedAsset {
  id: string;
  lineKey: string;
  placement: "unplaced";
  reason: "no-production-link";
}

export interface FlowLink {
  id: string;
  source: string;
  target: string;
  relation: string;
}

export interface FloorBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface FloorLayout {
  placed: PlacedAsset[];
  unplaced: UnplacedAsset[];
  links: FlowLink[];
  bounds: FloorBounds | null;
  illustrative: boolean;
}

export interface FloorIncidentRow {
  id: string;
  assetId: string;
  status: string;
  /** Incident title when the fetch included one. Not a diagnosis. */
  text?: string | null;
}

export type IncidentCensus = "loading" | "unavailable" | number;

export interface CameraPose {
  target: [number, number, number];
  yaw: number;
  pitch: number;
  distance: number;
}

export interface LabelBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  selected: boolean;
  urgent: boolean;
}

const DEFAULT_POSE: CameraPose = {
  target: [0, 1.2, 0],
  yaw: 0.72,
  pitch: 0.56,
  distance: 18,
};

export function emptyPlantHref(orgId: string): string {
  return orgId ? "/?view=connect" : "/?view=new";
}

export function emptyPlantCopy(orgId: string): { title: string; detail: string; href: string; action: string } {
  if (!orgId) {
    return {
      title: "No workspace yet",
      detail: "Create a workspace before this floor can show equipment. Nothing was invented in its place.",
      href: emptyPlantHref(orgId),
      action: "Create a workspace",
    };
  }
  return {
    title: "No connected assets",
    detail: "This organisation has no factory assets. Connect a source to add equipment. This view does not draw stand-in machines.",
    href: emptyPlantHref(orgId),
    action: "Connect a source",
  };
}

export function placementCaption(layout: FloorLayout): string {
  if (layout.placed.length === 0) return "No production geometry is drawn.";
  const verified = layout.placed.some((asset) => asset.placement === "verified");
  if (verified && layout.illustrative) {
    return "Surveyed coordinates are marked. Other positions are an illustrative line, not a survey.";
  }
  if (verified) return "Positions are the surveyed coordinates supplied for this floor.";
  return "Illustrative placement grouped by line. These coordinates are not a survey.";
}

/** Shown only when the caller already knows this view is an approved simulation. */
export function demoNote(demo: boolean): string | null {
  return demo ? "Simulation" : null;
}

export const AMBER_MEANING =
  "Amber is the warning mark. It is not selection, not hazard paint, and not a running motor.";

export interface AttentionAsset {
  id: string;
  name: string;
  code: string;
  warning: boolean;
  openIncident: boolean;
  /**
   * Mesh span, when the caller has one.
   * The order does not use it. A large healthy model must not outrank a smaller warning.
   */
  span?: number;
}

export interface AttentionChoice {
  id: string;
  name: string;
  code: string;
  reason: "incident" | "warning";
  span: number | null;
}

export interface PriorityLead {
  state: "loading" | "unavailable" | "none" | "one" | "several";
  primary: AttentionChoice | null;
  alternatives: readonly AttentionChoice[];
  text: string;
}

function attentionChoice(asset: AttentionAsset): AttentionChoice {
  const name = asset.name.trim() || asset.code.trim() || asset.id;
  return {
    id: asset.id,
    name,
    code: asset.code.trim() || asset.id,
    reason: asset.openIncident ? "incident" : "warning",
    span: typeof asset.span === "number" && Number.isFinite(asset.span) ? asset.span : null,
  };
}

/**
 * One named machine for a narrow screen.
 * Incidents outrank a supplied warning. Identity is the tie break.
 * Span is ignored on purpose.
 */
export function priorityLead(input: {
  feed: "loading" | "unavailable" | "ready";
  assets: readonly AttentionAsset[];
}): PriorityLead {
  if (input.feed === "loading") {
    return {
      state: "loading",
      primary: null,
      alternatives: [],
      text: "Incidents are still loading. No machine is named until that list arrives.",
    };
  }
  if (input.feed === "unavailable") {
    return {
      state: "unavailable",
      primary: null,
      alternatives: [],
      text: "The incident list is unavailable. No machine is named in its place.",
    };
  }
  const chosen = input.assets.filter((asset) => asset.openIncident || asset.warning);
  chosen.sort((a, b) => {
    const rank = Number(!a.openIncident) - Number(!b.openIncident);
    if (rank !== 0) return rank;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const mapped = chosen.map(attentionChoice);
  const primary = mapped[0] ?? null;
  if (!primary) {
    return {
      state: "none",
      primary: null,
      alternatives: [],
      text: "No supplied warning and no open incident on the loaded machines. The largest model is not a request for attention.",
    };
  }
  const alternatives = mapped.slice(1);
  if (alternatives.length === 0) {
    const kind = primary.reason === "incident" ? "Open incident." : "Warning.";
    return {
      state: "one",
      primary,
      alternatives,
      text: `${primary.name} needs attention. ${kind} This is not chosen because it is large.`,
    };
  }
  const noun = alternatives.length === 1 ? "machine needs" : "machines need";
  return {
    state: "several",
    primary,
    alternatives,
    text: `${primary.name} is listed first. ${alternatives.length} other ${noun} attention. Choose one. Size is not the order.`,
  };
}

export function markerCopy(kind: FloorMarker): { label: string; detail: string } {
  switch (kind) {
    case "healthy":
      return {
        label: "Signal on file",
        detail: "A timestamped sample is on file. This is not a running state and not a fault grade.",
      };
    case "warning":
      return {
        label: "Warning",
        detail: "Amber means this warning. It was supplied separately from the factory status field. It is not selection, not hazard paint, and not a running motor.",
      };
    case "incident":
      return {
        label: "Incident",
        detail: "An open or acknowledged enterprise incident is linked to this asset.",
      };
    case "no-signal":
      return {
        label: "No signal",
        detail: "This factory payload has no timestamped sample. Reported status was not treated as health.",
      };
  }
}

export function floorMarker(input: {
  openIncident: boolean;
  warning: boolean;
  signal: FloorSignal;
}): FloorMarker {
  if (input.openIncident) return "incident";
  if (input.warning) return "warning";
  if (input.signal !== "present") return "no-signal";
  return "healthy";
}

/**
 * Same acceptance as `readEvidenceTime` in preview.ts.
 * Kept here so this module has no relative import: Node's type stripper
 * requires a file extension, and `tsc` rejects a `.ts` specifier (TS5097).
 * floor.test.ts checks the two against the same samples.
 */
function evidenceEpochMs(raw: string | null | undefined): number | null {
  if (raw == null) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{10}$/.test(trimmed)) return Number(trimmed) * 1000;
  if (/^\d{13}$/.test(trimmed)) return Number(trimmed);
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(trimmed);
  if (!match) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  if (match[7] === "Z") {
    const date = new Date(ms);
    if (date.getUTCFullYear() !== Number(match[1])) return null;
    if (date.getUTCMonth() + 1 !== Number(match[2])) return null;
    if (date.getUTCDate() !== Number(match[3])) return null;
    if (date.getUTCHours() !== Number(match[4])) return null;
    if (date.getUTCMinutes() !== Number(match[5])) return null;
    if (date.getUTCSeconds() !== Number(match[6])) return null;
  }
  return ms;
}

export function signalFromFactoryFields(input: {
  status: string;
  lastSeen: string;
  signals: readonly { value: number | null; historyLength: number }[];
}): FloorSignal {
  if (input.status === "offline") return "absent";
  if (input.signals.length === 0) return "absent";
  const timed = evidenceEpochMs(input.lastSeen) != null;
  const sampled = input.signals.some(
    (signal) => typeof signal.value === "number" && Number.isFinite(signal.value) && signal.historyLength > 0,
  );
  if (timed && sampled) return "present";
  return "unknown";
}

export function latestEvidenceRaw(raws: readonly (string | null | undefined)[]): string | null {
  let best: { raw: string; ms: number } | null = null;
  for (const raw of raws) {
    if (typeof raw !== "string") continue;
    const ms = evidenceEpochMs(raw);
    if (ms == null) continue;
    if (!best || ms > best.ms) best = { raw, ms };
  }
  return best?.raw ?? null;
}

export function lineHeading(assets: readonly { lineLabel: string | null }[]): string {
  if (assets.length === 0) return "No line";
  const labels = new Set<string>();
  for (const asset of assets) {
    const label = asset.lineLabel?.trim() ?? "";
    if (label) labels.add(label);
  }
  if (labels.size === 0) return "Unassigned line";
  if (labels.size === 1) return [...labels][0] ?? "Unassigned line";
  return "All lines";
}

export function floorCensus(input: {
  assets: readonly { signal: FloorSignal }[];
  incidents: "loading" | "unavailable" | readonly FloorIncidentRow[];
  assetIds?: readonly string[];
}): { assets: number; unavailable: number; activeIncidents: IncidentCensus } {
  const unavailable = input.assets.filter((asset) => asset.signal !== "present").length;
  if (input.incidents === "loading") {
    return { assets: input.assets.length, unavailable, activeIncidents: "loading" };
  }
  if (input.incidents === "unavailable") {
    return { assets: input.assets.length, unavailable, activeIncidents: "unavailable" };
  }
  const ids = new Set(input.assetIds ?? []);
  const scoped = input.assetIds ? input.incidents.filter((row) => ids.has(row.assetId)) : input.incidents;
  const activeIncidents = scoped.filter((row) =>
    (ACTIVE_INCIDENT_STATUSES as readonly string[]).includes(row.status),
  ).length;
  return { assets: input.assets.length, unavailable, activeIncidents };
}

export function censusCopy(census: { assets: number; unavailable: number; activeIncidents: IncidentCensus }): string {
  const incidents =
    census.activeIncidents === "loading"
      ? "Incidents loading"
      : census.activeIncidents === "unavailable"
        ? "Incidents unavailable"
        : `${census.activeIncidents} active ${census.activeIncidents === 1 ? "incident" : "incidents"}`;
  return `${census.assets} ${census.assets === 1 ? "asset" : "assets"} · ${census.unavailable} no signal · ${incidents}`;
}

export function fetchFailureCopy(error: string | null): { title: string; detail: string } {
  const detail = error?.trim() || "The factory fetch failed. No machines were added in its place.";
  if (/403|forbidden|permission/i.test(detail)) {
    return { title: "Factory fetch was refused", detail };
  }
  return { title: "Factory fetch failed", detail };
}

export function applyContainsLine(
  assets: readonly FloorAssetInput[],
  edges: readonly FloorEdgeInput[],
  nodes: readonly FloorNodeInput[],
): FloorAssetInput[] {
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  return assets.map((asset) => {
    if (asset.lineLabel?.trim() || asset.lineId?.trim()) return asset;
    const contains = edges
      .filter((edge) => edge.relation === "contains" && edge.target === asset.id && edge.source !== edge.target)
      .sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
    for (const edge of contains) {
      const node = nodeById.get(edge.source);
      if (!node) continue;
      if (node.kind === "process" || node.kind === "line") {
        return { ...asset, lineId: node.id, lineLabel: node.label };
      }
    }
    return asset;
  });
}

function finitePoint(point: FloorPoint | null): FloorPoint | null {
  if (!point) return null;
  if (!Number.isFinite(point.x) || !Number.isFinite(point.z)) return null;
  return { x: point.x, z: point.z };
}

function lineKeyOf(asset: FloorAssetInput): string {
  return asset.lineLabel?.trim() || asset.lineId?.trim() || "unassigned";
}

function dedupeAssets(assets: readonly FloorAssetInput[]): FloorAssetInput[] {
  const seen = new Set<string>();
  const out: FloorAssetInput[] = [];
  for (const asset of assets) {
    if (!asset.id || seen.has(asset.id)) continue;
    seen.add(asset.id);
    out.push(asset);
  }
  return out;
}

interface RankedNode {
  id: string;
  depth: number;
  lane: number;
  cycle: boolean;
}

function orderLine(ids: readonly string[], edges: readonly { source: string; target: string }[]): RankedNode[] {
  const nodes = [...ids].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const outgoing = new Map<string, string[]>();
  const indegree = new Map<string, number>();
  for (const id of nodes) {
    outgoing.set(id, []);
    indegree.set(id, 0);
  }
  for (const edge of edges) {
    if (edge.source === edge.target) continue;
    if (!outgoing.has(edge.source) || !indegree.has(edge.target)) continue;
    outgoing.get(edge.source)?.push(edge.target);
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
  }
  for (const targets of outgoing.values()) targets.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const depth = new Map<string, number>();
  const queue = nodes.filter((id) => (indegree.get(id) ?? 0) === 0);
  const seen: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id) break;
    seen.push(id);
    const here = depth.get(id) ?? 0;
    for (const target of outgoing.get(id) ?? []) {
      depth.set(target, Math.max(depth.get(target) ?? 0, here + 1));
      indegree.set(target, (indegree.get(target) ?? 0) - 1);
      if (indegree.get(target) === 0) {
        queue.push(target);
        queue.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      }
    }
  }
  const seenSet = new Set(seen);
  const cycled = nodes.filter((id) => !seenSet.has(id));
  const maxDepth = seen.reduce((max, id) => Math.max(max, depth.get(id) ?? 0), 0);
  for (const id of cycled) depth.set(id, seen.length === 0 ? 0 : maxDepth + 1);

  const byDepth = new Map<number, string[]>();
  for (const id of [...seen, ...cycled]) {
    const rank = depth.get(id) ?? 0;
    const list = byDepth.get(rank) ?? [];
    list.push(id);
    byDepth.set(rank, list);
  }
  const lane = new Map<string, number>();
  for (const list of byDepth.values()) {
    list.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    list.forEach((id, index) => lane.set(id, index));
  }
  const cycleSet = new Set(cycled);
  return [...seen, ...cycled].map((id) => ({
    id,
    depth: depth.get(id) ?? 0,
    lane: lane.get(id) ?? 0,
    cycle: cycleSet.has(id),
  }));
}

export function layoutFloor(assets: readonly FloorAssetInput[], edges: readonly FloorEdgeInput[]): FloorLayout {
  const unique = dedupeAssets(assets);
  const ids = new Set(unique.map((asset) => asset.id));
  const production = edges.filter(
    (edge) =>
      edge.source !== edge.target &&
      ids.has(edge.source) &&
      ids.has(edge.target) &&
      (PRODUCTION_RELATIONS as readonly string[]).includes(edge.relation),
  );
  const connected = new Set<string>();
  for (const edge of production) {
    connected.add(edge.source);
    connected.add(edge.target);
  }

  const placed: PlacedAsset[] = [];
  const unplaced: UnplacedAsset[] = [];
  let illustrative = false;
  let originX = 0;
  let verifiedMaxZ = Number.NEGATIVE_INFINITY;

  for (const asset of unique) {
    const point = finitePoint(asset.verified);
    if (!point) continue;
    placed.push({
      id: asset.id,
      lineKey: lineKeyOf(asset),
      x: point.x,
      z: point.z,
      placement: "verified",
      depth: 0,
      lane: 0,
      cycle: false,
    });
    originX = Math.max(originX, point.x);
    verifiedMaxZ = Math.max(verifiedMaxZ, point.z);
  }
  const verifiedIds = new Set(placed.map((asset) => asset.id));
  if (verifiedIds.size > 0) originX += FLOOR_STEP_X * 2;

  const illustrativeAssets = unique.filter((asset) => connected.has(asset.id) && !verifiedIds.has(asset.id));
  const lineKeys = [...new Set(illustrativeAssets.map(lineKeyOf))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  let zOrigin = verifiedIds.size > 0 ? verifiedMaxZ + FLOOR_LINE_GAP : 0;

  for (const key of lineKeys) {
    const members = illustrativeAssets.filter((asset) => lineKeyOf(asset) === key);
    const memberIds = new Set(members.map((asset) => asset.id));
    const localEdges = production.filter((edge) => memberIds.has(edge.source) && memberIds.has(edge.target));
    const ranked = orderLine(
      members.map((asset) => asset.id),
      localEdges,
    );
    let maxLane = 0;
    for (const item of ranked) {
      placed.push({
        id: item.id,
        lineKey: key,
        x: originX + item.depth * FLOOR_STEP_X,
        z: zOrigin + item.lane * FLOOR_LANE_Z,
        placement: "illustrative",
        depth: item.depth,
        lane: item.lane,
        cycle: item.cycle,
      });
      illustrative = true;
      maxLane = Math.max(maxLane, item.lane);
    }
    zOrigin += maxLane * FLOOR_LANE_Z + FLOOR_LINE_GAP;
  }

  for (const asset of unique) {
    if (verifiedIds.has(asset.id) || connected.has(asset.id)) continue;
    unplaced.push({
      id: asset.id,
      lineKey: lineKeyOf(asset),
      placement: "unplaced",
      reason: "no-production-link",
    });
  }

  const placedIds = new Set(placed.map((asset) => asset.id));
  const linkSeen = new Set<string>();
  const links: FlowLink[] = [];
  for (const edge of production) {
    if (!placedIds.has(edge.source) || !placedIds.has(edge.target)) continue;
    const key = `${edge.source}\u001f${edge.target}\u001f${edge.relation}`;
    if (linkSeen.has(key)) continue;
    linkSeen.add(key);
    links.push({ id: edge.id || key, source: edge.source, target: edge.target, relation: edge.relation });
  }

  let bounds: FloorBounds | null = null;
  if (placed.length > 0) {
    bounds = {
      minX: Math.min(...placed.map((asset) => asset.x)),
      maxX: Math.max(...placed.map((asset) => asset.x)),
      minZ: Math.min(...placed.map((asset) => asset.z)),
      maxZ: Math.max(...placed.map((asset) => asset.z)),
    };
  }
  return { placed, unplaced, links, bounds, illustrative };
}

export function floorOrder(layout: FloorLayout): string[] {
  const placed = [...layout.placed].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const unplaced = [...layout.unplaced].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return [...placed.map((asset) => asset.id), ...unplaced.map((asset) => asset.id)];
}

export function selectionStep(order: readonly string[], current: string | null, direction: "next" | "prev"): string | null {
  if (order.length === 0) return null;
  const index = current ? order.indexOf(current) : -1;
  if (index < 0) return direction === "next" ? order[0] ?? null : order[order.length - 1] ?? null;
  const delta = direction === "next" ? 1 : -1;
  return order[(index + delta + order.length) % order.length] ?? null;
}

export function poseForBounds(bounds: FloorBounds | null): CameraPose {
  if (!bounds) return { ...DEFAULT_POSE, target: [...DEFAULT_POSE.target] };
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cz = (bounds.minZ + bounds.maxZ) / 2;
  const span = Math.max(8, Math.hypot(bounds.maxX - bounds.minX + 4, bounds.maxZ - bounds.minZ + 4));
  return {
    target: [cx, 1.2, cz],
    yaw: DEFAULT_POSE.yaw,
    pitch: DEFAULT_POSE.pitch,
    distance: Math.max(14, span * 1.15),
  };
}

/**
 * Y-up eye position for a pose. This is the only spherical conversion.
 * yaw 0 and pitch 0 put the eye on +z; `lookAt(target)` then faces −z.
 */
export function cameraOffset(pose: CameraPose): { x: number; y: number; z: number } {
  const [tx, ty, tz] = pose.target;
  const planar = Math.cos(pose.pitch) * pose.distance;
  return {
    x: tx + Math.sin(pose.yaw) * planar,
    y: ty + Math.sin(pose.pitch) * pose.distance,
    z: tz + Math.cos(pose.yaw) * planar,
  };
}

export function cameraDecision(input: {
  scopeKey: string;
  fittedScope: string | null;
  explicitFit: boolean;
  ready: boolean;
}): { fit: boolean; fittedScope: string | null } {
  if (!input.ready && !input.explicitFit) return { fit: false, fittedScope: input.fittedScope };
  if (input.explicitFit) return { fit: true, fittedScope: input.scopeKey };
  if (input.fittedScope !== input.scopeKey) return { fit: true, fittedScope: input.scopeKey };
  return { fit: false, fittedScope: input.fittedScope };
}

export function readSelectionId(search: string): string | null {
  const body = search.startsWith("?") ? search.slice(1) : search;
  if (!body) return null;
  for (const part of body.split("&")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    const rawKey = eq === -1 ? part : part.slice(0, eq);
    let key = rawKey;
    try {
      key = decodeURIComponent(rawKey.replace(/\+/g, " "));
    } catch {
      key = rawKey;
    }
    if (key !== SELECTION_PARAM) continue;
    const rawVal = eq === -1 ? "" : part.slice(eq + 1);
    let value = rawVal;
    try {
      value = decodeURIComponent(rawVal.replace(/\+/g, " "));
    } catch {
      value = rawVal;
    }
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  return null;
}

export function writeSelectionId(search: string, id: string | null): string {
  const body = search.startsWith("?") ? search.slice(1) : search;
  const parts = body ? body.split("&").filter((part) => part.length > 0) : [];
  const kept = parts.filter((part) => {
    const eq = part.indexOf("=");
    const rawKey = eq === -1 ? part : part.slice(0, eq);
    let key = rawKey;
    try {
      key = decodeURIComponent(rawKey.replace(/\+/g, " "));
    } catch {
      key = rawKey;
    }
    return key !== SELECTION_PARAM;
  });
  if (id) kept.push(`${SELECTION_PARAM}=${encodeURIComponent(id)}`);
  return kept.length ? `?${kept.join("&")}` : "";
}

export type SelectionCause = "user" | "popstate" | "revalidate" | "telemetry" | "scope";

export function selectionHistory(
  cause: SelectionCause,
  previousId: string | null,
  nextId: string | null,
): "push" | "replace" | "none" {
  if (previousId === nextId) return "none";
  if (cause === "popstate" || cause === "telemetry") return "none";
  if (cause === "user") return "push";
  return "replace";
}

export function revalidateSelection(input: {
  requestedId: string | null;
  knownIds: readonly string[];
  scopeReady: boolean;
}): { id: string | null; write: "replace" | "none"; reason: "loading" | "line" | "missing" | "kept" } {
  if (!input.scopeReady) return { id: input.requestedId, write: "none", reason: "loading" };
  if (!input.requestedId) return { id: null, write: "none", reason: "line" };
  if (!input.knownIds.includes(input.requestedId)) return { id: null, write: "replace", reason: "missing" };
  return { id: input.requestedId, write: "none", reason: "kept" };
}

function overlaps(a: LabelBox, b: LabelBox, gap: number): boolean {
  return !(
    a.x + a.width + gap <= b.x ||
    b.x + b.width + gap <= a.x ||
    a.y + a.height + gap <= b.y ||
    b.y + b.height + gap <= a.y
  );
}

export function placeLabels(boxes: readonly LabelBox[], gap = 8): { id: string; visible: boolean }[] {
  const ranked = [...boxes].sort((a, b) => {
    const score = (item: LabelBox) => (item.selected ? 2 : 0) + (item.urgent ? 1 : 0);
    const diff = score(b) - score(a);
    if (diff !== 0) return diff;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
  const kept: LabelBox[] = [];
  const visible = new Set<string>();
  for (const box of ranked) {
    if (kept.some((other) => overlaps(box, other, gap))) continue;
    kept.push(box);
    visible.add(box.id);
  }
  return boxes.map((box) => ({ id: box.id, visible: visible.has(box.id) }));
}

export function layoutSignature(layout: FloorLayout): string {
  return layout.placed.map((asset) => `${asset.id}@${asset.x},${asset.z}`).join("|");
}
