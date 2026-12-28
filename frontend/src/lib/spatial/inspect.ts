/**
 * Phase 09 deep inspection.
 * Pure: no fetch, no Three.js, no timers, no microphone, no file upload.
 * An authored assembly is an illustration. It is not a surveyed machine.
 * MachineAsset.archetype, MachineAsset.industry, and MachineAsset.position are not read.
 */

import type { PreviewPreference } from "./preview.ts";

export const EXPLOSION_STEPS = 10;

export const VISUALIZATION_LABEL =
  "Illustration. This is a visualization, not a measured machine or a camera view.";

export const TRANSPARENT_LABEL =
  "Transparent fades the illustration. It does not show an internal fault.";

export const SAMPLE_TIME_MISSING = "Sample time is not on this record.";

export const UNIT_MISSING = "The unit is not on this record.";

export const EMPTY_SIGNALS = "No signals are on this record.";

export const WEBGL_UNAVAILABLE = "WebGL is unavailable. The signal list stays in use.";

export const NO_GROUPS = "No rack or host group is in the metadata. Nothing is placed in a rack.";

export const ARCHETYPE_CONTROLS = [
  "press",
  "cnc",
  "robot",
  "conveyor",
  "reactor",
  "furnace",
  "turbine",
  "rack",
  "loom",
  "arm",
] as const;

const GEOMETRY_SHAPES = ["box", "cylinder", "cone", "torus", "sphere"] as const;
const GEOMETRY_MATERIALS = [
  "steel_brushed",
  "cast_iron",
  "enamel_industrial",
  "safety_accent",
  "glass",
  "rubber_conveyor",
  "copper_coil",
  "emissive_beacon",
] as const;
const GEOMETRY_ANIMATIONS = [
  "none",
  "reciprocate_y",
  "rotate_y",
  "rotate_z",
  "pulse_emissive",
  "conveyor_scroll",
] as const;

const IT_FORBIDDEN = /\b(rotor|rpm|bearing|maintenance|hydraulic|motor)\b/i;

export type Vec3 = readonly [number, number, number];

export type IndustrySource = "session" | "client-default" | "asset-record" | "absent";

export type InspectionSurface = "machine-twin" | "studio-machine" | "ops-machine";

export type StageKind = "webgl" | "flat" | "list" | "groups";

export type PresentationMode = "assembled" | "transparent" | "exploded";

export type UploadPhase = "idle" | "privacy" | "choose" | "review" | "cancelled";

export type SelectionLevel = "line" | "equipment" | "part";

export interface PartProvenance {
  source: string;
  revision: string;
  reviewed: boolean;
}

export interface AuthoredPart {
  id: string;
  name: string;
  parentId: string | null;
  localPosition: Vec3;
  localRotation: Vec3;
  separation: Vec3;
  anchor: Vec3;
  restPosition: Vec3;
  restRotation: Vec3;
  provenance: PartProvenance;
}

export interface AuthoredAssembly {
  id: string;
  revision: string;
  illustrative: true;
  parts: readonly AuthoredPart[];
}

export interface LocalPose {
  partId: string;
  parentId: string | null;
  position: Vec3;
  rotation: Vec3;
}

export interface ExplosionSession {
  step: number;
  machineId: string;
  generation: number;
}

export interface ModelLoad {
  generation: number;
  machineId: string;
}

export interface TimeWindow {
  from: string;
  to: string;
}

export interface TimedPoint {
  t: number;
  value: number;
}

export interface InspectionSignal {
  id: string;
  metricKey: string;
  value: number | null;
  unit: string | null;
  observedAt: string | null;
  points: readonly TimedPoint[];
}

export interface SignalBinding {
  partId: string;
  signalId: string;
  verified: boolean;
}

export interface SelectionState {
  signalId: string | null;
  partId: string | null;
  cursorT: number | null;
  window: TimeWindow | null;
  level: SelectionLevel;
}

export interface Vocabulary {
  industry: "it" | "equipment" | "unspecified";
  sourceNote: string;
  line: string;
  cluster: string;
  equipment: string;
  part: string;
  reading: string;
  usedAssetName: false;
}

export interface HostGroup {
  id: string;
  kind: "rack" | "host-group";
  label: string;
  memberIds: readonly string[];
  position: Vec3 | null;
}

export interface FormattedReading {
  id: string;
  metricKey: string;
  label: string;
  value: string;
  time: string;
}

export interface GestureLedger {
  synthesize: number;
  upload: number;
}

