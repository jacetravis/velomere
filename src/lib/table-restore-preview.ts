import { unzip } from "fflate";
import { libraryByName, libraryBySlug } from "@/lib/cards/library";
import { readDeckArchive } from "@/lib/cards/zip";
import {
  conversationFromBackup,
  dreamFromBackup,
  labelFromBackup,
  personalFromBackup,
  readingFromBackup,
  ritualFromBackup,
} from "@/lib/journal/backup";
import { isThemeId } from "@/lib/themes";
import { isCutStyle } from "@/lib/cut-style";

const GUEST_ARCHIVE_KIND = "solace-guest-library";
export const GUEST_FULL_RESTORE_MESSAGE = "Full restore is not available for this browser. Nothing was changed.";
export const GUEST_LIBRARY_REJECT_MESSAGE = "This is a guest library download, not a full table backup. Nothing was changed.";
export const RESTORE_CANCELLED_MESSAGE = "Import cancelled. Nothing was changed.";
export const TABLE_RESTORE_VERSION = 1;
export const TABLE_RESTORE_NO_CHECKSUM =
  "This format has no checksum. The check is only that the zip opens and the required manifest, library, and listed deck files can be read. That is not a cryptographic integrity guarantee.";

const FULL_KIND = "solace-archive";
const MAX_BYTES = 80_000_000;
const REJECTED_INTEGRITY = "No checksum was checked. This format does not carry one, and none was invented for this file.";
const CONFIRM_ACTION =
  "Full replacement stays off until the new decks can be finished before the old ones are removed. Nothing was changed.";
const REJECT_ACTION = "Confirm is not available. Nothing was changed.";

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
  personal?: number;
  labels: number;
};

export type TableRestoreCategory = {
  key: string;
  label: string;
  count: number;
};

export type TableRestoreCompleteness = "complete" | "optional-omissions" | "incomplete" | "rejected";

export type TableRestorePreview = {
  ok: boolean;
  format: string;
  message: string;
  categories: TableRestoreCategory[];
  conflicts: string[];
  unsupported: string[];
  version: string;
  integrity: string;
  completeness: TableRestoreCompleteness;
  omissions: string[];
  action: string;
};

type ManifestDeck = {
  id?: unknown;
  name?: unknown;
  locked?: unknown;
  active?: unknown;
  file?: unknown;
};

