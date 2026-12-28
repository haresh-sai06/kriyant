import test from "node:test";
import assert from "node:assert/strict";
import {
  INCIDENT_CAPABILITY_MATRIX,
  IncidentActionGuard,
  canPerformIncidentAction,
  filterIncidentQueue,
  formatIncidentFirstLine,
  handleSourceFailure,
  resetSessionOnScopeSwitch,
  shouldMountIncidentPreview,
  sortIncidentQueue,
  type IncidentActor,
  type IncidentViewSession,
  type UnifiedIncidentRecord,
} from "./incidents.ts";

function makeIncident(overrides: Partial<UnifiedIncidentRecord> = {}): UnifiedIncidentRecord {
  const source = overrides.source ?? "ops";
  return {
    id: overrides.id ?? (source === "enterprise" ? "ent-inc-1" : "ops-inc-1"),
    source,
    scopeId: "org-alpha",
    revision: 1,
    title: "Press 12 vibration excursion",
    whatHappened: "Vibration exceeded 7.5 mm/s for 5 min",
    assetId: "press-12",
    assetName: "Hydraulic Press 12",
    assetOnline: true,
    lineOrArea: "Line A",
    evidenceTime: "2026-12-28T03:40:00Z",
    updatedAt: "2026-12-28T03:45:00Z",
    freshness: "fresh",
    severity: "high",
    lifecycleState: "open",
    ownerId: "ravi",
    ownerLabel: "Ravi (technician)",
    technicianOnlyClose: source === "ops",
    observedFacts: [
      { kind: "observed", label: "Vibration RMS", value: "8.2 mm/s", recordedAt: "2026-12-28T03:40:00Z" },
    ],
    advisories: [
      { kind: "advisory-prediction", text: "Bearing wear pattern possible", sourceLabel: "Advisory model" },
    ],
    supportingLessonIds: ["les-44"],
    findings: null,
    erpTicketState: source === "enterprise" ? "sap-draft" : "none",
    erpTicketRef: source === "enterprise" ? "SAP-DRAFT-901" : null,
    traceHref: source === "ops" ? "/ops/machines/press-12" : "/machine-twin?asset=press-12",
    deepLinkHref: source === "ops" ? "/incidents/ops-inc-1" : "/operations#ent-inc-1",
    isDemoFixture: false,
    ...overrides,
  };
}

const operatorActor: IncidentActor = {
  userId: "meena",
  role: "operator",
  scopeId: "org-alpha",
  authorized: true,
};

const techActor: IncidentActor = {
  userId: "ravi",
  role: "technician",
  scopeId: "org-alpha",
  authorized: true,
};

test("Enterprise and Operations incidents remain independent and are never merged by title/asset/time", () => {
  const ent = makeIncident({ id: "inc-100", source: "enterprise" });
  const ops = makeIncident({ id: "inc-100", source: "ops" });

  const sorted = sortIncidentQueue([ent, ops]);
  assert.equal(sorted.length, 2);
  assert.deepEqual(
    sorted.map((r) => `${r.source}:${r.id}`).sort(),
    ["enterprise:inc-100", "ops:inc-100"],
  );
  assert.equal(INCIDENT_CAPABILITY_MATRIX.enterprise.erp, "sap-draft-only");
  assert.equal(INCIDENT_CAPABILITY_MATRIX.ops.technicianOnlyClosure, true);
});

test("queue ordering puts urgent unresolved first, then awaiting ack, unassigned, recently updated, with no duplicates", () => {
  const urgent = makeIncident({ id: "u1", severity: "critical", lifecycleState: "acknowledged", updatedAt: "2026-12-28T03:10:00Z" });
  const awaitingAck = makeIncident({ id: "a1", severity: "medium", lifecycleState: "open", updatedAt: "2026-12-28T03:20:00Z" });
  const unassigned = makeIncident({ id: "un1", severity: "low", lifecycleState: "acknowledged", ownerId: null, ownerLabel: null, updatedAt: "2026-12-28T03:30:00Z" });
  const recentClosed = makeIncident({ id: "c1", severity: "low", lifecycleState: "closed", updatedAt: "2026-12-28T03:50:00Z" });

  const ordered = sortIncidentQueue([recentClosed, unassigned, awaitingAck, urgent, urgent]);
  assert.deepEqual(ordered.map((r) => r.id), ["u1", "a1", "un1", "c1"]);

  // Multi-filter match produces zero duplicate rows
  const filtered = filterIncidentQueue([urgent, awaitingAck, unassigned], {
    statuses: ["open", "acknowledged"],
    machineQuery: "press",
  });
  assert.equal(filtered.length, 3);
});

