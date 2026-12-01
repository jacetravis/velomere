import assert from "node:assert/strict";
import test from "node:test";
import { catalogMembership, drawSingle, membershipQuiescent, newState, replayOperation, verify } from "./state.ts";

test("catalog membership keeps the shuffled order and can be replayed", () => {
  const ready = newState(3, "session", [10, 30, 20]);
  assert.equal(membershipQuiescent(ready), true);
  const next = catalogMembership(ready, "catalog-1", [30, 20, 40]);
  assert.deepEqual(next.drawPile, [30, 20, 40]);
  assert.deepEqual(next.inventory, [30, 20, 40]);
  assert.equal(next.orientations["10"], undefined);
  assert.equal(next.orientations["40"], 0);
  assert.equal(next.orientations["30"], 0);
  verify(next);
  const operation = next.operations.at(-1);
  assert.ok(operation);
  const replayed = replayOperation(ready, operation);
  assert.deepEqual(replayed.drawPile, next.drawPile);
  assert.equal(replayed.operations.at(-1)?.afterHash, operation.afterHash);
});

test("catalog membership waits while a card is out", () => {
  const drawn = drawSingle(newState(3, "session", [1, 2, 3]), "draw", 0);
  assert.equal(membershipQuiescent(drawn), false);
  assert.throws(() => catalogMembership(drawn, "catalog-2", [1, 2, 3]), /reading is still open/i);
});
