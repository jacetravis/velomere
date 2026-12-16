import assert from "node:assert/strict";
import test from "node:test";
import { createSyncGate } from "./library-sync-gate.ts";

test("a library push is skipped only while the pushed revision is still current", () => {
  const gate = createSyncGate();
  assert.equal(gate.current(), false);
  gate.notePushed(gate.capture());
  assert.equal(gate.current(), true);
  gate.noteEdit();
  assert.equal(gate.current(), false);
  const epoch = gate.capture();
  gate.noteEdit();
  gate.notePushed(epoch);
  assert.equal(gate.current(), false);
  gate.notePushed(gate.capture());
  assert.equal(gate.current(), true);
});

test("an account change forgets the previous library revision", () => {
  const gate = createSyncGate();
  gate.notePushed(gate.capture());
  gate.reset();
  assert.equal(gate.current(), false);
});
