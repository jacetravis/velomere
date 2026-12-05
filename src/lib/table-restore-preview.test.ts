import assert from "node:assert/strict";
import test from "node:test";
import { strToU8, zipSync } from "fflate";
import { writeDeckZip, type ZipLookFile } from "./cards/zip.ts";
import { buildGuestArchive } from "./guest-export.ts";
import {
  GUEST_FULL_RESTORE_MESSAGE,
  GUEST_LIBRARY_REJECT_MESSAGE,
  decideTableRestore,
  previewTableRestore,
  type TableRestoreCurrent,
} from "./table-restore-preview.ts";

const selfId = `guest_${"ab".repeat(16)}`;

const look: ZipLookFile = {
  edge: 100,
  edgeColor: 0,
  edgeSat: 0,
  edgeLight: 26,
  cardThickness: 75,
  cardRadius: 5,
  cardWidth: 55,
  cardLength: 55,
  cardLocked: true,
  cardTemplate: null,
  backX: 0,
  backY: 0,
  backScale: 100,
  backRotate: 0,
  cardBackName: null,
  cardBack: null,
  stockBackName: null,
  stockBack: null,
  stockBackPath: null,
  customSuits: [],
  tableImageName: null,
  tableImage: null,
  tableX: 0,
  tableY: 0,
  tableScale: 100,
  tableRotate: 0,
  tableColor: 0,
  tableSat: 100,
  tableLight: 100,
  tableContrast: 100,
  tableVignette: 18,
  deckScale: 100,
};

function deckZip() {
  return writeDeckZip(
    [
      {
        name: "Linked Stone",
        suit: "cups",
        rank: "ace",
        keywords: "",
        upright: "a beginning",
        reversed: "",
        sortOrder: 0,
        imageScale: 100,
        imageX: 0,
        imageY: 0,
        imageRadius: 2,
        learnUrl: "",
        imageName: null,
        image: null,
      },
    ],
    look,
  );
}

function tableZip(files: Record<string, Uint8Array>) {
  return zipSync(files);
}

function currentTable(): TableRestoreCurrent {
  return {
    decks: Object.freeze([
      { id: 1, name: "Thoth", locked: true, catalogSlug: "thoth" },
      { id: 9, name: "Survivor Deck", locked: false },
    ]),
    readings: 2,
    dreams: 0,
    rituals: 1,
    conversations: 0,
    labels: 0,
  };
}

function fullArchive(extra: { customFile?: Uint8Array | null; readings?: unknown[] } = {}) {
  const customFile = extra.customFile === undefined ? deckZip() : extra.customFile;
  const files: Record<string, Uint8Array> = {
    "decks/2.zip": deckZip(),
    "library.json": strToU8(
      JSON.stringify({
        readings: extra.readings ?? [
          {
            id: "reading-1",
            cardName: "Linked Stone",
            deckId: 4,
            deckName: "Synthetic Deck",
            notes: "linked-note-7f3a",
            question: "linked-question-7f3a",
          },
          { nope: true },
        ],
        dreams: [],
        rituals: [],
        conversations: [],
        labels: [],
      }),
    ),
    "manifest.json": strToU8(
      JSON.stringify({
        kind: "solace-archive",
        version: 1,
        createdAt: "2026-12-05T00:00:00.000Z",
        decks: [
          { id: 2, name: "Thoth", locked: true, active: false, file: "decks/2.zip" },
          { id: 4, name: "Synthetic Deck", locked: false, active: true, file: "decks/4.zip" },
        ],
      }),
    ),
  };
  if (customFile) files["decks/4.zip"] = customFile;
  return tableZip(files);
}

const guestZip = () =>
  buildGuestArchive({
    userId: selfId,
    readings: [
      {
        id: "reading-kept",
        cardName: "Kept Stone",
        suit: "cups",
        rank: "ace",
        orientation: "upright",
        notes: "synthetic-reading-keep-7f3a",
        question: "synthetic question",
        pulledAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        deckName: "Synthetic",
        manual: true,
      },
    ],
    dreams: [],
    rituals: [],
    conversations: [],
    labels: [],
    decks: [{ id: 3, name: "Synthetic", locked: false, active: true, ownerId: selfId }],
  });

test("a guest library selected for full restore is rejected and does not write", async () => {
  const current = currentTable();
  const before = JSON.stringify(current);
  const preview = await previewTableRestore(guestZip(), current);
  const decision = decideTableRestore({ guest: false, preview, choice: "confirm" });
  assert.equal(preview.ok, false);
  assert.equal(preview.format, "solace-guest-library");
  assert.equal(preview.message, GUEST_LIBRARY_REJECT_MESSAGE);
  assert.equal(decision.write, false);
  if (!decision.write) assert.match(decision.message, /guest library download/);
  assert.equal(JSON.stringify(current), before);
});