export interface InspectionModelInput {
  surface: InspectionSurface;
  industry: string | null;
  industrySource: IndustrySource;
  assetName: string;
  language: string;
  labels: Readonly<Record<string, string>>;
  lineId: string;
  lineLabel: string;
  equipmentId: string;
  equipmentName: string;
  equipmentCode: string;
  signals: readonly InspectionSignal[];
  bindings: readonly SignalBinding[];
  assembly: unknown;
  geometry: unknown;
  geometryReviewed: boolean;
  archetype: string | null;
  archetypeTrusted: boolean;
  webgl: boolean;
  groups: unknown;
  window: TimeWindow | null;
  canUpload: boolean;
  canSynthesize: boolean;
  fetchMode?: "LIVE" | "OFFLINE" | "LOADING";
  controlledSignal?: boolean;
  selectedSignalId?: string | null;
  /** A shape returned by an earlier, explicit generate. Null until that response exists. */
  candidate?: { geometry: unknown; reviewed: boolean } | null;
}

export interface InspectionModel {
  vocabulary: Vocabulary;
  visualization: string;
  transparent: string;
  controls: {
    assembled: true;
    transparent: true;
    exploded: boolean;
    explodedReason: string;
    archetypeNote: string | null;
  };
  stage: { kind: StageKind; reason: string };
  readings: FormattedReading[];
  emptySignals: string | null;
  assembly: AuthoredAssembly | null;
  geometryNote: string;
  groups: readonly HostGroup[];
  hosts: readonly { id: string; name: string; position: null }[];
  bindings: readonly SignalBinding[];
  window: TimeWindow | null;
  canUpload: boolean;
  canSynthesize: boolean;
  writes: readonly [];
  copy: string;
}

export function inspectionSurface(pathname: string): InspectionSurface | null {
  if (pathname === "/machine-twin") return "machine-twin";
  if (pathname === "/machine") return "studio-machine";
  if (pathname.startsWith("/ops/machines/") && pathname.length > "/ops/machines/".length && !pathname.slice("/ops/machines/".length).includes("/")) {
    return "ops-machine";
  }
  return null;
}

export function shouldMountInspection(pathname: string, preference: PreviewPreference): boolean {
  return preference === "preview" && inspectionSurface(pathname) !== null;
}

export function inspectionWrites(): readonly [] {
  return [];
}

export function idleGestures(): GestureLedger {
  return { synthesize: 0, upload: 0 };
}

/** A view mount, a render, or a machine change does not count as a gesture. */
export function noteGesture(
  ledger: GestureLedger,
  kind: "synthesize" | "upload",
  input: { authorized: boolean; gesture: boolean; privacyAcknowledged?: boolean },
): { ledger: GestureLedger; accepted: boolean; reason: string } {
  if (!input.gesture) {
    return { ledger, accepted: false, reason: "No user action." };
  }
  if (!input.authorized) {
    return { ledger, accepted: false, reason: "This session does not list permission for that action." };
  }
  if (kind === "upload" && input.privacyAcknowledged !== true) {
    return { ledger, accepted: false, reason: "The privacy notice has not been acknowledged." };
  }
  return {
    ledger: {
      synthesize: ledger.synthesize + (kind === "synthesize" ? 1 : 0),
      upload: ledger.upload + (kind === "upload" ? 1 : 0),
    },
    accepted: true,
    reason: kind === "synthesize" ? "Generate was requested by a click." : "Upload was requested by a click.",
  };
}

export function beginUpload(authorized: boolean): UploadPhase {
  return authorized ? "privacy" : "idle";
}

export function acknowledgePrivacy(phase: UploadPhase): UploadPhase {
  return phase === "privacy" ? "choose" : phase;
}

export function chooseFile(phase: UploadPhase, name: string): { phase: UploadPhase; sent: false } {
  if (phase !== "choose" || !name.trim()) return { phase, sent: false };
  return { phase: "review", sent: false };
}

export function cancelUpload(): { phase: "cancelled"; sent: false; name: null } {
  return { phase: "cancelled", sent: false, name: null };
}

export function enterpriseIndustry(value: string | null | undefined): { industry: string | null; source: IndustrySource } {
  if (value == null || value.trim() === "") return { industry: null, source: "absent" };
  if (value === "manufacturing") return { industry: "manufacturing", source: "client-default" };
  return { industry: value, source: "session" };
}

/** `assetName` is accepted so callers can prove it is ignored. */
export function vocabulary(industry: string | null, source: IndustrySource, assetName: string): Vocabulary {
  void assetName;
  if (industry === "it" && source !== "absent") {
    const sourceNote = source === "asset-record"
      ? "Industry is the fleet asset's industry field, not the asset name."
      : "Industry on the session is IT.";
    return {
      industry: "it",
      sourceNote,
      line: "Environment",
      cluster: "Cluster",
      equipment: "Host",
      part: "Component",
      reading: "Utilization",
      usedAssetName: false,
    };
  }
  if (industry == null || industry.trim() === "" || source === "absent") {
    return {
      industry: "unspecified",
      sourceNote: "Industry is not on this session. The asset name is not used.",
      line: "Line",
      cluster: "Group",
      equipment: "Equipment",
      part: "Part",
      reading: "Reading",
      usedAssetName: false,
    };
  }
  const sourceNote = source === "client-default"
    ? "The organisation client reports manufacturing. A missing industry is filled in as manufacturing before this view reads it. The asset name was not used."
    : source === "asset-record"
      ? `Industry is the fleet asset's industry field (${industry}), not the asset name.`
      : `Industry on the session is ${industry}.`;
  return {
    industry: "equipment",
    sourceNote,
    line: "Line",
    cluster: "Area",
    equipment: "Equipment",
    part: "Part",
    reading: "Reading",
    usedAssetName: false,
  };
}

