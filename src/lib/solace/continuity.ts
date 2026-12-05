import { preferLiveSeat, type Seat, type SeatTurn } from "@/lib/solace/seat";
import { INSTRUMENT_CHOICES, parseInstrumentChoice, type InstrumentChoice } from "@/lib/solace/instruments";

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
  if (!expected) return true;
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
  if (span === "voice") return Math.min(Math.max(0, visibleHeight), 128);
  const fraction = span === "compact" ? 0.32 : 0.58;
  const height = Math.round(Math.max(0, visibleHeight) * fraction);
  const min = span === "compact" ? 168 : 240;
  const cap = span === "compact" ? 0.36 : 0.65;
  return Math.min(Math.max(height, Math.min(min, visibleHeight)), Math.round(Math.max(0, visibleHeight) * cap));
}

/** Snap to a step, then keep the result inside the range. */
export function snapStep(value: number, step: number, min: number, max: number) {
  if (!Number.isFinite(value) || step <= 0) return min;
  const snapped = Math.round(value / step) * step;
  return Math.min(max, Math.max(min, snapped));
}

/** 10% while the field is selected. 75% when it is not. Both are background transparency. */
export const HISTORY_TRANSPARENCY_DEFAULT = 10;
export const HISTORY_IDLE_TRANSPARENCY_DEFAULT = 75;
export const POPOUT_HEIGHT_DEFAULT = 350;

export function historyOpacity(transparencyPercent: number) {
  return (100 - snapStep(transparencyPercent, 5, 0, 100)) / 100;
}

/** The outline stays 25 percentage points less transparent than the history background. */
export function borderTransparency(transparencyPercent: number) {
  return Math.max(0, snapStep(transparencyPercent, 5, 0, 100) - 25);
}

/** The open conversation is ten percent taller than the span height, on a 5px step. */
export function raisedSpanHeight(spanHeight: number, limit: number) {
  const ceiling = Math.max(160, Math.round(limit));
  return snapStep(Math.round(spanHeight * 1.1), 5, 160, ceiling);
}

export const POPOUT_HEIGHT_MIN = 160;
/** Handle plus the housed composer. The transcript yields while a keyboard is open. */
export const KEYBOARD_DOCK_CAP = 96;
export const POPOUT_WIDTH_MIN = 160;
export const HISTORY_TRANSPARENCY_KEY = "solace-history-transparency";
export const HISTORY_IDLE_TRANSPARENCY_KEY = "solace-history-transparency-idle";
export const POPOUT_HEIGHT_KEY = "solace-popout-height";
export const POPOUT_WIDTH_KEY = "solace-popout-width";
export const POPOUT_EDGE_LEFT_KEY = "solace-popout-edge-left";
export const POPOUT_EDGE_RIGHT_KEY = "solace-popout-edge-right";
export const POPOUT_BAR_KEY = "solace-popout-bar";
export const POPOUT_EDGE_LEFT_DEFAULT = 14;
export const POPOUT_EDGE_RIGHT_DEFAULT = 19;
export const POPOUT_EDGE_MAX = 160;
export const POPOUT_PREFS_EVENT = "solace-popout";

export const BAR_STYLES = INSTRUMENT_CHOICES;
export type BarStyle = InstrumentChoice;
export const BAR_STYLE_DEFAULT: BarStyle = "obsidian";

export function parseBarStyle(raw: string | null): BarStyle {
  return parseInstrumentChoice(raw);
}

export function parseHistoryTransparency(raw: string | null, fallback = HISTORY_TRANSPARENCY_DEFAULT) {
  if (raw == null || raw.trim() === "") return fallback;
  return snapStep(Number(raw), 5, 0, 100);
}

/** Missing, blank, "screen", or the old 345 default means the width of the screen. */
export function parsePopoutWidth(raw: string | null): number | null {
  if (raw == null || raw.trim() === "" || raw === "auto" || raw === "screen" || raw === "345") return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return null;
  return snapStep(value, 5, POPOUT_WIDTH_MIN, 8000);
}

/** Missing storage uses the 350px default. "auto" follows compact and taller. */
export function parsePopoutHeight(raw: string | null): number | null {
  if (raw == null || raw.trim() === "") return POPOUT_HEIGHT_DEFAULT;
  if (raw === "auto") return null;
  const value = Number(raw);
  if (!Number.isFinite(value)) return POPOUT_HEIGHT_DEFAULT;
  return snapStep(value, 5, POPOUT_HEIGHT_MIN, 4000);
}

