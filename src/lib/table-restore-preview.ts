import { unzip } from "fflate";
import { libraryByName, libraryBySlug } from "@/lib/cards/library";
import { readDeckArchive } from "@/lib/cards/zip";
import {
  conversationFromBackup,
  dreamFromBackup,
  labelFromBackup,
  readingFromBackup,
  ritualFromBackup,
} from "@/lib/journal/backup";

const GUEST_ARCHIVE_KIND = "solace-guest-library";
export const GUEST_FULL_RESTORE_MESSAGE = "Full restore is not available for this browser. Nothing was changed.";
export const GUEST_LIBRARY_REJECT_MESSAGE = "This is a guest library download, not a full table backup. Nothing was changed.";
export const RESTORE_CANCELLED_MESSAGE = "Import cancelled. Nothing was changed.";

const FULL_KIND = "solace-archive";
const MAX_BYTES = 80_000_000;

export type TableRestoreDeck = {
  id: number;
  name: string;
  locked: boolean;
  catalogSlug?: string | null;
};

export type TableRestoreCurrent = {
  decks: readonly TableRestoreDeck[];
  readings: number;
  dreams: number;
  rituals: number;
  conversations: number;
  labels: number;
};

export type TableRestoreCategory = {
  key: string;
  label: string;
  count: number;
};

export type TableRestorePreview = {
  ok: boolean;
  format: string;
  message: string;
  categories: TableRestoreCategory[];
  conflicts: string[];
  unsupported: string[];
};

type ManifestDeck = {
  id?: unknown;
  name?: unknown;
  locked?: unknown;
  active?: unknown;
  file?: unknown;
};

const empty = (format: string, message: string): TableRestorePreview => ({
  ok: false,
  format,
  message,
  categories: [],
  conflicts: [],
  unsupported: [],
});

function unzipArchive(data: Uint8Array) {
  return new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(data, (error, result) => {
      if (error || !result) reject(error ?? new Error("Could not read the zip."));
      else resolve(result);
    });
  });
}

function findFile(files: Record<string, Uint8Array>, name: string) {
  const lower = name.toLowerCase();
  const found = Object.entries(files).find(([path]) => path.replace(/\\/g, "/").toLowerCase().endsWith(lower));
  return found?.[1];
}

function textOf(files: Record<string, Uint8Array>, name: string) {
  const bytes = files[name] ?? findFile(files, name);
  return bytes ? new TextDecoder().decode(bytes) : null;
}

