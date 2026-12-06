import assert from "node:assert/strict";
import test from "node:test";
import { interruptThickness } from "./motion/thickness.ts";
import { planPhysicalShuffle } from "./motion/mechanics.ts";
import { peekPhysical } from "./runtime.ts";
import {
  acceptSlip,
  checkpoint,
  clearSpreadToTop,
  deliverNext,
  drawSingle,
  drawWaiting,
  ejectSlip,
  flipFirst,
  gatherAll,
  motionShuffle,
  newState,
  putBackSingle,
  returnLatestWaiting,
  returnUntappedSlip,
  stageFirst,
  verify,
  type CardId,
  type PhysicalState,
} from "./state.ts";

const owner = "reader-zones";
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
Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });

function zones(state: PhysicalState) {
  const found = new Map<CardId, string>();
  const place = (id: CardId, zone: string) => {
    assert.equal(found.has(id), false, `${id} is already in ${found.get(id)}`);
    found.set(id, zone);
  };
  state.drawPile.forEach((id, index) => place(id, `draw:${index}`));
  state.waitingStack.forEach((id, index) => place(id, `waiting:${index}`));
  if (state.slippedCard != null) place(state.slippedCard, "slipped");
  for (const [key, card] of Object.entries(state.table)) place(card.cardId, `table:${key}`);
  assert.deepEqual([...found.keys()].sort((a, b) => a - b), [...state.inventory].sort((a, b) => a - b));
  verify(state);
  return found;
}

function remember(deckId: number, state: PhysicalState) {
  memory.set(`solace-physical-v1:${owner}:${deckId}`, JSON.stringify({
    version: 3,
    ownerId: owner,
    snapshot: checkpoint(state),
    outbox: [],
    reading: null,
  }));
  return peekPhysical(owner, deckId);
}

test("draw, stage, reveal, return, and clear keep each card in one zone", () => {
  const opened = newState(4, "spread-zones", [10, 20, 30, 40]);
  assert.deepEqual([...zones(opened).values()], ["draw:0", "draw:1", "draw:2", "draw:3"]);
  const first = drawWaiting(opened, "draw-10");
  const second = drawWaiting(first, "draw-20");
  assert.deepEqual(second.drawPile, [30, 40]);
  assert.deepEqual(second.waitingStack, [10, 20]);
  assert.deepEqual(second.drawHistory, [10, 20]);
  assert.equal(zones(second).get(10), "waiting:0");
  const returned = returnLatestWaiting(second, "return-20");
  assert.deepEqual(returned.drawPile, [20, 30, 40]);
  assert.deepEqual(returned.waitingStack, [10]);
  assert.deepEqual(returned.drawHistory, [10]);
  const again = drawWaiting(returned, "draw-20-again");
  const staged = stageFirst(again, "stage", 2);
  assert.equal(staged.table["spread:1"]?.cardId, 10);
  assert.equal(staged.table["spread:1"]?.face, "down");
  assert.deepEqual(staged.waitingStack, [20]);
  const revealed = flipFirst(staged, "flip");
  assert.equal(revealed.table["spread:1"]?.face, "up");
  assert.equal(revealed.orientations["10"], 0);
  const dealt = deliverNext(revealed, "deliver-2", 2);
  assert.equal(dealt.table["spread:2"]?.cardId, 20);
  assert.equal(dealt.waitingStack.length, 0);
  assert.equal(dealt.mode, "complete");
  assert.equal(zones(dealt).get(30), "draw:0");
  const cleared = clearSpreadToTop(dealt, "clear");
  assert.deepEqual(cleared.drawPile, [10, 20, 30, 40]);
  assert.deepEqual(cleared.waitingStack, []);
  assert.deepEqual(cleared.drawHistory, []);
  assert.deepEqual(cleared.table, {});
  assert.equal(cleared.mode, "ready");
  zones(cleared);
  const reloaded = remember(4, dealt);
  assert.equal(reloaded?.table["spread:1"]?.face, "up");
  assert.equal(reloaded?.table["spread:2"]?.cardId, 20);
  assert.deepEqual(reloaded?.drawPile, [30, 40]);
  assert.deepEqual(reloaded?.drawHistory, [10, 20]);
  assert.equal(reloaded?.orientations["10"], 0);
  if (reloaded) zones(reloaded);
});