export function readingLabel(labels: Readonly<Record<string, string>> | null | undefined, metricKey: string): string {
  const label = labels?.[metricKey];
  if (typeof label === "string" && label.trim()) return label.trim();
  return "Reading";
}

export function exactSampleTime(raw: string | null | undefined): { exact: string } | { exact: null; reason: string } {
  if (raw == null || !raw.trim()) return { exact: null, reason: SAMPLE_TIME_MISSING };
  const text = raw.trim();
  if (/^\d{2}:\d{2}$/.test(text)) return { exact: null, reason: SAMPLE_TIME_MISSING };
  const ms = Date.parse(text);
  if (!Number.isFinite(ms)) return { exact: null, reason: SAMPLE_TIME_MISSING };
  return { exact: text };
}

export function formatReading(
  sample: { id: string; metricKey: string; value: number | null; unit: string | null; observedAt: string | null },
  labels: Readonly<Record<string, string>>,
  language: string,
): FormattedReading {
  const label = readingLabel(labels, sample.metricKey);
  let value: string;
  if (sample.value === null || !Number.isFinite(sample.value)) {
    value = "No measurement is on this record.";
  } else {
    const number = new Intl.NumberFormat(language || "en-IN", { maximumFractionDigits: 6 }).format(sample.value);
    const unit = sample.unit?.trim() ? sample.unit.trim() : "";
    value = unit ? `${number} ${unit}` : `${number}. ${UNIT_MISSING}`;
  }
  const time = exactSampleTime(sample.observedAt);
  return {
    id: sample.id,
    metricKey: sample.metricKey,
    label,
    value,
    time: time.exact ?? time.reason,
  };
}

function finiteVec(value: unknown): Vec3 | null {
  if (!Array.isArray(value) || value.length !== 3) return null;
  const nums = value.map((item) => Number(item));
  if (nums.some((item) => !Number.isFinite(item))) return null;
  return [nums[0] ?? 0, nums[1] ?? 0, nums[2] ?? 0];
}

function sameVec(left: Vec3, right: Vec3): boolean {
  return left[0] === right[0] && left[1] === right[1] && left[2] === right[2];
}

function nonZero(value: Vec3): boolean {
  return value[0] !== 0 || value[1] !== 0 || value[2] !== 0;
}

