import { artFromUrl } from "@/lib/cards/deck-import-guard";
import { missingFields, type Card as StudyCard, type Field } from "./study-core.ts";

export type StudySourceCard = {
  id?: number | string;
  name?: string | null;
  suit?: string | null;
  rank?: string | null;
  keywords?: string | null;
  upright?: string | null;
  reversed?: string | null;
  learnUrl?: string | null;
  imageUrl?: string | null;
  imageMark?: string | null;
};

export function artworkKeyOf(imageUrl: string | null | undefined, imageMark?: string | null): string {
  if (imageUrl) {
    const art = artFromUrl(imageUrl);
    if (art.state === "bytes") return art.mark;
    if (art.state === "unknown") return `path:${imageUrl.slice(0, 180)}`;
  }
  if (imageMark) return `mark:${imageMark}`;
  return "none";
}

export function studyCardFromRecord(
  card: StudySourceCard,
  options?: { placeholderFields?: readonly Field[]; protectedFields?: readonly Field[] },
): StudyCard {
  const values = {
    name: card.name ?? "",
    suit: card.suit ?? "",
    rank: card.rank ?? "",
    keywords: card.keywords ?? "",
    upright: card.upright ?? "",
    reversed: card.reversed ?? "",
    learnUrl: card.learnUrl ?? "",
  };
  const hasArtwork = Boolean(card.imageUrl) || Boolean(card.imageMark);
  return {
    id: String(card.id ?? "card"),
    artworkKey: artworkKeyOf(card.imageUrl, card.imageMark),
    hasArtwork,
    values,
    placeholderFields: options?.placeholderFields,
    protectedFields: options?.protectedFields,
  };
}

/** Fields that were the Scriptorium filler template, so a later partial fill does not hide the rest. */
export function templatePlaceholderFields(card: StudyCard): Field[] {
  const plain: StudyCard = { ...card, placeholderFields: undefined, protectedFields: undefined };
  const missing = missingFields(plain);
  if (!missing.includes("name")) return [];
  if (!/^card\s+\d{3,}$/i.test(card.values.name.trim())) return [];
  return missing;
}
