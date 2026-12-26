import assert from "node:assert/strict";
import test from "node:test";
import { pipelineBlocksActivation, pipelineStatusLabel } from "./pipeline.ts";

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
