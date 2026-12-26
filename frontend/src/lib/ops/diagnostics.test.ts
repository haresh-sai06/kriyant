import assert from "node:assert/strict";
import test from "node:test";
import { EXCURSION_GAP_S, eventSummary, readingIsStale, recoverySummary } from "./diagnostics.ts";
import { crumbFor } from "./nav.ts";

test("a silent reading becomes stale without changing the excursion gap", () => {
  assert.equal(EXCURSION_GAP_S, 15);
  assert.equal(readingIsStale(null, 15), false);
  assert.equal(readingIsStale(15, 15), false);
  assert.equal(readingIsStale(16, 15), true);
  assert.equal(readingIsStale(20, 60), false);
});

test("diagnostics copy counts events and keeps the connection crumb", () => {
  assert.equal(eventSummary({ processed: 2, duplicate: 1, quarantined: 0, rejected: 0 }), "2 processed, 1 duplicate, 0 quarantined, 0 rejected");
  const crumbs = crumbFor("/ops/connections/conn-1");
  assert.equal(crumbs[1]?.href, "/ops/connections");
  assert.equal(crumbs.at(-1)?.label, "Diagnostics");
  assert.equal(recoverySummary(null), "No gateway report yet.");
  assert.match(recoverySummary({ reported: true, live: 2, delayed: 1, gaps: 1, overflow: 0, deadLetters: 1, state: "reconnecting", fixture: true }), /delayed 1/);
});
