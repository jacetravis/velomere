import { strToU8, unzipSync, zipSync } from "fflate";
import { libraryBySlug } from "@/lib/cards/library";
import { accessChange, parseJournalAccess } from "@/lib/solace/journal-context";
import type { TutorialProgress } from "@/lib/tutorials/progress";
import { cleanTablePrefs, type TablePrefs } from "@/lib/table-prefs-data";

export const SETUP_VERSION = 1;
export const SETTINGS_ARCHIVE_VERSION = 1;
const MAX_ARCHIVE = 2_000_000;
const MAX_ENTRIES = 4;
const MAX_ENTRY = 1_500_000;
const MAX_INFLATED = 3_000_000;
const MAX_DEPTH = 8;
const MAX_DECKS = 400;

export type AiChoice = "enabled" | "disabled";
export type AiState = "unchosen" | AiChoice;
export type BackupChoice = "pending" | "skipped" | "device" | "drive";

export type ConsentRecord = {
  userId: string;
  state: AiChoice;
  revision: number;
  setupVersion: number;
  setupComplete: boolean;
  backupChoice: BackupChoice;
  updatedAt: string;
};

export type ConsentView =
  | { status: "waiting" }
  | { status: "unavailable" }
  | { status: "unchosen"; revision: 0 }
  | { status: "chosen"; record: ConsentRecord; persist: "saved" | "pending" };

const BANNED_KEY = /password|token|secret|apikey|api_key|oauth|authorization|credential|folderid|handle/i;

export function mayDispatchAi(state: AiState | "waiting" | "unavailable"): boolean {
  return state === "enabled";
}

export function setupSatisfied(record: ConsentRecord | null) {
  return Boolean(record && record.setupComplete && record.backupChoice !== "pending");
}

export type ConsentWrite = {
  state: AiChoice;
  expectedRevision: number;
  setupComplete?: boolean;
  backupChoice?: BackupChoice;
};

export function consentWrite(current: ConsentRecord | null, input: ConsentWrite): { ok: true; next: Omit<ConsentRecord, "userId" | "updatedAt"> } | { ok: false; reason: "stale" } {
  const revision = current?.revision ?? 0;
  if (input.expectedRevision !== revision) return { ok: false, reason: "stale" };
  if (input.state !== "enabled" && input.state !== "disabled") return { ok: false, reason: "stale" };
  const backup = input.backupChoice ?? current?.backupChoice ?? "pending";
  if (backup !== "pending" && backup !== "skipped" && backup !== "device" && backup !== "drive") return { ok: false, reason: "stale" };
  const setupComplete = input.setupComplete === true && backup !== "pending";
  return {
    ok: true,
    next: {
      state: input.state,
      revision: revision + 1,
      setupVersion: SETUP_VERSION,
      setupComplete,
      backupChoice: backup,
    },
  };
}

export type SettingsAi = {
  state: AiState;
  revision: number;
  setupVersion: number;
  setupComplete: boolean;
  backupChoice: BackupChoice;
};

export type SettingsDocument = {
  kind: "solace-archive";
  version: typeof SETTINGS_ARCHIVE_VERSION;
  purpose: "settings";
  createdAt: string;
  id: string;
  catalogVersion: string;
  settings: {
    ai: SettingsAi;
    theme: string | null;
    atmosphere: { enabled: boolean; softness: number; dim: number; readAlong: boolean } | null;
    voice: { listenSeconds: number; silenceSeconds: number; handsFree: boolean; enterSends: boolean; speak: boolean; rate: number } | null;
    table: {
      readingHand: "left" | "right" | null;
      velomereHand: "left" | "right" | null;
      includeReversals: boolean | null;
      cutStyle: string | null;
      spreadOverlay: "on" | "off" | null;
      shuffleLocked: boolean | null;
      global: TablePrefs | null;
      decks: Record<string, TablePrefs>;
    };
    tutorials: TutorialProgress | null;
    journalAccess: ReturnType<typeof parseJournalAccess> | null;
    spreads: unknown;
    collection: {
      sections: { id: string; name: string }[];
      order: string[];
      members: Record<string, string[]>;
      pageOrder: Record<string, string[]>;
      deckOrder: string[];
      curated?: unknown;
    } | null;
  };
};