export function readAssembly(value: unknown): { ok: true; assembly: AuthoredAssembly } | { ok: false; reason: string } {
  if (!value || typeof value !== "object") return { ok: false, reason: "No authored model is on this record." };
  const body = value as Record<string, unknown>;
  if (body.illustrative !== true) {
    return { ok: false, reason: "Exploded stays off. The model is not marked as an illustration with a part hierarchy." };
  }
  if (typeof body.id !== "string" || !body.id.trim() || typeof body.revision !== "string" || !body.revision.trim()) {
    return { ok: false, reason: "The authored model is missing an id or a revision." };
  }
  if (!Array.isArray(body.parts) || body.parts.length === 0) {
    return { ok: false, reason: "The authored model has no parts." };
  }
  const parts: AuthoredPart[] = [];
  const ids = new Set<string>();
  for (const raw of body.parts) {
    if (!raw || typeof raw !== "object") return { ok: false, reason: "A part is not an object." };
    const part = raw as Record<string, unknown>;
    const id = typeof part.id === "string" ? part.id.trim() : "";
    const name = typeof part.name === "string" ? part.name.trim() : "";
    if (!id || !name) return { ok: false, reason: "A part is missing an id or a name." };
    if (ids.has(id)) return { ok: false, reason: `Part ${id} is duplicated.` };
    ids.add(id);
    const parentId = part.parentId === null ? null : typeof part.parentId === "string" ? part.parentId.trim() : undefined;
    if (parentId === undefined || parentId === "") return { ok: false, reason: `Part ${id} has no parent id.` };
    const localPosition = finiteVec(part.localPosition);
    const localRotation = finiteVec(part.localRotation);
    const separation = finiteVec(part.separation);
    const anchor = finiteVec(part.anchor);
    const restPosition = finiteVec(part.restPosition);
    const restRotation = finiteVec(part.restRotation);
    if (!localPosition || !localRotation || !separation || !anchor || !restPosition || !restRotation) {
      return { ok: false, reason: `Part ${id} is missing a local transform, separation, anchor, or rest pose.` };
    }
    if (!nonZero(separation)) return { ok: false, reason: `Part ${id} has no separation direction.` };
    if (!sameVec(localPosition, restPosition) || !sameVec(localRotation, restRotation)) {
      return { ok: false, reason: `Part ${id} rest pose is not the initial local pose.` };
    }
    const provenance = part.provenance;
    if (!provenance || typeof provenance !== "object") return { ok: false, reason: `Part ${id} has no provenance.` };
    const meta = provenance as Record<string, unknown>;
    if (typeof meta.source !== "string" || !meta.source.trim() || typeof meta.revision !== "string" || !meta.revision.trim() || typeof meta.reviewed !== "boolean") {
      return { ok: false, reason: `Part ${id} provenance is incomplete.` };
    }
    parts.push({
      id,
      name,
      parentId,
      localPosition,
      localRotation,
      separation,
      anchor,
      restPosition,
      restRotation,
      provenance: { source: meta.source.trim(), revision: meta.revision.trim(), reviewed: meta.reviewed },
    });
  }
  for (const part of parts) {
    if (part.parentId !== null && !ids.has(part.parentId)) {
      return { ok: false, reason: `Part ${part.id} names a parent that is not in the model.` };
    }
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const byId = new Map(parts.map((part) => [part.id, part]));
  const walk = (id: string): boolean => {
    if (visited.has(id)) return true;
    if (visiting.has(id)) return false;
    visiting.add(id);
    const parent = byId.get(id)?.parentId;
    if (parent && !walk(parent)) return false;
    visiting.delete(id);
    visited.add(id);
    return true;
  };
  for (const part of parts) {
    if (!walk(part.id)) return { ok: false, reason: "The part hierarchy has a cycle." };
  }
  return {
    ok: true,
    assembly: { id: body.id.trim(), revision: body.revision.trim(), illustrative: true, parts },
  };
}

export function clampStep(step: number): number {
  if (!Number.isFinite(step)) return 0;
  return Math.min(EXPLOSION_STEPS, Math.max(0, Math.round(step)));
}

export function moveStep(step: number, direction: -1 | 1): number {
  return clampStep(clampStep(step) + direction);
}

export function localPoses(assembly: AuthoredAssembly, step: number): LocalPose[] {
  const current = clampStep(step);
  const amount = current / EXPLOSION_STEPS;
  return assembly.parts.map((part) => ({
    partId: part.id,
    parentId: part.parentId,
    position: current === 0
      ? [part.restPosition[0], part.restPosition[1], part.restPosition[2]]
      : [
        part.restPosition[0] + part.separation[0] * amount,
        part.restPosition[1] + part.separation[1] * amount,
        part.restPosition[2] + part.separation[2] * amount,
      ],
    rotation: [part.restRotation[0], part.restRotation[1], part.restRotation[2]],
  }));
}

function rotationMatrix(rotation: Vec3): number[] {
  const x = rotation[0];
  const y = rotation[1];
  const z = rotation[2];
  const a = Math.cos(x);
  const b = Math.sin(x);
  const c = Math.cos(y);
  const d = Math.sin(y);
  const e = Math.cos(z);
  const f = Math.sin(z);
  const ae = a * e;
  const af = a * f;
  const be = b * e;
  const bf = b * f;
  const te = new Array<number>(16).fill(0);
  te[0] = c * e;
  te[4] = -c * f;
  te[8] = d;
  te[1] = af + be * d;
  te[5] = ae - bf * d;
  te[9] = -b * c;
  te[2] = bf - ae * d;
  te[6] = be + af * d;
  te[10] = a * c;
  te[15] = 1;
  return te;
}

function poseMatrix(position: Vec3, rotation: Vec3): number[] {
  const matrix = rotationMatrix(rotation);
  matrix[12] = position[0];
  matrix[13] = position[1];
  matrix[14] = position[2];
  return matrix;
}

function multiply(left: number[], right: number[]): number[] {
  const out = new Array<number>(16).fill(0);
  for (let column = 0; column < 4; column += 1) {
    for (let row = 0; row < 4; row += 1) {
      out[column * 4 + row] =
        (left[row] ?? 0) * (right[column * 4] ?? 0) +
        (left[4 + row] ?? 0) * (right[column * 4 + 1] ?? 0) +
        (left[8 + row] ?? 0) * (right[column * 4 + 2] ?? 0) +
        (left[12 + row] ?? 0) * (right[column * 4 + 3] ?? 0);
    }
  }
  return out;
}

/** World translation of a part. Column-major XYZ, matching Three.js Euler order XYZ. */
export function worldPosition(assembly: AuthoredAssembly, step: number, partId: string): Vec3 | null {
  const poses = new Map(localPoses(assembly, step).map((pose) => [pose.partId, pose]));
  const chain: LocalPose[] = [];
  let current = poses.get(partId);
  const guard = new Set<string>();
  while (current) {
    if (guard.has(current.partId)) return null;
    guard.add(current.partId);
    chain.push(current);
    current = current.parentId ? poses.get(current.parentId) : undefined;
  }
  if (!chain.length) return null;
  chain.reverse();
  let world = poseMatrix([0, 0, 0], [0, 0, 0]);
  for (const pose of chain) {
    world = multiply(world, poseMatrix(pose.position, pose.rotation));
  }
  return [world[12] ?? 0, world[13] ?? 0, world[14] ?? 0];
}

export function createExplosion(machineId: string): ExplosionSession {
  return { step: 0, machineId, generation: 0 };
}

export function resetExplosion(session: ExplosionSession): ExplosionSession {
  return { ...session, step: 0 };
}

export function changeMachine(session: ExplosionSession, machineId: string): ExplosionSession {
  if (session.machineId === machineId) return session;
  return { step: 0, machineId, generation: session.generation + 1 };
}

export function openLoad(session: ExplosionSession, machineId: string): { session: ExplosionSession; load: ModelLoad } {
  const next = changeMachine(session, machineId);
  return { session: next, load: { generation: next.generation, machineId: next.machineId } };
}

export function acceptLoad(session: ExplosionSession, load: ModelLoad): boolean {
  return session.generation === load.generation && session.machineId === load.machineId;
}

export function displayedStep(mode: PresentationMode, step: number, exploded: boolean): number {
  if (!exploded || mode === "assembled") return 0;
  return clampStep(step);
}

function pointsInWindow(points: readonly TimedPoint[], window: TimeWindow | null): TimedPoint[] {
  if (!window) return [...points];
  const from = Date.parse(window.from);
  const to = Date.parse(window.to);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return [...points];
  return points.filter((point) => point.t >= from && point.t <= to);
}

function lastCursor(points: readonly TimedPoint[]): number | null {
  const last = points[points.length - 1];
  return last ? last.t : null;
}

function verifiedBinding(bindings: readonly SignalBinding[], signalId: string | null, partId: string | null): SignalBinding | null {
  return bindings.find((binding) => binding.verified && (signalId ? binding.signalId === signalId : binding.partId === partId)) ?? null;
}

export function emptySelection(window: TimeWindow | null): SelectionState {
  return { signalId: null, partId: null, cursorT: null, window, level: "line" };
}

export function selectSignal(
  state: SelectionState,
  signalId: string | null,
  signals: readonly InspectionSignal[],
  bindings: readonly SignalBinding[],
): SelectionState {
  if (!signalId) return { ...state, signalId: null, partId: null, cursorT: null, level: "line" };
  const signal = signals.find((item) => item.id === signalId);
  if (!signal) return { ...state, signalId, partId: null, cursorT: null, level: "equipment" };
  const binding = verifiedBinding(bindings, signalId, null);
  const cursorT = lastCursor(pointsInWindow(signal.points, state.window));
  return {
    ...state,
    signalId,
    partId: binding?.partId ?? null,
    cursorT,
    level: binding ? "part" : "equipment",
  };
}

export function selectCursor(
  state: SelectionState,
  signalId: string,
  cursorT: number,
  signals: readonly InspectionSignal[],
  bindings: readonly SignalBinding[],
): SelectionState {
  const signal = signals.find((item) => item.id === signalId);
  const known = signal ? pointsInWindow(signal.points, state.window).some((point) => point.t === cursorT) : false;
  if (!known) return state;
  const binding = verifiedBinding(bindings, signalId, null);
  return {
    ...state,
    signalId,
    partId: binding?.partId ?? null,
    cursorT,
    level: binding ? "part" : "equipment",
  };
}

export function selectPart(
  state: SelectionState,
  partId: string,
  signals: readonly InspectionSignal[],
  bindings: readonly SignalBinding[],
): SelectionState {
  const binding = bindings.find((item) => item.verified && item.partId === partId) ?? null;
  if (!binding) {
    return { ...state, signalId: null, partId, cursorT: null, level: "part" };
  }
  const signal = signals.find((item) => item.id === binding.signalId);
  return {
    ...state,
    signalId: binding.signalId,
    partId,
    cursorT: signal ? lastCursor(pointsInWindow(signal.points, state.window)) : null,
    level: "part",
  };
}

export function goBack(state: SelectionState): SelectionState {
  if (state.partId) {
    return { ...state, partId: null, level: state.signalId ? "equipment" : "line", window: state.window };
  }
  if (state.signalId) {
    return { ...state, signalId: null, cursorT: null, partId: null, level: "line", window: state.window };
  }
  return state;
}

export function applyWindow(state: SelectionState, window: TimeWindow | null, signals: readonly InspectionSignal[]): SelectionState {
  const signal = state.signalId ? signals.find((item) => item.id === state.signalId) : undefined;
  const points = signal ? pointsInWindow(signal.points, window) : [];
  const cursorT = state.cursorT !== null && points.some((point) => point.t === state.cursorT) ? state.cursorT : null;
  return { ...state, window, cursorT };
}

export interface Crumb {
  level: SelectionLevel;
  label: string;
  current: boolean;
}

export function selectionCrumbs(
  vocab: Vocabulary,
  lineLabel: string,
  equipmentLabel: string,
  partLabel: string | null,
  level: SelectionLevel,
): Crumb[] {
  const showPart = level === "part" && Boolean(partLabel);
  return [
    { level: "line", label: `${vocab.line} · ${lineLabel || "Unnamed"}`, current: level === "line" },
    { level: "equipment", label: `${vocab.equipment} · ${equipmentLabel || "Unnamed"}`, current: level === "equipment" || (level === "part" && !showPart) },
    ...(showPart ? [{ level: "part" as const, label: `${vocab.part} · ${partLabel}`, current: true }] : []),
  ];
}

export function validateGeometrySpec(value: unknown): { ok: true } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!value || typeof value !== "object") return { ok: false, errors: ["The shape is not an object."] };
  const body = value as Record<string, unknown>;
  if (!Array.isArray(body.primitives)) errors.push("primitives is not a list.");
  else {
    body.primitives.forEach((raw, index) => {
      if (!raw || typeof raw !== "object") {
        errors.push(`primitive ${index} is not an object.`);
        return;
      }
      const part = raw as Record<string, unknown>;
      if (typeof part.id !== "string" || !part.id.trim()) errors.push(`primitive ${index} is missing id.`);
      if (typeof part.name !== "string") errors.push(`primitive ${index} is missing name.`);
      if (!GEOMETRY_SHAPES.includes(part.shape as (typeof GEOMETRY_SHAPES)[number])) errors.push(`primitive ${index} has an unknown shape.`);
      if (!Array.isArray(part.dimensions) || part.dimensions.some((item) => !Number.isFinite(Number(item)))) {
        errors.push(`primitive ${index} has dimensions that are not finite numbers.`);
      }
      if (!finiteVec(part.position)) errors.push(`primitive ${index} position is not three finite numbers.`);
      if (!finiteVec(part.rotation)) errors.push(`primitive ${index} rotation is not three finite numbers.`);
      if (!GEOMETRY_MATERIALS.includes(part.material as (typeof GEOMETRY_MATERIALS)[number])) errors.push(`primitive ${index} has an unknown material.`);
      if (!GEOMETRY_ANIMATIONS.includes(part.animation as (typeof GEOMETRY_ANIMATIONS)[number])) errors.push(`primitive ${index} has an unknown animation.`);
    });
  }
  if (!Array.isArray(body.sensor_pins)) errors.push("sensor_pins is not a list.");
  else {
    body.sensor_pins.forEach((raw, index) => {
      if (!raw || typeof raw !== "object") {
        errors.push(`sensor pin ${index} is not an object.`);
        return;
      }
      const pin = raw as Record<string, unknown>;
      if (typeof pin.signal_name !== "string") errors.push(`sensor pin ${index} is missing signal_name.`);
      if (typeof pin.unit !== "string") errors.push(`sensor pin ${index} is missing unit.`);
      if (typeof pin.label !== "string") errors.push(`sensor pin ${index} is missing label.`);
      if (!finiteVec(pin.position)) errors.push(`sensor pin ${index} position is not three finite numbers.`);
    });
  }
  if (!finiteVec(body.bounding_box)) errors.push("bounding_box is not three finite numbers.");
  return errors.length ? { ok: false, errors } : { ok: true };
}

