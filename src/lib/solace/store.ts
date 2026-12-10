"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { NAME_LIMIT, THREAD_LIMIT, VOICE_LIMIT } from "@/lib/solace/voice";
import { SOLACE_CONTEXT_LIMIT } from "@/lib/solace/sitting";
import { carryReadingId, cleanOrigin, sameOrigin, type ConversationOrigin } from "@/lib/solace/origin";
import { persistRecord, planLegacyClaim, quarantineLegacy, preservedWrites, resolveAccountThread } from "@/lib/solace/continuity";
import { useJournal } from "@/lib/journal/store";
import { EMPTY_SEAT, reseat, type Seat, type SeatTurn } from "@/lib/solace/seat";
import { bindReadingAccount } from "@/lib/solace/reading-surface";
import { bindReferenceAccount } from "@/lib/solace/reference-surface";

export type SolaceTurn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  name?: string;
  state?: "interrupted";
};

export type SolaceSitting = {
  title: string;
  detail: string;
  source: ConversationOrigin | null;
};

type SolaceState = {
  name: string;
  personality: string;
  messages: SolaceTurn[];
  shared: SolaceSitting | null;
  journalId: string | null;
  resumed: boolean;
  vowAt: string | null;
  conversationId: string;
  revision: number;
  draft: string;
  persistFault: string;
  setName: (value: string) => void;
  setPersonality: (value: string) => void;
  setDraft: (value: string) => void;
  setShared: (value: SolaceSitting | null) => void;
  followShared: (value: SolaceSitting) => void;
  setSource: (source: ConversationOrigin | null) => void;
  openWith: (value: { title: string; detail: string; source?: ConversationOrigin | null }) => void;
  continueThread: (value: {
    journalId: string;
    turns: { role: "user" | "assistant"; content: string }[];
    title?: string;
    detail?: string;
    source?: ConversationOrigin | null;
  }) => void;
  setJournalId: (id: string | null) => void;
  pushTurn: (role: SolaceTurn["role"], content: string, name?: string) => void;
  setMessages: (messages: SolaceTurn[]) => void;
  clearMessages: () => void;
  acceptVow: () => void;
};

const KEEP = THREAD_LIMIT;
const SEAT_OWNER = "solace-seat-owner";
const LEGACY_KEY = "solace-legacy-unowned";
const identityListeners = new Set<() => void>();
let boundAccount: string | null = null;
let writing = false;
let legacyBoot: Seat | null = null;

function freshId() {
  return crypto.randomUUID();
}

export function onConversationIdentity(listener: () => void) {
  identityListeners.add(listener);
  return () => {
    identityListeners.delete(listener);
  };
}

function noteIdentity(previous: string, next: string) {
  if (!previous || previous === next) return;
  for (const listener of identityListeners) listener();
}

function keptTurns(turns: { role: "user" | "assistant"; content: string }[]) {
  return turns.slice(-KEEP).flatMap((turn) => {
    const content = turn.content.trim();
    if ((turn.role !== "user" && turn.role !== "assistant") || !content) return [];
    return [{ id: freshId(), role: turn.role, content, ...(turn.role === "assistant" ? { name: "Solace" } : {}) }];
  });
}

function asSeat(value: unknown): Seat | null {
  if (!value || typeof value !== "object") return null;
  const state = value as Partial<Seat>;
  if (!Array.isArray(state.messages)) return null;
  const messages = state.messages.flatMap((turn) => {
    if (!turn || (turn.role !== "user" && turn.role !== "assistant") || typeof turn.content !== "string" || !turn.content.trim()) return [];
    return [{ id: typeof turn.id === "string" ? turn.id : freshId(), role: turn.role, content: turn.content, name: turn.name, state: turn.state === "interrupted" ? "interrupted" as const : undefined }];
  });
  const shared = state.shared && typeof state.shared === "object" && typeof state.shared.title === "string"
    ? { title: state.shared.title, detail: typeof state.shared.detail === "string" ? state.shared.detail : "", source: cleanOrigin(state.shared.source) }
    : null;
  return {
    messages,
    shared,
    journalId: typeof state.journalId === "string" ? state.journalId : null,
    resumed: state.resumed === true,
    vowAt: typeof state.vowAt === "string" ? state.vowAt : null,
    conversationId: typeof state.conversationId === "string" ? state.conversationId : undefined,
    revision: typeof state.revision === "number" ? state.revision : undefined,
    updatedAt: typeof state.updatedAt === "number" ? state.updatedAt : undefined,
    draft: typeof state.draft === "string" ? state.draft : "",
  };
}

