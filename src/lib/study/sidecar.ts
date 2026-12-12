import { strToU8 } from "fflate";
import { safeSourceUrl, type Evidence, type Field, type Origin, FIELDS } from "./study-core.ts";

export type NoteField = { value: string; origin: Origin; sourceUrl?: string };
export type StudyNoteCard = { artworkKey: string; fields: Partial<Record<Field, NoteField>>; sources: Evidence[] };
export type StudyNote = { cards: StudyNoteCard[] };

const origins = new Set<Origin>(["observed", "source-supported", "interpreted", "uncertain"]);

/** Optional export notes. They do not enable AI and they are not canonical meanings. */
export function studySidecarBytes(note: StudyNote): Uint8Array {
  const body = {
    kind: "solace-study-notes",
    version: 1,
    ai: false,
    canonical: false,
    cards: note.cards.slice(0, 200).map((card) => ({
      artworkKey: card.artworkKey.slice(0, 80),
      fields: card.fields,
      sources: card.sources.slice(0, 8),
    })),
  };
  return strToU8(JSON.stringify(body));
}

export function readStudyNote(raw: string | null | undefined): StudyNote | null {
  if (!raw || raw.length > 200_000) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  if (record.kind !== "solace-study-notes") return null;
  if (!Array.isArray(record.cards)) return null;
  const cards: StudyNoteCard[] = [];
  for (const item of record.cards.slice(0, 200)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const artworkKey = typeof row.artworkKey === "string" ? row.artworkKey.trim().slice(0, 80) : "";
    if (!artworkKey) continue;
    const fields: StudyNoteCard["fields"] = {};
    const bag = row.fields;
    if (bag && typeof bag === "object" && !Array.isArray(bag)) {
      for (const field of FIELDS) {
        const entry = (bag as Record<string, unknown>)[field];
        if (!entry || typeof entry !== "object") continue;
        const value = typeof (entry as { value?: unknown }).value === "string" ? (entry as { value: string }).value.trim() : "";
        const origin = (entry as { origin?: unknown }).origin;
        if (!value || value.length > 4000 || !origins.has(origin as Origin)) continue;
        const sourceUrl = safeSourceUrl((entry as { sourceUrl?: unknown }).sourceUrl) ?? undefined;
        if (origin === "source-supported" && !sourceUrl) continue;
        if (field === "learnUrl" && safeSourceUrl(value) !== sourceUrl) continue;
        if ((field === "name" || field === "suit" || field === "rank") && origin === "interpreted") continue;
        fields[field] = { value, origin: origin as Origin, ...(sourceUrl ? { sourceUrl } : {}) };
      }
    }
    const sources: Evidence[] = [];
    if (Array.isArray(row.sources)) {
      for (const source of row.sources.slice(0, 8)) {
        if (!source || typeof source !== "object") continue;
        const url = safeSourceUrl((source as { url?: unknown }).url);
        const title = typeof (source as { title?: unknown }).title === "string" ? (source as { title: string }).title.slice(0, 200) : "";
        const scope = (source as { scope?: unknown }).scope === "exact-deck" ? "exact-deck" : "general";
        if (url && title) sources.push({ url, title, scope });
      }
    }
    cards.push({ artworkKey, fields, sources });
  }
  return { cards };
}

/** Keep a note only when it describes text the card already has. Never overwrite, never enable AI. */
export function matchingNotes(note: StudyNote, cards: readonly { id: string; artworkKey: string; values: Record<Field, string> }[]) {
  const used = new Set<string>();
  const matched: { id: string; artworkKey: string; fields: StudyNoteCard["fields"]; sources: Evidence[] }[] = [];
  for (const card of cards) {
    if (used.has(card.id)) continue;
    const claim = note.cards.find((item) => item.artworkKey === card.artworkKey);
    if (!claim) continue;
    const fields: StudyNoteCard["fields"] = {};
    for (const field of FIELDS) {
      const entry = claim.fields[field];
      if (!entry) continue;
      if (card.values[field].trim() !== entry.value.trim()) continue;
      if (entry.origin === "source-supported" && !claim.sources.some((source) => source.url === entry.sourceUrl)) continue;
      fields[field] = entry;
    }
    if (!Object.keys(fields).length) continue;
    used.add(card.id);
    matched.push({ id: card.id, artworkKey: card.artworkKey, fields, sources: claim.sources });
  }
  return matched;
}
