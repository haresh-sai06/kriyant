import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { readEvidenceTime } from "./preview.ts";
import {
  applyContainsLine,
  cameraDecision,
  cameraOffset,
  censusCopy,
  AMBER_MEANING,
  demoNote,
  emptyPlantCopy,
  emptyPlantHref,
  placementCaption,
  fetchFailureCopy,
  floorCensus,
  floorMarker,
  floorOrder,
  latestEvidenceRaw,
  priorityLead,
  layoutFloor,
  lineHeading,
  placeLabels,
  poseForBounds,
  readSelectionId,
  revalidateSelection,
  selectionHistory,
  selectionStep,
  signalFromFactoryFields,
  writeSelectionId,
  type FloorAssetInput,
  type FloorEdgeInput,
} from "./floor.ts";

const here = dirname(fileURLToPath(import.meta.url));

function asset(id: string, extra: Partial<FloorAssetInput> = {}): FloorAssetInput {
  return {
    id,
    code: id.toUpperCase(),
    name: id,
    lineId: "line-a",
    lineLabel: "Line A",
    verified: null,
    signal: "unknown",
    warning: false,
    openIncidentIds: [],
    ...extra,
  };
}

function edge(source: string, target: string, relation = "feeds", id = `${source}-${target}`): FloorEdgeInput {
  return { id, source, target, relation };
}

function chain(count: number, line = "Line A"): { assets: FloorAssetInput[]; edges: FloorEdgeInput[] } {
  const assets = Array.from({ length: count }, (_, index) =>
    asset(`a${String(index).padStart(3, "0")}`, { lineId: line, lineLabel: line }),
  );
  const edges = assets.slice(0, -1).map((item, index) => edge(item.id, assets[index + 1]?.id ?? item.id));
  return { assets, edges };
}

test("verified coordinates are kept and unverified linked assets get a stable illustrative line", () => {
  const assets = [
    asset("press", { verified: { x: 12, z: -4 } }),
    asset("robot"),
    asset("conveyor"),
  ];
  const edges = [edge("press", "robot"), edge("robot", "conveyor")];
  const first = layoutFloor(assets, edges);
  const second = layoutFloor(assets, edges);
  assert.deepEqual(second, first);
  const press = first.placed.find((item) => item.id === "press");
  assert.equal(press?.placement, "verified");
  assert.equal(press?.x, 12);
  assert.equal(press?.z, -4);
  const robot = first.placed.find((item) => item.id === "robot");
  const conveyor = first.placed.find((item) => item.id === "conveyor");
  assert.equal(robot?.placement, "illustrative");
  assert.equal(conveyor?.placement, "illustrative");
  assert.ok((robot?.x ?? 0) < (conveyor?.x ?? 0));
  assert.equal(first.links.length, 2);
  assert.equal(first.illustrative, true);
  assert.equal(first.unplaced.length, 0);
});

test("disconnected assets stay unplaced and unrelated edges do not become flow lines", () => {
  const assets = [asset("a"), asset("b"), asset("c"), asset("loose")];
  const edges = [edge("a", "b", "feeds"), edge("b", "c", "contains"), edge("a", "loose", "requires_part")];
  const layout = layoutFloor(assets, edges);
  assert.deepEqual(layout.placed.map((item) => item.id), ["a", "b"]);
  assert.deepEqual(
    layout.unplaced.map((item) => item.id).sort(),
    ["c", "loose"],
  );
  assert.deepEqual(layout.links.map((link) => `${link.source}>${link.target}`), ["a>b"]);
  assert.equal(layout.links.some((link) => link.relation !== "feeds"), false);
});

test("a contains edge names a line without drawing a conveyor", () => {
  const named = applyContainsLine(
    [asset("feeder", { lineId: null, lineLabel: null }), asset("press", { lineId: null, lineLabel: null })],
    [edge("line-1", "feeder", "contains"), edge("line-1", "press", "contains"), edge("feeder", "press", "feeds")],
    [{ id: "line-1", label: "EV Chassis", kind: "process" }],
  );
  assert.equal(named[0]?.lineLabel, "EV Chassis");
  assert.equal(named[1]?.lineLabel, "EV Chassis");
  const layout = layoutFloor(named, [edge("line-1", "feeder", "contains"), edge("line-1", "press", "contains"), edge("feeder", "press", "feeds")]);
  assert.equal(layout.links.length, 1);
  assert.equal(layout.links[0]?.relation, "feeds");
  assert.equal(lineHeading(named), "EV Chassis");
});

