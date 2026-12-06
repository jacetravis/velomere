import type { SpreadDefinition } from "@/lib/spreads/engine";

/** One in-memory removal. A later removal replaces it. Nothing here is written to storage. */
export type SpreadUndo = {
  token: string;
  spread: SpreadDefinition;
  leftId: string | null;
  rightId: string | null;
  activeBefore: string;
  activeAfter: string;
  session: unknown;
};

export type SpreadShelf = {
  custom: SpreadDefinition[];
  customOrder: string[];
  activeSpreadId: string;
  session: unknown;
};

let noted: SpreadUndo | null = null;
let toastId: string | number | null = null;
let seq = 0;

export function noteSpreadUndo(undo: SpreadUndo) {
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
  seq += 1;
  return {
    shelf: {
      custom: shelf.custom.filter((item) => item.id !== id),
      customOrder: shelf.customOrder.filter((item) => item !== id),
      activeSpreadId: activeAfter,
      session: shelf.session,
    },
    undo: {
      token: `spread-undo-${seq}`,
      spread: structuredClone(spread),
      leftId: orderIndex > 0 ? shelf.customOrder[orderIndex - 1] : null,
      rightId: orderIndex >= 0 && orderIndex < shelf.customOrder.length - 1 ? shelf.customOrder[orderIndex + 1] : null,
      activeBefore: shelf.activeSpreadId,
      activeAfter,
      session: shelf.session,
    },
  };
}

function place(order: readonly string[], undo: SpreadUndo): number | null {
  if (order.includes(undo.spread.id)) return null;
  const leftAt = undo.leftId == null ? -1 : order.indexOf(undo.leftId);
  const rightAt = undo.rightId == null ? -1 : order.indexOf(undo.rightId);
  if (undo.leftId == null && undo.rightId == null) return order.length === 0 ? 0 : null;
  if (undo.leftId == null) return rightAt === 0 ? 0 : null;
  if (undo.rightId == null) return leftAt === order.length - 1 ? order.length : null;
  if (leftAt >= 0 && rightAt === leftAt + 1) return rightAt;
  return null;
}

/**
 * Restores only the removal named by token.
 * A stale token changes nothing and leaves the current removal in place.
 */
export function undoCustomSpread(shelf: SpreadShelf, token: string): { shelf: SpreadShelf; restored: boolean } {
  if (!noted || noted.token !== token) return { shelf, restored: false };
  const undo = noted;
  noted = null;
  if (shelf.custom.some((item) => item.id === undo.spread.id) || shelf.customOrder.includes(undo.spread.id)) {
    return { shelf, restored: false };
  }
  const at = place(shelf.customOrder, undo);
  if (at == null) return { shelf, restored: false };
  const customOrder = [...shelf.customOrder];
  customOrder.splice(at, 0, undo.spread.id);
  const sameReading = shelf.session === undo.session;
  const activeSpreadId = sameReading && shelf.activeSpreadId === undo.activeAfter ? undo.activeBefore : shelf.activeSpreadId;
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

/** Shows one undo toast. A newer removal dismisses the previous toast id. */
export function bindSpreadUndoToast(
  token: string,
  announce: (token: string) => string | number,
  dismiss: (id: string | number) => void,
) {
  if (toastId != null) dismiss(toastId);
  toastId = announce(token);
}
