"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useBlocker } from "@tanstack/react-router";
import { ChevronDown, ChevronUp, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { AppShell } from "@/components/app-shell";
import { SolaceMarkdown } from "@/components/solace-markdown";
import { SolacePresence, type PresenceMode } from "@/components/solace-presence";
import { atmospherePrefs, type AtmospherePrefs } from "@/lib/solace/atmosphere";
import { ArtZoom } from "@/components/art-zoom";
import { MiniCard, VelomereBorder } from "@/components/tarot-card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { Label } from "@/components/ui/label";
import { listCards, listDecks, setActiveDeck } from "@/lib/cards/server";
import { applyStarterDecks, useJournal } from "@/lib/journal/store";
import { flushAccountLibrary } from "@/lib/journal/sync";
import type { CardOrigin, ConversationOrigin } from "@/lib/solace/origin";
import { setTableReturn } from "@/lib/table-return";
import { useSolace, type SolaceTurn } from "@/lib/solace/store";
import { askSolace } from "@/lib/solace/server";
import { aiDispatchAllowed, aiGeneration, onAiStopped } from "@/lib/ai/client";
import { conversationKey, proposeEdit, proposeRegen, settleReply, type PendingOperation } from "@/lib/solace/conversation";
import type { JournalFocus } from "@/lib/solace/journal-context";
import { journalForSolace, saveCurrentThread, savedConversation, threadNeedsSave } from "@/lib/solace/thread";
import { NOTE_LIMIT, THREAD_LIMIT } from "@/lib/solace/voice";
import {
  canHear,
  canSpeakAloud,
  enterSends,
  handsFreeEnabled,
  hear,
  speakAloud,
  speakEnabled,
  rememberSpeak,
  stopSpeaking,
  type SpokenMark,
} from "@/lib/solace/speech";
import { mayResume } from "@/lib/solace/voice-timing";
import { cn } from "@/lib/utils";

type WayBack =
  | { kind: "journal"; label: string; search: { deck?: number; card?: number; dream?: string; ritual?: string; reading?: string; chat?: string } }
  | { kind: "deck"; label: string; deckId: number; cardId: number }
  | { kind: "table"; label: string };

function wayBack(source: ConversationOrigin | null, journalId: string | null, resumed: boolean): WayBack | null {
  if (resumed && journalId) return { kind: "journal", label: "Back to this journal entry", search: { chat: journalId } };
  if (!source) return null;
  if (source.kind === "dream") return { kind: "journal", label: "Back to this dream", search: { dream: source.entryId } };
  if (source.kind === "ritual") return { kind: "journal", label: "Back to this ritual", search: { ritual: source.entryId } };
  if (source.kind !== "card") return null;
  const deckId = source.deckId != null && source.deckId > 0 ? source.deckId : null;
  const cardId = source.cardId > 0 ? source.cardId : null;
  if (source.from === "deck" && deckId && cardId) return { kind: "deck", label: "Back to this card", deckId, cardId };
  if (source.from === "flip" && !source.readingId) return { kind: "table", label: "Return to table" };
  if (deckId && cardId) {
    return {
      kind: "journal",
      label: "Back to this entry",
      search: { deck: deckId, card: cardId, ...(source.readingId ? { reading: source.readingId } : {}) },
    };
  }
  if (source.from === "flip") return { kind: "table", label: "Return to table" };
  return null;
}

export function SolacePage() {
  const messages = useSolace((s) => s.messages);
  const shared = useSolace((s) => s.shared);
  const pushTurn = useSolace((s) => s.pushTurn);
  const setMessages = useSolace((s) => s.setMessages);
  const setJournalId = useSolace((s) => s.setJournalId);
  const clearMessages = useSolace((s) => s.clearMessages);
  const journalId = useSolace((s) => s.journalId);
  const resumed = useSolace((s) => s.resumed);
  const vowAt = useSolace((s) => s.vowAt);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [returning, setReturning] = useState(false);
  const [remap, setRemap] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<string | null>(null);
  const [pendingEdit, setPendingEdit] = useState<{ id: string; text: string } | null>(null);
  const [pendingRegen, setPendingRegen] = useState<string | null>(null);
  const [canUndo, setCanUndo] = useState(false);
  const [emptySaved, setEmptySaved] = useState(false);
  const { user } = useCurrentUserState();
  const opRef = useRef(0);
  const revisionRef = useRef(0);
  const undoRef = useRef<SolaceTurn[] | null>(null);
  const busyRef = useRef(false);
  const accountRef = useRef<string | null>(user?.id ?? null);
  accountRef.current = user?.id ?? null;
  const unsaved = threadNeedsSave(messages, journalId);
  const unsavedRef = useRef(unsaved);
  unsavedRef.current = unsaved;
  const bypass = useRef(false);
  const blocker = useBlocker({
    shouldBlockFn: () => !bypass.current && unsavedRef.current,
    withResolver: true,
    enableBeforeUnload: () => !bypass.current && unsavedRef.current,
    disabled: !unsaved,
  });
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(speakEnabled);
  const enterToSend = enterSends();
  const [hearing, setHearing] = useState(false);
  const [voicing, setVoicing] = useState(false);
  const [spokenMark, setSpokenMark] = useState<SpokenMark | null>(null);
  const [spokenLine, setSpokenLine] = useState("");
  const [presenceFault, setPresenceFault] = useState(false);
  const [air, setAir] = useState<AtmospherePrefs>(() => atmospherePrefs());
  const [keyboardInset, setKeyboardInset] = useState(0);
  const [earStatus, setEarStatus] = useState("Idle");
  const endRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLFormElement>(null);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const spokenRef = useRef(messages[messages.length - 1]?.id ?? "");
  const handsFreeRef = useRef(false);
  const pausedRef = useRef(false);
  const speakingRef = useRef(false);
  const hearingRef = useRef(false);
  const resumeTimer = useRef(0);
  const startedListen = useRef(false);
  const voiceGen = useRef(0);
  const draftRef = useRef("");
  const prefixRef = useRef("");
  const ear = useRef<{ stop: () => void; abort: () => void } | null>(null);
  draftRef.current = draft;
  handsFreeRef.current = handsFreeEnabled(user?.id ?? null);
  const back = wayBack(shared?.source ?? null, journalId, resumed === true);
  const canSpeak = resumed === true || Boolean(vowAt);
  const vowed = Boolean(vowAt);
  const settled = (vowed || resumed === true) && messages.length > 0;
  const backBesideVow = !settled && !resumed && vowed && back != null;
  const threadKey = `${journalId ?? ""}|${shared?.title ?? ""}`;
  const seenThread = useRef(threadKey);

  useEffect(() => {
    opRef.current += 1;
    revisionRef.current += 1;
    undoRef.current = null;
    setCanUndo(false);
    busyRef.current = false;
    setSending(false);
    voiceGen.current += 1;
    window.clearTimeout(resumeTimer.current);
    ear.current?.abort();
    ear.current = null;
    hearingRef.current = false;
    speakingRef.current = false;
    stopSpeaking();
    setVoicing(false);
    setHearing(false);
    setEarStatus("Idle");
  }, [user?.id]);

  useEffect(() => onAiStopped(() => {
    voiceGen.current += 1;
    window.clearTimeout(resumeTimer.current);
    ear.current?.abort();
    ear.current = null;
    hearingRef.current = false;
    speakingRef.current = false;
    busyRef.current = false;
    stopSpeaking();
    setVoicing(false);
    setHearing(false);
    setSending(false);
    setEarStatus("Idle");
  }), []);

  useEffect(() => {
    if (seenThread.current === threadKey) return;
    seenThread.current = threadKey;
    opRef.current += 1;
    revisionRef.current += 1;
    undoRef.current = null;
    busyRef.current = false;
    setCanUndo(false);
    setSending(false);
    voiceGen.current += 1;
    window.clearTimeout(resumeTimer.current);
    ear.current?.abort();
    ear.current = null;
    hearingRef.current = false;
    setHearing(false);
    setEarStatus("Idle");
  }, [threadKey]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, sending]);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const update = () => {
      setKeyboardInset(Math.max(0, Math.round(window.innerHeight - viewport.height - viewport.offsetTop)));
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, []);

  useEffect(() => {
    if (!hearing && keyboardInset === 0) return;
    const frame = window.requestAnimationFrame(() => {
      composerRef.current?.scrollIntoView({ block: "end", behavior: hearing ? "auto" : "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [draft, hearing, keyboardInset]);

  const releaseKeyboard = () => {
    boxRef.current?.blur();
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) active.blur();
  };

  useEffect(() => {
    const onHide = () => {
      if (!document.hidden) return;
      voiceGen.current += 1;
      window.clearTimeout(resumeTimer.current);
      ear.current?.abort();
      ear.current = null;
      hearingRef.current = false;
      speakingRef.current = false;
      stopSpeaking();
      setVoicing(false);
      setHearing(false);
      setEarStatus("Paused");
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      voiceGen.current += 1;
      window.clearTimeout(resumeTimer.current);
      stopSpeaking();
      setVoicing(false);
      ear.current?.abort();
    };
  }, []);

  const resumeListening = (token: number) => {
    window.clearTimeout(resumeTimer.current);
    resumeTimer.current = window.setTimeout(() => {
      if (
        !mayResume({
          enabled: handsFreeRef.current && !pausedRef.current,
          token,
          liveToken: voiceGen.current,
          visible: !document.hidden,
          authorized: canSpeak,
          busy: busyRef.current,
          speaking: speakingRef.current,
          listening: hearingRef.current,
        })
      ) {
        return;
      }
      openEar(false);
    }, 300);
  };

  const openEar = (manual: boolean) => {
    if (hearingRef.current || ear.current || busyRef.current || speakingRef.current || !canSpeak || document.hidden) return;
    releaseKeyboard();
    setPresenceFault(false);
    const token = voiceGen.current;
    const accountAtStart = accountRef.current;
    prefixRef.current = draftRef.current.trim();
    const recognition = hear(
      (text, final) => {
        if (voiceGen.current !== token || accountRef.current !== accountAtStart) return;
        const combined = [prefixRef.current, text].filter(Boolean).join(" ").trim();
        setDraft(combined);
        if (!final) return;
        if (!combined) return;
        void send(combined);
      },
      (reason) => {
        if (ear.current === recognition) ear.current = null;
        hearingRef.current = false;
        setHearing(false);
        if (reason === "error") {
          pausedRef.current = true;
          setEarStatus("Microphone unavailable");
          if (manual) toast(canHear() ? "The microphone didn't open." : "This browser can't hear you yet.");
          return;
        }
        if (reason === "idle") setEarStatus("Idle");
        else if (reason === "closed") setEarStatus(pausedRef.current ? "Paused" : "Idle");
        else setEarStatus("Idle");
      },
      () => voiceGen.current === token && accountRef.current === accountAtStart && !document.hidden,
      (phase) => {
        if (voiceGen.current !== token) return;
        const next = phase.mode === "silence" ? `Sending in ${Math.max(0, phase.remainingMs / 1000).toFixed(1)}s` : "Listening";
        setEarStatus((current) => (current === next ? current : next));
      },
    );
    if (!recognition) {
      pausedRef.current = true;
      setEarStatus("Microphone unavailable");
      if (manual) toast(canHear() ? "The microphone didn't open." : "This browser can't hear you yet.");
      return;
    }
    ear.current = recognition;
    hearingRef.current = true;
    setHearing(true);
  };

  const listen = () => {
    if (hearingRef.current) {
      pausedRef.current = true;
      setEarStatus("Paused");
      voiceGen.current += 1;
      window.clearTimeout(resumeTimer.current);
      ear.current?.abort();
      return;
    }
    pausedRef.current = false;
    stopSpeaking();
    setVoicing(false);
    speakingRef.current = false;
    openEar(true);
  };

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
    if (!canSpeak || startedListen.current) return;
    startedListen.current = true;
    if (handsFreeRef.current && !pausedRef.current) openEar(false);
  }, [canSpeak]);

  useEffect(() => {
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant" || spokenRef.current === last.id) return;
    spokenRef.current = last.id;
    const token = voiceGen.current;
    if (speakReplies && canSpeakAloud()) {
      speakingRef.current = true;
      setVoicing(true);
      setSpokenLine(last.content);
      setSpokenMark(null);
      setEarStatus("Speaking");
      speakAloud(
        last.content,
        () => {
          speakingRef.current = false;
          setVoicing(false);
          if (voiceGen.current !== token || pausedRef.current) return;
          if (handsFreeRef.current) resumeListening(token);
          else setEarStatus("Idle");
        },
        setSpokenMark,
      );
      return;
    }
    if (handsFreeRef.current && !pausedRef.current) resumeListening(token);
  }, [messages, speakReplies]);

  const liveOperation = (): PendingOperation => ({
    id: opRef.current,
    accountId: accountRef.current,
    conversationKey: conversationKey(useSolace.getState().journalId, useSolace.getState().shared?.title),
    revision: revisionRef.current,
  });

  const beginOperation = () => {
    opRef.current += 1;
    return liveOperation();
  };

  const refreshAccess = () =>
    Promise.race([flushAccountLibrary(), new Promise((resolve) => window.setTimeout(resolve, 1200))]);

  const focusNow = (text?: string): JournalFocus => {
    const source = useSolace.getState().shared?.source;
    return {
      text,
      cardName: source?.kind === "card" ? source.cardName : undefined,
      readingId: source?.kind === "card" ? source.readingId ?? undefined : undefined,
      spreadName: useSolace.getState().shared?.title,
    };
  };

  const send = async (spoken?: string) => {
    const note = (spoken ?? draft).trim();
    const state = useSolace.getState();
    if (!note || sending || busyRef.current || !(state.resumed || state.vowAt)) return;
    if (!aiDispatchAllowed()) {
      toast("AI is turned off for this account.");
      return;
    }
    const epoch = aiGeneration();
    voiceGen.current += 1;
    ear.current?.abort();
    stopSpeaking();
    setVoicing(false);
    speakingRef.current = false;
    setEarStatus("Sending");
    undoRef.current = null;
    setCanUndo(false);
    busyRef.current = true;
    const operation = beginOperation();
    const sitting = state.shared;
    const prior = state.messages;
    setDraft("");
    setMenuId(null);
    setSending(true);
    setPresenceFault(false);
    const history = [...prior, { role: "user" as const, content: note }];
    pushTurn("user", note);
    try {
      await refreshAccess();
      if (operation.id !== opRef.current) return;
      const reply = await askSolace({
        data: {
          name: "Solace",
          personality: "",
          context: sitting ? [sitting.title, sitting.detail].filter(Boolean).join("\n") : "",
          journal: journalForSolace(focusNow(note)),
          messages: history.slice(-THREAD_LIMIT),
        },
      });
      if (aiGeneration() !== epoch || !aiDispatchAllowed()) {
        toast("That reply was set aside because AI was turned off.");
        return;
      }
      const settled = settleReply({
        operation,
        live: liveOperation(),
        proposed: [{ id: "pending", role: "user", content: note }],
        reply: reply.text,
        original: prior,
        id: crypto.randomUUID(),
      });
      if (settled.status !== "commit") {
        if (settled.reason === "invalid") toast("The reply was quiet. Nothing was added.");
        if (operation.id === opRef.current) setDraft(note);
        return;
      }
      pushTurn("assistant", settled.messages[settled.messages.length - 1]?.content ?? reply.text, "Solace");
    } catch (err) {
      if (operation.id !== opRef.current) return;
      setPresenceFault(true);
      toast(err instanceof Error ? err.message : "Couldn’t answer just now.");
      setDraft(note);
    } finally {
      if (operation.id === opRef.current) {
        busyRef.current = false;
        setSending(false);
      }
    }
  };

  const replaceFrom = async (proposed: SolaceTurn[] | null, original: SolaceTurn[]) => {
    if (!proposed || sending || busyRef.current) return null;
    if (!aiDispatchAllowed()) {
      toast("AI is turned off for this account.");
      return null;
    }
    const epoch = aiGeneration();
    busyRef.current = true;
    const operation = beginOperation();
    setSending(true);
    voiceGen.current += 1;
    ear.current?.abort();
    stopSpeaking();
    setVoicing(false);
    speakingRef.current = false;
    const sitting = useSolace.getState().shared;
    const lastUser = [...proposed].reverse().find((turn) => turn.role === "user")?.content;
    try {
      await refreshAccess();
      if (operation.id !== opRef.current) return "stale" as const;
      const reply = await askSolace({
        data: {
          name: "Solace",
          personality: "",
          context: sitting ? [sitting.title, sitting.detail].filter(Boolean).join("\n") : "",
          journal: journalForSolace(focusNow(lastUser)),
          messages: proposed.map((item) => ({ role: item.role, content: item.content })).slice(-THREAD_LIMIT),
        },
      });
      if (aiGeneration() !== epoch || !aiDispatchAllowed()) return "stale" as const;
      const settled = settleReply({
        operation,
        live: liveOperation(),
        proposed,
        reply: reply.text,
        original,
        id: crypto.randomUUID(),
      });
      if (settled.status !== "commit") return settled.reason;
      undoRef.current = original;
      setCanUndo(true);
      setMessages(settled.messages);
      revisionRef.current += 1;
      setMenuId(null);
      return "commit" as const;
    } catch {
      if (operation.id !== opRef.current) return "stale" as const;
      return "invalid" as const;
    } finally {
      if (operation.id === opRef.current) {
        busyRef.current = false;
        setSending(false);
      }
    }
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
    stopSpeaking();
    setVoicing(false);
    opRef.current += 1;
    revisionRef.current += 1;
    undoRef.current = null;
    setCanUndo(false);
    const next = current.slice(0, index);
    setMessages(next);
    setPendingDelete(null);
    setMenuId(null);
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
    opRef.current += 1;
    revisionRef.current += 1;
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

  const keep = () => {
    void reportSave();
  };

  const clear = () => {
    if (messages.length === 0 && !shared) return;
    setConfirmClear(true);
  };

  const placeOnTable = async (
    deckId: number,
    cardId: number,
    next?: { deckName: string; cardName: string; suit: string; rank: string; keywords: string; imageUrl: string | null },
  ) => {
    const source = useSolace.getState().shared?.source;
    if (!source || source.kind !== "card") return;
    await setActiveDeck({ data: { id: deckId } });
    const journal = useJournal.getState();
    applyStarterDecks([{ id: deckId, name: next?.deckName || (source.kind === "card" ? source.deckName : "") }]);
    journal.ensureActiveLook(deckId);
    journal.setActiveDeckId(deckId);
    if (next) {
      useSolace.getState().setSource({
        ...source,
        deckId,
        deckName: next.deckName,
        cardId,
        cardName: next.cardName,
        suit: next.suit,
        rank: next.rank,
        keywords: next.keywords,
        imageUrl: next.imageUrl,
      });
      if (source.readingId) {
        journal.alignReading(source.readingId, {
          deckId,
          deckName: next.deckName,
          cardId,
          cardName: next.cardName,
          suit: next.suit,
          rank: next.rank,
          keywords: next.keywords,
        });
      }
    }
    const face = useSolace.getState().shared?.source;
    const origin = face && face.kind === "card" ? face : source;
    setTableReturn({
      deckId,
      cardId,
      orientation: origin.orientation === "reversed" ? "reversed" : "upright",
      pulledAt: origin.pulledAt,
      question: origin.question,
      readingId: origin.readingId,
    });
    await queryClient.invalidateQueries({ queryKey: ["decks"] });
    await queryClient.invalidateQueries({ queryKey: ["cards"] });
    void navigate({ to: "/" });
  };

  const beginTable = async () => {
    const source = useSolace.getState().shared?.source;
    if (!source || source.kind !== "card") {
      void navigate({ to: "/" });
      return;
    }
    const deckId = source.deckId != null && source.deckId > 0 ? source.deckId : null;
    const cardId = source.cardId > 0 ? source.cardId : null;
    if (!deckId || !cardId) {
      bypass.current = false;
      setRemap(true);
      return;
    }
    setReturning(true);
    try {
      const cards = await listCards({ data: { deckId } });
      if (!cards.some((card) => card.id === cardId)) {
        bypass.current = false;
        setRemap(true);
        return;
      }
      await placeOnTable(deckId, cardId);
    } catch {
      bypass.current = false;
      setRemap(true);
    } finally {
      setReturning(false);
    }
  };

  const leave = () => {
    if (!back) return;
    bypass.current = true;
    if (back.kind === "table") {
      void beginTable();
      return;
    }
    if (back.kind === "deck") {
      void navigate({ to: "/deck/$deckId", params: { deckId: String(back.deckId) }, search: { card: back.cardId } });
      return;
    }
    void navigate({ to: "/journal", search: back.search });
  };

  const askLeave = () => {
    if (threadNeedsSave(useSolace.getState().messages, useSolace.getState().journalId)) {
      setConfirmLeave(true);
      return;
    }
    leave();
  };

  const stayHere = () => {
    setConfirmLeave(false);
    if (blocker.status === "blocked") blocker.reset?.();
  };

  const depart = () => {
    setConfirmLeave(false);
    bypass.current = true;
    if (blocker.status === "blocked") blocker.proceed?.();
    else leave();
  };

  const goBack = () => {
    if (returning) return;
    askLeave();
  };

  useEffect(() => {
    if (blocker.status === "blocked") setConfirmLeave(true);
  }, [blocker.status]);

  const presence: PresenceMode = presenceFault
    ? "error"
    : sending
      ? "considering"
      : voicing
        ? "speaking"
        : hearing
          ? "listening"
          : earStatus === "Paused"
            ? "paused"
            : "idle";

  return (
    <AppShell>
      <div>
        <h1 className="font-display text-4xl font-medium tracking-tight">Solace</h1>
        {settled ? (
          back ? (
            <div className="mt-4 flex justify-end">
              <button
                type="button"
                className="shrink-0 rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg disabled:opacity-40"
                disabled={returning}
                onClick={goBack}
              >
                {back.label}
              </button>
            </div>
          ) : null
        ) : (
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">
            Write what you’re sitting with. The thread stays on this phone until you save it.
          </p>
        )}
        {settled || resumed ? null : vowed ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <label className="flex min-w-0 items-start gap-2 text-xs leading-snug text-subtle">
              <input
                type="checkbox"
                className="mt-0.5 size-3.5 accent-fg"
                checked
                disabled
              />
              <span>I vow that my interaction with Solace will be respectful towards her.</span>
            </label>
            {back ? (
              <button
                type="button"
                className="shrink-0 rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg disabled:opacity-40"
                disabled={returning}
                onClick={goBack}
              >
                {back.label}
              </button>
            ) : null}
          </div>
        ) : (
          <label className="mt-6 flex items-start gap-3 text-sm leading-relaxed text-fg">
            <input
              type="checkbox"
              className="mt-1 size-4 accent-fg"
              checked={false}
              onChange={() => {
                if (!vowAt) useSolace.getState().acceptVow();
              }}
            />
            <span>I vow that my interaction with Solace will be respectful towards her.</span>
          </label>
        )}
      </div>

      {shared || (back && !backBesideVow) ? (
        <div className="mt-4 rounded-xl bg-surface px-4 py-3 shadow-border">
          {back && !backBesideVow && !settled ? (
            <div className="mb-3 flex justify-end">
              <button
                type="button"
                className="rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg disabled:opacity-40"
                disabled={returning}
                onClick={goBack}
              >
                {back.label}
              </button>
            </div>
          ) : null}
          {shared?.source ? <SittingArt source={shared.source} compact={canSpeak} /> : null}
          {shared ? <p className={cn("text-sm text-fg", shared.source && "mt-3")}>Sitting with {shared.title}</p> : null}
          {shared?.detail ? (
            canSpeak ? (
              <div className="mt-3 border-t border-border pt-2">
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 py-1 text-left"
                  aria-expanded={detailsOpen}
                  onClick={() => setDetailsOpen((open) => !open)}
                >
                  <span className="font-display text-sm tracking-tight text-fg">Details</span>
                  <ChevronDown className={cn("size-4 shrink-0 text-subtle transition-transform", detailsOpen && "rotate-180")} />
                </button>
                {detailsOpen ? (
                  <p className="mt-1 max-h-28 overflow-y-auto text-xs leading-relaxed whitespace-pre-wrap text-muted">
                    {shared.detail}
                  </p>
                ) : null}
              </div>
            ) : (
              <p className="mt-2 max-h-28 overflow-y-auto text-xs leading-relaxed whitespace-pre-wrap text-muted">
                {shared.detail}
              </p>
            )
          ) : null}
        </div>
      ) : null}

      <div
        className="solace-stage mt-6"
        data-presence={presence}
        data-air={air.enabled && !air.readAlong ? "on" : "off"}
        style={{ ["--air-soft" as string]: `${air.softness}px`, ["--air-dim" as string]: String(air.dim) }}
      >
        <SolacePresence mode={presence} line={spokenLine} mark={spokenMark} />
        <div className="solace-thread">
          <div className="solace-air" aria-hidden="true" />
          <div className="relative z-10 flex flex-col gap-3">
        {messages.length === 0 && !sending && !settled ? (
          <p className="text-sm leading-relaxed text-muted">The threshold is open. Ask, or set down what is on your mind.</p>
        ) : null}
        {messages.map((turn) => {
          const open = menuId === turn.id;
          return (
            <div key={turn.id} className={cn("flex flex-col", turn.role === "user" ? "items-end" : "items-start")}>
              <div
                role="button"
                tabIndex={0}
                aria-expanded={open}
                className={cn(
                  "max-w-[85%] rounded-2xl px-4 py-3 text-left text-sm leading-relaxed",
                  turn.role === "user" ? "whitespace-pre-wrap bg-fg text-bg" : "bg-surface text-fg shadow-border",
                )}
                onClick={() => {
                  if (sending) return;
                  setMenuId(open ? null : turn.id);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  if (sending) return;
                  setMenuId(open ? null : turn.id);
                }}
              >
                {turn.role === "assistant" ? <p className="mb-1 font-display text-base tracking-tight">Solace</p> : null}
                {turn.role === "assistant" ? <SolaceMarkdown text={turn.content} /> : turn.content}
              </div>
              {open ? (
                <div className="mt-1 flex gap-2">
                  {turn.role === "user" ? (
                    <>
                      <button
                        type="button"
                        className="rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg"
                        onClick={() => setPendingEdit({ id: turn.id, text: turn.content })}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="rounded-full border border-border px-3 py-1 text-sm text-red-500 hover:text-red-400"
                        onClick={() => setPendingDelete(turn.id)}
                      >
                        Delete
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        className="rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg disabled:opacity-40"
                        disabled={!canSpeakAloud()}
                        onClick={() => {
                          voiceGen.current += 1;
                          ear.current?.abort();
                          speakingRef.current = true;
                          setVoicing(true);
                          setSpokenLine(turn.content);
                          setSpokenMark(null);
                          speakAloud(
                            turn.content,
                            () => {
                              speakingRef.current = false;
                              setVoicing(false);
                            },
                            setSpokenMark,
                          );
                        }}
                      >
                        Read aloud
                      </button>
                      <button
                        type="button"
                        className="rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg"
                        onClick={() => setPendingRegen(turn.id)}
                      >
                        Regenerate
                      </button>
                    </>
                  )}
                </div>
              ) : null}
            </div>
          );
        })}
        {sending ? <p className="sr-only">Solace is considering your message.</p> : null}
        {canUndo ? (
          <button type="button" className="text-sm text-subtle underline underline-offset-4 disabled:opacity-40" disabled={sending} onClick={restorePrevious}>
            Restore previous version
          </button>
        ) : null}
        <div ref={endRef} />
          </div>
        </div>
      </div>

      <form
        ref={composerRef}
        className="sticky bottom-0 z-20 -mx-4 mt-6 scroll-mb-6 border-t border-border bg-bg/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur-sm"
        style={keyboardInset > 0 ? { transform: `translateY(-${keyboardInset}px)` } : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          void send();
        }}
      >
        <div className="mb-2 flex justify-end">
          <button
            type="button"
            className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
          >
            <ChevronUp className="size-3.5" />
            Top
          </button>
        </div>
        <Textarea
          ref={boxRef}
          value={draft}
          maxLength={NOTE_LIMIT}
          rows={3}
          className="min-h-24"
          placeholder="Write to Solace"
          aria-label="Write to Solace"
          disabled={!canSpeak || sending}
          readOnly={hearing}
          inputMode={hearing ? "none" : "text"}
          onPointerDown={(event) => {
            if (!hearing) return;
            event.preventDefault();
            boxRef.current?.blur();
          }}
          onFocus={() => {
            if (hearing) {
              boxRef.current?.blur();
              return;
            }
            window.setTimeout(() => composerRef.current?.scrollIntoView({ block: "end" }), 280);
          }}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (!enterToSend || event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
            event.preventDefault();
            void send();
          }}
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="secondary"
            className="w-44 px-4"
            disabled={sending || (messages.length === 0 && !unsaved)}
            onClick={keep}
          >
            Save to journal
          </Button>
          <Button type="submit" className="w-44 px-4" disabled={!canSpeak || sending || !draft.trim()}>
            {sending ? "Sending…" : "Send"}
          </Button>
        </div>
        <div className="mt-10 mb-1 flex flex-wrap items-center gap-2">
          <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg disabled:opacity-40"
              disabled={!canSpeak || sending}
              aria-pressed={hearing}
              onClick={listen}
            >
              {hearing ? <Square className="size-3.5" /> : <Mic className="size-3.5" />}
              {hearing ? "Listening" : "Speak"}
            </button>
            <span className={cn("text-sm tabular-nums", earStatus.startsWith("Sending") ? "text-fg" : "text-xs text-subtle")}>{earStatus}</span>
            <label className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1 text-sm text-fg/80">
              Read aloud
              <Switch
                checked={speakReplies}
                disabled={!canSpeakAloud()}
                aria-label="Read replies aloud"
                onCheckedChange={(on) => {
                  setSpeakReplies(on);
                  rememberSpeak(on);
                  if (!on) {
                    stopSpeaking();
                    setVoicing(false);
                    speakingRef.current = false;
                  }
                }}
              />
            </label>
            <button
              type="button"
              className="rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg disabled:opacity-40"
              disabled={(messages.length === 0 && !shared) || sending}
              onClick={clear}
            >
              Clear the thread
            </button>
        </div>
      </form>
      <Dialog
        open={pendingEdit != null}
        onOpenChange={(next) => {
          if (next) return;
          if (sending) {
            opRef.current += 1;
            revisionRef.current += 1;
            busyRef.current = false;
            setSending(false);
          }
          setPendingEdit(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit this message?</DialogTitle>
            <DialogDescription>Solace will answer again from this message. Everything after it in the thread is removed.</DialogDescription>
          </DialogHeader>
          <Textarea
            value={pendingEdit?.text ?? ""}
            maxLength={NOTE_LIMIT}
            rows={4}
            className="min-h-28"
            aria-label="Edited message"
            onChange={(event) => setPendingEdit((current) => (current ? { ...current, text: event.target.value } : current))}
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setPendingEdit(null)}>
              Cancel
            </Button>
            <Button type="button" disabled={!pendingEdit?.text.trim() || sending} onClick={commitEdit}>
              {sending ? "Sending…" : "Save and continue"}
            </Button>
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
            <Button type="button" variant="ghost" onClick={() => setPendingDelete(null)}>
              Cancel
            </Button>
            <Button type="button" disabled={sending} onClick={commitDelete}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={pendingRegen != null}
        onOpenChange={(next) => {
          if (next) return;
          if (sending) {
            opRef.current += 1;
            revisionRef.current += 1;
            busyRef.current = false;
            setSending(false);
          }
          setPendingRegen(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ask Solace again?</DialogTitle>
            <DialogDescription>This reply is replaced. Everything after it in the thread is removed.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setPendingRegen(null)}>
              Cancel
            </Button>
            <Button type="button" disabled={sending} onClick={commitRegen}>
              {sending ? "Sending…" : "Regenerate"}
            </Button>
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
            <Button type="button" variant="ghost" onClick={() => setConfirmClear(false)}>
              Cancel
            </Button>
            {unsaved && messages.length > 0 ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  void (async () => {
                    const result = await reportSave();
                    if (result === "cancelled" || result === "kept") {
                      if (result === "kept") setConfirmClear(false);
                      return;
                    }
                    setConfirmClear(false);
                    opRef.current += 1;
                    revisionRef.current += 1;
                    clearMessages();
                  })();
                }}
              >
                Save to journal
              </Button>
            ) : null}
            <Button
              type="button"
              onClick={() => {
                setConfirmClear(false);
                opRef.current += 1;
                revisionRef.current += 1;
                undoRef.current = null;
                setCanUndo(false);
                clearMessages();
              }}
            >
              Clear the thread
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={confirmLeave} onOpenChange={(next) => !next && stayHere()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Update this chat?</DialogTitle>
            <DialogDescription>
              {messages.length === 0 && journalId
                ? "The journal entry still has the conversation you saved. It will not be deleted. You can restore it, or leave this page unlinked from it."
                : journalId
                  ? "This continues a journal entry. Add this chat to that entry, or leave it as it was."
                  : "This conversation is not saved. Save it to the journal, or leave without saving."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={stayHere}>
              Cancel
            </Button>
            <Button type="button" variant="secondary" onClick={depart}>
              {journalId ? "Leave without updating" : "Leave without saving"}
            </Button>
            <Button
              type="button"
              onClick={() => {
                void (async () => {
                  const result = await reportSave();
                  if (result === "cancelled") return;
                  if (result === "kept") {
                    stayHere();
                    return;
                  }
                  depart();
                })();
              }}
            >
              {journalId ? "Update entry" : "Save to journal"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={emptySaved} onOpenChange={(next) => !next && setEmptySaved(false)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>The saved conversation is still in the journal</DialogTitle>
            <DialogDescription>
              This page has no messages, so that journal entry was not changed and it was not deleted.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setEmptySaved(false)}>
              Keep editing
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setJournalId(null);
                setEmptySaved(false);
              }}
            >
              Unlink this page
            </Button>
            <Button type="button" onClick={restoreSaved}>
              Restore saved conversation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {remap && shared?.source?.kind === "card" ? (
        <RemapCard
          source={shared.source}
          onCancel={() => setRemap(false)}
          onDone={(deckId, cardId, next) => {
            setRemap(false);
            void placeOnTable(deckId, cardId, next);
          }}
        />
      ) : null}
    </AppShell>
  );
}

function SittingArt({ source, compact }: { source: ConversationOrigin; compact?: boolean }) {
  const { user } = useCurrentUserState();
  const artRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; moved: boolean; held: boolean; timer: number } | null>(null);
  const [zoom, setZoom] = useState(false);
  const uploaded = useJournal((s) => {
    if (source.kind === "ritual") return s.rituals.find((ritual) => ritual.id === source.entryId)?.image ?? null;
    if (source.kind === "card" && source.readingId) return s.readings.find((reading) => reading.id === source.readingId)?.image ?? null;
    return null;
  });
  const deckId = source.kind === "card" && source.deckId != null && source.deckId > 0 ? source.deckId : null;
  const { data } = useQuery({
    queryKey: ["cards", deckId],
    queryFn: () => listCards({ data: { deckId: deckId ?? 0 } }),
    enabled: user !== null && source.kind === "card" && !uploaded && deckId != null && source.cardId > 0,
    staleTime: 60_000,
  });
  const found = source.kind === "card" ? data?.find((card) => card.id === source.cardId) : undefined;
  const src = uploaded || (source.kind === "card" ? source.imageUrl || found?.imageUrl || null : null);
  const reversed = source.kind === "card" && source.orientation === "reversed" && !uploaded;
  const settle = () => {
    setZoom(false);
    requestAnimationFrame(() => artRef.current?.scrollIntoView({ block: "start" }));
  };
  const clearPress = () => {
    const active = press.current;
    if (active) window.clearTimeout(active.timer);
    press.current = null;
  };
  if (!src && source.kind !== "card") return null;
  const art = src ? (
    uploaded ? (
      <img
        src={src}
        alt="Journal image"
        draggable={false}
        className={cn(
          "mx-auto rounded-md object-contain",
          compact ? "max-h-20 max-w-20" : "max-h-64 w-full",
        )}
      />
    ) : (
      <div className={cn("relative mx-auto", compact ? "h-20 w-14" : "h-52 w-36", reversed && "rotate-180")}>
        <img
          src={src}
          alt={source.kind === "card" ? source.cardName : "Journal image"}
          draggable={false}
          className="h-full w-full rounded-md object-cover"
        />
        <VelomereBorder src={src} suit={source.kind === "card" ? source.suit : null} className="rounded-md" />
      </div>
    )
  ) : source.kind === "card" ? (
    <MiniCard
      className="mx-auto"
      size={compact ? "sm" : "md"}
      orientation={source.orientation}
      card={{
        name: source.cardName,
        suit: source.suit || "custom",
        rank: source.rank,
        keywords: source.keywords,
        imageUrl: null,
      }}
    />
  ) : null;
  return (
    <>
      <div
        ref={artRef}
        className="scroll-mt-28 touch-none select-none"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const active = { x: event.clientX, y: event.clientY, moved: false, held: false, timer: 0 };
          active.timer = window.setTimeout(() => {
            if (!press.current || press.current.moved) return;
            press.current.held = true;
            setZoom(true);
          }, 360);
          press.current = active;
        }}
        onPointerMove={(event) => {
          const active = press.current;
          if (!active || active.moved) return;
          if (Math.hypot(event.clientX - active.x, event.clientY - active.y) > 8) {
            active.moved = true;
            window.clearTimeout(active.timer);
          }
        }}
        onPointerUp={() => {
          const active = press.current;
          clearPress();
          if (active && !active.moved && !active.held) settle();
        }}
        onPointerCancel={clearPress}
        onContextMenu={(event) => event.preventDefault()}
      >
        {art}
      </div>
      {zoom ? (
        <ArtZoom
          card={{
            name: source.kind === "card" ? source.cardName : "Journal image",
            suit: source.kind === "card" ? source.suit || "custom" : "custom",
            rank: source.kind === "card" ? source.rank : "",
            keywords: source.kind === "card" ? source.keywords : "",
            imageUrl: src,
            imageScale: found?.imageScale ?? 100,
            imageX: found?.imageX ?? 0,
            imageY: found?.imageY ?? 0,
            imageRadius: found?.imageRadius ?? 2,
          }}
          orientation={reversed ? "reversed" : "upright"}
          onClose={settle}
        />
      ) : null}
    </>
  );
}

