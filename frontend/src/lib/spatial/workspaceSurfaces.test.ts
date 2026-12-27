import test from "node:test";
import assert from "node:assert/strict";
import {
  AUTH_BOUNDARY,
  PHASE_00_ROUTE_DISPOSITIONS,
  WORKSPACE_NAV_CONSOLIDATION,
  buildAdministrationSummary,
  buildSafeClassicRecoveryUrl,
  clearSpatialPreviewKeys,
  evaluateAuthBoundary,
  formatSurfaceLabel,
  isTerminalAllowedInVoiceIntent,
  normalizeInventoryOverview,
  onModelSelectionInventoryGuard,
  sanitizeIntegrationConnection,
  sanitizeNativeError,
  shouldMountWorkspaceSurface,
  validatePaletteShortcut,
} from "./workspaceSurfaces.ts";
import type { KeyValueStore } from "./preview.ts";

function makeMemoryStore(initial: Record<string, string> = {}): KeyValueStore & { data: Record<string, string> } {
  const data: Record<string, string> = { ...initial };
  return {
    data,
    getItem: (k) => (Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v;
    },
    removeItem: (k) => {
      delete data[k];
    },
    listKeys: () => Object.keys(data),
  };
}

test("Phase 00 route matrix has explicit dispositions for all core routes", () => {
  const routes = new Set(PHASE_00_ROUTE_DISPOSITIONS.map((r) => r.route));
  const required = [
    "(pre-auth) Sign-in & Registration",
    "/",
    "/overview",
    "/factory",
    "/machine-twin",
    "/experience-twin",
    "/process-twin",
    "/agent-studio",
    "/organisation",
    "/operations",
    "/inventory",
    "/integrations",
    "/intelligence",
    "/administration",
    "/agent",
    "/machine",
    "/experience",
    "/process",
    "/ops",
    "/ops/plant",
    "/ops/machines",
    "/ops/machines/[id]",
    "/ops/connections",
    "/ops/connections/[id]",
    "/ops/onboard",
    "/ops/onboard/[connectionId]",
    "/ops/pipelines",
    "/ops/pipelines/[id]",
    "/ops/predictions",
    "/incidents",
    "/incidents/[id]",
    "/handover",
    "CommandPalette & WebTerminalDrawer",
    "error.tsx / global-error.tsx / not-found.tsx",
  ];
  for (const r of required) {
    assert.ok(routes.has(r), `Missing disposition for route: ${r}`);
  }
  assert.ok(PHASE_00_ROUTE_DISPOSITIONS.every((r) => r.primaryTaskParity === true));
  assert.ok(PHASE_00_ROUTE_DISPOSITIONS.every((r) => r.disposition.length > 10));
});

test("Pre-auth boundary blocks private asset fetch, handles login rejection and org switch flash", () => {
  assert.equal(AUTH_BOUNDARY.classicLoginOnlyBeforeAuth, true);
  assert.equal(AUTH_BOUNDARY.privateAssetFetchesBeforeAuth, 0);

  const rejected = evaluateAuthBoundary({
    sessionAuthorized: false,
    loginRejected: true,
    registrationAllowedByServer: false,
  });
  assert.equal(rejected.allowPrivateAssetFetch, false);
  assert.equal(rejected.allowSpatialPreview, false);
  assert.equal(rejected.showRegistration, false);
  assert.equal(rejected.showOrgData, false);
  assert.match(rejected.userFacingMessage ?? "", /rejected/i);

  const switching = evaluateAuthBoundary({
    sessionAuthorized: true,
    activeOrgId: "org-2",
    switchingOrg: true,
  });
  assert.equal(switching.allowPrivateAssetFetch, false);
  assert.equal(switching.showOrgData, false);
  assert.match(switching.userFacingMessage ?? "", /cleared/i);

  const authorized = evaluateAuthBoundary({
    sessionAuthorized: true,
    activeOrgId: "org-1",
    switchingOrg: false,
  });
  assert.equal(authorized.allowPrivateAssetFetch, true);
  assert.equal(authorized.showOrgData, true);
});

