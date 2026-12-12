import type { Field } from "./study-core.ts";

const touched = new Map<string, Set<Field>>();

function key(deckId: number, cardId: string) {
  return `${deckId}:${cardId}`;
}

/** A field the reader edited, even if they typed the same words back. */
export function touchField(deckId: number, cardId: string, field: Field) {
  const set = touched.get(key(deckId, cardId)) ?? new Set<Field>();
  set.add(field);
  touched.set(key(deckId, cardId), set);
}

export function touchedFields(deckId: number, cardId: string): Field[] {
  return [...(touched.get(key(deckId, cardId)) ?? [])];
}
