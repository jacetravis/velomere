import { CARD_TEMPLATES, cardFacePx, cardFrame, type CardTemplateId } from "../cards/shape.ts";
import type { Card } from "../cards/types.ts";

/** Journal-only deck. Never sent to Postgres as a decks row. */
export const FAVORITES_DECK_ID = -1;
export const FAVORITES_CAPACITY = 89;
export const FAVORITES_FULL_MESSAGE = "Your Favorites deck is full. Remove a card to make room.";
export const FAVORITES_BACK = "/backs/gathering-star.jpg";
export const FAVORITES_NAME = "Favorites";

export type FavoriteRef = {
  deckId: number;
  cardId: number;
  catalogSlug: string | null;
  cardKey: string;
  name: string;
};

/** One curated collection. Only Favorites is accepted today; the list can grow later. */
export type CuratedCollection = {
  id: string;
  refs: FavoriteRef[];
};

export type CuratedLibrary = {
  collections: CuratedCollection[];
  /** Newer wins. Equal revisions are joined so a stale library cannot drop cards. */
  revision?: number;
};

export type PhysicalBox = {
  template: CardTemplateId | null;
  width: number;
  length: number;
};

/**
 * Face-down Favorites is Long Tarot stock, 3.5 × 5.75.
 * 60 is about 20% smaller than the previous table pile (75).
 * Revealed cards still use their source deck's size.
 */
export const FAVORITES_PILE: PhysicalBox = { template: "long-tarot", width: 60, length: 60 };

export type ResolvedCard = Card & {
  sourceDeckId: number;
  sourceDeckName: string;
  catalogSlug: string | null;
};

export type FavoriteMove = {
  fromDeckId: number;
  fromCardId: number;
  ref: FavoriteRef;
};

const KNOWN = new Set(["favorites"]);

export function emptyCurated(): CuratedLibrary {
  return { collections: [{ id: "favorites", refs: [] }], revision: 0 };
}

function revisionOf(value: unknown) {
  if (!value || typeof value !== "object") return 0;
  const revision = (value as { revision?: unknown }).revision;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0) return 0;
  return Math.min(revision, 1_000_000_000);
}

function pairKey(deckId: number, cardId: number) {
  return `${deckId}:${cardId}`;
}

function cleanRef(value: unknown): FavoriteRef | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<FavoriteRef>;
  const deckId = Number(raw.deckId);
  const cardId = Number(raw.cardId);
  if (!Number.isInteger(deckId) || deckId <= 0 || !Number.isInteger(cardId) || cardId <= 0) return null;
  const slug = typeof raw.catalogSlug === "string" ? raw.catalogSlug.trim().slice(0, 80) : "";
  const key = typeof raw.cardKey === "string" ? raw.cardKey.trim().toLowerCase().slice(0, 80) : "";
  const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 120) : "";
  return {
    deckId,
    cardId,
    catalogSlug: slug || null,
    cardKey: key,
    name,
  };
}

/** Keep only known collections, unique source cards, and the capacity cap. */
export function cleanCurated(value: unknown): CuratedLibrary {
  const collections: CuratedCollection[] = [];
  const rawList = value && typeof value === "object" && Array.isArray((value as CuratedLibrary).collections)
    ? (value as CuratedLibrary).collections
    : [];
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const id = typeof item.id === "string" ? item.id : "";
    if (!KNOWN.has(id) || collections.some((collection) => collection.id === id)) continue;
    const seen = new Set<string>();
    const refs: FavoriteRef[] = [];
    const list = Array.isArray(item.refs) ? item.refs : [];
    for (const ref of list) {
      const clean = cleanRef(ref);
      if (!clean) continue;
      const key = pairKey(clean.deckId, clean.cardId);
      if (seen.has(key)) continue;
      seen.add(key);
      refs.push(clean);
      if (refs.length >= FAVORITES_CAPACITY) break;
    }
    collections.push({ id, refs });
  }
  if (!collections.some((collection) => collection.id === "favorites")) {
    collections.unshift({ id: "favorites", refs: [] });
  }
  return { collections, revision: revisionOf(value) };
}

export function favoritesOf(library: unknown): FavoriteRef[] {
  return cleanCurated(library).collections.find((collection) => collection.id === "favorites")?.refs ?? [];
}

export function isFavorited(library: unknown, deckId: number, cardId: number) {
  return favoritesOf(library).some((ref) => ref.deckId === deckId && ref.cardId === cardId);
}

