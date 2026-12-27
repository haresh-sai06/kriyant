import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { coercedMachineAsset } from "./fixtures.ts";
import type { CameraPose } from "./floor.ts";
import { parseInstant } from "./model.ts";
import {
  acceptEvidenceResponse,
  acknowledgeRestore,
  advanceFocus,
  bindEvidenceListener,
  clearanceWaypoint,
  composeEvidence,
  createEvidenceRace,
  createFocusState,
  eyeOf,
  FOCUS_TRANSITION_MS,
  frameSelectedPose,
  impactFromResponse,
  inspectPose,
  materialAssignments,
  obstacleFromAsset,
  panelFromFactory,
  pathSamples,
  planTreatment,
  projectPoint,
  resolvePin,
  retireEvidence,
  segmentHitsBox,
  selectEvidence,
  syncFocus,
  type AssetFrame,
  type EvidenceSampleInput,
  type FocusState,
  type ObstacleBox,
  type SyncFocusInput,
} from "./focus.ts";

const here = dirname(fileURLToPath(import.meta.url));

function pose(partial: Partial<CameraPose> = {}): CameraPose {
  return {
    target: partial.target ?? [0, 1.2, 0],
    yaw: partial.yaw ?? 0.72,
    pitch: partial.pitch ?? 0.56,
    distance: partial.distance ?? 18,
  };
}

function frame(id: string, x: number, z = 0): AssetFrame {
  return { id, x, z, width: 2.2, height: 3.4, depth: 1.6 };
}

function sync(state: FocusState, extra: Partial<SyncFocusInput> & { assetId: string | null }): FocusState {
  const asset = extra.frame ?? (extra.assetId ? frame(extra.assetId, extra.assetId === "B" ? 8 : 0) : null);
  const obstacles = extra.obstacles ?? (asset ? [obstacleFromAsset(asset)] : []);
  return syncFocus(state, {
    assetId: extra.assetId,
    signalId: extra.signalId ?? (extra.assetId ? `${extra.assetId}\u001fvibration` : null),
    inspecting: extra.inspecting ?? false,
    now: extra.now ?? 0,
    reducedMotion: extra.reducedMotion ?? false,
    focusElementId: extra.focusElementId ?? "spatial-floor-stage",
    frame: extra.assetId ? asset : null,
    obstacles,
    viewport: extra.viewport ?? { width: 1440, height: 900 },
    inspector: extra.inspector ?? { edge: "right", sizePx: 370 },
    filters: extra.filters ?? state.filters,
    pins: extra.pins ?? [],
    outlineOnly: extra.outlineOnly ?? false,
    cancel: extra.cancel ?? null,
  });
}

function sample(extra: Partial<EvidenceSampleInput> = {}): EvidenceSampleInput {
  return {
    signalId: "A\u001fvibration",
    metricName: "vibration",
    value: 6.5,
    unit: "mm/s",
    observedAt: parseInstant("2026-06-15T12:00:00.000Z", "source-observed"),
    quality: "good",
    comparable: true,
    approvedLimit: { value: 7.5, unit: "mm/s" },
    history: [],
    freshWithinMs: 60_000,
    ...extra,
  };
}

const NOW = Date.parse("2026-06-15T12:00:05.000Z");

function evidence(extra: Partial<Parameters<typeof composeEvidence>[0]> = {}) {
  return composeEvidence({
    assetId: "A",
    code: "M-12",
    name: "Hydraulic press",
    line: "Line A",
    operating: { kind: "unknown" },
    connection: "unknown",
    fetchMode: "LIVE",
    assetLastSeen: null,
    samples: [sample()],
    selectedSignalId: "A\u001fvibration",
    incidents: [],
    detail: { kind: "workspace-only", href: "/machine-twin", label: "Machine twin", carriesResourceId: false, reason: "This page does not read that resource id from the URL." },
    pins: [],
    nowMs: NOW,
    ...extra,
  });
}

