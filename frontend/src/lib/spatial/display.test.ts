import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import {
  NOW_ISO,
  NOW_MS,
  NOW_UNIX,
  OPS_LINE,
  OPS_M12,
  ORG_A,
  ORG_B,
  STUDIO_ACCOUNT,
  TWIN_M12_A,
  coercedMachineAsset,
  eligibleAsset,
  eligibleDossier,
  enterpriseScope,
  healthyStoppedAsset,
  incompatibleDossier,
  liveInput,
  liveWorkspaceA,
  liveWorkspaceB,
  operationsScope,
  opsInput,
  otherLineAsset,
  revisionAsset,
  staleIncidentAsset,
  studioInput,
  studioScope,
  twinInput,
  unitMismatchAsset,
  untimedOpsAsset,
  emptySignalsAsset,
  LIVE_M12_A,
  LIVE_M12_B,
} from "./fixtures.ts";
import {
  NATIVE_ACTIONS,
  OPS_M12_ASSET_ID,
  REFRESH,
  SPATIAL_POLLING,
  STUDIO_M12_MACHINE_ID,
  acceptScoped,
  adaptEnterpriseLive,
  adaptEnterpriseMachineAsset,
  adaptEnterpriseTwinNodes,
  adaptOperations,
  adaptStudioWorkspace,
  classifyFreshness,
  dropOnScopeLoss,
  identityKey,
  machinesSharingLabel,
  parseInstant,
  partitionByIdentity,
  presentsAsHealthy,
  readEnterpriseChartPoint,
  readMeasuredValue,
  resolveNavigation,
  sameInstant,
  sameResource,
  selectScene,
  visibleAfterAccept,
} from "./model.ts";
import type { NavigationRequest, ResourceRef, StoredMapping } from "./types.ts";

const modelSource = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "model.ts"), "utf8");

function machineRef(source: ResourceRef["source"], id: string, scope: ResourceRef["scope"], generation = "gen"): ResourceRef {
  return { source, kind: "machine", id, scope, generation };
}

test("epoch seconds and ISO timestamps are the same instant, and zero is not absent", () => {
  const fromUnix = parseInstant(NOW_UNIX, "source-observed", "unix-seconds");
  const fromIso = parseInstant(NOW_ISO, "source-observed");
  assert.equal(sameInstant(fromUnix, fromIso), true);
  assert.equal(fromUnix.unit, "unix-seconds");
  assert.equal(fromIso.unit, "iso-8601");
  const epochZero = parseInstant(0, "source-observed", "unix-seconds");
  assert.equal(epochZero.epochMs, 0);
  assert.notEqual(epochZero.epochMs, null);
  assert.equal(parseInstant(null, "source-observed").epochMs, null);
  assert.equal(parseInstant("", "source-observed").unit, "absent");
  assert.equal(readMeasuredValue(0), 0);
  assert.equal(readMeasuredValue(-2.5), -2.5);
  assert.equal(readMeasuredValue("0"), 0);
  assert.equal(readMeasuredValue(null), null);
  assert.equal(readMeasuredValue(""), null);
  const chart = readEnterpriseChartPoint([NOW_UNIX, 0]);
  assert.equal(sameInstant(chart.at, fromIso), true);
  assert.equal(chart.value, 0);
  assert.equal(classifyFreshness(parseInstant(null, "source-observed"), NOW_MS, 2000, 15000), "untimed");
});

