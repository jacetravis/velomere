import type { SpreadDefinition } from "@/lib/spreads/engine";

/** One deleted custom spread, kept only in memory until undo or the next delete. */
export type SpreadUndo = {
  spread: SpreadDefinition;
  orderIndex: number;
  activeBefore: string;
  activeAfter: string;
};

export type SpreadShelf = {
  custom: SpreadDefinition[];
  customOrder: string[];
  activeSpreadId: string;
  session: unknown;
};

let noted: SpreadUndo | null = null;

export function noteSpreadUndo(undo: SpreadUndo | null) {
  noted = undo;
}

export function notedSpreadUndo() {
  return noted;
}

export function deleteCustomSpread(shelf: SpreadShelf, id: string, fallbackActive: string): { shelf: SpreadShelf; undo: SpreadUndo | null } {
  const spread = shelf.custom.find((item) => item.id === id);
  if (!spread || spread.categoryId !== "my-spreads") return { shelf, undo: null };
  const orderIndex = shelf.customOrder.indexOf(id);
  const activeAfter = shelf.activeSpreadId === id ? fallbackActive : shelf.activeSpreadId;
  return {
    shelf: {
      custom: shelf.custom.filter((item) => item.id !== id),
      customOrder: shelf.customOrder.filter((item) => item !== id),
      activeSpreadId: activeAfter,
      session: shelf.session,
    },
    undo: {
      spread: structuredClone(spread),
      orderIndex: orderIndex < 0 ? shelf.customOrder.length : orderIndex,
      activeBefore: shelf.activeSpreadId,
      activeAfter,
    },
  };
}

/**
 * Puts the noted spread back. Refuses when that id is already present.
 * Does not replace the session.
 */
export function undoCustomSpread(shelf: SpreadShelf): { shelf: SpreadShelf; restored: boolean } {
  const undo = noted;
  if (!undo) return { shelf, restored: false };
  if (shelf.custom.some((item) => item.id === undo.spread.id) || shelf.customOrder.includes(undo.spread.id)) {
    noted = null;
    return { shelf, restored: false };
  }
  const customOrder = [...shelf.customOrder];
  const at = Math.max(0, Math.min(undo.orderIndex, customOrder.length));
  customOrder.splice(at, 0, undo.spread.id);
  const activeSpreadId = shelf.activeSpreadId === undo.activeAfter ? undo.activeBefore : shelf.activeSpreadId;
  noted = null;
  return {
    shelf: {
      custom: [...shelf.custom, structuredClone(undo.spread)],
      customOrder,
      activeSpreadId,
      session: shelf.session,
    },
    restored: true,
  };
}
