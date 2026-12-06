import assert from "node:assert/strict";
import test from "node:test";
import type { PhysicalCommit } from "./commit.ts";
import {
  applyDrawSingle,
  applyPutBack,
  bootPhysical,
  physicalOutbox,
  physicalState,
  resetPhysicalForTests,
  setPhysicalTransportForTests,
  settlePhysicalForTests,
} from "./runtime.ts";
import { verify, type CardId, type PhysicalState } from "./state.ts";

const memory = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  },
});

function zones(state: PhysicalState) {
  const found = new Map<CardId, string>();
  const place = (id: CardId, zone: string) => {
    assert.equal(found.has(id), false);
    found.set(id, zone);
  };
  state.drawPile.forEach((id, index) => place(id, `draw:${index}`));
  state.waitingStack.forEach((id, index) => place(id, `waiting:${index}`));
  if (state.slippedCard != null) place(state.slippedCard, "slipped");
  for (const [key, card] of Object.entries(state.table)) place(card.cardId, `table:${key}`);
  assert.equal(found.size, state.inventory.length);
  verify(state);
  return found;
}

test("a single draw commits the top card once, and putting it back is a later action", () => {
  resetPhysicalForTests();
  memory.clear();
  const opened = bootPhysical("reader-draw", 61, [10, 20, 30, 40]);
  assert.ok(opened);
  const before = {
    pile: [...opened.drawPile],
    revision: opened.revision,
    sessionId: opened.sessionId,
    orientation: { ...opened.orientations },
  };
  const top = before.pile[0]!;
  const drawn = applyDrawSingle(180);
  assert.equal(drawn.table.single?.cardId, top);
  assert.equal(drawn.table.single?.face, "up");
  assert.deepEqual(drawn.drawPile, before.pile.slice(1));
  assert.equal(drawn.orientations[String(top)], 180);
  assert.equal(drawn.orientations[String(before.pile[1])], before.orientation[String(before.pile[1])]);
  assert.equal(drawn.revision, before.revision + 1);
  assert.equal(drawn.sessionId, before.sessionId);
  assert.equal(drawn.operations.at(-1)?.kind, "single_draw");
  assert.equal(zones(drawn).get(top), "table:single");
  assert.equal(zones(drawn).get(before.pile[1]!), "draw:0");
  assert.equal(physicalOutbox().at(-1)?.operation.kind, "single_draw");
  const returned = applyPutBack();
  assert.deepEqual(returned.drawPile, before.pile);
  assert.equal(returned.table.single, undefined);
  assert.equal(returned.orientations[String(top)], 180);
  assert.equal(returned.revision, drawn.revision + 1);
  assert.notEqual(returned.revision, before.revision);
  assert.equal(returned.operations.at(-1)?.kind, "single_return_top");
  assert.notEqual(returned.operations.at(-1)?.id, drawn.operations.at(-1)?.id);
  zones(returned);
});

test("that draw is a server commit when sync can send, so it is not reversed here", async () => {
  resetPhysicalForTests();
  memory.clear();
  const sent: string[] = [];
  setPhysicalTransportForTests(async (input: PhysicalCommit) => {
    sent.push(input.operation.kind);
    return { status: "saved", revision: input.snapshot.revision };
  });
  const opened = bootPhysical("reader-draw", 62, [10, 20, 30]);
  assert.ok(opened);
  const top = opened.drawPile[0]!;
  await settlePhysicalForTests();
  const before = sent.length;
  const drawn = applyDrawSingle(0);
  await settlePhysicalForTests();
  assert.equal(drawn.table.single?.cardId, top);
  assert.equal(drawn.operations.at(-1)?.kind, "single_draw");
  assert.ok(sent.slice(before).includes("single_draw"));
  assert.equal([...memory.keys()].every((key) => key.startsWith("solace-physical-v1:")), true);
  resetPhysicalForTests();
  const reloaded = bootPhysical("reader-draw", 62, [10, 20, 30]);
  assert.equal(reloaded?.table.single?.cardId, top);
  assert.deepEqual(reloaded?.drawPile, opened.drawPile.slice(1));
  assert.equal(reloaded?.revision, drawn.revision);
  assert.equal(physicalState()?.operations.at(-1)?.kind, "single_draw");
  if (reloaded) zones(reloaded);
});