test("org A cannot resolve into org B, and two M-12 labels do not merge", () => {
  const bodyA = liveWorkspaceA();
  const before = JSON.stringify(bodyA);
  const orgA = adaptEnterpriseLive(liveInput(ORG_A, bodyA));
  assert.equal(JSON.stringify(bodyA), before);
  const orgB = adaptEnterpriseLive(liveInput(ORG_B, liveWorkspaceB()));
  const a = orgA.machines.find((item) => item.ref.id === LIVE_M12_A);
  const b = orgB.machines.find((item) => item.ref.id === LIVE_M12_B);
  assert.ok(a && b);
  assert.equal(a.label, "M-12");
  assert.equal(b.label, "M-12");
  assert.equal(sameResource(a.ref, b.ref), false);
  assert.notEqual(identityKey(a.ref), identityKey(b.ref));
  assert.notEqual(a.disambiguatedLabel, b.disambiguatedLabel);
  assert.match(a.disambiguatedLabel, /org org-alpha/);
  assert.match(b.disambiguatedLabel, /org org-beta/);
  assert.match(a.disambiguatedLabel, /Enterprise live/);
  const parted = partitionByIdentity([a, b]);
  assert.equal(parted.byIdentity.size, 2);
  assert.deepEqual(parted.conflicts, []);
  assert.equal(parted.labelGroups.length, 1);
  assert.equal(parted.labelGroups[0]?.label, "M-12");
  assert.equal(machinesSharingLabel([a, b], "M-12").length, 2);

  const accepted = acceptScoped(
    { scope: enterpriseScope(ORG_A), generation: "gen-live-1" },
    { scope: enterpriseScope(ORG_B), generation: "gen-live-1", body: orgB.machines },
  );
  assert.equal(accepted.ok, false);
  if (!accepted.ok) assert.equal(accepted.reason, "scope-mismatch");
  assert.deepEqual(visibleAfterAccept(
    { scope: enterpriseScope(ORG_A), generation: "gen-live-1" },
    { scope: enterpriseScope(ORG_B), generation: "gen-live-1", body: orgB.machines },
  ), []);

  const nav = resolveNavigation({
    intent: "machine",
    origin: a.ref,
    targetSource: "enterprise-live",
    target: b.ref,
    destinationAllowed: true,
    workspaceAllowed: true,
    mapping: null,
    displayLabel: "M-12",
    lineLabel: "Line 9",
  });
  assert.equal(nav.kind, "unavailable");
  if (nav.kind === "unavailable") {
    assert.equal(nav.reason, "scope-mismatch");
    assert.equal("href" in nav, false);
  }
});

test("duplicate labels in one scope keep line, source, and the opaque id", () => {
  const bundle = adaptEnterpriseLive(liveInput(ORG_A, liveWorkspaceA()));
  const dups = bundle.machines.filter((item) => item.label === "DUP");
  assert.equal(dups.length, 2);
  assert.notEqual(dups[0]?.disambiguatedLabel, dups[1]?.disambiguatedLabel);
  assert.match(dups[0]?.disambiguatedLabel ?? "", /Line 1/);
  assert.match(dups[0]?.disambiguatedLabel ?? "", /Enterprise live/);
  assert.match(dups[0]?.disambiguatedLabel ?? "", /live-dup-1|live-dup-2/);
});