export function popoutWidthLimit(viewportWidth: number, left = POPOUT_EDGE_LEFT_DEFAULT, right = POPOUT_EDGE_RIGHT_DEFAULT) {
  const room = Math.floor(Math.max(0, viewportWidth - left - right) / 5) * 5;
  return Math.max(POPOUT_WIDTH_MIN, room);
}

/** A missing width fills the screen inside the side gaps. A saved width stays inside that room. */
export function resolvePopoutWidth(saved: number | null, viewportWidth: number, left = POPOUT_EDGE_LEFT_DEFAULT, right = POPOUT_EDGE_RIGHT_DEFAULT) {
  const exact = Math.max(POPOUT_WIDTH_MIN, viewportWidth - left - right);
  if (saved == null) return exact;
  return snapStep(saved, 5, POPOUT_WIDTH_MIN, popoutWidthLimit(viewportWidth, left, right));
}

export function popoutHeightLimit(visibleHeight: number) {
  const room = Math.floor(Math.max(0, visibleHeight) / 5) * 5;
  return Math.max(POPOUT_HEIGHT_MIN, room);
}

/** A saved pixel height wins, except Voice only, which stays the short span. */
export function resolvePopoutHeight(saved: number | null, span: DockSpan, visibleHeight: number) {
  if (span === "voice") return dockSpanHeight(span, visibleHeight);
  if (saved == null) return raisedSpanHeight(dockSpanHeight(span, visibleHeight), visibleHeight);
  return snapStep(saved, 5, POPOUT_HEIGHT_MIN, popoutHeightLimit(visibleHeight));
}

/** When the field is not selected, the window is 20% shorter, on a 5px step. */
export function idlePopoutHeight(activeHeight: number, visibleHeight: number) {
  return snapStep(Math.round(activeHeight * 0.8), 5, POPOUT_HEIGHT_MIN, popoutHeightLimit(visibleHeight));
}

/** When the field is not selected, the window is 25% narrower, so it stays at 75% of the full width. */
export function idlePopoutWidth(activeWidth: number, viewportWidth: number, left = POPOUT_EDGE_LEFT_DEFAULT, right = POPOUT_EDGE_RIGHT_DEFAULT) {
  return snapStep(Math.round(activeWidth * 0.75), 5, 80, popoutWidthLimit(viewportWidth, left, right));
}

/** A keyboard keeps the housed composer and gives the rest of the visible room back to the table. */
export function keyboardDockHeight(openHeight: number, visibleRoom: number) {
  const room = Number.isFinite(visibleRoom) ? Math.max(0, visibleRoom) : 0;
  const cap = Math.min(room, KEYBOARD_DOCK_CAP);
  const open = Number.isFinite(openHeight) ? Math.max(0, openHeight) : cap;
  return Math.min(open, cap);
}

