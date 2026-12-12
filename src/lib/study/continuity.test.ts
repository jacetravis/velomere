import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { collectionCoversCard, collectionFromJson, emptyCollection, mergeCollection } from "./collection.ts";
import { prepareAnalysisImages } from "./raster.ts";
import { RESEARCH_PROMPT, VISION_PROMPT } from "./prompts.ts";
import { cleanStudyRecord, completedCardIds, mergeStudyRecords, reconcileStudyRecord } from "./provenance.ts";
import { matchingNotes, readStudyNote, studySidecarBytes } from "./sidecar.ts";
import { studyCards, type Scope } from "./study-runner.ts";
import type { Card } from "./study-core.ts";

const url = "https://guide.example/fool";
const evidence = [{ url, title: "Guide", scope: "exact-deck" as const }];

test("visual instructions stay separate from research instructions", () => {
  assert.match(VISION_PROMPT, /no web access/i);
  assert.match(VISION_PROMPT, /Do not use source-supported/);
  assert.match(VISION_PROMPT, /Do not include learnUrl/);
  assert.doesNotMatch(VISION_PROMPT, /web_search/);
  assert.match(RESEARCH_PROMPT, /source-supported/);
  assert.match(RESEARCH_PROMPT, /learnUrl/);
  assert.match(RESEARCH_PROMPT, /do not search for those again/i);
  assert.match(RESEARCH_PROMPT, /Unknown stays null/);
});

test("collection research keeps only retrieved claims and later cards reuse them", () => {
  const saved = mergeCollection(emptyCollection(), {
    identity: { value: "Rider Deck", sourceUrl: url },
    artist: { value: "Someone", sourceUrl: "https://invented.example/no" },
    website: { value: "https://not-the-source.example", sourceUrl: url },
    guidebook: { value: "A short note on where the guide was found.", sourceUrl: url },
    cardRefs: [{ name: "The Fool", url, note: "An original short summary." }],
  }, evidence, { artworkKey: "art", names: ["The Fool"] });
  assert.equal(saved.identity?.value, "Rider Deck");
  assert.equal(saved.artist, null);
  assert.equal(saved.website, null);
  assert.equal(saved.guidebook?.sourceUrl, url);
  assert.equal(saved.cards[0]?.artworkKey, "art");
  assert.equal(collectionCoversCard(saved, { artworkKey: "art", name: "Card 001" }), true);
  assert.equal(collectionCoversCard(saved, { artworkKey: "other", name: "Card 002" }), false);
  const again = mergeCollection(saved, { identity: { value: "Other Deck", sourceUrl: url } }, evidence);
  assert.equal(again.identity?.value, "Rider Deck");
  assert.equal(again.alternatives[0]?.value, "Other Deck");
  const round = collectionFromJson(JSON.stringify(again));
  assert.equal(round.identity?.value, "Rider Deck");
  assert.equal(round.cards[0]?.artworkKey, "art");
  assert.equal(collectionCoversCard(round, { artworkKey: "art", name: "Card 001" }), true);
});

test("provenance survives another field, export, and reimport, and leaves when the text changes", () => {
  const record = cleanStudyRecord({
    artworkKey: "art",
    canonical: true,
    fields: {
      upright: { value: "An original short summary.", origin: "source-supported", sourceUrl: url },
      learnUrl: { value: url, origin: "source-supported", sourceUrl: url },
      name: { value: "Invented", origin: "source-supported" },
    },
    sources: evidence,
    checkpoint: "examined",
  });
  assert.ok(record);
  assert.equal(record?.canonical, false);
  assert.equal(record?.fields.upright?.sourceUrl, url);
  assert.equal(record?.fields.learnUrl?.value, url);
  assert.equal(record?.fields.name, undefined);
  const merged = mergeStudyRecords(record, cleanStudyRecord({
    artworkKey: "art",
    fields: { keywords: { value: "beginning", origin: "observed" } },
    checkpoint: "partial",
  })!);
  assert.equal(merged.fields.upright?.value, "An original short summary.");
  assert.equal(merged.fields.keywords?.value, "beginning");
  assert.equal(merged.checkpoint, "partial");
  const values = {
    name: "The Fool", suit: "major", rank: "0", keywords: "beginning",
    upright: "An original short summary.", reversed: "", learnUrl: url,
  };
  assert.equal(reconcileStudyRecord(merged, { artworkKey: "art", values }).fields.upright?.sourceUrl, url);
  assert.equal(reconcileStudyRecord(merged, { artworkKey: "art", values: { ...values, upright: "My own reading." } }).fields.upright, undefined);
  const replaced = reconcileStudyRecord(merged, { artworkKey: "new", values });
  assert.equal(Object.keys(replaced.fields).length, 0);
  assert.equal(replaced.checkpoint, undefined);
  const note = readStudyNote(new TextDecoder().decode(studySidecarBytes({ cards: [{ artworkKey: "art", fields: merged.fields, sources: merged.sources }] })));
  const matched = matchingNotes(note!, [{ id: "7", artworkKey: "art", values }]);
  assert.equal(matched[0]?.fields.learnUrl?.sourceUrl, url);
  assert.equal(matched[0]?.fields.upright?.origin, "source-supported");
  assert.equal(matched[0]?.sources[0]?.url, url);
});

