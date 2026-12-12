import { safeSourceUrl, FIELDS, type Evidence, type Field, type Origin } from "./study-core.ts";

export type Checkpoint = "examined" | "partial" | "unresolved" | "failed";
export type StoredField = { value: string; origin: Origin; sourceUrl?: string };
export type StoredRecord = {
  artworkKey: string;
  placeholderFields: Field[];
  fields: Partial<Record<Field, StoredField>>;
  sources: Evidence[];
  manual: Field[];
  canonical: false;
  checkpoint?: Checkpoint;
};

const origins = new Set<Origin>(["observed", "source-supported", "interpreted", "uncertain"]);
const checkpoints = new Set<Checkpoint>(["examined", "partial", "unresolved", "failed"]);
const done = new Set<Checkpoint>(["examined", "partial", "unresolved"]);

function fieldBag(raw: unknown): Partial<Record<Field, StoredField>> {
  const fields: Partial<Record<Field, StoredField>> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return fields;
  for (const field of FIELDS) {
    const entry = (raw as Record<string, unknown>)[field];
    if (!entry || typeof entry !== "object") continue;
    const value = typeof (entry as { value?: unknown }).value === "string" ? (entry as { value: string }).value.trim() : "";
    const origin = (entry as { origin?: unknown }).origin;
    if (!value || value.length > 4000 || !origins.has(origin as Origin)) continue;
    if ((field === "name" || field === "suit" || field === "rank") && origin === "interpreted") continue;
    const sourceUrl = safeSourceUrl((entry as { sourceUrl?: unknown }).sourceUrl) ?? undefined;
    if (origin === "source-supported" && !sourceUrl) continue;
    if (field === "learnUrl" && sourceUrl !== safeSourceUrl(value)) continue;
    fields[field] = { value: value.slice(0, 4000), origin: origin as Origin, ...(sourceUrl ? { sourceUrl } : {}) };
  }
  return fields;
}

function sourceBag(raw: unknown): Evidence[] {
  if (!Array.isArray(raw)) return [];
  const sources: Evidence[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const url = safeSourceUrl((item as { url?: unknown }).url);
    const title = typeof (item as { title?: unknown }).title === "string" ? (item as { title: string }).title.trim().slice(0, 200) : "";
    if (!url || !title) continue;
    const scope = (item as { scope?: unknown }).scope === "exact-deck" ? "exact-deck" : "general";
    if (sources.some((source) => source.url === url)) continue;
    sources.push({ url, title, scope });
    if (sources.length >= 8) break;
  }
  return sources;
}

/** A note is never canonical, even when a source URL is present. */
export function cleanStudyRecord(value: unknown): StoredRecord | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const artworkKey = typeof raw.artworkKey === "string" ? raw.artworkKey.trim().slice(0, 80) : "";
  if (!artworkKey) return null;
  const placeholderFields = Array.isArray(raw.placeholderFields)
    ? raw.placeholderFields.filter((field): field is Field => FIELDS.includes(field as Field)).slice(0, 7)
    : [];
  const manual = Array.isArray(raw.manual)
    ? raw.manual.filter((field): field is Field => FIELDS.includes(field as Field))
    : [];
  const sources = sourceBag(raw.sources);
  const fields = fieldBag(raw.fields);
  for (const field of FIELDS) {
    const entry = fields[field];
    if (entry?.sourceUrl && !sources.some((source) => source.url === entry.sourceUrl)) delete fields[field];
    if (entry?.origin === "source-supported" && !entry.sourceUrl) delete fields[field];
  }
  const checkpoint = checkpoints.has(raw.checkpoint as Checkpoint) ? raw.checkpoint as Checkpoint : undefined;
  return {
    artworkKey,
    placeholderFields,
    fields,
    sources,
    manual,
    canonical: false,
    ...(checkpoint ? { checkpoint } : {}),
  };
}

export function mergeStudyRecords(previous: StoredRecord | null, next: StoredRecord): StoredRecord {
  if (!previous || previous.artworkKey !== next.artworkKey) {
    const fields = { ...next.fields };
    for (const field of next.manual) delete fields[field];
    return { ...next, fields, canonical: false };
  }
  const fields: StoredRecord["fields"] = { ...previous.fields };
  for (const field of next.manual) delete fields[field];
  Object.assign(fields, next.fields);
  for (const field of next.manual) delete fields[field];
  const sources = sourceBag([...previous.sources, ...next.sources]);
  const placeholderFields = [...new Set([...previous.placeholderFields, ...next.placeholderFields])].slice(0, 7);
  const manual = [...new Set([...previous.manual, ...next.manual])];
  const checkpoint = next.checkpoint ?? previous.checkpoint;
  return {
    artworkKey: next.artworkKey,
    placeholderFields,
    fields,
    sources,
    manual,
    canonical: false,
    ...(checkpoint ? { checkpoint } : {}),
  };
}

