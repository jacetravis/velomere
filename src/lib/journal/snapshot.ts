import { strToU8, unzip, zipSync } from "fflate";
import { CATALOG_VERSION } from "@/lib/cards/catalog-version";
import {
  conversationFromBackup,
  conversationToBackup,
  dreamFromBackup,
  dreamToBackup,
  labelFromBackup,
  personalFromBackup,
  personalToBackup,
  readingFromBackup,
  readingToBackup,
  ritualFromBackup,
  ritualToBackup,
} from "@/lib/journal/backup";
import { libraryReadyFor } from "@/lib/journal/ready";
import {
  categories,
  contentRevision,
  planRestore,
  resolveMerge,
  scopeOf,
  type ConflictChoice,
  type JournalCategory,
  type JournalRecord,
  type RestorePlans,
} from "@/lib/journal/restore-plan";
import { useJournal, cleanPersonalTitle, type Conversation, type Dream, type JournalLabel, type PersonalEntry, type Reading, type Ritual } from "@/lib/journal/store";
import type { JournalToggleKey } from "@/lib/backup/prefs";

const MAX_COMPRESSED = 48_000_000;
const MAX_INFLATED = 80_000_000;
const MAX_TURN = 200_000;

export type JournalScope = Record<JournalCategory, "included" | "excluded">;

export function scopeFromToggles(journals: Record<JournalToggleKey, boolean>): JournalScope {
  return {
    readings: journals.card ? "included" : "excluded",
    dreams: journals.dream ? "included" : "excluded",
    rituals: journals.ritual ? "included" : "excluded",
    conversations: journals.solace ? "included" : "excluded",
    personal: journals.personal ? "included" : "excluded",
  };
}

type LibrarySlice = {
  readings?: ReturnType<typeof readingToBackup>[];
  dreams?: ReturnType<typeof dreamToBackup>[];
  rituals?: ReturnType<typeof ritualToBackup>[];
  conversations?: ReturnType<typeof conversationToBackup>[];
  personal?: ReturnType<typeof personalToBackup>[];
  personalTitle?: string;
  personalNamed?: boolean;
  labels?: JournalLabel[];
};

function stripOrigin(scope: JournalScope, conversation: ReturnType<typeof conversationToBackup>) {
  const origin = conversation.origin;
  if (!origin) return conversation;
  if (origin.kind === "card" && scope.readings === "excluded") {
    return { ...conversation, origin: { ...origin, meaning: "", question: "", keywords: "" } };
  }
  if (origin.kind === "dream" && scope.dreams === "excluded") {
    const { origin: _drop, ...rest } = conversation;
    return rest;
  }
  if (origin.kind === "ritual" && scope.rituals === "excluded") {
    const { origin: _drop, ...rest } = conversation;
    return rest;
  }
  if (origin.kind === "personal" && scope.personal === "excluded") {
    const { origin: _drop, ...rest } = conversation;
    return rest;
  }
  return conversation;
}

export function captureJournalLibrary(scope: JournalScope, accountId?: string): LibrarySlice {
  if (accountId && !libraryReadyFor(accountId)) throw new Error("The journal is still loading for this account.");
  const state = useJournal.getState();
  const library: LibrarySlice = {};
  const labelIds = new Set<string>();
  if (scope.readings === "included") {
    library.readings = (state.readings ?? []).map((reading) => {
      for (const id of reading.labelIds ?? []) labelIds.add(id);
      return readingToBackup(reading);
    });
  }
  if (scope.dreams === "included") {
    library.dreams = (state.dreams ?? []).map((dream) => {
      for (const id of dream.labelIds ?? []) labelIds.add(id);
      return dreamToBackup(dream);
    });
  }
  if (scope.rituals === "included") {
    library.rituals = (state.rituals ?? []).map((ritual) => {
      for (const id of ritual.labelIds ?? []) labelIds.add(id);
      return ritualToBackup(ritual);
    });
  }
  if (scope.conversations === "included") {
    library.conversations = (state.conversations ?? []).map((conversation) => {
      for (const turn of conversation.turns) {
        if (turn.content.length > MAX_TURN) throw new Error("A conversation is too long to back up.");
      }
      return stripOrigin(scope, conversationToBackup(conversation));
    });
  }
  if (scope.personal === "included") {
    library.personal = (state.personal ?? []).map((entry) => {
      for (const id of entry.labelIds ?? []) labelIds.add(id);
      return personalToBackup(entry);
    });
    library.personalTitle = cleanPersonalTitle(state.personalTitle);
    library.personalNamed = state.personalNamed === true;
  }
  library.labels = (state.labels ?? []).filter((label) => labelIds.has(label.id));
  return library;
}

export function journalRevision() {
  const state = useJournal.getState();
  return categories.map((key) => contentRevision(state[key] ?? [])).join(".");
}

export type SnapshotManifest = {
  kind: "solace-archive";
  version: 3;
  purpose: "journal";
  createdAt: string;
  id: string;
  catalogVersion: string;
  journalScope: JournalScope;
};

