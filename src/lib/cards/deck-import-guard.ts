import { defaultSort, normalizeSuit } from "./types.ts";

/**
 * Preflight for a deck zip import.
 * A matching name is not a match. Unknown pictures are not a match.
 * This module does not merge, delete an existing deck, or replace one.
 */

export type ArtEvidence =
  | { state: "none" }
  | { state: "bytes"; mark: string }
  | { state: "unknown" };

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
  art?: ArtEvidence | null;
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
  | { kind: "ambiguous"; cause: "unreadable" | "art" | "name" }
  | { kind: "same-name-different"; deckId: number; deckName: string; locked: boolean }
  | { kind: "exact"; deckId: number; deckName: string; locked: boolean; keepBoth: "available" | "unavailable" };

export type ImportFailure = "archive" | "image" | "request-size" | "auth" | "library" | "constraint" | "transaction" | "sync";

export type CommitResult = {
  wrote: boolean;
  partial: boolean;
  reason: "created" | "skipped" | "exact" | "same-name-different" | "ambiguous" | "name-taken" | "protected" | "failed";
  deckId: number | null;
  replay: boolean;
  /** Present when the write was refused because of what is already in the library. */
  verdict?: DeckImportVerdict;
  /** Safe category for a failed write. Never a raw database or request error. */
  failure?: ImportFailure;
};

export type DeckImportWriter = {
  /**
   * Publish a new deck and its complete card list together, or leave the library unchanged.
   * Must not update or delete an existing deck.
   */
  commitAtomic(input: { decision: "import" | "keep-both"; incoming: IncomingDeck }): Promise<CommitResult>;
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
  return `${bytes.length.toString(10)}:${(hash >>> 0).toString(16)}`;
}

export function artFromBytes(bytes: Uint8Array | null | undefined): ArtEvidence {
  if (!bytes || bytes.length === 0) return { state: "none" };
  return { state: "bytes", mark: markBytes(bytes) };
}

/** A site path or an unreadable picture is unknown. It is not byte-identical to anything. */
export function artFromUrl(url: string | null | undefined): ArtEvidence {
  if (!url) return { state: "none" };
  if (!url.startsWith("data:")) return { state: "unknown" };
  const comma = url.indexOf(",");
  if (comma < 0) return { state: "unknown" };
  const meta = url.slice(0, comma);
  const data = url.slice(comma + 1);
  try {
    if (/;base64/i.test(meta)) {
      const binary = atob(data);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index) & 255;
      return artFromBytes(bytes);
    }
    return artFromBytes(new TextEncoder().encode(decodeURIComponent(data)));
  } catch {
    return { state: "unknown" };
  }
}

function plain(value: string | number | null | undefined) {
  return (value == null ? "" : String(value)).replaceAll("\u0000", "").trim();
}

function clip(value: string | number | null | undefined, max: number) {
  const text = plain(value);
  return text.length > max ? text.slice(0, max) : text;
}

export function contentCard(card: DeckContentCard): DeckContentCard & { art: ArtEvidence } {
  const suit = normalizeSuit(card.suit || "custom");
  const art = card.art ?? { state: "unknown" as const };
  return {
    name: plain(card.name),
    suit,
    rank: clip(card.rank, 40),
    keywords: clip(card.keywords, 240),
    upright: clip(card.upright, 4000),
    reversed: clip(card.reversed, 4000),
    sortOrder: typeof card.sortOrder === "number" && Number.isFinite(card.sortOrder) ? card.sortOrder : defaultSort(suit),
    imageScale: typeof card.imageScale === "number" && Number.isFinite(card.imageScale) ? card.imageScale : 100,
    imageScaleX: card.imageScaleX == null || !Number.isFinite(card.imageScaleX) ? null : card.imageScaleX,
    imageX: typeof card.imageX === "number" && Number.isFinite(card.imageX) ? card.imageX : 0,
    imageY: typeof card.imageY === "number" && Number.isFinite(card.imageY) ? card.imageY : 0,
    imageRadius: typeof card.imageRadius === "number" && Number.isFinite(card.imageRadius) ? card.imageRadius : 2,
    learnUrl: plain(card.learnUrl),
    art: art.state === "bytes" ? { state: "bytes", mark: art.mark } : art.state === "none" ? { state: "none" } : { state: "unknown" },
  };
}