test("absent, delayed, untimed, zero, and mismatched live data is never green", () => {
  const bundle = adaptEnterpriseLive(liveInput(ORG_A, liveWorkspaceA()));
  const byId = new Map(bundle.machines.map((item) => [item.ref.id, item]));
  const fresh = byId.get(LIVE_M12_A);
  const delayed = byId.get("live-delayed");
  const untimed = byId.get("live-untimed");
  const zero = byId.get("live-zero");
  const mismatch = byId.get("live-mismatch");
  const stale = byId.get("live-stale");
  const host = byId.get("live-it-host");
  assert.ok(fresh && delayed && untimed && zero && mismatch && stale && host);

  for (const machine of [fresh, delayed, untimed, zero, mismatch, stale, host]) {
    assert.equal(presentsAsHealthy(machine), false);
    assert.notEqual(machine.health.claim, "clear");
  }
  assert.equal(fresh.health.claim, "none");
  if (fresh.health.claim === "none") assert.equal(fresh.health.reason, "unverified");
  assert.equal(fresh.operating.kind, "unknown");
  assert.equal(fresh.equipmentFamily, "unknown");
  assert.equal(fresh.model.state, "missing");
  assert.equal(delayed.observations[0]?.freshness, "delayed");
  assert.equal(delayed.observations[0]?.value, 4);
  assert.equal(untimed.observations[0]?.freshness, "untimed");
  assert.equal(untimed.observations[0]?.value, 5);
  assert.equal(untimed.observations[0]?.comparable, false);
  assert.equal(zero.observations[0]?.value, 0);
  assert.equal(host.equipmentFamily, "it-host");
  assert.equal(host.observations[0]?.value, 0);
  assert.equal(mismatch.observations[0]?.value, -2.5);
  assert.equal(mismatch.observations[0]?.unitCheck.result, "mismatch");
  assert.equal(mismatch.health.claim, "attention");
  if (mismatch.health.claim === "attention") assert.equal(mismatch.health.because, "unit-mismatch");
  assert.equal(stale.connection, "offline");
  assert.equal(stale.incidents.length, 1);
  assert.equal(stale.incidents[0]?.visibleWhenFeedDown, true);
  assert.equal(stale.health.claim, "attention");
  if (stale.health.claim === "attention") assert.equal(stale.health.because, "incident");
  assert.equal(bundle.incidents[0]?.displayLabel.includes("Enterprise live"), true);

  const missing = adaptEnterpriseLive(liveInput(ORG_A, null));
  assert.equal(missing.availability.status, "missing");
  assert.equal(missing.machines.length, 0);
  assert.equal(presentsAsHealthy({ ...fresh, health: { claim: "none", reason: "missing" } }), false);
});

test("revoked, forbidden, and offline enterprise loads drop the body and stay pure", () => {
  const workspace = liveWorkspaceA();
  const revoked = adaptEnterpriseLive(liveInput(ORG_A, workspace, "revoked"));
  assert.equal(revoked.availability.status, "revoked");
  assert.equal(revoked.machines.length, 0);
  assert.equal(revoked.capabilities.canRead, false);
  const again = adaptEnterpriseLive(liveInput(ORG_A, workspace));
  assert.equal(again.machines.length > 0, true);
  const forbidden = adaptEnterpriseLive(liveInput(ORG_A, workspace, "active", { state: "forbidden", detail: "no" }));
  assert.equal(forbidden.availability.status, "forbidden");
  assert.equal(forbidden.machines.length, 0);
  const offline = adaptEnterpriseLive(liveInput(ORG_A, workspace, "active", { state: "offline", detail: "down" }));
  assert.equal(offline.availability.status, "offline");
  assert.equal(offline.machines.length, 0);
  const staleGen = acceptScoped(
    { scope: enterpriseScope(ORG_A), generation: "current" },
    { scope: enterpriseScope(ORG_A), generation: "old", body: again.machines },
  );
  assert.equal(staleGen.ok, false);
  if (!staleGen.ok) assert.equal(staleGen.reason, "stale");
  const dropped = dropOnScopeLoss("revoked", "enterprise-live", enterpriseScope(ORG_A, "revoked"));
  assert.equal(dropped.machines.length, 0);
  assert.equal(dropped.availability.status, "revoked");
});