export const useSolace = create<SolaceState>()(
  persist(
    (set, get) => ({
      name: "Solace",
      personality: "",
      messages: [],
      shared: null,
      journalId: null,
      resumed: false,
      vowAt: null,
      conversationId: "",
      revision: 0,
      draft: "",
      persistFault: "",
      setName: (value) => set({ name: value.slice(0, NAME_LIMIT) }),
      setPersonality: (value) => set({ personality: value.slice(0, VOICE_LIMIT) }),
      setDraft: (value) => set({ draft: value }),
      setShared: (value) =>
        set({
          shared: value
            ? { title: value.title.slice(0, 120), detail: value.detail.slice(0, SOLACE_CONTEXT_LIMIT), source: cleanOrigin(value.source) }
            : null,
          revision: get().revision + 1,
        }),
      followShared: (value) =>
        set((state) => {
          const current = state.shared?.source;
          if (!current || current.kind !== "card" || current.from !== "flip") return {};
          const next = {
            title: value.title.slice(0, 120),
            detail: value.detail.slice(0, SOLACE_CONTEXT_LIMIT),
            source: cleanOrigin(value.source),
          };
          if (!next.source || next.source.kind !== "card" || next.source.from !== "flip") return {};
          const prev = state.shared;
          if (
            prev &&
            prev.title === next.title &&
            prev.detail === next.detail &&
            prev.source?.kind === "card" &&
            prev.source.cardId === next.source.cardId &&
            prev.source.pulledAt === next.source.pulledAt &&
            prev.source.orientation === next.source.orientation &&
            prev.source.meaning === next.source.meaning
          ) {
            return {};
          }
          return { shared: next };
        }),
      setSource: (source) =>
        set((state) => {
          if (!state.shared) return {};
          return { shared: { ...state.shared, source: cleanOrigin(source) }, revision: state.revision + 1 };
        }),
      openWith: (value) => {
        const previous = get().conversationId;
        set((state) => {
          const next = {
            title: value.title.slice(0, 120),
            detail: value.detail.slice(0, SOLACE_CONTEXT_LIMIT),
            source: cleanOrigin(value.source),
          };
          const same = state.shared?.title === next.title && state.shared?.detail === next.detail && sameOrigin(state.shared?.source, next.source);
          if (same) return { shared: { ...next, source: carryReadingId(state.shared?.source, next.source) } };
          return {
            shared: next,
            messages: [],
            journalId: null,
            resumed: false,
            vowAt: null,
            draft: "",
            conversationId: freshId(),
            revision: state.revision + 1,
          };
        });
        noteIdentity(previous, get().conversationId);
      },
      continueThread: (value) => {
        const previous = get().conversationId;
        const sameJournal = Boolean(value.journalId) && get().journalId === value.journalId;
        const conversationId = sameJournal ? get().conversationId || freshId() : freshId();
        set({
          journalId: value.journalId,
          messages: keptTurns(value.turns),
          shared: value.title
            ? { title: value.title.slice(0, 120), detail: (value.detail ?? "").slice(0, SOLACE_CONTEXT_LIMIT), source: cleanOrigin(value.source) }
            : null,
          resumed: true,
          vowAt: null,
          draft: conversationId === previous ? get().draft : "",
          conversationId,
          revision: get().revision + 1,
        });
        noteIdentity(previous, get().conversationId);
      },
      setJournalId: (id) => set((state) => ({ journalId: id, revision: state.revision + 1 })),
      pushTurn: (role, content, name) =>
        set((state) => ({
          messages: [...state.messages, { id: freshId(), role, content, name }].slice(-KEEP),
          revision: state.revision + 1,
        })),
      setMessages: (messages) => set((state) => ({ messages: messages.slice(-KEEP), revision: state.revision + 1 })),
      clearMessages: () => {
        const previous = get().conversationId;
        set((state) => ({
          messages: [],
          shared: null,
          journalId: null,
          resumed: false,
          vowAt: null,
          draft: "",
          conversationId: freshId(),
          revision: state.revision + 1,
        }));
        noteIdentity(previous, get().conversationId);
      },
      acceptVow: () => set((state) => (state.vowAt ? {} : { vowAt: new Date().toISOString(), revision: state.revision + 1 })),
    }),
    {
      name: "solace-chat",
      version: 4,
      partialize: (state) => ({ name: state.name, personality: state.personality }),
      migrate: (persisted, version) => {
        const state = (persisted && typeof persisted === "object" ? { ...(persisted as Record<string, unknown>) } : {}) as {
          name?: string;
          personality?: string;
        };
        if (version < 4) legacyBoot = asSeat(persisted);
        if (version < 3) {
          state.personality = "";
          state.name = "Solace";
        }
        return { name: typeof state.name === "string" ? state.name : "Solace", personality: typeof state.personality === "string" ? state.personality : "" };
      },
    },
  ),
);

export async function reloadSolaceIdentity(): Promise<void> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem("solace-chat");
  } catch {
    return;
  }
  if (!raw) {
    useSolace.setState({ name: "Solace", personality: "" });
    return;
  }
  await useSolace.persist.rehydrate();
}

