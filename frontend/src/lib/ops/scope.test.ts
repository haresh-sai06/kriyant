import assert from "node:assert/strict";
import test from "node:test";
import { crumbFor, readyNav } from "./nav.ts";
import { discardOpsScope, opsGeneration, trackAbort } from "./scope.ts";


test("nav reveals only routes that exist", () => {
  const labels = readyNav().flatMap((group) => group.items.map((item) => item.label));
  assert.deepEqual(labels, ["Overview", "Plant", "Machines", "Predictions", "Connections", "Pipelines", "Incidents", "Handover"]);
  assert.equal(crumbFor("/ops/plant").at(-1)?.href, "/ops/plant");
  assert.equal(crumbFor("/ops/machines").at(-1)?.href, "/ops/machines");
  assert.equal(crumbFor("/ops/machines/asset-1").at(-1)?.label, "asset-1");
  assert.equal(crumbFor("/ops/predictions").at(-1)?.href, "/ops/predictions");
});

test("breadcrumbs stay deep-linkable", () => {
  assert.equal(crumbFor("/ops").at(-1)?.href, "/ops");
  assert.equal(crumbFor("/incidents/abc").at(-1)?.label, "abc");
  assert.equal(crumbFor("/incidents/abc")[1]?.href, "/incidents");
  assert.equal(crumbFor("/handover").at(-1)?.href, "/handover");
  assert.equal(crumbFor("/ops/connections").at(-1)?.href, "/ops/connections");
  assert.equal(crumbFor("/ops/onboard/draft-1").at(-1)?.label, "Connect source");
  assert.equal(crumbFor("/ops/pipelines").at(-1)?.href, "/ops/pipelines");
  assert.equal(crumbFor("/ops/pipelines/pipe-1").at(-1)?.label, "Editor");
  assert.equal(crumbFor("/ops/pipelines/pipe-1")[1]?.href, "/ops/pipelines");
  assert.equal(crumbFor("/ops/onboard/draft-1")[1]?.href, "/ops/connections");
});

test("persona discard aborts in-flight work and bumps generation", () => {
  const before = opsGeneration();
  const controller = new AbortController();
  const release = trackAbort(controller);
  const next = discardOpsScope();
  assert.equal(next, before + 1);
  assert.equal(controller.signal.aborted, true);
  release();
  assert.equal(opsGeneration(), next);
});
