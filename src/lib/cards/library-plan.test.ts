import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_LIBRARY_SLUG, LIBRARY, libraryByName, librarySlugsForAccount } from "./library.ts";
import { cardKey, nextDrawOrder, planStandardCards, type CatalogCard } from "./library-plan.ts";

function card(name: string, suit: string, rank: string, sortOrder = 0): CatalogCard {
  return {
    name,
    suit,
    rank,
    keywords: "kept",
    upright: "Upright text",
    reversed: "Reversed text",
    image: `/cards/${name}.jpg`,
    sortOrder,
    imageScale: 100,
    imageScaleX: null,
    imageX: 0,
    imageY: 0,
    imageRadius: 2,
    learnUrl: "https://example.com/card",
  };
}

test("marseille remains the Besançon catalog and Jean Dodal is a separate deck", () => {
  assert.equal(libraryByName("Marseille")?.slug, "marseille");
  assert.equal(libraryByName("Tarot de Marseille")?.slug, "marseille");
  assert.equal(libraryByName("Tarot de Besançon — Lequart")?.slug, "marseille");
  assert.equal(libraryByName("Tarot de Marseille — Jean Dodal")?.slug, "marseille-dodal");
  assert.equal(libraryByName("Jean Dodal")?.slug, "marseille-dodal");
  assert.equal(libraryByName("Rider-Waite-Smith")?.slug, "rider-waite-smith");
  assert.equal(LIBRARY[0]?.slug, DEFAULT_LIBRARY_SLUG);
  assert.equal(libraryByName("Thoth")?.slug, "thoth");
  assert.equal(libraryByName("My Thoth notes"), undefined);
  assert.equal(librarySlugsForAccount("info@jacetravis.com").includes("thoth"), true);
  assert.equal(librarySlugsForAccount(" Info@JaceTravis.com ").includes("thoth"), true);
  assert.equal(librarySlugsForAccount("reader@example.com").includes("thoth"), false);
  assert.equal(librarySlugsForAccount(null).includes("thoth"), false);
  assert.equal(librarySlugsForAccount("reader@example.com").includes("rider-waite-smith"), true);
  assert.equal(libraryByName("Florentine Minchiate — Baragioli")?.slug, "florentine-minchiate");
  assert.equal(LIBRARY.length, 10);
});

test("cards keep their identity when only the historical name changes", () => {
  const plan = planStandardCards(
    "marseille",
    [{ id: 7, suit: "major", rank: "II" }],
    [card("Junon / Juno", "major", "II")],
  );
  assert.deepEqual(plan.updates.map((item) => item.id), [7]);
  assert.equal(plan.inserts.length, 0);
  assert.deepEqual(plan.retireIds, []);
});

test("Visconti placeholder swords become the Ace and Ten without new identities", () => {
  const plan = planStandardCards(
    "visconti-sforza",
    [
      { id: 4, suit: "swords", rank: "s0" },
      { id: 9, suit: "swords", rank: "s1" },
    ],
    [card("Ace of Swords", "swords", "Ace", 1), card("10 of Swords", "swords", "10", 2)],
  );
  assert.deepEqual(
    plan.updates.map((item) => [item.id, item.card.name]),
    [
      [4, "Ace of Swords"],
      [9, "10 of Swords"],
    ],
  );
  assert.equal(plan.inserts.length, 0);
  assert.equal(cardKey("swords", "s0"), "swords:s0");
});

test("an extra Magus is retired and a missing card is added", () => {
  const plan = planStandardCards(
    "thoth",
    [
      { id: 1, suit: "major", rank: "I" },
      { id: 2, suit: "major", rank: "I-alt" },
    ],
    [card("The Magus", "major", "I")],
  );
  assert.deepEqual(plan.updates.map((item) => item.id), [1]);
  assert.deepEqual(plan.retireIds, [2]);
  assert.equal(plan.inserts.length, 0);
});

test("shuffled order survives and new cards are appended", () => {
  assert.deepEqual(nextDrawOrder([30, 10, 20], new Set([10, 20, 40]), [40]), [10, 20, 40]);
});
