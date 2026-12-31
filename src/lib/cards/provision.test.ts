import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { drawSingle, newState } from "@/lib/physical-deck/state.ts";
import { upgradeStandardDeck, withholdDeveloperDecks } from "./provision.ts";
import type { CatalogDeck } from "./library-plan.ts";

function adapter(pg: PGlite) {
  return {
    query: async <T>(text: string, params: unknown[] = []) => {
      const result = await pg.query<T>(text, params);
      return result.rows;
    },
  };
}

async function database() {
  const pg = new PGlite();
  const root = new URL("../../../migrations/", import.meta.url);
  for (const name of [
    "0002_cards.sql",
    "0003_decks.sql",
    "0005_owners.sql",
    "0006_card_frame.sql",
    "0013_physical_deck.sql",
    "0014_physical_deck_checkpoint.sql",
    "0015_physical_deck_spread.sql",
    "0016_card_scale_x.sql",
    "0017_card_learn_url.sql",
    "0018_catalog_identity.sql",
  ]) {
    await pg.exec(readFileSync(new URL(name, root), "utf8"));
  }
  return { pg, sql: adapter(pg) };
}

function pack(slug: string, name: string, aliases: string[], cards: CatalogDeck["cards"]): CatalogDeck {
  return { slug, name, aliases, back: "/cards/back.jpg", cards };
}

function face(name: string, suit: string, rank: string, upright = "Official upright"): CatalogDeck["cards"][number] {
  return {
    name,
    suit,
    rank,
    keywords: "word",
    upright,
    reversed: "Official reversed",
    image: `/cards/${slugSafe(name)}.jpg`,
    sortOrder: 1,
    imageScale: 100,
    imageScaleX: 110,
    imageX: 0,
    imageY: 0,
    imageRadius: 2,
    learnUrl: "https://example.com/learn?t=12",
  };
}

function slugSafe(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "-");
}