test("cycles and parallel branches stay finite and ordered", () => {
  const cycle = layoutFloor(
    [asset("c"), asset("a"), asset("b")],
    [edge("a", "b"), edge("b", "c"), edge("c", "a")],
  );
  assert.equal(cycle.placed.length, 3);
  assert.equal(cycle.unplaced.length, 0);
  assert.equal(cycle.links.length, 3);
  assert.equal(new Set(cycle.placed.map((item) => item.depth)).size, 1);
  assert.deepEqual(
    cycle.placed.map((item) => item.lane),
    [0, 1, 2].slice(0, cycle.placed.length),
  );
  for (const item of cycle.placed) {
    assert.equal(Number.isFinite(item.x), true);
    assert.equal(Number.isFinite(item.z), true);
    assert.equal(item.cycle, true);
  }

  const parallel = layoutFloor(
    [asset("a"), asset("b"), asset("c"), asset("d")],
    [edge("a", "b"), edge("a", "c"), edge("b", "d"), edge("c", "d")],
  );
  const byId = new Map(parallel.placed.map((item) => [item.id, item]));
  assert.equal(byId.get("b")?.depth, byId.get("c")?.depth);
  assert.notEqual(byId.get("b")?.lane, byId.get("c")?.lane);
  assert.ok((byId.get("a")?.depth ?? 0) < (byId.get("d")?.depth ?? 0));
  assert.equal(parallel.links.length, 4);
});

test("one, four, twenty-five, and one hundred assets stay stable", () => {
  for (const count of [1, 4, 25, 100]) {
    const { assets, edges } = chain(count);
    const layout = count === 1 ? layoutFloor(assets, []) : layoutFloor(assets, edges);
    const again = count === 1 ? layoutFloor(assets, []) : layoutFloor(assets, edges);
    assert.deepEqual(again, layout);
    if (count === 1) {
      assert.equal(layout.placed.length, 0);
      assert.equal(layout.unplaced.length, 1);
      assert.equal(layout.links.length, 0);
      assert.equal(layout.bounds, null);
      continue;
    }
    assert.equal(layout.placed.length, count);
    assert.equal(layout.unplaced.length, 0);
    assert.equal(layout.links.length, count - 1);
    const xs = layout.placed.map((item) => item.x);
    assert.equal(new Set(xs).size, count);
    for (const item of layout.placed) {
      assert.equal(Number.isFinite(item.x), true);
      assert.equal(Number.isFinite(item.z), true);
    }
  }
});

test("a non-finite survey coordinate is not treated as a plant position", () => {
  const layout = layoutFloor([asset("solo", { verified: { x: Number.NaN, z: 1 } })], []);
  assert.equal(layout.placed.length, 0);
  assert.equal(layout.unplaced.length, 1);
});

test("camera fits on first ready entry or explicit Fit, not on a later telemetry pass", () => {
  let fitted: string | null = null;
  const waiting = cameraDecision({ scopeKey: "org-a", fittedScope: fitted, explicitFit: false, ready: false });
  assert.equal(waiting.fit, false);
  fitted = waiting.fittedScope;
  const entry = cameraDecision({ scopeKey: "org-a", fittedScope: fitted, explicitFit: false, ready: true });
  assert.equal(entry.fit, true);
  fitted = entry.fittedScope;
  const telemetry = cameraDecision({ scopeKey: "org-a", fittedScope: fitted, explicitFit: false, ready: true });
  assert.equal(telemetry.fit, false);
  assert.equal(telemetry.fittedScope, "org-a");
  const explicit = cameraDecision({ scopeKey: "org-a", fittedScope: fitted, explicitFit: true, ready: true });
  assert.equal(explicit.fit, true);
  const nextOrg = cameraDecision({ scopeKey: "org-b", fittedScope: explicit.fittedScope, explicitFit: false, ready: true });
  assert.equal(nextOrg.fit, true);
  const pose = poseForBounds({ minX: 0, maxX: 48, minZ: 0, maxZ: 8 });
  const again = poseForBounds({ minX: 0, maxX: 48, minZ: 0, maxZ: 8 });
  assert.deepEqual(again, pose);
  assert.equal(Number.isFinite(pose.distance), true);
  assert.deepEqual(poseForBounds(null).target, [0, 1.2, 0]);
});

