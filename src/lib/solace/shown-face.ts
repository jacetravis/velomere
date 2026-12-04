import type { SpreadFace } from "@/lib/solace/reading-context";

/** The deck's own wording, without a drafted personalization. */
export function canonCardText(value: string | null | undefined) {
  const raw = value ?? "";
  const mark = raw.search(/\n\n\[PERSONALIZED (?:CONTEXT|COUNTERREADING) — [^\]]+\]\n/);
  return (mark >= 0 ? raw.slice(0, mark) : raw).trim().slice(0, 1200);
}

/**
 * The one card the viewer is looking at after it leaves the deck.
 * A face-down card, and a card still in the pile, are not included.
 */
export function liftedSingleFace(input: {
  positionName: string;
  deckKey: string;
  card: {
    id: number;
    name: string;
    suit?: string;
    keywords?: string;
    upright?: string | null;
    reversed?: string | null;
  } | null;
  orientation: "upright" | "reversed";
  visible: boolean;
}): SpreadFace | null {
  if (!input.visible || !input.card || !Number.isFinite(input.card.id)) return null;
  const name = input.card.name.trim() || "Shown card";
  const suit = (input.card.suit ?? "").trim().slice(0, 80);
  const keywords = (input.card.keywords ?? "").trim().slice(0, 200);
  const meaning = canonCardText(input.orientation === "reversed" ? input.card.reversed : input.card.upright);
  return {
    position: input.positionName.trim() || "The card",
    cardKey: String(input.card.id),
    deckKey: input.deckKey,
    name,
    orientation: input.orientation,
    revealSequence: 1,
    ...(suit ? { suit } : {}),
    ...(keywords ? { keywords } : {}),
    ...(meaning ? { meaning } : {}),
  };
}
