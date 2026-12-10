import assert from "node:assert/strict";
import test from "node:test";
import { openSavedReading } from "../journal/reading-snapshot.ts";
import { planPhysicalShuffle } from "./motion/mechanics.ts";
import type { ShuffleStyle } from "./motion/events.ts";
import {
  applyDrawSingle,
  applyPhysicalMotionShuffle,
  applyPutBack,
  bootPhysical,
  physicalState,
  resetPhysicalForTests,
} from "./runtime.ts";
import {
  acceptSlip,
  cut,
  cutIndex,
  deliverNext,
  drawSingle,
  drawWaiting,
  ejectSlip,
  flipFirst,
  motionShuffle,
  newState,
  putBackSingle,
  replayOperation,
  returnLatestWaiting,
  returnUntappedSlip,
  sampleHash,
  stageFirst,
  verify,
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
  },
});

const IDS = [1, 2, 3, 4, 5, 6];

function sameCards(state: PhysicalState) {
  const placed = Object.values(state.table).map((item) => item.cardId);
  const slipped = state.slippedCard == null ? [] : [state.slippedCard];
  const actual = [...state.drawPile, ...state.waitingStack, ...placed, ...slipped];
  assert.deepEqual([...actual].sort((a, b) => a - b), [...state.inventory].sort((a, b) => a - b));
  assert.equal(new Set(actual).size, state.inventory.length);
  verify(state);
}

test("a draw reveals the card that is already there", () => {
  const saved = openSavedReading({
    id: "saved-1",
    cardId: 7,
    cardName: "The Star",
    orientation: "reversed",
    notes: "",
    meaningSnapshot: "kept",
    deckId: 4,
  });
  let upright = newState(4, "upright-loop", IDS);
  const uprightTop = upright.drawPile[0]!;
  for (let n = 0; n < 100; n += 1) {
    upright = drawSingle(upright, `u-draw-${n}`);
    assert.equal(upright.table.single?.face, "up");
    assert.equal(upright.orientations[String(uprightTop)], 0);
    assert.equal(upright.operations.at(-1)?.meta.side, undefined);
    upright = putBackSingle(upright, `u-back-${n}`);
    assert.equal(upright.drawPile[0], uprightTop);
    assert.equal(upright.orientations[String(uprightTop)], 0);
    sameCards(upright);
  }

  let reversed = newState(4, "reversed-loop", IDS);
  const reversedTop = reversed.drawPile[0]!;
  reversed.orientations[String(reversedTop)] = 180;
  for (let n = 0; n < 100; n += 1) {
    reversed = drawSingle(reversed, `r-draw-${n}`);
    assert.equal(reversed.table.single?.face, "up");
    assert.equal(reversed.orientations[String(reversedTop)], 180);
    reversed = putBackSingle(reversed, `r-back-${n}`);
    assert.equal(reversed.drawPile[0], reversedTop);
    assert.equal(reversed.orientations[String(reversedTop)], 180);
    sameCards(reversed);
  }
  assert.equal(saved.lines[0]?.angle, 180);
  assert.equal(saved.lines[0]?.cardName, "The Star");
});

test("an old draw that recorded a side still replays, and a new draw does not invent one", () => {
  const forced = drawSingle(newState(4, "legacy", IDS), "old-draw", 180);
  assert.equal(forced.orientations["1"], 180);
  assert.equal(forced.operations.at(-1)?.meta.side, 180);
  const replayed = replayOperation(newState(4, "legacy", IDS), forced.operations.at(-1)!);
  assert.equal(replayed.orientations["1"], 180);
  assert.equal(sampleHash(replayed), forced.operations.at(-1)?.afterHash);

  let turned = newState(4, "legacy-upright", IDS);
  turned.orientations["1"] = 180;
  const cleared = drawSingle(turned, "old-upright", 0);
  assert.equal(cleared.orientations["1"], 0);
  let again = newState(4, "legacy-upright", IDS);
  again.orientations["1"] = 180;
  const replayCleared = replayOperation(again, cleared.operations.at(-1)!);
  assert.equal(replayCleared.orientations["1"], 0);
  assert.equal(sampleHash(replayCleared), cleared.operations.at(-1)?.afterHash);

  const fresh = drawSingle(newState(4, "fresh", IDS), "new-draw");
  assert.equal(fresh.operations.at(-1)?.meta.side, undefined);
  assert.equal(fresh.orientations["1"], 0);
  const replayFresh = replayOperation(newState(4, "fresh", IDS), fresh.operations.at(-1)!);
  assert.equal(replayFresh.orientations["1"], 0);
  assert.equal(sampleHash(replayFresh), fresh.operations.at(-1)?.afterHash);
});