test("selection history does not write a frame for telemetry, popstate, or an unchanged id", () => {
  assert.equal(selectionHistory("user", null, "a"), "push");
  assert.equal(selectionHistory("user", "a", "b"), "push");
  assert.equal(selectionHistory("user", "a", "a"), "none");
  assert.equal(selectionHistory("telemetry", "a", "a"), "none");
  assert.equal(selectionHistory("telemetry", "a", "b"), "none");
  assert.equal(selectionHistory("popstate", "a", "b"), "none");
  assert.equal(selectionHistory("revalidate", "gone", null), "replace");
  assert.equal(selectionHistory("scope", "a", null), "replace");
});

test("selection round-trips in the query and a missing id returns to the line", () => {
  const search = writeSelectionId("?spatial=1&view=split", "asset/1");
  assert.equal(readSelectionId(search), "asset/1");
  assert.match(search, /spatial=1/);
  assert.match(search, /view=split/);
  assert.equal(readSelectionId(writeSelectionId(search, null)), null);
  assert.equal(readSelectionId(""), null);
  assert.equal(readSelectionId("?asset="), null);

  const kept = revalidateSelection({ requestedId: "a", knownIds: ["a", "b"], scopeReady: true });
  assert.deepEqual(kept, { id: "a", write: "none", reason: "kept" });
  const missing = revalidateSelection({ requestedId: "gone", knownIds: ["a"], scopeReady: true });
  assert.deepEqual(missing, { id: null, write: "replace", reason: "missing" });
  const line = revalidateSelection({ requestedId: null, knownIds: ["a"], scopeReady: true });
  assert.deepEqual(line, { id: null, write: "none", reason: "line" });
  const loading = revalidateSelection({ requestedId: "a", knownIds: [], scopeReady: false });
  assert.equal(loading.reason, "loading");
  assert.equal(loading.id, "a");
});

test("keyboard and pointer share one ordered id", () => {
  const { assets, edges } = chain(4);
  const order = floorOrder(layoutFloor(assets, edges));
  assert.equal(selectionStep(order, null, "next"), order[0]);
  assert.equal(selectionStep(order, order[0] ?? null, "next"), order[1]);
  assert.equal(selectionStep(order, order[0] ?? null, "prev"), order[order.length - 1]);
  assert.equal(selectionStep(order, "missing", "next"), order[0]);
  assert.equal(selectionStep([], "a", "next"), null);
});

test("label collision keeps the selected and urgent labels and still returns every id", () => {
  const boxes = [
    { id: "hidden", x: 0, y: 0, width: 80, height: 28, selected: false, urgent: false },
    { id: "urgent", x: 10, y: 4, width: 80, height: 28, selected: false, urgent: true },
    { id: "selected", x: 4, y: 2, width: 80, height: 28, selected: true, urgent: false },
    { id: "clear", x: 200, y: 0, width: 80, height: 28, selected: false, urgent: false },
  ];
  const placed = placeLabels(boxes);
  assert.deepEqual(
    placed.map((item) => item.id),
    boxes.map((item) => item.id),
  );
  const visible = new Set(placed.filter((item) => item.visible).map((item) => item.id));
  assert.equal(visible.has("selected"), true);
  assert.equal(visible.has("urgent"), false);
  assert.equal(visible.has("hidden"), false);
  assert.equal(visible.has("clear"), true);
});