export function applyCandidate(
  current: { reviewed: boolean; geometry: unknown } | null,
  candidate: { geometry: unknown; reviewed: boolean } | null,
  userAccepted: boolean,
): { geometry: unknown | null; replaced: boolean; reason: string } {
  const kept = current?.geometry ?? null;
  if (!userAccepted) return { geometry: kept, replaced: false, reason: "No user action." };
  if (!candidate) return { geometry: kept, replaced: false, reason: "No generated shape has been returned." };
  const valid = validateGeometrySpec(candidate.geometry);
  if (!valid.ok) return { geometry: kept, replaced: false, reason: `The returned shape does not match the schema. ${valid.errors.join(" ")}` };
  if (current?.reviewed && !candidate.reviewed) {
    return { geometry: kept, replaced: false, reason: "A reviewed model stays. The generated shape is unconfirmed." };
  }
  if (!candidate.reviewed) {
    return { geometry: kept, replaced: false, reason: "An unconfirmed generated shape is not installed as the model." };
  }
  return { geometry: candidate.geometry, replaced: true, reason: "The reviewed shape was accepted." };
}

export function readGroups(value: unknown): HostGroup[] {
  if (!Array.isArray(value)) return [];
  const groups: HostGroup[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const body = raw as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const label = typeof body.label === "string" ? body.label.trim() : "";
    const kind = body.kind === "rack" || body.kind === "host-group" ? body.kind : null;
    const memberIds = Array.isArray(body.memberIds)
      ? body.memberIds.filter((item): item is string => typeof item === "string" && item.trim() !== "")
      : [];
    if (!id || !label || !kind || memberIds.length === 0) continue;
    groups.push({ id, kind, label, memberIds, position: finiteVec(body.position) });
  }
  return groups;
}

