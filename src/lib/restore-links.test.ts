import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { readingFromBackup, readingToBackup } from "./journal/backup.ts";
import { keepLabelIds, relinkReading, restoreCardConsentKey, restoreReadingLink, type DeckLink } from "./restore-links.ts";
import type { Reading } from "./journal/store.ts";

const links = new Map<number, DeckLink>([
  [4, { archiveId: 4, localId: 90 }],
  [5, { archiveId: 5, localId: 5 }],
  [7, { archiveId: 7, localId: 7 }],
  [2, { archiveId: 2, localId: 8 }],
]);

const labels = new Set(["quiet"]);

function saved(deckId: number | null, cardId: number, notes: string) {
  const reading: Reading = {
    id: `r-${String(deckId)}-${cardId}`,
    cardId,
    cardName: "The Moon",
    suit: "major",
    rank: "18",
    orientation: "upright",
    keywords: "tide",
    meaningSnapshot: "Half seen.",
    notes,
    question: "What is hidden?",
    pulledAt: "2026-11-02T12:00:00.000Z",
    updatedAt: "2026-11-02T12:05:00.000Z",
    deckId,
    deckName: "Rider-Waite-Smith",
    manual: false,
    image: null,
    labelIds: ["quiet", "missing"],
    websiteUrl: "https://example.com/moon",
    videoUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    spreadSessionId: "session-9",
    spreadCover: "/spreads/three.svg",
    spreadName: "Three",
    spreadJournal: "The whole reading.",
    cardJournals: { "1": "A note on the first card." },
  };
  const parsed = readingFromBackup(readingToBackup(reading));
  if (!parsed) throw new Error("v1 reading did not round-trip");
  return parsed;
}

function keptText(reading: ReturnType<typeof saved>) {
  assert.equal(reading.cardName, "The Moon");
  assert.equal(reading.notes.length > 0, true);
  assert.equal(reading.meaningSnapshot, "Half seen.");
  assert.equal(reading.websiteUrl, "https://example.com/moon");
  assert.equal(reading.videoUrl, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(reading.spreadSessionId, "session-9");
  assert.equal(reading.spreadName, "Three");
  assert.equal(reading.spreadJournal, "The whole reading.");
  assert.deepEqual(reading.cardJournals, { "1": "A note on the first card." });
  assert.deepEqual(reading.labelIds, ["quiet"]);
}

test("the same deck number on another install does not keep the card or its consent", () => {
  const parsed = saved(5, 18, "Wrote this on the first install.");
  assert.equal(parsed.cardId, 18);
  const before = JSON.stringify(parsed);
  const restored = relinkReading(parsed, links, labels);
  assert.equal(restored.deckId, 5);
  assert.equal(restored.cardId, 0);
  assert.equal(restored.notes, "Wrote this on the first install.");
  keptText(restored);
  assert.equal(restoreCardConsentKey("5:18", links), null);
  assert.equal(restoreCardConsentKey("5:The Moon", links), null);
  assert.equal(JSON.stringify(parsed), before);
});

test("a reprovisioned card number is not the original card", () => {
  const first = relinkReading(saved(5, 18, "First deck, old row 18."), links, labels);
  const second = relinkReading(saved(7, 18, "Second deck, old row 18."), links, labels);
  assert.equal(first.deckId, 5);
  assert.equal(second.deckId, 7);
  assert.equal(first.cardId, 0);
  assert.equal(second.cardId, 0);
  assert.equal(first.notes, "First deck, old row 18.");
  assert.equal(second.notes, "Second deck, old row 18.");
  assert.equal(restoreCardConsentKey("5:18", links), null);
  assert.equal(restoreCardConsentKey("7:The Moon", links), null);
});

test("a missing deck stays unlinked and does not borrow a same-name card", () => {
  const missing = relinkReading(saved(99, 18, "The deck was not in this restore."), links, labels);
  assert.equal(missing.deckId, null);
  assert.equal(missing.cardId, 0);
  assert.equal(missing.notes, "The deck was not in this restore.");
  keptText(missing);
  const noDeck = restoreReadingLink({ deckId: null, cardId: 18 }, links);
  assert.equal(noDeck.deckId, null);
  assert.equal(noDeck.cardId, 0);
  const moved = restoreReadingLink({ deckId: 2, cardId: 18 }, links);
  assert.equal(moved.deckId, 8);
  assert.equal(moved.cardId, 0);
  const recreated = restoreReadingLink({ deckId: 4, cardId: 18 }, links);
  assert.equal(recreated.deckId, 90);
  assert.equal(recreated.cardId, 0);
  assert.equal(restoreCardConsentKey("99:The Moon", links), null);
  assert.equal(restoreCardConsentKey("4:18", links), null);
  assert.deepEqual(keepLabelIds(["quiet", "other"], labels), ["quiet"]);
});

test("confirm does not rebuild card permission from a discarded key", () => {
  const page = readFileSync(new URL("../components/settings-page.tsx", import.meta.url), "utf8");
  const start = page.indexOf("const confirmRestore");
  const body = page.slice(start, start + 500);
  const discarded = { "5:18": { terms: true, rights: true, at: "2026-11-02T12:01:00.000Z" }, "5:The Moon": { terms: true, rights: true, at: "2026-11-02T12:01:00.000Z" } };
  assert.equal(body.includes("cardConsents"), false);
  assert.equal(body.includes("setCardConsent"), false);
  assert.equal(body.includes("deckConsents"), false);
  assert.equal(body.includes("restoreArchive"), false);
  assert.equal(body.includes("5:18"), false);
  assert.equal(Object.hasOwn(discarded, "5:18"), true);
  assert.equal(body.includes(JSON.stringify(discarded)), false);
});

test("restore does not treat a matching deck number as a card", () => {
  const source = readFileSync(new URL("./restore-links.ts", import.meta.url), "utf8");
  const archive = readFileSync(new URL("./archive.ts", import.meta.url), "utf8");
  assert.equal(source.includes("cardsStable"), false);
  assert.equal(source.includes("cardName"), false);
  assert.equal(archive.includes("cardsStable"), false);
  assert.equal(archive.includes("relinkReading("), false);
  assert.equal(archive.includes("restoreCardConsentKey("), false);
  assert.equal(archive.includes("deleteDeck("), false);
  assert.match(archive, /TABLE_REPLACE_DEFERRED/);
  assert.equal(source.includes("useJournal"), false);
  assert.equal(source.includes("previewKeepBoth"), false);
  assert.equal(source.includes("solace-physical"), false);
  const settings = readFileSync(new URL("../components/settings-page.tsx", import.meta.url), "utf8");
  assert.equal(settings.includes("Keep both"), false);
});
