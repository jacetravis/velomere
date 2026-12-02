import { strToU8, unzipSync, zipSync } from "fflate";
import { accessChange, parseJournalAccess } from "@/lib/solace/journal-context";
import type { TutorialProgress } from "@/lib/tutorials/progress";
import { cleanTablePrefs, type TablePrefs } from "@/lib/table-prefs-data";

export const SETUP_VERSION = 1;
export const SETTINGS_ARCHIVE_VERSION = 1;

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
      global: TablePrefs | null;
      decks: Record<string, TablePrefs>;
    };
    tutorials: TutorialProgress | null;
    journalAccess: ReturnType<typeof parseJournalAccess> | null;
    spreads: unknown;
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

function assertClean(value: unknown): void {
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (BANNED_KEY.test(key)) throw new Error("That backup contains a field a settings file is not allowed to hold.");
    assertClean(child);
  }
}

function rejectBulk(value: Record<string, unknown>) {
  for (const key of ["readings", "dreams", "rituals", "conversations", "decks", "cards", "library", "images"]) {
    if (key in value) throw new Error("That file is not a settings-only backup.");
  }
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

export function readSettingsArchive(bytes: Uint8Array): SettingsDocument {
  if (bytes.byteLength > 2_000_000) throw new Error("That settings backup is too large.");
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error("That file could not be read.");
  }
  const manifestBytes = files["manifest.json"];
  const settingsBytes = files["settings.json"];
  if (!manifestBytes || !settingsBytes) throw new Error("That file is not a settings-only backup.");
  if (files["library.json"]) throw new Error("That file is a journal backup, not a settings file.");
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
  const decks: Record<string, TablePrefs> = {};
  if (tableRaw.decks && typeof tableRaw.decks === "object") {
    for (const [id, value] of Object.entries(tableRaw.decks as Record<string, unknown>).slice(0, 80)) {
      if (!/^\d+$/.test(id)) continue;
      const cleaned = cleanTablePrefs(value);
      if (cleaned) decks[id] = cleaned;
    }
  }
  const voiceRaw = settings.voice && typeof settings.voice === "object" ? (settings.voice as Record<string, unknown>) : null;
  const airRaw = settings.atmosphere && typeof settings.atmosphere === "object" ? (settings.atmosphere as Record<string, unknown>) : null;
  const tutorials = settings.tutorials && typeof settings.tutorials === "object" ? (settings.tutorials as TutorialProgress) : null;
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
        revision: Number.isInteger(aiRaw.revision) ? Number(aiRaw.revision) : 0,
        setupVersion: Number.isInteger(aiRaw.setupVersion) ? Number(aiRaw.setupVersion) : SETUP_VERSION,
        setupComplete: aiRaw.setupComplete === true,
        backupChoice: backupChoice(aiRaw.backupChoice),
      },
      theme: typeof settings.theme === "string" ? settings.theme : null,
      atmosphere: airRaw
        ? {
            enabled: airRaw.enabled === true,
            softness: Number(airRaw.softness) || 0,
            dim: Number(airRaw.dim) || 0,
            readAlong: airRaw.readAlong === true,
          }
        : null,
      voice: voiceRaw
        ? {
            listenSeconds: Number(voiceRaw.listenSeconds) || 0,
            silenceSeconds: Number(voiceRaw.silenceSeconds) || 0,
            handsFree: voiceRaw.handsFree === true,
            enterSends: voiceRaw.enterSends === true,
            speak: voiceRaw.speak === true,
            rate: Number(voiceRaw.rate) || 1,
          }
        : null,
      table: {
        readingHand: hand(tableRaw.readingHand),
        velomereHand: hand(tableRaw.velomereHand),
        includeReversals: typeof tableRaw.includeReversals === "boolean" ? tableRaw.includeReversals : null,
        cutStyle: typeof tableRaw.cutStyle === "string" ? tableRaw.cutStyle : null,
        spreadOverlay: tableRaw.spreadOverlay === "on" || tableRaw.spreadOverlay === "off" ? tableRaw.spreadOverlay : null,
        global: cleanTablePrefs(tableRaw.global),
        decks,
      },
      tutorials,
      journalAccess: settings.journalAccess == null ? null : parseJournalAccess(settings.journalAccess),
      spreads: settings.spreads ?? null,
    },
  };
}

export type SettingsPreview = {
  id: string;
  createdAt: string;
  lines: string[];
  omitted: string[];
  ai: "apply-disabled" | "ask-enable" | "ask-choice" | "leave";
  journalBlocked: string[];
  unknownDecks: string[];
  document: SettingsDocument;
};

export function planSettingsRestore(
  current: AiState,
  document: SettingsDocument,
  knownDeckIds: ReadonlySet<string>,
  currentAccess: ReturnType<typeof parseJournalAccess> = { card: false, dream: false, ritual: false, solace: false },
): SettingsPreview {
  const lines: string[] = [];
  const ai = document.settings.ai.state;
  let action: SettingsPreview["ai"] = "leave";
  if (ai === "disabled") {
    action = current === "disabled" ? "leave" : "apply-disabled";
    lines.push(current === "disabled" ? "AI stays off." : "AI will be turned off. It will not be turned on.");
  } else if (ai === "enabled") {
    action = "ask-enable";
    lines.push("This backup had AI on. It will stay off until you explicitly turn it on.");
  } else {
    action = current === "unchosen" ? "ask-choice" : "leave";
    lines.push("This backup has no AI choice. Nothing is inferred.");
  }
  if (document.settings.theme) lines.push(`Theme: ${document.settings.theme}`);
  if (document.settings.voice) lines.push("Listening and speech preferences");
  if (document.settings.atmosphere) lines.push("Conversation depth");
  if (document.settings.tutorials) lines.push("Tutorial progress");
  if (document.settings.table.global || document.settings.table.readingHand || document.settings.table.velomereHand) lines.push("Table layout");
  const unknownDecks = Object.keys(document.settings.table.decks).filter((id) => !knownDeckIds.has(id));
  const matched = Object.keys(document.settings.table.decks).length - unknownDecks.length;
  if (matched) lines.push(`${matched} per-deck table ${matched === 1 ? "preference" : "preferences"}`);
  const access = document.settings.journalAccess;
  const blocked = access ? accessChange(currentAccess, access).enable : [];
  if (blocked.length) lines.push("Journal sharing in the file will not be granted automatically.");
  return {
    id: document.id,
    createdAt: document.createdAt,
    lines,
    omitted: ["Journals", "Conversations", "Deck libraries", "Card images", "Passwords and sign-in"],
    ai: action,
    journalBlocked: blocked,
    unknownDecks,
    document,
  };
}