function hand(value: unknown): "left" | "right" | null {
  return value === "left" || value === "right" ? value : null;
}

function backupChoice(value: unknown): BackupChoice {
  return value === "skipped" || value === "device" || value === "drive" || value === "pending" ? value : "pending";
}

function aiState(value: unknown): AiState {
  if (value === "enabled" || value === "disabled" || value === "unchosen") return value;
  return "unchosen";
}

function assertClean(value: unknown, depth = 0): void {
  if (depth > MAX_DEPTH) throw new Error("That settings backup is too deeply nested.");
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    if (value.length > 2000) throw new Error("That settings backup is too large.");
    for (const child of value) assertClean(child, depth + 1);
    return;
  }
  const entries = Object.entries(value as Record<string, unknown>);
  if (entries.length > 400) throw new Error("That settings backup is too large.");
  for (const [key, child] of entries) {
    if (BANNED_KEY.test(key)) throw new Error("That backup contains a field a settings file is not allowed to hold.");
    assertClean(child, depth + 1);
  }
}

function rejectBulk(value: Record<string, unknown>) {
  for (const key of ["readings", "dreams", "rituals", "conversations", "decks", "cards", "library", "images"]) {
    if (key in value) throw new Error("That file is not a settings-only backup.");
  }
}

export function portableDeckKey(id: number, slug?: string | null) {
  if (slug && libraryBySlug(slug)) return slug;
  return String(id);
}

export function completedSettingsDocument(document: SettingsDocument, backupChoice: BackupChoice): SettingsDocument {
  return {
    ...document,
    settings: {
      ...document.settings,
      ai: {
        ...document.settings.ai,
        setupVersion: SETUP_VERSION,
        setupComplete: true,
        backupChoice,
      },
    },
  };
}

function deckKeyOk(id: string) {
  return /^\d+$/.test(id) || /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id);
}

function finite(value: unknown, fallback: number) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : fallback;
}

export function packSettingsArchive(document: SettingsDocument): Uint8Array {
  assertClean(document);
  rejectBulk(document as unknown as Record<string, unknown>);
  rejectBulk(document.settings as unknown as Record<string, unknown>);
  if (document.purpose !== "settings" || document.kind !== "solace-archive") throw new Error("That file is not a settings-only backup.");
  const manifest = {
    kind: document.kind,
    version: SETTINGS_ARCHIVE_VERSION,
    purpose: "settings" as const,
    createdAt: document.createdAt,
    id: document.id,
    catalogVersion: document.catalogVersion,
  };
  return zipSync({
    "manifest.json": strToU8(JSON.stringify(manifest)),
    "settings.json": strToU8(JSON.stringify(document.settings)),
  });
}

function u16(bytes: Uint8Array, offset: number) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function u32(bytes: Uint8Array, offset: number) {
  return (bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16) | (bytes[offset + 3] << 24)) >>> 0;
}

function findEocd(bytes: Uint8Array) {
  const start = Math.max(0, bytes.length - 22 - 65557);
  for (let offset = bytes.length - 22; offset >= start; offset -= 1) {
    if (u32(bytes, offset) === 0x06054b50) return offset;
  }
  throw new Error("That file could not be read.");
}

