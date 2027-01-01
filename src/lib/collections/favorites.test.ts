import assert from "node:assert/strict";
import test from "node:test";
import {
  FAVORITES_CAPACITY,
  FAVORITES_PILE,
  addFavorite,
  assembleReadingDeck,
  cleanCurated,
  emptyCurated,
  favoritesOf,
  isFavorited,
  physicalInches,
  placedInSlot,
  readingInventory,
  removeFavorite,
  sourceDeckCount,
  spreadSlot,
  toggleFavorite,
  withSourcePictures,
  type FavoriteRef,
  type ResolvedCard,
} from "./favorites.ts";

function ref(deckId: number, cardId: number, name = "The Fool"): FavoriteRef {
  return { deckId, cardId, catalogSlug: deckId === 1 ? "thoth" : "rider-waite-smith", cardKey: "major:0", name };
}

function card(id: number, deckId: number, name: string): ResolvedCard {
  return {
    id,
    name,
    suit: "major",
    rank: "0",
    keywords: "",
    upright: "upright",
    reversed: "reversed",
    imageUrl: `/cards/${id}.jpg`,
    isSeed: true,
    sortOrder: 0,
    imageScale: 100,
    imageScaleX: null,
    imageX: 0,
    imageY: 0,
    imageRadius: 2,
    learnUrl: null,
    createdAt: "",
    sourceDeckId: deckId,
    sourceDeckName: `Deck ${deckId}`,
    catalogSlug: null,
  };
}

test("favorites starts empty and keeps two fools from different decks", () => {
  let curated = emptyCurated();
  assert.equal(favoritesOf(curated).length, 0);
  curated = addFavorite(curated, ref(1, 10, "The Fool")).curated;
  curated = addFavorite(curated, ref(2, 20, "The Fool")).curated;
  const kept = favoritesOf(curated);
  assert.equal(kept.length, 2);
  assert.equal(sourceDeckCount(curated), 2);
  assert.equal(isFavorited(curated, 1, 10), true);
  assert.equal(isFavorited(curated, 2, 20), true);
  assert.notEqual(kept[0]?.cardId, kept[1]?.cardId);
});

test("adding the same card again does not take another seat", () => {
  const once = addFavorite(emptyCurated(), ref(3, 8, "The Star"));
  const twice = addFavorite(once.curated, ref(3, 8, "The Star"));
  assert.equal(twice.status, "present");
  assert.equal(favoritesOf(twice.curated).length, 1);
});

test("the 90th card is refused and the first 89 stay", () => {
  let curated = emptyCurated();
  for (let n = 1; n <= FAVORITES_CAPACITY; n += 1) {
    const result = addFavorite(curated, ref(n, n, `Card ${n}`));
    assert.equal(result.status, "added");
    curated = result.curated;
  }
  const blocked = addFavorite(curated, ref(90, 90, "One too many"));
  assert.equal(blocked.status, "full");
  assert.equal(favoritesOf(blocked.curated).length, FAVORITES_CAPACITY);
  assert.equal(favoritesOf(blocked.curated)[0]?.name, "Card 1");
  assert.equal(isFavorited(blocked.curated, 90, 90), false);
  const removed = toggleFavorite(blocked.curated, ref(1, 1, "Card 1"));
  assert.equal(removed.status, "removed");
  assert.equal(favoritesOf(removed.curated).length, 88);
});

test("removing a favorite only drops that reference", () => {
  let curated = addFavorite(emptyCurated(), ref(4, 4, "The Moon")).curated;
  curated = addFavorite(curated, ref(5, 5, "The Sun")).curated;
  curated = removeFavorite(curated, 4, 4);
  assert.equal(isFavorited(curated, 4, 4), false);
  assert.equal(isFavorited(curated, 5, 5), true);
});

test("clean keeps capacity, drops junk, and survives a reload shape", () => {
  const messy = {
    collections: [
      {
        id: "favorites",
        refs: [
          ref(1, 1, "Kept"),
          ref(1, 1, "Duplicate"),
          { deckId: 0, cardId: 3, catalogSlug: null, cardKey: "", name: "Bad" },
          { deckId: "nope" },
          ...Array.from({ length: 100 }, (_, index) => ref(2, index + 10, `Extra ${index}`)),
        ],
      },
      { id: "later", refs: [ref(9, 9)] },
    ],
  };
  const cleaned = cleanCurated(messy);
  const again = cleanCurated(JSON.parse(JSON.stringify(cleaned)));
  assert.deepEqual(favoritesOf(again).map((item) => item.cardId), favoritesOf(cleaned).map((item) => item.cardId));
  assert.equal(favoritesOf(cleaned).length, FAVORITES_CAPACITY);
  assert.equal(cleaned.collections.some((item) => item.id === "later"), false);
  assert.equal(favoritesOf(cleaned).some((item) => item.cardId === 1), true);
});

test("an open reading ignores membership changes until the next fresh deal", () => {
  const saved = [4, 5, 6];
  const live = [5, 6, 7];
  assert.deepEqual(readingInventory(saved, live), saved);
  assert.deepEqual(readingInventory(null, live), live);
  const remembered = new Map<number, ResolvedCard>();
  const deck = assembleReadingDeck({
    live: [card(5, 2, "Five"), card(7, 2, "Seven")],
    inventory: saved,
    remembered,
    refs: [ref(2, 4, "Four"), ref(2, 6, "Six")],
  });
  assert.deepEqual(deck.map((item) => item.id), saved);
  assert.equal(deck[0]?.name, "Four");
  assert.equal(deck[0]?.imageUrl, null);
  assert.equal(deck[1]?.name, "Five");
  assert.notEqual(deck[2]?.name, "Seven");
});

test("face-down favorites share one long tarot box and face-up cards keep their source box", () => {
  const pile = physicalInches(FAVORITES_PILE);
  assert.ok(Math.abs(pile.w - 3.5 * 0.75) < 1e-9);
  assert.ok(Math.abs(pile.h - 5.75 * 0.75) < 1e-9);
  assert.ok(Math.abs(pile.aspect - 3.5 / 5.75) < 1e-9);
  const square = { template: "oracle" as const, width: 160, length: 100 };
  const narrow = { template: "tarot" as const, width: 55, length: 140 };
  const wide = { template: "oracle" as const, width: 150, length: 70 };
  const slot = spreadSlot([FAVORITES_PILE, square, narrow, wide]);
  for (const box of [FAVORITES_PILE, square, narrow, wide]) {
    const placed = placedInSlot(box, slot);
    const inches = physicalInches(box);
    assert.ok(inches.w <= slot.w + 0.001);
    assert.ok(inches.h <= slot.h + 0.001);
    assert.ok(placed.widthRatio <= 1);
  }
  assert.notEqual(physicalInches(square).aspect, pile.aspect);
  assert.notEqual(physicalInches(narrow).aspect, physicalInches(wide).aspect);
});

test("a favorites face uses the source picture and does not replace one that already resolved", () => {
  const kept = withSourcePictures(
    [
      { id: 1, imageUrl: "/cards/catalog/rider-waite-smith/14-death.jpg?v=7" },
      { id: 2, imageUrl: null },
      { id: 3, imageUrl: null },
    ],
    new Map<number, string | null>([
      [1, "data:image/jpeg;base64,should-not-replace"],
      [2, "data:image/jpeg;base64,source"],
    ]),
  );
  assert.equal(kept[0]?.imageUrl, "/cards/catalog/rider-waite-smith/14-death.jpg?v=7");
  assert.equal(kept[1]?.imageUrl, "data:image/jpeg;base64,source");
  assert.equal(kept[2]?.imageUrl, null);
});