test("selection frames the asset outside the mesh and leaves inspector room", () => {
  const asset = frame("A", 2, -1);
  const viewport = { width: 1440, height: 900 };
  const framed = frameSelectedPose({ asset, viewport, inspector: { edge: "right", sizePx: 370 } });
  const box = obstacleFromAsset(asset, 0);
  assert.equal(pointInside(eyeOf(framed), box), false);
  assert.ok(framed.distance > 2);
  const projected = projectPoint(framed, [asset.x, asset.height / 2, asset.z], viewport);
  assert.equal(projected.inFront, true);
  assert.ok(projected.x < viewport.width / 2, `subject x ${projected.x} should sit left of center`);
  const sheet = frameSelectedPose({ asset, viewport: { width: 800, height: 1000 }, inspector: { edge: "bottom", sizePx: 280 } });
  const sheetPoint = projectPoint(sheet, [asset.x, asset.height / 2, asset.z], { width: 800, height: 1000 });
  assert.equal(sheetPoint.inFront, true);
  assert.ok(sheetPoint.y < 500);
  const closer = inspectPose(framed, asset);
  assert.ok(closer.distance < framed.distance);
  assert.equal(pointInside(eyeOf(closer), box), false);
});

test("the camera arc stays out of machinery and reduced motion snaps", () => {
  const block = obstacleFromAsset({ id: "press", x: 0, z: 0, width: 4, height: 3, depth: 4 }, 0);
  const from = pose({ target: [-6, 1, 0], yaw: 0, pitch: 0.2, distance: 4 });
  const to = pose({ target: [6, 1, 0], yaw: Math.PI, pitch: 0.2, distance: 4 });
  const straightHits = segmentHitsBox(eyeOf(from), eyeOf(to), block);
  assert.equal(straightHits, true);
  const waypoint = clearanceWaypoint(eyeOf(from), eyeOf(to), [block]);
  assert.ok(waypoint);
  const transition = {
    generation: 1,
    from,
    to,
    startedAt: 0,
    durationMs: FOCUS_TRANSITION_MS,
    waypoint,
  };
  assert.ok(FOCUS_TRANSITION_MS >= 450 && FOCUS_TRANSITION_MS <= 750);
  for (const eye of pathSamples(transition)) {
    assert.equal(pointInside(eye, block), false);
  }
  let state = createFocusState(from, { presentation: "floor" });
  state = sync(state, { assetId: "A", now: 0, reducedMotion: true, frame: frame("A", 0) });
  assert.equal(state.phase, "selected");
  assert.equal(state.transition, null);
  assert.notEqual(state.pose.distance, from.distance);
});

test("line, selected, inspecting, and return keep the prior pose, filters, and focus", () => {
  const line = pose();
  let state = createFocusState(line, { presentation: "list" });
  state = sync(state, { assetId: "A", now: 1_000, focusElementId: "label-A", filters: { presentation: "list" }, reducedMotion: true });
  assert.equal(state.phase, "selected");
  assert.equal(state.prior?.focusElementId, "label-A");
  assert.equal(state.prior?.filters.presentation, "list");
  assert.deepEqual(state.prior?.pose.target, line.target);
  const selectedPose = state.pose;
  state = sync(state, { assetId: "A", inspecting: true, now: 2_000, reducedMotion: true });
  assert.equal(state.phase, "inspecting");
  assert.ok(state.pose.distance < selectedPose.distance);
  state = sync(state, { assetId: null, now: 3_000, reducedMotion: true });
  assert.equal(state.phase, "line");
  assert.equal(state.assetId, null);
  assert.equal(state.restoreFocusId, "label-A");
  assert.equal(state.restoreFilters?.presentation, "list");
  assert.deepEqual(state.pose.target, line.target);
  assert.equal(state.pose.distance, line.distance);
  state = acknowledgeRestore(state);
  assert.equal(state.restoreFocusId, null);
});