export function scanZip(bytes: Uint8Array) {
  if (bytes.byteLength < 22) throw new Error("That file could not be read.");
  const eocd = findEocd(bytes);
  let count = u16(bytes, eocd + 10);
  let offset = u32(bytes, eocd + 16);
  if (count === 0xffff || offset === 0xffffffff) throw new Error("That backup is too large.");
  const entries: { name: string; compressed: number; uncompressed: number }[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < count; index += 1) {
    if (offset + 46 > bytes.length || u32(bytes, offset) !== 0x02014b50) throw new Error("That file could not be read.");
    const compressed = u32(bytes, offset + 20);
    const uncompressed = u32(bytes, offset + 24);
    const nameLength = u16(bytes, offset + 28);
    const extraLength = u16(bytes, offset + 30);
    const commentLength = u16(bytes, offset + 32);
    if (compressed === 0xffffffff || uncompressed === 0xffffffff) throw new Error("That backup is too large.");
    const nameStart = offset + 46;
    const name = new TextDecoder().decode(bytes.subarray(nameStart, nameStart + nameLength));
    if (seen.has(name)) throw new Error("That backup repeats an entry and was not opened.");
    seen.add(name);
    entries.push({ name, compressed, uncompressed });
    offset = nameStart + nameLength + extraLength + commentLength;
    if (entries.length > 64) throw new Error("That backup is too large.");
  }
  return entries;
}