test("twin status, unknown archetype, and coerced MachineAsset do not become health or a press", () => {
  const bundle = adaptEnterpriseTwinNodes(twinInput());
  const ids = bundle.machines.map((item) => item.ref.id);
  assert.deepEqual(ids.sort(), ["twin-illustrated", TWIN_M12_A].sort());
  const unknown = bundle.machines.find((item) => item.ref.id === TWIN_M12_A);
  assert.ok(unknown);
  assert.equal(unknown.equipmentFamily, "unknown");
  assert.equal(unknown.label, "M-12");
  assert.equal(unknown.operating.kind, "unknown");
  assert.equal(unknown.connection, "unknown");
  assert.equal(unknown.placement, "unsurveyed");
  assert.equal(unknown.health.claim, "none");
  assert.equal(unknown.severity.level, "unavailable");
  assert.equal(unknown.forecast.state, "ineligible");
  if (unknown.forecast.state === "ineligible") assert.equal(unknown.forecast.reason, "limits-unverified");
  assert.equal(unknown.advisories[0]?.opensTicket, false);
  assert.equal(unknown.advisories[0]?.ticket, "draft-not-delivered");
  assert.equal(unknown.advisories[0]?.validity, "withheld");
  assert.equal(presentsAsHealthy(unknown), false);
  assert.equal(unknown.model.state, "missing");
  const illustrated = bundle.machines.find((item) => item.ref.id === "twin-illustrated");
  assert.equal(illustrated?.model.state, "present");
  if (illustrated?.model.state === "present") assert.equal(illustrated.model.partsVerified, false);
  assert.equal(bundle.capabilities.source, "enterprise-twin");
  assert.equal(bundle.capabilities.canRead, true);

  const live = adaptEnterpriseLive(liveInput(ORG_A, liveWorkspaceA()));
  const liveM12 = live.machines.find((item) => item.ref.id === LIVE_M12_A);
  assert.ok(liveM12);
  assert.equal(sameResource(liveM12.ref, unknown.ref), false);
  assert.equal(liveM12.ref.source === unknown.ref.source, false);

  const coerced = adaptEnterpriseMachineAsset(coercedMachineAsset(), enterpriseScope(ORG_A), "gen", { state: "allowed" });
  assert.ok(coerced);
  assert.equal(coerced.equipmentFamily, "unknown");
  assert.equal(coerced.health.claim, "none");
  if (coerced.health.claim === "none") assert.equal(coerced.health.reason, "missing");
  assert.equal(coerced.operating.kind, "unknown");
  assert.equal(coerced.observations[0]?.value, 0);
  assert.equal(coerced.observations[0]?.freshness, "untimed");
  assert.equal(coerced.placement, "unsurveyed");
  assert.equal(presentsAsHealthy(coerced), false);
  assert.equal(coerced.forecast.state, "ineligible");
});

test("selection does not change health and ignores a foreign machine", () => {
  const bundle = adaptEnterpriseLive(liveInput(ORG_A, liveWorkspaceA()));
  const target = bundle.machines.find((item) => item.ref.id === LIVE_M12_A);
  assert.ok(target);
  const before = target.health;
  const selected = selectScene(bundle.machines, target.ref, `${LIVE_M12_A}\u001fvibration`, "user");
  assert.equal(selected.machines, bundle.machines);
  assert.equal(selected.selection.machineRef?.id, LIVE_M12_A);
  assert.equal(selected.selection.signalRef?.id, `${LIVE_M12_A}\u001fvibration`);
  assert.deepEqual(target.health, before);
  const foreign = selectScene(bundle.machines, machineRef("enterprise-live", LIVE_M12_B, enterpriseScope(ORG_B)), null, "deep-link");
  assert.equal(foreign.selection.reason, "none");
  assert.equal(foreign.selection.machineRef, null);
});

