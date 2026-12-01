import { normalizeSuit } from "./types";

export type CatalogCard = {
  name: string;
  suit: string;
  rank: string;
  keywords: string;
  upright: string;
  reversed: string;
  image: string;
  sortOrder: number;
  imageScale: number;
  imageScaleX: number | null;
  imageX: number;
  imageY: number;
  imageRadius: number;
  learnUrl: string | null;
};

export type CatalogDeck = {
  slug: string;
  name: string;
  aliases: string[];
  back: string;
  cards: CatalogCard[];
};

export type InstalledCard = {
  id: number;
  suit: string;
  rank: string;
};

/** Previous placeholder ranks that belong to a known historical card. */
const LEGACY_KEYS: Record<string, Record<string, string>> = {
  "visconti-sforza": {
    "swords:s0": "swords:ace",
    "swords:s1": "swords:10",
  },
};

export function cardKey(suit: string, rank: string): string {
  return `${normalizeSuit(suit)}:${rank.trim().toLowerCase()}`;
}

export function planStandardCards(slug: string, existing: InstalledCard[], catalog: CatalogCard[]) {
  const wanted = new Map<string, CatalogCard>();
  for (const card of catalog) {
    const key = cardKey(card.suit, card.rank);
    if (wanted.has(key)) throw new Error(`The ${slug} catalog repeats ${key}.`);
    wanted.set(key, card);
  }
  const legacy = LEGACY_KEYS[slug] ?? {};
  const claimed = new Map<string, InstalledCard>();
  const retireIds: number[] = [];
  const ambiguous: string[] = [];
  const ordered = [...existing].sort((a, b) => a.id - b.id);
  for (const card of ordered) {
    const exact = cardKey(card.suit, card.rank);
    const key = wanted.has(exact) ? exact : legacy[exact];
    if (!key || !wanted.has(key)) {
      retireIds.push(card.id);
      continue;
    }
    const prior = claimed.get(key);
    if (prior) {
      ambiguous.push(key);
      retireIds.push(card.id);
      continue;
    }
    claimed.set(key, card);
  }
  if (ambiguous.length) {
    throw new Error(`The ${slug} deck has more than one card for ${ambiguous.join(", ")}.`);
  }
  const updates: { id: number; card: CatalogCard }[] = [];
  const inserts: CatalogCard[] = [];
  for (const [key, card] of wanted) {
    const match = claimed.get(key);
    if (match) updates.push({ id: match.id, card });
    else inserts.push(card);
  }
  inserts.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  return { updates, inserts, retireIds };
}

/** Keep the shuffled order, drop cards that leave the catalog, and append new ones. */
export function nextDrawOrder(drawPile: readonly number[], keptIds: ReadonlySet<number>, addedIds: readonly number[]) {
  const survivors = drawPile.filter((id) => keptIds.has(id));
  const seen = new Set(survivors);
  const added = addedIds.filter((id) => !seen.has(id));
  return [...survivors, ...added];
}
