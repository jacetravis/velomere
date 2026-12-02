import type { ConversationOrigin } from "@/lib/solace/origin";

export type SeatTurn = { id: string; role: "user" | "assistant"; content: string; name?: string; state?: "interrupted" };

export type Seat = {
  messages: SeatTurn[];
  shared: { title: string; detail: string; source: ConversationOrigin | null } | null;
  journalId: string | null;
  resumed: boolean;
  vowAt: string | null;
  conversationId?: string;
  revision?: number;
  updatedAt?: number;
  draft?: string;
};

export const EMPTY_SEAT: Seat = { messages: [], shared: null, journalId: null, resumed: false, vowAt: null, draft: "" };

export function preferLiveSeat(live: Seat, stored: Seat): boolean {
  const liveRev = live.revision ?? 0;
  const storedRev = stored.revision ?? 0;
  if (liveRev !== storedRev) return liveRev > storedRev;
  const liveAt = live.updatedAt ?? 0;
  const storedAt = stored.updatedAt ?? 0;
  if (liveAt !== storedAt) return liveAt > storedAt;
  return live.messages.length > 0 || stored.messages.length === 0;
}

export function reseat(input: {
  bound: string | null;
  next: string | null;
  live: Seat;
  stored: Seat | null;
  owner: string | null;
}): {
  bound: string | null;
  action: "keep" | "apply";
  seat: Seat | null;
  savePrevious: { id: string; seat: Seat } | null;
  saveCurrent: { id: string; seat: Seat } | null;
  owner: string | null;
} {
  if (input.bound === input.next) {
    return { bound: input.next, action: "keep", seat: null, savePrevious: null, saveCurrent: null, owner: input.owner };
  }
  const savePrevious = input.bound ? { id: input.bound, seat: input.live } : null;
  if (!input.next) {
    return { bound: null, action: "apply", seat: EMPTY_SEAT, savePrevious, saveCurrent: null, owner: input.owner };
  }
  // The live conversation belongs to the account it is already bound to.
  // The legacy owner marker must not hand it to a different account, even when
  // that marker still names the account being entered and the revisions differ.
  const unboundSameAccount = input.bound == null && input.owner === input.next;
  if (unboundSameAccount && input.stored && preferLiveSeat(input.live, input.stored)) {
    return { bound: input.next, action: "keep", seat: null, savePrevious, saveCurrent: { id: input.next, seat: input.live }, owner: input.next };
  }
  if (unboundSameAccount && !input.stored && (input.live.messages.length > 0 || Boolean(input.live.draft?.trim()))) {
    return { bound: input.next, action: "keep", seat: null, savePrevious, saveCurrent: { id: input.next, seat: input.live }, owner: input.next };
  }
  if (input.stored) {
    return { bound: input.next, action: "apply", seat: input.stored, savePrevious, saveCurrent: null, owner: input.next };
  }
  return { bound: input.next, action: "apply", seat: EMPTY_SEAT, savePrevious, saveCurrent: { id: input.next, seat: EMPTY_SEAT }, owner: input.next };
}