test("studio keeps its account, hides unmounted writes, and does not call a stopped asset healthy", () => {
  const hidden = adaptStudioWorkspace(studioInput("active", false));
  const machine = hidden.machines[0];
  assert.ok(machine);
  assert.equal(machine.ref.id, STUDIO_M12_MACHINE_ID);
  assert.equal(machine.ref.scope.kind, "studio");
  if (machine.ref.scope.kind === "studio") assert.equal(machine.ref.scope.accountId, STUDIO_ACCOUNT);
  assert.equal(machine.operating.kind, "known");
  if (machine.operating.kind === "known") assert.equal(machine.operating.value, "stopped");
  assert.equal(machine.observations[0]?.freshness, "untimed");
  assert.equal(machine.observations[0]?.value, 5);
  assert.equal(machine.observations[1]?.value, 0);
  assert.equal(machine.incidents[0]?.visibleWhenFeedDown, true);
  assert.equal(machine.health.claim, "attention");
  assert.equal(presentsAsHealthy(machine), false);
  assert.equal(machine.feedMode, "simulated");
  assert.equal(hidden.capabilities.canPublishHandover, false);
  assert.equal(hidden.capabilities.canAcknowledgeIncident, false);
  assert.equal(hidden.capabilities.nativeActions.some((item) => item.id === "studio-handover"), false);
  assert.equal(hidden.capabilities.nativeActions.some((item) => item.id === "studio-incident"), false);
  const mounted = adaptStudioWorkspace(studioInput("active", true));
  assert.equal(mounted.capabilities.canPublishHandover, false);
  assert.equal(mounted.capabilities.nativeActions.some((item) => item.id === "studio-handover"), true);
  assert.equal(mounted.evidence.some((item) => item.availability.status === "unsupported"), true);
  const revoked = adaptStudioWorkspace(studioInput("revoked", true));
  assert.equal(revoked.machines.length, 0);
  assert.equal(revoked.availability.status, "revoked");
});

test("a stopped operations asset can be healthy, and absent time cannot", () => {
  const healthy = adaptOperations(opsInput([healthyStoppedAsset(), untimedOpsAsset(), emptySignalsAsset()], []));
  const stopped = healthy.machines.find((item) => item.ref.id === "ops-stopped");
  const untimed = healthy.machines.find((item) => item.ref.id === "ops-untimed");
  const empty = healthy.machines.find((item) => item.ref.id === "ops-empty");
  assert.ok(stopped && untimed && empty);
  assert.equal(stopped.operating.kind, "known");
  if (stopped.operating.kind === "known") assert.equal(stopped.operating.value, "stopped");
  assert.equal(stopped.connection, "connected");
  assert.equal(stopped.observations[0]?.value, 0);
  assert.equal(stopped.observations[0]?.freshness, "fresh");
  assert.equal(stopped.health.claim, "clear");
  assert.equal(presentsAsHealthy(stopped), true);
  assert.equal(stopped.severity.level, "none");
  assert.equal(untimed.observations[0]?.freshness, "untimed");
  assert.equal(untimed.observations[0]?.value, 8);
  assert.equal(untimed.health.claim, "none");
  assert.equal(presentsAsHealthy(untimed), false);
  assert.equal(empty.health.claim, "none");
  assert.equal(presentsAsHealthy(empty), false);
  assert.equal(healthy.capabilities.canAcknowledgeIncident, false);
  assert.equal(healthy.capabilities.canPublishHandover, false);
  assert.equal(healthy.capabilities.canRead, true);
});

test("an open operations incident stays visible on a stale feed, and units do not rewrite the revision", () => {
  const bundle = adaptOperations(opsInput(
    [staleIncidentAsset(), unitMismatchAsset()],
    [{ incidentId: "inc-ops", assetId: "ops-stale", signalId: "sig-stale", state: "open", openedAt: NOW_ISO }],
    { dossiers: [] },
  ));
  const stale = bundle.machines.find((item) => item.ref.id === "ops-stale");
  const mismatch = bundle.machines.find((item) => item.ref.id === "ops-mismatch");
  assert.ok(stale && mismatch);
  assert.equal(stale.connection, "offline");
  assert.equal(stale.incidents[0]?.visibleWhenFeedDown, true);
  assert.equal(stale.health.claim, "attention");
  if (stale.health.claim === "attention") assert.equal(stale.health.because, "incident");
  assert.equal(presentsAsHealthy(stale), false);
  assert.equal(mismatch.observations[0]?.value, -2.5);
  assert.equal(mismatch.observations[0]?.originalUnit, "g");
  assert.equal(mismatch.observations[0]?.unitCheck.result, "mismatch");
  assert.equal(mismatch.deployment.state === "incompatible", false);
  assert.equal(mismatch.health.claim, "attention");
  if (mismatch.health.claim === "attention") assert.equal(mismatch.health.because, "unit-mismatch");
});

