export type ObservationInput = {
  ai: boolean;
  reading: boolean;
  observations: boolean;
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
  if (!input.ai || !input.reading || !input.observations) return { dispatch: false };
  if (!input.foreground || input.quiet || input.busy || input.hearing || input.speaking || input.dragging || input.modal || input.composing) {
    return { dispatch: false };
  }
  if (input.budgetLeft <= 0 || input.seen || input.evidenceIds.length === 0) return { dispatch: false };
  return { dispatch: true };
}