export function controlState(input: { archetype: string | null; trusted: boolean; exploded: boolean; explodedReason: string }): InspectionModel["controls"] {
  const token = input.archetype?.trim() ?? "";
  const known = input.trusted && ARCHETYPE_CONTROLS.includes(token as (typeof ARCHETYPE_CONTROLS)[number]);
  return {
    assembled: true,
    transparent: true,
    exploded: input.exploded,
    explodedReason: input.exploded ? "Exploded moves authored parts along their separation axes." : input.explodedReason,
    archetypeNote: known
      ? `Controls for the ${token} archetype stay available. The archetype name does not create a position or enable Exploded.`
      : null,
  };
}

export function stagePlan(input: {
  webgl: boolean;
  assembly: AuthoredAssembly | null;
  industry: Vocabulary["industry"];
  groupCount: number;
}): { kind: StageKind; reason: string } {
  if (input.industry === "it") {
    if (input.groupCount > 0) return { kind: "groups", reason: "Host groups come from the supplied metadata. A missing position is left blank." };
    return { kind: "list", reason: NO_GROUPS };
  }
  if (!input.assembly) return { kind: "list", reason: "No authored model is on this record. The signal list stays available." };
  if (!input.webgl) return { kind: "flat", reason: WEBGL_UNAVAILABLE };
  return { kind: "webgl", reason: VISUALIZATION_LABEL };
}