test("incompatible deployment revision blocks forecast eligibility without painting a fault", () => {
  const asset = revisionAsset();
  const bundle = adaptOperations(opsInput([asset], [], { dossiers: [incompatibleDossier(asset)] }));
  const machine = bundle.machines[0];
  assert.ok(machine);
  assert.equal(machine.deployment.state, "incompatible");
  assert.equal(machine.deployment.deployedRevision, 4);
  assert.equal(machine.deployment.expectedRevision, 9);
  assert.equal(machine.forecast.state, "ineligible");
  if (machine.forecast.state === "ineligible") assert.equal(machine.forecast.reason, "incompatible-revision");
  assert.equal(machine.advisories[0]?.validity, "withheld");
  assert.equal(machine.advisories[0]?.opensTicket, false);
  assert.equal(machine.severity.level, "none");
  assert.equal(machine.model.state, "illustrative");
  if (machine.model.state === "illustrative") assert.equal(machine.model.partsVerified, false);
});

test("a current advisory is not green health, and forecastReady false withholds it", () => {
  const asset = eligibleAsset();
  const shown = adaptOperations(opsInput([asset], [], { dossiers: [eligibleDossier(asset)], forecastReady: null }));
  const machine = shown.machines[0];
  assert.ok(machine);
  assert.equal(machine.forecast.state, "eligible");
  assert.equal(machine.advisories[0]?.validity, "current");
  assert.equal(machine.advisories[0]?.opensTicket, false);
  assert.equal(machine.advisories[0]?.ticket, "none");
  assert.equal(machine.health.claim, "attention");
  if (machine.health.claim === "attention") assert.equal(machine.health.because, "advisory");
  assert.equal(machine.severity.level, "unavailable");
  assert.equal(presentsAsHealthy(machine), false);
  assert.equal(machine.observations[0]?.receivedAt?.epochMs, NOW_MS);
  assert.notEqual(machine.observations[0]?.receivedAt?.basis, machine.observations[0]?.observedAt.basis);
  assert.equal(machine.observations[0]?.observedAt.basis, "source-observed");

  const hidden = adaptOperations(opsInput([asset], [], { dossiers: [eligibleDossier(asset)], forecastReady: false }));
  const withheld = hidden.machines[0];
  assert.ok(withheld);
  assert.equal(withheld.forecast.state, "ineligible");
  if (withheld.forecast.state === "ineligible") assert.equal(withheld.forecast.reason, "forecast-not-ready");
  assert.equal(withheld.advisories[0]?.validity, "withheld");
  assert.equal(withheld.health.claim, "clear");

  const synthetic = adaptOperations(opsInput([asset], [], { dossiers: [eligibleDossier(asset, true, false)] }));
  assert.equal(synthetic.machines[0]?.forecast.state, "ineligible");
  if (synthetic.machines[0]?.forecast.state === "ineligible") assert.equal(synthetic.machines[0].forecast.reason, "unsupported");
  assert.equal(synthetic.machines[0]?.advisories[0]?.validity, "withheld");
});

test("line restriction, revoked membership, and a mismatched context drop operations rows", () => {
  const kept = adaptOperations(opsInput([healthyStoppedAsset(), otherLineAsset()], []));
  assert.deepEqual(kept.machines.map((item) => item.ref.id), ["ops-stopped"]);
  assert.equal(kept.machines[0]?.lineLabel, "Line 1");
  const revoked = adaptOperations(opsInput([healthyStoppedAsset()], [], { membership: "revoked" }));
  assert.equal(revoked.availability.status, "revoked");
  assert.equal(revoked.machines.length, 0);
  const forbidden = adaptOperations(opsInput(
    [healthyStoppedAsset()],
    [],
    { access: { state: "forbidden", detail: "denied" } },
  ));
  assert.equal(forbidden.availability.status, "forbidden");
  assert.equal(forbidden.machines.length, 0);
  const wrongLine = adaptOperations(opsInput([healthyStoppedAsset()], [], { contextLineId: "line-other" }));
  assert.equal(wrongLine.availability.status, "forbidden");
  assert.equal(wrongLine.machines.length, 0);
});

