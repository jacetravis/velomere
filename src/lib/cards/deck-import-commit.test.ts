import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { commitImportedDeck, type ImportedCardRow } from "./deck-import-commit.ts";

const USER = "guest-synthetic";

const card = (name: string, upright = "A kept flame."): ImportedCardRow => ({
  name,
  suit: "major",
  rank: "0",
  keywords: "light",
  upright,
  reversed: "A dropped flame.",
  imageUrl: null,
});

test("the database commit is atomic and does not change an existing deck", async () => {
  const source = readFileSync(new URL("./deck-import-commit.ts", import.meta.url), "utf8");
  const body = source.replace(/for update/gi, "");
  assert.equal(/\bupdate\b/i.test(body), false);
  assert.equal(/\bdelete\b/i.test(body), false);
  assert.match(source, /order by deck_id asc, sort_order asc, id asc/);
  const db = new PGlite();
  await db.exec(`
    create table decks (
      id serial primary key,
      name text not null,
      locked boolean not null default false,
      active boolean not null default false,
      user_id text
    );
    create table cards (
      id serial primary key,
      name text not null,
      suit text not null,
      rank text not null default '',
      keywords text not null default '',
      upright text not null default '',
      reversed text not null default '',
      image_url text,
      is_seed boolean not null default false,
      sort_order integer not null default 0,
      image_scale integer not null default 100,
      image_scale_x integer,
      image_x integer not null default 0,
      image_y integer not null default 0,
      image_radius integer not null default 2,
      learn_url text,
      deck_id integer
    );
    alter table cards add constraint cards_name_check check (name <> 'BOOM');
  `);
  await db.query(
    `insert into decks (id, name, locked, active, user_id) values (4, 'Lantern', true, false, $1)`,
    [USER],
  );
  await db.query(
    `insert into cards (id, name, suit, rank, keywords, upright, reversed, image_url, sort_order, image_scale, image_x, image_y, image_radius, learn_url, deck_id)
     values (9, 'The Lantern', 'major', '0', 'light', 'A kept flame.', 'A dropped flame.', null, 0, 100, 0, 0, 2, null, 4)`,
    [],
  );
  await db.exec(`select setval('decks_id_seq', 4); select setval('cards_id_seq', 9);`);

  const sql = (tx: { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }) => ({
    query: async <T>(text: string, params?: unknown[]) => (await tx.query(text, params)).rows as T[],
  });

  const first = await db.transaction(async (tx) =>
    commitImportedDeck(sql(tx), USER, { decision: "import", name: "Other", cards: [card("The Lantern", "Other flame.")] }),
  );
  assert.equal(first.wrote, true);
  assert.notEqual(first.deckId, 4);

  const again = await db.transaction(async (tx) =>
    commitImportedDeck(sql(tx), USER, { decision: "import", name: "Other", cards: [card("The Lantern", "Other flame.")] }),
  );
  assert.equal(again.wrote, false);
  assert.equal(again.reason, "exact");

  const copy = await db.transaction(async (tx) =>
    commitImportedDeck(sql(tx), USER, { decision: "keep-both", name: "Lantern copy", cards: [card("The Lantern")] }),
  );
  assert.equal(copy.wrote, true);
  assert.notEqual(copy.deckId, 4);

  await assert.rejects(
    db.transaction(async (tx) =>
      commitImportedDeck(sql(tx), USER, { decision: "import", name: "Broken", cards: [card("The Lantern", "Starts."), card("BOOM", "Stops.")] }),
    ),
  );

  const [left, right] = await Promise.all([
    db.transaction(async (tx) => commitImportedDeck(sql(tx), USER, { decision: "import", name: "Parallel", cards: [card("The Lantern", "Parallel.")] })),
    db.transaction(async (tx) => commitImportedDeck(sql(tx), USER, { decision: "import", name: "Parallel", cards: [card("The Lantern", "Parallel.")] })),
  ]);
  assert.equal([left, right].filter((item) => item.wrote).length, 1);

  const decks = await db.query<{ id: number; name: string; locked: boolean }>(`select id, name, locked from decks order by id`);
  const original = decks.rows.find((deck) => deck.id === 4);
  assert.equal(original?.name, "Lantern");
  assert.equal(original?.locked, true);
  const kept = await db.query<{ upright: string }>(`select upright from cards where id = 9`);
  assert.equal(kept.rows[0]?.upright, "A kept flame.");
  assert.equal(decks.rows.some((deck) => deck.name === "Broken" || deck.name === "BOOM"), false);
  const parallel = decks.rows.filter((deck) => deck.name === "Parallel");
  assert.equal(parallel.length, 1);
});

