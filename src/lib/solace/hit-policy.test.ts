import assert from "node:assert/strict";
import test from "node:test";
import { hitPolicy } from "./hit-policy.ts";

test("a faded transcript does not own the table, and a modal owns everything", () => {
  assert.deepEqual(hitPolicy("table"), { transcript: false, background: false, composer: true, anchor: true, handle: true });
  assert.equal(hitPolicy("chat").transcript, true);
  assert.equal(hitPolicy("chat").composer, true);
  assert.deepEqual(hitPolicy("chat", true), { transcript: false, background: false, composer: false, anchor: false, handle: false });
});
