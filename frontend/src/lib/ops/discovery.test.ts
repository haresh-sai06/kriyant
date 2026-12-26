import assert from "node:assert/strict";
import test from "node:test";

import { deviceBucket, plantHref, sparklinePath, type ReviewDevice } from "./discovery.ts";

test("plant links keep the discovery filter", () => {
  assert.equal(plantHref("run/1", "needs mapping"), "/ops/plant?discovery=run%2F1&bucket=needs+mapping");
});

test("sparkline uses finite numbers only", () => {
  const path = sparklinePath([1, Number.NaN, 3]);
  assert.equal(path.startsWith("M"), true);
  assert.equal(path.includes("NaN"), false);
  assert.equal(sparklinePath([]), "");
});

test("unresolved devices stay in the mapping bucket", () => {
  const device: ReviewDevice = {
    deviceKey: "AX2",
    displayLabel: "AX2",
    suggestedClass: null,
    mappedTags: [],
    unresolvedIssues: ["AX2_X"],
    candidates: [
      {
        candidateId: "c",
        revision: 1,
        deviceKey: "AX2",
        tagKey: "AX2_X",
        displayLabel: "AX2",
        rawPath: "AX2/AX2_X",
        declaredUnit: null,
        canonical: null,
        canonicalUnit: null,
        band: "unresolved",
        issues: ["opaque_tag"],
        question: null,
        reason: null,
        include: false,
        mappingState: "unmatched",
        examples: [],
        suggestedClass: null,
      },
    ],
  };
  assert.equal(deviceBucket(device, false), "mapping");
});
