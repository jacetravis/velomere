/** How far a press must travel before it is a swipe or a scroll, not a tap or a hold. */
export const DETAIL_AXIS_PX = 12;
/** How far a horizontal press must travel to move exactly one revealed card. */
export const DETAIL_SWIPE_PX = 48;

export type DetailAxis = "undecided" | "horizontal" | "vertical";

type RevealedCard = {
  positionOrder: number;
  face: string;
  location?: string;
};

/** Face-up table cards in numerical pull order. Concealed cards stay out. */
export function revealedPullOrder<T extends RevealedCard>(items: readonly T[]): T[] {
  return items
    .filter((item) => item.face === "up" && item.location === "table")
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.positionOrder - b.item.positionOrder || a.index - b.index)
    .map((entry) => entry.item);
}

/** One step along the revealed trail. Other deltas, and both ends, do not move. */
export function stepRevealedOrder(orders: readonly number[], current: number, delta: number): number | null {
  if (delta !== -1 && delta !== 1) return null;
  const index = orders.indexOf(current);
  if (index < 0) return null;
  const next = orders[index + delta];
  return next == null ? null : next;
}

/** Place among the cards that can actually be opened, not among concealed positions. */
export function detailPlace(orders: readonly number[], current: number): { place: number; total: number } {
  const index = orders.indexOf(current);
  return { place: index < 0 ? 0 : index + 1, total: orders.length };
}

export function classifyDetailMove(dx: number, dy: number, axis: DetailAxis): { axis: DetailAxis; cancelHold: boolean } {
  if (axis === "horizontal") return { axis, cancelHold: true };
  if (axis === "vertical") return { axis, cancelHold: false };
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return { axis: "undecided", cancelHold: false };
  if (Math.hypot(dx, dy) < DETAIL_AXIS_PX) return { axis: "undecided", cancelHold: false };
  if (Math.abs(dx) > Math.abs(dy)) return { axis: "horizontal", cancelHold: true };
  return { axis: "vertical", cancelHold: false };
}

/** A finished press moves one revealed card, or none. Distance never skips. */
export function detailSwipeStep(dx: number, dy: number, axis: DetailAxis, enlarged: boolean): -1 | 0 | 1 {
  if (enlarged || axis !== "horizontal") return 0;
  if (!Number.isFinite(dx) || Math.abs(dx) < DETAIL_SWIPE_PX) return 0;
  if (dx < 0) return 1;
  if (dx > 0) return -1;
  return 0;
}

/** The relationship line, omitted when that sentence is already in the position text. */
export function positionGroupLine(
  position: { order: number; meaningApplication: string } | null | undefined,
  groups: readonly { cards: readonly number[]; meaning: string }[] | null | undefined,
): string {
  if (!position || !groups?.length) return "";
  const group = groups.find((item) => item.cards.includes(position.order));
  const meaning = group?.meaning.trim() ?? "";
  if (!meaning || position.meaningApplication.includes(meaning)) return "";
  return meaning;
}
