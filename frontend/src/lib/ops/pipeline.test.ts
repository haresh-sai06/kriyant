import assert from "node:assert/strict";
import test from "node:test";
import {
  addStepAfter,
  connectNodes,
  fitScale,
  graphsEqual,
  hasCycle,
  layoutFlow,
  moveEarlier,
  nextUnresolved,
  patchNode,
  pipelineBlocksActivation,
  pipelineStatusLabel,
  recordKindLabel,
  removeNode,
  supportFor,
  technicianSummary,
} from "./pipeline.ts";

test("proposal status labels stay explicit", () => {
  assert.equal(pipelineStatusLabel("needs_clarification"), "Needs clarification");
  assert.equal(pipelineStatusLabel("waiting_baseline"), "Waiting for baseline");
  assert.equal(pipelineStatusLabel("draft"), "Draft");
  assert.equal(pipelineStatusLabel("blocked"), "Blocked");
});

test("activation and side effects stay blocked", () => {
  assert.equal(pipelineBlocksActivation(["activate", "incident", "mock_erp", "parameter_write"]), true);
  assert.equal(pipelineBlocksActivation(["incident"]), false);
});

test("summary and runtime follow the graph", () => {
  const graph = {
    nodes: [
      { id: "vibSrc", kind: "signal_source", metric: "vibration_rms", unit: "mm/s" },
      { id: "vibGood", kind: "quality_gate" },
      { id: "vibHigh", kind: "sustained_above", durationS: 300, limitRef: "lim-1" },
      { id: "open", kind: "incident" },
    ],
    edges: [
      { from: "vibSrc", to: "vibGood" },
      { from: "vibGood", to: "vibHigh" },
      { from: "vibHigh", to: "open" },
    ],
  };
  assert.equal(
    technicianSummary(graph),
    "When good vibration readings stay above the reviewed limit for five minutes, open an incident.",
  );
  assert.equal(supportFor("sustained_above").runs, false);
  assert.equal(supportFor("incident").support, "unsupported");
  assert.equal(supportFor("linear_trend").support, "advisory");
  assert.equal(technicianSummary({ nodes: [{ id: "a", kind: "quality_gate" }], edges: [] }).includes("does not open an incident"), true);
});

test("edits, undo shape, cycle, and left-to-right layout", () => {
  const base = { nodes: [{ id: "src", kind: "signal_source" }], edges: [] };
  const added = addStepAfter(base, "src", "quality_gate");
  assert.equal(added.edges.length, 1);
  assert.equal(graphsEqual(removeNode(added, added.nodes[1].id), { nodes: base.nodes, edges: [] }), true);
  const linked = connectNodes(added, "src", added.nodes[1].id);
  assert.equal(linked.edges.length, 1);
  const patched = patchNode(linked, added.nodes[1].id, { text: "kept" });
  assert.equal(patched.nodes[1].text, "kept");
  assert.equal(patched.nodes[1].kind, "quality_gate");
  const ordered = moveEarlier({ nodes: patched.nodes, edges: patched.edges }, patched.nodes[1].id);
  assert.equal(ordered.nodes[0].kind, "quality_gate");
  const cycle = connectNodes(ordered, ordered.nodes[0].id, ordered.nodes[1].id);
  const back = connectNodes(cycle, ordered.nodes[1].id, ordered.nodes[0].id);
  assert.equal(hasCycle(back), true);
  const laid = layoutFlow(added);
  const source = laid.nodes.find((node) => node.id === "src");
  const gate = laid.nodes.find((node) => node.id !== "src");
  assert.ok(source && gate && source.x < gate.x);
  assert.equal(fitScale(800, 400, 400, 400), 0.5);
  assert.equal(recordKindLabel("analysis"), "Analysis job");
  assert.equal(recordKindLabel("rejected"), "Rejected revision");
  assert.equal(nextUnresolved([{ pipelineId: "p", assetId: "a", assetCode: "M", lineId: "L", revision: 1, status: "draft", plannerLabel: null, reason: null, demo: true, sourceIdentity: "simulator", activated: false, activatedRevision: null }]), null);
  assert.equal(nextUnresolved([{ pipelineId: "p", assetId: "a", assetCode: "M", lineId: "L", revision: 1, status: "needs_clarification", plannerLabel: null, reason: null, demo: true, sourceIdentity: "simulator", activated: false, activatedRevision: null }])?.pipelineId, "p");
});
