import { POPOUT_BAR_KEY, POPOUT_PREFS_EVENT } from "@/lib/solace/continuity";
import { isInstrumentId, resolveInstrument, type InstrumentId } from "@/lib/solace/instruments";
import { setThemeId, type ThemeId } from "@/lib/themes";

export const BUBBLE_THEME_KEY = "solace-bubble-theme";
export const CHAT_THEME_KEY = "solace-chat-theme";
export const SURFACE_THEME_EVENT = "solace-surface-theme";

/** `room` follows the table. An instrument id is the shared Solace look for the bubble and the chat window. */
export type SurfaceThemeChoice = "room" | InstrumentId;

export const EMPTY_SURFACE_THEMES: { bubble: SurfaceThemeChoice | null; chat: SurfaceThemeChoice | null } = {
  bubble: null,
  chat: null,
};

let cacheKey = "\0";
let cache = EMPTY_SURFACE_THEMES;

export function parseSurfaceTheme(raw: string | null | undefined): SurfaceThemeChoice | null {
  if (raw == null || raw.trim() === "") return null;
  if (raw === "room") return "room";
  if (isInstrumentId(raw)) return raw;
  return null;
}

/** A saved choice wins. `room` follows the table. Missing storage keeps the instrument already in use. */
export function resolveSurfaceTheme(
  stored: SurfaceThemeChoice | null,
  fallback: InstrumentId,
  room: ThemeId | string | null | undefined,
): InstrumentId {
  if (stored == null) return fallback;
  if (stored === "room") return resolveInstrument("room", room);
  return stored;
}

/** The bubble and the chat window are one choice. An explicit instrument wins. `room` follows the table. Missing storage stays unset. */
export function pairedSolaceChoice(
  bubble: SurfaceThemeChoice | null,
  chat: SurfaceThemeChoice | null,
): SurfaceThemeChoice | null {
  if (bubble && bubble !== "room") return bubble;
  if (chat && chat !== "room") return chat;
  if (bubble === "room" || chat === "room") return "room";
  return null;
}

export function surfaceThemesSnapshot(): { bubble: SurfaceThemeChoice | null; chat: SurfaceThemeChoice | null } {
  if (typeof window === "undefined") return EMPTY_SURFACE_THEMES;
  let bubbleRaw: string | null = null;
  let chatRaw: string | null = null;
  try {
    bubbleRaw = window.localStorage.getItem(BUBBLE_THEME_KEY);
    chatRaw = window.localStorage.getItem(CHAT_THEME_KEY);
  } catch {
    return EMPTY_SURFACE_THEMES;
  }
  const key = `${bubbleRaw ?? ""}\0${chatRaw ?? ""}`;
  if (key === cacheKey) return cache;
  cacheKey = key;
  cache = {
    bubble: parseSurfaceTheme(bubbleRaw),
    chat: parseSurfaceTheme(chatRaw),
  };
  return cache;
}

export function subscribeSurfaceThemes(listener: () => void) {
  if (typeof window === "undefined") return () => {};
  const onChange = () => listener();
  window.addEventListener(SURFACE_THEME_EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(SURFACE_THEME_EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function rememberSurfaceTheme(kind: "bubble" | "chat", choice: SurfaceThemeChoice) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(kind === "bubble" ? BUBBLE_THEME_KEY : CHAT_THEME_KEY, choice);
  window.dispatchEvent(new Event(SURFACE_THEME_EVENT));
}

/** Writes the room theme and one Solace theme for the bubble and the chat window, the same keys Settings commits. */
export function commitPairedThemes(table: ThemeId, solace: SurfaceThemeChoice) {
  setThemeId(table);
  if (typeof window === "undefined") return;
  window.localStorage.setItem(BUBBLE_THEME_KEY, solace);
  window.localStorage.setItem(CHAT_THEME_KEY, solace);
  window.localStorage.setItem(POPOUT_BAR_KEY, solace);
  window.dispatchEvent(new Event(SURFACE_THEME_EVENT));
  window.dispatchEvent(new Event(POPOUT_PREFS_EVENT));
}