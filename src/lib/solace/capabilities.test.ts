import assert from "node:assert/strict";
import test from "node:test";
import { capabilityFromBackup } from "./capabilities.ts";

test("a backup cannot turn reading context on", () => {
  assert.equal(capabilityFromBackup({ reading: true, observations: true, collaboration: true }), false);
  assert.equal(capabilityFromBackup("on"), false);
  assert.equal(capabilityFromBackup(undefined), false);
});