const rejected = (format: string, message: string, version = "rejected"): TableRestorePreview => ({
  ok: false,
  format,
  message,
  categories: [],
  conflicts: [],
  unsupported: [],
  version,
  integrity: REJECTED_INTEGRITY,
  completeness: "rejected",
  omissions: [],
  action: REJECT_ACTION,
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

function versionLabel(value: unknown) {
  if (value == null) return "missing";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "string" && value.trim()) return value.trim().slice(0, 40);
  return "unreadable";
}

function roomOmissions(library: Record<string, unknown>) {
  const omissions: string[] = [];
  if (!(typeof library.theme === "string" && isThemeId(library.theme))) {
    omissions.push("Room theme is not in this file and will be left as it is.");
  }
  if (!(typeof library.cutStyle === "string" && isCutStyle(library.cutStyle))) {
    omissions.push("Cut is not in this file and will be left as it is.");
  }
  if (library.spreadOverlay !== "on" && library.spreadOverlay !== "off") {
    omissions.push("Spread overlay is not in this file and will be left as it is.");
  }
  if (!library.spreads || typeof library.spreads !== "object" || Array.isArray(library.spreads)) {
    omissions.push("Spreads are not in this file and will be left as they are.");
  }
  return omissions;
}

function acceptedMessage(completeness: TableRestoreCompleteness) {
  if (completeness === "optional-omissions") {
    return "Supported older solace-archive version 1. Optional room fields are missing and will be left as they are. Nothing is written by this check. Full replacement stays off.";
  }
  return "Complete for solace-archive version 1. Manifest, library, and deck files were read. Nothing is written by this check. Full replacement stays off.";
}

/**
 * Read a zip for the full-table restore dialog. This does not create, delete, or replace anything.
 * A guest library, settings file, journal snapshot, Velomere Archive, or unreadable deck is not restorable.
 * Version 1 has no checksum. Optional room fields can be absent. Missing required parts cannot be confirmed.
 */
export async function previewTableRestore(data: Uint8Array, current: TableRestoreCurrent): Promise<TableRestorePreview> {
  if (data.byteLength > MAX_BYTES) return rejected("too-large", "That backup is too large. Nothing was changed.");
  let files: Record<string, Uint8Array>;
  try {
    files = await unzipArchive(data);
  } catch {
    return rejected("unreadable", "This file is truncated or could not be read as a zip. Nothing was changed.");
  }
  let inflated = 0;
  for (const entry of Object.values(files)) inflated += entry.byteLength;
  if (inflated > MAX_BYTES) return rejected("too-large", "That backup is too large. Nothing was changed.");

  const manifestText = textOf(files, "manifest.json");
  if (!manifestText) return rejected("unreadable", "The backup manifest is missing. Nothing was changed.");
  let manifest: { kind?: unknown; version?: unknown; purpose?: unknown; format?: unknown; decks?: unknown };
  try {
    manifest = JSON.parse(manifestText) as typeof manifest;
  } catch {
    return rejected("unreadable", "The backup manifest could not be read. Nothing was changed.");
  }
  if (!manifest || typeof manifest !== "object" || Array.isArray(manifest)) {
    return rejected("unreadable", "The backup manifest could not be read. Nothing was changed.");
  }
  if (manifest.kind === GUEST_ARCHIVE_KIND) return rejected(GUEST_ARCHIVE_KIND, GUEST_LIBRARY_REJECT_MESSAGE);
  if (manifest.format === "velomere-archive-v1") {
    return rejected("velomere-archive-v1", "This is a Velomere Archive, not a full table backup. Nothing was changed.");
  }
  if (manifest.kind === FULL_KIND && manifest.purpose === "settings") {
    return rejected("settings", "This is a settings-only backup, not a full table backup. Nothing was changed.");
  }
  if (manifest.kind === FULL_KIND && (manifest.purpose === "journal" || manifest.version === 2)) {
    return rejected("journal", "This is a journal snapshot, not a full table backup. Nothing was changed.", "2");
  }
  if (manifest.kind !== FULL_KIND) {
    return rejected(typeof manifest.kind === "string" ? manifest.kind : "unknown", "That file is not a full table backup. Nothing was changed.");
  }
  if (manifest.purpose != null) {
    return rejected(FULL_KIND, "This file is a different backup type, not a full table backup. Nothing was changed.");
  }
  if (manifest.version !== TABLE_RESTORE_VERSION) {
    const version = versionLabel(manifest.version);
    return rejected(
      FULL_KIND,
      `Unsupported backup version ${version}. Full table restore supports solace-archive version 1 only. Nothing was changed.`,
      version,
    );
  }
  if (!Array.isArray(manifest.decks)) {
    return rejected(FULL_KIND, "The backup manifest is missing the deck list. Nothing was changed.", "1");
  }

  const libraryText = textOf(files, "library.json");
  if (!libraryText) return rejected(FULL_KIND, "library.json is missing. A full table backup requires it. Nothing was changed.", "1");
  let library: Record<string, unknown>;
  try {
    const parsed = JSON.parse(libraryText) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return rejected(FULL_KIND, "library.json could not be read. Nothing was changed.", "1");
    }
    library = parsed as Record<string, unknown>;
  } catch {
    return rejected(FULL_KIND, "library.json could not be read. Nothing was changed.", "1");
  }

  const lockedByName = lockedLookup(current.decks);
  const blocking: string[] = [];
  const notes: string[] = [];
  const lockedArt: string[] = [];
  const added: string[] = [];
  let customCards = 0;
  let lockedKept = 0;
  for (const entry of manifest.decks) {
    const deck = entry as ManifestDeck;
    if (!deck || typeof deck !== "object" || typeof deck.name !== "string" || typeof deck.file !== "string") {
      return rejected(FULL_KIND, "A deck in that backup could not be read. Nothing was changed.", "1");
    }
    const name = shownName(deck.name.slice(0, 60) || "Deck");
    const bytes = files[deck.file] ?? findFile(files, deck.file);
    if (!bytes) {
      blocking.push(`${deck.locked ? "Locked" : "Custom"} deck "${name}" has no deck archive. That file is required.`);
      continue;
    }
    let archive: Awaited<ReturnType<typeof readDeckArchive>>;
    try {
      archive = await readDeckArchive(bytes);
    } catch {
      return rejected(FULL_KIND, "A deck in that backup could not be read. Nothing was changed.", "1");
    }
    if (deck.locked) {
      const match = lockedByName.get(deck.name.trim().toLowerCase());
      if (!match) notes.push(`Locked deck "${name}" is not on this table and would be skipped.`);
      else lockedKept += 1;
      if (archive.cards.length === 0) {
        lockedArt.push(`Locked deck "${name}" includes no card pictures. Locked standard art is left out on purpose and is not a missing archive.`);
      }
      continue;
    }
    added.push(name);
    customCards += archive.cards.length;
  }

  const readings = countRows(library.readings, readingFromBackup);
  const dreams = countRows(library.dreams, dreamFromBackup);
  const rituals = countRows(library.rituals, ritualFromBackup);
  const conversations = countRows(library.conversations, conversationFromBackup);
  const personal = countRows(library.personal, personalFromBackup);
  const labels = countRows(library.labels, labelFromBackup);
  const dropped: Array<[string, string, number]> = [
    ["reading", "readings", readings.dropped],
    ["dream", "dreams", dreams.dropped],
    ["ritual", "rituals", rituals.dropped],
    ["conversation", "conversations", conversations.dropped],
    ...(personal.list ? [["personal entry", "personal entries", personal.dropped] as [string, string, number]] : []),
    ["label", "labels", labels.dropped],
  ];
  for (const [one, many, count] of dropped) {
    if (count > 0) blocking.push(`${count} ${count === 1 ? one : many} could not be read. That record is required for a full replacement.`);
  }
  const listed: Array<[string, string]> = [
    ["readings", "Readings"],
    ["dreams", "Dreams"],
    ["rituals", "Rituals"],
    ["conversations", "Conversations"],
    ["labels", "Labels"],
  ];
  if (personal.list) listed.splice(4, 0, ["personal", "Personal journal"]);
  for (const [key, label] of listed) {
    if (!Array.isArray(library[key]) && library[key] != null) {
      blocking.push(`${label} were not a list. That record is required for a full replacement.`);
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
    ...(personal.list ? [journalConflict("Personal journal", countOf(current.personal ?? 0), personal.kept)] : []),
    journalConflict("Labels", countOf(current.labels), labels.kept),
  ];
  for (const line of journalLines) if (line) conflicts.push(line);

  const categories: TableRestoreCategory[] = [
    { key: "readings", label: "Readings", count: readings.kept },
    { key: "dreams", label: "Dreams", count: dreams.kept },
    { key: "rituals", label: "Rituals", count: rituals.kept },
    { key: "conversations", label: "Conversations", count: conversations.kept },
    ...(personal.list ? [{ key: "personal", label: "Personal journal", count: personal.kept }] : []),
    { key: "labels", label: "Labels", count: labels.kept },
    { key: "customDecks", label: "Custom decks", count: added.length },
    { key: "customCards", label: "Cards in custom decks", count: customCards },
    { key: "lockedDecks", label: "Locked decks kept", count: lockedKept },
  ];
  const spreads = library.spreads;
  if (spreads && typeof spreads === "object" && !Array.isArray(spreads) && Array.isArray((spreads as { custom?: unknown }).custom)) {
    categories.push({ key: "customSpreads", label: "Custom spreads", count: (spreads as { custom: unknown[] }).custom.length });
  }

  const room = roomOmissions(library);
  if (blocking.length) {
    return {
      ok: false,
      format: FULL_KIND,
      message: `${blocking.slice(0, 3).join(" ")} Full replacement is not available. Nothing was changed.`,
      categories,
      conflicts,
      unsupported: blocking,
      version: "1",
      integrity: `${TABLE_RESTORE_NO_CHECKSUM} A missing deck archive or an unreadable required record stops replacement. Nothing was inferred or repaired.`,
      completeness: "incomplete",
      omissions: [],
      action: REJECT_ACTION,
    };
  }

  const omissions = [...room, ...lockedArt];
  const completeness: TableRestoreCompleteness = room.length ? "optional-omissions" : "complete";
  return {
    ok: true,
    format: FULL_KIND,
    message: acceptedMessage(completeness),
    categories,
    conflicts,
    unsupported: notes,
    version: "1",
    integrity: `${TABLE_RESTORE_NO_CHECKSUM} An older journal row with only an id and a card name still counts. Card pictures left out of a deck file are not a missing archive.`,
    completeness,
    omissions,
    action: CONFIRM_ACTION,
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
