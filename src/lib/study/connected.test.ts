import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { importDeckFile, writeDeckZip } from "@/lib/cards/zip.ts";
import { studyCardFromRecord, templatePlaceholderFields } from "./adapt.ts";
import { importStudyOffer } from "./import-study.ts";
import { collectRetrievalSources, parseStudyJson } from "./retrieval.ts";
import { matchingNotes, readStudyNote } from "./sidecar.ts";
import type { Card } from "./study-core.ts";

function fromArchive(cards: Awaited<ReturnType<typeof importDeckFile>>["cards"]): Card[] {
  return cards.map((draft, index) => studyCardFromRecord({
    id: index + 1,
    name: draft.name,
    suit: draft.suit,
    rank: draft.rank,
    keywords: draft.keywords,
    upright: draft.upright,
    reversed: draft.reversed,
    learnUrl: draft.learnUrl,
    imageUrl: draft.image ? "data:image/jpeg;base64,YQ==" : null,
  }, { placeholderFields: undefined }));
}

test("a filler archive offers every face and not the back", async () => {
  const data = readFileSync(new URL("./fixtures/Study_Filler_78.zip", import.meta.url));
  const archive = await importDeckFile(new Uint8Array(data));
  assert.equal(archive.cards.length, 78);
  assert.equal(archive.cards.some((card) => card.imageName === "card-back.jpg"), false);
  const cards = archive.cards.map((draft, index) => {
    const card = studyCardFromRecord({
      id: index + 1,
      name: draft.name,
      suit: draft.suit,
      rank: draft.rank,
      keywords: draft.keywords,
      upright: draft.upright,
      reversed: draft.reversed,
      learnUrl: draft.learnUrl,
      imageUrl: draft.image ? "data:image/jpeg;base64,YQ==" : null,
    });
    return { ...card, placeholderFields: templatePlaceholderFields(card) };
  });
  const offer = importStudyOffer(cards, true, true);
  assert.equal(offer.eligible, 78);
  assert.equal(offer.show, true);
  assert.equal(importStudyOffer(cards, false, true).show, false);
  assert.equal(cards[0]?.placeholderFields?.includes("name"), true);
});

test("one unfinished card is offered and a finished card is not", async () => {
  const filler = await importDeckFile(new Uint8Array(readFileSync(new URL("./fixtures/Study_Filler_1.zip", import.meta.url))));
  const done = await importDeckFile(new Uint8Array(readFileSync(new URL("./fixtures/Study_Completed_1.zip", import.meta.url))));
  assert.equal(importStudyOffer(fromArchive(filler.cards), true, true).eligible, 1);
  assert.equal(importStudyOffer(fromArchive(done.cards), true, true).show, false);
});

test("retrieval metadata is kept and a url in the answer is not", () => {
  const body = {
    output_text: "See https://invented.example/card",
    output: [
      { type: "web_search_call", query: "https://ignored.example/query" },
      {
        type: "message",
        content: [{
          type: "output_text",
          text: "The printed title is The Lantern. https://invented.example/card",
          annotations: [{ type: "citation", url: "https://artist.example/lantern", title: "Artist" }],
        }],
      },
    ],
  };
  const sources = collectRetrievalSources(body);
  assert.deepEqual(sources.map((source) => source.url), ["https://artist.example/lantern"]);
  const parsed = parseStudyJson('{"candidates":[{"field":"name","value":"The Lantern","origin":"observed"}],"deckNote":"synthetic"}');
  assert.equal(parsed.candidates.length, 1);
  assert.equal(parsed.deckNote, "synthetic");
});

test("an untrusted sidecar cannot invent text or turn AI on", () => {
  const note = readStudyNote(JSON.stringify({
    kind: "solace-study-notes",
    ai: true,
    canonical: true,
    cards: [{
      artworkKey: "art",
      fields: {
        name: { value: "Other name", origin: "observed" },
        upright: { value: "Kept", origin: "observed" },
        learnUrl: { value: "https://127.0.0.1/secret", origin: "source-supported", sourceUrl: "https://127.0.0.1/secret" },
      },
      sources: [{ url: "http://evil.example", title: "no", scope: "general" }],
    }],
  }));
  assert.ok(note);
  const matched = matchingNotes(note!, [{
    id: "1",
    artworkKey: "art",
    values: { name: "The Lantern", suit: "custom", rank: "", keywords: "", upright: "Kept", reversed: "", learnUrl: "" },
  }]);
  assert.equal(matched.length, 1);
  assert.equal(matched[0]?.fields.name, undefined);
  assert.equal(matched[0]?.fields.upright?.value, "Kept");
  assert.equal(matched[0]?.fields.learnUrl, undefined);
  const zipped = writeDeckZip([], {
    edge: 100, edgeColor: 0, edgeSat: 0, edgeLight: 26, cardThickness: 75, cardRadius: 5,
    cardWidth: 55, cardLength: 55, cardLocked: false, cardTemplate: "oracle",
    backX: 0, backY: 0, backScale: 100, backRotate: 0, cardBackName: null, cardBack: null,
    stockBackName: null, stockBack: null, stockBackPath: null, customSuits: [],
    tableImageName: null, tableImage: null, tableX: 0, tableY: 0, tableScale: 100, tableRotate: 0,
    tableColor: 0, tableSat: 100, tableLight: 100, tableContrast: 100, tableVignette: 18, deckScale: 100,
  });
  assert.ok(zipped.byteLength > 0);
});

test("import starts study only after the deck is saved", () => {
  const source = readFileSync(new URL("../../components/deck-index.tsx", import.meta.url), "utf8");
  const commit = source.slice(source.indexOf("const commitZip"));
  assert.ok(commit.indexOf("outcome.wrote") < commit.indexOf("beginStudy"));
  assert.ok(commit.includes('studyChoice !== "manual"'));
  assert.equal(source.includes("scriptorium"), false);
});