test("cross-source links transfer an id only for the stored M-12 pair while the bridge is on", () => {
  const studio = machineRef("studio", STUDIO_M12_MACHINE_ID, studioScope(), "gen-s");
  const ops = machineRef("operations", OPS_M12_ASSET_ID, operationsScope(), "gen-o");
  assert.equal(OPS_M12, OPS_M12_ASSET_ID);
  const mapping: StoredMapping = {
    provenance: "integration.asset_key",
    bridgeActive: true,
    from: { source: "studio", id: STUDIO_M12_MACHINE_ID, scope: studio.scope },
    to: { source: "operations", id: OPS_M12_ASSET_ID, scope: ops.scope },
  };
  const verified = resolveNavigation({
    intent: "machine",
    origin: studio,
    targetSource: "operations",
    target: ops,
    destinationAllowed: true,
    workspaceAllowed: true,
    mapping,
    displayLabel: "M-12",
    lineLabel: "Line 1",
  });
  assert.equal(verified.kind, "verified");
  if (verified.kind === "verified") {
    assert.equal(verified.carriesResourceId, true);
    assert.equal(verified.href, `/ops/machines/${encodeURIComponent(OPS_M12_ASSET_ID)}`);
    assert.match(verified.label, /Operations/);
    assert.match(verified.label, /Line 1/);
  }
  const denied: NavigationRequest = {
    intent: "machine",
    origin: studio,
    targetSource: "operations",
    target: ops,
    destinationAllowed: false,
    workspaceAllowed: true,
    mapping,
    displayLabel: "M-12",
    lineLabel: "Line 1",
  };
  const blocked = resolveNavigation(denied);
  assert.equal(blocked.kind, "unavailable");
  if (blocked.kind === "unavailable") assert.equal(blocked.reason, "forbidden");

  const inactive = resolveNavigation({ ...denied, destinationAllowed: true, mapping: { ...mapping, bridgeActive: false } });
  assert.equal(inactive.kind, "workspace-only");
  if (inactive.kind === "workspace-only") {
    assert.equal(inactive.carriesResourceId, false);
    assert.equal(inactive.href, "/ops");
    assert.equal(inactive.href.includes(OPS_M12_ASSET_ID), false);
    assert.equal(inactive.href.includes("M-12"), false);
  }

  const byCode = resolveNavigation({
    intent: "machine",
    origin: machineRef("studio", "M12", studioScope()),
    targetSource: "operations",
    target: machineRef("operations", OPS_M12_ASSET_ID, operationsScope()),
    destinationAllowed: true,
    workspaceAllowed: true,
    mapping: {
      ...mapping,
      from: { source: "studio", id: "M12", scope: studioScope() },
    },
    displayLabel: "M12",
    lineLabel: null,
  });
  assert.equal(byCode.kind, "workspace-only");
  if (byCode.kind === "workspace-only") {
    assert.equal(byCode.carriesResourceId, false);
    assert.equal(byCode.href, "/ops");
  }

  const generic = resolveNavigation({
    intent: "workspace",
    origin: machineRef("enterprise-live", LIVE_M12_A, enterpriseScope(ORG_A)),
    targetSource: "operations",
    target: null,
    destinationAllowed: false,
    workspaceAllowed: true,
    mapping: null,
    displayLabel: "M-12",
    lineLabel: "Line 1",
  });
  assert.equal(generic.kind, "workspace-only");
  if (generic.kind === "workspace-only") {
    assert.equal(generic.href, "/ops");
    assert.equal(generic.carriesResourceId, false);
  }

  const sameLive = resolveNavigation({
    intent: "incident",
    origin: machineRef("enterprise-live", LIVE_M12_A, enterpriseScope(ORG_A)),
    targetSource: "enterprise-live",
    target: { ...machineRef("enterprise-live", "inc-1", enterpriseScope(ORG_A)), kind: "incident" },
    destinationAllowed: true,
    workspaceAllowed: true,
    mapping: null,
    displayLabel: "M-12",
    lineLabel: "Line 1",
  });
  assert.equal(sameLive.kind, "workspace-only");
  if (sameLive.kind === "workspace-only") {
    assert.equal(sameLive.href, "/?view=incidents");
    assert.equal(sameLive.carriesResourceId, false);
  }

  const opsIncident = resolveNavigation({
    intent: "incident",
    origin: ops,
    targetSource: "operations",
    target: { ...ops, kind: "incident", id: "inc-ops" },
    destinationAllowed: true,
    workspaceAllowed: true,
    mapping: null,
    displayLabel: "STALE-1",
    lineLabel: "Line 1",
  });
  assert.equal(opsIncident.kind, "verified");
  if (opsIncident.kind === "verified") assert.equal(opsIncident.href, "/incidents/inc-ops");

  const revoked = resolveNavigation({
    intent: "machine",
    origin: machineRef("studio", STUDIO_M12_MACHINE_ID, studioScope("revoked")),
    targetSource: "operations",
    target: ops,
    destinationAllowed: true,
    workspaceAllowed: true,
    mapping,
    displayLabel: "M-12",
    lineLabel: null,
  });
  assert.equal(revoked.kind, "unavailable");
  if (revoked.kind === "unavailable") assert.equal(revoked.reason, "revoked");
});

