import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { keepLabelIds, relinkReading, restoreCardConsentKey, restoreReadingLink, type DeckLink } from "./restore-links.ts";

const links = new Map<number, DeckLink>([
  [4, { archiveId: 4, localId: 90, cardsStable: false }],
  [5, { archiveId: 5, localId: 5, cardsStable: true }],
  [2, { archiveId: 2, localId: 8, cardsStable: true }],
]);

const reading = { id: "r-26", order: [1, 2], notes: "open" };

test("a recreated deck keeps the manifest deck and drops the old card id", () => {
  const before = JSON.stringify(reading);
  const restored = relinkReading(
    {
      deckId: 4,
      cardId: 18,
      labelIds: ["quiet", "missing"],
      cardName: "The Moon",
      meaningSnapshot: "Half seen.",
      websiteUrl: "https://example.com/moon",
      spreadSessionId: "session-9",
      spreadName: "Three",
    },
    links,
    new Set(["quiet"]),
  );
  assert.equal(restored.deckId, 90);
  assert.equal(restored.cardId, 0);
  assert.equal(restored.cardName, "The Moon");
  assert.equal(restored.meaningSnapshot, "Half seen.");
  assert.equal(restored.websiteUrl, "https://example.com/moon");
  assert.equal(restored.spreadSessionId, "session-9");
  assert.equal(restored.spreadName, "Three");
  assert.deepEqual(restored.labelIds, ["quiet"]);
  assert.equal(JSON.stringify(reading), before);
});

test("the same card name in another deck does not take this card id", () => {
  const sameName = relinkReading(
    { deckId: 5, cardId: 18, labelIds: [], cardName: "The Moon", meaningSnapshot: "The other deck." },
    links,
    new Set(["quiet"]),
  );
  const recreated = restoreReadingLink({ deckId: 4, cardId: 18 }, links);
  assert.equal(sameName.deckId, 5);
  assert.equal(sameName.cardId, 18);
  assert.equal(recreated.deckId, 90);
  assert.equal(recreated.cardId, 0);
  assert.notEqual(sameName.cardId, recreated.cardId);
  const movedDeck = restoreReadingLink({ deckId: 2, cardId: 18 }, links);
  assert.equal(movedDeck.deckId, 8);
  assert.equal(movedDeck.cardId, 0);
  const missing = restoreReadingLink({ deckId: 99, cardId: 18 }, links);
  assert.equal(missing.deckId, null);
  assert.equal(missing.cardId, 0);
  const noDeck = restoreReadingLink({ deckId: null, cardId: 18 }, links);
  assert.equal(noDeck.deckId, null);
  assert.equal(noDeck.cardId, 0);
});

test("a label id is kept only when that label is in the file, and a card consent is not moved onto a new card", () => {
  assert.deepEqual(keepLabelIds(["quiet", "other"], new Set(["quiet"])), ["quiet"]);
  assert.equal(restoreCardConsentKey("5:18", links), "5:18");
  assert.equal(restoreCardConsentKey("4:18", links), null);
  assert.equal(restoreCardConsentKey("2:18", links), null);
  assert.equal(restoreCardConsentKey("99:18", links), null);
  assert.equal(restoreCardConsentKey("5:0", links), null);
});

test("restore uses the manifest link and does not match a card by name", () => {
  const source = readFileSync(new URL("./restore-links.ts", import.meta.url), "utf8");
  const archive = readFileSync(new URL("./archive.ts", import.meta.url), "utf8");
  assert.equal(source.includes("cardName"), false);
  assert.equal(source.includes("useJournal"), false);
  assert.equal(source.includes("previewKeepBoth"), false);
  assert.equal(source.includes("solace-physical"), false);
  assert.equal(source.includes("listCards"), false);
  assert.equal(archive.includes("relinkReading("), true);
  assert.equal(archive.includes("cardsStable: true"), true);
  assert.equal(archive.includes("cardsStable: false"), true);
  assert.equal(archive.includes("restoreCardConsentKey("), true);
  const page = readFileSync(new URL("../components/settings-page.tsx", import.meta.url), "utf8");
  assert.equal(page.includes("Keep both"), false);
});