test("drag, escape, and a second selection cancel the first transition", () => {
  let state = createFocusState(pose(), { presentation: "floor" });
  state = sync(state, { assetId: "A", now: 0 });
  assert.ok(state.transition);
  const firstGeneration = state.transition.generation;
  const mid = advanceFocus(state, 200);
  assert.ok(mid.transition);
  const dragged = sync(mid, { assetId: "A", now: 200, cancel: "drag" });
  assert.equal(dragged.transition, null);
  assert.equal(dragged.phase, "selected");
  assert.notDeepEqual(dragged.pose.target, state.transition.to.target);

  state = sync(createFocusState(pose(), { presentation: "floor" }), { assetId: "A", now: 0 });
  const escaped = sync(advanceFocus(state, 180), { assetId: "A", now: 180, cancel: "escape" });
  assert.equal(escaped.transition, null);
  assert.equal(escaped.assetId, "A");

  state = sync(createFocusState(pose(), { presentation: "floor" }), { assetId: "A", now: 0 });
  const next = sync(advanceFocus(state, 150), { assetId: "B", now: 150 });
  assert.equal(next.assetId, "B");
  assert.ok(next.transition);
  assert.notEqual(next.transition.generation, firstGeneration);
  assert.ok(Math.abs(next.transition.to.target[0] - state.transition.to.target[0]) > 1);
  const finished = advanceFocus(next, 150 + FOCUS_TRANSITION_MS);
  assert.equal(finished.transition, null);
  assert.equal(finished.assetId, "B");
});

test("a repeated sync does not move a settled camera", () => {
  let state = sync(createFocusState(pose(), { presentation: "floor" }), { assetId: "A", now: 0, reducedMotion: true });
  const settled = state.pose;
  state = sync(state, { assetId: "A", now: 5_000, signalId: "A\u001ftemp" });
  assert.deepEqual(state.pose, settled);
  assert.equal(state.signalId, "A\u001ftemp");
  assert.equal(state.transition, null);
});

test("rapid A, B, and A keeps A and drops stale evidence without a second listener", () => {
  const race = createEvidenceRace();
  assert.equal(bindEvidenceListener(race).ok, true);
  assert.deepEqual(bindEvidenceListener(race), { ok: false, reason: "duplicate" });
  const first = selectEvidence(race, "A");
  const second = selectEvidence(race, "B");
  const third = selectEvidence(race, "A");
  assert.equal(acceptEvidenceResponse(race, first, { id: "A", late: true }).applied, null);
  assert.equal(acceptEvidenceResponse(race, second, { id: "B" }).applied, null);
  assert.deepEqual(acceptEvidenceResponse(race, third, { id: "A", late: false }).applied, { id: "A", late: false });
  assert.equal(race.assetId, "A");
  assert.equal(race.listeners, 1);
  retireEvidence(race, third);
  assert.equal(acceptEvidenceResponse(race, third, { id: "A" }).applied, null);
});

test("impact failure is independent of the machine panel and stale impact is ignored", () => {
  const panel = evidence();
  assert.equal(panel.condition, "normal");
  assert.match(panel.reading, /6\.5 mm\/s/);
  const race = createEvidenceRace();
  bindEvidenceListener(race);
  const ticket = selectEvidence(race, "A");
  const failed = impactFromResponse(race, ticket, {
    assetId: "A",
    source: "OFFLINE",
    error: "impact unavailable",
    downstreamAssets: [],
  });
  assert.notEqual(failed, "ignore");
  if (failed !== "ignore") {
    assert.equal(failed.state, "unavailable");
    assert.equal(panel.assetId, "A");
    assert.match(panel.observation, /not above the approved limit/);
  }
  const newer = selectEvidence(race, "A");
  assert.equal(impactFromResponse(race, ticket, {
    assetId: "A",
    source: "LIVE",
    downstreamAssets: [{ id: "old", name: "Old", line: "L", impactType: "feeds" }],
  }), "ignore");
  const ready = impactFromResponse(race, newer, {
    assetId: "A",
    source: "LIVE",
    downstreamAssets: [{ id: "cnv", name: "Conveyor", line: "Line A", impactType: "feeds" }],
  });
  assert.notEqual(ready, "ignore");
  if (ready !== "ignore" && ready.state === "ready") {
    assert.deepEqual(ready.downstream, [{ id: "cnv", name: "Conveyor", line: "Line A", relation: "feeds" }]);
  }
});

