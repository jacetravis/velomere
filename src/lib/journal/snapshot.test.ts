import assert from "node:assert/strict";
import test from "node:test";
import { strToU8, zipSync } from "fflate";
import { packJournalSnapshot, readBackupPayload, zipEntryNames } from "./snapshot.ts";
import { planRestore, scopeOf } from "./restore-plan.ts";

const scope = { readings: "included", dreams: "excluded", rituals: "excluded", conversations: "excluded", personal: "excluded" } as const;

test("a journal snapshot omits excluded journals and records when it was created", async () => {
  const createdAt = "2026-12-01T16:00:00.000Z";
  const bytes = packJournalSnapshot({
    createdAt,
    id: "backup-1",
    scope,
    library: { readings: [], dreams: [{ id: "should-not-pack" }] },
  });
  const names = zipEntryNames(bytes);
  assert.deepEqual(names.sort(), ["library.json", "manifest.json"]);
  const opened = await readBackupPayload(bytes);
  assert.equal(opened.manifest.createdAt, createdAt);
  assert.equal(opened.manifest.version, 3);
  assert.equal(Object.prototype.hasOwnProperty.call(opened.library, "dreams"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(opened.library, "personal"), false);
  assert.deepEqual(opened.library.readings, []);
});

test("a legacy archive with an empty journal does not plan a deletion", () => {
  const bytes = zipSync({
    "manifest.json": strToU8(JSON.stringify({ kind: "solace-archive", version: 1, decks: [] })),
    "library.json": strToU8(JSON.stringify({ readings: [], dreams: [], rituals: [], conversations: [] })),
  });
  return readBackupPayload(bytes).then((opened) => {
    const planned = planRestore({
      current: { readings: [{ id: "kept" }], dreams: [], rituals: [], conversations: [] },
      incoming: opened.library,
      manifest: opened.manifest,
    });
    assert.equal(planned.readings.mode, "merge");
    assert.deepEqual(planned.readings.records.map((item) => item.id), ["kept"]);
  });
});

test("an older scoped backup without a personal journal still opens", async () => {
  const bytes = zipSync({
    "manifest.json": strToU8(JSON.stringify({
      kind: "solace-archive",
      version: 2,
      purpose: "journal",
      createdAt: "2026-12-01T16:00:00.000Z",
      id: "old-backup",
      catalogVersion: "test",
      journalScope: { readings: "included", dreams: "excluded", rituals: "excluded", conversations: "excluded" },
    })),
    "library.json": strToU8(JSON.stringify({ readings: [{ id: "kept", cardName: "The Moon", pulledAt: "2026-12-01T00:00:00.000Z" }] })),
  });
  const opened = await readBackupPayload(bytes);
  assert.equal(opened.legacy, false);
  assert.equal(scopeOf(opened.manifest, opened.library).personal, "excluded");
  assert.equal(Object.prototype.hasOwnProperty.call(opened.library, "personal"), false);
});

test("duplicate archive names are rejected", () => {
  const header = (name: string) => {
    const bytes = new TextEncoder().encode(name);
    const local = new Uint8Array(30 + bytes.length);
    local[0] = 0x50;
    local[1] = 0x4b;
    local[2] = 0x03;
    local[3] = 0x04;
    local[26] = bytes.length;
    local.set(bytes, 30);
    return local;
  };
  const first = header("library.json");
  const second = header("library.json");
  const data = new Uint8Array(first.length + second.length);
  data.set(first, 0);
  data.set(second, first.length);
  assert.throws(() => zipEntryNames(data), /Duplicate archive entry/);
});