function seatKey(id: string) {
  return `solace-seat:${id}`;
}

function captureSeat(): Seat {
  const state = useSolace.getState();
  return {
    messages: state.messages,
    shared: state.shared,
    journalId: state.journalId,
    resumed: state.resumed,
    vowAt: state.vowAt,
    conversationId: state.conversationId,
    revision: state.revision,
    draft: state.draft,
    updatedAt: Date.now(),
  };
}

function readSeat(id: string): Seat | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return asSeat(JSON.parse(localStorage.getItem(seatKey(id)) || "null"));
  } catch {
    return null;
  }
}

function writePreserved(accountId: string, seat: Seat) {
  const keys = preservedWrites(accountId, seat.conversationId || freshId());
  const payload = JSON.stringify({ ...seat, conversationId: seat.conversationId || keys.id });
  const distinct = persistRecord((value) => localStorage.setItem(keys.distinct, value), payload);
  if (!distinct.ok) return distinct;
  const latest = persistRecord((value) => localStorage.setItem(keys.latest, value), payload);
  if (!latest.ok) return latest;
  let ids: string[] = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(keys.index) || "[]");
    if (Array.isArray(parsed)) ids = parsed.filter((item) => typeof item === "string");
  } catch {
    ids = [];
  }
  if (!ids.includes(keys.id)) ids.push(keys.id);
  return persistRecord((value) => localStorage.setItem(keys.index, value), JSON.stringify(ids.slice(-12)));
}

export function preservedCount(accountId: string | null) {
  if (!accountId || typeof localStorage === "undefined") return 0;
  try {
    const parsed = JSON.parse(localStorage.getItem(`solace-preserved-index:${accountId}`) || "[]");
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string").length : 0;
  } catch {
    return 0;
  }
}

export function restoreLatestPreserved(accountId: string): { ok: boolean; reason: string } {
  if (!accountId || boundAccount !== accountId || typeof localStorage === "undefined") {
    return { ok: false, reason: "This account is not ready for that conversation." };
  }
  const indexKey = `solace-preserved-index:${accountId}`;
  let ids: string[] = [];
  try {
    const parsed = JSON.parse(localStorage.getItem(indexKey) || "[]");
    if (Array.isArray(parsed)) ids = parsed.filter((item) => typeof item === "string");
  } catch {
    ids = [];
  }
  const id = ids.at(-1);
  if (!id) return { ok: false, reason: "Nothing is kept aside." };
  let seat: Seat | null = null;
  try {
    seat = asSeat(JSON.parse(localStorage.getItem(`solace-preserved:${accountId}:${id}`) || "null"));
  } catch {
    seat = null;
  }
  if (!seat || (!seat.messages.length && !seat.draft?.trim())) return { ok: false, reason: "That conversation could not be read." };
  const active = captureSeat();
  const activeHas = active.messages.length > 0 || Boolean(active.draft?.trim());
  if (activeHas && active.conversationId !== seat.conversationId) {
    const parked = writePreserved(accountId, active);
    if (!parked.ok) return { ok: false, reason: parked.reason };
  }
  const saved = saveSeat(accountId, seat);
  if (!saved.ok) return { ok: false, reason: saved.reason };
  localStorage.removeItem(`solace-preserved:${accountId}:${id}`);
  const remaining = ids.filter((item) => item !== id);
  localStorage.setItem(indexKey, JSON.stringify(remaining));
  const previous = useSolace.getState().conversationId;
  applySeat(seat);
  noteIdentity(previous, useSolace.getState().conversationId);
  return { ok: true, reason: "" };
}

function readUnowned(): Seat | null {
  if (typeof localStorage === "undefined") return null;
  try {
    return asSeat(JSON.parse(localStorage.getItem(LEGACY_KEY) || "null"));
  } catch {
    return null;
  }
}

export function legacyConversationWaiting() {
  const seat = readUnowned();
  return Boolean(seat && (seat.messages.length > 0 || seat.draft?.trim()));
}

function ownsJournal(id: string) {
  try {
    return (useJournal.getState().conversations ?? []).some((item) => item.id === id);
  } catch {
    return false;
  }
}