test("markers and counts come from the payload, and missing data is not a healthy machine", () => {
  assert.equal(floorMarker({ openIncident: true, warning: true, signal: "present" }), "incident");
  assert.equal(floorMarker({ openIncident: false, warning: true, signal: "present" }), "warning");
  assert.equal(floorMarker({ openIncident: false, warning: false, signal: "absent" }), "no-signal");
  assert.equal(floorMarker({ openIncident: false, warning: false, signal: "unknown" }), "no-signal");
  assert.equal(floorMarker({ openIncident: false, warning: false, signal: "present" }), "healthy");

  assert.equal(signalFromFactoryFields({ status: "healthy", lastSeen: "Synced", signals: [] }), "absent");
  assert.equal(
    signalFromFactoryFields({
      status: "healthy",
      lastSeen: "Synced",
      signals: [{ value: 6.5, historyLength: 0 }],
    }),
    "unknown",
  );
  assert.equal(signalFromFactoryFields({ status: "offline", lastSeen: "2026-06-15T12:00:00.000Z", signals: [{ value: 1, historyLength: 2 }] }), "absent");
  assert.equal(
    signalFromFactoryFields({
      status: "warning",
      lastSeen: "2026-06-15T12:00:00.000Z",
      signals: [{ value: 1, historyLength: 2 }],
    }),
    "present",
  );

  const loading = floorCensus({ assets: [{ signal: "unknown" }], incidents: "loading" });
  const refused = floorCensus({ assets: [{ signal: "absent" }, { signal: "present" }], incidents: "unavailable" });
  const counted = floorCensus({
    assets: [{ signal: "present" }, { signal: "unknown" }],
    assetIds: ["m1"],
    incidents: [
      { id: "i1", assetId: "m1", status: "open" },
      { id: "i2", assetId: "m1", status: "acknowledged" },
      { id: "i3", assetId: "m1", status: "resolved" },
      { id: "i4", assetId: "other", status: "open" },
    ],
  });
  assert.equal(loading.activeIncidents, "loading");
  assert.equal(refused.activeIncidents, "unavailable");
  assert.equal(refused.unavailable, 1);
  assert.equal(counted.activeIncidents, 2);
  assert.notEqual(censusCopy(loading), censusCopy(counted));
  assert.match(censusCopy(counted), /2 active incidents/);
  assert.match(censusCopy(loading), /Incidents loading/);
  assert.doesNotMatch(censusCopy(counted), /running/);
});

test("empty, refused, and demo copy stay specific", () => {
  assert.equal(emptyPlantHref("org-1"), "/?view=connect");
  assert.equal(emptyPlantHref(""), "/?view=new");
  assert.equal(emptyPlantCopy("org-1").href, "/?view=connect");
  assert.match(emptyPlantCopy("").detail, /Nothing was invented/);
  assert.match(placementCaption(layoutFloor([asset("solo")], [])), /No production geometry/);
  assert.equal(demoNote(true), "Simulation");
  assert.equal(demoNote(false), null);
  assert.equal(lineHeading([]), "No line");
  assert.equal(lineHeading([asset("a", { lineLabel: "Line A" })]), "Line A");
  assert.equal(lineHeading([asset("a", { lineLabel: "Line A" }), asset("b", { lineLabel: "Line B" })]), "All lines");
  assert.equal(fetchFailureCopy("HTTP 403").title, "Factory fetch was refused");
  assert.match(fetchFailureCopy(null).detail, /No machines were added/);
  assert.equal(latestEvidenceRaw(["Synced", "2026-06-15T12:00:00.000Z", "2026-06-15T12:05:00.000Z"]), "2026-06-15T12:05:00.000Z");
  assert.equal(latestEvidenceRaw(["Awaiting telemetry"]), null);

  const samples = [
    null,
    "",
    "Synced",
    "Awaiting telemetry",
    "2026-06-15",
    "2026-06-15T12:00:00.000Z",
    "2026-06-15T12:05:00.000Z",
    "0000000000",
    "1718452800000",
    "2026-13-01T00:00:00Z",
    "0",
  ];
  for (const raw of samples) {
    const shown = readEvidenceTime(raw).state === "shown";
    const signal = signalFromFactoryFields({
      status: "healthy",
      lastSeen: raw ?? "",
      signals: [{ value: 1, historyLength: 1 }],
    });
    assert.equal(signal === "present", shown, `evidence parity for ${String(raw)}`);
  }
  const dated = samples.filter((raw): raw is string => typeof raw === "string");
  let oracle: { raw: string; ms: number } | null = null;
  for (const raw of dated) {
    const reading = readEvidenceTime(raw);
    if (reading.state !== "shown") continue;
    if (!oracle || reading.epochMs > oracle.ms) oracle = { raw, ms: reading.epochMs };
  }
  assert.equal(latestEvidenceRaw(dated), oracle?.raw ?? null);
});