test("an existing Marseille deck is upgraded in place and a private Thoth deck is left alone", async () => {
  const { sql } = await database();
  const marseille = await sql.query<{ id: number }>(
    `insert into decks (name, locked, active, user_id) values ('Marseille', true, true, 'reader') returning id`,
  );
  const deckId = Number(marseille[0]?.id);
  const fool = await sql.query<{ id: number }>(
    `insert into cards (name, suit, rank, keywords, upright, reversed, image_url, is_seed, sort_order, deck_id)
     values ('Le Mat / The Fool', 'major', '0', 'old', 'old upright', 'old reversed', '/old/fool.jpg', true, 0, $1)
     returning id`,
    [deckId],
  );
  const priestess = await sql.query<{ id: number }>(
    `insert into cards (name, suit, rank, keywords, upright, reversed, image_url, is_seed, sort_order, deck_id)
     values ('La Papesse / The High Priestess', 'major', 'II', 'old', 'old upright', 'old reversed', '/old/priestess.jpg', true, 1, $1)
     returning id`,
    [deckId],
  );
  const privateDeck = await sql.query<{ id: number }>(
    `insert into decks (name, locked, active, user_id) values ('Thoth', false, false, 'reader') returning id`,
  );
  await sql.query(
    `insert into cards (name, suit, rank, keywords, upright, reversed, is_seed, sort_order, deck_id)
     values ('Private Magus', 'major', 'I', '', 'mine', '', false, 0, $1)`,
    [privateDeck[0]?.id],
  );
  const foolId = Number(fool[0]?.id);
  const priestessId = Number(priestess[0]?.id);
  const physical = newState(deckId, "spread-session", [priestessId, foolId]);
  await sql.query(
    `insert into physical_deck_sessions
       (user_id, deck_id, session_id, revision, deck_fingerprint, snapshot_json, active)
     values ('reader', $1, 'spread-session', 0, 'fp', $2::jsonb, true)`,
    [deckId, JSON.stringify(physical)],
  );

  const status = await upgradeStandardDeck(
    sql,
    "reader",
    pack("marseille", "Tarot de Besançon — Lequart", ["Marseille"], [
      face("Le Mat / The Fool", "major", "0", "Besançon fool"),
      face("Junon / Juno", "major", "II", "Junon upright"),
      { ...face("Jupiter", "major", "V", "Jupiter upright"), sortOrder: 3 },
    ]),
    "tos-test",
  );
  assert.equal(status, "upgraded");
  const decks = await sql.query<{ name: string; locked: boolean; catalog_slug: string | null; cards: number }>(
    `select d.name, d.locked, d.catalog_slug, (select count(*)::int from cards c where c.deck_id = d.id) as cards
       from decks d where d.user_id = 'reader' order by d.id`,
  );
  assert.equal(decks[0]?.name, "Tarot de Besançon — Lequart");
  assert.equal(decks[0]?.catalog_slug, "marseille");
  assert.equal(Number(decks[0]?.cards), 3);
  assert.equal(decks[1]?.name, "Thoth");
  assert.equal(decks[1]?.locked, false);
  assert.equal(Number(decks[1]?.cards), 1);

  const kept = await sql.query<{ id: number; name: string; learn_url: string; image_scale_x: number }>(
    `select id, name, learn_url, image_scale_x from cards where deck_id = $1 order by sort_order, id`,
    [deckId],
  );
  assert.equal(Number(kept[0]?.id), foolId);
  assert.equal(Number(kept[1]?.id), priestessId);
  assert.equal(kept[1]?.name, "Junon / Juno");
  assert.equal(kept[0]?.learn_url, "https://example.com/learn?t=12");
  assert.equal(Number(kept[0]?.image_scale_x), 110);
  const session = await sql.query<{ snapshot_json: { drawPile: number[] } }>(
    `select snapshot_json from physical_deck_sessions where user_id = 'reader'`,
  );
  const pile = session[0]?.snapshot_json.drawPile ?? [];
  assert.equal(pile[0], priestessId);
  assert.equal(pile[1], foolId);
  assert.equal(pile.length, 3);

  await sql.query(`update cards set upright = 'Reader edit' where id = $1`, [foolId]);
  const again = await upgradeStandardDeck(
    sql,
    "reader",
    pack("marseille", "Tarot de Besançon — Lequart", ["Marseille"], [
      face("Le Mat / The Fool", "major", "0", "Besançon fool"),
      face("Junon / Juno", "major", "II", "Junon upright"),
      { ...face("Jupiter", "major", "V", "Jupiter upright"), sortOrder: 3 },
    ]),
    "tos-test",
  );
  assert.equal(again, "current");
  const edited = await sql.query<{ upright: string }>(`select upright from cards where id = $1`, [foolId]);
  assert.equal(edited[0]?.upright, "Reader edit");
});

test("an open reading defers the upgrade and keeps the drawn meaning", async () => {
  const { sql } = await database();
  const created = await sql.query<{ id: number }>(
    `insert into decks (name, locked, active, user_id) values ('Thoth', true, false, 'reader') returning id`,
  );
  const deckId = Number(created[0]?.id);
  const magus = await sql.query<{ id: number }>(
    `insert into cards (name, suit, rank, keywords, upright, reversed, is_seed, sort_order, deck_id)
     values ('The Magus', 'major', 'I', '', 'original magus', '', true, 0, $1) returning id`,
    [deckId],
  );
  const extra = await sql.query<{ id: number }>(
    `insert into cards (name, suit, rank, keywords, upright, reversed, is_seed, sort_order, deck_id)
     values ('The Magus (Study)', 'major', 'I-b', '', 'alternate', '', true, 1, $1) returning id`,
    [deckId],
  );
  const drawn = drawSingle(newState(deckId, "open-reading", [Number(magus[0]?.id), Number(extra[0]?.id)]), "draw", 0);
  await sql.query(
    `insert into physical_deck_sessions
       (user_id, deck_id, session_id, revision, deck_fingerprint, snapshot_json, active)
     values ('reader', $1, 'open-reading', $2, 'fp', $3::jsonb, true)`,
    [deckId, drawn.revision, JSON.stringify(drawn)],
  );
  const status = await upgradeStandardDeck(
    sql,
    "reader",
    pack("thoth", "Thoth", ["Thoth"], [face("The Magus", "major", "I", "replacement")]),
    "tos-test",
  );
  assert.equal(status, "deferred");
  const rows = await sql.query<{ upright: string }>(`select upright from cards where deck_id = $1 order by id`, [deckId]);
  assert.deepEqual(rows.map((row) => row.upright), ["original magus", "alternate"]);
  const version = await sql.query<{ catalog_version: string | null }>(`select catalog_version from decks where id = $1`, [deckId]);
  assert.equal(version[0]?.catalog_version, null);
});

