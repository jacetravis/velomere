/** Missing or any value other than "off" keeps the current deck. That is the default. */
export function deckHistoryOn(stored: string | null | undefined) {
  return stored !== "off";
}

/**
 * Configured card order, first card at index 0 so it is the top of the draw pile.
 * The result is a permutation of `pile`. It does not add or drop a card.
 */
export function catalogPileOrder(
  cards: readonly { id: number; sortOrder: number }[],
  pile: readonly number[],
): number[] {
  if (new Set(pile).size !== pile.length) throw new Error("The deck could not be sorted into its card order.");
  const wanted = new Set(pile);
  const rank = (card: { sortOrder: number }) => (Number.isFinite(card.sortOrder) ? card.sortOrder : 0);
  const ordered = cards
    .filter((card) => wanted.has(card.id))
    .sort((a, b) => rank(a) - rank(b) || a.id - b.id)
    .map((card) => card.id);
  if (ordered.length !== pile.length || new Set(ordered).size !== ordered.length) {
    throw new Error("The deck could not be sorted into its card order.");
  }
  return ordered;
}