test("the display module does not poll and native writes stay on the existing clients", () => {
  assert.equal(SPATIAL_POLLING, "disabled");
  assert.equal(REFRESH.length, 5);
  for (const row of REFRESH) assert.equal(row.spatialPoller, "none");
  assert.equal(modelSource.includes("setInterval"), false);
  assert.equal(modelSource.includes("setTimeout"), false);
  assert.equal(modelSource.includes("fetch("), false);
  assert.equal(modelSource.includes("WebSocket"), false);
  assert.equal(modelSource.includes("EventSource"), false);
  const paths = NATIVE_ACTIONS.map((item) => `${item.method} ${item.path}`);
  assert.ok(paths.includes("GET /v1/enterprise/live/workspace"));
  assert.ok(paths.includes("POST /v1/enterprise/live/connect"));
  assert.ok(paths.includes("POST /v1/enterprise/live/rules"));
  assert.ok(paths.includes("POST /v1/enterprise/live/pause/{rule_id}"));
  assert.ok(paths.includes("POST /v1/enterprise/live/members"));
  assert.ok(paths.includes("GET /api/workspace"));
  assert.ok(paths.includes("POST /api/handovers"));
  assert.ok(paths.includes("GET /v1/ops/snapshot"));
  assert.ok(paths.includes("POST /v1/incidents/{id}/ack"));
  assert.ok(paths.includes("POST /v1/handovers"));
  assert.equal(NATIVE_ACTIONS.every((item) => item.path.startsWith("/")), true);
});

test("same resource ignores generation, and a label is not an identity", () => {
  const scope = enterpriseScope(ORG_A);
  const left = machineRef("enterprise-live", LIVE_M12_A, scope, "gen-1");
  const right = machineRef("enterprise-live", LIVE_M12_A, scope, "gen-2");
  assert.equal(sameResource(left, right), true);
  const renamed = { ...left, id: "M-12" };
  assert.equal(sameResource(left, renamed), false);
  const membership = acceptScoped(
    { scope, generation: "gen-1" },
    { scope: enterpriseScope(ORG_A, "active", "mem-2"), generation: "gen-1", body: ["row"] },
  );
  assert.equal(membership.ok, false);
  if (!membership.ok) assert.equal(membership.reason, "stale");
});
