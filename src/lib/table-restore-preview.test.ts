import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { strToU8, zipSync } from "fflate";
import { writeDeckZip, type ZipLookFile } from "./cards/zip.ts";
import {
  GUEST_FULL_RESTORE_MESSAGE,
  GUEST_LIBRARY_REJECT_MESSAGE,
  TABLE_RESTORE_NO_CHECKSUM,
  decideTableRestore,
  previewTableRestore,
  type TableRestoreCurrent,
} from "./table-restore-preview.ts";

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

function fullArchive(extra: { customFile?: Uint8Array | null; lockedFile?: Uint8Array; readings?: unknown[]; rawReadings?: unknown; room?: boolean } = {}) {
  const customFile = extra.customFile === undefined ? deckZip() : extra.customFile;
  const files: Record<string, Uint8Array> = {
    "decks/2.zip": extra.lockedFile ?? deckZip(),
    "library.json": strToU8(
      JSON.stringify({
        readings: extra.rawReadings !== undefined ? extra.rawReadings : extra.readings ?? [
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
        ...(extra.room
          ? { theme: "rite", cutStyle: "turn", spreadOverlay: "on", spreads: { custom: [], overlays: {} } }
          : {}),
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
  zipSync({
    "manifest.json": strToU8(JSON.stringify({
      kind: "solace-guest-library",
      version: 1,
      decks: [{ id: 3, name: "Synthetic", locked: false, active: true }],
    })),
    "library.json": strToU8(JSON.stringify({
      readings: [{ id: "reading-kept", notes: "synthetic-reading-keep-7f3a" }],
    })),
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
  const preview = await previewTableRestore(fullArchive({
    readings: [{
      id: "reading-1",
      cardName: "Linked Stone",
      deckId: 4,
      deckName: "Synthetic Deck",
      notes: "linked-note-7f3a",
      question: "linked-question-7f3a",
    }],
  }), current);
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
  assert.equal(preview.version, "1");
  assert.equal(preview.completeness, "optional-omissions");
  assert.match(preview.message, /Optional room fields are missing/);
  assert.match(preview.message, /Nothing is written by this check/);
  assert.equal(preview.integrity.includes(TABLE_RESTORE_NO_CHECKSUM), true);
  assert.match(preview.integrity, /not a cryptographic integrity guarantee/);
  assert.match(preview.integrity, /not a missing archive/);
  assert.match(preview.action, /Full replacement stays off/);
  assert.match(preview.action, /Nothing was changed/);
  assert.ok(preview.omissions.some((item) => item.startsWith("Room theme")));
  assert.equal(preview.unsupported.some((item) => item.includes("could not be read")), false);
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
  assert.match(previews[0]?.message ?? "", /truncated or could not be read/);
  assert.equal(previews[0]?.completeness, "rejected");
  assert.match(previews[0]?.action ?? "", /Confirm is not available/);
  assert.match(previews[1]?.message ?? "", /settings-only/);
  assert.match(previews[2]?.message ?? "", /journal snapshot/);
  assert.match(previews[3]?.message ?? "", /Velomere Archive/);
  assert.match(previews[4]?.message ?? "", /could not be read/);
  assert.equal(previews[5]?.ok, false);
  assert.equal(previews[5]?.completeness, "incomplete");
  assert.match(previews[5]?.message ?? "", /no deck archive/);
  assert.match(previews[5]?.message ?? "", /Full replacement is not available/);
  assert.match(previews[5]?.action ?? "", /Confirm is not available/);
  assert.equal(decideTableRestore({ guest: false, preview: previews[5]!, choice: "confirm" }).write, false);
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

test("version, missing parts, an older file, and a corrected backup stay non-writing until confirm", async () => {
  const current = currentTable();
  const before = JSON.stringify(current);
  const unsupported = await previewTableRestore(
    zipSync({
      "manifest.json": strToU8(JSON.stringify({ kind: "solace-archive", version: 3, decks: [] })),
      "library.json": strToU8("{}"),
    }),
    current,
  );
  const missingManifest = await previewTableRestore(zipSync({ "library.json": strToU8("{}") }), current);
  const brokenManifest = await previewTableRestore(zipSync({ "manifest.json": strToU8("{") }), current);
  const missingLibrary = await previewTableRestore(
    zipSync({ "manifest.json": strToU8(JSON.stringify({ kind: "solace-archive", version: 1, decks: [] })) }),
    current,
  );
  const missingDecks = await previewTableRestore(
    zipSync({
      "manifest.json": strToU8(JSON.stringify({ kind: "solace-archive", version: 1 })),
      "library.json": strToU8("{}"),
    }),
    current,
  );
  const older = await previewTableRestore(
    fullArchive({ readings: [{ id: "old-row", cardName: "Kept Name" }] }),
    current,
  );
  const corrected = await previewTableRestore(
    fullArchive({ readings: [{ id: "reading-1", cardName: "Linked Stone" }], room: true }),
    current,
  );
  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.version, "3");
  assert.match(unsupported.message, /Unsupported backup version 3/);
  assert.match(unsupported.message, /version 1 only/);
  assert.doesNotMatch(unsupported.message, /guest library/);
  assert.equal(decideTableRestore({ guest: false, preview: unsupported, choice: "confirm" }).write, false);
  assert.match(missingManifest.message, /manifest is missing/);
  assert.match(brokenManifest.message, /manifest could not be read/);
  assert.match(missingLibrary.message, /library.json is missing/);
  assert.match(missingDecks.message, /missing the deck list/);
  for (const preview of [unsupported, missingManifest, brokenManifest, missingLibrary, missingDecks]) {
    assert.equal(preview.completeness, "rejected");
    assert.equal(preview.ok, false);
    const decision = decideTableRestore({ guest: false, preview, choice: "confirm" });
    assert.equal(decision.write, false);
    if (!decision.write) assert.match(decision.message, /Nothing was changed/);
    const cancelled = decideTableRestore({ guest: false, preview, choice: "cancel" });
    assert.equal(cancelled.write, false);
  }
  assert.equal(older.ok, true);
  assert.equal(older.completeness, "optional-omissions");
  assert.equal(older.categories.find((item) => item.key === "readings")?.count, 1);
  assert.match(older.message, /Supported older solace-archive version 1/);
  assert.ok(older.omissions.some((item) => item.startsWith("Spreads")));
  assert.equal(decideTableRestore({ guest: false, preview: older, choice: "cancel" }).write, false);
  assert.equal(decideTableRestore({ guest: false, preview: older, choice: "confirm" }).write, true);
  assert.equal(corrected.ok, true);
  assert.equal(corrected.version, "1");
  assert.equal(corrected.completeness, "complete");
  assert.deepEqual(corrected.omissions, []);
  assert.match(corrected.message, /Complete for solace-archive version 1/);
  assert.match(corrected.integrity, /not a cryptographic integrity guarantee/);
  assert.match(corrected.integrity, /only an id and a card name still counts/);
  assert.equal(decideTableRestore({ guest: false, preview: corrected, choice: "preview" }).write, false);
  assert.equal(decideTableRestore({ guest: false, preview: corrected, choice: "cancel" }).write, false);
  assert.equal(decideTableRestore({ guest: false, preview: corrected, choice: "confirm" }).write, true);
  const guest = await previewTableRestore(guestZip(), current);
  assert.equal(guest.format, "solace-guest-library");
  assert.doesNotMatch(guest.message, /Unsupported backup version/);
  const page = readFileSync(new URL("../components/settings-page.tsx", import.meta.url), "utf8");
  const verdict = page.indexOf("preview.integrity");
  const action = page.indexOf("preview.action");
  const omissions = page.indexOf("Optional omissions");
  const confirm = page.indexOf("Keep the preview only");
  assert.ok(verdict > 0 && action > verdict && omissions > action && confirm > omissions);
  const previewSource = readFileSync(new URL("./table-restore-preview.ts", import.meta.url), "utf8");
  assert.equal(previewSource.includes("useJournal"), false);
  assert.equal(previewSource.includes("applyDraw"), false);
  assert.equal(previewSource.includes("sha256"), false);
  assert.equal(JSON.stringify(current), before);
});

test("a missing archive or invalid record blocks replacement, and omitted pictures do not", async () => {
  const current = currentTable();
  const before = JSON.stringify(current);
  const kept = { id: "reading-1", cardName: "Linked Stone", notes: "kept-note" };
  const bareLocked = writeDeckZip([], look);
  const missing = await previewTableRestore(fullArchive({ customFile: null, lockedFile: bareLocked, readings: [kept], room: true }), current);
  const invalid = await previewTableRestore(fullArchive({ readings: [kept, { nope: true }], room: true }), current);
  const notAList = await previewTableRestore(fullArchive({ rawReadings: { bad: true }, room: true }), current);
  const omitted = await previewTableRestore(fullArchive({ lockedFile: bareLocked, readings: [kept], room: true }), current);
  assert.equal(missing.ok, false);
  assert.equal(missing.completeness, "incomplete");
  assert.match(missing.message, /Synthetic Deck/);
  assert.match(missing.message, /no deck archive/);
  assert.match(missing.message, /Full replacement is not available/);
  assert.match(missing.action, /Confirm is not available/);
  assert.equal(invalid.ok, false);
  assert.match(invalid.message, /1 reading could not be read/);
  assert.match(invalid.message, /Nothing was changed/);
  assert.equal(notAList.ok, false);
  assert.match(notAList.message, /Readings were not a list/);
  for (const preview of [missing, invalid, notAList]) {
    assert.equal(decideTableRestore({ guest: false, preview, choice: "cancel" }).write, false);
    assert.equal(decideTableRestore({ guest: false, preview, choice: "confirm" }).write, false);
  }
  assert.equal(omitted.ok, true);
  assert.equal(omitted.completeness, "complete");
  assert.equal(decideTableRestore({ guest: false, preview: omitted, choice: "confirm" }).write, true);
  assert.ok(omitted.omissions.some((item) => item.includes("no card pictures")));
  assert.ok(omitted.omissions.some((item) => item.includes("not a missing archive")));
  assert.equal(omitted.categories.find((item) => item.key === "customCards")?.count, 1);
  assert.equal(omitted.unsupported.some((item) => item.includes("no deck archive")), false);
  const corrected = await previewTableRestore(fullArchive({ lockedFile: bareLocked, readings: [kept], room: true }), current);
  assert.equal(corrected.ok, true);
  assert.equal(decideTableRestore({ guest: false, preview: corrected, choice: "cancel" }).write, false);
  assert.equal(decideTableRestore({ guest: false, preview: corrected, choice: "confirm" }).write, true);
  const page = readFileSync(new URL("../components/settings-page.tsx", import.meta.url), "utf8");
  const start = page.indexOf("const confirmRestore");
  const handler = page.slice(start, start + 500);
  assert.equal(handler.includes("restoreArchive("), false);
  assert.match(handler, /Nothing was changed/);
  const inspectStart = page.indexOf("const inspect =");
  const inspect = page.slice(inspectStart, start);
  assert.ok(inspect.indexOf("if (!looked.ok || !blocked.write)") < inspect.indexOf("setPreview(looked)"));
  assert.equal(JSON.stringify(current), before);
});
