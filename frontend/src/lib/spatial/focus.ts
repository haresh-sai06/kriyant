/**
 * Phase 05 focus and evidence.
 * Pure: no fetch, no Three.js, no timers, no DOM.
 * Camera motion is a pose the floor samples. It does not run on telemetry.
 * MachineAsset.status, archetype, and position are not read.
 */

import { cameraOffset, type CameraPose } from "./floor.ts";
import {
  adaptEnterpriseMachineAsset,
  classifyFreshness,
  parseInstant,
  readMeasuredValue,
  resolveNavigation,
} from "./model.ts";
import { readEvidenceTime, sourceCopy, type TwinFetchMode } from "./preview.ts";
import type { MachineAsset } from "./model";
import type { EnterpriseScope, Instant, NavigationResult, OperatingMode, SampleQuality } from "./types";

export const FOCUS_TRANSITION_MS = 600;

export const STAGE_FOV_DEG = 40;

export type FocusPhase = "line" | "selected" | "inspecting";

export type EvidenceCondition = "normal" | "warning" | "disconnected" | "unknown";

export type Vec3 = [number, number, number];

export interface FocusFilters {
  presentation: "floor" | "list" | "dependencies";
}

export interface FocusMemory {
  pose: CameraPose;
  filters: FocusFilters;
  focusElementId: string | null;
}

export interface AssetFrame {
  id: string;
  x: number;
  z: number;
  width: number;
  height: number;
  depth: number;
}

export interface ObstacleBox {
  id: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
}

export interface FocusTransition {
  generation: number;
  from: CameraPose;
  to: CameraPose;
  startedAt: number;
  durationMs: number;
  waypoint: Vec3 | null;
}

export interface PinCandidate {
  signalId: string;
  /** Empty when the pin has a label but no confirmed part. */
  partName: string;
  verified: boolean;
  label: string;
}

export type PinHighlight =
  | { kind: "part"; partName: string; signalId: string }
  | { kind: "whole"; signalId: string | null; illustrative: { label: string } | null };

export interface FocusState {
  phase: FocusPhase;
  assetId: string | null;
  signalId: string | null;
  pose: CameraPose;
  prior: FocusMemory | null;
  transition: FocusTransition | null;
  filters: FocusFilters;
  pin: PinHighlight;
  outlineOnly: boolean;
  restoreFocusId: string | null;
  restoreFilters: FocusFilters | null;
}

export interface SyncFocusInput {
  assetId: string | null;
  signalId: string | null;
  inspecting: boolean;
  now: number;
  reducedMotion: boolean;
  focusElementId: string | null;
  frame: AssetFrame | null;
  obstacles: readonly ObstacleBox[];
  viewport: { width: number; height: number };
  inspector: { edge: "right" | "bottom" | "none"; sizePx: number };
  filters: FocusFilters;
  pins: readonly PinCandidate[];
  outlineOnly: boolean;
  /** Drag or Escape aborts the in-flight pose. It does not by itself clear the asset. */
  cancel: "drag" | "escape" | null;
}

export interface EvidenceSampleInput {
  signalId: string;
  metricName: string;
  value: number | null;
  unit: string | null;
  observedAt: Instant;
  quality: SampleQuality;
  comparable: boolean;
  approvedLimit: { value: number; unit: string } | null;
  history: readonly { at: Instant; value: number }[];
  expectedCadenceMs?: number | null;
  freshWithinMs?: number | null;
}

export interface EvidenceIncident {
  id: string;
  status: string;
  text: string | null;
}

/** Fields the factory page can pass without archetype, status, or position. */
export interface FactoryEvidenceMachine {
  id: string;
  code: string;
  name: string;
  line: string;
  lastSeen: string | null;
  healthScore?: number | null;
  limitsPendingApproval?: boolean;
  signals: readonly { name: string; value: number | null; unit: string | null }[];
  geometrySpec?: { sensor_pins?: readonly { signal_name?: string; label?: string }[] } | null;
}

export interface EvidenceAction {
  label: string;
  href: string | null;
  detail: string;
}

export interface EvidencePanel {
  assetId: string;
  signalId: string | null;
  condition: EvidenceCondition;
  claimsCurrent: boolean;
  identityTitle: string;
  identityDetail: string;
  operating: string;
  source: string;
  sampleAge: string;
  observation: string;
  reading: string;
  limit: string;
  trend: string;
  history: { t: number; value: number }[] | null;
  limitValue: number | null;
  evidence: { label: string; detail: string }[];
  actions: EvidenceAction[];
  pin: PinHighlight;
  withheld: string;
}

export interface ImpactDownstream {
  id: string;
  name: string;
  line: string;
  relation: string;
}

export type ImpactView =
  | { state: "idle" }
  | { state: "loading"; assetId: string; generation: number }
  | { state: "unavailable"; assetId: string; generation: number; detail: string }
  | { state: "ready"; assetId: string; generation: number; downstream: ImpactDownstream[] };