export function itCopyClean(text: string): boolean {
  return !IT_FORBIDDEN.test(text);
}

function geometryNote(geometry: unknown, reviewed: boolean, assembly: AuthoredAssembly | null): string {
  if (assembly) return "The illustration uses the authored part hierarchy. A stored shape does not replace it on its own.";
  if (geometry == null) return "No stored shape is on this record.";
  const valid = validateGeometrySpec(geometry);
  if (!valid.ok) return `The stored shape does not match the geometry schema. ${valid.errors.join(" ")}`;
  if (!reviewed) return "A stored shape matches the schema. It is not marked reviewed, so it is not drawn and it does not replace a reviewed model.";
  return "A reviewed shape is on record. It has no part hierarchy, so Exploded stays off.";
}

export function buildInspection(input: InspectionModelInput): InspectionModel {
  const vocab = vocabulary(input.industry, input.industrySource, input.assetName);
  const assemblyResult = readAssembly(input.assembly);
  const assembly = assemblyResult.ok ? assemblyResult.assembly : null;
  const groups = vocab.industry === "it" ? readGroups(input.groups) : [];
  const hosts = vocab.industry === "it"
    ? [{ id: input.equipmentId, name: input.equipmentName || input.equipmentCode || input.equipmentId, position: null as null }]
    : [];
  const explodedReason = assemblyResult.ok ? "" : assemblyResult.reason;
  const exploded = vocab.industry !== "it" && assemblyResult.ok;
  const controls = controlState({
    archetype: input.archetype,
    trusted: input.archetypeTrusted,
    exploded,
    explodedReason: exploded ? "" : vocab.industry === "it" ? "Exploded is not used for a host. There is no machine assembly in this view." : explodedReason,
  });
  const stage = stagePlan({ webgl: input.webgl, assembly, industry: vocab.industry, groupCount: groups.length });
  const readings = input.signals.map((signal) => formatReading(signal, input.labels, input.language));
  const copy = [
    vocab.sourceNote,
    stage.reason,
    VISUALIZATION_LABEL,
    controls.archetypeNote ?? "",
    vocab.industry === "it" ? `${vocab.line}, ${vocab.cluster}, ${vocab.equipment}, ${vocab.reading}.` : "",
  ].filter(Boolean).join(" ");
  return {
    vocabulary: vocab,
    visualization: VISUALIZATION_LABEL,
    transparent: TRANSPARENT_LABEL,
    controls,
    stage,
    readings,
    emptySignals: input.signals.length === 0 ? EMPTY_SIGNALS : null,
    assembly: vocab.industry === "it" ? null : assembly,
    geometryNote: geometryNote(input.geometry, input.geometryReviewed, vocab.industry === "it" ? null : assembly),
    groups,
    hosts,
    bindings: input.bindings.filter((binding) => binding.verified && binding.partId.trim() && binding.signalId.trim()),
    window: input.window,
    canUpload: input.canUpload,
    canSynthesize: input.canSynthesize,
    writes: inspectionWrites(),
    copy,
  };
}

