import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  ACCOUNT_REGISTER_PATH,
  HOME_POLL_MS,
  LIVE_CONNECT_PATH,
  LIVE_DISCOVER_PATH,
  ONBOARD_PATH,
  OPS_CONNECTIONS_PATH,
  RETURNING_LINKS,
  acceptDiscovery,
  availableDiscoveries,
  cancelDiscovery,
  cardsFromDiscovery,
  cardsFromWorkspace,
  classicConnectJson,
  classifyWriteError,
  connectBodyJson,
  identifiesSameScope,
  illustrationOffer,
  idleLedger,
  keepsClassicHome,
  leaveRequest,
  navigationWrites,
  nextHomeTask,
  noteOutcome,
  noteReload,
  onboardBody,
  onboardRecovery,
  pressSubmit,
  readConnectIds,
  readDiscovery,
  readOnboardResult,
  readRetry,
  readWorkspace,
  registrationReport,
  remountLedger,
  remountPosts,
  shouldMountHomePreview,
  connectionNote,
  soleChoice,
  sourceKindNote,
  stagingCards,
  submitBlockMessage,
  surfaceCopy,
  unconnectedKeys,
  validateWorkspaceNames,
  workspaceIdentity,
  type SignalWire,
  type StagingInput,
} from "./home.ts";

const here = dirname(fileURLToPath(import.meta.url));
const frontendRoot = join(here, "../../..");

function read(path: string): string {
  return readFileSync(join(frontendRoot, path), "utf8");
}

const sample = (ts: number, fresh: boolean, name = "vibration", unit = "mm/s", value = 6.5): SignalWire => ({
  name, unit, value, fresh, ts,
});

test("an empty workspace has no equipment cards", () => {
  const parsed = readWorkspace({
    lines: [{ id: "line-1", label: "Line A" }],
    sources: [{ id: "sim", name: "Simulator", kind: "simulator" }],
    assets: [],
    chart: [],
    gap: 30,
    rules: [],
    incidents: [],
  });
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.workspace.assets.length, 0);
  assert.deepEqual(cardsFromWorkspace(parsed.workspace), []);
  assert.deepEqual(stagingCards([]), []);
});

test("a workspace payload without an asset list is a failed read, not an empty plant", () => {
  const parsed = readWorkspace({ lines: [], sources: [] });
  assert.equal(parsed.ok, false);
});

test("discovery of two assets keeps source, tag, unit, and does not invent a third", () => {
  const parsed = readDiscovery([
    { key: "FDR-1", label: "Feeder", signals: [{ name: "rate", value: 3, unit: "m/min" }] },
    { key: "CNV-1", label: "Conveyor", signals: [{ name: "speed", value: 1.2, unit: "m/s", address: "10.0.0.8", password: "hidden-secret" }] },
  ]);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.rows.length, 2);
  assert.equal(JSON.stringify(parsed.rows).includes("password"), false);
  assert.equal(JSON.stringify(parsed.rows).includes("10.0.0.8"), false);
  const namedSecret = readDiscovery([
    { key: "BOX", label: "Box", signals: [{ name: "api_key", value: 1, unit: "mm/s" }, { name: "rate", value: 2, unit: "m/min" }] },
  ]);
  assert.equal(namedSecret.ok, true);
  if (namedSecret.ok) {
    assert.deepEqual(namedSecret.rows[0].signals.map((signal) => signal.name), ["rate"]);
  }
  const cards = cardsFromDiscovery(parsed.rows, { id: "sim", name: "Simulator", kind: "simulator" }, true);
  assert.deepEqual(cards.map((card) => card.key), ["FDR-1", "CNV-1"]);
  assert.equal(cards[0].tag, "rate");
  assert.equal(cards[0].unit, "m/min");
  assert.equal(cards[0].sourceName, "Simulator");
  assert.equal(cards[0].phrase, "Ready to connect");
  assert.equal(cards[0].silhouette, "generic");
  assert.equal(cards[1].phrase, "Ready to connect");
  assert.equal(cards.every((card) => card.illustrative), true);
});

