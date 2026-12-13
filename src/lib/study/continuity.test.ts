import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import sharp from "sharp";
import { collectionCoversCard, collectionFromJson, emptyCollection, evidenceForCard, formatCollection, mergeCollection, mergeEvidence } from "./collection.ts";
import { prepareAnalysisImages } from "./raster.ts";
import { parseStudyJson, studyAnswerKind } from "./retrieval.ts";
import { providerStop } from "./provider-stop.ts";
import { RESEARCH_PROMPT, VISION_PROMPT } from "./prompts.ts";
import { cleanStudyRecord, completedCardIds, completionHolds, mergeStudyRecords, reconcileStudyRecord, recoverableDraft } from "./provenance.ts";
import { matchingNotes, readStudyNote, studySidecarBytes } from "./sidecar.ts";
import { studyCards, type Scope } from "./study-runner.ts";
import type { Card, Evidence } from "./study-core.ts";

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

function source(id: string): Evidence {
  return { url: `https://archive.example/${id}`, title: id, scope: "general" };
}

test("provider exhaustion pauses the study and does not request a fallback", () => {
  assert.equal(providerStop(402, ""), "credits");
  assert.equal(providerStop(400, "personal-team-blocked:spending-limit"), "credits");
  assert.equal(providerStop(500, "You have run out of credits"), "credits");
  assert.equal(providerStop(402, "payment required"), "credits");
  assert.equal(providerStop(429, ""), "rate-limit");
  assert.equal(providerStop(500, "too many requests"), "rate-limit");
  assert.equal(providerStop(401, ""), "restricted");
  assert.equal(providerStop(403, "account-level restriction"), "restricted");
  assert.equal(providerStop(200, "out of credits"), null);
  assert.equal(providerStop(502, "spending-limit"), null);
  assert.equal(providerStop(503, "rate limit"), null);
  assert.equal(providerStop(404, ""), null);
  const server = readFileSync(new URL("./server.ts", import.meta.url), "utf8");
  const provider = server.slice(server.indexOf("async function askProvider"), server.indexOf("export const beginStudy"));
  const stopAt = provider.indexOf("providerStop(");
  const chatAt = provider.indexOf("chat/completions");
  assert.ok(stopAt >= 0 && chatAt > stopAt);
  assert.match(provider.slice(stopAt, chatAt), /return \{/);
  assert.ok(provider.indexOf("const wantWeb") < provider.indexOf("web_search"));
  const run = readFileSync(new URL("./run.ts", import.meta.url), "utf8");
  const pause = run.indexOf("if (answer.stopped)");
  assert.ok(pause >= 0);
  assert.ok(run.indexOf("allowed = false", pause) < run.indexOf("provider-stopped", pause));
  assert.equal(studyAnswerKind({ stopped: true, provider: "none", parsed: false }), "pause");
  assert.equal(studyAnswerKind({ stopped: false, provider: "none", parsed: false }), "failed");
  assert.equal(studyAnswerKind({ stopped: false, provider: "xai-responses", parsed: false }), "failed");
  assert.equal(parseStudyJson("not json").parsed, false);
  assert.equal(parseStudyJson('{"candidates":[]}').parsed, true);
  assert.equal(studyAnswerKind({ stopped: false, provider: "xai-responses", parsed: true }), "ready");
});

test("collection research keeps a full deck of sources and a card sees only its own", () => {
  const cited = source("cited");
  const uncited = Array.from({ length: 130 }, (_, index) => source(`old-${index}`));
  const saved = mergeCollection(emptyCollection(), {
    identity: { value: "Sample Deck", sourceUrl: cited.url },
  }, [cited, ...uncited]);
  assert.equal(saved.sources.length, 120);
  assert.equal(saved.identity?.value, "Sample Deck");
  assert.ok(saved.sources.some((item) => item.url === cited.url));
  const fresh = source("new-guide");
  const grown = mergeCollection(saved, {}, [fresh]);
  assert.equal(grown.sources.length, 120);
  assert.ok(grown.sources.some((item) => item.url === fresh.url));
  assert.ok(grown.sources.some((item) => item.url === cited.url));
  assert.equal(grown.identity?.sourceUrl, cited.url);
  const dozen = Array.from({ length: 12 }, (_, index) => source(`kept-${index}`));
  const thirteenth = mergeEvidence(dozen, [source("kept-12")]);
  assert.equal(thirteenth.length, 13);
  const withCards = mergeCollection(grown, {
    cardRefs: [0, 1, 2, 3, 4, 5].map((index) => ({
      name: `Face ${index}`,
      url: grown.sources[index]?.url,
      note: "A short retrieved note.",
    })),
  }, grown.sources, { artworkKey: "art-0", names: ["Face 0"] });
  const focused = evidenceForCard(withCards, { artworkKey: "art-0", name: "Face 0" });
  assert.ok(focused.length > 0);
  assert.ok(focused.length <= 12);
  assert.ok(focused.length < withCards.sources.length);
  const prompt = formatCollection(withCards, { artworkKey: "art-0", name: "Face 0" });
  assert.match(prompt, /Face 0/);
  assert.match(prompt, /other saved card sources were left out/);
  assert.doesNotMatch(prompt, /Face 5/);
  assert.doesNotMatch(prompt, /old-80/);
});

test("a checkpoint does not outlive a discarded draft, and a restart can restore it", () => {
  const named = cleanStudyRecord({
    artworkKey: "art",
    checkpoint: "examined",
    fields: {
      name: { value: "The Lantern", origin: "observed" },
      upright: { value: "A kept note.", origin: "observed" },
    },
    sources: [],
  });
  assert.ok(named);
  const filler = {
    name: "Card 001",
    suit: "custom",
    rank: "",
    keywords: "",
    upright: "Meaning not yet assigned.",
    reversed: "My own reading.",
    learnUrl: "",
  };
  assert.equal(completionHolds(named!, { artworkKey: "art", values: filler }), false);
  assert.equal(completionHolds(named!, { artworkKey: "art", values: { ...filler, name: "The Lantern", upright: "A kept note." } }), true);
  const failed = cleanStudyRecord({ artworkKey: "art", checkpoint: "failed", fields: {}, sources: [] });
  assert.equal(completionHolds(failed!, { artworkKey: "art" }), false);
  const empty = cleanStudyRecord({ artworkKey: "art", checkpoint: "unresolved", fields: {}, sources: [] });
  assert.equal(completionHolds(empty!, { artworkKey: "art" }), true);
  assert.equal(completionHolds(empty!, { artworkKey: "other" }), false);
  const restored = recoverableDraft(named!, filler);
  assert.equal(restored.name, "The Lantern");
  assert.equal(restored.upright, "A kept note.");
  assert.equal(restored.reversed, undefined);
  const notes = [{ cardId: 1, record: JSON.stringify(named) }];
  assert.deepEqual(completedCardIds(notes, [{ id: 1, artworkKey: "art", values: filler }]), []);
  assert.deepEqual(completedCardIds([], [{ id: 1, artworkKey: "art", values: filler }]), []);
  const patched = { ...filler, ...recoverableDraft(named!, filler) };
  assert.deepEqual(completedCardIds(notes, [{ id: 1, artworkKey: "art", values: patched }]), ["1"]);
});

test("provider exhaustion keeps finished cards and leaves the unfinished card retryable", async () => {
  const faces: Card[] = ["1", "2", "3"].map((id) => ({
    id,
    artworkKey: `art-${id}`,
    hasArtwork: true,
    values: { name: "Card 001", suit: "custom", rank: "", keywords: "", upright: "Meaning not yet assigned.", reversed: "", learnUrl: "" },
  }));
  let allowed = true;
  const studied: string[] = [];
  const checkpointed: string[] = [];
  const scope: Scope = { accountId: "a", deckId: "d", jobId: "j", consentRevision: 1 };
  const result = await studyCards(faces, scope, {
    authorized: async () => allowed,
    current: (id) => faces.find((card) => card.id === id) ?? null,
    analyze: async (card) => {
      studied.push(card.id);
      if (card.id === "2") {
        allowed = false;
        throw new Error("provider-stopped");
      }
      return { raw: { cardId: card.id, artworkKey: card.artworkKey, candidates: [] }, sources: [] };
    },
    apply: () => true,
    checkpoint: (outcome) => checkpointed.push(outcome.cardId),
  }, new AbortController().signal);
  assert.deepEqual(studied, ["1", "2"]);
  assert.deepEqual(checkpointed, ["1"]);
  assert.equal(result.interrupted, true);
  assert.equal(result.results.some((item) => item.cardId === "2"), false);
  assert.equal(result.results.some((item) => item.cardId === "3"), false);
});