test("a new account receives each official deck once", async () => {
  const { sql } = await database();
  const file = JSON.parse(readFileSync(new URL("./library-cards.json", import.meta.url), "utf8")) as {
    version: string;
    decks: CatalogDeck[];
  };
  for (const deck of file.decks) {
    assert.equal(await upgradeStandardDeck(sql, "new-reader", deck, file.version), "upgraded");
    assert.equal(await upgradeStandardDeck(sql, "new-reader", deck, file.version), "current");
  }
  const rows = await sql.query<{ name: string; slug: string; locked: boolean; cards: number }>(
    `select name, catalog_slug as slug, locked, (select count(*)::int from cards c where c.deck_id = d.id) as cards
       from decks d where user_id = 'new-reader' order by id`,
  );
  assert.deepEqual(
    rows.map((row) => [row.slug, row.name, row.locked, Number(row.cards)]),
    [
      ["rider-waite-smith", "Rider–Waite–Smith", true, 78],
      ["visconti-sforza", "Visconti–Sforza", true, 74],
      ["sola-busca", "Sola Busca", true, 78],
      ["marseille-dodal", "Tarot de Marseille — Jean Dodal", true, 78],
      ["marseille", "Tarot de Besançon — Lequart", true, 78],
      ["florentine-minchiate", "Florentine Minchiate — Baragioli", true, 97],
      ["etteilla-i-basan", "Grand Etteilla I — Basan", true, 78],
      ["etteilla-i-grimaud", "Grand Etteilla I — Grimaud", true, 78],
      ["thoth", "Thoth", true, 78],
      ["ttos-chromatic-calibration", "TToS Chromatic Calibration", true, 38],
    ],
  );
  const magus = await sql.query<{ count: number }>(
    `select count(*)::int as count from cards where deck_id = (
       select id from decks where user_id = 'new-reader' and catalog_slug = 'thoth'
     ) and lower(name) like '%magus%'`,
  );
  assert.equal(Number(magus[0]?.count), 1);
  const links = await sql.query<{ missing: number }>(
    `select count(*)::int as missing from cards c
       join decks d on d.id = c.deck_id
      where d.user_id = 'new-reader' and (c.learn_url is null or c.learn_url = '')`,
  );
  assert.equal(Number(links[0]?.missing), 0);
});

test("Jean Dodal does not take over a Besançon deck that is still named Marseille", async () => {
  const { sql } = await database();
  const created = await sql.query<{ id: number }>(
    `insert into decks (name, locked, active, user_id, catalog_slug)
     values ('Marseille', true, false, 'reader', 'marseille') returning id`,
  );
  const id = Number(created[0]?.id);
  const status = await upgradeStandardDeck(
    sql,
    "reader",
    pack("marseille-dodal", "Tarot de Marseille — Jean Dodal", ["Jean Dodal", "Marseille — Jean Dodal"], [
      face("Le Mat", "major", "0"),
    ]),
    "v3-dodal",
  );
  assert.equal(status, "upgraded");
  const rows = await sql.query<{ id: number; name: string; slug: string | null; cards: number }>(
    `select d.id, d.name, d.catalog_slug as slug, (select count(*)::int from cards c where c.deck_id = d.id) as cards
       from decks d where d.user_id = 'reader' order by d.id`,
  );
  assert.equal(Number(rows[0]?.id), id);
  assert.equal(rows[0]?.name, "Marseille");
  assert.equal(rows[0]?.slug, "marseille");
  assert.equal(Number(rows[0]?.cards), 0);
  assert.equal(rows[1]?.slug, "marseille-dodal");
  assert.equal(rows[1]?.name, "Tarot de Marseille — Jean Dodal");
  assert.equal(Number(rows[1]?.cards), 1);
});

