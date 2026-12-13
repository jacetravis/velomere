import { studyCards, type Outcome, type Scope } from "./study-runner.ts";
import { studyCard } from "./server.ts";
import type { Card, Evidence } from "./study-core.ts";

export type StudyMode = "vision" | "vision-and-web";

export type StudyProgress = {
  stage: string;
  examined: number;
  total: number;
  filled: number;
  unresolved: number;
  failed: number;
  limitation: string | null;
  provider: string;
  simulated: false;
};

type Analyze = {
  raw: { cardId: string; artworkKey: string; candidates: unknown[] };
  sources: Evidence[];
  limitation: string | null;
  provider: string;
  simulated: false;
  deckNote: string;
  stopped: boolean;
  failed?: boolean;
};

export async function runStudy(options: {
  cards: readonly Card[];
  scope: Scope;
  mode: StudyMode;
  signal: AbortSignal;
  deckId: number;
  expectedAccount: string;
  current: (id: string) => Card | null;
  apply: (scope: Scope, expected: Card, next: Card, changes: Outcome["changes"]) => boolean;
  completed?: ReadonlySet<string>;
  useReferences?: boolean;
  onProgress: (progress: StudyProgress) => void;
  onOutcome: (outcome: Outcome, sources: Evidence[]) => void;
}) {
  let allowed = true;
  let limitation: string | null = null;
  let provider = "none";
  const tally = { examined: 0, filled: 0, unresolved: 0, failed: 0 };
  const sourcesByCard = new Map<string, Evidence[]>();
  const total = options.cards.filter((card) => card.hasArtwork && !options.completed?.has(card.id)).length;
  const report = (stage: string) => {
    options.onProgress({
      stage,
      examined: tally.examined,
      total,
      filled: tally.filled,
      unresolved: tally.unresolved,
      failed: tally.failed,
      limitation,
      provider,
      simulated: false,
    });
  };
  report(options.mode === "vision-and-web" ? "Finding sources" : "Examining artwork");
  const result = await studyCards(options.cards, options.scope, {
    authorized: async () => allowed && !options.signal.aborted,
    current: options.current,
    analyze: async (card, _scope, signal) => {
      if (signal.aborted) throw new Error("cancelled");
      report(options.mode === "vision-and-web" ? "Finding sources" : "Examining artwork");
      const answer = await studyCard({
        data: {
          deckId: options.deckId,
          cardId: Number(card.id),
          jobId: options.scope.jobId,
          mode: options.mode,
          expectedAccount: options.expectedAccount,
          artworkKey: card.artworkKey,
          useReferences: options.useReferences === true,
        },
      }) as Analyze;
      if (answer.limitation) limitation = answer.limitation;
      if (answer.provider && answer.provider !== "none") provider = answer.provider;
      if (answer.stopped) {
        allowed = false;
        throw new Error("provider-stopped");
      }
      if (answer.failed) throw new Error("analysis-failed");
      sourcesByCard.set(card.id, answer.sources ?? []);
      report("Preparing notes");
      return { raw: answer.raw, sources: answer.sources ?? [] };
    },
    apply: (scope, expected, next, changes) => {
      report("Applying drafts");
      return options.apply(scope, expected, next, changes);
    },
    checkpoint: (outcome) => {
      tally.examined += 1;
      if (outcome.status === "failed") tally.failed += 1;
      else if (outcome.changes.length) tally.filled += 1;
      else tally.unresolved += 1;
      options.onOutcome(outcome, sourcesByCard.get(outcome.cardId) ?? []);
      report(options.mode === "vision-and-web" ? "Finding sources" : "Examining artwork");
    },
  }, options.signal, { completed: options.completed, timeoutMs: 45_000 });
  return { ...result, limitation, provider, simulated: false as const, tally, sourcesByCard };
}

export function studySummary(input: { interrupted: boolean; tally: { filled: number; unresolved: number; failed: number }; limitation: string | null }) {
  const attention = input.tally.unresolved + input.tally.failed;
  if (input.interrupted) {
    const extra = input.limitation ? ` ${input.limitation}` : "";
    return `Study stopped.${input.tally.filled ? ` ${input.tally.filled} cards have draft notes.` : ""} The deck is still here.${extra}`;
  }
  if (input.tally.filled && attention) return "Study complete. I've filled what I could. Some cards still need your attention.";
  if (input.tally.filled) return "Study complete. I've filled what I could.";
  return input.limitation || "Study complete. I couldn't fill these cards. They're still yours to finish.";
}