test("migrated schema compares cards in sort order and rolls a failed import back", async () => {
  const db = new PGlite();
  const root = new URL("../../../migrations/", import.meta.url);
  for (const name of readdirSync(root).filter((file) => file.endsWith(".sql")).sort()) {
    await db.exec(readFileSync(new URL(name, root), "utf8"));
  }
  const sql = (tx: { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }) => ({
    query: async <T>(text: string, params?: unknown[]) => (await tx.query(text, params)).rows as T[],
  });
  await db.query(
    `insert into decks (id, name, locked, active, user_id) values (4, 'Shelf', false, false, $1)`,
    [USER],
  );
  await db.query(
    `insert into cards (id, name, suit, rank, keywords, upright, reversed, image_url, sort_order, deck_id)
     values (1, 'Second', 'custom', '2', '', 'Later.', '', null, 2, 4),
            (2, 'First', 'custom', '1', '', 'Sooner.', '', null, 1, 4)`,
  );
  await db.exec(`select setval('decks_id_seq', 4); select setval('cards_id_seq', 2);`);
  const face = (name: string, rank: string, upright: string, sortOrder: number): ImportedCardRow => ({
    name,
    suit: "custom",
    rank,
    keywords: "",
    upright,
    reversed: "",
    imageUrl: null,
    sortOrder,
  });
  const ordered = await db.transaction(async (tx) =>
    commitImportedDeck(sql(tx), USER, {
      decision: "import",
      name: "Shelf copy",
      cards: [face("First", "1", "Sooner.", 1), face("Second", "2", "Later.", 2)],
    }),
  );
  assert.equal(ordered.wrote, false);
  assert.equal(ordered.reason, "exact");
  assert.equal(ordered.verdict?.kind, "exact");

  const fresh = await db.transaction(async (tx) =>
    commitImportedDeck(sql(tx), USER, { decision: "import", name: "Brand", cards: [face("First", "1", "Different.", 1)] }),
  );
  assert.equal(fresh.wrote, true);
  assert.notEqual(fresh.deckId, 4);

  await db.exec(`alter table cards add constraint cards_import_name_check check (name <> 'BOOM')`);
  await assert.rejects(
    db.transaction(async (tx) =>
      commitImportedDeck(sql(tx), USER, { decision: "import", name: "Broken", cards: [face("First", "1", "Starts.", 1), face("BOOM", "2", "Stops.", 2)] }),
    ),
  );
  const names = await db.query<{ name: string }>(`select name from decks where user_id = $1 order by id`, [USER]);
  assert.deepEqual(names.rows.map((row) => row.name), ["Shelf", "Brand"]);
  const original = await db.query<{ name: string; sort_order: number }>(
    `select name, sort_order from cards where deck_id = 4 order by sort_order asc, id asc`,
  );
  assert.deepEqual(original.rows.map((row) => row.name), ["First", "Second"]);

  const wide = "data:image/jpeg;base64," + "a".repeat(200_000);
  await db.query(
    `insert into deck_import_stage (user_id, attempt_id, seq, payload) values ($1, 'attempt-1', 0, $2), ($1, 'attempt-1', 1, $3)`,
    [USER, JSON.stringify([{ ...face("Left", "1", "A.", 1), imageUrl: wide }]), JSON.stringify([face("Right", "2", "B.", 2)])],
  );
  const staged = await db.query<{ seq: number; payload: string }>(
    `select seq, payload from deck_import_stage where user_id = $1 and attempt_id = 'attempt-1' order by seq asc`,
    [USER],
  );
  assert.deepEqual(staged.rows.map((row) => Number(row.seq)), [0, 1]);
  const stagedCards = staged.rows.flatMap((row) => JSON.parse(row.payload) as ImportedCardRow[]);
  const saved = await db.transaction(async (tx) => {
    const result = await commitImportedDeck(sql(tx), USER, { decision: "import", name: "Staged", cards: stagedCards });
    await tx.query(`delete from deck_import_stage where user_id = $1 and attempt_id = 'attempt-1'`, [USER]);
    return result;
  });
  assert.equal(saved.wrote, true);
  const leftover = await db.query<{ n: string }>(`select count(*)::text as n from deck_import_stage where attempt_id = 'attempt-1'`);
  assert.equal(leftover.rows[0]?.n, "0");
  const namesAfter = await db.query<{ name: string }>(
    `select c.name from cards c join decks d on d.id = c.deck_id where d.name = 'Staged' order by c.sort_order asc, c.id asc`,
  );
  assert.deepEqual(namesAfter.rows.map((row) => row.name), ["Left", "Right"]);
});
