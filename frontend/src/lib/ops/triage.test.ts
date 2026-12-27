import assert from "node:assert/strict";
import test from "node:test";
import {
  EMPTY_FILTERS,
  clientGrant,
  demoIncidents,
  elapsedLabel,
  filterIncidents,
  filtersToQuery,
  handoverDelta,
  incidentHref,
  isStatusUnknown,
  orderAttention,
  parseFilters,
  permittedActions,
  visibleIds,
} from "./triage.ts";

const NOW = Date.parse("2026-01-01T12:00:00Z");

function row(partial: { incidentId: string; state?: string; ownerId?: string | null; unowned?: boolean; openedAt: string; assetId?: string; assetCode?: string }) {
  return {
    incidentId: partial.incidentId,
    assetId: partial.assetId || "a1",
    assetCode: partial.assetCode || "M12",
    signalId: "s",
    runId: null,
    alertId: null,
    queueId: null,
    ownerId: partial.ownerId ?? null,
    owner: partial.ownerId ? { userId: partial.ownerId, displayName: "Ravi", subject: "ravi" } : null,
    unowned: partial.unowned ?? partial.ownerId == null,
    ticketId: null,
    ticketState: "pending",
    ticketStatus: "Ticket pending",
    state: partial.state || "open",
    status: partial.state || "open",
    openedAt: partial.openedAt,
    ackAt: null,
    acknowledgement: { acknowledged: false, ackBy: null, ackAt: null, receiptOnly: true, closesIncident: false },
    observedFacts: [],
    evidence: { lessons: [], repairs: [], inventory: { source: "inventory", status: "unavailable", badge: "unavailable", label: "" }, unavailable: [] },
    alerts: [],
  };
}

test("filters round-trip and keep the queue on the incident link", () => {
  const filters = { ...EMPTY_FILTERS, status: "open", mine: true, age: "8h" as const, machine: "M12" };
  const query = filtersToQuery(filters);
  assert.equal(parseFilters(new URLSearchParams(query.slice(1))).mine, true);
  assert.equal(parseFilters(new URLSearchParams(query.slice(1))).age, "8h");
  assert.match(incidentHref("abc", filters), /^\/incidents\/abc\?/);
});

test("queue filters mine, unassigned, age, and line without mixing modes", () => {
  const items = [
    row({ incidentId: "live-1", ownerId: "user-me", openedAt: "2026-01-01T11:30:00Z", assetId: "asset-live" }),
    row({ incidentId: "live-2", unowned: true, openedAt: "2025-12-01T00:00:00Z", assetId: "asset-old" }),
    row({ incidentId: "demo-fixture-incident-1", openedAt: "2026-01-01T11:00:00Z", assetId: "demo-fixture-asset-m12" }),
  ];
  const mine = filterIncidents(items, { ...EMPTY_FILTERS, mine: true }, NOW, "meena", "user-me", {});
  assert.deepEqual(mine.map((item) => item.incidentId), ["live-1"]);
  const old = filterIncidents(items, { ...EMPTY_FILTERS, age: "older", unassigned: true }, NOW, "meena", "user-me", { "asset-old": "L1" });
  assert.deepEqual(old.map((item) => item.incidentId), ["live-2"]);
  const lined = filterIncidents(items, { ...EMPTY_FILTERS, line: "L1" }, NOW, "meena", null, { "asset-live": "L1" });
  assert.deepEqual(lined.map((item) => item.incidentId), ["live-1"]);
  assert.deepEqual(visibleIds("live", items.map((item) => item.incidentId)), ["live-1", "live-2"]);
  assert.deepEqual(visibleIds("demo", items.map((item) => item.incidentId)), ["demo-fixture-incident-1"]);
  assert.equal(demoIncidents()[0]?.incidentId.startsWith("demo-fixture-"), true);
});

test("roles cannot gain close or assign by a client flag", () => {
  assert.equal(clientGrant("operator", "close"), false);
  assert.equal(clientGrant("operator", "assign"), false);
  assert.equal(clientGrant("operator", "acknowledge"), true);
  assert.equal(permittedActions("technician", "closed", true).close, false);
  assert.equal(permittedActions("supervisor", "open", true).assign, true);
});

test("handover delta and attention order stay stable", () => {
  const delta = handoverDelta(
    [
      { incidentId: "a", ownerId: "u1", state: "open" },
      { incidentId: "b", ownerId: null, state: "open" },
    ],
    [
      { incidentId: "a", ownerId: "u2", state: "open" },
      { incidentId: "c", ownerId: null, state: "open" },
    ],
  );
  assert.deepEqual(delta.stillOpen, ["a"]);
  assert.deepEqual(delta.reassigned, ["a"]);
  assert.deepEqual(delta.closedSince, ["b"]);
  assert.deepEqual(delta.newSince, ["c"]);
  const ordered = orderAttention([
    { kind: "forecast" as const },
    { kind: "incident" as const },
    { kind: "telemetry" as const },
  ]);
  assert.deepEqual(ordered.map((item) => item.kind), ["incident", "telemetry", "forecast"]);
});

test("elapsed time and timeout copy", () => {
  assert.equal(elapsedLabel("2026-01-01T11:00:00Z", NOW), "1 h 0 min");
  assert.equal(isStatusUnknown({ code: "aborted" }), true);
  assert.equal(isStatusUnknown({ code: "invalid" }), false);
});
