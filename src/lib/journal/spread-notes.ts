export type NoteMap = Record<string, string>;

export type NoteConflict = { order: string; table: string; journal: string };

export function noteMap(value: NoteMap | undefined | null): NoteMap {
  const next: NoteMap = {};
  for (const [key, note] of Object.entries(value ?? {})) {
    const text = note.trim();
    if (text) next[String(key)] = text;
  }
  return next;
}

function same(left: NoteMap, right: NoteMap) {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) if ((left[key] ?? "") !== (right[key] ?? "")) return false;
  return true;
}

export function reconcileSpreadNotes(
  baseIn: NoteMap | null,
  tableIn: NoteMap,
  journalIn: NoteMap,
): { kind: "same"; notes: NoteMap } | { kind: "write"; notes: NoteMap } | { kind: "conflict"; notes: NoteMap; conflicts: NoteConflict[] } {
  const table = noteMap(tableIn);
  const journal = noteMap(journalIn);
  const base = baseIn ? noteMap(baseIn) : null;
  if (!base) {
    if (same(table, journal)) return { kind: "same", notes: journal };
    const keys = [...new Set([...Object.keys(table), ...Object.keys(journal)])].sort((a, b) => Number(a) - Number(b));
    const notes: NoteMap = {};
    const conflicts: NoteConflict[] = [];
    for (const key of keys) {
      if ((table[key] ?? "") === (journal[key] ?? "")) {
        if (table[key]) notes[key] = table[key];
      } else conflicts.push({ order: key, table: table[key] ?? "", journal: journal[key] ?? "" });
    }
    return { kind: "conflict", notes, conflicts };
  }
  const keys = [...new Set([...Object.keys(base), ...Object.keys(table), ...Object.keys(journal)])].sort((a, b) => Number(a) - Number(b));
  const notes: NoteMap = {};
  const conflicts: NoteConflict[] = [];
  let changed = false;
  for (const key of keys) {
    const prior = base[key] ?? "";
    const tableNote = table[key] ?? "";
    const journalNote = journal[key] ?? "";
    if (tableNote === journalNote) {
      if (tableNote) notes[key] = tableNote;
      if (tableNote !== prior) changed = true;
      continue;
    }
    if (tableNote === prior) {
      if (journalNote) notes[key] = journalNote;
      changed = true;
      continue;
    }
    if (journalNote === prior) {
      if (tableNote) notes[key] = tableNote;
      changed = true;
      continue;
    }
    conflicts.push({ order: key, table: tableNote, journal: journalNote });
  }
  if (conflicts.length) return { kind: "conflict", notes, conflicts };
  if (!changed && same(notes, journal)) return { kind: "same", notes };
  return { kind: "write", notes };
}

const BASE_KEY = "velomere-spread-note-base";

function readAll(): Record<string, NoteMap> {
  if (typeof window === "undefined") return {};
  try {
    const parsed = JSON.parse(window.localStorage.getItem(BASE_KEY) || "{}") as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, NoteMap>;
  } catch {
    return {};
  }
}

export function readNoteBase(sessionId: string): NoteMap | null {
  const stored = readAll()[sessionId];
  if (!stored || typeof stored !== "object") return null;
  return noteMap(stored);
}

export function writeNoteBase(sessionId: string, notes: NoteMap) {
  if (typeof window === "undefined") return;
  const all = readAll();
  all[sessionId] = noteMap(notes);
  window.localStorage.setItem(BASE_KEY, JSON.stringify(all));
}
