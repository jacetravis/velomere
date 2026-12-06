import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  TABLE_REPLACE_LIMIT,
  asideDeckName,
  claimTableReplace,
  releaseTableReplace,
  replaceIsStale,
  replaceOneCustomDeck,
  unfinishedReplace,
  unusedAsides,
  type AsideDeck,
  type CustomDeckOps,
} from "./table-replace-boundary.ts";

const reading = { id: "spread-25", order: [2, 1, 3], notes: "still open" };

type Card = { name: string };

function ops(log: string[], fail: { at?: string; undoDelete?: boolean; undoRename?: boolean } = {}): CustomDeckOps<Card> {
  return {
    rename: async (id, name) => {
      const step = `rename ${id} ${name}`;
      log.push(step);
      if (fail.at === step) throw new Error("rename failed");
      if (fail.undoRename && name === "Moon") throw new Error("could not restore the name");
    },
    create: async (name) => {
      log.push(`create ${name}`);
      if (fail.at === "create") throw new Error("could not create the deck");
      return { id: 40 };
    },
    importBatch: async (deckId, cards) => {
      log.push(`import ${deckId} ${cards.map((card) => card.name).join(",")}`);
      if (fail.at === "import") throw new Error("could not import the cards");
    },
    deleteDeck: async (id) => {
      log.push(`delete ${id}`);
      if (fail.at === "delete-new" && id === 40) throw new Error("could not remove the new deck");
      if (fail.undoDelete && id === 40) throw new Error("could not remove the new deck");
      if (fail.at === "delete-old" && id === 7) throw new Error("could not remove the old deck");
    },
  };
}

test("a custom deck is created and filled before the old deck is removed", async () => {
  const before = JSON.stringify(reading);
  const log: string[] = [];
  const result = await replaceOneCustomDeck(
    { name: "Moon", batches: [[{ name: "One" }, { name: "Two" }], [{ name: "Three" }]], asides: [{ id: 7, name: "Moon" }], priorCommitted: 0 },
    ops(log),
  );
  assert.equal(result.boundary, "one-custom-deck");
  assert.equal(result.crossStoreAtomic, false);
  assert.equal(result.createdId, 40);
  assert.deepEqual(result.removedIds, [7]);
  assert.deepEqual(log, ["rename 7 Moon~7", "create Moon", "import 40 One,Two", "import 40 Three", "delete 7"]);
  assert.equal(JSON.stringify(reading), before);
});

test("a failure before the first save leaves the old deck and does not delete", async () => {
  const before = JSON.stringify(reading);
  const log: string[] = [];
  await assert.rejects(
    () => replaceOneCustomDeck({ name: "Moon", batches: [[{ name: "One" }]], asides: [], priorCommitted: 0 }, ops(log, { at: "create" })),
    /No custom deck was replaced/,
  );
  assert.deepEqual(log, ["create Moon"]);
  const asideLog: string[] = [];
  await assert.rejects(
    () => replaceOneCustomDeck({ name: "Moon", batches: [], asides: [{ id: 7, name: "Moon" }], priorCommitted: 0 }, ops(asideLog, { at: "create" })),
    /The previous custom deck was kept/,
  );
  assert.deepEqual(asideLog, ["rename 7 Moon~7", "create Moon", "rename 7 Moon"]);
  assert.match(TABLE_REPLACE_LIMIT, /not a rollback of the whole table/);
  assert.doesNotMatch(TABLE_REPLACE_LIMIT, /atomic|Keep both|physical order was restored/i);
  assert.equal(JSON.stringify(reading), before);
});