test("phrases are used only when the record supports them", () => {
  const base = {
    key: "A",
    label: "Pump",
    sourceId: "sim",
    sourceName: "Simulator",
    connected: false,
    lineChosen: true,
    classSource: "unavailable" as const,
  };
  const ready = stagingCards([{ ...base, signals: [{ name: "vibration", value: 1, unit: "mm/s" }] }]);
  assert.equal(ready[0].phrase, "Ready to connect");
  assert.equal(ready[0].sampleTime, "Sample time is not on this record.");

  const noLine = stagingCards([{ ...base, lineChosen: false, signals: [{ name: "vibration", unit: "mm/s", value: 1 }] }]);
  assert.equal(noLine[0].phrase, null);

  const stale = stagingCards([{
    ...base,
    connected: true,
    id: "asset-1",
    lineId: "line-1",
    signals: [sample(1_781_524_800, false)],
  }]);
  assert.equal(stale[0].phrase, "No recent data");
  assert.equal(stale[0].sampleTime, "2026-06-15T12:00:00.000Z");

  const fresh = stagingCards([{
    ...base,
    connected: true,
    id: "asset-1",
    lineId: "line-1",
    signals: [sample(0, true)],
  }]);
  assert.equal(fresh[0].phrase, null);
  assert.equal(fresh[0].sampleTime, "1970-01-01T00:00:00.000Z");

  const mapped = stagingCards([{
    ...base,
    connected: true,
    id: "asset-1",
    lineId: "",
    opsLifecycle: "needs_mapping",
    signals: [sample(1_781_524_800, false)],
  }]);
  assert.equal(mapped[0].phrase, "Needs mapping");

  const namedPress = stagingCards([{
    ...base,
    label: "Hydraulic press",
    declaredClass: "hydraulic press",
    signals: [],
  }]);
  assert.equal(namedPress[0].silhouette, "generic");
  assert.equal(namedPress[0].silhouetteLabel, "Generic equipment");

  const declared = stagingCards([{
    ...base,
    declaredClass: "feeder",
    classSource: "declared",
    signals: [{ name: "rate", unit: "m/min", value: 1 }],
  }]);
  assert.equal(declared[0].silhouette, "feeder");
  assert.match(declared[0].silhouetteLabel, /feeder/i);
});

test("preview and classic connect bodies are the same JSON", () => {
  const keys = ["CNV-1", "FDR-1"];
  const preview = connectBodyJson("sim", "line-1", keys);
  const classic = classicConnectJson("sim", "line-1", keys);
  assert.equal(preview, classic);
  assert.equal(preview, JSON.stringify({ source: "sim", line: "line-1", keys }));
  const page = read("src/app/page.tsx");
  assert.match(page, /JSON\.stringify\(\{source,line,keys\}\)/);
  assert.equal(LIVE_CONNECT_PATH, "/v1/enterprise/live/connect");
});

test("workspace setup keeps the three names, the industry switch, and the language", () => {
  assert.equal(validateWorkspaceNames(" ", "Site", "Line"), "Enter all three names.");
  assert.equal(validateWorkspaceNames("Org", "Site", "x".repeat(121)), "Use 120 characters or fewer.");
  assert.equal(validateWorkspaceNames("Org", "Site", "Line"), null);
  assert.deepEqual(onboardBody({ org: " Acme ", site: "Plant", line: "Line 1", it: false, language: "en-IN" }), {
    organisation: { name: "Acme", industry: "manufacturing", default_language: "en-IN" },
    factory: { name: "Plant", lines: ["Line 1"] },
  });
  assert.equal(onboardBody({ org: "Acme", site: "Env", line: "Cluster", it: true, language: "ta-IN" }).organisation.industry, "it");
  assert.equal(ONBOARD_PATH, "/v1/enterprise/orgs/onboard");
  assert.equal(readOnboardResult({ org_id: "org-1", assets: ["not-used"] })?.orgId, "org-1");
  assert.equal(readOnboardResult({}), null);
});

test("navigation does not create an organisation, and an empty plant does not skip the line", () => {
  assert.deepEqual(navigationWrites(), []);
  const empty = nextHomeTask({
    hasOrganisation: true,
    explicitNew: false,
    canConnect: true,
    lines: [{ id: "line-1" }, { id: "line-2" }],
    sources: [{ id: "sim" }],
    assetCount: 0,
    forceConnect: false,
    lineChosen: false,
    sourceChosen: false,
    discoveryCount: 0,
    selectedCount: 0,
  });
  assert.equal(empty.id, "choose-line");
  assert.deepEqual(empty.writes, []);
  assert.notEqual(empty.id, "create-workspace");
  const setup = nextHomeTask({
    hasOrganisation: false,
    explicitNew: false,
    canConnect: true,
    lines: [],
    sources: [],
    assetCount: 0,
    forceConnect: false,
    lineChosen: false,
    sourceChosen: false,
    discoveryCount: 0,
    selectedCount: 0,
  });
  assert.equal(setup.id, "create-workspace");
  assert.deepEqual(setup.writes, []);
  const returning = nextHomeTask({
    hasOrganisation: true,
    explicitNew: false,
    canConnect: true,
    lines: [{ id: "line-1" }],
    sources: [{ id: "sim" }],
    assetCount: 2,
    forceConnect: false,
    lineChosen: true,
    sourceChosen: true,
    discoveryCount: 0,
    selectedCount: 0,
  });
  assert.equal(returning.id, "returning");
  assert.deepEqual(RETURNING_LINKS.map((link) => link.href), ["/?view=rules", "/?view=incidents", "/handover", "/overview"]);
});