test("Administration summary preserves role IDs, flags missing membership, and never claims client authority", () => {
  const missing = buildAdministrationSummary({
    activeOrgId: "org-alpha",
    activeOrgName: "Alpha Plant",
    membershipPresent: false,
    roleId: null,
    effectivePermissions: [],
    roles: [{ id: "org_admin", name: "Org Admin", permissions: ["*"], memberCount: 2 }],
    approvalPolicyCount: 1,
    auditEntryCount: 14,
  });
  assert.equal(missing.clientIsAuthority, false);
  assert.equal(missing.membershipPresent, false);
  assert.ok(missing.missingMembershipNotice);
  assert.equal(missing.roleIdentifier, "unassigned");

  const active = buildAdministrationSummary({
    activeOrgId: "org-alpha",
    activeOrgName: "Alpha Plant",
    membershipPresent: true,
    roleId: "org_admin",
    effectivePermissions: ["twins:read", "org:manage"],
    roles: [
      { id: "org_admin", name: "Org Admin", permissions: ["*"], memberCount: 2 },
      { id: "operator", name: "Operator", permissions: ["twins:read"], memberCount: 8 },
    ],
    approvalPolicyCount: 2,
    auditEntryCount: 40,
  });
  assert.equal(active.roleIdentifier, "org_admin");
  assert.equal(active.affectedMemberCount, 10);
  assert.equal(active.missingMembershipNotice, null);
  assert.equal(active.clientIsAuthority, false);
});

test("Inventory distinguishes disconnected/cached/confirmed/draft/simulated states and blocks auto SAP requests", () => {
  const guard = onModelSelectionInventoryGuard();
  assert.equal(guard.autoSapRequest, false);
  assert.equal(guard.autoSupplierRequest, false);
  assert.equal(guard.requiresExplicitOperatorAction, true);

  const offline = normalizeInventoryOverview(
    [{ id: "p1", sku: "BRG-6208", name: "Bearing", quantityOnHand: 4, minQuantity: 2, linkedAssetId: "press-1" }],
    "OFFLINE",
    "2026-12-28T00:00:00Z",
  );
  assert.equal(offline.informationState, "cached");
  assert.ok(offline.disconnectedNotice);
  assert.equal(offline.items[0].availability, "unavailable");

  const offlineEmpty = normalizeInventoryOverview([], "OFFLINE");
  assert.equal(offlineEmpty.informationState, "unavailable");

  const live = normalizeInventoryOverview(
    [
      { id: "p1", sku: "BRG-6208", name: "Bearing", quantityOnHand: 1, minQuantity: 2, linkedAssetLabel: "Press 01" },
      { id: "p2", sku: "SEAL-09", name: "Hydraulic Seal", quantityOnHand: 5, minQuantity: 2, isDraft: true },
      { id: "p3", sku: "VALVE-2", name: "Servo Valve", quantityOnHand: 0, minQuantity: 1, isSimulated: true },
    ],
    "LIVE",
    "2026-12-28T01:00:00Z",
  );
  assert.equal(live.informationState, "confirmed");
  assert.equal(live.lowOrOutCount, 2);
  assert.equal(live.linkedCount, 1);
  assert.equal(live.items[0].informationState, "confirmed");
  assert.equal(live.items[1].informationState, "draft");
  assert.equal(live.items[2].informationState, "simulated");
});

