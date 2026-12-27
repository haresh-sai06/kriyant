import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import * as THREE from "three";
import {
  acceptLoad,
  acknowledgePrivacy,
  applyCandidate,
  applyWindow,
  beginUpload,
  buildInspection,
  cancelUpload,
  changeMachine,
  chooseFile,
  createExplosion,
  displayedStep,
  emptySelection,
  enterpriseIndustry,
  exactSampleTime,
  formatReading,
  goBack,
  illustrativeAssembly,
  idleGestures,
  inspectionSurface,
  inspectionWrites,
  itCopyClean,
  localPoses,
  moveStep,
  noteGesture,
  openLoad,
  readAssembly,
  readGroups,
  resetExplosion,
  selectCursor,
  selectPart,
  selectSignal,
  selectionCrumbs,
  shouldMountInspection,
  signalsFromEnterprise,
  studioSignals,
  validateGeometrySpec,
  vocabulary,
  worldPosition,
  type AuthoredAssembly,
  type InspectionSignal,
  type SignalBinding,
  type TimeWindow,
} from "./inspect.ts";

const frontendRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (path: string) => readFileSync(join(frontendRoot, path), "utf8");

const window: TimeWindow = { from: "2026-06-15T12:00:00.000Z", to: "2026-06-15T12:10:00.000Z" };

function press(): AuthoredAssembly {
  return illustrativeAssembly();
}

function signals(): InspectionSignal[] {
  return [
    {
      id: "vibration",
      metricKey: "vibration_mm_s",
      value: 6.5,
      unit: "mm/s",
      observedAt: "2026-06-15T12:05:00.000Z",
      points: [
        { t: Date.parse("2026-06-15T12:01:00.000Z"), value: 4 },
        { t: Date.parse("2026-06-15T12:05:00.000Z"), value: 6.5 },
      ],
    },
    {
      id: "temperature",
      metricKey: "temperature_c",
      value: 40,
      unit: "°C",
      observedAt: "2026-06-15T12:05:00.000Z",
      points: [{ t: Date.parse("2026-06-15T12:05:00.000Z"), value: 40 }],
    },
  ];
}

const bindings: SignalBinding[] = [{ partId: "ram", signalId: "vibration", verified: true }];

function validGeometry() {
  return {
    primitives: [{
      id: "body",
      name: "Body",
      shape: "box",
      dimensions: [1, 1, 1],
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      material: "cast_iron",
      animation: "none",
    }],
    sensor_pins: [{ signal_name: "vibration", unit: "mm/s", label: "Body", position: [0, 1, 0] }],
    bounding_box: [1, 2, 1],
  };
}

test("exploded requires a hierarchy, a separation, an anchor, a rest pose, and provenance", () => {
  const assembly = press();
  assert.equal(readAssembly(assembly).ok, true);
  const missing = structuredClone(assembly) as { parts: Record<string, unknown>[] };
  delete missing.parts[1]?.anchor;
  const rejected = readAssembly(missing);
  assert.equal(rejected.ok, false);
  if (!rejected.ok) assert.match(rejected.reason, /anchor/);
  const flat = structuredClone(assembly) as { parts: { separation: number[] }[] };
  flat.parts[1]!.separation = [0, 0, 0];
  const zero = readAssembly(flat);
  assert.equal(zero.ok, false);
  if (!zero.ok) assert.match(zero.reason, /separation/);
  const unreviewed = structuredClone(assembly) as { illustrative: boolean };
  unreviewed.illustrative = false;
  assert.equal(readAssembly(unreviewed).ok, false);
});