export function sourceDeckCount(library: unknown) {
  return new Set(favoritesOf(library).map((ref) => ref.deckId)).size;
}

function writeFavorites(library: CuratedLibrary, refs: FavoriteRef[]): CuratedLibrary {
  const collections = library.collections.map((collection) =>
    collection.id === "favorites" ? { ...collection, refs } : collection,
  );
  if (!collections.some((collection) => collection.id === "favorites")) {
    collections.unshift({ id: "favorites", refs });
  }
  return { collections, revision: library.revision ?? 0 };
}

export function sameFavoriteRefs(a: unknown, b: unknown) {
  const left = favoritesOf(a);
  const right = favoritesOf(b);
  return left.length === right.length && left.every((ref, index) => ref.deckId === right[index]?.deckId && ref.cardId === right[index]?.cardId);
}

/**
 * Keep whichever list is newer.
 * When neither side has a newer revision, keep every card from both.
 * An older or empty account copy must not erase cards the reader just saved.
 */
export function mergeCurated(local: unknown, remote: unknown): CuratedLibrary {
  const left = cleanCurated(local);
  const right = cleanCurated(remote);
  const leftRev = left.revision ?? 0;
  const rightRev = right.revision ?? 0;
  if (leftRev !== rightRev) return leftRev > rightRev ? left : right;
  const seen = new Set<string>();
  const refs: FavoriteRef[] = [];
  for (const ref of [...favoritesOf(left), ...favoritesOf(right)]) {
    const key = pairKey(ref.deckId, ref.cardId);
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(ref);
    if (refs.length >= FAVORITES_CAPACITY) break;
  }
  return writeFavorites(left, refs);
}

export type FavoriteStatus = "added" | "removed" | "full" | "present";

/** Add without duplicating. A card already kept is a no-op and does not use another seat. */
export function addFavorite(library: unknown, ref: FavoriteRef): { status: FavoriteStatus; curated: CuratedLibrary } {
  const curated = cleanCurated(library);
  const refs = favoritesOf(curated);
  const clean = cleanRef(ref);
  if (!clean) return { status: "present", curated };
  if (refs.some((item) => item.deckId === clean.deckId && item.cardId === clean.cardId)) {
    return { status: "present", curated };
  }
  if (refs.length >= FAVORITES_CAPACITY) return { status: "full", curated };
  return { status: "added", curated: writeFavorites(curated, [...refs, clean]) };
}

export function removeFavorite(library: unknown, deckId: number, cardId: number): CuratedLibrary {
  const curated = cleanCurated(library);
  return writeFavorites(
    curated,
    favoritesOf(curated).filter((ref) => ref.deckId !== deckId || ref.cardId !== cardId),
  );
}

export function toggleFavorite(library: unknown, ref: FavoriteRef): { status: FavoriteStatus; curated: CuratedLibrary } {
  const curated = cleanCurated(library);
  const clean = cleanRef(ref);
  if (!clean) return { status: "present", curated };
  if (favoritesOf(curated).some((item) => item.deckId === clean.deckId && item.cardId === clean.cardId)) {
    return { status: "removed", curated: removeFavorite(curated, clean.deckId, clean.cardId) };
  }
  return addFavorite(curated, clean);
}

export function retargetFavorites(library: unknown, moves: readonly FavoriteMove[]): CuratedLibrary {
  const curated = cleanCurated(library);
  if (!moves.length) return curated;
  const next = favoritesOf(curated).map((ref) => {
    const move = moves.find((item) => item.fromDeckId === ref.deckId && item.fromCardId === ref.cardId);
    if (!move) return ref;
    const moved = cleanRef(move.ref);
    return moved ?? ref;
  });
  const seen = new Set<string>();
  const refs: FavoriteRef[] = [];
  for (const ref of next) {
    const clean = cleanRef(ref);
    if (!clean) continue;
    const key = pairKey(clean.deckId, clean.cardId);
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(clean);
  }
  if (refs.length < favoritesOf(curated).length) return curated;
  return writeFavorites(curated, refs.slice(0, FAVORITES_CAPACITY));
}

export function physicalInches(box: PhysicalBox) {
  const spec = CARD_TEMPLATES.find((item) => item.id === box.template) ?? { w: 2.75, h: 4.75 };
  const width = Number.isFinite(box.width) ? box.width : 100;
  const length = Number.isFinite(box.length) ? box.length : 100;
  const w = spec.w * (width / 100);
  const h = spec.h * (length / 100);
  return { w, h, aspect: cardFrame(box.template, width, length).aspect };
}

