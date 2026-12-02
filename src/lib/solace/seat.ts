import type { ConversationOrigin } from "@/lib/solace/origin";

export type SeatTurn = { id: string; role: "user" | "assistant"; content: string; name?: string };

export type Seat = {
  messages: SeatTurn[];
  shared: { title: string; detail: string; source: ConversationOrigin | null } | null;
  journalId: string | null;
  resumed: boolean;
  vowAt: string | null;
};

export const EMPTY_SEAT: Seat = { messages: [], shared: null, journalId: null, resumed: false, vowAt: null };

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
  if (input.stored) {
    return { bound: input.next, action: "apply", seat: input.stored, savePrevious, saveCurrent: null, owner: input.owner ?? input.next };
  }
  if (!input.owner || input.owner === input.next) {
    return {
      bound: input.next,
      action: "keep",
      seat: null,
      savePrevious,
      saveCurrent: { id: input.next, seat: input.live },
      owner: input.next,
    };
  }
  return { bound: input.next, action: "apply", seat: EMPTY_SEAT, savePrevious, saveCurrent: { id: input.next, seat: EMPTY_SEAT }, owner: input.owner };
}