test("slider and keyboard steps are reversible and reset restores the rest pose", () => {
  const assembly = press();
  const before = JSON.stringify(assembly);
  const rest = localPoses(assembly, 0);
  let step = 0;
  step = moveStep(step, 1);
  step = moveStep(step, 1);
  step = moveStep(step, 1);
  assert.notDeepEqual(localPoses(assembly, step), rest);
  step = moveStep(step, -1);
  step = moveStep(step, -1);
  step = moveStep(step, -1);
  assert.deepEqual(localPoses(assembly, step), rest);
  step = 6;
  const session = resetExplosion({ step, machineId: "m-1", generation: 2 });
  assert.equal(session.step, 0);
  assert.deepEqual(localPoses(assembly, session.step), rest);
  assert.equal(JSON.stringify(assembly), before);
  const frame = localPoses(assembly, 10).find((pose) => pose.partId === "frame");
  const ram = localPoses(assembly, 10).find((pose) => pose.partId === "ram");
  assert.deepEqual(frame?.position, [0, 0.4, 0]);
  assert.deepEqual(ram?.position, [0, 2, 0]);
  assert.deepEqual(frame?.rotation, [0, 0, 0]);
  assert.deepEqual(worldPosition(assembly, 10, "ram"), [0, 2.4, 0]);
  assert.deepEqual(worldPosition(assembly, 0, "ram"), [0, 1.2, 0]);
});

test("a child move does not rewrite the parent pose, and Three.js agrees on a rotated parent", () => {
  const assembly = press();
  const parentAtRest = localPoses(assembly, 0).find((pose) => pose.partId === "frame");
  const parentExploded = localPoses(assembly, 10).find((pose) => pose.partId === "frame");
  assert.deepEqual(parentAtRest?.position, [0, 0, 0]);
  assert.deepEqual(parentExploded?.position, [0, 0.4, 0]);
  const rotated = readAssembly({
    id: "rotated",
    revision: "1",
    illustrative: true,
    parts: [
      {
        id: "base",
        name: "Base",
        parentId: null,
        localPosition: [0, 1, 0],
        localRotation: [0, Math.PI / 2, 0],
        separation: [0, 0.2, 0],
        anchor: [0, 0, 0],
        restPosition: [0, 1, 0],
        restRotation: [0, Math.PI / 2, 0],
        provenance: { source: "spatial-illustration", revision: "1", reviewed: true },
      },
      {
        id: "arm",
        name: "Arm",
        parentId: "base",
        localPosition: [1, 0, 0],
        localRotation: [0, 0, 0],
        separation: [0, 0, 1],
        anchor: [0, 0, 0],
        restPosition: [1, 0, 0],
        restRotation: [0, 0, 0],
        provenance: { source: "spatial-illustration", revision: "1", reviewed: true },
      },
    ],
  });
  assert.equal(rotated.ok, true);
  if (!rotated.ok) return;
  const got = worldPosition(rotated.assembly, 0, "arm");
  const parent = new THREE.Object3D();
  parent.position.set(0, 1, 0);
  parent.rotation.set(0, Math.PI / 2, 0);
  const child = new THREE.Object3D();
  child.position.set(1, 0, 0);
  parent.add(child);
  parent.updateMatrixWorld(true);
  const expected = new THREE.Vector3();
  child.getWorldPosition(expected);
  assert.ok(got);
  assert.ok(Math.abs((got?.[0] ?? 0) - expected.x) < 1e-6);
  assert.ok(Math.abs((got?.[1] ?? 0) - expected.y) < 1e-6);
  assert.ok(Math.abs((got?.[2] ?? 0) - expected.z) < 1e-6);
  const parentPose = localPoses(rotated.assembly, 0).find((pose) => pose.partId === "base");
  assert.deepEqual(parentPose?.position, [0, 1, 0]);
  assert.deepEqual(parentPose?.rotation, [0, Math.PI / 2, 0]);
});

test("an interrupted explosion resets, and a machine change drops the stale load", () => {
  const assembly = press();
  const rest = localPoses(assembly, 0);
  let session = createExplosion("machine-a");
  session = { ...session, step: moveStep(moveStep(session.step, 1), 1) };
  assert.equal(session.step, 2);
  const first = openLoad(session, "machine-a");
  const second = openLoad(first.session, "machine-b");
  assert.equal(acceptLoad(second.session, first.load), false);
  assert.equal(acceptLoad(second.session, second.load), true);
  assert.equal(second.session.step, 0);
  assert.equal(second.session.machineId, "machine-b");
  assert.deepEqual(localPoses(assembly, second.session.step), rest);
  const reset = resetExplosion({ ...second.session, step: 7 });
  assert.deepEqual(localPoses(assembly, reset.step), rest);
  assert.equal(displayedStep("exploded", 7, true), 7);
  assert.equal(displayedStep("assembled", 7, true), 0);
  assert.equal(changeMachine(session, "machine-a").generation, session.generation);
});

