import assert from "node:assert/strict";
import test, { describe } from "node:test";
import {
  applyCut,
  applyDeliver,
  applyDrawSingle,
  applyDrawWaiting,
  applyFlip,
  applyPhysicalMotionShuffle,
  applyPutBack,
  applyReturnWaiting,
  applyStage,
  bootPhysical,
  peekPhysical,
  physicalOutbox,
  physicalPause,
  physicalState,
  resetPhysicalForTests,
  startFreshPhysical,
} from "./runtime.ts";
import {
  cut,
  cutIndex,
  deliverNext,
  drawSingle,
  drawWaiting,
  flipFirst,
  newState,
  putBackSingle,
  returnLatestWaiting,
  stageFirst,
  verify,
  type CardId,
  type PhysicalState,
} from "./state.ts";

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
    clear: () => memory.clear(),
  },
});

const SIZES = [1, 2, 5, 52, 78, 91] as const;

function ids(count: number): CardId[] {
  return Array.from({ length: count }, (_, index) => index * 17 + 101);
}

function key(owner: string, deckId: number) {
  return `solace-physical-v1:${owner}:${deckId}`;
}

function zones(state: PhysicalState) {
  const found = new Map<CardId, string>();
  const place = (id: CardId, zone: string) => {
    assert.equal(found.has(id), false, `${id} is already in ${found.get(id)}`);
    found.set(id, zone);
  };
  state.drawPile.forEach((id, index) => place(id, `draw:${index}`));
  state.waitingStack.forEach((id, index) => place(id, `waiting:${index}`));
  if (state.slippedCard != null) place(state.slippedCard, "slipped");
  for (const [slot, card] of Object.entries(state.table)) place(card.cardId, `table:${slot}`);
  assert.deepEqual([...found.keys()].sort((a, b) => a - b), [...state.inventory].sort((a, b) => a - b));
  verify(state);
  return found;
}

function open(owner: string, deckId: number, count: number) {
  memory.delete(key(owner, deckId));
  resetPhysicalForTests();
  const opened = bootPhysical(owner, deckId, ids(count));
  assert.ok(opened);
  assert.equal(physicalPause(), null);
  assert.equal(opened.inventory.length, count);
  assert.deepEqual([...opened.inventory].sort((a, b) => a - b), ids(count));
  assert.equal(opened.drawPile.length, count);
  zones(opened);
  return opened;
}

function reload(owner: string, deckId: number, count: number) {
  const expected = physicalState();
  assert.ok(expected);
  const pending = physicalOutbox().map((item) => item.operation.id);
  resetPhysicalForTests();
  const again = bootPhysical(owner, deckId, ids(count));
  assert.ok(again);
  assert.equal(physicalPause(), null);
  assert.equal(again.sessionId, expected.sessionId);
  assert.equal(again.revision, expected.revision);
  assert.equal(again.mode, expected.mode);
  assert.deepEqual(again.drawPile, expected.drawPile);
  assert.deepEqual(again.waitingStack, expected.waitingStack);
  assert.deepEqual(again.drawHistory, expected.drawHistory);
  assert.deepEqual(again.table, expected.table);
  assert.equal(again.slippedCard, expected.slippedCard);
  assert.deepEqual(again.orientations, expected.orientations);
  assert.deepEqual(physicalOutbox().map((item) => item.operation.id), pending);
  const peeked = peekPhysical(owner, deckId);
  assert.deepEqual(peeked?.drawPile, again.drawPile);
  assert.deepEqual(peeked?.waitingStack, again.waitingStack);
  assert.deepEqual(peeked?.table, again.table);
  assert.equal(peeked?.mode, again.mode);
  zones(again);
  return again;
}

