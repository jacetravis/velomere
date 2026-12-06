/**
 * Reading Table backup links.
 * Deck ids follow the manifest map only.
 * A card id survives only when that deck's card rows were not recreated and the
 * deck row id is unchanged. The v1 deck file does not store card row ids, so a
 * name is not an identity and a missing target is left unlinked.
 */

export type DeckLink = {
  archiveId: number;
  localId: number;
  cardsStable: boolean;
};

export type ReadingLink = {
  deckId: number | null;
  cardId: number;
};

export function restoreReadingLink(reading: ReadingLink, links: ReadonlyMap<number, DeckLink>): ReadingLink {
  const cardId = Number.isInteger(reading.cardId) && reading.cardId > 0 ? reading.cardId : 0;
  if (reading.deckId == null) return { deckId: null, cardId: 0 };
  const link = links.get(reading.deckId);
  if (!link) return { deckId: null, cardId: 0 };
  if (link.cardsStable && link.archiveId === link.localId) return { deckId: link.localId, cardId };
  return { deckId: link.localId, cardId: 0 };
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

/** A card consent key survives only with the same unchanged card row. */
export function restoreCardConsentKey(key: string, links: ReadonlyMap<number, DeckLink>): string | null {
  const split = key.indexOf(":");
  if (split < 1) return null;
  const cardKey = key.slice(split + 1);
  if (!/^\d+$/.test(cardKey) || Number(cardKey) <= 0) return null;
  const link = links.get(Number(key.slice(0, split)));
  if (!link || !link.cardsStable || link.archiveId !== link.localId) return null;
  return `${link.localId}:${cardKey}`;
}
