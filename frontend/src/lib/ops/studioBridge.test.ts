import assert from "node:assert/strict";
import test from "node:test";
import { LIVE_STUDIO_BRIDGE_CONNECTED, STUDIO_BRIDGE_DEFAULT, bridgeStatusLabel } from "./studioBridge.ts";

test("the Studio bridge stays off unless a fixture mode is shown", () => {
  assert.equal(STUDIO_BRIDGE_DEFAULT, "off");
  assert.equal(LIVE_STUDIO_BRIDGE_CONNECTED, false);
  assert.match(bridgeStatusLabel("off"), /off/);
  assert.match(bridgeStatusLabel("fixture"), /not connected/);
  assert.match(bridgeStatusLabel("refused"), /refused/);
});
