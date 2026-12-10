import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { drawNext, flipFirst, revealNextFromStack, stageSpread, startSession, type DrawnCard } from "@/lib/spreads/engine";
import { factorySpreads } from "@/lib/spreads/store";
import {
  classifyDetailMove,
  detailPlace,
  detailSwipeStep,
  positionGroupLine,
  revealedPullOrder,
  stepRevealedOrder,
} from "@/lib/spreads/detail-nav";

const spreadSource = readFileSync(new URL("../../components/spread-table.tsx", import.meta.url), "utf8");

function card(n: number, angleNote = ""): DrawnCard {
  return {
    deckId: 1,
    deckName: "Deck",
    cardId: n,
    cardName: `Card ${n}`,
    upright: `Upright ${n}${angleNote}`,
    reversed: `Reversed ${n}`,
    imageUrl: null,
    keywords: "",
    suit: "cups",
    rank: String(n),
  };
}

function lay(id: string, revealed: number) {
  const spread = factorySpreads().find((item) => item.id === id);
  assert.ok(spread, id);
  let session = startSession(spread);
  spread.positions.forEach((_, index) => {
    session = drawNext(session, `draw-${index}`, card(index + 1));
  });
  session = stageSpread(session, "stage");
  session = flipFirst(session, session.version, "flip");
  for (let order = 2; order <= revealed; order += 1) {
    session = revealNextFromStack(session, order, session.version, `reveal-${order}`);
  }
  return session;
}

test("revealed cards stay in pull order and concealed cards stay out", () => {
  const mixed = [
    { positionOrder: 5, face: "up", location: "table", x: 0.1 },
    { positionOrder: 2, face: "down", location: "table", x: 0.9 },
    { positionOrder: 1, face: "up", location: "table", x: 0.8 },
    { positionOrder: 4, face: "up", location: "waiting_stack", x: 0.2 },
    { positionOrder: 3, face: "up", location: "table", x: 0.4 },
  ];
  assert.deepEqual(revealedPullOrder(mixed).map((item) => item.positionOrder), [1, 3, 5]);
  const notes = { "1": "kept" };
  assert.equal(stepRevealedOrder([1, 3, 5], 1, 1), 3);
  assert.equal(stepRevealedOrder([1, 3, 5], 3, 1), 5);
  assert.equal(stepRevealedOrder([1, 3, 5], 5, 1), null);
  assert.equal(stepRevealedOrder([1, 3, 5], 1, -1), null);
  assert.equal(stepRevealedOrder([1, 3, 5], 5, 2), null);
  assert.deepEqual(notes, { "1": "kept" });
  assert.deepEqual(detailPlace([1, 3, 5], 3), { place: 2, total: 3 });
});

test("a swipe moves one card, and a scroll or an enlargement does not", () => {
  assert.deepEqual(classifyDetailMove(4, 2, "undecided"), { axis: "undecided", cancelHold: false });
  assert.deepEqual(classifyDetailMove(40, 4, "undecided"), { axis: "horizontal", cancelHold: true });
  assert.deepEqual(classifyDetailMove(8, 40, "undecided"), { axis: "vertical", cancelHold: false });
  assert.deepEqual(classifyDetailMove(30, 30, "undecided"), { axis: "vertical", cancelHold: false });
  assert.deepEqual(classifyDetailMove(80, 4, "vertical"), { axis: "vertical", cancelHold: false });
  assert.deepEqual(classifyDetailMove(4, 80, "horizontal"), { axis: "horizontal", cancelHold: true });
  assert.equal(detailSwipeStep(-240, 6, "horizontal", false), 1);
  assert.equal(detailSwipeStep(400, -10, "horizontal", false), -1);
  assert.equal(detailSwipeStep(-20, 0, "horizontal", false), 0);
  assert.equal(detailSwipeStep(-180, 20, "vertical", false), 0);
  assert.equal(detailSwipeStep(-180, 0, "undecided", false), 0);
  assert.equal(detailSwipeStep(-180, 0, "horizontal", true), 0);
  const orders = [1, 2, 3, 4, 5, 6, 7];
  let current = 1;
  for (let n = 0; n < 20; n += 1) {
    const destination = stepRevealedOrder(orders, current, detailSwipeStep(-300, 0, "horizontal", false));
    if (destination != null) current = destination;
  }
  assert.equal(current, 7);
  assert.equal(stepRevealedOrder(orders, 7, 1), null);
});

test("a group line is the relationship, without repeating the position text", () => {
  assert.equal(positionGroupLine({ order: 1, meaningApplication: "Already The present." }, [{ cards: [1, 2], meaning: "The present" }]), "");
  assert.equal(positionGroupLine({ order: 4, meaningApplication: "Cards 3 and 4 together." }, [{ cards: [3, 4], meaning: "The past" }]), "The past");
  assert.equal(positionGroupLine({ order: 9, meaningApplication: "" }, [{ cards: [3, 4], meaning: "The past" }]), "");
});

test("Under the Oak navigation follows revealed pull order", () => {
  const open = lay("under-the-oak-seven", 7);
  assert.deepEqual(revealedPullOrder(open.assignments).map((item) => item.positionOrder), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(detailPlace([1, 2, 3, 4, 5, 6, 7], 2), { place: 2, total: 7 });
  assert.equal(positionGroupLine(open.spread.positions[0], open.spread.groups), "The present");
  assert.equal(positionGroupLine(open.spread.positions[2], open.spread.groups), "The past");
  const partial = lay("under-the-oak-seven", 3);
  const orders = revealedPullOrder(partial.assignments).map((item) => item.positionOrder);
  assert.deepEqual(orders, [1, 2, 3]);
  assert.equal(partial.assignments.find((item) => item.positionOrder === 4)?.face, "down");
  assert.equal(stepRevealedOrder(orders, 3, 1), null);
  let cursor = 1;
  for (let n = 0; n < 6; n += 1) cursor = stepRevealedOrder(orders, cursor, 1) ?? cursor;
  assert.equal(cursor, 3);
});

test("the detail pop-up navigates without touching the reading", () => {
  const film = spreadSource.slice(spreadSource.indexOf("function DetailFilmstrip"), spreadSource.indexOf("function SpreadCardRead"));
  const view = spreadSource.slice(spreadSource.indexOf("function SpreadDetailDialog"), spreadSource.indexOf("function CardOverview"));
  assert.ok(film.length > 200);
  assert.ok(view.length > 200);
  assert.match(film, /Previous card/);
  assert.match(film, /Next card/);
  assert.match(film, /data-spread-detail-side="prev"/);
  assert.match(film, /data-spread-detail-side="next"/);
  assert.match(film, /data-spread-detail-thumb/);
  assert.match(view, /touch-pan-y/);
  assert.match(view, /glide\(/);
  assert.match(view, /reduced \? "reduce"/);
  assert.match(spreadSource, /prefers-reduced-motion: reduce/);
  assert.match(view, /cancelHold/);
  assert.equal(/\bapplyDeliver\b|\bapplyFlip\b|\bapplyDrawWaiting\b|\bapplyGather\b|\bdeliver\(/.test(view), false);
  assert.equal(spreadSource.includes("<SpreadDetailDialog"), true);
  assert.equal(spreadSource.split("<SpreadDetailDialog").length - 1, 2);
});
