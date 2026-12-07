import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { newState, sampleHash } from "../physical-deck/state.ts";
import { spreadPreview } from "./spread-preview.ts";
import type { SpreadPosition } from "./engine.ts";

function place(name: string, rotationDeg: SpreadPosition["rotationDeg"]): SpreadPosition {
  return {
    id: name,
    order: 1,
    name,
    question: "",
    meaningApplication: "",
    x: 0.5,
    y: 0.5,
    rotationDeg,
    zIndex: 1,
    angleNotes: { "0": "", "90": "", "180": "", "270": "" },
  };
}

test("a custom spread preview shows labels and facing without cards or a deck change", () => {
  const longName = "What is asking to be seen when the path turns and the name is longer than one narrow line";
  const deck = newState(3, "preview-session", [8, 9, 10]);
  const before = sampleHash(deck);
  const view = spreadPreview({
    id: "custom-long",
    name: "Evening cross",
    positions: [place(longName, 90), { ...place("Second", 0), id: "b", order: 2 }],
  });
  assert.equal(view.cards, 0);
  assert.equal(view.positions[0]?.name, longName);
  assert.equal(view.positions[0]?.facing, "Sideways");
  assert.equal(view.positions[1]?.facing, "Upright");
  assert.equal(JSON.stringify(view).includes("cardName"), false);
  const edited = spreadPreview({
    id: "custom-long",
    name: "Evening cross",
    positions: [{ ...place(longName, 180), name: "After the edit" }],
  });
  assert.equal(edited.positions[0]?.name, "After the edit");
  assert.equal(edited.positions[0]?.facing, "Reversed");
  assert.equal(sampleHash(deck), before);
  assert.deepEqual(deck.drawPile, [8, 9, 10]);
  const page = readFileSync(new URL("../../components/reading-table.tsx", import.meta.url), "utf8");
  assert.equal(page.includes("Use this spread"), true);
  assert.equal(page.includes("Clear and change"), true);
  assert.equal(page.includes("setPreviewSpread(null)"), true);
  const save = readFileSync(new URL("../../components/spread-table.tsx", import.meta.url), "utf8");
  const journal = save.slice(save.indexOf("function commitSpreadToJournal"), save.indexOf("function alignSpread"));
  assert.equal(journal.includes("item.cardName"), true);
  assert.equal(journal.includes("face === \"up\""), false);
});
