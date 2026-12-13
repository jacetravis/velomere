import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { operationSequence } from "./operation-sequence.ts";

const table = readFileSync(new URL("../../components/reading-table.tsx", import.meta.url), "utf8");
const spread = readFileSync(new URL("../../components/spread-table.tsx", import.meta.url), "utf8");
const store = readFileSync(new URL("../encounters/store.mjs", import.meta.url), "utf8");

function joined(positions: number) {
  return operationSequence(positions).join("\n");
}

test("one card explains draw-pile order without a waiting stack or a card name", () => {
  const notes = operationSequence(1);
  const text = notes.join("\n");
  assert.equal(notes.length, 5);
  assert.match(text, /Shuffle and cut change only the order of the draw pile/);
  assert.match(text, /does not change that order/);
  assert.match(text, /keeps the new order, and then the picture plays/);
  assert.match(text, /shows it face up/);
  assert.match(text, /The deck stays/);
  assert.match(text, /puts that card back/);
  assert.equal(/places it face down on the table/.test(text), false);
  assert.equal(/tap turns that card face up/.test(text), false);
  assert.match(text, /Gathering returns it/);
  assert.match(text, /stays face down/);
  assert.match(text, /does not name them/);
  assert.equal(/waiting/i.test(text), false);
  assert.equal(/vectari|witness|cardName|drawPile|localStorage/i.test(text), false);
  assert.equal(joined(0).includes("waiting"), false);
  assert.equal(joined(Number.NaN).includes("waiting"), false);
});

test("a spread explains the waiting stack only for that spread", () => {
  const notes = operationSequence(3);
  const text = notes.join("\n");
  assert.equal(notes.some((note) => note.startsWith("This spread keeps a waiting stack")), true);
  assert.match(text, /returns only the latest card/);
  assert.match(text, /placed on the table face down/);
  assert.match(text, /Flipping it turns that card only/);
  assert.match(text, /Dragging the stack only moves where it sits/);
  assert.equal(text.includes("waiting stack"), true);
  assert.equal(/vectari|witness|card id|identity/i.test(text), false);
  assert.notEqual(joined(1), text);
});

test("the table keeps the shuffle and leaves the explanation in the guide", () => {
  assert.equal(table.includes("How the deck moves"), false);
  assert.equal(table.includes("operationSequence(spreadSize)"), false);
  assert.equal(table.includes("Hold to Shuffle. Drag to scroll the page. Touch location selects packet size. Release to stop."), true);
  assert.equal(table.includes("Gather cards"), false);
  assert.equal(table.includes("{CLEAR_READING.label}"), true);
  const catalog = readFileSync(new URL("../tutorials/catalog.ts", import.meta.url), "utf8");
  assert.match(catalog, /Gather cards brings them back onto the deck/);
  assert.match(catalog, /Saved readings, journals, decks, art, and settings stay/);
  assert.equal(spread.includes("commitSpreadToJournal"), true);
  const saveStart = spread.indexOf("async function commitSpreadToJournal");
  const save = spread.slice(saveStart, spread.indexOf("function alignSpread"));
  assert.equal(save.includes("item.cardName"), true);
  assert.equal(save.includes('face === "up"'), false);
  const participantStart = store.indexOf("function participantFrom");
  const participant = store.slice(participantStart, store.indexOf("export async function commitPair"));
  assert.match(participant, /orientation: "upright"/);
});
