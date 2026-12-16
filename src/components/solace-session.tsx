"use client";

import { useRouter, useRouterState } from "@tanstack/react-router";
import { ChevronUp, Copy, Lock, Mic, Send, Square, Volume2 } from "lucide-react";
import { ObsidianHousing } from "@/components/obsidian-housing";
import { InstrumentHousing } from "@/components/instrument-housing";
import { deviceVars, flushMountedLeft, renderedLensBox, socketOnScreen } from "@/lib/solace/projection";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { SolaceMarkdown } from "@/components/solace-markdown";
import { SolacePresence, releasePresence, type PresenceMode } from "@/components/solace-presence";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { aiDispatchAllowed, aiGeneration, onAiStopped, useAiEnabled, useSetupRequired } from "@/lib/ai/client";
import { isDeveloperEmail } from "@/lib/auth/developer";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { flushAccountLibrary, librarySyncCurrent, useLibraryReady } from "@/lib/journal/sync";
import { presentSolaceReply } from "@/lib/solace/reply-envelope";
import { acceptServerTiming, currentTurn, finishTurn, markLatency, noteServerTiming, noteSync, openTurn, voicePipeline } from "@/lib/solace/latency";
import { atmospherePrefs, type AtmospherePrefs } from "@/lib/solace/atmosphere";
import { commitReply, proposeEdit, proposeRegen, validReply } from "@/lib/solace/conversation";
import { DEFAULT_ANCHOR, dragExceeded, fullWidthRest, nudgeAnchor, parseAnchor, placeAnchor, placeFromAnchor, placePanel, preferenceFromPoint, type AnchorPreference } from "@/lib/solace/anchor";
import { BAR_STYLE_DEFAULT, borderTransparency, classifySendFailure, conversationReady, HISTORY_IDLE_TRANSPARENCY_DEFAULT, HISTORY_TRANSPARENCY_DEFAULT, historyOpacity, idlePopoutHeight, idlePopoutWidth, initialDockSpan, keyboardDockHeight, markInterrupted, POPOUT_EDGE_LEFT_DEFAULT, POPOUT_EDGE_RIGHT_DEFAULT, POPOUT_HEIGHT_DEFAULT, POPOUT_PREFS_EVENT, prepareOutgoing, readPopoutPrefs, recoverFailedDraft, resolvePopoutHeight, resolvePopoutWidth, runGuardedDispatch, safeReturnPath, sameDispatch, shouldFollowTranscript, type BarStyle, type DockSpan } from "@/lib/solace/continuity";
import { resolveInstrument, visibleInstrumentChoice, type InstrumentId } from "@/lib/solace/instruments";
import { ConversationRuntime } from "@/lib/solace/runtime";
import { DEFAULT_THEME, subscribeTheme, themeId, type ThemeId } from "@/lib/themes";
import { explicitShareOnly } from "@/lib/solace/awareness";
import { observationsEnabled, readingContextEnabled, referenceCardsEnabled, rememberReadingContext, resonanceLookupEnabled, suggestionsEnabled } from "@/lib/solace/capabilities";
import { captureLiveReading, peekFaceUp } from "@/lib/solace/reading-surface";
import { acceptClientReference, type AcceptedReference } from "@/lib/solace/reference-card";
import { bindReferenceAccount, bindReferenceConversation, clearReference, offerReference } from "@/lib/solace/reference-surface";
import { decideObservation, dismissObservation, localObservation, readObservationMemory, writeObservationMemory } from "@/lib/solace/observations";
import { followSuggestion, suggestForReading } from "@/lib/solace/proposals";
import { prepareSolaceOutbound, type ResonanceTurn } from "@/lib/solace/resonance";
import {
  canHear,
  canSpeakAloud,
  enterSends,
  handsFreeEnabled,
  hear,
  prepareSpeaker,
  rememberSpeak,
  speakAloud,
  speakEnabled,
  stopSpeaking,
  type SpokenMark,
} from "@/lib/solace/speech";
import { askSolace } from "@/lib/solace/server";
import { bindSolaceAccount, claimLegacyConversation, onConversationIdentity, useSolace, type SolaceTurn } from "@/lib/solace/store";
import { journalForSolace, saveCurrentThread, savedConversation, threadNeedsSave } from "@/lib/solace/thread";
import type { JournalFocus } from "@/lib/solace/journal-context";
import { NOTE_LIMIT, THREAD_LIMIT } from "@/lib/solace/voice";
import { mayResume } from "@/lib/solace/voice-timing";
import { createContext, useContext } from "react";
import { cn } from "@/lib/utils";

type SessionValue = {
  draft: string;
  setDraft: (value: string) => void;
  sending: boolean;
  hearing: boolean;
  voicing: boolean;
  spokenMark: SpokenMark | null;
  spokenLine: string;
  presence: PresenceMode;
  earStatus: string;
  speakReplies: boolean;
  setSpeakReplies: (on: boolean) => void;
  canUndo: boolean;
  canSpeak: boolean;
  keyboardInset: number;
  unread: boolean;
  panelOpen: boolean;
  send: (spoken?: string) => void;
  listen: () => void;
  stopReading: (resume?: boolean) => void;
  positionLocked: boolean;
  readAloud: (text: string) => void;
  restorePrevious: () => void;
  reportSave: () => Promise<"saved" | "updated" | "empty" | "cancelled" | "kept">;
  askEdit: (id: string, text: string) => void;
  askDelete: (id: string) => void;
  askRegen: (id: string) => void;
  askClear: () => void;
  alongside: () => void;
  expand: () => void;
  closePanel: () => void;
  openPanel: () => void;
  releaseKeyboard: () => void;
  dockSpan: DockSpan;
  setDockSpan: (span: DockSpan) => void;
  resetAnchor: () => void;
  seated: boolean;
  tableFocus: boolean;
  housingDrag: boolean;
  typing: boolean;
  noteComposer: (focused: boolean) => void;
  holdHistory: (down: boolean) => void;
  presenceScope: string;
  persistFault: string;
  composerRef: RefObject<HTMLFormElement | null>;
  boxRef: RefObject<HTMLTextAreaElement | null>;
  edge: "left" | "right";
  instrument: InstrumentId;
};

const SessionContext = createContext<SessionValue | null>(null);

export function useSolaceSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("Solace is not available here.");
  return value;
}