export function signalsFromEnterprise(input: {
  telemetry: Record<string, readonly { t: string; value: number }[]>;
  stored: readonly { name: string; value: number | null; unit: string }[];
}): InspectionSignal[] {
  const keys = Object.keys(input.telemetry);
  if (keys.length > 0) {
    return keys.map((key) => {
      const rows = input.telemetry[key] ?? [];
      const last = rows[rows.length - 1];
      const value = last && Number.isFinite(last.value) ? last.value : null;
      return { id: key, metricKey: key, value, unit: null, observedAt: null, points: [] };
    });
  }
  return input.stored.flatMap((signal) => {
    const name = signal.name?.trim();
    if (!name) return [];
    const value = signal.value !== null && Number.isFinite(signal.value) ? signal.value : null;
    const unit = signal.unit.trim() ? signal.unit.trim() : null;
    return [{ id: name, metricKey: name, value, unit, observedAt: null, points: [] }];
  });
}

export function studioSignals(input: {
  readings: readonly { metric: string; value: number; recorded_at: string }[];
  limits: Readonly<Record<string, { unit?: string; label?: string }>>;
}): { signals: InspectionSignal[]; labels: Record<string, string> } {
  const labels: Record<string, string> = {};
  const byMetric = new Map<string, InspectionSignal>();
  for (const reading of input.readings) {
    const key = reading.metric?.trim();
    if (!key || !Number.isFinite(reading.value)) continue;
    const spec = input.limits[key];
    if (spec?.label?.trim()) labels[key] = spec.label.trim();
    const unit = spec?.unit?.trim() ? spec.unit.trim() : null;
    const time = exactSampleTime(reading.recorded_at);
    const point = time.exact ? { t: Date.parse(time.exact), value: reading.value } : null;
    const existing = byMetric.get(key);
    if (!existing) {
      byMetric.set(key, {
        id: key,
        metricKey: key,
        value: reading.value,
        unit,
        observedAt: time.exact,
        points: point ? [point] : [],
      });
    } else {
      existing.value = reading.value;
      existing.observedAt = time.exact ?? existing.observedAt;
      if (point) existing.points = [...existing.points, point];
    }
  }
  return { signals: [...byMetric.values()], labels };
}

export function opsSignals(input: {
  signals: readonly { signalId: string; code: string; unit: string; value: string | null; observedAt: string | null }[];
  points: readonly { t: number; value: number }[];
  selectedId: string | null;
}): InspectionSignal[] {
  return input.signals.flatMap((signal) => {
    const id = signal.signalId?.trim();
    if (!id) return [];
    const numeric = signal.value == null ? null : Number(signal.value);
    const value = numeric !== null && Number.isFinite(numeric) ? numeric : null;
    const timed = exactSampleTime(signal.observedAt);
    const selected = input.selectedId === id;
    return [{
      id,
      metricKey: signal.code?.trim() || id,
      value,
      unit: signal.unit?.trim() ? signal.unit.trim() : null,
      observedAt: timed.exact,
      points: selected ? input.points.filter((point) => Number.isFinite(point.t) && Number.isFinite(point.value)) : [],
    }];
  });
}

/** Illustration used by tests and the evidence fixture. Live pages do not call this. */
export function illustrativeAssembly(): AuthoredAssembly {
  const result = readAssembly({
    id: "illustration.press.parts",
    revision: "1",
    illustrative: true,
    parts: [
      {
        id: "frame",
        name: "Frame",
        parentId: null,
        localPosition: [0, 0, 0],
        localRotation: [0, 0, 0],
        separation: [0, 0.4, 0],
        anchor: [0, 0, 0],
        restPosition: [0, 0, 0],
        restRotation: [0, 0, 0],
        provenance: { source: "spatial-illustration", revision: "1", reviewed: true },
      },
      {
        id: "ram",
        name: "Ram",
        parentId: "frame",
        localPosition: [0, 1.2, 0],
        localRotation: [0, 0, 0],
        separation: [0, 0.8, 0],
        anchor: [0, 1.2, 0],
        restPosition: [0, 1.2, 0],
        restRotation: [0, 0, 0],
        provenance: { source: "spatial-illustration", revision: "1", reviewed: true },
      },
    ],
  });
  if (!result.ok) throw new Error(result.reason);
  return result.assembly;
}
