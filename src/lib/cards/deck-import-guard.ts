import { defaultSort, normalizeSuit } from "./types.ts";

/**
 * Preflight for a deck zip import.
 * A matching name is not a match. A missing card list is not a match.
 * This module does not merge, delete an existing deck, or replace one.
 */

export type DeckContentCard = {
  name: string;
  suit: string;
  rank?: string | null;
  keywords?: string | null;
  upright?: string | null;
  reversed?: string | null;
  sortOrder?: number | null;
  imageScale?: number | null;
  imageScaleX?: number | null;
  imageX?: number | null;
  imageY?: number | null;
  imageRadius?: number | null;
  learnUrl?: string | null;
  /** A mark of the picture bytes, or a stored picture address. Not a deck id. */
  imageMark?: string | null;
};

export type ExistingDeck = {
  id: number;
  name: string;
  locked: boolean;
  /** Null means the cards could not be read. That is not evidence of a match. */
  cards: readonly DeckContentCard[] | null;
};

export type IncomingDeck = {
  name: string;
  cards: readonly DeckContentCard[] | null;
};

export type DeckImportVerdict =
  | { kind: "fresh" }
  | { kind: "ambiguous" }
  | { kind: "same-name-different"; deckId: number; deckName: string; locked: boolean }
  | { kind: "exact"; deckId: number; deckName: string; locked: boolean; keepBoth: "available" | "unavailable" };

export type CommitResult = {
  wrote: boolean;
  partial: boolean;
  reason: "created" | "skipped" | "exact" | "same-name-different" | "ambiguous" | "name-taken" | "protected" | "failed";
  deckId: number | null;
  replay: boolean;
};

export type DeckImportWriter = {
  list(): Promise<readonly ExistingDeck[]>;
  create(name: string): Promise<{ id: number }>;
  write(deckId: number, cards: readonly DeckContentCard[]): Promise<void>;
  remove(deckId: number): Promise<void>;
};