test("the chart, the signal row, and the part agree, and back keeps the time window", () => {
  const rows = signals();
  let state = emptySelection(window);
  state = selectSignal(state, "vibration", rows, bindings);
  assert.equal(state.signalId, "vibration");
  assert.equal(state.partId, "ram");
  assert.equal(state.cursorT, Date.parse("2026-06-15T12:05:00.000Z"));
  const fromChart = selectCursor(state, "vibration", Date.parse("2026-06-15T12:01:00.000Z"), rows, bindings);
  assert.equal(fromChart.signalId, "vibration");
  assert.equal(fromChart.partId, "ram");
  assert.equal(fromChart.cursorT, Date.parse("2026-06-15T12:01:00.000Z"));
  const fromPart = selectPart(emptySelection(window), "ram", rows, bindings);
  assert.equal(fromPart.signalId, fromChart.signalId);
  assert.equal(fromPart.partId, fromChart.partId);
  const back = goBack(fromChart);
  assert.equal(back.partId, null);
  assert.equal(back.signalId, "vibration");
  assert.deepEqual(back.window, window);
  const line = goBack(back);
  assert.equal(line.signalId, null);
  assert.deepEqual(line.window, window);
  const outside = applyWindow(fromChart, { from: "2026-06-15T13:00:00.000Z", to: "2026-06-15T13:05:00.000Z" }, rows);
  assert.equal(outside.cursorT, null);
  assert.equal(outside.signalId, "vibration");
  const crumbs = selectionCrumbs(vocabulary("automotive", "session", "Press"), "Line A", "Press 1", "Ram", "part");
  assert.deepEqual(crumbs.map((crumb) => crumb.level), ["line", "equipment", "part"]);
  assert.equal(crumbs[2]?.current, true);
});

test("unknown geometry is rejected and an unconfirmed shape does not replace a reviewed model", () => {
  const broken = validateGeometrySpec({ primitives: [{ shape: "wedge" }] });
  assert.equal(broken.ok, false);
  assert.equal(validateGeometrySpec(validGeometry()).ok, true);
  const reviewed = { reviewed: true, geometry: validGeometry() };
  const quiet = applyCandidate(reviewed, { geometry: validGeometry(), reviewed: false }, false);
  assert.equal(quiet.replaced, false);
  assert.match(quiet.reason, /No user action/);
  const unconfirmed = applyCandidate(reviewed, { geometry: validGeometry(), reviewed: false }, true);
  assert.equal(unconfirmed.replaced, false);
  assert.equal(unconfirmed.geometry, reviewed.geometry);
  assert.match(unconfirmed.reason, /unconfirmed/);
  const accepted = applyCandidate(reviewed, { geometry: validGeometry(), reviewed: true }, true);
  assert.equal(accepted.replaced, true);
  let ledger = idleGestures();
  const mount = noteGesture(ledger, "synthesize", { authorized: true, gesture: false });
  assert.equal(mount.accepted, false);
  assert.equal(mount.ledger.synthesize, 0);
  const click = noteGesture(ledger, "synthesize", { authorized: true, gesture: true });
  assert.equal(click.accepted, true);
  assert.equal(click.ledger.synthesize, 1);
  const upload = noteGesture(ledger, "upload", { authorized: true, gesture: true, privacyAcknowledged: false });
  assert.equal(upload.accepted, false);
  assert.equal(upload.ledger.upload, 0);
  assert.equal(beginUpload(false), "idle");
  assert.equal(acknowledgePrivacy(beginUpload(true)), "choose");
  const chosen = chooseFile("choose", "photo.png");
  assert.equal(chosen.phase, "review");
  assert.equal(chosen.sent, false);
  assert.equal(cancelUpload().sent, false);
  assert.deepEqual(inspectionWrites(), []);
});

