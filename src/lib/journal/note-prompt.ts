import type { NoteConflict } from "@/lib/journal/spread-notes";

export type NoteDecision = { order: string; text: string };

type Pending = { conflicts: NoteConflict[]; resolve: (value: NoteDecision[] | null) => void };

let pending: Pending | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function noteConflictOpen() {
  return pending?.conflicts ?? null;
}

export function subscribeNoteConflict(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function requestNoteConflict(conflicts: NoteConflict[]): Promise<NoteDecision[] | null> {
  if (pending) pending.resolve(null);
  return new Promise((resolve) => {
    pending = { conflicts, resolve };
    emit();
  });
}

export function finishNoteConflict(value: NoteDecision[] | null) {
  const current = pending;
  pending = null;
  emit();
  current?.resolve(value);
}
