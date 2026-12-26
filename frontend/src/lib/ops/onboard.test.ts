import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { needsResume, selectableSources, setupHref, validateMappingText, wizardStep } from "./onboard.ts";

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
  assert.equal(wizard.includes("Test again"), true);
});

test("only installed fixture adapters are selectable", () => {
  const sources = selectableSources([
    { id: "mqtt-press-fixture", adapter: "mqtt", label: "MQTT fixture", sourceRef: "fixture:mqtt-press", note: "Local.", installed: true },
    { id: "hidden", adapter: "mqtt", label: "Hidden", sourceRef: "fixture:hidden", note: "Off.", installed: false },
  ]);
  assert.deepEqual(sources.map((item) => item.id), ["simulator", "mqtt-press-fixture"]);
  const missing = validateMappingText("[{\"deviceKey\":\"press-1\",\"tag\":\"vibration_rms\"}]");
  assert.equal(missing.points.length, 0);
  assert.match(missing.errors[0], /unit/);
  const good = validateMappingText("[{\"deviceKey\":\"press-1\",\"tag\":\"vibration_rms\",\"unit\":\"mm/s\",\"scale\":0.1,\"quality\":\"bad\"}]");
  assert.equal(good.errors.length, 0);
  assert.equal(good.points[0]?.quality, "bad");
});