test("first-line summary answers what, where, when, owner, and marks offline assets", () => {
  const offline = makeIncident({ assetOnline: false, freshness: "offline-evidence" });
  const line = formatIncidentFirstLine(offline);
  assert.match(line, /Vibration exceeded/);
  assert.ok(line.includes("Hydraulic Press 12 (asset offline)"));
  assert.match(line, /2026-12-28T03:40:00Z/);
  assert.match(line, /Owner: Ravi/);
});

test("operator cannot close a technician-only record; technician can; SAP draft cannot auto-send", () => {
  const opsInc = makeIncident({ source: "ops", technicianOnlyClose: true });
  const opClose = canPerformIncidentAction({
    record: opsInc,
    action: "close",
    actor: operatorActor,
    expectedRevision: 1,
  });
  assert.equal(opClose.allowed, false);
  assert.equal(opClose.code, "technician-only-closure-denied");

  const techClose = canPerformIncidentAction({
    record: opsInc,
    action: "close",
    actor: techActor,
    expectedRevision: 1,
  });
  assert.equal(techClose.allowed, true);

  const entInc = makeIncident({ source: "enterprise", erpTicketState: "sap-draft" });
  const erpSend = canPerformIncidentAction({
    record: entInc,
    action: "send-erp",
    actor: techActor,
    expectedRevision: 1,
  });
  assert.equal(erpSend.allowed, false);
  assert.equal(erpSend.code, "sap-draft-cannot-auto-send");
});

test("single-request guard blocks duplicate/stale submissions and HTTP timeout never infers ERP success", () => {
  const guard = new IncidentActionGuard();
  const first = guard.acquire("ops", "ops-inc-1", "acknowledge", 1);
  assert.equal(first.ok, true);

  const dup = guard.acquire("ops", "ops-inc-1", "acknowledge", 1);
  assert.equal(dup.ok, false);

  const erpAttempt = guard.acquire("ops", "ops-inc-1", "send-erp", 1);
  assert.equal(erpAttempt.ok, true);
  const timeoutResult = guard.finish(erpAttempt.key, "timeout");
  assert.equal(timeoutResult, "uncertain-timeout");

  const staleCheck = canPerformIncidentAction({
    record: makeIncident({ revision: 2 }),
    action: "acknowledge",
    actor: techActor,
    expectedRevision: 1,
  });
  assert.equal(staleCheck.allowed, false);
  assert.equal(staleCheck.code, "stale-revision");
});

test("source failure retains read-only snapshot if authorized, never substitutes demo data, and scope switch clears audio/dialogs/links", () => {
  const live = makeIncident({ id: "live-1", isDemoFixture: false });
  const demo = makeIncident({ id: "demo-1", isDemoFixture: true });
  const session: IncidentViewSession = {
    scopeId: "org-alpha",
    records: [live, demo],
    readOnlySnapshot: false,
    snapshotCapturedAt: null,
    writesDisabled: false,
    activeDeepLink: "/incidents/live-1",
    audioPlaying: true,
    openDialog: "close",
  };

  const degraded = handleSourceFailure(session, true, "2026-12-28T04:20:00Z");
  assert.equal(degraded.readOnlySnapshot, true);
  assert.equal(degraded.writesDisabled, true);
  assert.deepEqual(degraded.records.map((r) => r.id), ["live-1"]);

  const switched = resetSessionOnScopeSwitch("org-beta");
  assert.equal(switched.scopeId, "org-beta");
  assert.equal(switched.records.length, 0);
  assert.equal(switched.activeDeepLink, null);
  assert.equal(switched.audioPlaying, false);
  assert.equal(switched.openDialog, null);

  assert.equal(shouldMountIncidentPreview("/incidents", "classic"), false);
  assert.equal(shouldMountIncidentPreview("/incidents", "preview"), true);
  assert.equal(shouldMountIncidentPreview("/operations", "preview"), true);
});