test("a second click, a remount, and an unknown result do not post again", () => {
  const fingerprint = connectBodyJson("sim", "line-1", ["FDR-1"]);
  const first = pressSubmit(idleLedger(), fingerprint);
  assert.equal(first.post, true);
  const second = pressSubmit(first.ledger, fingerprint);
  assert.equal(second.post, false);
  assert.equal(second.reason, "already-sending");
  assert.equal(submitBlockMessage(second.reason), "That request is already sending.");
  assert.equal(remountPosts(), false);
  assert.deepEqual(remountLedger(), idleLedger());
  const unknown = noteOutcome(first.ledger, "unknown", first.ledger.token);
  assert.equal(pressSubmit(unknown, fingerprint).post, false);
  assert.equal(pressSubmit(unknown, fingerprint).reason, "reload-first");
  const reloaded = noteReload(unknown);
  assert.equal(pressSubmit(reloaded, fingerprint).post, true);
  const failed = noteOutcome(first.ledger, "failed", first.ledger.token);
  assert.equal(pressSubmit(failed, fingerprint).reason, "send");
  const sent = noteOutcome(first.ledger, "succeeded", first.ledger.token);
  assert.equal(pressSubmit(sent, fingerprint).reason, "already-sent");
  assert.equal(classifyWriteError(new TypeError("Failed to fetch")), "unknown");
  assert.equal(classifyWriteError(Object.assign(new Error("aborted"), { name: "AbortError" })), "unknown");
  assert.equal(classifyWriteError(new Error("Line or cluster unavailable.")), "failed");
  assert.deepEqual(readRetry(), { post: false, reload: true });
});

test("leaving or cancelling drops a late result, and a stale discovery does not confirm", () => {
  const sent = pressSubmit(idleLedger(), "body");
  const left = leaveRequest(sent.ledger);
  assert.equal(left.phase, "left");
  assert.equal(noteOutcome(left, "succeeded", sent.ledger.token).phase, "left");
  assert.equal(acceptDiscovery({ ticket: 2, current: 2, source: "sim", expectedSource: "sim" }), true);
  assert.equal(acceptDiscovery({ ticket: 2, current: 3, source: "sim", expectedSource: "sim" }), false);
  assert.equal(acceptDiscovery({ ticket: 2, current: 2, source: "sim", expectedSource: "host" }), false);
  assert.equal(cancelDiscovery(2), 3);
  const found = [{ key: "FDR-1" }, { key: "OLD" }];
  const open = availableDiscoveries(found, [{ key: "OLD", source: "sim" }, { key: "FDR-1", source: "other" }], "sim");
  assert.deepEqual(open.map((row) => row.key), ["FDR-1"]);
});

test("landing uses a returned id only when that source lists it", () => {
  const report = registrationReport({
    requestedKeys: ["FDR-1", "CNV-1"],
    returnedIds: ["asset-1", "asset-2"],
    source: "sim",
    assets: [
      { id: "asset-1", key: "FDR-1", source: "sim", label: "Feeder" },
      { id: "asset-9", key: "CNV-1", source: "sim", label: "Other conveyor" },
    ],
  });
  assert.equal(report.landId, "asset-1");
  assert.deepEqual(report.connectedKeys, ["FDR-1"]);
  assert.deepEqual(report.missingKeys, ["CNV-1"]);
  assert.match(report.explain, /Feeder/);
  assert.match(report.explain, /CNV-1/);

  const missing = registrationReport({
    requestedKeys: ["FDR-1"],
    returnedIds: ["asset-1"],
    source: "sim",
    assets: [],
  });
  assert.equal(missing.landId, null);
  assert.match(missing.explain, /does not list/);
  assert.equal(cardsFromWorkspace({ lines: [], sources: [], assets: [] }).length, 0);

  const otherSource = registrationReport({
    requestedKeys: ["FDR-1"],
    returnedIds: ["asset-1"],
    source: "sim",
    assets: [{ id: "asset-1", key: "FDR-1", source: "host", label: "Host" }],
  });
  assert.equal(otherSource.landId, null);
  assert.match(otherSource.explain, /different source/);
  assert.equal(identifiesSameScope("org-1", "org-1"), false);
  assert.equal(unconnectedKeys(["FDR-1", "CNV-1"], [{ key: "FDR-1", source: "sim" }], "sim").join(), "CNV-1");
});

