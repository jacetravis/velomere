import type { Reading } from "./store";
import { parseSpreadNotes } from "./spread-text";

/** A saved reading is already named by its spread name, or by the card name. There is no separate snapshot title. */
export type NamedReading = Pick<
  Reading,
  "id" | "cardId" | "cardName" | "orientation" | "notes" | "meaningSnapshot" | "deckId" | "spreadSessionId" | "spreadName"
>;

export type SavedReadingLine = {
  order: string;
  position: string;
  cardName: string;
  angle: number;
};

export type SavedReadingView = {
  id: string;
  name: string;
  lines: SavedReadingLine[];
  link: { deckId: number; cardId: number } | null;
  missing: string | null;
};

export function savedReadingName(reading: Pick<NamedReading, "cardName" | "spreadName" | "spreadSessionId">) {
  if (reading.spreadSessionId) return (reading.spreadName ?? "").trim();
  return reading.cardName.trim();
}

/** Read what was already saved. This does not write, rename, or change the Table. */
export function openSavedReading(reading: NamedReading): SavedReadingView {
  const name = savedReadingName(reading);
  const parsed = reading.spreadSessionId ? parseSpreadNotes(reading.notes || reading.meaningSnapshot || "") : null;
  const lines: SavedReadingLine[] = [];
  if (parsed) {
    for (const note of parsed) {
      if (note.kind !== "card") continue;
      lines.push({ order: note.order, position: note.position, cardName: note.cardName, angle: note.angle });
    }
  } else if (!reading.spreadSessionId && reading.cardName.trim()) {
    lines.push({
      order: "1",
      position: "",
      cardName: reading.cardName.trim(),
      angle: reading.orientation === "reversed" ? 180 : 0,
    });
  }
  const link = !reading.spreadSessionId && typeof reading.deckId === "number" && reading.cardId > 0
    ? { deckId: reading.deckId, cardId: reading.cardId }
    : null;
  let missing: string | null = null;
  if (!name) missing = "This saved reading has no name.";
  else if (reading.spreadSessionId && lines.length === 0) missing = "This saved reading has no recorded cards.";
  else if (!reading.spreadSessionId && !link) missing = "This saved reading does not link to a card.";
  return { id: reading.id, name, lines, link, missing };
}

export type ShownCard = {
  face: "up" | "down";
  order: number;
  position: string;
  cardName: string;
  angle: number;
};

/** Face-down names are left out. Nothing is stored. */
export function visibleSnapshotLines(cards: readonly ShownCard[]) {
  return cards
    .filter((card) => card.face === "up")
    .map(({ order, position, cardName, angle }) => ({ order, position, cardName, angle }));
}

/** A blank or declined name is not a snapshot. */
export function confirmedSnapshotName(name: string, confirmed: boolean) {
  if (!confirmed) return null;
  const trimmed = name.trim().slice(0, 80);
  return trimmed || null;
}