function shownName(value: string) {
  const cleaned = value.replace(/[\r\n"]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  return cleaned || "Deck";
}

function countOf(value: number) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

function countRows(value: unknown, parse: (item: unknown) => unknown) {
  if (!Array.isArray(value)) return { kept: 0, dropped: 0, list: false };
  let kept = 0;
  let dropped = 0;
  for (const item of value) {
    try {
      if (parse(item)) kept += 1;
      else dropped += 1;
    } catch {
      dropped += 1;
    }
  }
  return { kept, dropped, list: true };
}

function journalConflict(label: string, current: number, incoming: number) {
  if (current <= 0) return null;
  if (incoming === 0) return `${label} would be cleared: ${current} on this table, none in the file.`;
  return `${label} would be replaced: ${current} on this table, ${incoming} in the file.`;
}

function lockedLookup(decks: readonly TableRestoreDeck[]) {
  const byName = new Map<string, TableRestoreDeck>();
  for (const deck of decks) {
    if (!deck.locked) continue;
    const spec = (deck.catalogSlug ? libraryBySlug(deck.catalogSlug) : undefined) ?? libraryByName(deck.name);
    const keys = new Set<string>([deck.name.trim().toLowerCase()]);
    if (spec) {
      keys.add(spec.name.toLowerCase());
      keys.add(spec.slug);
      for (const alias of spec.aliases) keys.add(alias.toLowerCase());
    }
    for (const key of keys) if (!byName.has(key)) byName.set(key, deck);
  }
  return byName;
}

/**
 * Read a zip for the full-table restore dialog. This does not create, delete, or replace anything.
 * A guest library, settings file, journal snapshot, Velomere Archive, or unreadable deck is not restorable.
 */
export async function previewTableRestore(data: Uint8Array, current: TableRestoreCurrent): Promise<TableRestorePreview> {
  if (data.byteLength > MAX_BYTES) return empty("too-large", "That backup is too large. Nothing was changed.");
  let files: Record<string, Uint8Array>;
  try {
    files = await unzipArchive(data);
  } catch {
    return empty("unreadable", "That file could not be read. Nothing was changed.");
  }
  let inflated = 0;
  for (const entry of Object.values(files)) inflated += entry.byteLength;
  if (inflated > MAX_BYTES) return empty("too-large", "That backup is too large. Nothing was changed.");

  const manifestText = textOf(files, "manifest.json");
  if (!manifestText) return empty("unreadable", "That file is not a full table backup. Nothing was changed.");
  let manifest: { kind?: unknown; version?: unknown; purpose?: unknown; format?: unknown; decks?: unknown };
  try {
    manifest = JSON.parse(manifestText) as typeof manifest;
  } catch {
    return empty("unreadable", "That file is not a full table backup. Nothing was changed.");
  }
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return empty("unreadable", "That file is not a full table backup. Nothing was changed.");
  }
  if (manifest.kind === GUEST_ARCHIVE_KIND) return empty(GUEST_ARCHIVE_KIND, GUEST_LIBRARY_REJECT_MESSAGE);
  if (manifest.format === "velomere-archive-v1") {
    return empty("velomere-archive-v1", "This is a Velomere Archive, not a full table backup. Nothing was changed.");
  }
  if (manifest.kind === FULL_KIND && manifest.purpose === "settings") {
    return empty("settings", "This is a settings-only backup, not a full table backup. Nothing was changed.");
  }
  if (manifest.kind === FULL_KIND && (manifest.purpose === "journal" || manifest.version === 2)) {
    return empty("journal", "This is a journal snapshot, not a full table backup. Nothing was changed.");
  }
  if (manifest.kind !== FULL_KIND || manifest.version !== 1 || manifest.purpose != null || !Array.isArray(manifest.decks)) {
    return empty(typeof manifest.kind === "string" ? manifest.kind : "unknown", "That file is not a full table backup. Nothing was changed.");
  }

  const libraryText = textOf(files, "library.json");
  if (!libraryText) return empty(FULL_KIND, "That file is not a full table backup. Nothing was changed.");
  let library: Record<string, unknown>;
  try {
    const parsed = JSON.parse(libraryText) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return empty(FULL_KIND, "That file is not a full table backup. Nothing was changed.");
    }
    library = parsed as Record<string, unknown>;
  } catch {
    return empty(FULL_KIND, "That file is not a full table backup. Nothing was changed.");
  }

  const lockedByName = lockedLookup(current.decks);
  const unsupported: string[] = [];
  const added: string[] = [];
  let customCards = 0;
  let lockedKept = 0;
  for (const entry of manifest.decks) {
    const deck = entry as ManifestDeck;
    if (!deck || typeof deck !== "object" || typeof deck.name !== "string" || typeof deck.file !== "string") {
      return empty(FULL_KIND, "A deck in that backup could not be read. Nothing was changed.");
    }
    const name = shownName(deck.name.slice(0, 60) || "Deck");
    const bytes = files[deck.file] ?? findFile(files, deck.file);
    if (!bytes) {
      unsupported.push(`${deck.locked ? "Locked" : "Custom"} deck "${name}" has no deck file and would be skipped.`);
      continue;
    }
    let archive: Awaited<ReturnType<typeof readDeckArchive>>;
    try {
      archive = await readDeckArchive(bytes);
    } catch {
      return empty(FULL_KIND, "A deck in that backup could not be read. Nothing was changed.");
    }
    if (deck.locked) {
      const match = lockedByName.get(deck.name.trim().toLowerCase());
      if (!match) unsupported.push(`Locked deck "${name}" is not on this table and would be skipped.`);
      else lockedKept += 1;
      continue;
    }
    added.push(name);
    customCards += archive.cards.length;
  }

  const readings = countRows(library.readings, readingFromBackup);
  const dreams = countRows(library.dreams, dreamFromBackup);
  const rituals = countRows(library.rituals, ritualFromBackup);
  const conversations = countRows(library.conversations, conversationFromBackup);
  const labels = countRows(library.labels, labelFromBackup);
  const dropped: Array<[string, string, number]> = [
    ["reading", "readings", readings.dropped],
    ["dream", "dreams", dreams.dropped],
    ["ritual", "rituals", rituals.dropped],
    ["conversation", "conversations", conversations.dropped],
    ["label", "labels", labels.dropped],
  ];
  for (const [one, many, count] of dropped) {
    if (count > 0) unsupported.push(`${count} ${count === 1 ? one : many} could not be read and would be left out.`);
  }
  for (const [key, label] of [
    ["readings", "Readings"],
    ["dreams", "Dreams"],
    ["rituals", "Rituals"],
    ["conversations", "Conversations"],
    ["labels", "Labels"],
  ] as const) {
    if (!Array.isArray(library[key]) && library[key] != null) {
      unsupported.push(`${label} were not a list and would be left out.`);
    }
  }

  const conflicts: string[] = [
    "Table settings in the file would replace the ones on this table. Locked standard decks stay.",
  ];
  for (const deck of current.decks) {
    if (!deck.locked) conflicts.push(`Custom deck "${shownName(deck.name)}" would be removed.`);
  }
  for (const name of added) conflicts.push(`Custom deck "${name}" would be added.`);
  const journalLines = [
    journalConflict("Readings", countOf(current.readings), readings.kept),
    journalConflict("Dreams", countOf(current.dreams), dreams.kept),
    journalConflict("Rituals", countOf(current.rituals), rituals.kept),
    journalConflict("Conversations", countOf(current.conversations), conversations.kept),
    journalConflict("Labels", countOf(current.labels), labels.kept),
  ];
  for (const line of journalLines) if (line) conflicts.push(line);

  const categories: TableRestoreCategory[] = [
    { key: "readings", label: "Readings", count: readings.kept },
    { key: "dreams", label: "Dreams", count: dreams.kept },
    { key: "rituals", label: "Rituals", count: rituals.kept },
    { key: "conversations", label: "Conversations", count: conversations.kept },
    { key: "labels", label: "Labels", count: labels.kept },
    { key: "customDecks", label: "Custom decks", count: added.length },
    { key: "customCards", label: "Cards in custom decks", count: customCards },
    { key: "lockedDecks", label: "Locked decks kept", count: lockedKept },
  ];
  const spreads = library.spreads;
  if (spreads && typeof spreads === "object" && !Array.isArray(spreads) && Array.isArray((spreads as { custom?: unknown }).custom)) {
    categories.push({ key: "customSpreads", label: "Custom spreads", count: (spreads as { custom: unknown[] }).custom.length });
  }

  return {
    ok: true,
    format: FULL_KIND,
    message: "Full table backup (solace-archive v1). Nothing is written until you confirm.",
    categories,
    conflicts,
    unsupported,
  };
}

/** Preview and Cancel never write. Confirm writes only for a supported file on a non-guest table. */
export function decideTableRestore(input: {
  guest: boolean;
  preview: TableRestorePreview;
  choice: "preview" | "cancel" | "confirm";
}): { write: false; message: string } | { write: true } {
  if (input.guest) {
    const detail = input.preview.ok ? "" : ` ${input.preview.message}`;
    return { write: false, message: `${GUEST_FULL_RESTORE_MESSAGE}${detail}` };
  }
  if (!input.preview.ok) return { write: false, message: input.preview.message };
  if (input.choice !== "confirm") return { write: false, message: RESTORE_CANCELLED_MESSAGE };
  return { write: true };
}