function record(card: DeckContentCard, includeArt: boolean) {
  const next = contentCard(card);
  if (!next.name) return null;
  const fields = {
    name: next.name,
    suit: next.suit,
    rank: next.rank,
    keywords: next.keywords,
    upright: next.upright,
    reversed: next.reversed,
    sortOrder: next.sortOrder,
    imageScale: next.imageScale,
    imageScaleX: next.imageScaleX,
    imageX: next.imageX,
    imageY: next.imageY,
    imageRadius: next.imageRadius,
    learnUrl: next.learnUrl,
  };
  if (!includeArt) return fields;
  if (next.art.state === "unknown") return null;
  return { ...fields, art: next.art };
}

/** Ordered structured identity. Null when a name is missing or any picture is not known. */
export function deckContentKey(cards: readonly DeckContentCard[] | null | undefined): string | null {
  if (!cards || cards.length === 0) return null;
  const rows = [];
  for (const card of cards) {
    const next = record(card, true);
    if (!next) return null;
    rows.push(next);
  }
  return JSON.stringify(rows);
}

function textKey(cards: readonly DeckContentCard[] | null | undefined): string | null {
  if (!cards || cards.length === 0) return null;
  const rows = [];
  for (const card of cards) {
    const next = record(card, false);
    if (!next) return null;
    rows.push(next);
  }
  return JSON.stringify(rows);
}

export function classifyDeckImport(existing: readonly ExistingDeck[], incoming: IncomingDeck): DeckImportVerdict {
  const readable = existing.filter((deck) => deck.cards != null);
  const unreadable = existing.filter((deck) => deck.cards == null);
  const incomingText = textKey(incoming.cards);
  if (!incomingText) return { kind: "ambiguous", cause: "unreadable" };
  const incomingKey = deckContentKey(incoming.cards);
  const name = foldName(incoming.name);
  if (name && unreadable.some((deck) => foldName(deck.name) === name)) {
    return { kind: "ambiguous", cause: "unreadable" };
  }
  const named = readable.find((deck) => foldName(deck.name) === name);
  if (incomingKey) {
    const exact = readable.find((deck) => deckContentKey(deck.cards) === incomingKey);
    if (exact) {
      const keepBoth = !name || reservedName(incoming.name) || named ? "unavailable" : "available";
      return { kind: "exact", deckId: exact.id, deckName: exact.name, locked: exact.locked, keepBoth };
    }
  } else if (readable.some((deck) => textKey(deck.cards) === incomingText)) {
    return { kind: "ambiguous", cause: "art" };
  }
  if (named) return { kind: "same-name-different", deckId: named.id, deckName: named.name, locked: named.locked };
  if (!name || reservedName(incoming.name)) return { kind: "ambiguous", cause: "name" };
  return { kind: "fresh" };
}

export function stopped(reason: CommitResult["reason"]): CommitResult {
  return { wrote: false, partial: false, reason, deckId: null, replay: false };
}

const SAFE_IMPORT_MESSAGES = new Set([
  "Nothing was imported.",
  "A deck needs a name.",
  "Nothing to import.",
  "A card needs a name.",
  "That card name is too long.",
  "Use a full website or YouTube link.",
  "Velomere is your personal deck. It is already on the Decks page.",
]);

/** Category only. Callers must not log or show the raw error. */
export function importFailureOf(error: unknown): ImportFailure {
  const message = error instanceof Error ? error.message : String(error ?? "");
  const code = typeof error === "object" && error && "code" in error ? String((error as { code?: unknown }).code ?? "") : "";
  if (message === "Unauthorized" || code === "28000" || code === "28P01") return "auth";
  if (code === "23505" || code === "23514" || code === "23502" || code === "22021" || code === "22001" || code === "22P02") return "constraint";
  if (/unique constraint|duplicate key|check constraint/i.test(message)) return "constraint";
  if (code.startsWith("40")) return "transaction";
  if (SAFE_IMPORT_MESSAGES.has(message)) return "constraint";
  if (/too large|payload too large/i.test(message)) return "request-size";
  if (/picture|could not read that image|could not draw/i.test(message)) return "image";
  return "transaction";
}