function foldName(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function reservedName(name: string) {
  return foldName(name) === "velomere";
}

function markBytes(bytes: Uint8Array) {
  let hash = 2166136261;
  for (let index = 0; index < bytes.length; index += 1) {
    hash ^= bytes[index];
    hash = Math.imul(hash, 16777619);
  }
  return `${bytes.length}:${(hash >>> 0).toString(16)}`;
}

export function imageMark(bytes: Uint8Array | null | undefined) {
  if (!bytes || bytes.length === 0) return "";
  return markBytes(bytes);
}

export function imageMarkFromUrl(url: string | null | undefined) {
  if (!url) return "";
  if (!url.startsWith("data:")) return url;
  const comma = url.indexOf(",");
  if (comma < 0) return "data";
  try {
    const binary = atob(url.slice(comma + 1));
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return markBytes(bytes);
  } catch {
    return "data";
  }
}

function cell(value: string | number | null | undefined) {
  return value == null ? "" : String(value).trim();
}

export function contentCard(card: DeckContentCard): DeckContentCard {
  const suit = normalizeSuit(card.suit || "custom");
  return {
    name: cell(card.name),
    suit,
    rank: cell(card.rank),
    keywords: cell(card.keywords),
    upright: cell(card.upright),
    reversed: cell(card.reversed),
    sortOrder: typeof card.sortOrder === "number" && Number.isFinite(card.sortOrder) ? card.sortOrder : defaultSort(suit),
    imageScale: typeof card.imageScale === "number" && Number.isFinite(card.imageScale) ? card.imageScale : 100,
    imageScaleX: card.imageScaleX == null || !Number.isFinite(card.imageScaleX) ? null : card.imageScaleX,
    imageX: typeof card.imageX === "number" && Number.isFinite(card.imageX) ? card.imageX : 0,
    imageY: typeof card.imageY === "number" && Number.isFinite(card.imageY) ? card.imageY : 0,
    imageRadius: typeof card.imageRadius === "number" && Number.isFinite(card.imageRadius) ? card.imageRadius : 2,
    learnUrl: cell(card.learnUrl),
    imageMark: cell(card.imageMark),
  };
}

/** Null when the file has no usable card list. A deck title is not content. */
export function deckContentKey(cards: readonly DeckContentCard[] | null | undefined): string | null {
  if (!cards || cards.length === 0) return null;
  const lines: string[] = [];
  for (const card of cards) {
    const next = contentCard(card);
    if (!next.name) return null;
    lines.push(
      [
        next.name,
        next.suit,
        next.rank,
        next.keywords,
        next.upright,
        next.reversed,
        next.sortOrder,
        next.imageScale,
        next.imageScaleX ?? "",
        next.imageX,
        next.imageY,
        next.imageRadius,
        next.learnUrl,
        next.imageMark,
      ].join("\u001f"),
    );
  }
  lines.sort();
  return lines.join("\u001e");
}

export function classifyDeckImport(existing: readonly ExistingDeck[], incoming: IncomingDeck): DeckImportVerdict {
  if (existing.some((deck) => deck.cards == null)) return { kind: "ambiguous" };
  const incomingKey = deckContentKey(incoming.cards);
  if (!incomingKey) return { kind: "ambiguous" };
  const name = foldName(incoming.name);
  const named = existing.find((deck) => foldName(deck.name) === name);
  const exact = existing.find((deck) => deckContentKey(deck.cards) === incomingKey);
  if (exact) {
    const keepBoth = !name || reservedName(incoming.name) || named ? "unavailable" : "available";
    return { kind: "exact", deckId: exact.id, deckName: exact.name, locked: exact.locked, keepBoth };
  }
  if (named) return { kind: "same-name-different", deckId: named.id, deckName: named.name, locked: named.locked };
  if (!name || reservedName(incoming.name)) return { kind: "ambiguous" };
  return { kind: "fresh" };
}

function stopped(reason: CommitResult["reason"], partial = false): CommitResult {
  return { wrote: false, partial, reason, deckId: null, replay: false };
}

export function createDeckImportGate() {
  const finished = new Map<string, CommitResult>();
  const inflight = new Map<string, Promise<CommitResult>>();
  let tail: Promise<void> = Promise.resolve();

  async function run(input: {
    attemptId: string;
    decision: "skip" | "import" | "keep-both";
    incoming: IncomingDeck;
    writer: DeckImportWriter;
  }): Promise<CommitResult> {
    if (input.decision === "skip") return stopped("skipped");
    let existing: readonly ExistingDeck[];
    try {
      existing = await input.writer.list();
    } catch {
      return stopped("ambiguous");
    }
    const verdict = classifyDeckImport(existing, input.incoming);
    const known = new Set(existing.map((deck) => deck.id));
    if (input.decision === "import" && verdict.kind !== "fresh") return stopped(verdict.kind);
    if (input.decision === "keep-both") {
      if (verdict.kind !== "exact") return stopped(verdict.kind === "fresh" ? "failed" : verdict.kind);
      if (verdict.keepBoth !== "available") return stopped(verdict.locked ? "protected" : "name-taken");
    }
    if (reservedName(input.incoming.name) || !input.incoming.cards) return stopped("protected");
    let created: number | null = null;
    try {
      const deck = await input.writer.create(input.incoming.name);
      if (!deck || !Number.isInteger(deck.id) || deck.id <= 0 || known.has(deck.id)) return stopped("failed");
      created = deck.id;
      await input.writer.write(created, input.incoming.cards);
      return { wrote: true, partial: false, reason: "created", deckId: created, replay: false };
    } catch {
      if (created == null || known.has(created)) return stopped("failed");
      try {
        await input.writer.remove(created);
        return stopped("failed");
      } catch {
        return stopped("failed", true);
      }
    }
  }

  return {
    commit(input: {
      attemptId: string;
      decision: "skip" | "import" | "keep-both";
      incoming: IncomingDeck;
      writer: DeckImportWriter;
    }) {
      const prior = finished.get(input.attemptId);
      if (prior) return Promise.resolve({ ...prior, replay: true });
      const running = inflight.get(input.attemptId);
      if (running) return running;
      const tracked = tail.then(() => run(input)).then((result) => {
        finished.set(input.attemptId, result);
        return result;
      });
      tail = tracked.then(
        () => undefined,
        () => undefined,
      );
      inflight.set(input.attemptId, tracked);
      void tracked.finally(() => {
        inflight.delete(input.attemptId);
      });
      return tracked;
    },
  };
}
