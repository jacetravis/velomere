/**
 * One custom deck at a time during a Reading Table replace.
 * The account row and this browser's journals are not one transaction.
 * A failure here does not roll journals, settings, or the physical deck back,
 * and it does not undo an earlier deck in the same file.
 */

export const TABLE_REPLACE_LIMIT =
  "Journals, settings, and the physical deck were not changed by this step. This is not a rollback of the whole table.";

export type AsideDeck = { id: number; name: string };

export type CustomDeckOps<T> = {
  rename: (id: number, name: string) => Promise<void>;
  create: (name: string) => Promise<{ id: number }>;
  importBatch: (deckId: number, cards: readonly T[]) => Promise<void>;
  deleteDeck: (id: number) => Promise<void>;
};

export type CustomDeckReplace<T> = {
  name: string;
  batches: readonly (readonly T[])[];
  asides: readonly AsideDeck[];
  priorCommitted: number;
};

export type CustomDeckResult = {
  boundary: "one-custom-deck";
  crossStoreAtomic: false;
  createdId: number;
  removedIds: number[];
};

export function asideDeckName(name: string, id: number): string {
  const suffix = `~${id}`;
  const base = name.trim().slice(0, Math.max(0, 60 - suffix.length));
  const next = `${base}${suffix}`.slice(0, 60);
  if (next.toLowerCase() === "velomere") return `kept-${id}`.slice(0, 60);
  return next;
}

export function unusedAsides(asides: readonly AsideDeck[], removed: readonly number[]): AsideDeck[] {
  const gone = new Set(removed);
  return asides.filter((aside) => !gone.has(aside.id));
}

export function unfinishedReplace(priorCommitted: number, detail: string): Error {
  const earlier = priorCommitted > 0 ? "Earlier custom decks in this file were already saved. " : "";
  return new Error(`The table replace stopped. ${earlier}${detail} ${TABLE_REPLACE_LIMIT}`);
}

export async function replaceOneCustomDeck<T>(input: CustomDeckReplace<T>, ops: CustomDeckOps<T>): Promise<CustomDeckResult> {
  const renamed: AsideDeck[] = [];
  let createdId: number | null = null;
  try {
    for (const aside of input.asides) {
      await ops.rename(aside.id, asideDeckName(aside.name, aside.id));
      renamed.push(aside);
    }
    const made = await ops.create(input.name);
    createdId = made.id;
    for (const batch of input.batches) {
      if (batch.length === 0) continue;
      await ops.importBatch(made.id, batch);
    }
    for (const aside of renamed) await ops.deleteDeck(aside.id);
    return { boundary: "one-custom-deck", crossStoreAtomic: false, createdId, removedIds: renamed.map((aside) => aside.id) };
  } catch (error) {
    const remains: string[] = [];
    if (createdId != null) {
      try {
        await ops.deleteDeck(createdId);
      } catch {
        remains.push(`New deck ${createdId} is still on the account.`);
      }
    }
    for (const aside of renamed) {
      try {
        await ops.rename(aside.id, aside.name);
      } catch {
        remains.push(`Deck ${aside.id} is still under a temporary name.`);
      }
    }
    const reason = error instanceof Error ? error.message : "The deck could not be saved.";
    if (remains.length) throw unfinishedReplace(input.priorCommitted, `${remains.join(" ")} ${reason}`);
    const kept = renamed.length ? "The previous custom deck was kept." : "No custom deck was replaced.";
    throw unfinishedReplace(input.priorCommitted, `${kept} ${reason}`);
  }
}

export function claimTableReplace(lock: { held: boolean }): boolean {
  if (lock.held) return false;
  lock.held = true;
  return true;
}

export function releaseTableReplace(lock: { held: boolean }) {
  lock.held = false;
}

export function replaceIsStale(seen: number, current: number): boolean {
  return seen !== current;
}
