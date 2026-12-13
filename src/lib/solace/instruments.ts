import type { ThemeId } from "@/lib/themes";

/** Retired experimental bars. Stored values resolve to Obsidian; they are not selectable. */
export const LEGACY_BAR_IDS = ["seam", "channel", "brushed", "frost", "rail", "bevel", "matte", "lip", "split", "plinth"] as const;

export const INSTRUMENTS = [
  { id: "obsidian", label: "Obsidian", room: null, roomLabel: null },
  { id: "selene", label: "Selene", room: "moonwell", roomLabel: "Moonwell" },
  { id: "emberforge", label: "Emberforge", room: "rite", roomLabel: "Rite" },
  { id: "folio", label: "Folio", room: "scriptorium", roomLabel: "Scriptorium" },
  { id: "meridian", label: "Meridian", room: "firmament", roomLabel: "Firmament" },
  { id: "verdigris", label: "Verdigris", room: "glasshouse", roomLabel: "Glasshouse" },
  { id: "artisan", label: "Artisan", room: "atelier", roomLabel: "Atelier" },
  { id: "reverie", label: "Reverie", room: "numen", roomLabel: "Numen" },
  { id: "liminal", label: "Liminal", room: "threshold", roomLabel: "Threshold" },
] as const;

export type InstrumentId = (typeof INSTRUMENTS)[number]["id"];
export type InstrumentChoice = InstrumentId | "room";

export const INSTRUMENT_CHOICES: { id: InstrumentChoice; label: string }[] = [
  { id: "obsidian", label: "Obsidian" },
  { id: "room", label: "Follow Room Theme" },
  ...INSTRUMENTS.filter((item) => item.id !== "obsidian").map((item) => ({
    id: item.id,
    label: `${item.label} — ${item.roomLabel}`,
  })),
];

const ROOM_TO_INSTRUMENT: Record<string, InstrumentId> = {
  moonwell: "selene",
  rite: "emberforge",
  scriptorium: "folio",
  firmament: "meridian",
  glasshouse: "verdigris",
  atelier: "artisan",
  numen: "reverie",
  threshold: "liminal",
};

export function isInstrumentId(value: string | null | undefined): value is InstrumentId {
  return INSTRUMENTS.some((item) => item.id === value);
}

/** Missing, legacy, and unknown stored values become Obsidian. `room` follows the Room Theme. */
export function parseInstrumentChoice(raw: string | null | undefined): InstrumentChoice {
  if (raw === "room") return "room";
  if (isInstrumentId(raw)) return raw;
  return "obsidian";
}

export function resolveInstrument(choice: InstrumentChoice, room: ThemeId | string | null | undefined): InstrumentId {
  if (choice !== "room") return choice;
  return ROOM_TO_INSTRUMENT[room ?? ""] ?? "obsidian";
}

/** Ordinary readers follow the room. A developer may keep an explicit instrument. */
export function visibleInstrumentChoice(stored: InstrumentChoice, developer: boolean): InstrumentChoice {
  if (developer) return stored;
  return "room";
}

/** Shared seat math for the eight room instruments. Obsidian keeps its own locked profile.
 *  A sidewall is the housing's thickness, not a separate rectangle. It has to follow that instrument's own silhouette. Folio is the reference in instruments.css. Do not copy its contour onto the others.
 */
export function collectionGeometry() {
  const cap = 4;
  const border = 1;
  const seatGap = 4;
  return {
    cap,
    wall: 2,
    border,
    visualOverhang: cap - border,
    seatGap,
    socketInset: cap + seatGap,
  };
}
