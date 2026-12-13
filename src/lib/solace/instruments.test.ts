import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { LEGACY_BAR_IDS, collectionGeometry, parseInstrumentChoice, resolveInstrument, visibleInstrumentChoice } from "./instruments.ts";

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
  assert.equal(visibleInstrumentChoice("folio", false), "room");
  assert.equal(visibleInstrumentChoice("folio", true), "folio");
  assert.equal(resolveInstrument(visibleInstrumentChoice("folio", false), "moonwell"), "selene");
  assert.equal(resolveInstrument(visibleInstrumentChoice("folio", false), "missing"), "obsidian");
});

test("the room instruments keep a six pixel edge and a concentric seat inset", () => {
  const geometry = collectionGeometry();
  assert.equal(geometry.cap + geometry.wall, 6);
  assert.equal(geometry.socketInset - geometry.visualOverhang, 5);
  assert.equal(geometry.seatGap, 4);
});

test("selene is one elliptical body with a concentric silver collet", () => {
  const css = readFileSync(new URL("../../instruments.css", import.meta.url), "utf8");
  const selene = css.slice(css.indexOf("/* Selene"), css.indexOf("/* Emberforge"));
  const folioWall = css.slice(css.indexOf(".instrument--folio .instrument__wall"), css.indexOf(".solace-dock[data-bar=\"folio\"]"));
  assert.ok(selene.length > 0, "selene block missing");
  assert.match(selene, /\.instrument--selene \.instrument__wall \{[^}]*width: 0;/s);
  assert.match(selene, /radial-gradient\(circle closest-side at 50% 50%/);
  assert.match(selene, /transparent 87\.62%/);
  assert.doesNotMatch(selene, /instrument__seat::after|mask-image/);
  assert.doesNotMatch(selene, /instrument--folio|obsidian|50% 46%/);
  assert.match(folioWall, /width: 0/);
  assert.match(css, /\.instrument--folio \{[^}]*--folio-contour: 1\.1rem;/s);
});