export function claimLegacyConversation(accountId: string, options?: { replace?: boolean }): { ok: boolean; reason: string } {
  if (!accountId || boundAccount !== accountId || typeof localStorage === "undefined") {
    return { ok: false, reason: "This account is not ready for that conversation." };
  }
  const legacy = readUnowned();
  if (!legacy || (!legacy.messages.length && !legacy.draft?.trim())) return { ok: false, reason: "There is no conversation waiting." };
  const active = captureSeat();
  const plan = planLegacyClaim({ active, legacy, ownsJournal, replace: options?.replace === true });
  if (plan.action === "need-choice") return { ok: false, reason: "needs-choice" };
  if (plan.action !== "apply" || !plan.seat) return { ok: false, reason: "There is no conversation waiting." };
  const activeHas = active.messages.length > 0 || Boolean(active.draft?.trim());
  if (activeHas) {
    const parked = writePreserved(accountId, active);
    if (!parked.ok) return { ok: false, reason: parked.reason };
  }
  const seat: Seat = {
    ...plan.seat,
    conversationId: plan.seat.conversationId || freshId(),
    revision: Math.max(active.revision ?? 0, plan.seat.revision ?? 0) + 1,
    updatedAt: Date.now(),
  };
  const saved = saveSeat(accountId, seat);
  if (!saved.ok) {
    rememberFault(saved.reason);
    return { ok: false, reason: saved.reason };
  }
  localStorage.removeItem(LEGACY_KEY);
  const previous = useSolace.getState().conversationId;
  applySeat(seat);
  noteIdentity(previous, useSolace.getState().conversationId);
  return { ok: true, reason: "" };
}

function saveSeat(id: string, seat: Seat) {
  return persistRecord((value) => localStorage.setItem(seatKey(id), value), JSON.stringify({ ...seat, updatedAt: Date.now() }));
}

function rememberFault(reason: string) {
  if (useSolace.getState().persistFault === reason) return;
  writing = true;
  useSolace.setState({ persistFault: reason });
  writing = false;
}

function applySeat(seat: Seat) {
  writing = true;
  useSolace.setState({
    messages: seat.messages,
    shared: seat.shared,
    journalId: seat.journalId,
    resumed: seat.resumed,
    vowAt: seat.vowAt,
    draft: seat.draft ?? "",
    conversationId: seat.conversationId || freshId(),
    revision: seat.revision ?? 0,
    persistFault: "",
  });
  writing = false;
}

export function bindSolaceAccount(next: string | null) {
  bindReadingAccount(next);
  bindReferenceAccount(next);
  if (typeof localStorage === "undefined") return { legacyOffer: false };
  const owner = localStorage.getItem(SEAT_OWNER);
  if (boundAccount === null) {
    const legacy = legacyBoot;
    if (legacy && !owner) {
      const quarantined = quarantineLegacy({
        existing: localStorage.getItem(LEGACY_KEY),
        seat: legacy,
        write: (key, value) => localStorage.setItem(key, value),
      });
      if (quarantined === "failed") return { legacyOffer: false };
    }
    legacyBoot = null;
    if (!next) {
      applySeat(EMPTY_SEAT);
      return { legacyOffer: false };
    }
    const decision = resolveAccountThread({
      accountId: next,
      stored: readSeat(next),
      legacyOwner: owner,
      legacy: owner ? legacy : null,
      empty: { ...EMPTY_SEAT, conversationId: freshId() },
    });
    applySeat(decision.seat.conversationId ? decision.seat : { ...decision.seat, conversationId: freshId() });
    boundAccount = next;
    localStorage.setItem(SEAT_OWNER, next);
    const saved = saveSeat(next, captureSeat());
    if (!saved.ok) rememberFault(saved.reason);
    return { legacyOffer: decision.legacyOffer || legacyConversationWaiting() };
  }
  const previousId = useSolace.getState().conversationId;
  const result = reseat({
    bound: boundAccount,
    next,
    live: captureSeat(),
    stored: next ? readSeat(next) : null,
    owner,
  });
  if (result.savePrevious) {
    const saved = saveSeat(result.savePrevious.id, result.savePrevious.seat);
    if (!saved.ok) rememberFault(saved.reason);
  }
  if (result.saveCurrent) {
    const saved = saveSeat(result.saveCurrent.id, result.saveCurrent.seat);
    if (!saved.ok) rememberFault(saved.reason);
  }
  if (result.owner && result.owner !== owner) localStorage.setItem(SEAT_OWNER, result.owner);
  boundAccount = result.bound;
  if (result.action === "apply" && result.seat) applySeat(result.seat);
  noteIdentity(previousId, useSolace.getState().conversationId);
  return { legacyOffer: false };
}

useSolace.subscribe((state, previous) => {
  if (writing || !boundAccount) return;
  if (
    state.messages === previous.messages &&
    state.draft === previous.draft &&
    state.shared === previous.shared &&
    state.journalId === previous.journalId &&
    state.conversationId === previous.conversationId &&
    state.resumed === previous.resumed &&
    state.vowAt === previous.vowAt &&
    state.revision === previous.revision
  ) return;
  const saved = saveSeat(boundAccount, captureSeat());
  if (!saved.ok) rememberFault(saved.reason);
  else if (state.persistFault) rememberFault("");
});

export { EMPTY_SEAT };
export type { SeatTurn };