function finishCollected(count: number) {
  const history = physicalState()!.drawHistory;
  assert.equal(history.length, count);
  const staged = applyStage();
  assert.equal(staged.mode, "revealing");
  assert.equal(staged.table["spread:1"]?.cardId, history[0]);
  assert.equal(staged.table["spread:1"]?.face, "down");
  assert.equal(staged.waitingStack.length, count - 1);
  const revealed = applyFlip();
  assert.equal(revealed.table["spread:1"]?.face, "up");
  for (let position = 2; position <= count; position += 1) {
    const dealt = applyDeliver();
    assert.equal(dealt.table[`spread:${position}`]?.cardId, history[position - 1]);
    assert.equal(dealt.table[`spread:${position}`]?.face, "up");
    assert.equal(dealt.table[`spread:${position}`]?.drawIndex, position);
  }
  const done = physicalState()!;
  assert.equal(done.mode, "complete");
  assert.equal(done.waitingStack.length, 0);
  assert.equal(Object.keys(done.table).length, count);
  zones(done);
  return done;
}

function lay(count: number) {
  for (let index = 0; index < count; index += 1) applyDrawWaiting();
  return finishCollected(count);
}

describe("unusual physical deck sizes", { concurrency: 1 }, () => {
  test("empty and invalid inventories are rejected and not stored", () => {
    resetPhysicalForTests();
    memory.delete(key("reader-size", 1));
    assert.throws(() => newState(4, "empty", []), /Invalid physical inventory/);
    assert.throws(() => newState(4, "dup", [5, 5]), /Invalid physical inventory/);
    assert.throws(() => newState(0, "session", [5]), /Invalid session/);
    assert.throws(() => newState(4, " ", [5]), /Invalid session/);
    assert.throws(() => bootPhysical("reader-size", 1, []), /Invalid physical inventory/);
    assert.throws(() => bootPhysical("reader-size", 1, [5, 5]), /Invalid physical inventory/);
    assert.throws(() => bootPhysical("reader-size", 0, [5]), /Invalid session/);
    assert.equal(memory.has(key("reader-size", 1)), false);
    assert.equal(memory.has(key("reader-size", 0)), false);
    assert.equal(physicalState(), null);

    const pile = newState(4, "bad-cut", [1, 2, 3]);
    assert.throws(() => cut(pile, "zero", 0), /Invalid physical cut/);
    assert.throws(() => cut(pile, "end", 3), /Invalid physical cut/);
    assert.equal(pile.revision, 0);
    const only = drawWaiting(newState(4, "empty-draw", [9]), "only");
    assert.throws(() => drawWaiting(only, "again"), /Empty deck/);
    assert.throws(() => stageFirst(only, "over", 2), /Incomplete spread/);
    assert.deepEqual(only.waitingStack, [9]);
    assert.deepEqual(only.drawPile, []);
    zones(only);
  });

  test("one card boots without a shuffle, and cut or shuffle does not move it", () => {
    const opened = open("reader-size", 11, 1);
    assert.deepEqual(opened.drawPile, ids(1));
    assert.equal(opened.revision, 0);
    assert.equal(opened.operations.length, 0);
    assert.equal(physicalOutbox().length, 0);
    assert.equal(cutIndex(1, 0.5), 0);
    const uncut = applyCut(opened.drawPile, 0.5);
    assert.equal(uncut, opened);
    const unshuffled = applyPhysicalMotionShuffle({
      before: opened.drawPile,
      style: "original",
      ratio: 0.5,
      turn: 1,
      seed: 1,
    });
    assert.equal(unshuffled, opened);
    assert.equal(physicalOutbox().length, 0);

    const drawn = applyDrawSingle(180);
    assert.equal(drawn.table.single?.cardId, ids(1)[0]);
    assert.equal(drawn.orientations[String(ids(1)[0])], 180);
    assert.deepEqual(drawn.drawPile, []);
    assert.equal(zones(drawn).get(ids(1)[0]), "table:single");
    assert.throws(() => applyCut([], 0.4), /Deck not ready/);
    const returned = applyPutBack();
    assert.deepEqual(returned.drawPile, ids(1));
    assert.equal(returned.mode, "ready");
    assert.equal(returned.orientations[String(ids(1)[0])], 180);
    reload("reader-size", 11, 1);

    const waiting = applyDrawWaiting();
    assert.deepEqual(waiting.waitingStack, ids(1));
    assert.equal(waiting.mode, "collecting");
    const quiet = applyCut([], 0.2);
    assert.equal(quiet.waitingStack.length, 1);
    assert.equal(quiet.revision, waiting.revision);
    assert.throws(() => applyDrawWaiting(), /Empty deck/);
    assert.throws(() => stageFirst(physicalState()!, "over", 2), /Incomplete spread/);
    const back = applyReturnWaiting();
    assert.deepEqual(back.drawPile, ids(1));
    assert.equal(back.mode, "ready");
    const laid = lay(1);
    assert.equal(laid.table["spread:1"]?.face, "up");
    assert.throws(() => applyDeliver(), /First not revealed/);
    reload("reader-size", 11, 1);

    const fresh = startFreshPhysical(ids(1), 11);
    assert.ok(fresh);
    assert.notEqual(fresh.sessionId, opened.sessionId);
    assert.deepEqual(fresh.drawPile, ids(1));
    assert.equal(fresh.operations.length, 0);
    assert.equal(physicalOutbox().length, 0);
    const stored = JSON.parse(memory.get(key("reader-size", 11)) ?? "{}") as { supersede?: boolean; outbox?: unknown[] };
    assert.equal(stored.supersede, true);
    assert.deepEqual(stored.outbox, []);
    reload("reader-size", 11, 1);
  });

  test("two cards can cut and can fill a two-card layout, not a third card", () => {
    const opened = open("reader-size", 12, 2);
    assert.equal(opened.operations.filter((item) => item.meta.attribution === "system_initial_preparation").length, 1);
    const before = [...opened.drawPile];
    const cutPile = applyCut(before, 0.5);
    assert.deepEqual(cutPile.drawPile, [before[1], before[0]]);
    assert.notEqual(cutPile.revision, opened.revision);
    zones(cutPile);
    const shuffled = applyPhysicalMotionShuffle({
      before: cutPile.drawPile,
      style: "original",
      ratio: 0.5,
      turn: 1,
      seed: 4,
    });
    assert.ok(shuffled.revision > cutPile.revision);
    zones(shuffled);

    applyDrawWaiting();
    applyDrawWaiting();
    const held = physicalState()!;
    assert.deepEqual(held.drawPile, []);
    assert.equal(held.waitingStack.length, 2);
    const quiet = applyCut([], 0.5);
    assert.equal(quiet, held);
    assert.throws(() => applyDrawWaiting(), /Empty deck/);
    assert.throws(() => stageFirst(held, "over", 3), /Incomplete spread/);
    const latest = held.waitingStack[1];
    const returned = applyReturnWaiting();
    assert.equal(returned.drawPile[0], latest);
    assert.equal(returned.waitingStack.length, 1);
    applyDrawWaiting();
    const laid = finishCollected(2);
    assert.throws(() => applyDeliver(), /First not revealed/);
    reload("reader-size", 12, 2);
  });

  test("an odd five-card deck stages only the cards that were drawn", () => {
    const opened = open("reader-size", 15, 5);
    const before = [...opened.drawPile];
    const cutPile = applyCut(before, 0.4);
    assert.notDeepEqual(cutPile.drawPile, before);
    assert.deepEqual([...cutPile.drawPile].sort((a, b) => a - b), [...before].sort((a, b) => a - b));
    const top = cutPile.drawPile[0]!;
    const drawn = applyDrawSingle(0);
    assert.equal(drawn.table.single?.cardId, top);
    const returned = applyPutBack();
    assert.equal(returned.drawPile[0], top);
    zones(returned);

    const pile = [...returned.drawPile];
    applyDrawWaiting();
    applyDrawWaiting();
    applyDrawWaiting();
    const left = physicalState()!.drawPile;
    assert.equal(left.length, 2);
    const narrowed = applyCut(left, 0.5);
    assert.deepEqual(narrowed.drawPile, [left[1], left[0]]);
    assert.deepEqual(narrowed.waitingStack, pile.slice(0, 3));
    applyDrawWaiting();
    const oneLeft = physicalState()!;
    assert.equal(oneLeft.drawPile.length, 1);
    const skipped = applyCut(oneLeft.drawPile, 0.8);
    assert.equal(skipped, oneLeft);
    const unshuffled = applyPhysicalMotionShuffle({
      before: oneLeft.drawPile,
      style: "overhand",
      ratio: 0.4,
      turn: 1,
      seed: 9,
    });
    assert.equal(unshuffled, oneLeft);
    applyDrawWaiting();
    assert.throws(() => applyDrawWaiting(), /Empty deck/);
    assert.throws(() => stageFirst(physicalState()!, "over", 6), /Incomplete spread/);
    const laid = finishCollected(5);
    assert.equal(laid.drawPile.length, 0);
    assert.equal(Object.keys(laid.table).length, 5);
    reload("reader-size", 15, 5);
  });

  for (const count of [52, 78, 91]) {
    test(`a ${count}-card deck keeps every card in one zone after a cut, a short spread, and a reload`, () => {
      const opened = open("reader-size", 100 + count, count);
      const before = [...opened.drawPile];
      const cutPile = applyCut(before, 0.37);
      assert.equal(cutPile.drawPile.length, count);
      assert.notDeepEqual(cutPile.drawPile, before);
      assert.deepEqual([...cutPile.drawPile].sort((a, b) => a - b), ids(count));
      const top = cutPile.drawPile[0]!;
      applyDrawSingle(180);
      const returned = applyPutBack();
      assert.equal(returned.drawPile[0], top);
      assert.equal(returned.orientations[String(top)], 180);
      const drawn = [...returned.drawPile.slice(0, 3)];
      applyDrawWaiting();
      const undone = applyReturnWaiting();
      assert.equal(undone.drawPile[0], drawn[0]);
      assert.equal(undone.waitingStack.length, 0);
      applyDrawWaiting();
      applyDrawWaiting();
      applyDrawWaiting();
      const laid = finishCollected(3);
      assert.deepEqual(
        [laid.table["spread:1"]?.cardId, laid.table["spread:2"]?.cardId, laid.table["spread:3"]?.cardId],
        drawn,
      );
      assert.equal(laid.drawPile.length, count - 3);
      zones(laid);
      reload("reader-size", 100 + count, count);

      let reducer = newState(100 + count, `reducer-${count}`, ids(count));
      reducer = putBackSingle(drawSingle(reducer, "single", 180), "back");
      assert.equal(reducer.drawPile[0], ids(count)[0]);
      for (let index = 0; index < count; index += 1) reducer = drawWaiting(reducer, `draw-${index}`);
      assert.throws(() => drawWaiting(reducer, "more"), /Empty deck/);
      assert.throws(() => stageFirst(reducer, "over", count + 1), /Incomplete spread/);
      const latest = reducer.waitingStack.at(-1);
      reducer = returnLatestWaiting(reducer, "return");
      assert.equal(reducer.drawPile[0], latest);
      reducer = drawWaiting(reducer, "redraw");
      reducer = stageFirst(reducer, "stage", count);
      reducer = flipFirst(reducer, "flip");
      for (let position = 2; position <= count; position += 1) reducer = deliverNext(reducer, `deal-${position}`, position);
      assert.equal(reducer.mode, "complete");
      assert.equal(reducer.drawPile.length, 0);
      assert.equal(Object.keys(reducer.table).length, count);
      zones(reducer);
      assert.throws(() => deliverNext(reducer, "extra", count + 1), /First not revealed/);
    });
  }
});
