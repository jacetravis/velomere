import assert from "node:assert/strict";
import test from "node:test";
import { captureSpread } from "@/lib/physical-deck/spread-record";
import { drawNext, flipFirst, revealNextFromStack, stageSpread, startSession, type DrawnCard } from "@/lib/spreads/engine";
import { expandedPositions, fittedCardWidth } from "@/lib/spreads/fit";
import { factorySpreads, useSpreads } from "@/lib/spreads/store";

const IDS = ["under-the-oak-four", "under-the-oak-seven", "under-the-oak-method"] as const;

function card(n: number): DrawnCard {
  return {
    deckId: 7,
    deckName: "Unrelated deck",
    cardId: n,
    cardName: `Card ${n}`,
    upright: "Upright text",
    reversed: "Reversed text",
    imageUrl: null,
    keywords: "",
    suit: "cups",
    rank: String(n),
  };
}

function byId(id: string) {
  const found = factorySpreads().filter((spread) => spread.id === id);
  assert.equal(found.length, 1, id);
  return found[0]!;
}

test("the three Under the Oak guidebook spreads are each present once", () => {
  const all = factorySpreads();
  assert.equal(all.filter((spread) => IDS.includes(spread.id as (typeof IDS)[number])).length, 3);
  assert.equal(new Set(all.map((spread) => spread.id)).size, all.length);
  const four = byId("under-the-oak-four");
  const seven = byId("under-the-oak-seven");
  const oak = byId("under-the-oak-method");
  assert.equal(four.positions.length, 4);
  assert.equal(seven.positions.length, 7);
  assert.equal(oak.positions.length, 7);
  for (const spread of [four, seven, oak]) {
    assert.equal(spread.categoryId, "standard");
    assert.match(spread.description, /Under the Oak Tarot/);
    assert.match(spread.description, /Ofride/);
    assert.match(spread.openingQuestion, /Supplemental prompt/);
    assert.equal(spread.tile.startsWith("/spreads/"), true);
    assert.deepEqual(spread.positions.map((position) => position.order), spread.positions.map((_, index) => index + 1));
    for (const position of spread.positions) {
      assert.equal(position.rotationDeg, 0);
    }
  }
});

test("pull order stays the guidebook order, including the four-card placement", () => {
  const four = byId("under-the-oak-four");
  const placed = Object.fromEntries(four.positions.map((position) => [position.order, position]));
  assert.ok(placed[1]!.x < placed[3]!.x && placed[1]!.y === placed[3]!.y);
  assert.ok(placed[4]!.x < placed[2]!.x && placed[4]!.y === placed[2]!.y);
  assert.ok(placed[1]!.y < placed[4]!.y);
  let session = startSession(four);
  for (let n = 1; n <= 4; n += 1) session = drawNext(session, `draw-${n}`, card(n));
  session = stageSpread(session, "stage");
  session = flipFirst(session, session.version, "flip");
  const landed = [session.assignments.find((item) => item.positionOrder === 1)!.cardId];
  for (let n = 2; n <= 4; n += 1) {
    session = revealNextFromStack(session, n, session.version, `show-${n}`);
    landed.push(session.assignments.find((item) => item.positionOrder === n)!.cardId);
  }
  assert.deepEqual(landed, [1, 2, 3, 4]);
  const second = session.assignments.find((item) => item.cardId === 2)!;
  assert.equal(second.positionId, "under-the-oak-four-2");
  assert.equal(second.physicalAngle, 0);
});

test("the seven-card method draws the present before the past, and the oak slope rises toward card 1", () => {
  const seven = byId("under-the-oak-seven");
  const row = (order: number) => seven.positions.find((position) => position.order === order)!;
  assert.ok(row(1).y === row(2).y && row(1).y < row(3).y);
  assert.ok(row(3).y === row(4).y && row(3).y < row(5).y);
  assert.ok(row(5).y === row(6).y && row(5).y < row(7).y);
  assert.match(row(1).meaningApplication, /Cards 1 and 2 together: the present/);
  assert.match(row(1).name, /with 2/);
  assert.match(row(7).meaningApplication, /final outcome/);

  const oak = byId("under-the-oak-method");
  const at = (order: number) => oak.positions.find((position) => position.order === order)!;
  assert.ok(at(6).y < at(2).y && at(7).y < at(2).y);
  assert.ok(at(1).y < at(4).y && at(4).y < at(6).y);
  assert.ok(at(6).x < at(4).x && at(4).x < at(1).x);
  assert.ok(at(1).x < at(5).x && at(5).x < at(7).x);
  assert.equal(at(6).y, at(7).y);
  assert.match(at(1).meaningApplication, /Cards 1, 2, and 3 together/);
  assert.match(at(4).meaningApplication, /Cards 4 and 5 together/);
  assert.match(at(6).meaningApplication, /Cards 6 and 7 together/);
  assert.doesNotMatch(at(1).meaningApplication, /separate meaning for this card alone\. This card means/);
});

test("the layouts fit a phone and a desktop without overlap, and a saved reading keeps the positions", () => {
  for (const id of IDS) {
    const spread = byId(id);
    const placed = expandedPositions(spread.positions);
    for (const [width, height] of [[360, 640], [1280, 800]] as const) {
      const cardWidth = fittedCardWidth({ width, height, aspect: 0.62, positions: placed, margin: 8 });
      assert.ok(cardWidth > 28, `${id} ${width}x${height} collapsed to ${cardWidth}`);
    }
    const saved = captureSpread(spread);
    assert.equal(saved.positions.length, spread.positions.length);
    assert.deepEqual(saved.waitingStack, spread.waitingStack);
    assert.deepEqual(saved.groups, spread.groups);
    assert.deepEqual(saved.positions.map((position) => [position.order, position.x, position.y, position.rotationDeg]), spread.positions.map((position) => [position.order, position.x, position.y, position.rotationDeg]));
  }
});

test("reopening the library does not duplicate the templates or replace an edited standard spread", () => {
  const before = factorySpreads().filter((spread) => !IDS.includes(spread.id as (typeof IDS)[number])).map((spread) => spread.id);
  useSpreads.setState({
    overlays: {},
    custom: [],
    standardOrder: before,
    customOrder: [],
  });
  const first = useSpreads.getState().list().standard;
  const again = useSpreads.getState().list().standard;
  for (const id of IDS) {
    assert.equal(first.filter((spread) => spread.id === id).length, 1);
    assert.equal(again.filter((spread) => spread.id === id).length, 1);
  }
  const one = useSpreads.getState().effective("std-one-card");
  assert.ok(one);
  useSpreads.getState().saveSpread({ ...one, description: "A reader edit that must stay." });
  const kept = useSpreads.getState().effective("std-one-card");
  assert.equal(kept?.description, "A reader edit that must stay.");
  assert.equal(useSpreads.getState().list().standard.filter((spread) => spread.id === "std-one-card").length, 1);
  assert.equal(factorySpreads().find((spread) => spread.id === "std-one-card")?.description.includes("A reader edit"), false);
});
