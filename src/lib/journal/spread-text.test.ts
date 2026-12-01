import assert from "node:assert/strict";
import test from "node:test";
import { parseSpreadNotes } from "./spread-text.ts";

test("a card keeps every paragraph until the next position", () => {
  const text = [
    "3. Foundation — Destiny (0°)",
    "The first line stays with Destiny.",
    "",
    "Somewhere along the way though, the rest of the meaning stays inside this position.",
    "",
    "4. Recent Past — Forgotten (0°)",
    "“Long, long ago...” This is how the story of the forgotten begins.",
    "",
    "Somewhere along the way though, we lost this knowledge.",
  ].join("\n");
  const notes = parseSpreadNotes(text);
  assert.ok(notes);
  assert.equal(notes?.length, 2);
  assert.equal(notes?.[0]?.kind, "card");
  if (notes?.[0]?.kind === "card") {
    assert.equal(notes[0].cardName, "Destiny");
    assert.equal(notes[0].position, "Foundation");
    assert.match(notes[0].body, /first line/);
    assert.match(notes[0].body, /rest of the meaning/);
  }
  if (notes?.[1]?.kind === "card") {
    assert.match(notes[1].body, /Long, long ago/);
    assert.match(notes[1].body, /lost this knowledge/);
    assert.doesNotMatch(notes[1].body, /Destiny/);
  }
});