test("Thoth is removed for every account except the developer", async () => {
  const { sql } = await database();
  const official = await sql.query<{ id: number }>(
    `insert into decks (name, locked, active, user_id, catalog_slug) values ('Thoth', true, true, 'reader', 'thoth') returning id`,
  );
  const officialId = Number(official[0]?.id);
  const legacy = await sql.query<{ id: number }>(
    `insert into decks (name, locked, active, user_id) values ('Thoth', true, false, 'reader') returning id`,
  );
  const legacyId = Number(legacy[0]?.id);
  const personal = await sql.query<{ id: number }>(
    `insert into decks (name, locked, active, user_id) values ('Thoth', false, false, 'reader') returning id`,
  );
  const personalId = Number(personal[0]?.id);
  const other = await sql.query<{ id: number }>(
    `insert into decks (name, locked, active, user_id, catalog_slug) values ('Rider–Waite–Smith', true, false, 'reader', 'rider-waite-smith') returning id`,
  );
  await sql.query(
    `insert into cards (name, suit, rank, keywords, upright, reversed, is_seed, sort_order, deck_id)
     values ('The Magus', 'major', 'I', '', 'official', '', true, 0, $1)`,
    [officialId],
  );
  await sql.query(
    `insert into cards (name, suit, rank, keywords, upright, reversed, is_seed, sort_order, deck_id)
     values ('The Magus', 'major', 'I', '', 'legacy', '', true, 0, $1)`,
    [legacyId],
  );
  await sql.query(
    `insert into cards (name, suit, rank, keywords, upright, reversed, is_seed, sort_order, deck_id)
     values ('Private note', 'major', 'I', '', 'mine', '', false, 0, $1)`,
    [personalId],
  );
  await sql.query(
    `insert into physical_deck_sessions
       (user_id, deck_id, session_id, revision, deck_fingerprint, snapshot_json, active)
     values ('reader', $1, 'thoth-open', 1, 'fp', '{"revision":1}'::jsonb, true)`,
    [officialId],
  );
  await sql.query(
    `insert into physical_deck_operations
       (user_id, session_id, operation_id, from_revision, to_revision, before_hash, after_hash, kind, operation_json)
     values ('reader', 'thoth-open', 'op-1', 0, 1, 'a', 'b', 'draw', '{}'::jsonb)`,
  );
  await withholdDeveloperDecks(sql, "reader", "someone@example.com");
  const left = await sql.query<{ id: number; slug: string | null }>(
    `select id, catalog_slug as slug from decks where user_id = 'reader' order by id`,
  );
  assert.deepEqual(left.map((row) => [Number(row.id), row.slug]), [
    [personalId, null],
    [Number(other[0]?.id), "rider-waite-smith"],
  ]);
  const cards = await sql.query<{ upright: string }>(`select upright from cards order by id`);
  assert.deepEqual(cards.map((row) => row.upright), ["mine"]);
  const sessions = await sql.query<{ session_id: string }>(
    `select session_id from physical_deck_sessions where user_id = 'reader'`,
  );
  assert.equal(sessions.length, 0);
  await sql.query(
    `insert into decks (name, locked, active, user_id, catalog_slug) values ('Thoth', true, false, 'keeper', 'thoth')`,
  );
  await withholdDeveloperDecks(sql, "keeper", "info@jacetravis.com");
  const kept = await sql.query<{ slug: string | null }>(`select catalog_slug as slug from decks where user_id = 'keeper'`);
  assert.deepEqual(kept.map((row) => row.slug), ["thoth"]);
});

