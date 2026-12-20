import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { pairedSolaceChoice, parseSurfaceTheme, resolveSurfaceTheme } from "./surface-themes.ts";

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

test("the bubble and the chat window share one Solace choice", () => {
  assert.equal(pairedSolaceChoice(null, null), null);
  assert.equal(pairedSolaceChoice("room", "room"), "room");
  assert.equal(pairedSolaceChoice("folio", "selene"), "folio");
  assert.equal(pairedSolaceChoice("room", "emberforge"), "emberforge");
  assert.equal(pairedSolaceChoice(null, "room"), "room");
});

test("the theme menu saves one Solace theme with the table and will not leave unsaved", () => {
  const menu = readFileSync(new URL("../../components/table-theme-menu.tsx", import.meta.url), "utf8");
  const themes = readFileSync(new URL("./surface-themes.ts", import.meta.url), "utf8");
  assert.match(menu, /Unlock Solace theme/);
  assert.match(menu, /Lock to the table/);
  assert.match(menu, /\n\s*Save\n/);
  assert.match(menu, /\n\s*Discard\n/);
  assert.match(menu, /Save or discard before leaving/);
  assert.equal(menu.includes("Chat window"), false);
  assert.equal(menu.includes('kind="chat"'), false);
  assert.match(menu, /commitPairedThemes/);
  assert.match(themes, /setThemeId\(table\)/);
  assert.match(themes, /BUBBLE_THEME_KEY, solace/);
  assert.match(themes, /CHAT_THEME_KEY, solace/);
  assert.match(themes, /POPOUT_BAR_KEY, solace/);
  const session = readFileSync(new URL("../../components/solace-session.tsx", import.meta.url), "utf8");
  const menuBlock = session.slice(session.indexOf('aria-label="Solace options"'), session.indexOf("solace-dock solace-dock--anchored"));
  assert.equal(menuBlock.includes(">Speak<"), false);
  assert.match(menuBlock, /Read aloud[\s\S]*Clear the thread[\s\S]*Full width[\s\S]*Lock position[\s\S]*Reset Solace position[\s\S]*\{earStatus\}/);
  assert.match(menu, /aria-label="Close"/);
  assert.match(menu, /onClick=\{close\}/);
  const options = readFileSync(new URL("../../components/table-options-menu.tsx", import.meta.url), "utf8");
  assert.match(options, /setReadingHand\(hand\)/);
  assert.match(options, /setShuffleAnimation\(shuffle\)/);
  assert.match(options, /setIncludeReversals\(reversals\)/);
  assert.match(options, /aria-label="Close"/);
  assert.match(options, /Save or discard before leaving/);
  const drawer = readFileSync(new URL("../../components/table-drawer.tsx", import.meta.url), "utf8");
  assert.match(drawer, /Reset[\s\S]*Overlay[\s\S]*Themes[\s\S]*Table/);
  assert.match(session, /pairedSolaceChoice/);
  assert.equal(session.includes("bubbleInstrument"), false);
  assert.equal(session.includes("chatInstrument"), false);
});