import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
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