test("a failure after the new deck exists removes that deck and restores the old name", async () => {
  const before = JSON.stringify(reading);
  const log: string[] = [];
  await assert.rejects(
    () =>
      replaceOneCustomDeck(
        { name: "Moon", batches: [[{ name: "One" }], [{ name: "Two" }]], asides: [{ id: 7, name: "Moon" }], priorCommitted: 1 },
        ops(log, { at: "import" }),
      ),
    /Earlier custom decks in this file were already saved/,
  );
  assert.deepEqual(log, ["rename 7 Moon~7", "create Moon", "import 40 One", "delete 40", "rename 7 Moon"]);
  assert.equal(log.includes("delete 7"), false);
  assert.equal(JSON.stringify(reading), before);
  assert.deepEqual(reading.order, [2, 1, 3]);
});

test("a failed undo names what remains and does not claim the journal moved", async () => {
  const log: string[] = [];
  await assert.rejects(
    () => replaceOneCustomDeck({ name: "Moon", batches: [[{ name: "One" }]], asides: [{ id: 7, name: "Moon" }], priorCommitted: 0 }, ops(log, { at: "import", undoDelete: true })),
    /New deck 40 is still on the account/,
  );
  const stuck: string[] = [];
  await assert.rejects(
    () => replaceOneCustomDeck({ name: "Moon", batches: [], asides: [{ id: 7, name: "Moon" }], priorCommitted: 0 }, ops(stuck, { at: "create", undoRename: true })),
    /Deck 7 is still under a temporary name/,
  );
  const leftover = unfinishedReplace(2, "A custom deck that was not in the file could not be removed.");
  assert.match(leftover.message, /Earlier custom decks/);
  assert.match(leftover.message, /not a rollback of the whole table/);
});

test("a second confirm and a stale preview do not start another replace", () => {
  const lock = { held: false };
  assert.equal(claimTableReplace(lock), true);
  assert.equal(claimTableReplace(lock), false);
  releaseTableReplace(lock);
  assert.equal(claimTableReplace(lock), true);
  releaseTableReplace(lock);
  assert.equal(replaceIsStale(3, 4), true);
  assert.equal(replaceIsStale(4, 4), false);
  const asides: AsideDeck[] = [{ id: 7, name: "Moon" }, { id: 8, name: "Other" }];
  assert.deepEqual(unusedAsides(asides, [7]).map((aside) => aside.id), [8]);
  assert.equal(asideDeckName("Moon", 7), "Moon~7");
  assert.equal(asideDeckName("x".repeat(80), 12).length <= 60, true);
  assert.notEqual(asideDeckName("Velomere", 1).toLowerCase(), "velomere");
});

test("the boundary is wired after the confirm gate and does not enable Keep both", () => {
  const source = readFileSync(new URL("./table-replace-boundary.ts", import.meta.url), "utf8");
  const archive = readFileSync(new URL("./archive.ts", import.meta.url), "utf8");
  const page = readFileSync(new URL("../components/settings-page.tsx", import.meta.url), "utf8");
  assert.equal(source.includes("useJournal"), false);
  assert.equal(source.includes("previewKeepBoth"), false);
  assert.equal(source.includes("solace-physical"), false);
  assert.equal(source.includes("restoreArchive"), false);
  const body = archive.slice(archive.indexOf("export async function restoreArchive"));
  const guest = body.indexOf("GUEST_ARCHIVE_KIND");
  const prepare = body.indexOf("const prepared");
  const stage = body.indexOf("replaceOneCustomDeck(");
  const journal = body.indexOf("useJournal.setState(");
  assert.ok(guest > 0 && prepare > guest && stage > prepare && journal > stage);
  const start = page.indexOf("const confirmRestore");
  const handler = page.slice(start, start + 1600);
  const gate = handler.indexOf("if (!decision.write)");
  const claim = handler.indexOf("claimTableReplace(");
  const restore = handler.indexOf("restoreArchive(");
  assert.ok(gate > 0 && claim > gate && restore > claim);
  assert.equal(page.includes("Keep both"), false);
  assert.equal(page.includes("replaceIsStale("), true);
  assert.equal(page.includes("A cache refresh is not a rollback."), true);
});