function RemapCard({
  source,
  onCancel,
  onDone,
}: {
  source: CardOrigin;
  onCancel: () => void;
  onDone: (
    deckId: number,
    cardId: number,
    next: { deckName: string; cardName: string; suit: string; rank: string; keywords: string; imageUrl: string | null },
  ) => void;
}) {
  const { user } = useCurrentUserState();
  const { data: decks } = useQuery({
    queryKey: ["decks"],
    queryFn: () => listDecks(),
    enabled: user !== null,
  });
  const [deckId, setDeckId] = useState("");
  const [cardId, setCardId] = useState("");
  const chosen = deckId ? Number(deckId) : null;
  const { data: cards, isLoading } = useQuery({
    queryKey: ["cards", "remap", chosen],
    queryFn: () => listCards({ data: { deckId: chosen } }),
    enabled: user !== null && chosen != null,
  });
  const save = () => {
    const deck = decks?.find((item) => String(item.id) === deckId);
    const card = cards?.find((item) => String(item.id) === cardId);
    if (!deck || !card) return;
    onDone(deck.id, card.id, {
      deckName: deck.name,
      cardName: card.name,
      suit: card.suit,
      rank: card.rank,
      keywords: card.keywords,
      imageUrl: card.imageUrl,
    });
  };
  return (
    <Dialog open onOpenChange={(next) => !next && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>This card is no longer on a deck</DialogTitle>
          <DialogDescription>
            {source.cardName} needs a deck before it can return to the table. Choose where it belongs.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="remap-deck">Deck</Label>
            <select
              id="remap-deck"
              value={deckId}
              onChange={(event) => {
                setDeckId(event.target.value);
                setCardId("");
              }}
              className="h-11 rounded-md bg-raised px-3 text-sm text-fg shadow-border"
            >
              <option value="">Choose a deck</option>
              {(decks ?? []).map((deck) => (
                <option key={deck.id} value={deck.id}>
                  {deck.name}
                </option>
              ))}
            </select>
          </div>
          {chosen != null ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="remap-card">Card</Label>
              <select
                id="remap-card"
                value={cardId}
                onChange={(event) => setCardId(event.target.value)}
                disabled={isLoading || (cards ?? []).length === 0}
                className="h-11 rounded-md bg-raised px-3 text-sm text-fg shadow-border"
              >
                <option value="">{isLoading ? "Loading cards…" : (cards ?? []).length === 0 ? "This deck has no cards" : "Choose a card"}</option>
                {(cards ?? []).map((card) => (
                  <option key={card.id} value={card.id}>
                    {card.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" disabled={!deckId || !cardId} onClick={save}>
            Return to table
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