export function packJournalSnapshot({
  createdAt,
  id,
  catalogVersion = CATALOG_VERSION,
  scope,
  library,
}: {
  createdAt: string;
  id: string;
  catalogVersion?: string;
  scope: JournalScope;
  library: {
    readings?: unknown[];
    dreams?: unknown[];
    rituals?: unknown[];
    conversations?: unknown[];
    personal?: unknown[];
    personalTitle?: string;
    personalNamed?: boolean;
    labels?: JournalLabel[];
  };
}) {
  const payload: Record<string, unknown> = {};
  if (scope.readings === "included") payload.readings = library.readings ?? [];
  if (scope.dreams === "included") payload.dreams = library.dreams ?? [];
  if (scope.rituals === "included") payload.rituals = library.rituals ?? [];
  if (scope.conversations === "included") payload.conversations = library.conversations ?? [];
  if (scope.personal === "included") {
    payload.personal = library.personal ?? [];
    payload.personalTitle = cleanPersonalTitle(library.personalTitle);
    payload.personalNamed = library.personalNamed === true;
  }
  if (library.labels) payload.labels = library.labels;
  const manifest: SnapshotManifest = {
    kind: "solace-archive",
    version: 3,
    purpose: "journal",
    createdAt,
    id,
    catalogVersion,
    journalScope: scope,
  };
  const bytes = zipSync({
    "manifest.json": strToU8(JSON.stringify(manifest)),
    "library.json": strToU8(JSON.stringify(payload)),
  });
  assertZipLayout(bytes);
  return bytes;
}

export function backupContentDigest(
  scope: JournalScope,
  library: { readings?: unknown; dreams?: unknown; rituals?: unknown; conversations?: unknown; personal?: unknown },
  protect = false,
) {
  const parts = categories.map((key) => {
    const included = scope[key] === "included";
    const body = included ? (library[key] ?? []) : [];
    return `${key}:${included ? "in" : "out"}:${contentRevision(body)}`;
  });
  return `${protect ? "locked" : "open"}:${parts.join(".")}`;
}

export function buildJournalSnapshot(scope: JournalScope, now = new Date(), accountId?: string, protect = false) {
  const createdAt = now.toISOString();
  const id = crypto.randomUUID();
  const library = captureJournalLibrary(scope, accountId);
  return {
    bytes: packJournalSnapshot({ createdAt, id, scope, library }),
    createdAt,
    id,
    contentDigest: backupContentDigest(scope, library, protect),
  };
}

export function zipEntryNames(data: Uint8Array) {
  if (data.byteLength > MAX_COMPRESSED) throw new Error("That backup is too large.");
  const names: string[] = [];
  let offset = 0;
  while (offset + 30 <= data.byteLength) {
    const signature = data[offset] | (data[offset + 1] << 8) | (data[offset + 2] << 16) | (data[offset + 3] << 24);
    if (signature === 0x02014b50 || signature === 0x06054b50) break;
    if (signature !== 0x04034b50) throw new Error("Malformed archive.");
    const flags = data[offset + 6] | (data[offset + 7] << 8);
    if (flags & 0x08) throw new Error("Unsupported archive layout.");
    const compressed = data[offset + 18] | (data[offset + 19] << 8) | (data[offset + 20] << 16) | (data[offset + 21] << 24);
    const nameLength = data[offset + 26] | (data[offset + 27] << 8);
    const extraLength = data[offset + 28] | (data[offset + 29] << 8);
    const name = new TextDecoder().decode(data.subarray(offset + 30, offset + 30 + nameLength));
    if (!name || name.startsWith("/") || name.includes("\\") || name.split("/").includes("..")) throw new Error("Unsafe archive path.");
    if (names.includes(name)) throw new Error("Duplicate archive entry.");
    names.push(name);
    offset += 30 + nameLength + extraLength + compressed;
    if (offset > data.byteLength) throw new Error("Malformed archive.");
  }
  if (!names.length) throw new Error("Malformed archive.");
  return names;
}

function assertZipLayout(data: Uint8Array) {
  zipEntryNames(data);
}

function unzipEntries(data: Uint8Array) {
  return new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(data, (error, result) => {
      if (error || !result) reject(error ?? new Error("Could not read the backup."));
      else resolve(result);
    });
  });
}

export async function readBackupPayload(data: Uint8Array) {
  if (data.byteLength > MAX_COMPRESSED) throw new Error("That backup is too large.");
  zipEntryNames(data);
  const files = await unzipEntries(data);
  let inflated = 0;
  for (const entry of Object.values(files)) {
    inflated += entry.byteLength;
    if (inflated > MAX_INFLATED) throw new Error("That backup is too large.");
  }
  const manifestText = files["manifest.json"] ? new TextDecoder().decode(files["manifest.json"]) : "";
  const libraryText = files["library.json"] ? new TextDecoder().decode(files["library.json"]) : "";
  if (!manifestText || !libraryText) throw new Error("That file is not a backup of this table.");
  const manifest = JSON.parse(manifestText) as {
    kind?: string;
    version?: number;
    purpose?: string;
    createdAt?: string;
    id?: string;
    catalogVersion?: string;
    journalScope?: JournalScope;
    decks?: unknown[];
  };
  if (manifest.kind !== "solace-archive") throw new Error("That file is not a backup of this table.");
  const library = JSON.parse(libraryText) as Record<string, unknown>;
  scopeOf(manifest, library);
  return { manifest, library, legacy: manifest.version !== 2 && manifest.version !== 3 };
}

