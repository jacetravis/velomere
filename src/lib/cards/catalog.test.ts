import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cleanLearnUrl } from "@/lib/links.ts";
import { CATALOG_VERSION } from "./catalog-version.ts";
import { LIBRARY } from "./library.ts";

type CatalogCard = {
  name: string;
  suit: string;
  rank: string;
  keywords: string;
  upright: string;
  reversed: string;
  image: string;
  learnUrl: string;
  imageScaleX: number | null;
  sortOrder: number;
};

type CatalogFile = {
  version: string;
  decks: { slug: string; name: string; aliases: string[]; back: string; cards: CatalogCard[] }[];
};

const catalog = JSON.parse(readFileSync(new URL("./library-cards.json", import.meta.url), "utf8")) as CatalogFile;
const OFFICIAL = [
  ["ttos-chromatic-calibration", "TToS Chromatic Calibration", 38],
  ["rider-waite-smith", "Rider–Waite–Smith", 78],
  ["visconti-sforza", "Visconti–Sforza", 74],
  ["sola-busca", "Sola Busca", 78],
  ["marseille-dodal", "Tarot de Marseille — Jean Dodal", 78],
  ["marseille", "Tarot de Besançon — Lequart", 78],
  ["florentine-minchiate", "Florentine Minchiate — Baragioli", 97],
  ["etteilla-i-basan", "Grand Etteilla I — Basan", 78],
  ["etteilla-i-grimaud", "Grand Etteilla I — Grimaud", 78],
  ["etteilla-ii-pussey", "Grand Etteilla II — Pussey", 78],
  ["etteilla-ii-orsini", "Grand Etteilla II — Orsini", 78],
  ["etteilla-iii-1870", "Grand Etteilla III — 1870", 78],
] as const;

test("the official standard catalog is the twelve-deck 911-card library", () => {
  assert.equal(catalog.version, CATALOG_VERSION);
  assert.match(catalog.version, /^threshold-standard-library-v3-/);
  const standard = catalog.decks.filter((deck) => !["this-might-hurt", "thoth"].includes(deck.slug));
  assert.deepEqual(
    standard.map((deck) => [deck.slug, deck.name, deck.cards.length]),
    OFFICIAL.map((deck) => [...deck]),
  );
  assert.equal(standard.reduce((sum, deck) => sum + deck.cards.length, 0), 911);
  assert.deepEqual(LIBRARY.map((deck) => deck.slug), OFFICIAL.map((deck) => deck[0]));
  assert.deepEqual(
    standard.map((deck) => [deck.slug, deck.name, deck.back, deck.aliases]),
    LIBRARY.map((deck) => [deck.slug, deck.name, deck.back, [...deck.aliases]]),
  );

  const hurt = catalog.decks.find((deck) => deck.slug === "this-might-hurt");
  assert.equal(hurt?.cards.length, 78);
  assert.equal(hurt?.cards.find((card) => card.suit === "swords" && card.rank === "Ace")?.image, "/cards/catalog/this-might-hurt/51-ace-of-swords.jpg");
  assert.equal(hurt?.back, "/cards/catalog/this-might-hurt/back.jpg");

  const thoth = catalog.decks.find((deck) => deck.slug === "thoth");
  assert.equal(thoth?.cards.filter((card) => card.name.toLowerCase().includes("magus")).length, 1);
  const besancon = catalog.decks.find((deck) => deck.slug === "marseille");
  const dodal = catalog.decks.find((deck) => deck.slug === "marseille-dodal");
  assert.ok(besancon?.cards.some((card) => card.name.startsWith("Junon")));
  assert.ok(besancon?.cards.some((card) => card.name === "Jupiter"));
  assert.equal(dodal?.cards.some((card) => /junon|jupiter/i.test(card.name)), false);
  assert.ok(dodal?.cards.some((card) => /papesse|pope|pape/i.test(card.name)));

  const visconti = catalog.decks.find((deck) => deck.slug === "visconti-sforza");
  assert.ok(visconti);
  const viscontiSuits = new Map<string, number>();
  for (const card of visconti.cards) viscontiSuits.set(card.suit, (viscontiSuits.get(card.suit) ?? 0) + 1);
  assert.equal(viscontiSuits.get("major"), 20);
  assert.equal(viscontiSuits.get("cups"), 14);
  assert.equal(viscontiSuits.get("wands"), 14);
  assert.equal(viscontiSuits.get("pentacles"), 13);
  assert.equal(viscontiSuits.get("swords"), 13);
  assert.equal(
    visconti.cards.some((card) => /devil|tower|three of swords|knight of pentacles|knight of coins/i.test(card.name)),
    false,
  );

  const minchiate = catalog.decks.find((deck) => deck.slug === "florentine-minchiate");
  assert.equal(minchiate?.cards.length, 97);
  assert.equal(minchiate?.cards.filter((card) => card.suit === "major").length, 41);

  const etteilla = catalog.decks.filter((deck) => deck.slug.startsWith("etteilla-"));
  assert.equal(etteilla.length, 5);
  const aces = etteilla.map((deck) => deck.cards.find((card) => card.suit === "batons" && card.rank === "Ace")?.upright);
  assert.equal(aces.length, 5);
  assert.equal(new Set(aces).size, 5);
  assert.match(aces[0] ?? "", /^Naissance/);
  assert.match(aces[1] ?? "", /^Naissance/);
  assert.match(aces[2] ?? "", /^Chute/);
  assert.match(aces[3] ?? "", /^Chute/);
  assert.match(aces[4] ?? "", /^Chute/);

  const seen = new Map<string, string>();
  for (const deck of LIBRARY) {
    for (const label of [deck.name, ...deck.aliases]) {
      const key = label.toLowerCase();
      const prior = seen.get(key);
      if (prior && prior !== deck.slug) assert.fail(`${label} belongs to both ${prior} and ${deck.slug}`);
      seen.set(key, deck.slug);
    }
  }
  for (const deck of catalog.decks) {
    const keys = new Set<string>();
    for (const card of deck.cards) {
      const key = `${card.suit}:${card.rank}`.toLowerCase();
      assert.equal(keys.has(key), false, `${deck.slug} repeats ${key}`);
      keys.add(key);
      assert.ok(card.upright.trim() && card.reversed.trim(), card.name);
      assert.ok(card.keywords.trim(), card.name);
      assert.ok(card.learnUrl.startsWith("https://"), card.name);
      assert.equal(cleanLearnUrl(card.learnUrl), card.learnUrl, card.learnUrl);
      assert.ok(card.upright.length <= 8000 && card.reversed.length <= 8000);
      assert.ok(card.keywords.length <= 240);
      assert.equal("imageScaleX" in card, true);
      assert.match(card.image, /^\/cards\/catalog\//);
    }
  }
});