export function importFailureMessage(failure: ImportFailure | null | undefined): string {
  if (failure === "request-size") return "That deck is too large to send. Nothing was changed.";
  if (failure === "image") return "A picture in that file could not be saved. Nothing was changed.";
  if (failure === "auth") return "Sign in again, then import the deck. Nothing was changed.";
  if (failure === "library") return "The existing decks could not be compared. Nothing was changed.";
  if (failure === "archive") return "That deck file could not be read. Nothing was changed.";
  if (failure === "sync") return "The deck was saved. Its local table settings were not kept.";
  return "That deck was not imported. Nothing was changed.";
}

/**
 * The preview in front of the app drops a request body at 1.25 MiB.
 * Each piece of a deck stays under this so a 78-card illustrated deck can still be saved in one commit.
 */
export const IMPORT_REQUEST_BUDGET = 800_000;

export function splitImportCards<T>(cards: readonly T[], budget = IMPORT_REQUEST_BUDGET): T[][] {
  const batches: T[][] = [];
  let current: T[] = [];
  let size = 2;
  for (const card of cards) {
    const next = JSON.stringify(card).length + 1;
    if (current.length > 0 && size + next > budget) {
      batches.push(current);
      current = [];
      size = 2;
    }
    current.push(card);
    size += next;
  }
  if (current.length > 0) batches.push(current);
  return batches;
}

function refused(verdict: Exclude<DeckImportVerdict, { kind: "fresh" }>): CommitResult {
  return { ...stopped(verdict.kind), verdict };
}

/**
 * Decide inside the caller's transaction. `insert` must stage on that transaction.
 * A thrown insert is not caught here, so the caller can roll the whole stage back.
 */
export async function applyDeckImport(input: {
  decision: "import" | "keep-both";
  incoming: IncomingDeck;
  read(): Promise<readonly ExistingDeck[]>;
  insert(name: string, cards: readonly DeckContentCard[]): Promise<number>;
}): Promise<CommitResult> {
  if (input.decision !== "import" && input.decision !== "keep-both") return stopped("failed");
  const existing = await input.read();
  const verdict = classifyDeckImport(existing, input.incoming);
  if (input.decision === "import" && verdict.kind !== "fresh") return refused(verdict);
  if (input.decision === "keep-both") {
    if (verdict.kind !== "exact") return verdict.kind === "fresh" ? stopped("failed") : refused(verdict);
    if (verdict.keepBoth !== "available") return stopped(verdict.locked ? "protected" : "name-taken");
  }
  if (reservedName(input.incoming.name) || !input.incoming.cards) return stopped("protected");
  const known = new Set(existing.map((deck) => deck.id));
  const id = await input.insert(input.incoming.name, input.incoming.cards);
  if (!Number.isInteger(id) || id <= 0 || known.has(id)) {
    throw new Error("The new deck was not committed.");
  }
  return { wrote: true, partial: false, reason: "created", deckId: id, replay: false };
}

export function createDeckImportGate() {
  const finished = new Map<string, CommitResult>();
  const inflight = new Map<string, Promise<CommitResult>>();
  let tail: Promise<void> = Promise.resolve();

  async function run(input: {
    decision: "skip" | "import" | "keep-both";
    incoming: IncomingDeck;
    writer: DeckImportWriter;
  }): Promise<CommitResult> {
    if (input.decision === "skip") return stopped("skipped");
    try {
      const result = await input.writer.commitAtomic({ decision: input.decision, incoming: input.incoming });
      if (!result || result.partial || (result.wrote && (result.deckId == null || result.deckId <= 0))) return stopped("failed");
      return { ...result, partial: false, replay: false };
    } catch (error) {
      return { ...stopped("failed"), failure: importFailureOf(error) };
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
        if (result.reason !== "failed") finished.set(input.attemptId, result);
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