test("normal, warning, disconnected, and unknown stay distinct from a near-limit reading", () => {
  const normal = evidence();
  assert.equal(normal.condition, "normal");
  assert.equal(normal.claimsCurrent, true);
  assert.match(normal.limit, /Approved limit 7\.5 mm\/s/);
  assert.match(normal.observation, /not a fault grade/);
  assert.doesNotMatch(normal.observation, /bearing|failing part|running motor is/);

  const warning = evidence({
    samples: [sample({ value: 8 })],
  });
  assert.equal(warning.condition, "warning");
  assert.match(warning.observation, /above the approved limit/);
  assert.doesNotMatch(warning.observation, /bearing|ram|motor failed/);

  const incident = evidence({
    samples: [sample()],
    incidents: [{ id: "inc-1", status: "open", text: null }],
  });
  assert.equal(incident.condition, "warning");
  assert.match(incident.observation, /does not identify a failing part/);
  assert.match(incident.evidence.map((item) => item.label).join(" "), /Observed incident inc-1/);

  const disconnected = evidence({ fetchMode: "OFFLINE", connection: "offline" });
  assert.equal(disconnected.condition, "disconnected");
  assert.equal(disconnected.claimsCurrent, false);
  assert.match(disconnected.reading, /Last known 6\.5 mm\/s/);
  assert.match(disconnected.sampleAge, /2026-06-15T12:00:00\.000Z/);
  assert.match(disconnected.observation, /Current claims are withheld/);

  const unlisted = evidence({ incidentFeed: "unavailable" });
  assert.equal(unlisted.condition, "normal");
  assert.doesNotMatch(unlisted.observation, /No open incident is on file/);
  assert.match(unlisted.evidence.map((item) => item.label).join(" "), /Incidents unavailable/);

  const unknown = evidence({
    samples: [sample({ value: null, observedAt: parseInstant(null, "source-observed"), approvedLimit: null })],
    operating: { kind: "unknown" },
  });
  assert.equal(unknown.condition, "unknown");
  assert.match(unknown.operating, /unknown/);
  assert.match(unknown.reading, /No measurement/);
});

test("stale data is last known, and a trend needs two timestamped points on the same signal", () => {
  const stale = evidence({
    samples: [sample({
      observedAt: parseInstant("2026-06-15T11:00:00.000Z", "source-observed"),
      value: 9,
      history: [
        { at: parseInstant("2026-06-15T10:00:00.000Z", "source-observed"), value: 4 },
        { at: parseInstant("2026-06-15T11:00:00.000Z", "source-observed"), value: 9 },
      ],
    })],
  });
  assert.equal(stale.claimsCurrent, false);
  assert.match(stale.sampleAge, /Last known sample time 2026-06-15T11:00:00.000Z/);
  assert.match(stale.reading, /Last known 9 mm\/s/);
  assert.match(stale.trend, /Last known points rise from 4 to 9 mm\/s/);
  assert.doesNotMatch(stale.observation, /is currently|failing/);

  const untimed = evidence({
    samples: [sample({
      observedAt: parseInstant(null, "source-observed"),
      history: [],
      approvedLimit: null,
      comparable: false,
    })],
  });
  assert.equal(untimed.condition, "unknown");
  assert.match(untimed.trend, /not substantiated/);
  assert.match(untimed.trend, /Latest measurement is 6\.5 mm\/s/);
  assert.match(untimed.actions[0]?.href ?? "", /^\/machine-twin$/);

  const other = evidence({ selectedSignalId: "A\u001ftemperature" });
  assert.match(other.observation, /not on this asset/);
  assert.match(other.reading, /No value is shown/);
  assert.equal(other.history, null);
});

test("a verified pin maps one part, a schematic pin stays illustrative, and no map highlights the whole asset", () => {
  const signalId = "A\u001fvibration";
  const verified = resolvePin(signalId, [{ signalId, partName: "ram", verified: true, label: "ram" }]);
  assert.deepEqual(verified, { kind: "part", partName: "ram", signalId });
  const schematic = resolvePin(signalId, [{ signalId, partName: "", verified: false, label: "Vibration pickup" }]);
  assert.equal(schematic.kind, "whole");
  if (schematic.kind === "whole") assert.match(schematic.illustrative?.label ?? "", /illustrative/);
  const none = resolvePin(signalId, []);
  assert.deepEqual(none, { kind: "whole", signalId, illustrative: null });
  const plan = planTreatment({
    phase: "inspecting",
    assetId: "A",
    outlineOnly: false,
    pin: none,
    assetIds: ["A", "B"],
  });
  assert.equal(plan.xrayAssetId, "A");
  assert.deepEqual(plan.fadedAssetIds, ["B"]);
  assert.equal(plan.partName, null);
  const weak = planTreatment({ phase: "inspecting", assetId: "A", outlineOnly: true, pin: verified, assetIds: ["A", "B"] });
  assert.equal(weak.xrayAssetId, null);
  assert.equal(weak.outlineAssetId, "A");
  const assigned = materialAssignments({
    slots: [
      { slotId: "a-body", assetId: "A", materialId: "shared-metal" },
      { slotId: "b-body", assetId: "B", materialId: "shared-metal" },
    ],
    plan,
  });
  assert.equal(assigned[0]?.cloned, true);
  assert.equal(assigned[1]?.cloned, true);
  assert.notEqual(assigned[0]?.materialId, assigned[1]?.materialId);
  assert.notEqual(assigned[0]?.materialId, "shared-metal");
});