export function SolaceSessionProvider({ children }: { children: ReactNode }) {
  const runtime = useRef(new ConversationRuntime()).current;
  const { user, isPending, sessionId: authSessionId } = useCurrentUserState();
  const ai = useAiEnabled();
  const setup = useSetupRequired();
  const ready = useLibraryReady(user?.id ?? null);
  const router = useRouter();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const search = useRouterState({ select: (state) => state.location.search }) as { draft?: string; card?: string };
  const onSolace = pathname === "/solace";
  const solaceChat = onSolace && !search?.draft && !search?.card;
  const messages = useSolace((state) => state.messages);
  const journalId = useSolace((state) => state.journalId);
  const resumed = useSolace((state) => state.resumed);
  const vowAt = useSolace((state) => state.vowAt);
  const persistFault = useSolace((state) => state.persistFault);
  const setMessages = useSolace((state) => state.setMessages);
  const clearMessages = useSolace((state) => state.clearMessages);
  const setJournalId = useSolace((state) => state.setJournalId);
  const [draft, setDraftState] = useState("");
  const [sending, setSending] = useState(false);
  const [hearing, setHearing] = useState(false);
  const [voicing, setVoicing] = useState(false);
  const resumeRef = useRef<(token: number) => void>(() => {});
  const [spokenMark, setSpokenMark] = useState<SpokenMark | null>(null);
  const [spokenLine, setSpokenLine] = useState("");
  const [presenceFault, setPresenceFault] = useState(false);
  const [earStatus, setEarStatus] = useState("Idle");
  const [speakReplies, setSpeakRepliesState] = useState(speakEnabled);
  const [canUndo, setCanUndo] = useState(false);
  const [panel, setPanel] = useState(false);
  const [wantDock, setWantDock] = useState(false);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [keyboardCovered, setKeyboardCovered] = useState(0);
  const lastKeyboardBottom = useRef<number | null>(null);
  const keyboardOpenRef = useRef(false);
  const [hydrated, setHydrated] = useState(false);
  const [dockSpan, setDockSpanState] = useState<DockSpan>("compact");
  const [readySeat, setReadySeat] = useState<{ accountId: string; sessionId: string } | null>(null);
  const [legacyOffer, setLegacyOffer] = useState(false);
  const [legacyHasActive, setLegacyHasActive] = useState(false);
  const [dockHeight, setDockHeight] = useState(() => idlePopoutHeight(POPOUT_HEIGHT_DEFAULT, 800));
  const [dockWidth, setDockWidth] = useState(() => resolvePopoutWidth(null, 390));
  const [historyTransparency, setHistoryTransparency] = useState(HISTORY_TRANSPARENCY_DEFAULT);
  const [idleTransparency, setIdleTransparency] = useState(HISTORY_IDLE_TRANSPARENCY_DEFAULT);
  const [popoutWidth, setPopoutWidth] = useState<number | null>(null);
  const [popoutHeight, setPopoutHeight] = useState<number | null>(null);
  const [edgeLeft, setEdgeLeft] = useState(POPOUT_EDGE_LEFT_DEFAULT);
  const [edgeRight, setEdgeRight] = useState(POPOUT_EDGE_RIGHT_DEFAULT);
  const [barStyle, setBarStyle] = useState<BarStyle>(BAR_STYLE_DEFAULT);
  const [roomTheme, setRoomTheme] = useState<ThemeId>(DEFAULT_THEME);
  const [anchorPref, setAnchorPref] = useState<AnchorPreference>(DEFAULT_ANCHOR);
  const [positionLocked, setPositionLocked] = useState(false);
  const [fullWidth, setFullWidth] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [dragPoint, setDragPoint] = useState<{ x: number; y: number } | null>(null);
  const [cardSeat, setCardSeat] = useState<{ x: number; y: number } | null>(null);
  const cardSeatRef = useRef(cardSeat);
  const [dragging, setDragging] = useState(false);
  const [dimmed, setDimmed] = useState(false);
  const [focusMode, setFocusMode] = useState<"table" | "chat">("table");
  const [typing, setTyping] = useState(false);
  const [readingShared, setReadingShared] = useState(false);
  const [bubbleMenu, setBubbleMenu] = useState(false);
  const [metrics, setMetrics] = useState({ width: 390, height: 800, keyboard: 0, menu: 104, visualBottom: 800, narrow: true });
  const [pendingEdit, setPendingEdit] = useState<{ id: string; text: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [pendingRegen, setPendingRegen] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [emptySaved, setEmptySaved] = useState(false);
  const [, setUnreadTick] = useState(0);
  const accountRef = useRef<string | null>(user?.id ?? null);
  if (!isPending) accountRef.current = user?.id ?? null;
  const epoch = useRef(0);
  const epochAccount = useRef<string | null | undefined>(undefined);
  const epochSession = useRef<string | null | undefined>(undefined);
  const authSessionRef = useRef<string | null>(null);
  authSessionRef.current = authSessionId;
  const dragRef = useRef<{ id: number; x: number; y: number; ox: number; oy: number; moved: boolean; point: { x: number; y: number } | null } | null>(null);
  const suppressClick = useRef(false);
  const bubbleSendArm = useRef<number | null>(null);
  const sentFromBubble = useRef(false);
  const justDragged = useRef(false);
  const holdTimer = useRef(0);
  const menuRef = useRef<HTMLDivElement>(null);
  const voicingRef = useRef(false);
  const anchorPrefRef = useRef(anchorPref);
  anchorPrefRef.current = anchorPref;
  cardSeatRef.current = cardSeat;
  voicingRef.current = voicing;
  const undoRef = useRef<SolaceTurn[] | null>(null);
  const undoOwner = useRef<{ accountId: string | null; conversationId: string } | null>(null);
  const ear = useRef<{ stop: () => void; abort: () => void } | null>(null);
  const voiceGen = useRef(0);
  const resumeTimer = useRef(0);
  const prefixRef = useRef("");
  const composerRef = useRef<HTMLFormElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const composerFocused = useRef(false);
  const keyboardWasOpen = useRef(false);
  const keyboardTimer = useRef(0);
  const keyboardArm = useRef(0);
  const knownFullHeight = useRef(0);
  const threadHold = useRef(false);
  const typingTimer = useRef(0);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const stopRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const bridge = useRef<"page" | "compact" | null>(null);
  const returnTo = useRef<{ pathname: string; search: unknown } | null>(null);
  const seeded = useRef(false);
  const acceptReplies = useRef(false);
  const canSpeak = resumed === true || Boolean(vowAt);
  const held = ai && !setup ? bridge.current : null;
  const surface = solaceChat ? "page" : held === "page" ? "page" : panel || held === "compact" ? "compact" : "none";
  runtime.setHandsFree(handsFree);
  runtime.setSpeakReplies(speakReplies);

  const writeDraft = (value: string) => {
    runtime.setDraft(value);
    setDraftState(value);
    if (useSolace.getState().draft !== value) useSolace.getState().setDraft(value);
  };

  const stopVoice = () => {
    voiceGen.current += 1;
    window.clearTimeout(resumeTimer.current);
    ear.current?.abort();
    ear.current = null;
    runtime.endVoice();
    runtime.noteMic(false);
    stopSpeaking();
    setHearing(false);
    setVoicing(false);
  };

  useEffect(() => {
    if (useSolace.persist.hasHydrated()) {
      setHydrated(true);
      return;
    }
    return useSolace.persist.onFinishHydration(() => setHydrated(true));
  }, []);

  const dropDialogs = () => {
    setPendingEdit(null);
    setPendingDelete(null);
    setPendingRegen(null);
    setConfirmClear(false);
    setEmptySaved(false);
    undoRef.current = null;
    undoOwner.current = null;
    setCanUndo(false);
  };

  useEffect(() => {
    if (!hydrated || isPending) {
      setReadySeat(null);
      return;
    }
    const next = user?.id ?? null;
    const accountChanged = epochAccount.current !== next;
    const sessionChanged = epochSession.current !== authSessionId;
    if (accountChanged || sessionChanged) {
      epoch.current += 1;
      epochAccount.current = next;
      epochSession.current = authSessionId;
    }
    if (sessionChanged && !accountChanged) runtime.invalidate();
    const bound = bindSolaceAccount(next);
    runtime.setAccount(next);
    returnTo.current = null;
    writeDraft(useSolace.getState().draft);
    const last = useSolace.getState().messages.at(-1);
    if (last?.role === "assistant") runtime.seedSpoken(last.id);
    acceptReplies.current = Boolean(next);
    dropDialogs();
    stopVoice();
    setSending(false);
    setSpokenLine("");
    setSpokenMark(null);
    setPresenceFault(false);
    setEarStatus("Idle");
    const active = useSolace.getState();
    setLegacyHasActive(active.messages.length > 0 || Boolean(active.draft.trim()));
    setLegacyOffer(Boolean(next && bound.legacyOffer));
    setReadySeat(next && authSessionId ? { accountId: next, sessionId: authSessionId } : null);
    setUnreadTick((value) => value + 1);
    // The seat and the voice both belong to the account that is signed in now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, isPending, user?.id, authSessionId]);

  useEffect(() => {
    if (!seeded.current) {
      seeded.current = true;
      const last = useSolace.getState().messages.at(-1);
      if (last?.role === "assistant") runtime.seedSpoken(last.id);
    }
  }, [runtime]);

  useEffect(() => onConversationIdentity(() => {
    runtime.retarget();
    dropDialogs();
    stopVoice();
    setSending(false);
    setEarStatus("Idle");
    setSpokenLine("");
    setSpokenMark(null);
    writeDraft(useSolace.getState().draft);
    const last = useSolace.getState().messages.at(-1);
    if (last?.role === "assistant") runtime.seedSpoken(last.id);
  }), [runtime]);

  useEffect(() => {
    const saved = window.localStorage.getItem("solace-dock-span");
    setDockSpanState(initialDockSpan(saved, window.innerHeight));
    try {
      setAnchorPref(parseAnchor(JSON.parse(window.localStorage.getItem("solace-anchor") || "null")));
      setPositionLocked(window.localStorage.getItem("solace-anchor-lock") === "on");
      setFullWidth(window.localStorage.getItem("solace-dock-full") === "on");
    } catch {
      setAnchorPref(DEFAULT_ANCHOR);
    }
  }, []);

  useEffect(() => {
    const sync = () => setHandsFree(handsFreeEnabled(user?.id ?? null));
    sync();
    window.addEventListener("solace-hands-free", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("solace-hands-free", sync);
      window.removeEventListener("storage", sync);
    };
  }, [user?.id]);

  useEffect(() => {
    const sync = () => setReadingShared(readingContextEnabled(user?.id ?? null));
    sync();
    window.addEventListener("solace-reading-context", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("solace-reading-context", sync);
      window.removeEventListener("storage", sync);
    };
  }, [user?.id]);

  useEffect(() => {
    const result = runtime.setSurface(surface, runtime.handsFree && (runtime.hearing || voicingRef.current));
    if (result.voice === "stop") {
      stopVoice();
      setEarStatus("Idle");
    }
    setUnreadTick((value) => value + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surface]);

  useEffect(() => {
    let outside = false;
    const consider = (event: Event) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      const inChat = Boolean(panelRef.current?.contains(target) || launcherRef.current?.contains(target) || menuRef.current?.contains(target) || stopRef.current?.contains(target));
      if (inChat) {
        outside = false;
        setDimmed(false);
        return;
      }
      setDimmed(true);
      if (event.type === "pointerdown") {
        setBubbleMenu(false);
        outside = true;
      }
    };
    const finish = () => {
      if (!outside) return;
      outside = false;
      setFocusMode("table");
    };
    document.addEventListener("pointerdown", consider, true);
    document.addEventListener("pointerup", finish, true);
    document.addEventListener("pointercancel", finish, true);
    return () => {
      document.removeEventListener("pointerdown", consider, true);
      document.removeEventListener("pointerup", finish, true);
      document.removeEventListener("pointercancel", finish, true);
    };
  }, []);

  useEffect(() => onAiStopped(() => {
    runtime.invalidate();
    stopVoice();
    dropDialogs();
    setSending(false);
    setEarStatus("Idle");
    setPanel(false);
  }), [runtime]);

  useEffect(() => {
    if (!ai) setPanel(false);
  }, [ai]);

  useEffect(() => {
    if (solaceChat) setPanel(false);
  }, [solaceChat]);

  useEffect(() => {
    if (onSolace || !wantDock) return;
    setWantDock(false);
    setPanel(true);
  }, [onSolace, wantDock]);

  useEffect(() => {
    const voicingNow = () => voicingRef.current;
    let screenPaused = false;
    const onChange = () => {
      if (document.hidden) {
        const handsFreeNow = handsFreeEnabled(accountRef.current) && runtime.voiceOpen() && !runtime.suspended;
        if (handsFreeNow) {
          // The screen can sleep while driving. Drop the mic, and do not cancel speech or treat it as a pause.
          screenPaused = true;
          ear.current?.abort();
          ear.current = null;
          runtime.noteMic(false);
          setHearing(false);
          if (!voicingNow()) setEarStatus("Paused");
          return;
        }
        runtime.noteMic(false);
        runtime.suspended = true;
        stopVoice();
        setEarStatus("Paused");
        return;
      }
      if (!screenPaused) return;
      screenPaused = false;
      if (runtime.suspended || !runtime.voiceOpen() || runtime.busy || voicingNow()) return;
      resumeRef.current(voiceGen.current);
    };
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, [runtime]);

  useEffect(() => {
    const read = () => {
      let prefs = { transparency: HISTORY_TRANSPARENCY_DEFAULT, idleTransparency: HISTORY_IDLE_TRANSPARENCY_DEFAULT, width: null as number | null, height: POPOUT_HEIGHT_DEFAULT as number | null, edgeLeft: POPOUT_EDGE_LEFT_DEFAULT, edgeRight: POPOUT_EDGE_RIGHT_DEFAULT, barStyle: BAR_STYLE_DEFAULT as BarStyle };
      try {
        prefs = readPopoutPrefs((key) => window.localStorage.getItem(key));
      } catch {
        /* The window size is a preference. Missing storage keeps the defaults. */
      }
      setHistoryTransparency(prefs.transparency);
      setIdleTransparency(prefs.idleTransparency);
      setPopoutWidth(prefs.width);
      setPopoutHeight(prefs.height);
      setEdgeLeft(prefs.edgeLeft);
      setEdgeRight(prefs.edgeRight);
      setBarStyle(prefs.barStyle);
    };
    read();
    window.addEventListener(POPOUT_PREFS_EVENT, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(POPOUT_PREFS_EVENT, read);
      window.removeEventListener("storage", read);
    };
  }, []);

  useEffect(() => {
    setRoomTheme(themeId());
    const stop = subscribeTheme(() => setRoomTheme(themeId()));
    return () => {
      stop();
    };
  }, []);

  useEffect(() => {
    const update = () => {
      const viewport = window.visualViewport;
      const visible = viewport?.height ?? window.innerHeight;
      const offset = viewport?.offsetTop ?? 0;
      const seen = Math.round(visible + offset);
      if (seen > knownFullHeight.current) knownFullHeight.current = seen;
      const covered = Math.max(0, Math.round(knownFullHeight.current - visible));
      const layoutLost = Math.max(0, Math.round(knownFullHeight.current - window.innerHeight));
      const inset = Math.max(0, covered - layoutLost);
      const header = document.querySelector("header");
      const menu = header ? Math.ceil(header.getBoundingClientRect().bottom + offset) : 0;
      const visualBottom = Math.round(offset + visible);
      if (covered > 160) lastKeyboardBottom.current = visualBottom;
      setKeyboardCovered(covered);
      keyboardOpenRef.current = covered > 140;
      setKeyboardInset(inset);
      const active = resolvePopoutHeight(popoutHeight, dockSpan, visible);
      const room = viewport?.width ?? window.innerWidth;
      const resting = dockSpan !== "voice" && !typing;
      setDockHeight(resting ? idlePopoutHeight(active, visible) : active);
      const activeWidth = resolvePopoutWidth(popoutWidth, room, edgeLeft, edgeRight);
      setDockWidth(!resting || popoutWidth == null ? activeWidth : idlePopoutWidth(activeWidth, room, edgeLeft, edgeRight));
      const width = viewport?.width ?? window.innerWidth;
      setMetrics({ width, height: window.innerHeight, keyboard: inset, menu, visualBottom, narrow: width < 560 });
    };
    const onTurn = () => {
      knownFullHeight.current = 0;
      update();
    };
    update();
    const viewport = window.visualViewport;
    viewport?.addEventListener("resize", update);
    viewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("orientationchange", onTurn);
    return () => {
      viewport?.removeEventListener("resize", update);
      viewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("scroll", update);
      window.removeEventListener("orientationchange", onTurn);
    };
  }, [dockSpan, popoutHeight, popoutWidth, edgeLeft, edgeRight, typing]);

  useEffect(() => {
    const open = keyboardCovered > 150;
    if (open) {
      window.clearTimeout(keyboardTimer.current);
      keyboardTimer.current = 0;
      if (!keyboardWasOpen.current && !keyboardArm.current) {
        keyboardArm.current = window.setTimeout(() => {
          keyboardArm.current = 0;
          keyboardWasOpen.current = true;
        }, 600);
      }
      return;
    }
    window.clearTimeout(keyboardArm.current);
    keyboardArm.current = 0;
    if (!keyboardWasOpen.current) return;
    window.clearTimeout(keyboardTimer.current);
    keyboardTimer.current = window.setTimeout(() => {
      keyboardTimer.current = 0;
      keyboardWasOpen.current = false;
      if (document.activeElement === boxRef.current) boxRef.current.blur();
      else if (composerFocused.current) {
        composerFocused.current = false;
        setTyping(false);
      }
    }, 300);
  }, [keyboardCovered]);

  useEffect(() => {
    const onLeave = (event: BeforeUnloadEvent) => {
      if (!threadNeedsSave(useSolace.getState().messages, useSolace.getState().journalId)) return;
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onLeave);
    return () => window.removeEventListener("beforeunload", onLeave);
  }, [messages, journalId]);

  useEffect(() => () => stopVoice(), []);

  const releaseKeyboard = () => {
    boxRef.current?.blur();
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) active.blur();
  };

  const resumeListening = (token: number) => {
    window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => {
      if (!runtime.allowResume(token, voiceGen.current) || !mayResume({
        enabled: handsFreeEnabled(accountRef.current) && !runtime.suspended,
        token,
        liveToken: voiceGen.current,
        visible: (surface !== "none" || (runtime.handsFree && !runtime.suspended)) && !document.hidden,
        authorized: canSpeak && aiDispatchAllowed(),
        busy: runtime.busy,
        speaking: voicing,
        listening: runtime.hearing,
      })) {
        finishTurn();
        return;
      }
      openEar(false);
      markLatency("listen-resumed", "first");
      finishTurn();
    }, 300);
  };
  resumeRef.current = resumeListening;

  const openEar = (manual: boolean) => {
    const stillHere = () => runtime.surface !== "none" || (runtime.handsFree && runtime.voiceOpen() && !runtime.suspended);
    if (runtime.requestMic(canSpeak && !document.hidden && (runtime.surface !== "none" || runtime.handsFree)) !== "started") return;
    releaseKeyboard();
    setPresenceFault(false);
    const token = voiceGen.current;
    const accountAtStart = accountRef.current;
    prefixRef.current = runtime.draft.trim();
    const recognition = hear(
      (text, final) => {
        if (voiceGen.current !== token || accountRef.current !== accountAtStart || !stillHere()) return;
        const combined = [prefixRef.current, text].filter(Boolean).join(" ").trim();
        writeDraft(combined);
        if (!final || !combined) return;
        void send(combined);
      },
      (reason) => {
        if (ear.current !== recognition) return;
        ear.current = null;
        runtime.noteMic(false);
        setHearing(false);
        if (reason === "error") {
          runtime.suspended = true;
          setEarStatus("Microphone unavailable");
          if (manual) toast(canHear() ? "The microphone didn't open." : "This browser can't hear you yet.");
          return;
        }
        setEarStatus(reason === "closed" && runtime.suspended ? "Paused" : "Idle");
      },
      () => voiceGen.current === token && accountRef.current === accountAtStart && (runtime.surface !== "none" || (runtime.handsFree && runtime.voiceOpen() && !runtime.suspended)) && !document.hidden,
      (phase) => {
        if (voiceGen.current !== token) return;
        const next = phase.mode === "silence" ? `Sending in ${Math.max(0, phase.remainingMs / 1000).toFixed(1)}s` : "Listening";
        setEarStatus((current) => (current === next ? current : next));
      },
    );
    if (!recognition) {
      runtime.noteMic(false);
      runtime.suspended = true;
      setEarStatus("Microphone unavailable");
      if (manual) toast(canHear() ? "The microphone didn't open." : "This browser can't hear you yet.");
      return;
    }
    ear.current = recognition;
    setHearing(true);
    setEarStatus("Listening");
  };

  const listen = () => {
    if (runtime.hearing) {
      runtime.endVoice();
      voiceGen.current += 1;
      window.clearTimeout(resumeTimer.current);
      ear.current?.abort();
      setHearing(false);
      setEarStatus("Paused");
      return;
    }
    stopSpeaking();
    setVoicing(false);
    if (runtime.surface === "none" && !runtime.handsFree) {
      runtime.setSurface("compact");
      setPanel(true);
    }
    openEar(true);
  };

  const stopReading = (resume?: boolean) => {
    const keepListening = resume ?? runtime.handsFree;
    stopSpeaking();
    setVoicing(false);
    setSpokenMark(null);
    if (!keepListening) {
      if (!runtime.hearing) setEarStatus("Idle");
      return;
    }
    if (runtime.hearing) {
      setEarStatus("Listening");
      return;
    }
    if (runtime.surface === "none" && !runtime.handsFree) {
      runtime.setSurface("compact");
      setPanel(true);
    }
    openEar(true);
  };

  const focusNow = (text?: string): JournalFocus => {
    const source = explicitShareOnly(useSolace.getState().shared)?.source;
    return {
      text,
      cardName: source?.kind === "card" ? source.cardName : undefined,
      readingId: source?.kind === "card" ? source.readingId ?? undefined : undefined,
      spreadName: useSolace.getState().shared?.title,
    };
  };

  const refreshAccess = () => {
    const force = voicePipeline() === "baseline";
    noteSync(force ? "flush" : librarySyncCurrent() ? "current" : "flush");
    markLatency("prepare-start", "first");
    return Promise.race([
      flushAccountLibrary({ force }),
      new Promise<"synced" | "local">((resolve) => window.setTimeout(() => resolve("local"), 1200)),
    ]).finally(() => markLatency("prepare-end", "first"));
  };

  const liveDispatch = (bound: { accountId: string | null; generation: number; conversationId: string; revision: number; op: number }) => ({
    accountId: accountRef.current,
    generation: aiGeneration(),
    conversationId: useSolace.getState().conversationId,
    revision: useSolace.getState().revision,
    op: runtime.op,
    permitted: aiDispatchAllowed() && bound.accountId === accountRef.current,
  });

  const failTurn = (turnId: string, note: string, boundAccountId: string | null, conversationId: string) => {
    if (accountRef.current !== boundAccountId || useSolace.getState().conversationId !== conversationId) return;
    if (useSolace.getState().messages.some((turn) => turn.id === turnId)) {
      setMessages(markInterrupted(useSolace.getState().messages, turnId));
    }
    writeDraft(recoverFailedDraft(runtime.draft, note));
  };

  const settleFailure = (
    ticket: { op: number; generation: number; accountId: string | null; conversationKey: string },
    bound: { accountId: string | null; revision: number },
  ) => {
    const verdict = classifySendFailure({
      ticket: { ...ticket, revision: bound.revision },
      live: {
        op: runtime.op,
        generation: aiGeneration(),
        accountId: accountRef.current,
        conversationId: useSolace.getState().conversationId,
        revision: useSolace.getState().revision,
        permitted: aiDispatchAllowed() && accountRef.current === bound.accountId,
      },
    });
    return runtime.finishSend({
      ticket,
      liveGeneration: aiGeneration(),
      allowed: verdict === "failed",
      accountId: accountRef.current,
      conversationKey: useSolace.getState().conversationId,
      ok: false,
    });
  };

  const send = async (spoken?: string) => {
    const note = (spoken ?? runtime.draft).trim();
    const state = useSolace.getState();
    if (!note || !(state.resumed || state.vowAt)) return;
    if (!readySeat || readySeat.accountId !== accountRef.current || isPending) return;
    if (!aiDispatchAllowed() || !accountRef.current) {
      toast("AI is turned off for this account.");
      return;
    }
    const prepared = prepareOutgoing(state.messages, note, () => crypto.randomUUID());
    const draftAtSend = runtime.draft;
    const ticket = runtime.beginSend(note, true, aiGeneration(), state.conversationId);
    if (!ticket) return;
    writeDraft(draftAtSend.trim() === note ? "" : draftAtSend);
    setSending(true);
    voiceGen.current += 1;
    ear.current?.abort();
    runtime.noteMic(false);
    setHearing(false);
    stopSpeaking();
    setVoicing(false);
    setEarStatus("Sending");
    if (!currentTurn()) openTurn(spoken ? "voice" : "text");
    if (speakEnabled()) prepareSpeaker();
    setPresenceFault(false);
    undoRef.current = null;
    undoOwner.current = null;
    setCanUndo(false);
    setMessages(prepared.messages);
    const bound = {
      accountId: accountRef.current,
      generation: aiGeneration(),
      conversationId: useSolace.getState().conversationId,
      revision: useSolace.getState().revision,
      op: runtime.op,
      permitted: true,
    };
    const sitting = explicitShareOnly(state.shared);
    const history = prepared.messages.map((turn) => ({ role: turn.role, content: turn.content }));
    let replyText = "";
    let acceptedReference: AcceptedReference | null = null;
    try {
      const gate = await runGuardedDispatch({
        bound,
        live: () => liveDispatch(bound),
        prepare: () => refreshAccess().then(() => undefined),
        dispatch: async () => {
          const readingNow = captureLiveReading(bound.accountId, authSessionRef.current, bound.conversationId, bound.generation);
          const prepared = prepareSolaceOutbound({
            ai: aiDispatchAllowed() && accountRef.current === bound.accountId,
            lookup: resonanceLookupEnabled(bound.accountId),
            reference: referenceCardsEnabled(bound.accountId),
            message: note,
            revealed: readingNow?.snapshot.revealed,
            reading: readingNow,
          });
          if (!prepared) throw new Error("AI is turned off for this account.");
          markLatency("request-dispatched", "first");
          const reply = await askSolaceSafe(sitting, focusNow(note), history, bound.accountId, prepared.reading, prepared.resonance, prepared.reference, currentTurn()?.id);
          markLatency("client-received", "first");
          noteServerTiming(acceptServerTiming(reply.timing));
          replyText = reply.text;
          acceptedReference = acceptClientReference(reply.reference);
        },
      });
      if (gate !== "sent" || !sameDispatch(bound, liveDispatch(bound)) || !validReply(replyText)) {
        const outcome = settleFailure(ticket, bound);
        if (outcome === "failed") {
          failTurn(prepared.turnId, note, bound.accountId, bound.conversationId);
          if (gate === "sent") toast("The reply was quiet. Nothing was added.");
        }
        finishTurn();
        return;
      }
      const outcome = runtime.finishSend({
        ticket,
        liveGeneration: aiGeneration(),
        allowed: true,
        accountId: accountRef.current,
        conversationKey: useSolace.getState().conversationId,
        ok: true,
      });
      if (outcome !== "commit") {
        finishTurn();
        return;
      }
      useSolace.getState().pushTurn("assistant", replyText.trim(), "Solace");
      const replyKey = useSolace.getState().messages.at(-1)?.id ?? "";
      publishReference(bound.accountId, bound.conversationId, replyKey, acceptedReference);
    } catch (error) {
      const outcome = settleFailure(ticket, bound);
      if (outcome !== "failed") {
        finishTurn();
        return;
      }
      failTurn(prepared.turnId, note, bound.accountId, bound.conversationId);
      setPresenceFault(true);
      finishTurn();
      toast(error instanceof Error ? error.message : "Couldn’t answer just now.");
    } finally {
      if (ticket.op === runtime.op) setSending(false);
    }
  };

  const replaceFrom = async (proposed: SolaceTurn[] | null, original: SolaceTurn[]) => {
    if (!proposed || runtime.busy) return null;
    if (!readySeat || readySeat.accountId !== accountRef.current || isPending) return null;
    if (!aiDispatchAllowed() || !accountRef.current) {
      toast("AI is turned off for this account.");
      return null;
    }
    const ticket = runtime.beginSend(".", true, aiGeneration(), useSolace.getState().conversationId, true);
    if (!ticket) return null;
    setSending(true);
    voiceGen.current += 1;
    ear.current?.abort();
    runtime.noteMic(false);
    setHearing(false);
    stopSpeaking();
    setVoicing(false);
    const sitting = explicitShareOnly(useSolace.getState().shared);
    const lastUser = [...proposed].reverse().find((turn) => turn.role === "user")?.content ?? "";
    const bound = {
      accountId: accountRef.current,
      generation: aiGeneration(),
      conversationId: useSolace.getState().conversationId,
      revision: useSolace.getState().revision,
      op: runtime.op,
      permitted: true,
    };
    let replyText = "";
    let acceptedReference: AcceptedReference | null = null;
    try {
      const gate = await runGuardedDispatch({
        bound,
        live: () => liveDispatch(bound),
        prepare: () => refreshAccess().then(() => undefined),
        dispatch: async () => {
          const readingNow = captureLiveReading(bound.accountId, authSessionRef.current, bound.conversationId, bound.generation);
          const prepared = prepareSolaceOutbound({
            ai: aiDispatchAllowed() && accountRef.current === bound.accountId,
            lookup: resonanceLookupEnabled(bound.accountId),
            reference: referenceCardsEnabled(bound.accountId),
            message: lastUser,
            revealed: readingNow?.snapshot.revealed,
            reading: readingNow,
          });
          if (!prepared) throw new Error("AI is turned off for this account.");
          const reply = await askSolaceSafe(sitting, focusNow(lastUser), proposed, bound.accountId, prepared.reading, prepared.resonance, prepared.reference);
          replyText = reply.text;
          acceptedReference = acceptClientReference(reply.reference);
        },
      });
      if (gate !== "sent" || !sameDispatch(bound, liveDispatch(bound)) || !validReply(replyText)) {
        const outcome = settleFailure(ticket, bound);
        return outcome === "failed" && gate === "sent" ? "invalid" : "stale";
      }
      const outcome = runtime.finishSend({
        ticket,
        liveGeneration: aiGeneration(),
        allowed: true,
        accountId: accountRef.current,
        conversationKey: useSolace.getState().conversationId,
        ok: true,
      });
      if (outcome !== "commit") return "stale" as const;
      undoRef.current = original;
      undoOwner.current = { accountId: accountRef.current, conversationId: bound.conversationId };
      setCanUndo(true);
      const replyKey = crypto.randomUUID();
      setMessages(commitReply(proposed, replyText, replyKey));
      publishReference(bound.accountId, bound.conversationId, replyKey, acceptedReference);
      return "commit" as const;
    } catch {
      const outcome = settleFailure(ticket, bound);
      return outcome === "failed" ? "invalid" : "stale";
    } finally {
      if (ticket.op === runtime.op) setSending(false);
    }
  };

  useEffect(() => {
    if (!acceptReplies.current) return;
    const last = useSolace.getState().messages.at(-1);
    if (!last || last.role !== "assistant") return;
    const effect = runtime.observeReply(last.id);
    setUnreadTick((value) => value + 1);
    if (effect === "ignore") return;
    if (effect === "silent") {
      finishTurn();
      return;
    }
    if (effect === "resume") {
      resumeListening(voiceGen.current);
      return;
    }
    const token = voiceGen.current;
    if (!canSpeakAloud()) {
      finishTurn();
      return;
    }
    const spoken = presentSolaceReply(last.content).text;
    setVoicing(true);
    setSpokenLine(spoken);
    setSpokenMark(null);
    setEarStatus("Speaking");
    markLatency("speech-prepared", "first");
    speakAloud(
      spoken,
      () => {
        setVoicing(false);
        if (!runtime.allowResume(token, voiceGen.current)) {
          setEarStatus("Idle");
          finishTurn();
          return;
        }
        resumeListening(token);
      },
      setSpokenMark,
    );
    // New replies only. History already on the thread is seeded when the account is ready.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, speakReplies, hydrated, user?.id]);

  const reportSave = async () => {
    const account = accountRef.current;
    const conversationId = useSolace.getState().conversationId;
    const result = await saveCurrentThread();
    if (accountRef.current !== account || useSolace.getState().conversationId !== conversationId) return "cancelled";
    if (result === "kept") {
      setEmptySaved(true);
      return result;
    }
    if (result === "saved" || result === "updated") {
      const remote = await flushAccountLibrary();
      if (accountRef.current !== account || useSolace.getState().conversationId !== conversationId) return "cancelled";
      const hereOnly = remote !== "synced";
      if (result === "updated") toast(hereOnly ? "Saved on this device. It has not reached your account yet." : "Journal entry updated");
      else toast(hereOnly ? "Saved on this device. It has not reached your account yet." : "Saved to the journal");
    }
    return result;
  };

  const commitEdit = () => {
    const pending = pendingEdit;
    const text = pending?.text.trim() ?? "";
    if (!pending || !text || sending) return;
    const original = useSolace.getState().messages;
    const proposed = proposeEdit(original, pending.id, text);
    if (!proposed) return;
    void (async () => {
      const outcome = await replaceFrom(proposed, original);
      if (outcome === "commit") setPendingEdit(null);
      else if (outcome && outcome !== "stale") toast("Solace didn’t answer. The conversation was not changed.");
    })();
  };

  const commitDelete = () => {
    const id = pendingDelete;
    if (!id || sending) return;
    const current = useSolace.getState().messages;
    const index = current.findIndex((item) => item.id === id);
    if (index < 0 || current[index]?.role !== "user") return;
    stopVoice();
    runtime.invalidate();
    undoRef.current = null;
    setCanUndo(false);
    const next = current.slice(0, index);
    setMessages(next);
    setPendingDelete(null);
    const saved = savedConversation(useSolace.getState().journalId);
    if (next.length === 0 && saved && saved.turns.length > 0) setEmptySaved(true);
  };

  const commitRegen = () => {
    const id = pendingRegen;
    if (!id || sending) return;
    const original = useSolace.getState().messages;
    const proposed = proposeRegen(original, id);
    if (!proposed) {
      toast("There's no message here to answer again.");
      setPendingRegen(null);
      return;
    }
    void (async () => {
      const outcome = await replaceFrom(proposed, original);
      if (outcome === "commit") setPendingRegen(null);
      else if (outcome && outcome !== "stale") toast("Solace didn’t answer. The conversation was not changed.");
    })();
  };

  const restorePrevious = () => {
    const previous = undoRef.current;
    const owner = undoOwner.current;
    if (!previous || sending) return;
    if (!owner || owner.accountId !== accountRef.current || owner.conversationId !== useSolace.getState().conversationId) {
      undoRef.current = null;
      undoOwner.current = null;
      setCanUndo(false);
      return;
    }
    runtime.invalidate();
    setMessages(previous);
    undoRef.current = null;
    undoOwner.current = null;
    setCanUndo(false);
  };

  const restoreSaved = () => {
    const saved = savedConversation(journalId);
    if (!saved) {
      setEmptySaved(false);
      return;
    }
    const sitting = useSolace.getState().shared;
    useSolace.getState().continueThread({
      journalId: saved.id,
      turns: saved.turns,
      title: sitting?.title,
      detail: sitting?.detail,
      source: saved.origin ?? sitting?.source ?? null,
    });
    undoRef.current = null;
    setCanUndo(false);
    setEmptySaved(false);
  };

  const readAloud = (text: string) => {
    if (surface === "none" || !canSpeakAloud()) return;
    voiceGen.current += 1;
    ear.current?.abort();
    runtime.noteMic(false);
    setHearing(false);
    setVoicing(true);
    setSpokenLine(text);
    setSpokenMark(null);
    const token = voiceGen.current;
    speakAloud(text, () => {
      if (voiceGen.current !== token) return;
      setVoicing(false);
    }, setSpokenMark);
  };

  const setSpeakReplies = (on: boolean) => {
    setSpeakRepliesState(on);
    runtime.setSpeakReplies(on);
    rememberSpeak(on);
    if (!on) {
      stopSpeaking();
      setVoicing(false);
    }
  };

  useEffect(() => {
    if (!ai || setup) bridge.current = null;
    else if (solaceChat || panel) bridge.current = null;
  }, [ai, setup, solaceChat, panel]);

  const setDockSpan = (span: DockSpan) => {
    setDockSpanState(span);
    try {
      window.localStorage.setItem("solace-dock-span", span);
    } catch {
      /* The size preference is optional. The conversation itself is stored separately. */
    }
  };

  const rememberAnchor = (next: AnchorPreference) => {
    setAnchorPref(next);
    try {
      window.localStorage.setItem("solace-anchor", JSON.stringify(next));
    } catch {
      /* Position is a preference. Losing it returns Solace to the default corner. */
    }
  };

  const rememberLock = (locked: boolean) => {
    setPositionLocked(locked);
    try {
      window.localStorage.setItem("solace-anchor-lock", locked ? "on" : "off");
    } catch {
      /* The lock is a preference. Losing it leaves the bubble free to drag. */
    }
  };

  const rememberFullWidth = (on: boolean) => {
    setFullWidth(on);
    try {
      window.localStorage.setItem("solace-dock-full", on ? "on" : "off");
    } catch {
      /* The width is a preference. Losing it returns the resting window to the corner. */
    }
  };

  const anchorSize = { width: 44, height: 44 };
  const restingBottom = 56;
  const keyboardShown = keyboardCovered > 160;
  const floor = anchorPref.free || dragPoint ? 0 : restingBottom;
  const aimBottom = typing
    ? (keyboardShown ? metrics.visualBottom : (lastKeyboardBottom.current ?? Math.round(metrics.height * 0.58)))
    : metrics.height - floor;
  const anchorInsets = {
    top: metrics.menu,
    right: 8,
    bottom: floor,
    left: 8,
  };
  const lockBottom = aimBottom;
  const anchorAt = dragPoint ?? placeAnchor({
    preference: anchorPref,
    viewport: { width: metrics.width, height: metrics.height },
    insets: anchorInsets,
    anchor: anchorSize,
  });
  const instrument = resolveInstrument(visibleInstrumentChoice(barStyle, isDeveloperEmail(user?.primaryEmail)), roomTheme);
  const keyboardDocked = typing && keyboardShown;
  const floatPlace = !keyboardDocked;
  const panelBottom = typing && keyboardDocked
    ? lockBottom
    : Math.min(metrics.height - floor, anchorAt.y + anchorSize.height + 6);
  const clearance = panelBottom - metrics.menu;
  const openHeight = Math.min(dockHeight, Math.max(anchorSize.height, clearance));
  const fittedHeight = keyboardDocked ? keyboardDockHeight(openHeight, Math.max(0, clearance)) : openHeight;
  const liveEdge = dragPoint
    ? preferenceFromPoint({
        x: dragPoint.x,
        y: dragPoint.y,
        viewport: { width: metrics.width, height: metrics.height },
        insets: anchorInsets,
        anchor: anchorSize,
      }).edge
    : anchorPref.edge;
  const placed = placePanel({
    anchor: { ...anchorAt, ...anchorSize, edge: liveEdge },
    viewport: { width: metrics.width, height: metrics.height },
    insets: { top: anchorInsets.top, bottom: anchorInsets.bottom, left: edgeLeft, right: edgeRight },
    panel: { width: dockWidth, height: fittedHeight },
    narrow: metrics.narrow,
  });
  const floated = placeFromAnchor({
    anchor: { ...anchorAt, ...anchorSize, edge: liveEdge },
    viewport: { width: metrics.width, height: metrics.height },
    insets: { top: anchorInsets.top, bottom: anchorInsets.bottom, left: edgeLeft, right: edgeRight },
    panel: { width: dockWidth, height: Math.min(dockHeight, Math.max(anchorSize.height, anchorAt.y + anchorSize.height - metrics.menu)) },
  });
  const restingWide = fullWidth && !typing;
  const wide = restingWide
    ? fullWidthRest({
        viewport: { width: metrics.width, height: metrics.height },
        topInset: metrics.menu,
        height: dockHeight,
        edge: liveEdge,
        anchor: anchorSize,
      })
    : null;
  const flushTop = Math.max(metrics.menu, lockBottom - fittedHeight);
  const seatedBubble = {
    x: liveEdge === "right" ? placed.left + placed.width - anchorSize.width : placed.left,
    y: flushTop + fittedHeight - anchorSize.height,
  };
  const seatedPanel = {
    ...placed,
    top: flushTop,
    bubble: seatedBubble,
  };
  const wallMounted = !dragPoint;
  const mount = <T extends { left: number; width: number }>(panel: T): T => wallMounted
    ? { ...panel, left: flushMountedLeft({ panel, edge: liveEdge, viewportWidth: metrics.width }) }
    : panel;
  const floatedOpen = mount(floated);
  const seatedShift = wallMounted ? flushMountedLeft({ panel: seatedPanel, edge: liveEdge, viewportWidth: metrics.width }) - seatedPanel.left : 0;
  const seatedOpen = {
    ...seatedPanel,
    left: seatedPanel.left + seatedShift,
    bubble: { ...seatedPanel.bubble, x: seatedPanel.bubble.x + seatedShift },
  };
  const opened = wide
    ? wide
    : floatPlace
      ? floatedOpen
      : typing
        ? seatedOpen
        : placed;
  const screenWide = popoutWidth == null && !wide;
  const screenLeft = Math.max(0, edgeLeft);
  const screenWidth = Math.max(anchorSize.width, metrics.width - screenLeft - Math.max(0, edgeRight));
  const panelAt = screenWide
    ? {
        ...opened,
        left: screenLeft,
        width: screenWidth,
        bubble: {
          x: liveEdge === "right" ? screenLeft + screenWidth - anchorSize.width : screenLeft,
          y: opened.bubble.y,
        },
      }
    : opened;
  const liveHeight = wide ? wide.height : floatPlace ? floated.height : fittedHeight;

  const seated = conversationReady({
    pending: isPending || !authSessionId,
    accountId: user?.id ?? null,
    sessionId: authSessionId,
    loadedAccountId: readySeat?.accountId ?? null,
    loadedSessionId: readySeat?.sessionId ?? null,
  });
  const presenceScope = seated && user?.id && readySeat ? `${user.id}:${readySeat.sessionId}` : "none";
  const presenceScopeRef = useRef(presenceScope);
  useEffect(() => {
    if (presenceScopeRef.current !== presenceScope) {
      releasePresence(presenceScopeRef.current);
      presenceScopeRef.current = presenceScope;
    }
  }, [presenceScope]);

  const alongside = () => {
    const dest = safeReturnPath(returnTo.current?.pathname ?? null);
    const search = returnTo.current?.search;
    returnTo.current = null;
    bridge.current = "compact";
    setPanel(true);
    setWantDock(true);
    const go = dest ? router.navigate({ to: dest, search: search as never }) : router.navigate({ to: "/" });
    void Promise.resolve(go).catch(() => {
      bridge.current = "page";
      setPanel(false);
    });
  };

  const expand = () => {
    returnTo.current = { pathname, search };
    bridge.current = "page";
    setPanel(false);
    void Promise.resolve(router.navigate({ to: "/solace" })).catch(() => {
      bridge.current = null;
      setPanel(true);
    });
  };

  const closePanel = () => {
    bridge.current = null;
    composerFocused.current = false;
    setTyping(false);
    setPanel(false);
    window.requestAnimationFrame(() => launcherRef.current?.focus());
  };

  const holdComposer = () => {
    window.clearTimeout(typingTimer.current);
    composerFocused.current = true;
    setTyping(true);
    const box = boxRef.current;
    box?.focus({ preventScroll: true });
    window.setTimeout(() => {
      window.clearTimeout(typingTimer.current);
      composerFocused.current = true;
      setTyping(true);
      box?.focus({ preventScroll: true });
    }, 40);
  };

  const openPanel = () => {
    runtime.markRead();
    setUnreadTick((value) => value + 1);
    composerFocused.current = true;
    setTyping(true);
    setPanel(true);
  };

  useEffect(() => {
    if (onSolace || !handsFree || typing) return;
    if (!hearing && !voicing) return;
    if (!panel && bridge.current !== "compact") return;
    if (bridge.current === "compact") bridge.current = null;
    composerFocused.current = false;
    const box = boxRef.current;
    if (box && document.activeElement === box) box.blur();
    setTyping(false);
    setPanel(false);
  }, [onSolace, handsFree, typing, hearing, voicing, panel]);

  useEffect(() => {
    if (!typing) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (panelRef.current?.contains(target) || launcherRef.current?.contains(target)) return;
      const startX = event.clientX;
      const startY = event.clientY;
      const end = (up: PointerEvent) => {
        document.removeEventListener("pointerup", end, true);
        document.removeEventListener("pointercancel", end, true);
        if (Math.hypot(up.clientX - startX, up.clientY - startY) > 8) return;
        composerFocused.current = false;
        setTyping(false);
        if (document.activeElement === boxRef.current) boxRef.current.blur();
      };
      document.addEventListener("pointerup", end, true);
      document.addEventListener("pointercancel", end, true);
    };
    document.addEventListener("pointerdown", onPointer, true);
    return () => document.removeEventListener("pointerdown", onPointer, true);
  }, [typing]);

  useEffect(() => {
    const stopDrag = () => {
      const drag = dragRef.current;
      if (!drag) return;
      window.clearTimeout(holdTimer.current);
      dragRef.current = null;
      suppressClick.current = true;
      const node = launcherRef.current;
      if (node?.hasPointerCapture(drag.id)) {
        try { node.releasePointerCapture(drag.id); } catch { /* The pointer already ended. */ }
      }
      setDragging(false);
      setDragPoint(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      stopDrag();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", stopDrag);
    window.addEventListener("orientationchange", stopDrag);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", stopDrag);
      window.removeEventListener("orientationchange", stopDrag);
    };
  }, []);

  useEffect(() => {
    const onSeat = (event: Event) => {
      const detail = (event as CustomEvent<{ x: number; y: number } | null>).detail;
      setCardSeat((current) => {
        if (!detail || typeof detail.x !== "number" || typeof detail.y !== "number") return current ? null : current;
        if (current && Math.abs(current.x - detail.x) < 0.5 && Math.abs(current.y - detail.y) < 0.5) return current;
        return { x: detail.x, y: detail.y };
      });
    };
    window.addEventListener("solace-card-seat", onSeat);
    return () => window.removeEventListener("solace-card-seat", onSeat);
  }, []);

  useEffect(() => {
    if (!panel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (document.querySelector("[role='dialog']")) return;
      closePanel();
    };
    window.addEventListener("keydown", onKey);
    const frame = window.requestAnimationFrame(() => boxRef.current?.focus({ preventScroll: true }));
    return () => {
      window.removeEventListener("keydown", onKey);
      window.cancelAnimationFrame(frame);
    };
  }, [panel]);

  const presence: PresenceMode = presenceFault ? "error" : sending ? "considering" : voicing ? "speaking" : hearing ? "listening" : earStatus === "Paused" ? "paused" : "idle";
  const showLauncher = Boolean(seated && user && ready && ai && !setup && !onSolace);
  const dockOpen = showLauncher && (panel || bridge.current === "compact");
  const homeBubble = !dockOpen
    ? anchorAt
    : floatPlace
      ? renderedLensBox({ panel: panelAt, edge: liveEdge, anchor: anchorSize })
      : panelAt.bubble;
  const shownBubble = !dockOpen && !dragPoint && cardSeat ? cardSeat : homeBubble;
  const socketRim = socketOnScreen({ x: shownBubble.x, y: shownBubble.y, size: anchorSize.width });
  const unsaved = threadNeedsSave(messages, journalId);

  const value: SessionValue = {
    draft,
    setDraft: writeDraft,
    sending,
    hearing,
    voicing,
    spokenMark,
    spokenLine,
    presence,
    earStatus,
    speakReplies,
    setSpeakReplies,
    canUndo,
    canSpeak,
    keyboardInset,
    unread: runtime.unread,
    panelOpen: panel,
    send: (spoken) => void send(spoken),
    listen,
    stopReading,
    positionLocked,
    readAloud,
    restorePrevious,
    reportSave,
    askEdit: (id, text) => setPendingEdit({ id, text }),
    askDelete: (id) => setPendingDelete(id),
    askRegen: (id) => setPendingRegen(id),
    askClear: () => setConfirmClear(true),
    alongside,
    expand,
    closePanel,
    openPanel,
    releaseKeyboard,
    dockSpan,
    setDockSpan,
    resetAnchor: () => rememberAnchor(DEFAULT_ANCHOR),
    seated,
    tableFocus: focusMode === "table",
    housingDrag: dragging,
    typing,
    noteComposer: (focused) => {
      window.clearTimeout(typingTimer.current);
      if (focused || bubbleSendArm.current !== null || sentFromBubble.current) {
        composerFocused.current = true;
        setTyping(true);
        setDimmed(false);
        if (!focused) boxRef.current?.focus({ preventScroll: true });
        return;
      }
      typingTimer.current = window.setTimeout(() => {
        if (threadHold.current || document.activeElement === boxRef.current) return;
        if (keyboardOpenRef.current) return;
        composerFocused.current = false;
        setTyping(false);
      }, 80);
    },
    holdHistory: (down) => {
      if (down) {
        if (!composerFocused.current) return;
        threadHold.current = true;
        setTyping(true);
        return;
      }
      threadHold.current = false;
      typingTimer.current = window.setTimeout(() => {
        if (threadHold.current || document.activeElement === boxRef.current) return;
        composerFocused.current = false;
        setTyping(false);
      }, 0);
    },
    presenceScope,
    persistFault,
    composerRef,
    boxRef,
    edge: liveEdge,
    instrument,
  };

  return (
    <SessionContext.Provider value={value}>
      {children}
      {showLauncher ? (
        <button
          ref={launcherRef}
          type="button"
          className="solace-launcher"
          data-presence={presence}
          data-dragging={dragging ? "true" : "false"}
          data-card-seat={!dockOpen && !dragPoint && cardSeat ? "true" : "false"}
          data-locked={typing ? (keyboardShown ? "true" : "ease") : "false"}
          data-housing={instrument}
          data-lens={dockOpen && instrument !== "obsidian" ? "room" : undefined}
          aria-label={draft.trim() && panel && typing ? "Send" : panel ? "Collapse Solace" : runtime.unread ? "Open Solace. A reply is ready." : "Open Solace"}
          aria-expanded={panel}
          aria-keyshortcuts="ArrowUp ArrowDown ArrowLeft ArrowRight Home F10"
          style={{ transform: `translate3d(${shownBubble.x}px, ${shownBubble.y}px, 0)`, ...deviceVars() }}
          onKeyDown={(event) => {
            if (event.key === "F10" || event.key === "ContextMenu") {
              event.preventDefault();
              setBubbleMenu(true);
              return;
            }
            const next = nudgeAnchor(anchorPrefRef.current, event.key);
            if (!next || typing || positionLocked || cardSeatRef.current) return;
            event.preventDefault();
            event.stopPropagation();
            rememberAnchor(next);
          }}
          onMouseDown={(event) => {
            if (event.button !== 0 || !draft.trim() || !panel || !typing) return;
            event.preventDefault();
          }}
          onPointerDown={(event) => {
            if (event.button === 0 && draft.trim() && panel && typing) {
              event.preventDefault();
              bubbleSendArm.current = event.pointerId;
              holdComposer();
              return;
            }
            bubbleSendArm.current = null;
            if (typing && keyboardShown || event.button !== 0) return;
            suppressClick.current = false;
            const node = event.currentTarget;
            node.setPointerCapture(event.pointerId);
            dragRef.current = { id: event.pointerId, x: event.clientX, y: event.clientY, ox: shownBubble.x, oy: shownBubble.y, moved: false, point: null };
            window.clearTimeout(holdTimer.current);
            holdTimer.current = window.setTimeout(() => {
              const drag = dragRef.current;
              if (!drag || drag.moved) return;
              suppressClick.current = true;
              if (voicingRef.current) stopReading(true);
              setBubbleMenu(true);
              setDragging(false);
            }, 480);
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            if (!drag || drag.id !== event.pointerId) return;
            const dx = event.clientX - drag.x;
            const dy = event.clientY - drag.y;
            if (!drag.moved && !dragExceeded(dx, dy)) return;
            window.clearTimeout(holdTimer.current);
            if (positionLocked) {
              drag.moved = true;
              suppressClick.current = true;
              return;
            }
            drag.moved = true;
            justDragged.current = true;
            setDragging(true);
            setBubbleMenu(false);
            const next = { x: drag.ox + dx, y: drag.oy + dy };
            const maxX = Math.max(0, metrics.width - anchorSize.width);
            const maxY = Math.max(metrics.menu, metrics.height - anchorSize.height);
            const point = {
              x: Math.min(maxX, Math.max(0, next.x)),
              y: Math.min(maxY, Math.max(anchorInsets.top, next.y)),
            };
            drag.point = point;
            setDragPoint(point);
          }}
          onPointerUp={(event) => {
            if (bubbleSendArm.current === event.pointerId) {
              bubbleSendArm.current = null;
              sentFromBubble.current = true;
              holdComposer();
              void send();
              window.setTimeout(() => { sentFromBubble.current = false; }, 0);
              return;
            }
            const drag = dragRef.current;
            window.clearTimeout(holdTimer.current);
            if (!drag || drag.id !== event.pointerId) return;
            dragRef.current = null;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
            setDragging(false);
            if (!drag.moved) return;
            suppressClick.current = true;
            justDragged.current = true;
            window.setTimeout(() => { justDragged.current = false; }, 700);
            setBubbleMenu(false);
            if (positionLocked || cardSeatRef.current) {
              setDragPoint(null);
              return;
            }
            const point = drag.point ?? { x: drag.ox, y: drag.oy };
            rememberAnchor({
              ...preferenceFromPoint({
                x: point.x,
                y: point.y,
                viewport: { width: metrics.width, height: metrics.height },
                insets: { ...anchorInsets, bottom: 0 },
                anchor: anchorSize,
              }),
              free: true,
            });
            setDragPoint(null);
          }}
          onPointerCancel={(event) => {
            if (bubbleSendArm.current === event.pointerId) bubbleSendArm.current = null;
            const drag = dragRef.current;
            window.clearTimeout(holdTimer.current);
            if (!drag || drag.id !== event.pointerId) return;
            dragRef.current = null;
            suppressClick.current = true;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* The pointer already ended. */ }
            }
            setDragging(false);
            setDragPoint(null);
          }}
          onLostPointerCapture={() => {
            const drag = dragRef.current;
            if (!drag) return;
            if (drag.moved) suppressClick.current = true;
            dragRef.current = null;
            setDragging(false);
            setDragPoint(null);
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            if (justDragged.current) return;
            if (voicingRef.current) stopReading(true);
            setBubbleMenu(true);
          }}
          onClick={() => {
            if (suppressClick.current) {
              suppressClick.current = false;
              return;
            }
            if (sentFromBubble.current) {
              sentFromBubble.current = false;
              holdComposer();
              return;
            }
            if (draft.trim() && panel && typing) {
              holdComposer();
              void send();
              return;
            }
            if (panel) {
              closePanel();
              return;
            }
            flushSync(() => openPanel());
            boxRef.current?.focus({ preventScroll: true });
          }}
        >
          <span className="solace-launcher__mark" aria-hidden />
          {!panel && runtime.unread ? <span className="solace-launcher__dot" aria-hidden /> : null}
          {hearing ? <span className="sr-only">Listening</span> : null}
        </button>
      ) : null}
      {showLauncher && !panel && hearing ? (
        <button
          ref={stopRef}
          type="button"
          className="solace-launcher__stop"
          style={{ transform: `translate3d(${shownBubble.x - 4}px, ${shownBubble.y - 28}px, 0)` }}
          onClick={() => listen()}
        >
          Stop
        </button>
      ) : null}
      {showLauncher && bubbleMenu ? (
        <div
          ref={menuRef}
          className="solace-anchor-menu"
          role="menu"
          aria-label="Solace options"
          style={{
            top: shownBubble.y > 240 ? undefined : shownBubble.y + anchorSize.height + 8,
            bottom: shownBubble.y > 240 ? metrics.height - shownBubble.y + 8 : undefined,
            left: Math.max(8, Math.min(shownBubble.x + anchorSize.width - 208, metrics.width - 216)),
          }}
        >
          <button type="button" role="menuitem" onClick={() => { setBubbleMenu(false); listen(); }}>{hearing ? "Pause listening" : "Speak"}</button>
          <label className="flex items-center justify-between gap-3">
            Read aloud
            <Switch checked={speakReplies} disabled={!canSpeakAloud()} aria-label="Read replies aloud" onCheckedChange={setSpeakReplies} />
          </label>
          <button type="button" role="menuitem" disabled={sending || (messages.length === 0 && !unsaved)} onClick={() => { setBubbleMenu(false); void reportSave(); }}>Save to journal</button>
          <button type="button" role="menuitem" disabled={(messages.length === 0 && !useSolace.getState().shared) || sending} onClick={() => { setBubbleMenu(false); setConfirmClear(true); }}>Clear the thread</button>
          <button type="button" role="menuitem" onClick={() => { setBubbleMenu(false); setFocusMode((mode) => (mode === "table" ? "chat" : "table")); }}>{focusMode === "table" ? "Read the conversation" : "Interact with the Table"}</button>
          <button type="button" role="menuitem" onClick={() => { setBubbleMenu(false); rememberReadingContext(user?.id ?? null, !readingShared); }}>{readingShared ? "Stop sharing the table" : "Share face-up cards"}</button>
          <button type="button" role="menuitem" onClick={() => { setBubbleMenu(false); setDockSpan(dockSpan === "conversation" ? "compact" : "conversation"); }}>{dockSpan === "conversation" ? "Make compact" : "Make taller"}</button>
          {!typing ? (
            <label className="flex items-center justify-between gap-3">
              Full width
              <Switch checked={fullWidth} aria-label="Full width chat" onCheckedChange={rememberFullWidth} />
            </label>
          ) : null}
          <button type="button" role="menuitem" onClick={() => { setBubbleMenu(false); setDockSpan(dockSpan === "voice" ? "compact" : "voice"); }}>{dockSpan === "voice" ? "Show transcript" : "Voice only"}</button>
          <button type="button" role="menuitem" onClick={() => { setBubbleMenu(false); expand(); }}>Expand</button>
          <label className="flex items-center justify-between gap-3">
            Lock position
            <Switch checked={positionLocked} aria-label="Lock Solace in place" onCheckedChange={rememberLock} />
          </label>
          <button type="button" role="menuitem" onClick={() => { setBubbleMenu(false); rememberLock(false); rememberAnchor(DEFAULT_ANCHOR); }}>Reset Solace position</button>
          <p className="text-xs text-subtle">{earStatus}</p>
        </div>
      ) : null}
      {dockOpen ? (
        <section
          ref={panelRef}
          className="solace-dock solace-dock--anchored"
          data-size={dockSpan}
          data-placement={panelAt.placement}
          data-edge={liveEdge}
          data-bar={instrument}
          data-collection={instrument === "obsidian" ? undefined : "room"}
          data-focus={focusMode}
          data-typing={typing ? "true" : "false"}
          data-pose={typing ? "housed" : "float"}
          data-span={wide ? "screen" : undefined}
          data-live="true"
          data-card-seat={cardSeat ? "true" : "false"}
          data-dragging={dragging ? "true" : "false"}
          data-locked={typing ? (keyboardShown ? "true" : "ease") : "false"}
          data-dim={focusMode === "chat" && dimmed && !typing ? "true" : "false"}
          aria-label={focusMode === "table" ? "Solace. The table underneath can be used." : "Solace conversation"}
          tabIndex={-1}
          style={{
            top: panelAt.top,
            left: panelAt.left,
            width: panelAt.width,
            height: liveHeight,
            bottom: "auto",
            right: "auto",
            ["--history-solid" as string]: `${Math.round(historyOpacity(typing ? historyTransparency : idleTransparency) * 100)}%`,
            ["--bubble-solid" as string]: `${Math.round(Math.min(0.92, historyOpacity(typing ? historyTransparency : idleTransparency) + (typing ? 0 : 0.5)) * 100)}%`,
            ["--history-fade" as string]: `${Math.round(Math.max(0, historyOpacity(typing ? historyTransparency : idleTransparency) - (typing ? 0.5 : 0.8)) * 100)}%`,
            ["--history-border" as string]: `${Math.round(historyOpacity(borderTransparency(typing ? historyTransparency : idleTransparency)) * 100)}%`,
            ...deviceVars(),
            ["--socket-size" as string]: `${socketRim.size}px`,
            ["--socket-x" as string]: `${socketRim.left}px`,
            ["--socket-y" as string]: `${socketRim.top}px`,
          }}
          onPointerDown={() => setDimmed(false)}
        >
          <div className="solace-dock__handle" aria-hidden />
          {persistFault ? <p className="px-3 py-1 text-xs text-red-300">{persistFault} This conversation is not stored on this device.</p> : null}
          {dockSpan === "voice" ? (
            <div className="solace-voice shrink-0">
              <p className="px-3 pt-1 text-sm text-muted">{earStatus}</p>
              <div className="flex items-center gap-2 px-3 pb-3">
                <button type="button" className="inline-flex size-11 items-center justify-center rounded-full border border-border" aria-label={voicing ? "Stop" : hearing ? "Pause listening" : "Speak"} aria-pressed={hearing || voicing} disabled={!voicing && (!canSpeak || sending)} onClick={voicing ? () => stopReading() : listen}>
                  {voicing ? <span className="solace-stop" /> : hearing ? <Square className="size-4" /> : <Mic className="size-4" />}
                </button>
                {voicing ? (
                  <button type="button" className="rounded-full border border-border px-3 py-2 text-sm" onClick={() => { stopSpeaking(); setVoicing(false); }}>
                    Stop playback
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <>
              <SolaceVow />
              <SolaceStage variant="dock" />
              <SolaceComposer variant="dock" />
            </>
          )}
        </section>
      ) : null}
      <Dialog open={legacyOffer} onOpenChange={(next) => !next && setLegacyOffer(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>A conversation on this device is not tied to an account</DialogTitle>
            <DialogDescription>
              {legacyHasActive
                ? "Restoring it associates that conversation with this account. This account already has a conversation, so the current one is kept aside on this device and the recovered one becomes the active conversation. Leave it stored if you do not want that."
                : "Restoring it associates that conversation with this account. Leaving it stored keeps it out of this conversation. There is no separate recovery if you later remove it from this account."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setLegacyOffer(false)}>Leave it stored</Button>
            <Button type="button" onClick={() => {
              if (!user?.id) return;
              const result = claimLegacyConversation(user.id, { replace: legacyHasActive });
              if (result.ok) {
                writeDraft(useSolace.getState().draft);
                setLegacyOffer(false);
                return;
              }
              if (result.reason !== "needs-choice") toast(result.reason);
            }}>{legacyHasActive ? "Replace with the recovered conversation" : "Restore into this account"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={pendingEdit != null} onOpenChange={(next) => {
        if (next) return;
        if (sending) runtime.invalidate();
        setPendingEdit(null);
        setSending(false);
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit this message?</DialogTitle>
            <DialogDescription>Solace will answer again from this message. Everything after it in the thread is removed.</DialogDescription>
          </DialogHeader>
          <Textarea value={pendingEdit?.text ?? ""} maxLength={NOTE_LIMIT} rows={4} className="min-h-28" aria-label="Edited message" onChange={(event) => setPendingEdit((current) => (current ? { ...current, text: event.target.value } : current))} />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setPendingEdit(null)}>Cancel</Button>
            <Button type="button" disabled={!pendingEdit?.text.trim() || sending} onClick={commitEdit}>{sending ? "Sending…" : "Save and continue"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={pendingDelete != null} onOpenChange={(next) => !next && setPendingDelete(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this message?</DialogTitle>
            <DialogDescription>The conversation returns to the point before this message. Later messages in the thread are removed.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setPendingDelete(null)}>Cancel</Button>
            <Button type="button" disabled={sending} onClick={commitDelete}>Delete</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={pendingRegen != null} onOpenChange={(next) => {
        if (next) return;
        if (sending) runtime.invalidate();
        setPendingRegen(null);
        setSending(false);
      }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ask Solace again?</DialogTitle>
            <DialogDescription>This reply is replaced. Everything after it in the thread is removed.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setPendingRegen(null)}>Cancel</Button>
            <Button type="button" disabled={sending} onClick={commitRegen}>{sending ? "Sending…" : "Regenerate"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={confirmClear} onOpenChange={(next) => !next && setConfirmClear(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Clear this thread?</DialogTitle>
            <DialogDescription>
              {messages.length === 0 && journalId
                ? "The journal entry still has the conversation you saved. Clearing this page leaves that entry and unlinks it from here."
                : unsaved
                  ? "This conversation is not saved. Clear it, or save it to the journal first."
                  : "The conversation leaves this page. A journal entry you already saved stays."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setConfirmClear(false)}>Cancel</Button>
            {unsaved && messages.length > 0 ? (
              <Button type="button" variant="secondary" onClick={() => void (async () => {
                const account = accountRef.current;
                const conversationId = useSolace.getState().conversationId;
                const result = await reportSave();
                if (result === "cancelled" || result === "kept" || accountRef.current !== account || useSolace.getState().conversationId !== conversationId) {
                  if (result === "kept") setConfirmClear(false);
                  return;
                }
                setConfirmClear(false);
                runtime.invalidate();
                clearMessages();
                clearReference();
              })()}>Save to journal</Button>
            ) : null}
            <Button type="button" onClick={() => {
              setConfirmClear(false);
              runtime.invalidate();
              undoRef.current = null;
              setCanUndo(false);
              clearMessages();
              clearReference();
            }}>Clear the thread</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={emptySaved} onOpenChange={(next) => !next && setEmptySaved(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>The saved conversation is still in the journal</DialogTitle>
            <DialogDescription>This page has no messages, so that journal entry was not changed and it was not deleted.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setEmptySaved(false)}>Keep editing</Button>
            <Button type="button" variant="secondary" onClick={() => { setJournalId(null); setEmptySaved(false); }}>Unlink this page</Button>
            <Button type="button" onClick={restoreSaved}>Restore saved conversation</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </SessionContext.Provider>
  );
}

async function askSolaceSafe(
  sitting: ReturnType<typeof explicitShareOnly>,
  focus: JournalFocus,
  history: { role: "user" | "assistant"; content: string }[],
  expectedAccount: string | null,
  reading: ReturnType<typeof captureLiveReading>,
  resonance?: ResonanceTurn,
  reference?: { show: true; focus: { deckId: string; cardId: string }[] },
  traceId?: string,
) {
  return askSolace({
    data: {
      name: "Solace",
      personality: "",
      context: sitting ? [sitting.title, sitting.detail].filter(Boolean).join("\n") : "",
      journal: journalForSolace(focus),
      messages: history.slice(-THREAD_LIMIT),
      expectedAccount: expectedAccount ?? undefined,
      reading: reading ?? undefined,
      ...(resonance ? { resonance } : {}),
      ...(reference ? { reference } : {}),
      ...(traceId ? { traceId } : {}),
    },
  });
}

function publishReference(accountId: string | null, conversationId: string, replyKey: string, reference: AcceptedReference | null) {
  if (!accountId || !replyKey || !reference) return;
  if (useSolace.getState().conversationId !== conversationId) return;
  if (!aiDispatchAllowed() || !referenceCardsEnabled(accountId) || !resonanceLookupEnabled(accountId)) return;
  bindReferenceAccount(accountId);
  bindReferenceConversation(conversationId);
  offerReference({ ...reference, accountId, conversationId, replyKey });
}

export function SolaceVow() {
  const vowAt = useSolace((state) => state.vowAt);
  const resumed = useSolace((state) => state.resumed);
  if (resumed === true || vowAt) return null;
  return (
      <label className="solace-dock__vow flex shrink-0 items-start gap-3 px-3 pt-3 text-sm leading-relaxed text-fg">
      <input type="checkbox" className="mt-1 size-4 accent-fg" checked={false} onChange={() => { if (!useSolace.getState().vowAt) useSolace.getState().acceptVow(); }} />
      <span>I vow that my interaction with Solace will be respectful towards her.</span>
    </label>
  );
}

function SolaceQuietNotes() {
  const session = useSolaceSession();
  const { user } = useCurrentUserState();
  const ai = useAiEnabled();
  const accountId = user?.id ?? null;
  const [rev, setRev] = useState(0);
  const [settledKey, setSettledKey] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<string | null>(null);
  const evidenceRef = useRef<string | null>(null);
  const proposalRef = useRef<unknown>(null);
  const peek = peekFaceUp();
  const faceKey = `${peek.readingId}:${peek.revision}:${peek.faces.map((face) => `${face.deckKey}\u001f${face.cardKey}\u001f${face.keywords ?? ""}\u001f${face.position}`).join("|")}`;

  useEffect(() => {
    const bump = () => setRev((value) => value + 1);
    window.addEventListener("solace-faces", bump);
    window.addEventListener("solace-reading-context", bump);
    document.addEventListener("visibilitychange", bump);
    document.addEventListener("focusin", bump);
    document.addEventListener("focusout", bump);
    return () => {
      window.removeEventListener("solace-faces", bump);
      window.removeEventListener("solace-reading-context", bump);
      document.removeEventListener("visibilitychange", bump);
      document.removeEventListener("focusin", bump);
      document.removeEventListener("focusout", bump);
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setSettledKey(faceKey), 800);
    return () => window.clearTimeout(timer);
  }, [faceKey]);

  useEffect(() => {
    const readingOn = readingContextEnabled(accountId);
    const lookupOn = resonanceLookupEnabled(accountId);
    const observationsOn = observationsEnabled(accountId);
    const suggestionsOn = suggestionsEnabled(accountId);
    const hidden = document.hidden;
    const modal = document.querySelector("[role='dialog']") != null;
    const composing = session.typing || document.activeElement === session.boxRef.current;
    const quiet = !ai || !readingOn || session.sending || session.hearing || session.voicing || session.housingDrag || composing || hidden || modal;
    if (settledKey !== faceKey || quiet) {
      setNote(null);
      setSuggestion(null);
      proposalRef.current = null;
      return;
    }
    const found = observationsOn ? localObservation(peekFaceUp().faces) : null;
    if (!found) {
      evidenceRef.current = null;
      setNote(null);
    } else {
      const decision = decideObservation({
        gates: {
          ai,
          reading: true,
          observations: true,
          lookup: lookupOn,
          foreground: true,
          quiet: false,
          busy: false,
          hearing: false,
          speaking: false,
          dragging: false,
          modal: false,
          composing: false,
          budgetLeft: 1,
          seen: false,
          evidenceIds: [found.key],
        },
        readingId: peek.readingId,
        evidenceKey: found.key,
        text: found.text,
        now: Date.now(),
        state: readObservationMemory(),
      });
      writeObservationMemory(decision.state);
      evidenceRef.current = found.key;
      setNote(decision.show);
    }
    if (!suggestionsOn) {
      proposalRef.current = null;
      setSuggestion(null);
      return;
    }
    const proposal = suggestForReading({
      readingId: peek.readingId,
      faces: peekFaceUp().faces.map((face) => ({ position: face.position })),
    });
    proposalRef.current = proposal;
    setSuggestion(proposal?.text ?? null);
  }, [accountId, ai, faceKey, peek.readingId, settledKey, rev, session.sending, session.hearing, session.voicing, session.housingDrag, session.typing, session.boxRef]);

  const composing = session.typing || (typeof document !== "undefined" && document.activeElement === session.boxRef.current);
  const showNote = Boolean(note) && observationsEnabled(accountId) && resonanceLookupEnabled(accountId) && readingContextEnabled(accountId);
  const showSuggestion = Boolean(suggestion) && suggestionsEnabled(accountId) && readingContextEnabled(accountId);
  const blocked = !ai || session.sending || session.hearing || session.voicing || session.housingDrag || composing || (typeof document !== "undefined" && document.hidden);
  if (blocked || (!showNote && !showSuggestion)) return null;
  return (
    <div className="grid gap-1" data-solace-quiet="true">
      {showNote ? (
        <p className="text-xs leading-snug text-subtle">
          {note}{" "}
          <button type="button" className="underline underline-offset-2" onClick={() => { if (note) session.setDraft(note); }}>Ask</button>
          {" "}
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={() => {
              const key = evidenceRef.current;
              if (key) writeObservationMemory(dismissObservation(readObservationMemory(), key));
              setNote(null);
            }}
          >Dismiss</button>
        </p>
      ) : null}
      {showSuggestion ? (
        <p className="text-xs leading-snug text-subtle">
          {suggestion}{" "}
          <button
            type="button"
            className="underline underline-offset-2"
            onClick={() => {
              const result = followSuggestion(proposalRef.current);
              if (result.draft) session.setDraft(result.draft);
            }}
          >Use this question</button>
        </p>
      ) : null}
    </div>
  );
}

export function SolaceStage({ variant, voice = false }: { variant: "page" | "dock"; voice?: boolean }) {
  const { presence, spokenLine, spokenMark, sending, canUndo, restorePrevious, askEdit, askDelete, askRegen, readAloud, seated, tableFocus, typing, holdHistory, presenceScope, send } = useSolaceSession();
  const messages = useSolace((state) => state.messages);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [air, setAir] = useState<AtmospherePrefs>(() => atmospherePrefs());
  const scroller = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const refresh = () => setAir(atmospherePrefs());
    window.addEventListener("solace-atmosphere", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("solace-atmosphere", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  const stick = useRef(true);
  const press = useRef({ y: 0, moved: false });
  useEffect(() => {
    if (!stick.current) return;
    if (variant === "dock") {
      const node = scroller.current;
      if (node) node.scrollTop = node.scrollHeight;
      return;
    }
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, sending, variant]);
  const thread = (
    <div className={cn("relative z-10 flex flex-col", variant === "dock" ? "min-h-full justify-end gap-1.5" : "gap-3")}>
      <SolaceQuietNotes />
      {messages.length === 0 && !sending ? <p className="solace-dock__threshold text-sm leading-relaxed text-muted">The threshold is open. Ask, or set down what is on your mind.</p> : null}
      {messages.map((turn) => {
        const open = menuId === turn.id;
        const keyboardView = variant === "dock" && typing;
        const showIcons = open && keyboardView;
        const shown = turn.role === "assistant" ? presentSolaceReply(turn.content).text : turn.content;
        const copyTurn = () => {
          const value = shown.trim();
          if (!value || !navigator.clipboard?.writeText) {
            toast("Couldn’t copy that");
            return;
          }
          void navigator.clipboard.writeText(value).then(() => toast("Copied")).catch(() => toast("Couldn’t copy that"));
        };
        return (
          <div key={turn.id} className={cn("flex w-full flex-col", turn.role === "user" ? "items-end" : "items-start")}>
            <div className={cn("flex max-w-full items-end gap-1", turn.role === "user" ? "flex-row-reverse" : "flex-row")}>
              <div
                role="button"
                tabIndex={0}
                aria-expanded={open}
                className={cn(
                  "text-left",
                  variant === "dock"
                    ? showIcons
                      ? turn.role === "assistant" ? "max-w-[calc(100%-6.75rem)] rounded-xl px-2.5 py-1.5 text-sm leading-snug" : "max-w-[calc(100%-3.25rem)] rounded-xl px-2.5 py-1.5 text-sm leading-snug"
                      : "max-w-[92%] rounded-xl px-2.5 py-1.5 text-sm leading-snug"
                    : "max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed",
                  turn.role === "user" ? "solace-bubble solace-bubble--user whitespace-pre-wrap bg-fg text-bg" : "solace-bubble solace-bubble--solace bg-surface text-fg shadow-border",
                )}
                onPointerDown={(event) => {
                  press.current = { y: event.clientY, moved: false };
                  if (keyboardView) event.preventDefault();
                }}
                onPointerMove={(event) => {
                  if (Math.abs(event.clientY - press.current.y) > 8) press.current.moved = true;
                }}
                onClick={() => {
                  if (press.current.moved || sending) return;
                  setMenuId(open ? null : turn.id);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  if (!sending) setMenuId(open ? null : turn.id);
                }}
              >
                {variant !== "dock" && turn.role === "assistant" ? <p className="mb-1 font-display text-base tracking-tight">Solace</p> : null}
                {turn.role === "assistant" ? <SolaceMarkdown text={shown} /> : turn.content}
                {turn.state === "interrupted" ? <span className="mt-1 block text-xs opacity-80">Not sent. You can retry it.</span> : null}
              </div>
              {showIcons ? (
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    className="inline-flex size-11 items-center justify-center rounded-full border border-border text-fg/80"
                    aria-label="Copy"
                    onPointerDown={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                    }}
                    onClick={copyTurn}
                  >
                    <Copy className="size-4" />
                  </button>
                  {turn.role === "assistant" ? (
                    <button
                      type="button"
                      className="inline-flex size-11 items-center justify-center rounded-full border border-border text-fg/80 disabled:opacity-40"
                      aria-label="Read aloud"
                      disabled={!canSpeakAloud()}
                      onPointerDown={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                      }}
                      onClick={() => readAloud(shown)}
                    >
                      <Volume2 className="size-4" />
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
            {open && !keyboardView ? (
              <div className="mt-1 flex flex-wrap gap-2">
                {turn.role === "user" ? (
                  <>
                    <button type="button" className="rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg" onClick={() => askEdit(turn.id, turn.content)}>Edit</button>
                    {turn.state === "interrupted" ? <button type="button" className="rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg" onClick={() => send(turn.content)}>Retry</button> : null}
                    <button type="button" className="rounded-full border border-border px-3 py-1 text-sm text-red-500 hover:text-red-400" onClick={() => askDelete(turn.id)}>Delete</button>
                  </>
                ) : (
                  <>
                    <button type="button" className="rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg disabled:opacity-40" disabled={!canSpeakAloud()} onClick={() => readAloud(shown)}>Read aloud</button>
                    <button type="button" className="rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg" onClick={() => askRegen(turn.id)}>Regenerate</button>
                  </>
                )}
              </div>
            ) : null}
          </div>
        );
      })}
      {sending ? <p className="sr-only">Solace is considering your message.</p> : null}
      {canUndo ? <button type="button" className="text-sm text-subtle underline underline-offset-4 disabled:opacity-40" disabled={sending} onClick={restorePrevious}>Restore previous version</button> : null}
      <div ref={endRef} />
    </div>
  );
  if (!seated) return null;
  if (voice) {
    return (
      <div className="solace-stage shrink-0" data-presence={presence} data-air="off">
        <SolacePresence key={presenceScope} scope={presenceScope} mode={presence} line={spokenLine} mark={spokenMark} />
      </div>
    );
  }
  if (variant === "dock") {
    return (
      <div
        ref={scroller}
        className="solace-dock__thread"
        inert={tableFocus && !typing ? true : undefined}
        onPointerDown={() => {
          holdHistory(true);
          const end = () => {
            holdHistory(false);
            window.removeEventListener("pointerup", end);
            window.removeEventListener("pointercancel", end);
          };
          window.addEventListener("pointerup", end);
          window.addEventListener("pointercancel", end);
        }}
        onScroll={(event) => {
          const node = event.currentTarget;
          stick.current = shouldFollowTranscript(node.scrollHeight - node.scrollTop - node.clientHeight);
        }}
      >
        {thread}
      </div>
    );
  }
  return (
    <div
      className="solace-stage mt-6"
      data-presence={presence}
      data-air={air.enabled && !air.readAlong ? "on" : "off"}
      style={{ ["--air-soft" as string]: `${air.softness}px`, ["--air-dim" as string]: String(air.dim) }}
    >
      <SolacePresence key={presenceScope} scope={presenceScope} mode={presence} line={spokenLine} mark={spokenMark} />
      <div className="solace-thread">
        <div className="solace-air" aria-hidden="true" />
        {thread}
      </div>
    </div>
  );
}

export function SolaceComposer({ variant }: { variant: "page" | "dock" }) {
  const session = useSolaceSession();
  const messages = useSolace((state) => state.messages);
  const journalId = useSolace((state) => state.journalId);
  const shared = useSolace((state) => state.shared);
  const unsaved = threadNeedsSave(messages, journalId);
  const [enterToSend, setEnterToSend] = useState(enterSends);
  useEffect(() => {
    const refresh = () => setEnterToSend(enterSends());
    window.addEventListener("solace-enter-send", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("solace-enter-send", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);
  useEffect(() => {
    if (!session.seated || (!session.hearing && session.keyboardInset === 0)) return;
    const frame = window.requestAnimationFrame(() => {
      if (variant === "dock") return;
      session.composerRef.current?.scrollIntoView({ block: "end", behavior: session.hearing ? "auto" : "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [session.draft, session.hearing, session.keyboardInset, variant, session.composerRef, session.seated]);
  if (!session.seated) return null;
  return (
    <form
      ref={session.composerRef}
      className={cn(
        variant === "page" && "sticky bottom-0 z-20 -mx-4 mt-6 scroll-mb-6 border-t border-border bg-bg/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm",
        variant === "dock" && "solace-dock__composer shrink-0 border-t border-border",
      )}
      style={variant === "page" && session.keyboardInset > 0 ? { transform: `translateY(-${session.keyboardInset}px)` } : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        session.send();
        if (variant !== "dock") return;
        const box = session.boxRef.current;
        session.noteComposer(true);
        box?.focus({ preventScroll: true });
        window.setTimeout(() => {
          box?.focus({ preventScroll: true });
          session.noteComposer(true);
        }, 40);
      }}
    >
      {variant === "dock" && session.positionLocked ? <Lock className="solace-dock__pin" strokeWidth={2} aria-hidden /> : null}
      {variant === "dock" && session.instrument === "obsidian" ? <ObsidianHousing /> : null}
      {variant === "dock" && session.instrument !== "obsidian" ? <InstrumentHousing id={session.instrument} /> : null}
      {variant === "dock" ? <div className="solace-dock__cradle" aria-hidden="true" /> : null}
      {variant === "page" ? (
        <div className="mb-2 flex justify-end">
          <button type="button" className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
            <ChevronUp className="size-3.5" />
            Top
          </button>
        </div>
      ) : null}
      <div className={cn(variant === "dock" && "solace-dock__controls relative z-[1] flex items-center gap-1.5")}>
        {variant === "dock" && session.edge !== "left" ? (
          <button type="button" className={cn("inline-flex size-11 shrink-0 items-center justify-center rounded-full disabled:opacity-30", session.hearing || session.voicing ? "text-fg" : "text-fg/40")} disabled={!session.voicing && (!session.canSpeak || session.sending)} aria-pressed={session.hearing || session.voicing} aria-label={session.voicing ? "Stop" : session.hearing ? "Pause listening" : "Speak"} onClick={session.voicing ? () => session.stopReading() : session.listen}>
            {session.voicing ? <span className="solace-stop" /> : session.hearing ? <Square className="size-3.5" /> : <Mic className="size-4" />}
          </button>
        ) : null}
        {variant === "dock" && session.edge === "left" && !enterToSend ? (
          <button
            type="submit"
            className="solace-dock__send inline-flex size-11 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
            disabled={!session.canSpeak || session.sending || !session.draft.trim()}
            aria-label={session.sending ? "Sending" : "Send"}
          >
            <Send className="size-4" />
          </button>
        ) : null}
        <Textarea
          ref={session.boxRef}
          value={session.draft}
          maxLength={NOTE_LIMIT}
          rows={variant === "dock" ? 1 : 3}
          className={variant === "dock" ? "max-h-24 min-h-10 w-auto min-w-0 flex-1 py-2" : "min-h-24"}
          placeholder={variant === "dock" ? "Chat" : "Write to Solace"}
          aria-label={variant === "dock" ? "Chat" : "Write to Solace"}
          disabled={!session.canSpeak}
          readOnly={session.hearing}
          inputMode={session.hearing ? "none" : "text"}
          onPointerDown={(event) => {
            if (session.hearing) {
              event.preventDefault();
              session.boxRef.current?.blur();
              return;
            }
            if (variant !== "dock") return;
            event.preventDefault();
            const x = window.scrollX;
            const y = window.scrollY;
            session.boxRef.current?.focus({ preventScroll: true });
            const restore = () => {
              if (window.scrollX !== x || window.scrollY !== y) window.scrollTo(x, y);
            };
            restore();
            window.requestAnimationFrame(restore);
            window.setTimeout(restore, 80);
            window.setTimeout(restore, 280);
            window.setTimeout(restore, 520);
          }}
          onFocus={() => {
            if (session.hearing) {
              session.boxRef.current?.blur();
              return;
            }
            if (variant === "dock") session.noteComposer(true);
            if (variant === "page") window.setTimeout(() => session.composerRef.current?.scrollIntoView({ block: "end" }), 280);
          }}
          onBlur={() => {
            if (variant === "dock") session.noteComposer(false);
          }}
          onChange={(event) => session.setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (!enterToSend || event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            session.send();
            session.noteComposer(true);
            session.boxRef.current?.focus({ preventScroll: true });
          }}
        />
        {variant === "dock" && session.edge !== "left" && !enterToSend ? (
          <button
            type="submit"
            className="solace-dock__send inline-flex size-11 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
            disabled={!session.canSpeak || session.sending || !session.draft.trim()}
            aria-label={session.sending ? "Sending" : "Send"}
          >
            <Send className="size-4" />
          </button>
        ) : null}
        {variant === "dock" && session.edge === "left" ? (
          <button type="button" className={cn("inline-flex size-11 shrink-0 items-center justify-center rounded-full disabled:opacity-30", session.hearing || session.voicing ? "text-fg" : "text-fg/40")} disabled={!session.voicing && (!session.canSpeak || session.sending)} aria-pressed={session.hearing || session.voicing} aria-label={session.voicing ? "Stop" : session.hearing ? "Pause listening" : "Speak"} onClick={session.voicing ? () => session.stopReading() : session.listen}>
            {session.voicing ? <span className="solace-stop" /> : session.hearing ? <Square className="size-3.5" /> : <Mic className="size-4" />}
          </button>
        ) : null}
      </div>
      {variant === "page" ? (
        <>
          <div className="mt-2 flex items-center justify-between gap-3">
            <Button type="button" variant="secondary" className="w-44 px-4" disabled={session.sending || (messages.length === 0 && !unsaved)} onClick={() => void session.reportSave()}>
              Save to journal
            </Button>
            <Button type="submit" className="w-44 px-4" disabled={!session.canSpeak || session.sending || !session.draft.trim()}>
              {session.sending ? "Sending…" : "Send"}
            </Button>
          </div>
          <div className="mt-10 mb-1 flex flex-wrap items-center gap-2">
            <button type="button" className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg disabled:opacity-40" disabled={!session.voicing && (!session.canSpeak || session.sending)} aria-pressed={session.hearing || session.voicing} onClick={session.voicing ? () => session.stopReading() : session.listen}>
              {session.voicing ? <span className="solace-stop" /> : session.hearing ? <Square className="size-3.5" /> : <Mic className="size-3.5" />}
              {session.voicing ? "Stop" : session.hearing ? "Listening" : "Speak"}
            </button>
            <span className={cn("text-sm tabular-nums", session.earStatus.startsWith("Sending") ? "text-fg" : "text-xs text-subtle")}>{session.earStatus}</span>
            <label className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1 text-sm text-fg/80">
              Read aloud
              <Switch checked={session.speakReplies} disabled={!canSpeakAloud()} aria-label="Read replies aloud" onCheckedChange={session.setSpeakReplies} />
            </label>
            <button type="button" className="rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg disabled:opacity-40" disabled={(messages.length === 0 && !shared) || session.sending} onClick={session.askClear}>
              Clear the thread
            </button>
          </div>
        </>
      ) : null}
    </form>
  );
}