test("an unknown organisation result is reloaded before another submit", () => {
  const before = ["org-old"];
  assert.deepEqual(onboardRecovery(before, [{ id: "org-old", name: "Acme" }], "Acme"), { action: "retry" });
  assert.deepEqual(onboardRecovery(before, [{ id: "org-old", name: "Acme" }, { id: "org-new", name: "Acme" }], "Acme"), {
    action: "select",
    orgId: "org-new",
  });
  const ambiguous = onboardRecovery(before, [{ id: "org-a", name: "Other" }, { id: "org-b", name: "Else" }], "Acme");
  assert.equal(ambiguous.action, "ambiguous");
  assert.equal(readConnectIds(["asset-1"]).state, "ids");
  assert.equal(readConnectIds([]).state, "unknown");
  assert.equal(readConnectIds({ id: "asset-1" }).state, "unknown");
});

test("illustration is explicit, optional, and separate from monitoring", () => {
  const shown = illustrationOffer({ canWriteTwins: true, assetId: "asset-1", connected: true });
  assert.equal(shown.show, true);
  assert.equal(shown.monitoring, false);
  assert.equal(shown.connects, false);
  assert.equal(illustrationOffer({ canWriteTwins: false, assetId: "asset-1", connected: true }).show, false);
  assert.equal(illustrationOffer({ canWriteTwins: true, assetId: null, connected: false }).show, false);
});

test("operations, organisation, and account writes stay on their own surfaces", () => {
  const ops = surfaceCopy("ops-onboard");
  assert.equal(ops.sourceLabel, "Operations");
  assert.equal(ops.connectSimulator, false);
  assert.deepEqual(ops.writes, []);
  assert.match(ops.note, /does not connect a simulator/);
  const connections = surfaceCopy("ops-connections");
  assert.equal(connections.sourceLabel, "Operations");
  assert.equal(connections.connectSimulator, false);
  const organisation = surfaceCopy("organisation");
  assert.match(organisation.note, /does not create an organisation/);
  assert.match(surfaceCopy("integrations").note, /does not register a gateway/);
  assert.equal(ACCOUNT_REGISTER_PATH, "/api/auth/register");
  assert.equal(OPS_CONNECTIONS_PATH, "/v1/ops/connections");
  assert.equal(LIVE_DISCOVER_PATH, "/v1/enterprise/live/discover/");
  assert.notEqual(ACCOUNT_REGISTER_PATH, ONBOARD_PATH);
  assert.notEqual(ONBOARD_PATH, OPS_CONNECTIONS_PATH);
  assert.notEqual(OPS_CONNECTIONS_PATH, LIVE_CONNECT_PATH);
});

test("the home flag is off by default and does not cover the factory or other ops pages", () => {
  assert.equal(shouldMountHomePreview("/", "classic"), false);
  assert.equal(shouldMountHomePreview("/", "preview"), true);
  assert.equal(shouldMountHomePreview("/factory", "preview"), false);
  assert.equal(shouldMountHomePreview("/ops", "preview"), false);
  assert.equal(shouldMountHomePreview("/ops/machines", "preview"), false);
  assert.equal(shouldMountHomePreview("/organisation", "preview"), true);
  assert.equal(shouldMountHomePreview("/integrations", "preview"), true);
  assert.equal(shouldMountHomePreview("/ops/onboard", "preview"), true);
  assert.equal(shouldMountHomePreview("/ops/onboard/conn-1", "preview"), true);
  assert.equal(shouldMountHomePreview("/ops/connections", "preview"), true);
  assert.equal(shouldMountHomePreview("/ops/connections/conn-1", "preview"), true);
  assert.equal(keepsClassicHome("rules"), true);
  assert.equal(keepsClassicHome("draft"), true);
  assert.equal(keepsClassicHome("incidents"), true);
  assert.equal(keepsClassicHome("members"), true);
  assert.equal(keepsClassicHome(""), false);
  assert.equal(keepsClassicHome("connect"), false);
  assert.equal(soleChoice(["only"], ""), "only");
  assert.equal(soleChoice(["a", "b"], ""), "");
  assert.equal(soleChoice(["a", "b"], "b"), "b");
  assert.match(sourceKindNote("simulator", true, true), /No physical equipment is connected/);
  assert.match(connectionNote({ lineCount: 2, sourceCount: 2, lineChosen: false, sourceChosen: false, kind: null }), /Pick one line/);
  assert.equal(connectionNote({ lineCount: 2, sourceCount: 2, lineChosen: false, sourceChosen: false, kind: null }).includes("Add a line"), false);
  assert.match(connectionNote({ lineCount: 1, sourceCount: 2, lineChosen: true, sourceChosen: false, kind: null }), /Pick one registered source/);
  assert.match(connectionNote({ lineCount: 0, sourceCount: 1, lineChosen: false, sourceChosen: false, kind: null }), /Add a line/);
  assert.equal(workspaceIdentity({ name: null, industry: null }).name, "No workspace yet");
  assert.equal(workspaceIdentity({ name: "Acme", industry: "it" }).industryLabel, "IT infrastructure");
  assert.equal(workspaceIdentity({ name: "Acme", industry: "automotive" }).industryLabel, "Manufacturing");
  assert.match(workspaceIdentity({ name: "Pump", industry: null }).industryLabel, /not on this session/);
});