test("a slip, a cut, a waiting stack, and a spread keep each card's orientation", () => {
  let state = newState(4, "handling", IDS);
  state.orientations["1"] = 180;
  state.orientations["4"] = 180;
  const start = newState(4, "handling", IDS);
  start.orientations["1"] = 180;
  start.orientations["4"] = 180;

  state = ejectSlip(state, "slip", 0);
  state = returnUntappedSlip(state, "unslip");
  assert.equal(state.orientations["1"], 180);
  state = ejectSlip(state, "slip-2", 0);
  state = acceptSlip(state, "take", "single");
  assert.equal(state.table.single?.face, "up");
  assert.equal(state.orientations["1"], 180);
  assert.equal(state.operations.at(-1)?.meta.side, undefined);
  state = putBackSingle(state, "return");
  state = drawSingle(state, "redraw");
  assert.equal(state.orientations["1"], 180);
  state = putBackSingle(state, "return-2");

  const cutAt = cutIndex(state.drawPile.length, 0.5);
  state = cut(state, "cut", cutAt);
  assert.equal(state.orientations["1"], 180);
  assert.equal(state.orientations["4"], 180);

  state = drawWaiting(state, "wait");
  state = returnLatestWaiting(state, "unwait");
  assert.equal(state.orientations["1"], 180);

  for (let index = 0; index < IDS.length; index += 1) state = drawWaiting(state, `collect-${index}`);
  state = stageFirst(state, "stage", IDS.length);
  assert.equal(state.table["spread:1"]?.face, "down");
  assert.equal(state.orientations["1"], 180);
  state = flipFirst(state, "flip");
  assert.equal(state.table["spread:1"]?.face, "up");
  assert.equal(state.orientations["1"], 180);
  for (let position = 2; position <= IDS.length; position += 1) state = deliverNext(state, `deal-${position}`, position);
  assert.equal(state.mode, "complete");
  assert.equal(state.orientations["1"], 180);
  assert.equal(state.orientations["4"], 180);
  sameCards(state);

  const replayed = state.operations.reduce((cursor, operation) => replayOperation(cursor, operation), start);
  assert.deepEqual(replayed.orientations, state.orientations);
  assert.deepEqual(replayed.drawPile, state.drawPile);
  assert.equal(replayed.table["spread:1"]?.face, "up");
  assert.equal(sampleHash(replayed), sampleHash(state));
});

test("only a table wash turns cards, and only when reversals are allowed", () => {
  const opened = newState(4, "wash", IDS);
  const turned = planPhysicalShuffle({
    style: "table_wash",
    before: opened.drawPile,
    seed: 4,
    reversals: true,
    originalDeckCount: IDS.length,
  });
  assert.ok(turned.flipped && turned.flipped.length > 0 && turned.flipped.length < IDS.length);
  const plain = planPhysicalShuffle({
    style: "table_wash",
    before: opened.drawPile,
    seed: 4,
    originalDeckCount: IDS.length,
  });
  assert.equal(plain.flipped, undefined);
  assert.deepEqual(plain.afterOrder, turned.afterOrder);
  const again = planPhysicalShuffle({
    style: "table_wash",
    before: opened.drawPile,
    seed: 4,
    reversals: true,
    originalDeckCount: IDS.length,
  });
  assert.deepEqual(again.flipped, turned.flipped);
  assert.deepEqual(again.afterOrder, turned.afterOrder);

  const washed = motionShuffle(opened, "wash", turned);
  for (const id of IDS) {
    const expected = turned.flipped?.includes(id) ? 180 : 0;
    assert.equal(washed.orientations[String(id)], expected);
  }
  sameCards(washed);
  const replayed = replayOperation(newState(4, "wash", IDS), washed.operations.at(-1)!);
  assert.deepEqual(replayed.drawPile, washed.drawPile);
  assert.deepEqual(replayed.orientations, washed.orientations);
  assert.equal(sampleHash(replayed), washed.operations.at(-1)?.afterHash);

  const grips: ShuffleStyle[] = ["original", "overhand", "riffle_bridge", "hindu", "three_packet_cut"];
  for (const style of grips) {
    const planned = planPhysicalShuffle({
      style,
      before: opened.drawPile,
      seed: 4,
      ratio: 0.4,
      reversals: true,
      originalDeckCount: IDS.length,
      ...(style === "overhand" ? { packetSizes: [1, 1, 1, 1, 1, 1] } : {}),
    });
    assert.equal(planned.flipped, undefined, style);
    let marked = newState(4, style, IDS);
    marked.orientations["2"] = 180;
    const shuffled = motionShuffle(marked, style, planned);
    assert.equal(shuffled.orientations["2"], 180, style);
    for (const id of IDS) {
      if (id !== 2) assert.equal(shuffled.orientations[String(id)], 0, style);
    }
  }

  let kept = newState(4, "kept", IDS);
  kept.orientations["3"] = 180;
  const quiet = planPhysicalShuffle({
    style: "table_wash",
    before: kept.drawPile,
    seed: 9,
    reversals: false,
    originalDeckCount: IDS.length,
  });
  kept = motionShuffle(kept, "quiet-wash", quiet);
  assert.equal(kept.orientations["3"], 180);
  for (const id of IDS) {
    if (id !== 3) assert.equal(kept.orientations[String(id)], 0);
  }
  const second = planPhysicalShuffle({
    style: "riffle_bridge",
    before: kept.drawPile,
    seed: 9,
    ratio: 0.45,
    reversals: true,
    originalDeckCount: IDS.length,
  });
  const after = motionShuffle(kept, "riffle", second);
  assert.equal(after.orientations["3"], 180);
});

test("reloading a deck restores the recorded orientations", () => {
  resetPhysicalForTests();
  memory.clear();
  const opened = bootPhysical("orient", 77, IDS);
  assert.ok(opened);
  const next = applyPhysicalMotionShuffle({
    before: opened.drawPile,
    style: "table_wash",
    ratio: 0.5,
    turn: 1,
    seed: 4,
    reversals: true,
  });
  assert.ok(next.operations.at(-1)?.meta.motion?.flipped?.length);
  const saved = physicalState();
  assert.ok(saved);
  resetPhysicalForTests();
  const restored = bootPhysical("orient", 77, IDS);
  assert.ok(restored);
  assert.deepEqual(restored.drawPile, saved.drawPile);
  assert.deepEqual(restored.orientations, saved.orientations);
  assert.equal(restored.sessionId, saved.sessionId);
  const top = restored.drawPile[0]!;
  const side = restored.orientations[String(top)];
  const drawn = applyDrawSingle();
  assert.equal(drawn.orientations[String(top)], side);
  const returned = applyPutBack();
  assert.equal(returned.drawPile[0], top);
  assert.equal(returned.orientations[String(top)], side);
  sameCards(returned);
});