export function readSettingsArchive(bytes: Uint8Array): SettingsDocument {
  if (bytes.byteLength > 48_000_000) throw new Error("That backup is too large.");
  const entries = scanZip(bytes);
  if (entries.some((entry) => entry.name === "library.json")) throw new Error("That file is a journal backup, not a settings file.");
  if (bytes.byteLength > MAX_ARCHIVE) throw new Error("That settings backup is too large.");
  if (entries.length === 0 || entries.length > MAX_ENTRIES) throw new Error("That settings backup is not a file this version can restore.");
  if (entries.some((entry) => entry.name !== "manifest.json" && entry.name !== "settings.json")) throw new Error("That file is not a settings-only backup.");
  let inflated = 0;
  for (const entry of entries) {
    if (entry.uncompressed > MAX_ENTRY || entry.compressed > MAX_ENTRY) throw new Error("That settings backup is too large.");
    inflated += entry.uncompressed;
  }
  if (inflated > MAX_INFLATED) throw new Error("That settings backup is too large.");
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error("That file could not be read.");
  }
  const names = Object.keys(files);
  if (names.length !== entries.length) throw new Error("That settings backup is not a file this version can restore.");
  let actual = 0;
  for (const name of names) {
    const size = files[name]?.byteLength ?? 0;
    if (size > MAX_ENTRY) throw new Error("That settings backup is too large.");
    actual += size;
  }
  if (actual > MAX_INFLATED) throw new Error("That settings backup is too large.");
  const manifestBytes = files["manifest.json"];
  const settingsBytes = files["settings.json"];
  if (!manifestBytes || !settingsBytes) throw new Error("That file is not a settings-only backup.");
  let manifest: Record<string, unknown>;
  let settings: Record<string, unknown>;
  try {
    manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as Record<string, unknown>;
    settings = JSON.parse(new TextDecoder().decode(settingsBytes)) as Record<string, unknown>;
  } catch {
    throw new Error("That settings backup could not be read.");
  }
  if (manifest.kind !== "solace-archive" || manifest.purpose !== "settings" || manifest.version !== SETTINGS_ARCHIVE_VERSION) {
    throw new Error("That file is not a settings backup this version can restore.");
  }
  if (typeof manifest.id !== "string" || typeof manifest.createdAt !== "string" || typeof manifest.catalogVersion !== "string") {
    throw new Error("That settings backup is missing its identity.");
  }
  assertClean(settings);
  rejectBulk(settings);
  const aiRaw = settings.ai && typeof settings.ai === "object" ? (settings.ai as Record<string, unknown>) : {};
  const state = aiState(aiRaw.state);
  const tableRaw = settings.table && typeof settings.table === "object" ? (settings.table as Record<string, unknown>) : {};
  const deckEntries = tableRaw.decks && typeof tableRaw.decks === "object" ? Object.entries(tableRaw.decks as Record<string, unknown>) : [];
  if (deckEntries.length > MAX_DECKS) throw new Error("That settings backup lists more deck preferences than this version will restore.");
  const decks: Record<string, TablePrefs> = {};
  for (const [id, value] of deckEntries) {
    if (!deckKeyOk(id)) continue;
    const cleaned = cleanTablePrefs(value);
    if (cleaned) decks[id] = cleaned;
  }
  const voiceRaw = settings.voice && typeof settings.voice === "object" ? (settings.voice as Record<string, unknown>) : null;
  const airRaw = settings.atmosphere && typeof settings.atmosphere === "object" ? (settings.atmosphere as Record<string, unknown>) : null;
  const tutorials = settings.tutorials && typeof settings.tutorials === "object" ? (settings.tutorials as TutorialProgress) : null;
  const collectionRaw = settings.collection && typeof settings.collection === "object" ? (settings.collection as Record<string, unknown>) : null;
  return {
    kind: "solace-archive",
    version: SETTINGS_ARCHIVE_VERSION,
    purpose: "settings",
    createdAt: manifest.createdAt,
    id: manifest.id,
    catalogVersion: manifest.catalogVersion,
    settings: {
      ai: {
        state,
        revision: 0,
        setupVersion: Number.isInteger(aiRaw.setupVersion) ? Number(aiRaw.setupVersion) : SETUP_VERSION,
        setupComplete: aiRaw.setupComplete === true,
        backupChoice: backupChoice(aiRaw.backupChoice),
      },
      theme: typeof settings.theme === "string" ? settings.theme : null,
      atmosphere: airRaw
        ? {
            enabled: airRaw.enabled === true,
            softness: finite(airRaw.softness, 0),
            dim: finite(airRaw.dim, 0),
            readAlong: airRaw.readAlong === true,
          }
        : null,
      voice: voiceRaw
        ? {
            listenSeconds: finite(voiceRaw.listenSeconds, 0),
            silenceSeconds: finite(voiceRaw.silenceSeconds, 0),
            handsFree: voiceRaw.handsFree === true,
            enterSends: voiceRaw.enterSends === true,
            speak: voiceRaw.speak === true,
            rate: finite(voiceRaw.rate, 1),
          }
        : null,
      table: {
        readingHand: hand(tableRaw.readingHand),
        velomereHand: hand(tableRaw.velomereHand),
        includeReversals: typeof tableRaw.includeReversals === "boolean" ? tableRaw.includeReversals : null,
        cutStyle: typeof tableRaw.cutStyle === "string" ? tableRaw.cutStyle : null,
        spreadOverlay: tableRaw.spreadOverlay === "on" || tableRaw.spreadOverlay === "off" ? tableRaw.spreadOverlay : null,
        shuffleLocked: typeof tableRaw.shuffleLocked === "boolean" ? tableRaw.shuffleLocked : null,
        global: cleanTablePrefs(tableRaw.global),
        decks,
      },
      tutorials,
      journalAccess: settings.journalAccess == null ? null : parseJournalAccess(settings.journalAccess),
      spreads: settings.spreads ?? null,
      collection: collectionRaw
        ? {
            sections: Array.isArray(collectionRaw.sections)
              ? collectionRaw.sections.flatMap((item) => {
                  if (!item || typeof item !== "object") return [];
                  const raw = item as { id?: unknown; name?: unknown };
                  const id = typeof raw.id === "string" ? raw.id : "";
                  const name = typeof raw.name === "string" ? raw.name : "";
                  return id && name ? [{ id, name }] : [];
                })
              : [],
            order: Array.isArray(collectionRaw.order) ? collectionRaw.order.filter((item): item is string => typeof item === "string") : [],
            members: collectionRaw.members && typeof collectionRaw.members === "object" ? stringListMap(collectionRaw.members) : {},
            pageOrder: collectionRaw.pageOrder && typeof collectionRaw.pageOrder === "object" ? stringListMap(collectionRaw.pageOrder) : {},
            deckOrder: Array.isArray(collectionRaw.deckOrder) ? collectionRaw.deckOrder.filter((item): item is string => typeof item === "string" && deckKeyOk(item)) : [],
            ...(collectionRaw.curated ? { curated: collectionRaw.curated } : {}),
          }
        : null,
    },
  };
}

