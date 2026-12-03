import assert from "node:assert/strict";
import test from "node:test";
import { LEGACY_BAR_IDS, collectionGeometry, parseInstrumentChoice, resolveInstrument } from "./instruments.ts";

const ROOMS = ["moonwell", "rite", "scriptorium", "firmament", "glasshouse", "atelier", "numen", "threshold"] as const;

test("legacy and unknown bar choices resolve to Obsidian without guessing a new instrument", () => {
  for (const id of LEGACY_BAR_IDS) assert.equal(parseInstrumentChoice(id), "obsidian");
  for (const raw of [null, undefined, "", "nope", "seam "]) assert.equal(parseInstrumentChoice(raw), "obsidian");
  assert.equal(parseInstrumentChoice("obsidian"), "obsidian");
  assert.equal(parseInstrumentChoice("folio"), "folio");
  assert.equal(parseInstrumentChoice("room"), "room");
});

test("follow room theme maps each room and leaves an explicit choice fixed", () => {
  const expected = {
    moonwell: "selene",
    rite: "emberforge",
    scriptorium: "folio",
    firmament: "meridian",
    glasshouse: "verdigris",
    atelier: "artisan",
    numen: "reverie",
    threshold: "liminal",
  } as const;
  for (const room of ROOMS) assert.equal(resolveInstrument("room", room), expected[room]);
  assert.equal(resolveInstrument("room", "unknown"), "obsidian");
  assert.equal(resolveInstrument("room", null), "obsidian");
  assert.equal(resolveInstrument("folio", "moonwell"), "folio");
  assert.equal(resolveInstrument("obsidian", "scriptorium"), "obsidian");
});

test("the room instruments keep a six pixel edge and a concentric seat inset", () => {
  const geometry = collectionGeometry();
  assert.equal(geometry.cap + geometry.wall, 6);
  assert.equal(geometry.socketInset - geometry.visualOverhang, 5);
  assert.equal(geometry.seatGap, 4);
});