/** Drop provenance whose text or picture no longer matches the card. */
export function reconcileStudyRecord(
  record: StoredRecord,
  card: { artworkKey: string; values: Partial<Record<Field, string>> },
): StoredRecord {
  if (record.artworkKey !== card.artworkKey) {
    return { ...record, artworkKey: card.artworkKey, fields: {}, sources: [], placeholderFields: [], checkpoint: undefined };
  }
  const fields: StoredRecord["fields"] = {};
  for (const field of FIELDS) {
    const entry = record.fields[field];
    if (!entry) continue;
    if ((card.values[field] ?? "").trim() !== entry.value.trim()) continue;
    fields[field] = entry;
  }
  const used = new Set(Object.values(fields).map((entry) => entry?.sourceUrl).filter(Boolean));
  return {
    ...record,
    fields,
    sources: record.sources.filter((source) => used.has(source.url)),
  };
}

const fillers = new Set(["", "meaning not yet assigned", "meaning not yet assigned."]);

/** A completion counts only while its saved result is still on the card. */
export function completionHolds(
  record: StoredRecord,
  card: { artworkKey: string; values?: Partial<Record<Field, string>> },
): boolean {
  if (!record.checkpoint || !done.has(record.checkpoint)) return false;
  if (record.artworkKey !== card.artworkKey) return false;
  if (!card.values) return true;
  for (const field of FIELDS) {
    const entry = record.fields[field];
    if (!entry) continue;
    if ((card.values[field] ?? "").trim() !== entry.value.trim()) return false;
  }
  return true;
}

/** Put a saved analysis back onto a card that still has the unfinished text. */
export function recoverableDraft(
  record: StoredRecord,
  values: Partial<Record<Field, string>>,
): Partial<Record<Field, string>> {
  const patch: Partial<Record<Field, string>> = {};
  if (!record.checkpoint || record.checkpoint === "failed") return patch;
  for (const field of FIELDS) {
    const entry = record.fields[field];
    if (!entry) continue;
    const current = (values[field] ?? "").trim();
    if (current === entry.value.trim()) continue;
    const unfinished = fillers.has(current.toLowerCase()) || (field === "name" && /^card\s+\d{3,}$/i.test(current));
    if (!unfinished) continue;
    patch[field] = entry.value;
  }
  return patch;
}

export function completedCardIds(
  notes: readonly { cardId: number; record: string }[],
  cards: readonly { id: number; artworkKey: string; values?: Partial<Record<Field, string>> }[],
): string[] {
  const byId = new Map(cards.map((card) => [card.id, card]));
  const ids: string[] = [];
  for (const note of notes) {
    const card = byId.get(note.cardId);
    if (!card) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(note.record);
    } catch {
      continue;
    }
    const record = cleanStudyRecord(parsed);
    if (!record || !completionHolds(record, card)) continue;
    ids.push(String(note.cardId));
  }
  return ids;
}

export function recordFromStudy(input: {
  artworkKey: string;
  changes: readonly { field: Field; after: string; origin: Origin; sourceUrl?: string }[];
  sources: readonly Evidence[];
  manual: readonly Field[];
  placeholderFields: readonly Field[];
  checkpoint: Checkpoint;
}): StoredRecord {
  const fields: StoredRecord["fields"] = {};
  for (const change of input.changes) {
    fields[change.field] = {
      value: change.after,
      origin: change.origin,
      ...(change.sourceUrl ? { sourceUrl: change.sourceUrl } : {}),
    };
  }
  return cleanStudyRecord({
    artworkKey: input.artworkKey,
    placeholderFields: [...input.placeholderFields],
    fields,
    sources: input.sources,
    manual: [...input.manual],
    canonical: false,
    checkpoint: input.checkpoint,
  }) ?? {
    artworkKey: input.artworkKey,
    placeholderFields: [],
    fields: {},
    sources: [],
    manual: [],
    canonical: false,
    checkpoint: input.checkpoint,
  };
}
