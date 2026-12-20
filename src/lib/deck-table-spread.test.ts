import assert from "node:assert/strict";
import test from "node:test";
import { drawNext, startSession, type DrawnCard } from "./spreads/engine.ts";

const memory = new Map<string, string>();
if (typeof globalThis.localStorage === "undefined") {
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
      removeItem: (key: string) => {
        memory.delete(key);
      },
      clear: () => memory.clear(),
    },
  });
}

const card: DrawnCard = {
  deckId: 7,
  deckName: "Under the Oak",
  cardId: 11,
  cardName: "Temperance",
  upright: "upright",
  reversed: "reversed",
  imageUrl: null,
  keywords: "quiet",
  suit: "major",
  rank: "14",
};

test("a saved default replaces an open spread that has not dealt a card", async () => {
  const { useSpreads } = await import("./spreads/store.ts");
  const { installDeckSpread } = await import("./deck-table-spread.ts");
  const four = useSpreads.getState().effective("under-the-oak-four");
  const one = useSpreads.getState().effective("std-one-card");
  assert.ok(four && one);
  useSpreads.setState({ activeSpreadId: four.id, session: startSession(four) });
  installDeckSpread(one.id);
  assert.equal(useSpreads.getState().activeSpreadId, one.id);
  assert.equal(useSpreads.getState().session, null);
});

test("cards already out stay until the deck save replaces that spread", async () => {
  const { useSpreads } = await import("./spreads/store.ts");
  const { installDeckSpread } = await import("./deck-table-spread.ts");
  const four = useSpreads.getState().effective("under-the-oak-four");
  const one = useSpreads.getState().effective("std-one-card");
  assert.ok(four && one);
  const open = drawNext(startSession(four), "draw-1", card);
  useSpreads.setState({ activeSpreadId: one.id, session: open });
  installDeckSpread(one.id);
  assert.equal(useSpreads.getState().session?.spread.id, four.id);
  assert.equal(useSpreads.getState().activeSpreadId, four.id);
  installDeckSpread(one.id, true);
  assert.equal(useSpreads.getState().session, null);
  assert.equal(useSpreads.getState().activeSpreadId, one.id);
});

test("a deck's saved spread wins over an older table preference", async () => {
  const { useJournal } = await import("./journal/store.ts");
  const { resolveTablePrefs } = await import("./table-prefs.ts");
  useJournal.getState().saveDeckLook(7, { defaultSpreadId: "std-one-card" });
  useJournal.getState().saveTableDefaults({
    deckId: 7,
    deck: {
      spreadId: "under-the-oak-four",
      deckScale: 100,
      hand: "right",
      includeReversals: false,
      shuffleStyle: "riffle_bridge",
      cutStyle: "turn",
    },
  });
  assert.equal(resolveTablePrefs(7, 100).spreadId, "std-one-card");
});

test("a new standard deck starts on One Card, and a chosen spread is kept", async () => {
  const { useJournal, applyStarterDecks } = await import("./journal/store.ts");
  useJournal.setState({ deckLooks: {} });
  applyStarterDecks([{ id: 3, name: "Rider–Waite–Smith", locked: true, catalogSlug: "rider-waite-smith" }]);
  assert.equal(useJournal.getState().deckLooks["3"]?.defaultSpreadId, "std-one-card");
  const chosen = { ...useJournal.getState().deckLooks["3"], defaultSpreadId: "std-celtic-cross" };
  useJournal.getState().saveDeckLook(3, chosen);
  applyStarterDecks([{ id: 3, name: "Rider–Waite–Smith", locked: true, catalogSlug: "rider-waite-smith" }]);
  assert.equal(useJournal.getState().deckLooks["3"]?.defaultSpreadId, "std-celtic-cross");
});

test("an existing standard deck without a saved spread is not assigned one", async () => {
  const { useJournal, applyStarterDecks, completeLook } = await import("./journal/store.ts");
  useJournal.setState({
    deckLooks: {
      "4": completeLook({ cardBack: "/cards/catalog/thoth/back.jpg?v=7" }),
    },
  });
  applyStarterDecks([{ id: 4, name: "Thoth", locked: true, catalogSlug: "thoth" }]);
  assert.equal(useJournal.getState().deckLooks["4"]?.defaultSpreadId, undefined);
});