/** Missing storage is 14px on the left and 19px on the right. */
export function parsePopoutEdge(raw: string | null, fallback = POPOUT_EDGE_LEFT_DEFAULT) {
  if (raw == null || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return snapStep(value, 1, 0, POPOUT_EDGE_MAX);
}

export function edgeLabel(px: number) {
  const eighths = Math.round((px / 96) * 8);
  if (Math.abs(px - eighths * 12) <= 0.5) {
    if (eighths === 0) return "0 in";
    if (eighths % 8 === 0) return `${eighths / 8} in`;
    return `${eighths}/8 in`;
  }
  return `${(px / 96).toFixed(2)} in`;
}

export function readPopoutPrefs(read: (key: string) => string | null) {
  return {
    transparency: parseHistoryTransparency(read(HISTORY_TRANSPARENCY_KEY)),
    idleTransparency: parseHistoryTransparency(read(HISTORY_IDLE_TRANSPARENCY_KEY), HISTORY_IDLE_TRANSPARENCY_DEFAULT),
    width: parsePopoutWidth(read(POPOUT_WIDTH_KEY)),
    height: parsePopoutHeight(read(POPOUT_HEIGHT_KEY)),
    edgeLeft: parsePopoutEdge(read(POPOUT_EDGE_LEFT_KEY), POPOUT_EDGE_LEFT_DEFAULT),
    edgeRight: parsePopoutEdge(read(POPOUT_EDGE_RIGHT_KEY), POPOUT_EDGE_RIGHT_DEFAULT),
    barStyle: parseBarStyle(read(POPOUT_BAR_KEY)),
  };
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

export function conversationReady(input: {
  pending: boolean;
  accountId: string | null;
  sessionId: string | null;
  loadedAccountId: string | null;
  loadedSessionId: string | null;
}) {
  return !input.pending && Boolean(input.accountId && input.sessionId) && input.accountId === input.loadedAccountId && input.sessionId === input.loadedSessionId;
}

type QuarantineSeat = { messages: unknown[]; draft?: string; conversationId?: string };

/** Keep an unowned conversation until it is stored. Do not overwrite a different one already on the device. */
export function quarantineLegacy(input: {
  existing: string | null;
  seat: QuarantineSeat | null;
  write: (key: string, value: string) => void;
}): "skip" | "kept" | "failed" {
  if (!input.seat) return "skip";
  const draft = Boolean(input.seat.draft?.trim());
  if (input.seat.messages.length === 0 && !draft) return "skip";
  const payload = JSON.stringify(input.seat);
  const id = (input.seat.conversationId || "unowned").replace(/[^\w-]/g, "").slice(0, 80) || "unowned";
  if (!input.existing) {
    const saved = persistRecord((value) => input.write("solace-legacy-unowned", value), payload);
    return saved.ok ? "kept" : "failed";
  }
  let storedId = "";
  try {
    storedId = String((JSON.parse(input.existing) as { conversationId?: unknown }).conversationId ?? "");
  } catch {
    storedId = "";
  }
  if (storedId === (input.seat.conversationId ?? "")) return "kept";
  const saved = persistRecord((value) => input.write(`solace-legacy-unowned:${id}`, value), payload);
  return saved.ok ? "kept" : "failed";
}

export function preservedWrites(accountId: string, conversationId: string) {
  const id = conversationId.replace(/[^\w-]/g, "").slice(0, 80) || "untitled";
  return {
    id,
    distinct: `solace-preserved:${accountId}:${id}`,
    latest: `solace-preserved:${accountId}`,
    index: `solace-preserved-index:${accountId}`,
  };
}

export function classifySendFailure(input: {
  ticket: { op: number; generation: number; accountId: string | null; conversationKey: string; revision: number };
  live: { op: number; generation: number; accountId: string | null; conversationId: string; revision: number; permitted: boolean };
}): "failed" | "stale" {
  const current =
    input.live.permitted &&
    Boolean(input.ticket.accountId) &&
    input.ticket.op === input.live.op &&
    input.ticket.generation === input.live.generation &&
    input.ticket.accountId === input.live.accountId &&
    input.ticket.conversationKey === input.live.conversationId &&
    input.ticket.revision === input.live.revision;
  return current ? "failed" : "stale";
}

export function planLegacyClaim(input: {
  active: Seat;
  legacy: Seat;
  ownsJournal: (id: string) => boolean;
  replace: boolean;
}): { action: "need-choice" | "apply" | "empty"; seat: Seat | null } {
  if (input.legacy.messages.length === 0 && !input.legacy.draft?.trim()) return { action: "empty", seat: null };
  const journalId = input.legacy.journalId && input.ownsJournal(input.legacy.journalId) ? input.legacy.journalId : null;
  const seat: Seat = { ...input.legacy, journalId, draft: input.legacy.draft ?? "" };
  const activeHas = input.active.messages.length > 0 || Boolean(input.active.draft?.trim());
  if (activeHas && !input.replace) return { action: "need-choice", seat: null };
  return { action: "apply", seat };
}

export function commitLegacyRecovery(input: {
  writeSeat: (value: string) => void;
  removeLegacy: () => void;
  seatJson: string;
}): { ok: true } | { ok: false; reason: string } {
  const saved = persistRecord(input.writeSeat, input.seatJson);
  if (!saved.ok) return saved;
  input.removeLegacy();
  return { ok: true };
}

export function persistRecord(write: (value: string) => void, value: string): { ok: true } | { ok: false; reason: string } {
  try {
    write(value);
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : "The conversation could not be stored on this device." };
  }
}
