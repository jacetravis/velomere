/**
 * Clear reading is the live table only.
 * A reset names one existing scope and does not run until confirmReset.
 */

export const CLEAR_READING = {
  label: "Clear reading",
  tableNote: "Gathers the cards back onto the deck. When cards were out, one wash follows. Saved readings, journals, decks, art, and settings stay.",
  spreadNote: "Returns the cards to the deck. A saved journal entry stays.",
} as const;

export type ResetKind = "tutorial-progress" | "encounter-sitting" | "spread-overlay" | "custom-spread";

export type ResetScope = {
  kind: ResetKind;
  title: string;
  body: string;
  confirm: string;
};

const SCOPES: Record<ResetKind, ResetScope> = {
  "tutorial-progress": {
    kind: "tutorial-progress",
    title: "Reset the guides?",
    body: "Forgets the welcome and which guides you finished. Decks, journals, readings, art, and settings stay.",
    confirm: "Reset guides",
  },
  "encounter-sitting": {
    kind: "encounter-sitting",
    title: "Reset this sitting?",
    body: "Clears this sitting and starts its deck again. Cards already committed stay. Saved readings, journals, and other decks stay.",
    confirm: "Reset sitting",
  },
  "spread-overlay": {
    kind: "spread-overlay",
    title: "Reset this spread?",
    body: "Drops your edits to this standard spread. The original positions come back. Saved readings stay.",
    confirm: "Reset",
  },
  "custom-spread": {
    kind: "custom-spread",
    title: "Delete this spread?",
    body: "Removes this custom spread. Saved readings stay.",
    confirm: "Delete",
  },
};

export function resetScope(kind: ResetKind): ResetScope {
  return SCOPES[kind];
}

export type ResetGate = { pending: ResetKind | null; busy: boolean };

export function idleResetGate(): ResetGate {
  return { pending: null, busy: false };
}

/** Opens a confirmation. It does not mutate. A second ask while one is open does nothing. */
export function askReset(gate: ResetGate, kind: ResetKind): boolean {
  if (gate.busy || gate.pending != null) return false;
  gate.pending = kind;
  return true;
}

/** Cancel, Escape, or the dialog closing. Does not mutate. */
export function dismissReset(gate: ResetGate) {
  if (gate.busy) return;
  gate.pending = null;
}

/** One confirm runs once. A second call in the same confirmation returns null. */
export function confirmReset(gate: ResetGate): ResetKind | null {
  if (gate.busy || gate.pending == null) return null;
  const kind = gate.pending;
  gate.pending = null;
  gate.busy = true;
  return kind;
}

export function finishReset(gate: ResetGate) {
  gate.busy = false;
  gate.pending = null;
}

export type ReadingFixture = {
  readings: string[];
  journals: string[];
  decks: string[];
  art: string[];
  prefs: string;
  consent: string;
  guides: { welcome: string; done: string[] };
  sitting: string | null;
  spreadOverlay: string | null;
  customSpread: string | null;
};

/** The confirmed scope only. Clear reading is not a kind here. */
export function applyReset(kind: ResetKind, fixture: ReadingFixture): ReadingFixture {
  const next: ReadingFixture = {
    ...fixture,
    readings: [...fixture.readings],
    journals: [...fixture.journals],
    decks: [...fixture.decks],
    art: [...fixture.art],
    guides: { welcome: fixture.guides.welcome, done: [...fixture.guides.done] },
  };
  if (kind === "tutorial-progress") next.guides = { welcome: "pending", done: [] };
  else if (kind === "encounter-sitting") next.sitting = null;
  else if (kind === "spread-overlay") next.spreadOverlay = null;
  else next.customSpread = null;
  return next;
}