test("WebGL loss, an IT host, and an empty signal list stay honest", () => {
  const it = buildInspection({
    surface: "machine-twin",
    industry: "it",
    industrySource: "session",
    assetName: "Hydraulic press",
    language: "en-IN",
    labels: { cpu_percent: "Processor", memory_bytes: "Memory" },
    lineId: "env-1",
    lineLabel: "Plant environment",
    equipmentId: "host-1",
    equipmentName: "Edge host",
    equipmentCode: "HOST-1",
    signals: [
      { id: "cpu", metricKey: "cpu_percent", value: 12.5, unit: "%", observedAt: "2026-06-15T12:00:00.000Z", points: [] },
      { id: "mem", metricKey: "memory_bytes", value: 1024, unit: "bytes", observedAt: "2026-06-15T12:00:01.000Z", points: [] },
    ],
    bindings: [],
    assembly: press(),
    geometry: null,
    geometryReviewed: false,
    archetype: "rack",
    archetypeTrusted: false,
    webgl: true,
    groups: null,
    window: null,
    canUpload: false,
    canSynthesize: false,
  });
  assert.equal(it.vocabulary.industry, "it");
  assert.equal(it.vocabulary.usedAssetName, false);
  assert.equal(it.vocabulary.equipment, "Host");
  assert.equal(it.vocabulary.reading, "Utilization");
  assert.equal(it.stage.kind, "list");
  assert.match(it.stage.reason, /No rack or host group/);
  assert.equal(it.assembly, null);
  assert.equal(it.controls.exploded, false);
  assert.equal(it.hosts[0]?.position, null);
  assert.equal(it.readings[0]?.label, "Processor");
  assert.match(it.readings[0]?.value ?? "", /%$/);
  assert.equal(it.readings[0]?.time, "2026-06-15T12:00:00.000Z");
  assert.equal(it.readings[1]?.time, "2026-06-15T12:00:01.000Z");
  assert.equal(itCopyClean(it.copy), true);
  const named = vocabulary(null, "absent", "web-server");
  assert.equal(named.industry, "unspecified");
  assert.equal(named.usedAssetName, false);
  const groups = readGroups([
    { id: "rack-a", kind: "rack", label: "Rack A", memberIds: ["host-1"], position: [1, 2, 3] },
    { id: "loose", kind: "rack", label: "Loose", memberIds: ["host-2"] },
  ]);
  assert.deepEqual(groups[0]?.position, [1, 2, 3]);
  assert.equal(groups[1]?.position, null);
  const withGroups = buildInspection({
    surface: "machine-twin",
    industry: "it",
    industrySource: "session",
    assetName: "server-01",
    language: "ta-IN",
    labels: {},
    lineId: "env-1",
    lineLabel: "Env",
    equipmentId: "host-1",
    equipmentName: "Host",
    equipmentCode: "H",
    signals: [],
    bindings: [],
    assembly: null,
    geometry: { surprise: true },
    geometryReviewed: false,
    archetype: null,
    archetypeTrusted: false,
    webgl: false,
    groups,
    window: null,
    canUpload: true,
    canSynthesize: false,
  });
  assert.equal(withGroups.stage.kind, "groups");
  assert.equal(withGroups.emptySignals, "No signals are on this record.");
  assert.equal(withGroups.groups[1]?.position, null);
  assert.match(withGroups.geometryNote, /does not match the geometry schema/);
  const flat = buildInspection({
    surface: "ops-machine",
    industry: "automotive",
    industrySource: "session",
    assetName: "server-01",
    language: "en-IN",
    labels: {},
    lineId: "line-a",
    lineLabel: "Line A",
    equipmentId: "prs-1",
    equipmentName: "Press",
    equipmentCode: "PRS-1",
    signals: signals(),
    bindings,
    assembly: press(),
    geometry: null,
    geometryReviewed: false,
    archetype: "press",
    archetypeTrusted: true,
    webgl: false,
    groups: null,
    window,
    canUpload: false,
    canSynthesize: false,
  });
  assert.equal(flat.vocabulary.industry, "equipment");
  assert.equal(flat.stage.kind, "flat");
  assert.match(flat.stage.reason, /WebGL is unavailable/);
  assert.equal(flat.controls.exploded, true);
  assert.match(flat.controls.archetypeNote ?? "", /press/);
  assert.match(flat.controls.archetypeNote ?? "", /does not create a position/);
  const clientDefault = vocabulary("manufacturing", "client-default", "Hydraulic press");
  assert.match(clientDefault.sourceNote, /filled in as manufacturing/);
  assert.equal(enterpriseIndustry("manufacturing").source, "client-default");
  assert.equal(enterpriseIndustry("it").source, "session");
  assert.equal(exactSampleTime("12:05").exact, null);
  const tamil = formatReading(
    { id: "cpu", metricKey: "cpu_percent", value: 12.5, unit: "%", observedAt: "2026-06-15T12:00:00.000Z" },
    { cpu_percent: "செயலி" },
    "ta-IN",
  );
  assert.equal(tamil.label, "செயலி");
  assert.match(tamil.value, /%$/);
  assert.doesNotMatch(tamil.label, /cpu/);
  const unlabeled = formatReading(
    { id: "cpu", metricKey: "cpu_percent", value: 1, unit: null, observedAt: null },
    {},
    "en-IN",
  );
  assert.equal(unlabeled.label, "Reading");
  assert.match(unlabeled.value, /unit is not on this record/);
  assert.equal(unlabeled.time, "Sample time is not on this record.");
});