test("resume skips examined, partial, and unresolved cards but not a failure or a changed picture", async () => {
  const notes = [
    { cardId: 1, record: JSON.stringify({ artworkKey: "sha-1", checkpoint: "examined", fields: {}, sources: [] }) },
    { cardId: 2, record: JSON.stringify({ artworkKey: "sha-2", checkpoint: "failed", fields: {}, sources: [] }) },
    { cardId: 3, record: JSON.stringify({ artworkKey: "sha-3", checkpoint: "partial", fields: {}, sources: [] }) },
    { cardId: 4, record: JSON.stringify({ artworkKey: "old", checkpoint: "unresolved", fields: {}, sources: [] }) },
  ];
  const cards = [1, 2, 3, 4].map((id) => ({ id, artworkKey: id === 4 ? "sha-4" : `sha-${id}` }));
  const done = new Set(completedCardIds(notes, cards));
  assert.deepEqual([...done], ["1", "3"]);
  const studied: string[] = [];
  const scope: Scope = { accountId: "a", deckId: "d", jobId: "j", consentRevision: 1 };
  const faces: Card[] = cards.map((card) => ({
    id: String(card.id),
    artworkKey: card.artworkKey,
    hasArtwork: true,
    values: { name: "Card 001", suit: "custom", rank: "", keywords: "", upright: "Meaning not yet assigned.", reversed: "", learnUrl: "" },
  }));
  await studyCards(faces, scope, {
    authorized: async () => true,
    current: (id) => faces.find((card) => card.id === id) ?? null,
    analyze: async (card) => {
      studied.push(card.id);
      return { raw: { cardId: card.id, artworkKey: card.artworkKey, candidates: [] }, sources: [] };
    },
    apply: () => true,
    checkpoint: () => undefined,
  }, new AbortController().signal, { completed: done });
  assert.deepEqual(studied, ["2", "4"]);
});

test("an oversized picture is reduced for study and the original bytes are not required afterward", async () => {
  const small = await sharp({ create: { width: 30, height: 40, channels: 3, background: "blue" } }).jpeg().toBuffer();
  const kept = await prepareAnalysisImages(small, "image/jpeg");
  assert.ok("images" in kept);
  if ("images" in kept) assert.equal(kept.images.length, 1);
  const raw = Buffer.alloc(1800 * 2600 * 3);
  for (let index = 0; index < raw.length; index += 1) raw[index] = (index * 17) & 255;
  const large = await sharp(raw, { raw: { width: 1800, height: 2600, channels: 3 } }).jpeg({ quality: 95 }).toBuffer();
  assert.ok(large.byteLength > 400_000);
  const prepared = await prepareAnalysisImages(large, "image/jpeg");
  assert.ok("images" in prepared);
  if (!("images" in prepared)) return;
  assert.ok(prepared.images[0].startsWith("data:image/jpeg"));
  assert.ok(prepared.images[0].length <= 400_000);
  assert.notEqual(prepared.images[0], `data:image/jpeg;base64,${large.toString("base64")}`);
});