function stringListMap(value: unknown) {
  const next: Record<string, string[]> = {};
  if (!value || typeof value !== "object") return next;
  for (const [key, list] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const items = list.filter((item): item is string => typeof item === "string");
    if (items.length) next[key] = items;
  }
  return next;
}

export type SettingsPreview = {
  id: string;
  createdAt: string;
  lines: string[];
  omitted: string[];
  ai: "apply-disabled" | "ask-enable" | "ask-choice" | "leave";
  applyMetadata: boolean;
  journalBlocked: string[];
  unknownDecks: string[];
  document: SettingsDocument;
};

function aiDecision(current: AiState, archived: AiState): { action: SettingsPreview["ai"]; line: string } {
  if (archived === "disabled") {
    if (current === "disabled") return { action: "leave", line: "AI stays off." };
    return { action: "apply-disabled", line: "AI will be turned off. It will not be turned on." };
  }
  if (archived === "enabled") {
    if (current === "enabled") return { action: "leave", line: "AI is already on. This file does not change that choice or grant new permission." };
    return { action: "ask-enable", line: "This backup had AI on. It stays off unless you explicitly turn it on." };
  }
  return { action: "ask-choice", line: "This backup has no AI choice. Nothing is turned on unless you choose it." };
}

export function planSettingsRestore(
  current: AiState,
  document: SettingsDocument,
  knownDeckIds: ReadonlySet<string>,
  currentAccess: ReturnType<typeof parseJournalAccess> = { card: false, dream: false, ritual: false, solace: false },
): SettingsPreview {
  const lines: string[] = [];
  const decided = aiDecision(current, document.settings.ai.state);
  lines.push(decided.line);
  const archived = document.settings.ai;
  const applyMetadata = archived.state !== "unchosen" && (archived.setupComplete || archived.backupChoice !== "pending");
  if (document.settings.theme) lines.push(`Theme: ${document.settings.theme}`);
  if (document.settings.voice) lines.push("Listening and speech preferences");
  if (document.settings.atmosphere) lines.push("Conversation depth");
  if (document.settings.tutorials) lines.push("Tutorial progress");
  if (document.settings.table.global || document.settings.table.readingHand || document.settings.table.velomereHand || document.settings.table.shuffleLocked != null) {
    lines.push("Table layout");
  }
  if (document.settings.collection) lines.push("Collection organization");
  const unknownDecks = Object.keys(document.settings.table.decks).filter((id) => !knownDeckIds.has(id));
  const matched = Object.keys(document.settings.table.decks).length - unknownDecks.length;
  if (matched) lines.push(`${matched} per-deck table ${matched === 1 ? "preference" : "preferences"}`);
  if (unknownDecks.length) lines.push(`${unknownDecks.length} deck ${unknownDecks.length === 1 ? "preference does" : "preferences do"} not match a deck here and will be reported, not applied to another deck.`);
  const access = document.settings.journalAccess;
  const blocked = access ? accessChange(currentAccess, access).enable : [];
  if (blocked.length) lines.push("Journal sharing in the file will not be granted automatically.");
  return {
    id: document.id,
    createdAt: document.createdAt,
    lines,
    omitted: ["Journals", "Conversations", "Deck libraries", "Card images", "Passwords and sign-in"],
    ai: decided.action,
    applyMetadata,
    journalBlocked: blocked,
    unknownDecks,
    document,
  };
}
