/**
 * Reading Table backup links.
 * A deck id follows the manifest map. That map is the identity v1 records.
 * A card id does not. The deck file never stores the card row, and the same
 * deck number after another install or a reprovision is not that row.
 * The live card id is left unlinked. A card consent key is omitted with it.
 * Recorded name, notes, labels, spread text, and sources stay on the reading.
 */

export type DeckLink = {
  archiveId: number;
  localId: number;
};

export type ReadingLink = {
  deckId: number | null;
  cardId: number;
};

export function restoreReadingLink(reading: ReadingLink, links: ReadonlyMap<number, DeckLink>): ReadingLink {
  const link = reading.deckId == null ? undefined : links.get(reading.deckId);
  return { deckId: link ? link.localId : null, cardId: 0 };
}

export function keepLabelIds(ids: readonly string[], known: ReadonlySet<string>): string[] {
  return ids.filter((id) => known.has(id));
}

export function relinkReading<T extends ReadingLink & { labelIds: readonly string[] }>(
  reading: T,
  links: ReadonlyMap<number, DeckLink>,
  labels: ReadonlySet<string>,
): T {
  const next = restoreReadingLink(reading, links);
  return { ...reading, deckId: next.deckId, cardId: next.cardId, labelIds: keepLabelIds(reading.labelIds, labels) };
}

/**
 * v1 keys a card acknowledgment as deck id plus a card name or number.
 * Neither value proves the source row is the target row, so the key is omitted.
 */
export function restoreCardConsentKey(key: string, links: ReadonlyMap<number, DeckLink>): string | null {
  void key;
  void links;
  return null;
}
