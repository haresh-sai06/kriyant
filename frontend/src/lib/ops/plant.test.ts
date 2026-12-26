import assert from "node:assert/strict";
import test from "node:test";
import {
  attentionFirst,
  deriveHealth,
  healthCombinations,
  layoutGraph,
  nextDelay,
  pointsAttr,
  reducePoll,
  shouldApplySnapshot,
} from "./plant.ts";

test("every monitor combination follows the documented precedence", () => {
  const rows = healthCombinations();
  assert.equal(rows.length, 64);
  for (const row of rows) {
    const health = deriveHealth(row);
    if (row.incidentOpen) {
      assert.equal(health.primary, "incident");
      assert.equal(health.stale, row.sample === "stale");
    } else if (!row.configured) {
      assert.equal(health.primary, "observing");
      assert.equal(health.label, "Observing");
      assert.equal(health.stale, false);
    } else if (row.sample !== "fresh" || row.transportDown) {
      assert.equal(health.primary, "unknown");
      assert.equal(health.stale, row.sample === "stale");
    } else if (row.advisory) {
      assert.equal(health.primary, "warning");
    } else {
      assert.equal(health.primary, "normal");
      assert.equal(health.stale, false);
    }
    if (!row.incidentOpen && (row.sample !== "fresh" || !row.configured || row.transportDown)) {
      assert.notEqual(health.primary, "normal");
    }
  }
});

test("layout keeps cycles, branches, long labels, and a 100 node field finite", () => {
  const cycle = layoutGraph(
    [
      { id: "a", lineId: "L1", label: "A" },
      { id: "b", lineId: "L1", label: "B" },
    ],
    [
      { from: "a", to: "b" },
      { from: "b", to: "a" },
    ],
  );
  assert.equal(cycle.nodes.length, 2);
  assert.equal(cycle.edges.length, 2);
  assert.ok(cycle.edges.every((edge) => edge.points.length >= 4));

  const branch = layoutGraph(
    [
      { id: "press", lineId: "L1", label: "Press" },
      { id: "left", lineId: "L1", label: "Left robot" },
      { id: "right", lineId: "L1", label: "Right robot" },
      { id: "spare", lineId: "L1", label: "Spare motor with a very long asset label that must stay inside the node" },
    ],
    [
      { from: "press", to: "left" },
      { from: "press", to: "right" },
    ],
  );
  const spare = branch.nodes.find((node) => node.id === "spare");
  assert.equal(spare?.unlinked, true);
  assert.equal(branch.edges.length, 2);

  const nodes = Array.from({ length: 100 }, (_, index) => ({
    id: `n${index}`,
    lineId: `L${index % 4}`,
    label: `M${index}`,
  }));
  const edges = Array.from({ length: 80 }, (_, index) => ({ from: `n${index}`, to: `n${index + 1}` }));
  const field = layoutGraph(nodes, edges, [{ assetId: "n0", x: -80, y: -40 }]);
  assert.equal(field.nodes.length, 100);
  const pinned = field.nodes.find((node) => node.id === "n0");
  assert.equal(pinned?.x, -80);
  assert.equal(pinned?.y, -40);
  const spots = new Set(field.nodes.map((node) => `${node.x},${node.y}`));
  assert.equal(spots.size, 100);
  for (const node of field.nodes) {
    assert.ok(Number.isFinite(node.x) && Number.isFinite(node.y));
  }
  assert.ok(field.width > 0 && field.height > 0);
  const moved = layoutGraph(nodes, edges, [{ assetId: "n0", x: -80, y: -40 }]);
  assert.equal(moved.nodes.find((node) => node.id === "n3")?.x, field.nodes.find((node) => node.id === "n3")?.x);

  const readings = [
    { id: "p", value: 1 },
    { id: "q", value: 1 },
  ];
  const independent = layoutGraph(
    readings.map((item) => ({ id: item.id, lineId: "L1", label: item.id })),
    [],
  );
  assert.equal(independent.edges.length, 0);
  assert.ok(pointsAttr(cycle.edges[0].points).includes(","));
});

test("one poll keeps the last snapshot, backs off, and drops a stale subject", () => {
  assert.equal(nextDelay(0), 2000);
  assert.equal(nextDelay(1), 4000);
  assert.equal(nextDelay(3), 16000);
  assert.equal(nextDelay(8), 30000);
  let view = reducePoll<{ serverTime: string }>(
    { data: null, stale: false, failures: 0, hidden: false, error: null },
    { type: "success", data: { serverTime: "2026-01-01T00:00:00Z" } },
  );
  view = reducePoll(view, { type: "failure", message: "offline" });
  assert.equal(view.stale, true);
  assert.equal(view.data?.serverTime, "2026-01-01T00:00:00Z");
  assert.equal(view.failures, 1);
  view = reducePoll(view, { type: "hidden" });
  assert.equal(view.hidden, true);
  view = reducePoll(view, { type: "reset" });
  assert.equal(view.data, null);
  assert.equal(
    shouldApplySnapshot({ subject: "meena", generation: 1 }, { subject: "ravi", generation: 2 }),
    false,
  );
  assert.equal(shouldApplySnapshot({ subject: "ravi", generation: 2 }, { subject: "ravi", generation: 2 }), true);
  const ordered = attentionFirst([
    { code: "B", primary: "normal" as const },
    { code: "A", primary: "incident" as const },
    { code: "C", primary: "unknown" as const },
  ]);
  assert.deepEqual(ordered.map((item) => item.code), ["A", "C", "B"]);
});