test("private addresses are hidden and a blank discovery list is not an error", () => {
  assert.equal(stagingCards([{
    key: "k",
    label: "http://10.1.2.3/plc",
    sourceId: "sim",
    sourceName: "http://example.test/secret",
    signals: [{ name: "vibration", unit: "mm/s", value: 6.5 }],
    connected: false,
    lineChosen: true,
  } as StagingInput])[0].label, "Address hidden");
  const empty = readDiscovery([]);
  assert.equal(empty.ok, true);
  if (empty.ok) assert.equal(empty.rows.length, 0);
  assert.equal(readDiscovery({ assets: [] }).ok, false);
});

test("the preview chunk is not on the classic path and it does not post from an effect", () => {
  const page = read("src/app/page.tsx");
  const slot = read("src/components/spatial/SpatialHomeSlot.tsx");
  const preview = read("src/components/spatial/HomePreview.tsx");
  const frame = read("src/components/spatial/ConnectionFrame.tsx");
  const gate = read("src/components/spatial/SpatialSurfaceGate.tsx");
  const sync = read("src/lib/spatial/useHomePreview.tsx");
  assert.match(page, /function Setup/);
  assert.match(page, /function Connect/);
  assert.match(page, /function Operations/);
  assert.doesNotMatch(page, /from "@\/components\/spatial\/HomePreview"/);
  assert.match(page, /keepsClassicHome/);
  const enabledAt = slot.indexOf("if (!enabled)");
  const importAt = slot.indexOf('import("./HomePreview")');
  assert.ok(enabledAt >= 0 && importAt > enabledAt);
  const effects = preview.slice(preview.indexOf("// spatial-effects-start"), preview.indexOf("// spatial-effects-end"));
  assert.doesNotMatch(effects, /LIVE_CONNECT_PATH|LIVE_DISCOVER_PATH|onboardOrg|getUserMedia|TwinSynthesizer|\/api\/auth/);
  assert.match(effects, /HOME_POLL_MS/);
  assert.equal(preview.split("HOME_POLL_MS").length - 1, 2);
  assert.match(preview, /async function submitConnect/);
  assert.match(preview, /async function submitDiscover/);
  assert.match(preview, /async function submitSetup/);
  assert.doesNotMatch(preview, /setInterval|getUserMedia|archetype|classSource:\s*"declared"|\/v1\/ops|\/api\/auth/);
  assert.match(preview, /cardsFromWorkspace\(data\)/);
  assert.doesNotMatch(frame, /fetch\(|enterpriseFetch|onboardOrg|createOpsConnection|getUserMedia|setInterval/);
  assert.doesNotMatch(gate, /fetch\(|enterpriseFetch|onboardOrg|createOpsConnection/);
  assert.doesNotMatch(sync, /fetch\(|addEventListener|setInterval|getUserMedia/);
  assert.equal(HOME_POLL_MS, 2500);
  const onboard = read("src/app/ops/onboard/page.tsx");
  assert.equal(onboard.match(/<ConnectionWizard/g)?.length, 1);
  assert.match(read("src/app/ops/connections/page.tsx"), /SpatialSurfaceGate/);
  assert.match(read("src/app/organisation/page.tsx"), /surface="organisation"/);
  assert.match(read("src/app/integrations/page.tsx"), /surface="integrations"/);
});