function asRecords(value: unknown, parse: (item: unknown) => JournalRecord | null, label: string) {
  if (!Array.isArray(value)) throw new Error(`Invalid ${label} records`);
  const records: JournalRecord[] = [];
  for (const item of value) {
    const parsed = parse(item);
    if (!parsed) throw new Error(`A ${label} record could not be read.`);
    records.push(parsed);
  }
  return records;
}

export function incomingJournals(library: Record<string, unknown>) {
  const incoming: Partial<Record<JournalCategory, JournalRecord[]>> = {};
  if (Object.prototype.hasOwnProperty.call(library, "readings")) {
    incoming.readings = asRecords(library.readings, (item) => readingFromBackup(item) as JournalRecord | null, "card");
  }
  if (Object.prototype.hasOwnProperty.call(library, "dreams")) {
    incoming.dreams = asRecords(library.dreams, (item) => dreamFromBackup(item) as JournalRecord | null, "dream");
  }
  if (Object.prototype.hasOwnProperty.call(library, "rituals")) {
    incoming.rituals = asRecords(library.rituals, (item) => ritualFromBackup(item) as JournalRecord | null, "ritual");
  }
  if (Object.prototype.hasOwnProperty.call(library, "conversations")) {
    incoming.conversations = asRecords(
      library.conversations,
      (item) => conversationFromBackup(item, { turnLimit: MAX_TURN, strict: true }) as JournalRecord | null,
      "conversation",
    );
  }
  if (Object.prototype.hasOwnProperty.call(library, "personal")) {
    incoming.personal = asRecords(library.personal, (item) => personalFromBackup(item) as JournalRecord | null, "personal");
  }
  return incoming;
}

export function currentJournals(): Record<JournalCategory, JournalRecord[]> {
  const state = useJournal.getState();
  return {
    readings: (state.readings ?? []) as JournalRecord[],
    dreams: (state.dreams ?? []) as JournalRecord[],
    rituals: (state.rituals ?? []) as JournalRecord[],
    conversations: (state.conversations ?? []) as JournalRecord[],
    personal: (state.personal ?? []) as JournalRecord[],
  };
}

export function planJournalRestore({
  library,
  manifest,
  selected,
  replace,
}: {
  library: Record<string, unknown>;
  manifest: { version?: number; journalScope?: Partial<Record<JournalCategory, string>> | null };
  selected: JournalCategory[];
  replace: JournalCategory[];
}): RestorePlans {
  return planRestore({
    current: currentJournals(),
    incoming: incomingJournals(library),
    manifest,
    selected,
    replace,
  });
}

export function commitJournalPlan(
  plans: RestorePlans,
  choices: Partial<Record<JournalCategory, Record<string, ConflictChoice>>>,
  labels: unknown,
  meta?: { personalTitle?: unknown; personalNamed?: unknown },
) {
  const patch: Partial<Record<JournalCategory, JournalRecord[]>> = {};
  for (const key of categories) {
    const plan = plans[key];
    if (plan.mode === "preserve") continue;
    patch[key] = plan.mode === "merge" ? resolveMerge(plan, choices[key] ?? {}) : plan.records;
  }
  const nextLabels = Array.isArray(labels) ? labels.map(labelFromBackup).filter((item): item is JournalLabel => item != null) : [];
  const state = useJournal.getState();
  const seen = new Set((state.labels ?? []).map((label) => label.id));
  const mergedLabels = [...(state.labels ?? [])];
  for (const label of nextLabels) if (!seen.has(label.id)) mergedLabels.push(label);
  const title = plans.personal?.mode !== "preserve" && typeof meta?.personalTitle === "string" ? meta.personalTitle.trim() : "";
  useJournal.setState({
    ...(patch.readings ? { readings: patch.readings as Reading[] } : {}),
    ...(patch.dreams ? { dreams: patch.dreams as Dream[] } : {}),
    ...(patch.rituals ? { rituals: patch.rituals as Ritual[] } : {}),
    ...(patch.conversations ? { conversations: patch.conversations as Conversation[] } : {}),
    ...(patch.personal ? { personal: patch.personal as PersonalEntry[] } : {}),
    ...(title ? { personalTitle: cleanPersonalTitle(title), personalNamed: true } : {}),
    ...(plans.personal?.mode !== "preserve" && meta?.personalNamed === true ? { personalNamed: true } : {}),
    labels: mergedLabels,
  });
}
