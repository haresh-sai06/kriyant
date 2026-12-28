import assert from "node:assert/strict";
import test from "node:test";
import { activationHeadline, replayNotice, visibleTimeline } from "./activation.ts";

test("an empty replay is not treated as proof", () => {
  assert.match(replayNotice(0), /does not prove/);
  assert.equal(replayNotice(1).includes("does not prove"), false);
});

test("the timeline stays collapsed until asked", () => {
  const points = [
    { observedAt: "t0", value: "1", quality: "good" },
    { observedAt: "t1", value: "9", quality: "good", wouldOpen: true },
    { observedAt: "t2", value: "9", quality: "bad", reset: "quality_bad" },
  ];
  assert.equal(visibleTimeline(points, false).length, 2);
  assert.equal(visibleTimeline(points, true).length, 3);
});

test("activation copy keeps demo limits distinct from a running revision", () => {
  assert.match(activationHeadline({ acceptable: true, demoReference: true, activatedRevision: null }), /Demo reference/);
  assert.match(activationHeadline({ acceptable: false, activatedRevision: null }), /not ready/);
  assert.match(activationHeadline({ acceptable: true, activatedRevision: 4 }), /Revision 4 is active/);
});
