"use client";

import { useRouter, useRouterState } from "@tanstack/react-router";
import { ChevronUp, Mic, Square, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { toast } from "sonner";
import { SolaceMarkdown } from "@/components/solace-markdown";
import { SolacePresence, type PresenceMode } from "@/components/solace-presence";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { aiDispatchAllowed, aiGeneration, onAiStopped, useAiEnabled, useSetupRequired } from "@/lib/ai/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { flushAccountLibrary, useLibraryReady } from "@/lib/journal/sync";
import { atmospherePrefs, type AtmospherePrefs } from "@/lib/solace/atmosphere";
import { commitReply, conversationKey, proposeEdit, proposeRegen, validReply } from "@/lib/solace/conversation";
import { ConversationRuntime, withoutTailTurn } from "@/lib/solace/runtime";
import { explicitShareOnly } from "@/lib/solace/awareness";
import {
  canHear,
  canSpeakAloud,
  enterSends,
  handsFreeEnabled,
  hear,
  rememberSpeak,
  speakAloud,
  speakEnabled,
  stopSpeaking,
  type SpokenMark,
} from "@/lib/solace/speech";
import { askSolace } from "@/lib/solace/server";
import { bindSolaceAccount, useSolace, type SolaceTurn } from "@/lib/solace/store";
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
  composerRef: RefObject<HTMLFormElement | null>;
  boxRef: RefObject<HTMLTextAreaElement | null>;
};

const SessionContext = createContext<SessionValue | null>(null);

export function useSolaceSession() {
  const value = useContext(SessionContext);
  if (!value) throw new Error("Solace is not available here.");
  return value;
}

