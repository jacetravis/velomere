import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parseSurfaceTheme, resolveSurfaceTheme } from "./surface-themes.ts";

test("a surface theme follows the table, keeps an explicit instrument, and ignores a bad value", () => {
  assert.equal(parseSurfaceTheme(null), null);
  assert.equal(parseSurfaceTheme(""), null);
  assert.equal(parseSurfaceTheme("nope"), null);
  assert.equal(parseSurfaceTheme("room"), "room");
  assert.equal(parseSurfaceTheme("folio"), "folio");
  assert.equal(resolveSurfaceTheme(null, "selene", "scriptorium"), "selene");
  assert.equal(resolveSurfaceTheme("room", "selene", "scriptorium"), "folio");
  assert.equal(resolveSurfaceTheme("emberforge", "folio", "moonwell"), "emberforge");
});

test("the long-press menu keeps the requested order and the drawer opens themes beside Gather", () => {
  const session = readFileSync(new URL("../../components/solace-session.tsx", import.meta.url), "utf8");
  const menu = session.slice(session.indexOf('aria-label="Solace options"'), session.indexOf("solace-dock solace-dock--anchored"));
  assert.equal(menu.includes(">Speak<"), false);
  assert.equal(menu.includes("Save to journal"), false);
  assert.equal(menu.includes("Read the conversation"), false);
  assert.equal(menu.includes("Stop sharing the table"), false);
  assert.equal(menu.includes("Make taller"), false);
  assert.equal(menu.includes("Voice only"), false);
  assert.equal(menu.includes(">Expand<"), false);
  assert.match(menu, /Read aloud[\s\S]*Clear the thread[\s\S]*Full width[\s\S]*Lock position[\s\S]*Reset Solace position[\s\S]*\{earStatus\}/);
  const drawer = readFileSync(new URL("../../components/table-drawer.tsx", import.meta.url), "utf8");
  assert.match(drawer, /Gather[\s\S]*Overlay[\s\S]*Themes/);
  assert.match(drawer, /TableThemeMenu/);
});