test("the factory panel does not treat coerced status, a proposed limit, or a clock label as evidence", () => {
  const machine = coercedMachineAsset();
  machine.geometrySpec = {
    primitives: [],
    sensor_pins: [{ signal_name: "vibration", unit: "mm/s", label: "Body pickup", position: [0, 1, 0] }],
    bounding_box: [1, 1, 1],
  };
  machine.signals[0] = {
    ...machine.signals[0],
    history: [{ t: "12:00", value: 6.5 }, { t: "12:05", value: 8 }],
    trend: "rising",
    warnLimit: 7.5,
  };
  const panel = panelFromFactory({
    orgId: "org-a",
    machine,
    fetchMode: "LIVE",
    incidents: [],
    selectedSignalId: null,
    nowMs: NOW,
    generation: "g1",
  });
  assert.ok(panel);
  assert.equal(panel?.condition, "unknown");
  assert.match(panel?.operating ?? "", /unknown/);
  assert.match(panel?.limit ?? "", /No approved limit/);
  assert.match(panel?.trend ?? "", /not substantiated/);
  assert.equal(panel?.history, null);
  assert.equal(panel?.pin.kind, "whole");
  if (panel?.pin.kind === "whole") assert.match(panel.pin.illustrative?.label ?? "", /illustrative/);
  assert.doesNotMatch(`${panel?.observation} ${panel?.reading}`, /healthy|rising|bearing/);
  assert.equal(panel?.actions[0]?.href, "/machine-twin");
  assert.equal(panelFromFactory({
    orgId: "",
    machine,
    fetchMode: "LIVE",
    incidents: [],
    selectedSignalId: null,
    nowMs: NOW,
    generation: "g1",
  }), null);
});

test("the stage clones inspection materials and the floor does not rebuild on selection", () => {
  const stage = readFileSync(join(here, "../../components/spatial/stageScene.ts"), "utf8");
  const floor = readFileSync(join(here, "../../components/spatial/SpatialFloor.tsx"), "utf8");
  const frame = readFileSync(join(here, "../../components/spatial/FactoryPreview.tsx"), "utf8");
  assert.match(stage, /baseMaterial/);
  assert.match(stage, /\.clone\(\)/);
  assert.doesNotMatch(stage, /sharedMaterials\.get\([^)]+\)\.opacity|TextureLoader|GLTFLoader/);
  assert.doesNotMatch(floor, /setInterval|getUserMedia|fetchMachines/);
  assert.match(frame, /if \(!sheetOpen\) return;/);
  assert.equal(frame.match(/addEventListener\("keydown"/g)?.length ?? 0, 1);
  assert.match(frame, /EvidenceInspector/);
  assert.doesNotMatch(frame, /fetchBlastRadius|blastAssetId|twinApi/);
  assert.match(floor, /onUserPoseRef\.current =/);
  assert.match(floor, /id="spatial-floor-stage"/);
  assert.doesNotMatch(floor, /addEventListener\("keydown"/);
  const deps = floor.match(/controller\.dispose\(\);\s*\n\s*\/\/[\s\S]*?\}, \[([^\]]+)\]/);
  assert.ok(deps);
  assert.equal(deps?.[1]?.includes("selectedId"), false);
});

function pointInside(point: [number, number, number], box: ObstacleBox): boolean {
  return point[0] >= box.minX && point[0] <= box.maxX
    && point[1] >= box.minY && point[1] <= box.maxY
    && point[2] >= box.minZ && point[2] <= box.maxZ;
}