export function SolaceSessionProvider({ children }: { children: ReactNode }) {
  const runtime = useRef(new ConversationRuntime()).current;
  const { user } = useCurrentUserState();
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
  const shared = useSolace((state) => state.shared);
  const resumed = useSolace((state) => state.resumed);
  const vowAt = useSolace((state) => state.vowAt);
  const setMessages = useSolace((state) => state.setMessages);
  const clearMessages = useSolace((state) => state.clearMessages);
  const setJournalId = useSolace((state) => state.setJournalId);
  const [draft, setDraftState] = useState("");
  const [sending, setSending] = useState(false);
  const [hearing, setHearing] = useState(false);
  const [voicing, setVoicing] = useState(false);
  const [spokenMark, setSpokenMark] = useState<SpokenMark | null>(null);
  const [spokenLine, setSpokenLine] = useState("");
  const [presenceFault, setPresenceFault] = useState(false);
  const [earStatus, setEarStatus] = useState("Idle");
  const [speakReplies, setSpeakRepliesState] = useState(speakEnabled);
  const [canUndo, setCanUndo] = useState(false);
  const [panel, setPanel] = useState(false);
  const [wantDock, setWantDock] = useState(false);
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [hydrated, setHydrated] = useState(false);
  const [pendingEdit, setPendingEdit] = useState<{ id: string; text: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [pendingRegen, setPendingRegen] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [emptySaved, setEmptySaved] = useState(false);
  const [, setUnreadTick] = useState(0);
  const accountRef = useRef<string | null>(user?.id ?? null);
  accountRef.current = user?.id ?? null;
  const undoRef = useRef<SolaceTurn[] | null>(null);
  const ear = useRef<{ stop: () => void; abort: () => void } | null>(null);
  const voiceGen = useRef(0);
  const resumeTimer = useRef(0);
  const prefixRef = useRef("");
  const composerRef = useRef<HTMLFormElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  const bridge = useRef<"page" | "compact" | null>(null);
  const seeded = useRef(false);
  const acceptReplies = useRef(false);
  const threadKey = `${journalId ?? ""}|${shared?.title ?? ""}`;
  const seenThread = useRef<string | null>(null);
  const canSpeak = resumed === true || Boolean(vowAt);
  const held = ai && !setup ? bridge.current : null;
  const surface = solaceChat ? "page" : held === "page" ? "page" : panel || held === "compact" ? "compact" : "none";
  runtime.setHandsFree(handsFreeEnabled(user?.id ?? null));
  runtime.setSpeakReplies(speakReplies);

  const writeDraft = (value: string) => {
    runtime.setDraft(value);
    setDraftState(value);
  };

  const stopVoice = () => {
    voiceGen.current += 1;
    window.clearTimeout(resumeTimer.current);
    ear.current?.abort();
    ear.current = null;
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

  useEffect(() => {
    if (!hydrated) return;
    bindSolaceAccount(user?.id ?? null);
    runtime.setAccount(user?.id ?? null);
    const last = useSolace.getState().messages.at(-1);
    if (last?.role === "assistant") runtime.seedSpoken(last.id);
    acceptReplies.current = true;
    writeDraft(runtime.draft);
    stopVoice();
    setSending(false);
    setEarStatus("Idle");
    setUnreadTick((value) => value + 1);
    // The seat and the voice both belong to the account that is signed in now.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, user?.id]);

  useEffect(() => {
    if (!seeded.current) {
      seeded.current = true;
      const last = useSolace.getState().messages.at(-1);
      if (last?.role === "assistant") runtime.seedSpoken(last.id);
    }
  }, [runtime]);

  useEffect(() => {
    if (seenThread.current === null) {
      seenThread.current = threadKey;
      return;
    }
    if (seenThread.current === threadKey) return;
    seenThread.current = threadKey;
    runtime.retarget();
    const last = useSolace.getState().messages.at(-1);
    if (last?.role === "assistant") runtime.seedSpoken(last.id);
    stopVoice();
    setSending(false);
    setEarStatus("Idle");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadKey]);

  useEffect(() => {
    const result = runtime.setSurface(surface);
    if (result.voice === "stop") {
      stopVoice();
      setEarStatus("Idle");
    }
    setUnreadTick((value) => value + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [surface]);

  useEffect(() => onAiStopped(() => {
    runtime.invalidate();
    stopVoice();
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
    const onHide = () => {
      if (!document.hidden) return;
      runtime.noteMic(false);
      runtime.suspended = true;
      stopVoice();
      setEarStatus("Paused");
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [runtime]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => setKeyboardInset(Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)));
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);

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
      if (!runtime.allowResume(token, voiceGen.current)) return;
      if (!mayResume({
        enabled: handsFreeEnabled(accountRef.current) && !runtime.suspended,
        token,
        liveToken: voiceGen.current,
        visible: surface !== "none" && !document.hidden,
        authorized: canSpeak && aiDispatchAllowed(),
        busy: runtime.busy,
        speaking: voicing,
        listening: runtime.hearing,
      })) return;
      openEar(false);
    }, 300);
  };

  const openEar = (manual: boolean) => {
    if (runtime.requestMic(canSpeak && surface !== "none" && !document.hidden) !== "started") return;
    releaseKeyboard();
    setPresenceFault(false);
    const token = voiceGen.current;
    const accountAtStart = accountRef.current;
    prefixRef.current = runtime.draft.trim();
    const recognition = hear(
      (text, final) => {
        if (voiceGen.current !== token || accountRef.current !== accountAtStart || runtime.surface === "none") return;
        const combined = [prefixRef.current, text].filter(Boolean).join(" ").trim();
        writeDraft(combined);
        if (!final || !combined) return;
        void send(combined);
      },
      (reason) => {
        if (ear.current === recognition) ear.current = null;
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
      () => voiceGen.current === token && accountRef.current === accountAtStart && runtime.surface !== "none" && !document.hidden,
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
      runtime.suspended = true;
      voiceGen.current += 1;
      window.clearTimeout(resumeTimer.current);
      ear.current?.abort();
      setEarStatus("Paused");
      return;
    }
    stopSpeaking();
    setVoicing(false);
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

  const refreshAccess = () => Promise.race([flushAccountLibrary(), new Promise((resolve) => window.setTimeout(resolve, 1200))]);

  const send = async (spoken?: string) => {
    const note = (spoken ?? runtime.draft).trim();
    const state = useSolace.getState();
    if (!note || !(state.resumed || state.vowAt)) return;
    if (!aiDispatchAllowed()) {
      toast("AI is turned off for this account.");
      return;
    }
    const key = conversationKey(state.journalId, state.shared?.title);
    const ticket = runtime.beginSend(note, true, aiGeneration(), key);
    if (!ticket) return;
    writeDraft("");
    setSending(true);
    voiceGen.current += 1;
    ear.current?.abort();
    runtime.noteMic(false);
    setHearing(false);
    stopSpeaking();
    setVoicing(false);
    setEarStatus("Sending");
    setPresenceFault(false);
    undoRef.current = null;
    setCanUndo(false);
    const sitting = explicitShareOnly(state.shared);
    const prior = state.messages;
    const userTurn: SolaceTurn = { id: crypto.randomUUID(), role: "user", content: note };
    setMessages([...prior, userTurn]);
    try {
      await refreshAccess();
      const reply = await askSolaceSafe(sitting, focusNow(note), [...prior, { role: "user", content: note }]);
      const outcome = runtime.finishSend({
        ticket,
        liveGeneration: aiGeneration(),
        allowed: aiDispatchAllowed(),
        accountId: accountRef.current,
        conversationKey: conversationKey(useSolace.getState().journalId, useSolace.getState().shared?.title),
        ok: validReply(reply.text),
      });
      if (outcome === "stale" || outcome === "duplicate") return;
      if (outcome !== "commit") {
        setMessages(withoutTailTurn(useSolace.getState().messages, userTurn.id));
        writeDraft(note);
        if (!validReply(reply.text)) toast("The reply was quiet. Nothing was added.");
        return;
      }
      useSolace.getState().pushTurn("assistant", reply.text.trim(), "Solace");
    } catch (error) {
      const outcome = runtime.finishSend({
        ticket,
        liveGeneration: aiGeneration(),
        allowed: aiDispatchAllowed(),
        accountId: accountRef.current,
        conversationKey: conversationKey(useSolace.getState().journalId, useSolace.getState().shared?.title),
        ok: false,
      });
      if (outcome === "stale" || outcome === "duplicate") return;
      setMessages(withoutTailTurn(useSolace.getState().messages, userTurn.id));
      writeDraft(note);
      setPresenceFault(true);
      toast(error instanceof Error ? error.message : "Couldn’t answer just now.");
    } finally {
      if (ticket.op === runtime.op) setSending(false);
    }
  };

  const replaceFrom = async (proposed: SolaceTurn[] | null, original: SolaceTurn[]) => {
    if (!proposed || runtime.busy) return null;
    if (!aiDispatchAllowed()) {
      toast("AI is turned off for this account.");
      return null;
    }
    const key = conversationKey(useSolace.getState().journalId, useSolace.getState().shared?.title);
    const ticket = runtime.beginSend(".", true, aiGeneration(), key, true);
    if (!ticket) return null;
    setSending(true);
    voiceGen.current += 1;
    ear.current?.abort();
    runtime.noteMic(false);
    setHearing(false);
    stopSpeaking();
    setVoicing(false);
    const sitting = explicitShareOnly(useSolace.getState().shared);
    const lastUser = [...proposed].reverse().find((turn) => turn.role === "user")?.content;
    try {
      await refreshAccess();
      const reply = await askSolaceSafe(sitting, focusNow(lastUser), proposed);
      const outcome = runtime.finishSend({
        ticket,
        liveGeneration: aiGeneration(),
        allowed: aiDispatchAllowed(),
        accountId: accountRef.current,
        conversationKey: conversationKey(useSolace.getState().journalId, useSolace.getState().shared?.title),
        ok: validReply(reply.text),
      });
      if (outcome !== "commit") return outcome === "failed" ? "invalid" : "stale";
      undoRef.current = original;
      setCanUndo(true);
      setMessages(commitReply(proposed, reply.text, crypto.randomUUID()));
      return "commit" as const;
    } catch {
      const outcome = runtime.finishSend({
        ticket,
        liveGeneration: aiGeneration(),
        allowed: aiDispatchAllowed(),
        accountId: accountRef.current,
        conversationKey: key,
        ok: false,
      });
      return outcome === "stale" || outcome === "duplicate" ? "stale" : "invalid";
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
    if (effect === "ignore" || effect === "silent") return;
    if (effect === "resume") {
      resumeListening(voiceGen.current);
      return;
    }
    const token = voiceGen.current;
    if (!canSpeakAloud()) return;
    setVoicing(true);
    setSpokenLine(last.content);
    setSpokenMark(null);
    setEarStatus("Speaking");
    speakAloud(
      last.content,
      () => {
        setVoicing(false);
        if (!runtime.allowResume(token, voiceGen.current)) {
          setEarStatus("Idle");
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
    const result = await saveCurrentThread();
    if (result === "kept") {
      setEmptySaved(true);
      return result;
    }
    if (result === "saved" || result === "updated") {
      const remote = await flushAccountLibrary();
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
    if (!previous || sending) return;
    runtime.invalidate();
    setMessages(previous);
    undoRef.current = null;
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

  const alongside = () => {
    bridge.current = "compact";
    setPanel(true);
    setWantDock(true);
    if (window.history.length > 1) {
      router.history.back();
      return;
    }
    void router.navigate({ to: "/" });
  };

  const expand = () => {
    bridge.current = "page";
    setPanel(false);
    void router.navigate({ to: "/solace" });
  };

  const closePanel = () => {
    bridge.current = null;
    setPanel(false);
    window.requestAnimationFrame(() => launcherRef.current?.focus());
  };

  const openPanel = () => {
    runtime.markRead();
    setUnreadTick((value) => value + 1);
    setPanel(true);
  };

  useEffect(() => {
    if (!panel) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePanel();
    };
    window.addEventListener("keydown", onKey);
    panelRef.current?.focus();
    return () => window.removeEventListener("keydown", onKey);
  }, [panel]);

  const presence: PresenceMode = presenceFault ? "error" : sending ? "considering" : voicing ? "speaking" : hearing ? "listening" : earStatus === "Paused" ? "paused" : "idle";
  const showLauncher = Boolean(user && ready && ai && !setup && !onSolace);
  const dockOpen = showLauncher && (panel || bridge.current === "compact");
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
    composerRef,
    boxRef,
  };

  return (
    <SessionContext.Provider value={value}>
      {children}
      {showLauncher && !dockOpen ? (
        <button
          ref={launcherRef}
          type="button"
          className="solace-launcher"
          aria-label={runtime.unread ? "Open Solace. A reply is ready." : "Open Solace"}
          aria-expanded={false}
          onClick={openPanel}
        >
          <span className="solace-launcher__mark" aria-hidden />
          {runtime.unread ? <span className="solace-launcher__dot" aria-hidden /> : null}
        </button>
      ) : null}
      {dockOpen ? (
        <section
          ref={panelRef}
          className="solace-dock"
          aria-label="Solace"
          tabIndex={-1}
          style={keyboardInset > 0 ? { bottom: keyboardInset, maxHeight: `min(70dvh, calc(100dvh - ${keyboardInset + 12}px))` } : undefined}
        >
          <header className="flex items-center gap-2 border-b border-border px-3 py-2">
            <h2 className="min-w-0 flex-1 font-display text-lg tracking-tight">Solace</h2>
            <button type="button" className="rounded-full px-2 py-1 text-sm text-muted hover:text-fg" onClick={expand}>
              Expand
            </button>
            <button type="button" className="grid size-8 place-items-center rounded-full text-muted hover:text-fg" aria-label="Minimize Solace" onClick={closePanel}>
              <X className="size-4" />
            </button>
          </header>
          <SolaceVow />
          <SolaceStage variant="dock" />
          <SolaceComposer variant="dock" />
        </section>
      ) : null}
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
                const result = await reportSave();
                if (result === "cancelled" || result === "kept") {
                  if (result === "kept") setConfirmClear(false);
                  return;
                }
                setConfirmClear(false);
                runtime.invalidate();
                clearMessages();
              })()}>Save to journal</Button>
            ) : null}
            <Button type="button" onClick={() => {
              setConfirmClear(false);
              runtime.invalidate();
              undoRef.current = null;
              setCanUndo(false);
              clearMessages();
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
) {
  return askSolace({
    data: {
      name: "Solace",
      personality: "",
      context: sitting ? [sitting.title, sitting.detail].filter(Boolean).join("\n") : "",
      journal: journalForSolace(focus),
      messages: history.slice(-THREAD_LIMIT),
    },
  });
}

export function SolaceVow() {
  const vowAt = useSolace((state) => state.vowAt);
  const resumed = useSolace((state) => state.resumed);
  if (resumed === true || vowAt) return null;
  return (
    <label className="flex items-start gap-3 px-3 pt-3 text-sm leading-relaxed text-fg">
      <input type="checkbox" className="mt-1 size-4 accent-fg" checked={false} onChange={() => { if (!useSolace.getState().vowAt) useSolace.getState().acceptVow(); }} />
      <span>I vow that my interaction with Solace will be respectful towards her.</span>
    </label>
  );
}

export function SolaceStage({ variant }: { variant: "page" | "dock" }) {
  const { presence, spokenLine, spokenMark, sending, canUndo, restorePrevious, askEdit, askDelete, askRegen, readAloud } = useSolaceSession();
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
  useEffect(() => {
    if (variant === "dock") {
      const node = scroller.current;
      if (node) node.scrollTop = node.scrollHeight;
      return;
    }
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, sending, variant]);
  const thread = (
    <div className="relative z-10 flex flex-col gap-3">
      {messages.length === 0 && !sending ? <p className="text-sm leading-relaxed text-muted">The threshold is open. Ask, or set down what is on your mind.</p> : null}
      {messages.map((turn) => {
        const open = menuId === turn.id;
        return (
          <div key={turn.id} className={cn("flex flex-col", turn.role === "user" ? "items-end" : "items-start")}>
            <div
              role="button"
              tabIndex={0}
              aria-expanded={open}
              className={cn("max-w-[85%] rounded-2xl px-4 py-3 text-left text-sm leading-relaxed", turn.role === "user" ? "whitespace-pre-wrap bg-fg text-bg" : "bg-surface text-fg shadow-border")}
              onClick={() => { if (!sending) setMenuId(open ? null : turn.id); }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                if (!sending) setMenuId(open ? null : turn.id);
              }}
            >
              {turn.role === "assistant" ? <p className="mb-1 font-display text-base tracking-tight">Solace</p> : null}
              {turn.role === "assistant" ? <SolaceMarkdown text={turn.content} /> : turn.content}
            </div>
            {open ? (
              <div className="mt-1 flex flex-wrap gap-2">
                {turn.role === "user" ? (
                  <>
                    <button type="button" className="rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg" onClick={() => askEdit(turn.id, turn.content)}>Edit</button>
                    <button type="button" className="rounded-full border border-border px-3 py-1 text-sm text-red-500 hover:text-red-400" onClick={() => askDelete(turn.id)}>Delete</button>
                  </>
                ) : (
                  <>
                    <button type="button" className="rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg disabled:opacity-40" disabled={!canSpeakAloud()} onClick={() => readAloud(turn.content)}>Read aloud</button>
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
  if (variant === "dock") {
    return (
      <>
        <div className="solace-stage shrink-0" data-presence={presence} data-air="off">
          <SolacePresence mode={presence} line={spokenLine} mark={spokenMark} />
        </div>
        <div ref={scroller} className="relative min-h-0 flex-1 overflow-y-auto px-3 py-2">
          {thread}
        </div>
      </>
    );
  }
  return (
    <div
      className="solace-stage mt-6"
      data-presence={presence}
      data-air={air.enabled && !air.readAlong ? "on" : "off"}
      style={{ ["--air-soft" as string]: `${air.softness}px`, ["--air-dim" as string]: String(air.dim) }}
    >
      <SolacePresence mode={presence} line={spokenLine} mark={spokenMark} />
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
  const enterToSend = enterSends();
  useEffect(() => {
    if (!session.hearing && session.keyboardInset === 0) return;
    const frame = window.requestAnimationFrame(() => {
      if (variant === "dock") return;
      session.composerRef.current?.scrollIntoView({ block: "end", behavior: session.hearing ? "auto" : "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [session.draft, session.hearing, session.keyboardInset, variant, session.composerRef]);
  return (
    <form
      ref={session.composerRef}
      className={cn(
        variant === "page" && "sticky bottom-0 z-20 -mx-4 mt-6 scroll-mb-6 border-t border-border bg-bg/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm",
        variant === "dock" && "border-t border-border px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]",
      )}
      style={variant === "page" && session.keyboardInset > 0 ? { transform: `translateY(-${session.keyboardInset}px)` } : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        session.send();
      }}
    >
      {variant === "page" ? (
        <div className="mb-2 flex justify-end">
          <button type="button" className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>
            <ChevronUp className="size-3.5" />
            Top
          </button>
        </div>
      ) : null}
      <Textarea
        ref={session.boxRef}
        value={session.draft}
        maxLength={NOTE_LIMIT}
        rows={variant === "dock" ? 2 : 3}
        className={variant === "dock" ? "min-h-16" : "min-h-24"}
        placeholder="Write to Solace"
        aria-label="Write to Solace"
        disabled={!session.canSpeak || session.sending}
        readOnly={session.hearing}
        inputMode={session.hearing ? "none" : "text"}
        onPointerDown={(event) => {
          if (!session.hearing) return;
          event.preventDefault();
          session.boxRef.current?.blur();
        }}
        onFocus={() => {
          if (session.hearing) {
            session.boxRef.current?.blur();
            return;
          }
          if (variant === "page") window.setTimeout(() => session.composerRef.current?.scrollIntoView({ block: "end" }), 280);
        }}
        onChange={(event) => session.setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (!enterToSend || event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          session.send();
        }}
      />
      <div className="mt-2 flex items-center justify-between gap-3">
        <Button type="button" variant="secondary" className={cn(variant === "page" ? "w-44 px-4" : "px-3")} disabled={session.sending || (messages.length === 0 && !unsaved)} onClick={() => void session.reportSave()}>
          Save to journal
        </Button>
        <Button type="submit" className={cn(variant === "page" ? "w-44 px-4" : "px-3")} disabled={!session.canSpeak || session.sending || !session.draft.trim()}>
          {session.sending ? "Sending…" : "Send"}
        </Button>
      </div>
      <div className={cn("flex flex-wrap items-center gap-2", variant === "page" ? "mt-10 mb-1" : "mt-2")}>
        <button type="button" className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg disabled:opacity-40" disabled={!session.canSpeak || session.sending} aria-pressed={session.hearing} onClick={session.listen}>
          {session.hearing ? <Square className="size-3.5" /> : <Mic className="size-3.5" />}
          {session.hearing ? "Listening" : "Speak"}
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
    </form>
  );
}