test("the camera eye is derived once and yaw 0 pitch 0 sits on +z", () => {
  const level = cameraOffset({ target: [0, 1.2, 0], yaw: 0, pitch: 0, distance: 10 });
  assert.ok(Math.abs(level.x) < 1e-9);
  assert.ok(Math.abs(level.y - 1.2) < 1e-9);
  assert.ok(Math.abs(level.z - 10) < 1e-9);
  const pose = poseForBounds({ minX: 0, maxX: 10, minZ: 0, maxZ: 4 });
  const eye = cameraOffset(pose);
  assert.ok(eye.x > pose.target[0]);
  assert.ok(eye.y > pose.target[1]);
  assert.ok(eye.z > pose.target[2]);
  assert.equal(pose.distance > 14, true);
});

test("the preview page does not treat factory positions as a survey and does not mount a second floor fetch", () => {
  const page = readFileSync(join(here, "../../app/factory/page.tsx"), "utf8");
  const canvas = readFileSync(join(here, "../../components/twins/Factory3DCanvas.tsx"), "utf8");
  const preview = readFileSync(join(here, "../../components/spatial/FactoryPreview.tsx"), "utf8");
  const floor = readFileSync(join(here, "../../components/spatial/SpatialFloor.tsx"), "utf8");
  assert.match(canvas, /interface Factory3DCanvasProps/);
  assert.match(canvas, /selectedId: string/);
  assert.match(canvas, /onSelect: \(id: string\) => void/);
  assert.match(page, /verified: null/);
  assert.match(page, /SpatialPreviewSlot/);
  assert.doesNotMatch(page, /from "@\/components\/spatial\/FactoryPreview"/);
  assert.doesNotMatch(preview, /fetchMachines|fetchKnowledgeGraph|fetchIncidents|setInterval|getUserMedia/);
  assert.match(floor, /cameraDecision/);
  assert.doesNotMatch(floor, /setInterval|getUserMedia|fetchMachines/);
  assert.match(preview, /Floor/);
  assert.match(preview, /List/);
  assert.match(preview, /Dependencies/);
  assert.match(floor, /styles\.priority/);
  assert.match(floor, /attentionFeed/);
});

test("the narrow-screen lead names a small warning ahead of a large healthy model", () => {
  const bias = priorityLead({
    feed: "ready",
    assets: [
      { id: "press", name: "Hydraulic press", code: "PRS-1", warning: false, openIncident: false, span: 24 },
      { id: "feeder", name: "Feeder", code: "FDR-1", warning: true, openIncident: false, span: 3 },
    ],
  });
  assert.equal(bias.state, "one");
  assert.equal(bias.primary?.id, "feeder");
  assert.equal(bias.primary?.reason, "warning");
  assert.match(bias.text, /Feeder needs attention/);
  assert.match(bias.text, /not chosen because it is large/);
  assert.doesNotMatch(bias.text, /Hydraulic press/);

  const swapped = priorityLead({
    feed: "ready",
    assets: [
      { id: "press", name: "Hydraulic press", code: "PRS-1", warning: false, openIncident: false, span: 1 },
      { id: "feeder", name: "Feeder", code: "FDR-1", warning: true, openIncident: false, span: 40 },
    ],
  });
  assert.equal(swapped.primary?.id, "feeder");
  assert.equal(swapped.primary?.span, 40);

  const incidentWins = priorityLead({
    feed: "ready",
    assets: [
      { id: "z-small", name: "Small crate", code: "AX2", warning: true, openIncident: false, span: 1 },
      { id: "a-large", name: "Large frame", code: "CNV-1", warning: false, openIncident: true, span: 30 },
    ],
  });
  assert.equal(incidentWins.state, "several");
  assert.equal(incidentWins.primary?.id, "a-large");
  assert.equal(incidentWins.primary?.reason, "incident");
  assert.deepEqual(incidentWins.alternatives.map((item) => item.id), ["z-small"]);
  assert.match(incidentWins.text, /Size is not the order/);

  assert.equal(priorityLead({ feed: "loading", assets: [{ id: "feeder", name: "Feeder", code: "FDR-1", warning: true, openIncident: false }] }).state, "loading");
  assert.match(priorityLead({ feed: "unavailable", assets: [] }).text, /unavailable/);
  assert.match(priorityLead({ feed: "ready", assets: [] }).text, /largest model is not a request/);
  assert.match(AMBER_MEANING, /Amber is the warning mark/);
  assert.match(AMBER_MEANING, /not a running motor/);
});
