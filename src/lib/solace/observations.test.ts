import assert from "node:assert/strict";
import test from "node:test";
import { observationEligible, type ObservationInput } from "./observations.ts";

const open: ObservationInput = {
  ai: true,
  reading: true,
  observations: true,
  lookup: true,
  foreground: true,
  quiet: false,
  busy: false,
  hearing: false,
  speaking: false,
  dragging: false,
  modal: false,
  composing: false,
  budgetLeft: 1,
  seen: false,
  evidenceIds: ["edge-1"],
};

test("observations stay silent unless every gate is open", () => {
  assert.equal(observationEligible({ ...open, observations: false }).dispatch, false);
  assert.equal(observationEligible({ ...open, reading: false }).dispatch, false);
  assert.equal(observationEligible({ ...open, evidenceIds: [] }).dispatch, false);
  assert.equal(observationEligible({ ...open, dragging: true }).dispatch, false);
  assert.equal(observationEligible({ ...open, hearing: true }).dispatch, false);
  assert.equal(observationEligible({ ...open, budgetLeft: 0 }).dispatch, false);
  assert.equal(observationEligible(open).dispatch, true);
});