export interface ImpactResponse {
  assetId: string;
  source: string;
  error?: string;
  downstreamAssets: readonly { id: string; name: string; line: string; impactType: string }[];
}

export interface EvidenceRace {
  assetId: string | null;
  generation: number;
  listeners: number;
}

export interface EvidenceTicket {
  generation: number;
  assetId: string;
}

export interface TreatmentPlan {
  xrayAssetId: string | null;
  fadedAssetIds: readonly string[];
  outlineAssetId: string | null;
  partName: string | null;
}

const WITHHELD =
  "Status, archetype, and floor position from the factory client are not used. A sample is not a running motor, and a reading is not a failing part.";

export function createFocusState(pose: CameraPose, filters: FocusFilters): FocusState {
  return {
    phase: "line",
    assetId: null,
    signalId: null,
    pose: clonePose(pose),
    prior: null,
    transition: null,
    filters,
    pin: { kind: "whole", signalId: null, illustrative: null },
    outlineOnly: false,
    restoreFocusId: null,
    restoreFilters: null,
  };
}

export function clonePose(pose: CameraPose): CameraPose {
  return {
    target: [pose.target[0], pose.target[1], pose.target[2]],
    yaw: pose.yaw,
    pitch: pose.pitch,
    distance: pose.distance,
  };
}

export function obstacleFromAsset(asset: AssetFrame, margin = 0.05): ObstacleBox {
  const halfW = Math.max(asset.width, 0.2) / 2 + margin;
  const halfD = Math.max(asset.depth, 0.2) / 2 + margin;
  return {
    id: asset.id,
    minX: asset.x - halfW,
    maxX: asset.x + halfW,
    minY: 0,
    maxY: Math.max(asset.height, 0.2) + margin,
    minZ: asset.z - halfD,
    maxZ: asset.z + halfD,
  };
}

