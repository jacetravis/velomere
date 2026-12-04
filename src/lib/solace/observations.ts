export type ObservationInput = {
  ai: boolean;
  reading: boolean;
  observations: boolean;
  lookup: boolean;
  foreground: boolean;
  quiet: boolean;
  busy: boolean;
  hearing: boolean;
  speaking: boolean;
  dragging: boolean;
  modal: boolean;
  composing: boolean;
  budgetLeft: number;
  seen: boolean;
  evidenceIds: string[];
};

/** Silence unless every hard gate is open. This does not call a model. */
export function observationEligible(input: ObservationInput): { dispatch: false } | { dispatch: true } {
  if (!input.ai || !input.reading || !input.observations || !input.lookup) return { dispatch: false };
  if (!input.foreground || input.quiet || input.busy || input.hearing || input.speaking || input.dragging || input.modal || input.composing) {
    return { dispatch: false };
  }
  if (input.budgetLeft <= 0 || input.seen || input.evidenceIds.length === 0) return { dispatch: false };
  return { dispatch: true };
}

export const OBSERVATION_GAP_MS = 90_000;

export type ObservationMemory = {
  readingId: string | null;
  evidenceKey: string | null;
  at: number;
  used: boolean;
  dismissedKey: string | null;
};

export const EMPTY_OBSERVATION: ObservationMemory = {
  readingId: null,
  evidenceKey: null,
  at: 0,
  used: false,
  dismissedKey: null,
};

export function localObservation(faces: { name: string; keywords?: string; deckKey: string; cardKey: string }[]) {
  const prepared = faces
    .map((face) => ({
      ...face,
      phrases: (face.keywords ?? "")
        .split(/[,;/|]/)
        .map((part) => part.trim())
        .filter((part) => part.split(/\s+/).length >= 2 && part.length >= 8),
    }))
    .filter((face) => face.phrases.length);
  for (let index = 0; index < prepared.length; index += 1) {
    for (let next = index + 1; next < prepared.length; next += 1) {
      const shared = prepared[index]!.phrases.find((phrase) => prepared[next]!.phrases.some((other) => other.toLowerCase() === phrase.toLowerCase()));
      if (!shared) continue;
      const key = [prepared[index]!.deckKey, prepared[index]!.cardKey, prepared[next]!.deckKey, prepared[next]!.cardKey, shared.toLowerCase()].join("|");
      return {
        key,
        text: `${prepared[index]!.name} and ${prepared[next]!.name} share “${shared}”. A local parallel, not a message sent to Solace.`,
      };
    }
  }
  return null;
}

/** One quiet note per reading. Showing it does not dispatch, speak, or write the thread. */
export function decideObservation(input: {
  gates: ObservationInput;
  readingId: string;
  evidenceKey: string;
  text: string;
  now: number;
  state: ObservationMemory;
}): { show: string | null; state: ObservationMemory } {
  const switched = input.state.readingId !== input.readingId;
  const next: ObservationMemory = switched
    ? { ...EMPTY_OBSERVATION, readingId: input.readingId, at: input.state.at }
    : input.state;
  if (!input.evidenceKey || next.dismissedKey === input.evidenceKey) return { show: null, state: next };
  const gate = observationEligible({ ...input.gates, seen: false, evidenceIds: [input.evidenceKey] });
  if (!gate.dispatch) return { show: null, state: next };
  if (next.used && next.evidenceKey === input.evidenceKey) return { show: input.text, state: next };
  if (next.used) return { show: null, state: next };
  if (next.at && input.now - next.at < OBSERVATION_GAP_MS) return { show: null, state: next };
  return { show: input.text, state: { ...next, evidenceKey: input.evidenceKey, at: input.now, used: true } };
}

export function dismissObservation(state: ObservationMemory, evidenceKey: string): ObservationMemory {
  return { ...state, used: true, dismissedKey: evidenceKey, evidenceKey };
}

let memory: ObservationMemory = { ...EMPTY_OBSERVATION };

export function readObservationMemory(): ObservationMemory {
  return { ...memory };
}

export function writeObservationMemory(state: ObservationMemory) {
  memory = { ...state };
}

export function resetObservationMemory() {
  memory = { ...EMPTY_OBSERVATION };
}