/** Bounding slot for a mixed spread. Every card fits inside it, so neighbors do not overlap. */
export function spreadSlot(boxes: readonly PhysicalBox[]) {
  const inches = (boxes.length ? boxes : [FAVORITES_PILE]).map(physicalInches);
  const w = Math.max(...inches.map((item) => item.w));
  const h = Math.max(...inches.map((item) => item.h));
  return { w, h, aspect: w / h };
}

export function placedInSlot(card: PhysicalBox, slot: { w: number; h: number }) {
  const inches = physicalInches(card);
  const widthRatio = slot.w > 0 ? inches.w / slot.w : 1;
  return { aspect: inches.aspect, widthRatio: Math.min(1, Math.max(0.2, widthRatio)) };
}

export function boxFacePx(box: PhysicalBox, deckScale = 100, viewportWidth = 0, rootPx = 16) {
  return cardFacePx(box.template, box.width, box.length, deckScale, viewportWidth, rootPx);
}

export function favoriteSpreadPlan(
  cards: readonly { id: number; sourceDeckId?: number }[],
  looks: Record<string, { cardTemplate?: CardTemplateId | null; cardWidth?: number; cardLength?: number } | undefined>,
  deckScale = 100,
  viewportWidth = 0,
  rootPx = 16,
) {
  const boxForCard = (card: { sourceDeckId?: number } | undefined): PhysicalBox => {
    const look = card?.sourceDeckId ? looks[String(card.sourceDeckId)] : undefined;
    return {
      template: look?.cardTemplate ?? "tarot",
      width: look?.cardWidth ?? 100,
      length: look?.cardLength ?? 100,
    };
  };
  const boxes = cards.map((card) => boxForCard(card));
  const slot = spreadSlot(boxes.length ? boxes : [FAVORITES_PILE]);
  const pile = placedInSlot(FAVORITES_PILE, slot);
  const slotPx = Math.max(...(boxes.length ? boxes : [FAVORITES_PILE]).map((box) => boxFacePx(box, deckScale, viewportWidth, rootPx)));
  return {
    slotAspect: slot.aspect,
    slotPx,
    pile,
    boxFor: (cardId: number) => placedInSlot(boxForCard(cards.find((card) => card.id === cardId)), slot),
  };
}

/**
 * An open reading keeps its saved inventory.
 * Membership changes apply only when there is no saved reading to preserve.
 */
export function readingInventory(savedIds: readonly number[] | null, liveIds: readonly number[]) {
  if (savedIds) return [...savedIds];
  return [...liveIds];
}

/** A missing Favorites picture is filled from the source deck. A picture already resolved is left alone. */
export function withSourcePictures<T extends { id: number; imageUrl: string | null }>(
  cards: readonly T[],
  pictures: ReadonlyMap<number, string | null | undefined>,
): T[] {
  return cards.map((card) => {
    if (card.imageUrl) return card;
    const picture = pictures.get(card.id);
    if (!picture) return card;
    return { ...card, imageUrl: picture };
  });
}

export function unavailableCard(id: number, ref?: FavoriteRef | null): ResolvedCard {
  return {
    id,
    name: ref?.name || "Unavailable card",
    suit: "custom",
    rank: "",
    keywords: "",
    upright: "",
    reversed: "",
    imageUrl: null,
    isSeed: false,
    sortOrder: 0,
    imageScale: 100,
    imageScaleX: null,
    imageX: 0,
    imageY: 0,
    imageRadius: 2,
    learnUrl: null,
    createdAt: "",
    sourceDeckId: ref?.deckId ?? 0,
    sourceDeckName: ref ? "Unavailable deck" : "",
    catalogSlug: ref?.catalogSlug ?? null,
  };
}

export function assembleReadingDeck(input: {
  live: readonly ResolvedCard[];
  inventory: readonly number[] | null;
  remembered: Map<number, ResolvedCard>;
  refs: readonly FavoriteRef[];
}): ResolvedCard[] {
  const live = new Map(input.live.map((card) => [card.id, card]));
  if (!input.inventory) return input.live.map((card) => card);
  return input.inventory.map((id) => {
    const resolved = live.get(id) ?? input.remembered.get(id);
    if (resolved) return resolved;
    const missing = unavailableCard(id, input.refs.find((ref) => ref.cardId === id) ?? null);
    input.remembered.set(id, missing);
    return missing;
  });
}