test("a supported backup previews counts and conflicts without writing", async () => {
  const current = currentTable();
  const before = JSON.stringify(current);
  let writes = 0;
  const preview = await previewTableRestore(fullArchive(), current);
  for (const choice of ["preview", "cancel"] as const) {
    const decision = decideTableRestore({ guest: false, preview, choice });
    if (decision.write) writes += 1;
    else assert.match(decision.message, /Nothing was changed/);
  }
  const confirmed = decideTableRestore({ guest: false, preview, choice: "confirm" });
  assert.equal(writes, 0);
  assert.equal(confirmed.write, true);
  assert.equal(preview.ok, true);
  assert.equal(preview.format, "solace-archive");
  assert.match(preview.message, /Nothing is written until you confirm/);
  assert.equal(preview.categories.find((item) => item.key === "readings")?.count, 1);
  assert.equal(preview.categories.find((item) => item.key === "rituals")?.count, 0);
  assert.equal(preview.categories.find((item) => item.key === "customDecks")?.count, 1);
  assert.equal(preview.categories.find((item) => item.key === "customCards")?.count, 1);
  assert.equal(preview.categories.find((item) => item.key === "lockedDecks")?.count, 1);
  assert.ok(preview.conflicts.some((item) => item.includes('Custom deck "Survivor Deck" would be removed.')));
  assert.ok(preview.conflicts.some((item) => item.includes('Custom deck "Synthetic Deck" would be added.')));
  assert.ok(preview.conflicts.some((item) => item.includes("Readings would be replaced: 2 on this table, 1 in the file.")));
  assert.ok(preview.conflicts.some((item) => item.includes("Rituals would be cleared: 1 on this table, none in the file.")));
  assert.ok(preview.conflicts.some((item) => item.includes("Locked standard decks stay.")));
  assert.ok(preview.unsupported.some((item) => item.includes("1 reading could not be read")));
  assert.equal(preview.unsupported.some((item) => item.includes("Thoth")), false);
  assert.equal(JSON.stringify(current), before);
  assert.doesNotMatch(preview.conflicts.join("\n"), /merge|reset/i);
});

test("cancel, malformed, and unsupported files never write", async () => {
  const current = currentTable();
  const before = JSON.stringify(current);
  const cases = [
    new Uint8Array([1, 2, 3, 4]),
    zipSync({
      "manifest.json": strToU8(JSON.stringify({ kind: "solace-archive", version: 1, purpose: "settings" })),
      "settings.json": strToU8("{}"),
    }),
    zipSync({
      "manifest.json": strToU8(JSON.stringify({ kind: "solace-archive", version: 2, purpose: "journal" })),
      "library.json": strToU8("{}"),
    }),
    zipSync({
      "manifest.json": strToU8(JSON.stringify({ format: "velomere-archive-v1" })),
    }),
    fullArchive({ customFile: strToU8("not a deck zip") }),
    fullArchive({ customFile: null }),
  ];
  const previews = await Promise.all(cases.map((bytes) => previewTableRestore(bytes, current)));
  assert.match(previews[0]?.message ?? "", /could not be read/);
  assert.match(previews[1]?.message ?? "", /settings-only/);
  assert.match(previews[2]?.message ?? "", /journal snapshot/);
  assert.match(previews[3]?.message ?? "", /Velomere Archive/);
  assert.match(previews[4]?.message ?? "", /could not be read/);
  assert.equal(previews[5]?.ok, true);
  assert.ok(previews[5]?.unsupported.some((item) => item.includes('Custom deck "Synthetic Deck" has no deck file')));
  assert.equal(previews[5]?.categories.find((item) => item.key === "customDecks")?.count, 0);
  for (const preview of previews) {
    if (!preview) continue;
    const decision = decideTableRestore({
      guest: false,
      preview,
      choice: preview.ok ? "cancel" : "confirm",
    });
    assert.equal(decision.write, false);
    if (!decision.write) assert.match(decision.message, /Nothing was changed/);
  }
  assert.equal(JSON.stringify(current), before);
});

test("a guest cannot confirm a full restore", async () => {
  const preview = await previewTableRestore(fullArchive({ readings: [] }), currentTable());
  assert.equal(preview.ok, true);
  const decision = decideTableRestore({ guest: true, preview, choice: "confirm" });
  assert.equal(decision.write, false);
  if (!decision.write) assert.equal(decision.message, GUEST_FULL_RESTORE_MESSAGE);
  const rejected = await previewTableRestore(guestZip(), currentTable());
  const guestFile = decideTableRestore({ guest: true, preview: rejected, choice: "confirm" });
  assert.equal(guestFile.write, false);
  if (!guestFile.write) {
    assert.match(guestFile.message, /not available for this browser/);
    assert.match(guestFile.message, /guest library download/);
  }
});

test("restoreArchive rejects a guest library before any write", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("./archive.ts", import.meta.url), "utf8");
  const start = source.indexOf("export async function restoreArchive");
  const body = source.slice(start);
  const guest = body.indexOf("if (manifest.kind === GUEST_ARCHIVE_KIND) throw new Error(GUEST_LIBRARY_REJECT_MESSAGE);");
  const write = Math.min(
    ...["listDecks(", "createDeck(", "deleteDeck(", "importCards(", "useJournal.setState("].map((needle) => {
      const at = body.indexOf(needle);
      return at === -1 ? Number.POSITIVE_INFINITY : at;
    }),
  );
  assert.ok(guest > 0);
  assert.ok(write > guest);
});