test("Integrations strip server-side credentials/addresses, block terminal from voice, and strip stack traces", () => {
  const safe = sanitizeIntegrationConnection({
    id: "conn-1",
    name: "OPC-UA Line 1",
    protocol: "opcua",
    status: "connected",
    lastSuccessfulContactIso: "2026-12-28T01:00:00Z",
    lastReadingIso: "2026-12-28T01:00:05Z",
    capabilities: ["read-telemetry"],
    endpointUrl: "opc.tcp://10.0.4.22:4840",
    ipAddress: "10.0.4.22",
    credentialToken: "secret-token",
    password: "secret-password",
  });
  assert.equal(safe.credentialsServerSideOnly, true);
  assert.equal("endpointUrl" in safe, false);
  assert.equal("ipAddress" in safe, false);
  assert.equal("credentialToken" in safe, false);
  assert.equal("password" in safe, false);

  const voiceTerm = isTerminalAllowedInVoiceIntent("open web terminal and run diagnostics");
  assert.equal(voiceTerm.allowed, false);

  const err = sanitizeNativeError(
    "Connector timeout while querying gateway\n    at fetchGateway (http://localhost:3000/app.js:42:11)\n    at async load (http://localhost:3000/app.js:88:5)",
    "trace-9f21a",
  );
  assert.equal(err.traceId, "trace-9f21a");
  assert.equal(err.stackStripped, true);
  assert.doesNotMatch(err.message, /app.js:42/);
  assert.match(err.message, /Connector timeout/);
});

test("Command palette validates org scope and navigation consolidation avoids extra sidebars", () => {
  const crossOrg = validatePaletteShortcut(
    { id: "eq-1", label: "Press 04", href: "/machine-twin?id=press-04", orgId: "org-b" },
    "org-a",
    ["twins:read"],
  );
  assert.equal(crossOrg.allowed, false);

  const missingPerm = validatePaletteShortcut(
    { id: "adm", label: "Administration", href: "/administration", requiredPermission: "org:manage" },
    "org-a",
    ["twins:read"],
  );
  assert.equal(missingPerm.allowed, false);

  const ok = validatePaletteShortcut(
    { id: "adm", label: "Administration", href: "/administration", orgId: "org-a", requiredPermission: "org:manage" },
    "org-a",
    ["org:manage"],
  );
  assert.equal(ok.allowed, true);
  assert.equal(WORKSPACE_NAV_CONSOLIDATION.noExtraSidebarBesideRibbon, true);
  assert.equal(WORKSPACE_NAV_CONSOLIDATION.preservesDirectLinksToStudioAndOps, true);
});

test("Error / 404 safe classic recovery clears only kriyant.spatial.* keys and keeps org data intact", () => {
  const store = makeMemoryStore({
    "kriyant.spatial.preview": "1",
    "kriyant.spatial.lastAsset": "press-01",
    "kriyant-active-org-id": "org-1",
  });
  const res = clearSpatialPreviewKeys(store);
  assert.equal(res.ok, true);
  assert.equal(res.clearedKeys.length, 2);
  assert.equal(store.getItem("kriyant.spatial.preview"), null);
  assert.equal(store.getItem("kriyant-active-org-id"), "org-1");
  assert.equal(buildSafeClassicRecoveryUrl("/factory"), "/factory?spatial=0");
  assert.equal(buildSafeClassicRecoveryUrl(null), "/?spatial=0");
});

test("Workspace surface preview stays default OFF and handles long translated Tamil labels safely", () => {
  assert.equal(shouldMountWorkspaceSurface("/administration", "classic"), false);
  assert.equal(shouldMountWorkspaceSurface("/administration", "preview"), true);
  assert.equal(shouldMountWorkspaceSurface("/inventory", "preview"), true);
  assert.equal(shouldMountWorkspaceSurface("/unknown", "preview"), false);

  const tamil = "தொழிற்சாலை உதிரிபாகங்கள் மற்றும் பாதுகாப்பு அங்கீகார மேலாண்மை அமைப்பு";
  const formatted = formatSurfaceLabel(tamil, 32);
  assert.equal(formatted.fullText, tamil);
  assert.equal(formatted.truncated, true);
  assert.equal(formatted.wrapSafe, true);
  assert.ok(formatted.displayText.endsWith("…"));
});