test("a single draw keeps its side, and a cancelled slip returns that card to one zone", () => {
  const opened = newState(4, "single-zones", [10, 20, 30, 40]);
  const drawn = drawSingle(opened, "single", 180);
  assert.equal(drawn.table.single?.cardId, 10);
  assert.equal(drawn.orientations["10"], 180);
  assert.deepEqual(drawn.drawHistory, []);
  assert.equal(zones(drawn).get(10), "table:single");
  const back = putBackSingle(drawn, "back");
  assert.deepEqual(back.drawPile, [10, 20, 30, 40]);
  assert.equal(back.orientations["10"], 180);
  assert.equal(back.table.single, undefined);
  zones(back);
  const slipped = ejectSlip(opened, "slip", 1);
  assert.equal(slipped.slippedCard, 20);
  assert.deepEqual(slipped.drawPile, [10, 30, 40]);
  assert.equal(zones(slipped).get(20), "slipped");
  const cancelled = returnUntappedSlip(slipped, "cancel-slip");
  assert.equal(cancelled.slippedCard, null);
  assert.deepEqual(cancelled.drawPile, [20, 10, 30, 40]);
  zones(cancelled);
  const accepted = acceptSlip(ejectSlip(opened, "slip-2", 0), "take", "waiting");
  assert.deepEqual(accepted.waitingStack, [10]);
  assert.equal(accepted.slippedCard, null);
  assert.deepEqual(accepted.drawHistory, [10]);
  zones(accepted);
  const gathered = gatherAll(drawn, "gather-single");
  assert.deepEqual(gathered.drawPile, [10, 20, 30, 40]);
  assert.equal(gathered.orientations["10"], 180);
  zones(gathered);
});

test("a cancelled shuffle records no movement, and a committed shuffle still has one zone each", () => {
  const opened = newState(4, "shuffle-zones", [10, 20, 30, 40]);
  const parked = interruptThickness("cancel");
  assert.equal(parked.movement, null);
  assert.equal(parked.holding, false);
  assert.throws(() => motionShuffle(opened, "empty", { style: "overhand", source: "reader", events: [] } as never), /no movements/);
  assert.equal(opened.revision, 0);
  assert.deepEqual(opened.drawPile, [10, 20, 30, 40]);
  const trace = planPhysicalShuffle({
    style: "overhand",
    before: opened.drawPile,
    packetSizes: [1, 1, 2],
    seed: 4,
    originalDeckCount: opened.inventory.length,
  });
  const shuffled = motionShuffle(opened, "motion", trace);
  assert.equal(shuffled.revision, 1);
  assert.deepEqual(shuffled.table, {});
  assert.equal(shuffled.slippedCard, null);
  assert.equal(shuffled.waitingStack.length, 0);
  zones(shuffled);
  assert.equal("wash" in shuffled, false);
  const reloaded = remember(8, shuffled);
  assert.deepEqual(reloaded?.drawPile, shuffled.drawPile);
  assert.deepEqual(reloaded?.orientations, shuffled.orientations);
  if (reloaded) zones(reloaded);
});

test("a stored snapshot that puts one card in two zones is not loaded or repaired", () => {
  const opened = newState(4, "bad-zones", [10, 20, 30, 40]);
  const broken = checkpoint(opened);
  broken.drawPile = [10, 20, 30];
  broken.waitingStack = [10];
  assert.throws(() => verify(broken), /duplicated across zones/);
  memory.set(`solace-physical-v1:${owner}:9`, JSON.stringify({
    version: 3,
    ownerId: owner,
    snapshot: broken,
    outbox: [],
    reading: null,
  }));
  assert.equal(peekPhysical(owner, 9), null);
  assert.deepEqual(opened.drawPile, [10, 20, 30, 40]);
  zones(opened);
});
