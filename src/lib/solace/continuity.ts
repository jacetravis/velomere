import { preferLiveSeat, type Seat, type SeatTurn } from "@/lib/solace/seat";

export { preferLiveSeat };

export type DispatchIdentity = {
  accountId: string | null;
  generation: number;
  conversationId: string;
  revision: number;
  op: number;
  permitted: boolean;
};

export type DockSpan = "compact" | "conversation" | "voice";

export function resolveAccountThread(input: {
  accountId: string;
  stored: Seat | null;
  legacyOwner: string | null;
  legacy: Seat | null;
  empty: Seat;
}): { seat: Seat; source: "stored" | "legacy" | "empty"; legacyOffer: boolean } {
  const ownedLegacy = input.legacy && input.legacyOwner === input.accountId ? input.legacy : null;
  const unowned = Boolean(input.legacy && input.legacy.messages.length > 0 && !input.legacyOwner);
  if (input.stored && ownedLegacy) {
    const legacyWins = preferLiveSeat(ownedLegacy, input.stored);
    return { seat: legacyWins ? ownedLegacy : input.stored, source: legacyWins ? "legacy" : "stored", legacyOffer: false };
  }
  if (input.stored) return { seat: input.stored, source: "stored", legacyOffer: unowned };
  if (ownedLegacy) return { seat: ownedLegacy, source: "legacy", legacyOffer: false };
  return { seat: input.empty, source: "empty", legacyOffer: unowned };
}

export function linkJournal<T extends { conversationId?: string; journalId: string | null; revision?: number }>(record: T, journalId: string | null): T {
  return { ...record, journalId, revision: (record.revision ?? 0) + 1 };
}

export function replacedIdentity(previousId: string | undefined, nextId: string) {
  return Boolean(previousId) && previousId !== nextId;
}

export function sameDispatch(bound: DispatchIdentity, live: DispatchIdentity) {
  return (
    bound.permitted &&
    live.permitted &&
    Boolean(bound.accountId) &&
    bound.accountId === live.accountId &&
    bound.generation === live.generation &&
    bound.conversationId === live.conversationId &&
    bound.revision === live.revision &&
    bound.op === live.op
  );
}

export function rejectForeignAccount(expected: string | null | undefined, actual: string | null | undefined) {
  if (!expected) return false;
  return !actual || expected !== actual;
}

export async function runGuardedDispatch(input: {
  bound: DispatchIdentity;
  live: () => DispatchIdentity;
  prepare: () => Promise<void>;
  dispatch: () => Promise<void>;
}): Promise<"sent" | "aborted"> {
  if (!sameDispatch(input.bound, input.live())) return "aborted";
  await input.prepare();
  if (!sameDispatch(input.bound, input.live())) return "aborted";
  await input.dispatch();
  if (!sameDispatch(input.bound, input.live())) return "aborted";
  return "sent";
}

export function recoverFailedDraft(draft: string, failedText: string) {
  return draft.trim() ? draft : failedText;
}

export function prepareOutgoing(messages: SeatTurn[], note: string, mint: () => string): { messages: SeatTurn[]; turnId: string; added: boolean } {
  const last = messages[messages.length - 1];
  if (last?.role === "user" && last.state === "interrupted" && last.content === note) {
    return {
      messages: messages.map((turn, index) => (index === messages.length - 1 ? { ...turn, state: undefined } : turn)),
      turnId: last.id,
      added: false,
    };
  }
  const turnId = mint();
  return { messages: [...messages, { id: turnId, role: "user", content: note }], turnId, added: true };
}

export function markInterrupted(messages: SeatTurn[], turnId: string): SeatTurn[] {
  return messages.map((turn) => (turn.id === turnId ? { ...turn, state: "interrupted" as const } : turn));
}

export function dockSpanHeight(span: DockSpan, visibleHeight: number) {
  if (span === "voice") return Math.min(148, Math.max(96, Math.round(visibleHeight * 0.2)));
  const fraction = span === "compact" ? 0.32 : 0.58;
  const height = Math.round(Math.max(0, visibleHeight) * fraction);
  const min = span === "compact" ? 168 : 240;
  const cap = span === "compact" ? 0.36 : 0.65;
  return Math.min(Math.max(height, Math.min(min, visibleHeight)), Math.round(Math.max(0, visibleHeight) * cap));
}

export function initialDockSpan(saved: string | null, viewport: number): DockSpan {
  if (saved === "voice") return "voice";
  if (viewport < 520) return "compact";
  return saved === "conversation" ? "conversation" : "compact";
}

export function shouldFollowTranscript(distanceFromBottom: number) {
  return distanceFromBottom <= 80;
}

export function safeReturnPath(path: string | null | undefined) {
  if (!path || !path.startsWith("/") || path.startsWith("//") || path.includes("://") || path.includes("\\")) return null;
  return path;
}

export function persistRecord(write: (value: string) => void, value: string): { ok: true } | { ok: false; reason: string } {
  try {
    write(value);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "The conversation could not be stored on this device." };
  }
}