export function segmentHitsBox(a: Vec3, b: Vec3, box: ObstacleBox): boolean {
  let tMin = 0;
  let tMax = 1;
  const axes: [number, number, number, number][] = [
    [a[0], b[0] - a[0], box.minX, box.maxX],
    [a[1], b[1] - a[1], box.minY, box.maxY],
    [a[2], b[2] - a[2], box.minZ, box.maxZ],
  ];
  for (const [origin, delta, min, max] of axes) {
    if (Math.abs(delta) < 1e-9) {
      if (origin < min || origin > max) return false;
      continue;
    }
    let t1 = (min - origin) / delta;
    let t2 = (max - origin) / delta;
    if (t1 > t2) {
      const swap = t1;
      t1 = t2;
      t2 = swap;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }
  return true;
}

function pointInBox(point: Vec3, box: ObstacleBox): boolean {
  return point[0] >= box.minX && point[0] <= box.maxX
    && point[1] >= box.minY && point[1] <= box.maxY
    && point[2] >= box.minZ && point[2] <= box.maxZ;
}

function quad(a: Vec3, control: Vec3, b: Vec3, t: number): Vec3 {
  const u = 1 - t;
  return [
    u * u * a[0] + 2 * u * t * control[0] + t * t * b[0],
    u * u * a[1] + 2 * u * t * control[1] + t * t * b[1],
    u * u * a[2] + 2 * u * t * control[2] + t * t * b[2],
  ];
}

export function clearanceWaypoint(from: Vec3, to: Vec3, boxes: readonly ObstacleBox[]): Vec3 | null {
  const hit = boxes.filter((box) => segmentHitsBox(from, to, box));
  if (hit.length === 0) return null;
  const mid: Vec3 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
  let y = mid[1];
  for (const box of hit) y = Math.max(y, box.maxY + 0.75);
  let waypoint: Vec3 = [mid[0], y, mid[2]];
  for (let attempt = 0; attempt < 6; attempt += 1) {
    waypoint = [mid[0], y, mid[2]];
    for (const box of hit) {
      if (waypoint[0] < box.minX || waypoint[0] > box.maxX || waypoint[2] < box.minZ || waypoint[2] > box.maxZ) continue;
      const cx = (box.minX + box.maxX) / 2;
      const cz = (box.minZ + box.maxZ) / 2;
      const dx = waypoint[0] - cx;
      const dz = waypoint[2] - cz;
      const len = Math.hypot(dx, dz);
      const push = Math.max(box.maxX - box.minX, box.maxZ - box.minZ) * 0.5 + 0.4;
      if (len < 1e-6) waypoint = [box.maxX + 0.4, waypoint[1], waypoint[2]];
      else waypoint = [cx + (dx / len) * push, waypoint[1], cz + (dz / len) * push];
    }
    const blocked = [0.25, 0.5, 0.75].some((t) => hit.some((box) => pointInBox(quad(from, waypoint, to, t), box)));
    if (!blocked) return waypoint;
    y += 1.5;
  }
  return waypoint;
}

export function eyeOf(pose: CameraPose): Vec3 {
  const eye = cameraOffset(pose);
  return [eye.x, eye.y, eye.z];
}

export function poseFromEye(target: [number, number, number], eye: Vec3): CameraPose {
  const dx = eye[0] - target[0];
  const dy = eye[1] - target[1];
  const dz = eye[2] - target[2];
  const distance = Math.max(0.05, Math.hypot(dx, dy, dz));
  const pitch = Math.asin(Math.max(-1, Math.min(1, dy / distance)));
  const yaw = Math.atan2(dx, dz);
  return { target: [target[0], target[1], target[2]], yaw, pitch, distance };
}

function smooth(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return clamped * clamped * (3 - 2 * clamped);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpVec(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

export function sampleTransition(transition: FocusTransition, now: number): { pose: CameraPose; done: boolean } {
  const raw = transition.durationMs <= 0 ? 1 : Math.max(0, Math.min(1, (now - transition.startedAt) / transition.durationMs));
  const t = smooth(raw);
  const target: [number, number, number] = [
    lerp(transition.from.target[0], transition.to.target[0], t),
    lerp(transition.from.target[1], transition.to.target[1], t),
    lerp(transition.from.target[2], transition.to.target[2], t),
  ];
  const fromEye = eyeOf(transition.from);
  const toEye = eyeOf(transition.to);
  const eye = transition.waypoint ? quad(fromEye, transition.waypoint, toEye, t) : lerpVec(fromEye, toEye, t);
  return { pose: poseFromEye(target, eye), done: raw >= 1 };
}

export function pathSamples(transition: FocusTransition, steps = 8): Vec3[] {
  const eyes: Vec3[] = [];
  for (let index = 0; index <= steps; index += 1) {
    const now = transition.startedAt + (transition.durationMs * index) / steps;
    eyes.push(eyeOf(sampleTransition(transition, now).pose));
  }
  return eyes;
}

function normalize(vector: Vec3): Vec3 {
  const length = Math.hypot(vector[0], vector[1], vector[2]) || 1;
  return [vector[0] / length, vector[1] / length, vector[2] / length];
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export function projectPoint(
  pose: CameraPose,
  world: Vec3,
  viewport: { width: number; height: number },
): { x: number; y: number; inFront: boolean } {
  const eye = eyeOf(pose);
  const forward = normalize([
    pose.target[0] - eye[0],
    pose.target[1] - eye[1],
    pose.target[2] - eye[2],
  ]);
  let right = cross(forward, [0, 1, 0]);
  if (Math.hypot(right[0], right[1], right[2]) < 1e-6) right = cross(forward, [0, 0, 1]);
  right = normalize(right);
  const up = normalize(cross(right, forward));
  const delta: Vec3 = [world[0] - eye[0], world[1] - eye[1], world[2] - eye[2]];
  const camX = delta[0] * right[0] + delta[1] * right[1] + delta[2] * right[2];
  const camY = delta[0] * up[0] + delta[1] * up[1] + delta[2] * up[2];
  const camZ = delta[0] * forward[0] + delta[1] * forward[1] + delta[2] * forward[2];
  if (camZ <= 0.01) return { x: 0, y: 0, inFront: false };
  const vFov = (STAGE_FOV_DEG * Math.PI) / 180;
  const halfH = Math.tan(vFov / 2) * camZ;
  const halfW = halfH * (viewport.width / Math.max(viewport.height, 1));
  return {
    x: ((camX / halfW) * 0.5 + 0.5) * viewport.width,
    y: ((-camY / halfH) * 0.5 + 0.5) * viewport.height,
    inFront: true,
  };
}

export function frameSelectedPose(input: {
  asset: AssetFrame;
  viewport: { width: number; height: number };
  inspector: { edge: "right" | "bottom" | "none"; sizePx: number };
}): CameraPose {
  const width = Math.max(input.viewport.width, 1);
  const height = Math.max(input.viewport.height, 1);
  const inspectorPx = Math.max(0, input.inspector.sizePx);
  const visibleW = input.inspector.edge === "right" ? Math.max(160, width - inspectorPx) : width;
  const visibleH = input.inspector.edge === "bottom" ? Math.max(160, height - inspectorPx) : height;
  const radius = Math.max(0.6, 0.5 * Math.hypot(input.asset.width, input.asset.height, input.asset.depth));
  const vFov = (STAGE_FOV_DEG * Math.PI) / 180;
  const aspect = width / height;
  const hFov = 2 * Math.atan(Math.tan(vFov / 2) * aspect);
  const distV = (radius / Math.tan(vFov / 2)) * (height / visibleH);
  const distH = (radius / Math.tan(hFov / 2)) * (width / visibleW);
  let distance = Math.max(distV, distH, radius * 2.6) * 1.15;
  const yaw = 0.72;
  const pitch = 0.48;
  const center: Vec3 = [input.asset.x, Math.max(input.asset.height, 0.2) * 0.5, input.asset.z];
  const provisional = poseFromEye(center, eyeOf({ target: center, yaw, pitch, distance }));
  const eye = eyeOf({ ...provisional, distance });
  const forward = normalize([center[0] - eye[0], center[1] - eye[1], center[2] - eye[2]]);
  let right = cross(forward, [0, 1, 0]);
  if (Math.hypot(right[0], right[1], right[2]) < 1e-6) right = cross(forward, [0, 0, 1]);
  right = normalize(right);
  const up = normalize(cross(right, forward));
  const halfW = distance * Math.tan(hFov / 2);
  const halfH = distance * Math.tan(vFov / 2);
  const freeCenterX = input.inspector.edge === "right" ? visibleW / 2 : width / 2;
  const freeCenterY = input.inspector.edge === "bottom" ? visibleH / 2 : height / 2;
  const ndcX = (freeCenterX / width) * 2 - 1;
  const ndcY = 1 - (freeCenterY / height) * 2;
  const target: [number, number, number] = [
    center[0] - right[0] * ndcX * halfW - up[0] * ndcY * halfH,
    center[1] - right[1] * ndcX * halfW - up[1] * ndcY * halfH,
    center[2] - right[2] * ndcX * halfW - up[2] * ndcY * halfH,
  ];
  let pose: CameraPose = { target, yaw, pitch, distance };
  const box = obstacleFromAsset(input.asset, 0.2);
  for (let attempt = 0; attempt < 4 && pointInBox(eyeOf(pose), box); attempt += 1) {
    distance *= 1.35;
    pose = { ...pose, distance };
  }
  return pose;
}

export function inspectPose(framed: CameraPose, asset: AssetFrame): CameraPose {
  const radius = Math.max(0.6, 0.5 * Math.hypot(asset.width, asset.height, asset.depth));
  const distance = Math.max(framed.distance * 0.62, radius * 2.4);
  return { target: [framed.target[0], framed.target[1], framed.target[2]], yaw: framed.yaw, pitch: Math.min(framed.pitch, 0.42), distance };
}

function samePose(a: CameraPose, b: CameraPose): boolean {
  return Math.abs(a.yaw - b.yaw) < 1e-3
    && Math.abs(a.pitch - b.pitch) < 1e-3
    && Math.abs(a.distance - b.distance) < 1e-2
    && Math.abs(a.target[0] - b.target[0]) < 1e-2
    && Math.abs(a.target[1] - b.target[1]) < 1e-2
    && Math.abs(a.target[2] - b.target[2]) < 1e-2;
}

function destinationPose(
  state: FocusState,
  input: SyncFocusInput,
  phase: FocusPhase,
  prior: FocusMemory | null,
): CameraPose | null {
  if (phase === "line") {
    if (state.phase === "line") return null;
    return prior ? clonePose(prior.pose) : null;
  }
  if (!input.frame || input.frame.id !== input.assetId) return null;
  const framed = frameSelectedPose({ asset: input.frame, viewport: input.viewport, inspector: input.inspector });
  return phase === "inspecting" ? inspectPose(framed, input.frame) : framed;
}

export function syncFocus(state: FocusState, input: SyncFocusInput): FocusState {
  if (input.cancel) {
    if (!state.transition) return state;
    const sampled = sampleTransition(state.transition, input.now);
    return {
      ...state,
      pose: sampled.pose,
      transition: null,
      outlineOnly: input.outlineOnly,
    };
  }

  const phase: FocusPhase = input.assetId ? (input.inspecting ? "inspecting" : "selected") : "line";
  const pin = resolvePin(input.signalId, input.pins);
  let prior = state.prior;
  let restoreFocusId: string | null = null;
  let restoreFilters: FocusFilters | null = null;
  if (state.phase === "line" && input.assetId) {
    prior = { pose: clonePose(state.pose), filters: state.filters, focusElementId: input.focusElementId };
  }
  if (!input.assetId && state.phase !== "line") {
    restoreFocusId = prior?.focusElementId ?? null;
    restoreFilters = prior?.filters ?? null;
  }

  const destination = destinationPose(state, input, phase, prior);
  const from = state.transition ? sampleTransition(state.transition, input.now).pose : state.pose;
  const unchanged = state.assetId === input.assetId && state.phase === phase;
  if (unchanged && destination && state.transition && samePose(state.transition.to, destination)) {
    return { ...state, signalId: input.signalId, pin, outlineOnly: input.outlineOnly };
  }
  if (unchanged && !state.transition) {
    return { ...state, signalId: input.signalId, pin, outlineOnly: input.outlineOnly };
  }
  if (!destination) {
    if (unchanged) {
      return { ...state, signalId: input.signalId, pin, outlineOnly: input.outlineOnly };
    }
    return {
      ...state,
      phase,
      assetId: input.assetId,
      signalId: input.signalId,
      prior,
      pin,
      outlineOnly: input.outlineOnly,
      filters: restoreFilters ?? state.filters,
      restoreFocusId,
      restoreFilters,
      transition: null,
    };
  }

  if (input.reducedMotion || samePose(from, destination)) {
    return {
      ...state,
      phase,
      assetId: input.assetId,
      signalId: input.signalId,
      pose: clonePose(destination),
      prior,
      transition: null,
      pin,
      outlineOnly: input.outlineOnly,
      filters: restoreFilters ?? state.filters,
      restoreFocusId,
      restoreFilters,
    };
  }

  const waypoint = clearanceWaypoint(eyeOf(from), eyeOf(destination), input.obstacles);
  return {
    ...state,
    phase,
    assetId: input.assetId,
    signalId: input.signalId,
    pose: clonePose(from),
    prior,
    transition: {
      generation: (state.transition?.generation ?? 0) + 1,
      from: clonePose(from),
      to: clonePose(destination),
      startedAt: input.now,
      durationMs: FOCUS_TRANSITION_MS,
      waypoint,
    },
    pin,
    outlineOnly: input.outlineOnly,
    filters: restoreFilters ?? state.filters,
    restoreFocusId,
    restoreFilters,
  };
}

export function acknowledgeRestore(state: FocusState): FocusState {
  if (!state.restoreFocusId && !state.restoreFilters) return state;
  return { ...state, restoreFocusId: null, restoreFilters: null };
}

export function advanceFocus(state: FocusState, now: number): FocusState {
  if (!state.transition) return state;
  const sampled = sampleTransition(state.transition, now);
  if (!sampled.done) return { ...state, pose: sampled.pose };
  return { ...state, pose: clonePose(state.transition.to), transition: null };
}

export function resolvePin(signalId: string | null, pins: readonly PinCandidate[]): PinHighlight {
  if (!signalId) return { kind: "whole", signalId: null, illustrative: null };
  const verified = pins.find((pin) => pin.verified && pin.signalId === signalId && pin.partName.trim());
  if (verified) return { kind: "part", partName: verified.partName, signalId };
  const schematic = pins.find((pin) => !pin.verified && pin.signalId === signalId);
  if (schematic) {
    const label = schematic.label.trim() || "Illustrative pin";
    return { kind: "whole", signalId, illustrative: { label: `${label} · illustrative` } };
  }
  return { kind: "whole", signalId, illustrative: null };
}

export function planTreatment(input: {
  phase: FocusPhase;
  assetId: string | null;
  outlineOnly: boolean;
  pin: PinHighlight;
  assetIds: readonly string[];
}): TreatmentPlan {
  const selected = input.phase === "line" ? null : input.assetId;
  if (input.phase !== "inspecting" || !selected || input.outlineOnly) {
    return { xrayAssetId: null, fadedAssetIds: [], outlineAssetId: selected, partName: null };
  }
  const partName = input.pin.kind === "part" ? input.pin.partName : null;
  return {
    xrayAssetId: selected,
    fadedAssetIds: input.assetIds.filter((id) => id !== selected),
    outlineAssetId: partName ? null : selected,
    partName,
  };
}

export function materialAssignments(input: {
  slots: readonly { slotId: string; assetId: string; materialId: string }[];
  plan: TreatmentPlan;
}): { slotId: string; materialId: string; cloned: boolean }[] {
  return input.slots.map((slot) => {
    const treated = slot.assetId === input.plan.xrayAssetId || input.plan.fadedAssetIds.includes(slot.assetId);
    if (!treated) return { slotId: slot.slotId, materialId: slot.materialId, cloned: false };
    return { slotId: slot.slotId, materialId: `clone:${slot.slotId}`, cloned: true };
  });
}

export function createEvidenceRace(): EvidenceRace {
  return { assetId: null, generation: 0, listeners: 0 };
}

export function bindEvidenceListener(race: EvidenceRace): { ok: true } | { ok: false; reason: "duplicate" } {
  if (race.listeners >= 1) return { ok: false, reason: "duplicate" };
  race.listeners += 1;
  return { ok: true };
}

export function selectEvidence(race: EvidenceRace, assetId: string): EvidenceTicket {
  race.generation += 1;
  race.assetId = assetId;
  return { generation: race.generation, assetId };
}

export function retireEvidence(race: EvidenceRace, ticket: EvidenceTicket): void {
  if (race.generation === ticket.generation && race.assetId === ticket.assetId) race.generation += 1;
}

export function acceptEvidenceResponse<T>(race: EvidenceRace, ticket: EvidenceTicket, body: T): { applied: T } | { applied: null; reason: "stale" } {
  if (ticket.generation !== race.generation || ticket.assetId !== race.assetId) return { applied: null, reason: "stale" };
  return { applied: body };
}

export function impactFromResponse(
  race: EvidenceRace,
  ticket: EvidenceTicket,
  response: ImpactResponse,
): ImpactView | "ignore" {
  const accepted = acceptEvidenceResponse(race, ticket, response);
  if (!accepted.applied) return "ignore";
  if (response.source !== "LIVE" || (response.error && response.error.trim())) {
    return {
      state: "unavailable",
      assetId: ticket.assetId,
      generation: ticket.generation,
      detail: response.error?.trim() || "The dependency impact query did not return a live result.",
    };
  }
  return {
    state: "ready",
    assetId: ticket.assetId,
    generation: ticket.generation,
    downstream: response.downstreamAssets.flatMap((item) => {
      const id = item.id.trim();
      if (!id) return [];
      return [{
        id,
        name: item.name.trim() || id,
        line: item.line.trim(),
        relation: item.impactType.trim() || "Downstream dependency",
      }];
    }),
  };
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return "unavailable";
  const text = String(value);
  return text;
}

function formatValue(value: number | null, unit: string | null): string {
  if (value === null) return "No measurement is on this record.";
  return unit ? `${formatNumber(value)} ${unit}` : `${formatNumber(value)} (unit not on record)`;
}

function exactStamp(instant: Instant): string | null {
  if (instant.epochMs === null) return null;
  if (typeof instant.raw === "string" && instant.raw.trim()) return instant.raw.trim();
  if (typeof instant.raw === "number") return new Date(instant.epochMs).toISOString();
  return new Date(instant.epochMs).toISOString();
}

function operatingSentence(operating: OperatingMode): string {
  if (operating.kind === "known") {
    if (operating.value === "running") return "Operating mode on record is running. This is not inferred from a sample.";
    if (operating.value === "stopped") return "Operating mode on record is stopped. This is not inferred from a sample.";
    return "Operating mode on record is idle. This is not inferred from a sample.";
  }
  if (operating.kind === "unsupported") return `Operating mode "${operating.raw}" is not a recognised running, stopped, or idle value.`;
  return "Operating state is unknown. A sample, a connection, or a status word is not a running motor.";
}

function chosenSample(samples: readonly EvidenceSampleInput[], selectedSignalId: string | null): EvidenceSampleInput | null {
  if (selectedSignalId) return samples.find((sample) => sample.signalId === selectedSignalId) ?? null;
  return samples[0] ?? null;
}

export function composeEvidence(input: {
  assetId: string;
  code: string;
  name: string;
  line: string | null;
  operating: OperatingMode;
  connection: "connected" | "offline" | "degraded" | "unknown" | "forbidden";
  fetchMode: TwinFetchMode;
  assetLastSeen: string | null;
  samples: readonly EvidenceSampleInput[];
  selectedSignalId: string | null;
  incidents: readonly EvidenceIncident[];
  detail: NavigationResult;
  pins: readonly PinCandidate[];
  nowMs: number;
  /** Omitted means the caller already has the incident list. */
  incidentFeed?: "ready" | "unavailable" | "loading";
}): EvidencePanel {
  const sample = chosenSample(input.samples, input.selectedSignalId);
  const incidentsKnown = (input.incidentFeed ?? "ready") === "ready";
  const signalId = sample?.signalId ?? input.selectedSignalId;
  const pin = resolvePin(signalId, input.pins);
  const source = sourceCopy(input.fetchMode);
  const openIncidents = input.incidents.filter((item) => item.status === "open" || item.status === "acknowledged");
  const missingSignal = input.selectedSignalId !== null && !sample;
  const freshness = sample
    ? classifyFreshness(sample.observedAt, input.nowMs, sample.expectedCadenceMs ?? null, sample.freshWithinMs ?? null)
    : "missing";
  const disconnected = input.fetchMode === "OFFLINE" || input.connection === "offline" || input.connection === "forbidden";
  const stamp = sample ? exactStamp(sample.observedAt) : null;
  const limitUnitOk = Boolean(sample?.approvedLimit && sample.unit && sample.approvedLimit.unit === sample.unit);
  const comparable = Boolean(sample && sample.value !== null && sample.comparable && sample.approvedLimit && (limitUnitOk || !sample.unit));
  const aboveLimit = Boolean(comparable && sample && sample.approvedLimit && (sample.value as number) > sample.approvedLimit.value);
  const fresh = freshness === "fresh";
  const stale = freshness === "stale" || freshness === "delayed";
  let condition: EvidenceCondition = "unknown";
  if (disconnected) condition = "disconnected";
  else if (openIncidents.length > 0) condition = "warning";
  else if (fresh && aboveLimit) condition = "warning";
  else if (fresh && sample && sample.value !== null && !missingSignal) condition = "normal";
  const claimsCurrent = condition !== "disconnected" && condition !== "unknown" && fresh && !stale && !missingSignal;

  const assetTime = readEvidenceTime(input.assetLastSeen);
  let sampleAge: string;
  if (disconnected) {
    sampleAge = stamp
      ? `Last known sample time ${stamp}. Current claims are withheld because the feed is disconnected.`
      : "No sample time is on this record. Current claims are withheld because the feed is disconnected.";
  } else if (stamp && stale) {
    sampleAge = `Last known sample time ${stamp}. The sample is ${freshness}, so current claims are withheld.`;
  } else if (stamp && fresh) {
    sampleAge = `Sample time ${stamp}. Freshness is ${freshness}.`;
  } else if (assetTime.state === "shown") {
    sampleAge = `This signal has no sample time. Asset last-seen is ${assetTime.iso}. That clock is not this signal's timestamp.`;
  } else {
    sampleAge = "No sample time is on this record. A placeholder such as Synced is not a timestamp.";
  }

  let observation: string;
  if (missingSignal) {
    observation = "The selected signal is not on this asset. No other signal is substituted.";
  } else if (disconnected && openIncidents.length > 0) {
    observation = "An open incident remains on file. The feed is disconnected, so this is not a current machine claim and it does not name a part.";
  } else if (disconnected) {
    observation = "The feed is disconnected. Current claims are withheld. This does not say whether a motor is running.";
  } else if (openIncidents.length > 0) {
    const text = openIncidents.find((item) => item.text && item.text.trim())?.text?.trim();
    const aged = fresh ? "" : " The sample is not current.";
    observation = text
      ? `An open incident is on file: ${text} This does not identify a failing part from a sample.${aged}`
      : `An open incident is on file. The incident text was not in this list. This does not identify a failing part.${aged}`;
  } else if (stale && aboveLimit && stamp) {
    observation = `Last known value was above the approved limit at ${stamp}. This is not a current claim and it does not name a part.`;
  } else if (fresh && aboveLimit) {
    observation = "The recorded value is above the approved limit. This does not name a failing part.";
  } else if (fresh && sample && sample.value !== null && sample.approvedLimit && comparable) {
    observation = incidentsKnown
      ? "No open incident is on file. The recorded value is not above the approved limit. This is not a running state and not a fault grade."
      : "The recorded value is not above the approved limit. The incident list is not available, so an open incident is neither confirmed nor cleared. This is not a running state and not a fault grade.";
  } else if (fresh && sample && sample.value !== null) {
    observation = incidentsKnown
      ? "No open incident is on file. No approved limit is on this record, so the value is not graded. This is not a running state."
      : "No approved limit is on this record, so the value is not graded. The incident list is not available, so an open incident is neither confirmed nor cleared. This is not a running state.";
  } else if (sample && sample.value !== null) {
    observation = "A number is on the record without a usable sample time. It is not shown as the current state, and it is not a diagnosis.";
  } else {
    observation = "No measurement is on this record for the selected signal. Nothing was inferred in its place.";
  }

  const reading = missingSignal
    ? "No value is shown, because the selected signal is not on this asset."
    : sample && sample.value !== null && !claimsCurrent
      ? `Last known ${formatValue(sample.value, sample.unit)}.`
      : sample
        ? formatValue(sample.value, sample.unit)
        : "No measurement is on this record.";

  let limit: string;
  if (!sample?.approvedLimit) limit = "No approved limit is on this record.";
  else if (sample.unit && sample.approvedLimit.unit !== sample.unit) {
    limit = `An approved limit of ${formatNumber(sample.approvedLimit.value)} ${sample.approvedLimit.unit} is on record, but the sample unit does not match, so they are not compared.`;
  } else limit = `Approved limit ${formatNumber(sample.approvedLimit.value)} ${sample.approvedLimit.unit}.`;

  const points = (sample?.history ?? []).flatMap((point) => {
    if (point.at.epochMs === null || !Number.isFinite(point.value)) return [];
    return [{ t: point.at.epochMs, value: point.value }];
  }).sort((a, b) => a.t - b.t);
  let trend: string;
  if (missingSignal) trend = "A trend is not shown for a signal that is not on this asset.";
  else if (points.length < 2) {
    trend = sample && sample.value !== null
      ? stamp
        ? `A trend is not substantiated. Latest measurement is ${formatValue(sample.value, sample.unit)} at ${stamp}.`
        : `A trend is not substantiated. Latest measurement is ${formatValue(sample.value, sample.unit)}. The sample time is not on this record.`
      : "A trend is not substantiated. No measurement is on this record.";
  } else {
    const first = points[0];
    const last = points[points.length - 1];
    const direction = last && first && last.value > first.value ? "rise" : last && first && last.value < first.value ? "fall" : "hold";
    const tense = claimsCurrent ? "Recorded points" : "Last known points";
    trend = `${tense} ${direction} from ${formatNumber(first?.value ?? 0)} to ${formatNumber(last?.value ?? 0)}${sample?.unit ? ` ${sample.unit}` : ""}. Only this signal is plotted.`;
  }

  const evidence = openIncidents.map((item) => ({
    label: `Observed incident ${item.id}`,
    detail: item.text?.trim() || "Open or acknowledged on this asset. Not a downstream guess.",
  }));
  if (!incidentsKnown) {
    evidence.push({
      label: "Incidents unavailable",
      detail: "The incident fetch did not return a list. Absence is not shown as zero.",
    });
  }
  if (!sample || points.length < 2) {
    evidence.push({
      label: "History unavailable",
      detail: "This record cannot substantiate a trend. The machine twin link is the existing detail page.",
    });
  }

  const actions: EvidenceAction[] = [];
  if (input.detail.kind === "unavailable") {
    actions.push({ label: "Machine detail is unavailable", href: null, detail: input.detail.detail });
  } else {
    actions.push({
      label: "Open the machine twin",
      href: input.detail.href,
      detail: input.detail.kind === "verified" ? "This link carries the resource id." : input.detail.reason,
    });
  }

  const line = input.line?.trim() || null;
  return {
    assetId: input.assetId,
    signalId,
    condition,
    claimsCurrent,
    identityTitle: input.name || input.code || input.assetId,
    identityDetail: `${input.code || input.assetId} · ${input.assetId}${line ? ` · ${line}` : ""}`,
    operating: operatingSentence(input.operating),
    source: `${source.title} · ${source.short}. ${source.detail}`,
    sampleAge,
    observation,
    reading,
    limit,
    trend,
    history: points.length >= 2 ? points : null,
    limitValue: comparable && sample?.approvedLimit ? sample.approvedLimit.value : null,
    evidence,
    actions,
    pin,
    withheld: WITHHELD,
  };
}

export function schematicPinsFromSpec(
  assetId: string,
  spec: { sensor_pins?: readonly { signal_name?: string; label?: string }[] } | null | undefined,
): PinCandidate[] {
  const pins = spec?.sensor_pins;
  if (!pins) return [];
  return pins.flatMap((pin) => {
    const name = pin.signal_name?.trim();
    if (!name) return [];
    return [{
      signalId: `${assetId}\u001f${name}`,
      partName: "",
      verified: false,
      label: pin.label?.trim() || name,
    }];
  });
}

export function panelFromFactory(input: {
  orgId: string;
  machine: FactoryEvidenceMachine;
  fetchMode: TwinFetchMode;
  incidents: readonly EvidenceIncident[];
  selectedSignalId: string | null;
  nowMs: number;
  generation: string;
  verifiedPins?: readonly { signalId: string; partName: string }[];
  incidentFeed?: "ready" | "unavailable" | "loading";
}): EvidencePanel | null {
  if (!input.orgId.trim()) return null;
  const scope: EnterpriseScope = {
    kind: "enterprise",
    organizationId: input.orgId,
    membershipRevision: input.orgId,
    membership: "active",
  };
  const summary = adaptEnterpriseMachineAsset(input.machine as MachineAsset, scope, input.generation, { state: "allowed" });
  if (!summary) return null;
  const samples: EvidenceSampleInput[] = input.machine.signals.flatMap((signal) => {
    const name = signal.name?.trim();
    if (!name) return [];
    return [{
      signalId: `${input.machine.id}\u001f${name}`,
      metricName: name,
      value: readMeasuredValue(signal.value),
      unit: signal.unit?.trim() ? signal.unit.trim() : null,
      observedAt: parseInstant(null, "source-observed"),
      quality: "unspecified" as const,
      comparable: false,
      approvedLimit: null,
      history: [],
    }];
  });
  const pins: PinCandidate[] = [
    ...(input.verifiedPins ?? []).map((pin) => ({
      signalId: pin.signalId,
      partName: pin.partName,
      verified: true,
      label: pin.partName,
    })),
    ...schematicPinsFromSpec(input.machine.id, input.machine.geometrySpec),
  ];
  const detail = resolveNavigation({
    intent: "machine",
    origin: summary.ref,
    targetSource: "enterprise-twin",
    target: summary.ref,
    destinationAllowed: true,
    workspaceAllowed: true,
    mapping: null,
    displayLabel: summary.label,
    lineLabel: summary.lineLabel,
  });
  return composeEvidence({
    assetId: input.machine.id,
    code: input.machine.code,
    name: input.machine.name,
    line: input.machine.line || null,
    operating: summary.operating,
    connection: summary.connection,
    fetchMode: input.fetchMode,
    assetLastSeen: input.machine.lastSeen,
    samples,
    selectedSignalId: input.selectedSignalId,
    incidents: input.incidents,
    detail,
    pins,
    nowMs: input.nowMs,
    incidentFeed: input.incidentFeed,
  });
}
