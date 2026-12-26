import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { needsResume, setupHref, wizardStep } from "./onboard.ts";

test("wizard step follows the stored lifecycle", () => {
  assert.equal(wizardStep(undefined), 1);
  assert.equal(wizardStep("named"), 2);
  assert.equal(wizardStep("tested"), 3);
  assert.equal(wizardStep("discovering"), 3);
  assert.equal(wizardStep("discovered"), 4);
  assert.equal(wizardStep("observing"), 5);
  assert.equal(wizardStep("needs_mapping"), 5);
});

test("setup links use the connection id and do not store secrets", () => {
  assert.equal(setupHref("abc"), "/ops/onboard/abc");
  assert.equal(needsResume("named"), true);
  assert.equal(needsResume("discovered"), false);
  const wizard = readFileSync(new URL("../../components/ops/ConnectionWizard.tsx", import.meta.url), "utf8");
  assert.equal(wizard.includes("localStorage"), false);
  assert.equal(wizard.includes("sessionStorage"), false);
  assert.equal(wizard.includes("password"), false);
});