test("enterprise telemetry does not invent a unit or a sample time, and studio keeps its own unit", () => {
  const fromTelemetry = signalsFromEnterprise({
    telemetry: { cpu_percent: [{ t: "12:00", value: 10 }] },
    stored: [{ name: "vibration", value: 6.5, unit: "mm/s" }],
  });
  assert.equal(fromTelemetry[0]?.unit, null);
  assert.equal(fromTelemetry[0]?.observedAt, null);
  assert.equal(fromTelemetry[0]?.points.length, 0);
  const stored = signalsFromEnterprise({ telemetry: {}, stored: [{ name: "vibration", value: 6.5, unit: "mm/s" }] });
  assert.equal(stored[0]?.unit, "mm/s");
  const studio = studioSignals({
    readings: [
      { metric: "vibration_mm_s", value: 6.5, recorded_at: "2026-06-15T12:00:00.000Z" },
      { metric: "vibration_mm_s", value: 7, recorded_at: "2026-06-15T12:05:00.000Z" },
    ],
    limits: { vibration_mm_s: { unit: "mm/s", label: "Body vibration" } },
  });
  assert.equal(studio.labels.vibration_mm_s, "Body vibration");
  assert.equal(studio.signals[0]?.unit, "mm/s");
  assert.equal(studio.signals[0]?.points.length, 2);
  assert.equal(shouldMountInspection("/machine-twin", "classic"), false);
  assert.equal(shouldMountInspection("/machine-twin", "preview"), true);
  assert.equal(shouldMountInspection("/machine", "preview"), true);
  assert.equal(shouldMountInspection("/ops/machines", "preview"), false);
  assert.equal(shouldMountInspection("/ops/machines/prs-1", "preview"), true);
  assert.equal(shouldMountInspection("/factory", "preview"), false);
  assert.equal(inspectionSurface("/ops/machines/"), null);
});

test("the inspection chunk stays off the classic path and does not upload or synthesize by itself", () => {
  const slot = read("src/components/spatial/InspectionSlot.tsx");
  const view = read("src/components/spatial/InspectionView.tsx");
  const twin = read("src/app/machine-twin/page.tsx");
  const desk = read("src/components/ops/MachineDesk.tsx");
  const studio = read("src/components/KriyantWorkspace.tsx");
  const enabledAt = slot.indexOf("if (!enabled)");
  const importAt = slot.indexOf('import("./InspectionView")');
  assert.ok(enabledAt >= 0 && importAt > enabledAt);
  assert.doesNotMatch(twin, /illustrativeAssembly/);
  assert.doesNotMatch(desk, /illustrativeAssembly/);
  assert.doesNotMatch(studio, /illustrativeAssembly/);
  assert.doesNotMatch(twin, /machine\.archetype|machine\.industry/);
  assert.match(studio, /function simulate/);
  assert.match(studio, /<History/);
  assert.match(desk, /tab === "history"/);
  const effects = view.slice(view.indexOf("// spatial-effects-start"), view.indexOf("// spatial-effects-end"));
  assert.doesNotMatch(effects, /fetch\(|FormData|noteGesture|getUserMedia|setInterval|illustrativeAssembly/);
  assert.match(view, /onClick=\{requestSynthesize\}/);
  assert.match(view, /VISUALIZATION_LABEL|visualization/);
  assert.doesNotMatch(view, /rotor|bearing|hydraulic press/i);
});
