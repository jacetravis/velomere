import { accessChange, parseJournalAccess } from "@/lib/solace/journal-context";
import { useJournal } from "@/lib/journal/store";
import { appendTranscript, clampSeconds, decideVoice, endpointHoldMs, reduceHearActivity, speechHasEnded, transcriptText, type HearActivity } from "@/lib/solace/voice-timing";
import { discardTurn, markLatency, voicePipeline } from "@/lib/solace/latency";
import { presentSolaceReply } from "@/lib/solace/reply-envelope";
import { acceptSpokenMark, announceSpokenMark, sentenceAround, splitSpeech, wordAt, type SpokenMark } from "@/lib/solace/speech-marks";

const ENTER_KEY = "solace-enter-send";
const ENTER_CHOSEN_KEY = "solace-enter-default-v2";
const JOURNAL_LEGACY_KEY = "solace-journal-access";
const VOICE_KEY = "solace-spoken-voice";
const SPEAK_KEY = "solace-speak-replies";
const RATE_KEY = "solace-speak-rate";
const LISTEN_KEY = "solace-listen-seconds";
const SILENCE_KEY = "solace-silence-seconds";
const HANDS_FREE_KEY = "solace-hands-free";

export const LISTEN_SECONDS_DEFAULT = 10;
export const LISTEN_SECONDS_MIN = 1;
export const LISTEN_SECONDS_MAX = 120;
export const SILENCE_SECONDS_DEFAULT = 6;
export const SILENCE_SECONDS_MIN = 1;
export const SILENCE_SECONDS_MAX = 15;

export const JOURNAL_ACCESS_KEYS = ["card", "dream", "ritual", "solace"] as const;
export type JournalAccessKey = (typeof JOURNAL_ACCESS_KEYS)[number];
export type JournalAccess = Record<JournalAccessKey, boolean>;

const JOURNAL_STORAGE: Record<JournalAccessKey, string> = {
  card: "solace-journal-card",
  dream: "solace-journal-dream",
  ritual: "solace-journal-ritual",
  solace: "solace-journal-solace",
};

const JOURNAL_OFF: JournalAccess = { card: false, dream: false, ritual: false, solace: false };

export function enterSends() {
  if (typeof window === "undefined") return true;
  if (window.localStorage.getItem(ENTER_CHOSEN_KEY) !== "on") return true;
  return window.localStorage.getItem(ENTER_KEY) !== "off";
}

export function rememberEnterSend(on: boolean) {
  window.localStorage.setItem(ENTER_KEY, on ? "on" : "off");
  window.localStorage.setItem(ENTER_CHOSEN_KEY, "on");
  window.dispatchEvent(new Event("solace-enter-send"));
}

let boundAccount: string | null = null;
let accessVerified = false;

export function prepareJournalAccount(userId: string | null) {
  boundAccount = userId;
  accessVerified = false;
}

export function confirmJournalAccount(userId: string | null) {
  accessVerified = Boolean(userId) && boundAccount === userId;
  useJournal.getState().touchAccess();
}

export function journalAccountVerified() {
  return Boolean(boundAccount) && accessVerified;
}

function accountStorageKey(userId: string) {
  return `solace-journal-access:${userId}`;
}

function readLegacy(): JournalAccess {
  if (typeof window === "undefined") return { ...JOURNAL_OFF };
  const legacy = window.localStorage.getItem(JOURNAL_LEGACY_KEY) === "on";
  const next = { ...JOURNAL_OFF };
  let explicit = false;
  for (const key of JOURNAL_ACCESS_KEYS) {
    const stored = window.localStorage.getItem(JOURNAL_STORAGE[key]);
    if (stored === "on" || stored === "off") {
      next[key] = stored === "on";
      explicit = true;
    } else next[key] = legacy;
  }
  return explicit || legacy ? next : { ...JOURNAL_OFF };
}

function readAccount(userId: string): JournalAccess {
  if (typeof window === "undefined") return { ...JOURNAL_OFF };
  const raw = window.localStorage.getItem(accountStorageKey(userId));
  if (raw) {
    try {
      return parseJournalAccess(JSON.parse(raw) as unknown);
    } catch {
      return { ...JOURNAL_OFF };
    }
  }
  const claim = window.localStorage.getItem("lumen-library-claimed");
  if (claim !== userId) return { ...JOURNAL_OFF };
  const legacy = readLegacy();
  window.localStorage.setItem(accountStorageKey(userId), JSON.stringify(legacy));
  return legacy;
}

function writeAccount(userId: string, access: JournalAccess) {
  window.localStorage.setItem(accountStorageKey(userId), JSON.stringify(access));
  for (const key of JOURNAL_ACCESS_KEYS) window.localStorage.removeItem(JOURNAL_STORAGE[key]);
  window.localStorage.removeItem(JOURNAL_LEGACY_KEY);
}

export function journalAccess(): JournalAccess {
  if (!boundAccount || !accessVerified) return { ...JOURNAL_OFF };
  return readAccount(boundAccount);
}

export function rememberJournalAccess(patch: Partial<JournalAccess>) {
  if (!boundAccount || typeof window === "undefined") return;
  const next = { ...readAccount(boundAccount), ...patch };
  writeAccount(boundAccount, next);
  useJournal.getState().touchAccess();
}

export function applyJournalAccess(value: unknown) {
  if (!boundAccount || typeof window === "undefined" || value == null) return;
  writeAccount(boundAccount, parseJournalAccess(value));
}

export function applyAccessWithoutIncrease(value: unknown) {
  if (!boundAccount || typeof window === "undefined") return [] as JournalAccessKey[];
  const { next, enable } = accessChange(readAccount(boundAccount), value);
  writeAccount(boundAccount, next);
  useJournal.getState().touchAccess();
  return enable;
}

export function plainSpeech(value: string) {
  return value
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
    .replace(/\[([^\]]+)]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~|-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function speakEnabled() {
  if (typeof window === "undefined") return true;
  return window.localStorage.getItem(SPEAK_KEY) !== "off";
}

export function rememberSpeak(on: boolean) {
  window.localStorage.setItem(SPEAK_KEY, on ? "on" : "off");
}

export function rememberedVoice() {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(VOICE_KEY) ?? "";
}

export function rememberVoice(uri: string) {
  window.localStorage.setItem(VOICE_KEY, uri);
}

export const SPOKEN_RATE_DEFAULT = 1.1;

function clampSpokenRate(rate: number) {
  return Math.min(1.4, Math.max(0.6, Math.round(rate * 20) / 20));
}

/** A saved slider or restore value. Missing and unreadable storage is not a choice. */
export function explicitSpokenRate(stored: string | null | undefined) {
  if (stored == null) return null;
  const text = stored.trim();
  if (!text) return null;
  const raw = Number(text);
  if (!Number.isFinite(raw)) return null;
  return clampSpokenRate(raw);
}

export function spokenRate() {
  if (typeof window === "undefined") return SPOKEN_RATE_DEFAULT;
  return explicitSpokenRate(window.localStorage.getItem(RATE_KEY)) ?? SPOKEN_RATE_DEFAULT;
}

export function rememberRate(rate: number) {
  const next = clampSpokenRate(rate);
  window.localStorage.setItem(RATE_KEY, String(next));
}

export function clampListenSeconds(value: unknown) {
  return clampSeconds(value, LISTEN_SECONDS_DEFAULT, LISTEN_SECONDS_MIN, LISTEN_SECONDS_MAX);
}

export function listenSeconds() {
  if (typeof window === "undefined") return LISTEN_SECONDS_DEFAULT;
  return clampListenSeconds(window.localStorage.getItem(LISTEN_KEY));
}

export function rememberListenSeconds(seconds: number) {
  window.localStorage.setItem(LISTEN_KEY, String(clampListenSeconds(seconds)));
}

export function silenceSeconds() {
  if (typeof window === "undefined") return SILENCE_SECONDS_DEFAULT;
  return clampSeconds(window.localStorage.getItem(SILENCE_KEY), SILENCE_SECONDS_DEFAULT, SILENCE_SECONDS_MIN, SILENCE_SECONDS_MAX);
}

export function rememberSilenceSeconds(seconds: number) {
  const next = clampSeconds(seconds, SILENCE_SECONDS_DEFAULT, SILENCE_SECONDS_MIN, SILENCE_SECONDS_MAX);
  window.localStorage.setItem(SILENCE_KEY, String(next));
}

export function handsFreeEnabled(accountId: string | null) {
  if (typeof window === "undefined" || !accountId) return false;
  return window.localStorage.getItem(`${HANDS_FREE_KEY}:${accountId}`) === "on";
}

export function rememberHandsFree(accountId: string | null, on: boolean) {
  if (!accountId) return;
  window.localStorage.setItem(`${HANDS_FREE_KEY}:${accountId}`, on ? "on" : "off");
  window.dispatchEvent(new Event("solace-hands-free"));
}

export function isElevenVoice(voice: { name?: string; voiceURI?: string; lang?: string }) {
  return `${voice.name ?? ""} ${voice.voiceURI ?? ""} ${voice.lang ?? ""}`.toLowerCase().includes("eleven");
}

export function deviceVoices() {
  if (typeof window === "undefined" || !window.speechSynthesis) return [];
  const voices = window.speechSynthesis.getVoices();
  const english = voices.filter((voice) => voice.lang.toLowerCase().startsWith("en"));
  const pool = english.length ? english : voices;
  return [...pool].sort((a, b) => Number(isElevenVoice(b)) - Number(isElevenVoice(a)) || a.name.localeCompare(b.name));
}

export function canSpeakAloud() {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

let screenLock: WakeLockSentinel | null = null;
let screenLockHeld = false;
let screenLockTask: Promise<void> | null = null;
let screenLockWatching = false;

function watchScreenLock() {
  if (screenLockWatching || typeof document === "undefined") return;
  screenLockWatching = true;
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && screenLockHeld) holdScreen();
  });
}

function holdScreen() {
  screenLockHeld = true;
  watchScreenLock();
  if (screenLock || screenLockTask || typeof navigator === "undefined" || !("wakeLock" in navigator)) return;
  screenLockTask = navigator.wakeLock.request("screen").then((sentinel) => {
    screenLockTask = null;
    if (!screenLockHeld) {
      void sentinel.release().catch(() => {});
      return;
    }
    screenLock = sentinel;
    sentinel.addEventListener("release", () => {
      if (screenLock === sentinel) screenLock = null;
      if (screenLockHeld && document.visibilityState === "visible") holdScreen();
    });
  }).catch(() => {
    screenLockTask = null;
  });
}

function releaseScreen() {
  screenLockHeld = false;
  const sentinel = screenLock;
  screenLock = null;
  if (sentinel) void sentinel.release().catch(() => {});
}

export function stopSpeaking() {
  speakGeneration += 1;
  window.clearTimeout(speakTimer);
  window.clearTimeout(wordTimer);
  window.clearInterval(speakKick);
  speakTimer = 0;
  wordTimer = 0;
  speakKick = 0;
  window.speechSynthesis?.cancel();
  releaseScreen();
}

export function voiceKey(voice: { name?: string; voiceURI?: string; lang?: string }) {
  const uri = voice.voiceURI?.trim();
  if (uri) return uri;
  return `${voice.name ?? ""}|${voice.lang ?? ""}`;
}

let speakTimer = 0;
let wordTimer = 0;
let speakKick = 0;
let speakGeneration = 0;
let speakerReadyUntil = 0;

function coldSpeakerDevice() {
  return typeof navigator !== "undefined" && /android|iphone|ipad/i.test(navigator.userAgent);
}

function speakerIsWarm() {
  return voicePipeline() !== "baseline" && performance.now() < speakerReadyUntil;
}

/** Open the phone speaker while Solace is still composing. The lead-in stays muted. */
export function prepareSpeaker() {
  if (!canSpeakAloud() || voicePipeline() === "baseline") return;
  if (speakerIsWarm()) return;
  const synth = window.speechSynthesis;
  if (!coldSpeakerDevice()) {
    speakerReadyUntil = performance.now() + 20000;
    return;
  }
  if (synth.speaking || synth.pending) return;
  const primer = new SpeechSynthesisUtterance("\u2026");
  primer.volume = 0;
  const saved = rememberedVoice();
  const voice = saved === "eleven" ? deviceVoices().find(isElevenVoice) : deviceVoices().find((item) => voiceKey(item) === saved);
  if (voice) {
    primer.voice = voice;
    primer.lang = (voice.lang || "en-US").replace(/_/g, "-");
  }
  primer.rate = spokenRate();
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    speakerReadyUntil = performance.now() + 20000;
    markLatency("primer-end", "last");
  };
  primer.onstart = () => markLatency("primer-start", "first");
  primer.onend = settle;
  primer.onerror = settle;
  markLatency("primer-start", "first");
  synth.speak(primer);
  if (synth.paused) synth.resume();
}

export type { SpokenMark } from "@/lib/solace/speech-marks";

export function speakAloud(
  text: string,
  onEnd?: () => void,
  onBoundary?: (mark: SpokenMark) => void,
  preview?: { rate?: number; voice?: string },
) {
  if (!canSpeakAloud()) return;
  const line = plainSpeech(presentSolaceReply(text).text);
  const chunks = splitSpeech(line);
  if (!chunks.length) return;
  const generation = ++speakGeneration;
  holdScreen();
  const synth = window.speechSynthesis;
  const saved = preview?.voice ?? rememberedVoice();
  const voices = deviceVoices();
  const voice = saved === "eleven" ? voices.find(isElevenVoice) : voices.find((item) => voiceKey(item) === saved);
  let seq = 0;
  let heard: SpokenMark[] = [];
  const emit = (mark: SpokenMark) => {
    if (generation !== speakGeneration) return;
    const announce = announceSpokenMark(heard, mark);
    const next = acceptSpokenMark(heard, mark);
    if (next === heard) return;
    heard = next;
    if (announce) onBoundary?.(mark);
  };
  const speakChunk = (index: number) => {
    if (generation !== speakGeneration) return;
    const chunk = chunks[index];
    if (!chunk) {
      markLatency("speech-complete", "first");
      releaseScreen();
      onEnd?.();
      return;
    }
    const uttered = new SpeechSynthesisUtterance(chunk);
    if (voice) {
      uttered.voice = voice;
      uttered.lang = (voice.lang || "en-US").replace(/_/g, "-");
    }
    uttered.rate = preview?.rate ?? spokenRate();
    let boundaries = false;
    let cursor = 0;
    const words = chunk.split(/\s+/).filter(Boolean);
    let wordIndex = 0;
    const step = Math.max(140, Math.round(320 / uttered.rate));
    const pump = () => {
      if (generation !== speakGeneration || boundaries) return;
      const word = words[wordIndex] ?? "";
      const at = word ? chunk.indexOf(word, cursor) : cursor;
      const from = at >= 0 ? at : cursor;
      seq += 1;
      emit({
        seq,
        source: "estimate",
        kind: /[.!?]$/.test(word) ? "sentence" : "word",
        word,
        sentence: sentenceAround(chunk, from),
        charIndex: from,
      });
      cursor = from + Math.max(word.length, 1);
      wordIndex += 1;
      if (wordIndex < words.length) wordTimer = window.setTimeout(pump, step);
    };
    uttered.onboundary = (event) => {
      if (generation !== speakGeneration) return;
      boundaries = true;
      window.clearTimeout(wordTimer);
      wordTimer = 0;
      const start = event.charIndex ?? 0;
      const word = event.charLength ? chunk.slice(start, start + event.charLength).trim() : wordAt(chunk, start);
      seq += 1;
      emit({
        seq,
        source: "boundary",
        kind: event.name === "sentence" ? "sentence" : "word",
        word,
        sentence: sentenceAround(chunk, start),
        charIndex: start,
      });
    };
    uttered.onend = () => {
      if (generation !== speakGeneration) return;
      window.clearTimeout(wordTimer);
      speakChunk(index + 1);
    };
    uttered.onerror = () => {
      if (generation !== speakGeneration) return;
      window.clearTimeout(wordTimer);
      releaseScreen();
      onEnd?.();
    };
    const begin = () => {
      if (generation !== speakGeneration) return;
      window.clearTimeout(wordTimer);
      uttered.onstart = () => {
        if (generation !== speakGeneration) return;
        markLatency("speech-onstart", "first");
      };
      synth.speak(uttered);
      if (synth.paused) synth.resume();
      window.clearInterval(speakKick);
      let kicks = 0;
      speakKick = window.setInterval(() => {
        kicks += 1;
        if (generation !== speakGeneration || kicks > 10) {
          window.clearInterval(speakKick);
          speakKick = 0;
          return;
        }
        if (synth.paused) synth.resume();
      }, 50);
      wordTimer = window.setTimeout(pump, step);
    };
    // Phones open the speaker late, so a muted lead-in takes the clipped onset.
    // A speaker opened while the reply was forming does not pay that lead-in again.
    const coldSpeaker = coldSpeakerDevice();
    const warm = index === 0 && speakerIsWarm() && !synth.speaking && !synth.pending;
    if (index === 0 && coldSpeaker && !warm) {
      const primer = new SpeechSynthesisUtterance("\u2026");
      primer.volume = 0;
      primer.rate = uttered.rate;
      if (voice) {
        primer.voice = voice;
        primer.lang = uttered.lang;
      }
      let opened = false;
      const open = () => {
        if (opened || generation !== speakGeneration) return;
        opened = true;
        window.clearTimeout(speakTimer);
        begin();
      };
      primer.onend = () => {
        markLatency("primer-end", "last");
        open();
      };
      primer.onerror = (event) => {
        if (generation !== speakGeneration) return;
        if (event.error === "canceled" || event.error === "interrupted") return;
        markLatency("primer-end", "last");
        open();
      };
      markLatency("primer-start", "first");
      synth.speak(primer);
      if (synth.paused) synth.resume();
      speakTimer = window.setTimeout(() => {
        if (opened || generation !== speakGeneration) return;
        opened = true;
        synth.cancel();
        window.setTimeout(() => {
          if (generation !== speakGeneration) return;
          begin();
        }, 120);
      }, 450);
      return;
    }
    begin();
  };
  const warmStart = speakerIsWarm() && !synth.speaking && !synth.pending;
  if (!warmStart) synth.cancel();
  window.clearTimeout(speakTimer);
  window.clearTimeout(wordTimer);
  speakTimer = window.setTimeout(() => {
    if (generation !== speakGeneration) return;
    speakChunk(0);
  }, warmStart ? 0 : 120);
}

export function openVoiceDownload() {
  const android = /android/i.test(navigator.userAgent);
  if (!android) return false;
  window.location.href = "intent:#Intent;action=com.android.settings.TTS_SETTINGS;end";
  return true;
}

type Heard = { transcript: string };
type HeardResult = { isFinal: boolean; 0: Heard };
type HeardEvent = { resultIndex: number; results: ArrayLike<HeardResult> };

type Listener = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: HeardEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  onspeechstart: (() => void) | null;
  onspeechend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

export function canHear() {
  if (typeof window === "undefined") return false;
  const host = window as Window & { SpeechRecognition?: new () => Listener; webkitSpeechRecognition?: new () => Listener };
  return Boolean(host.SpeechRecognition || host.webkitSpeechRecognition);
}

export type HearEnd = "idle" | "sent" | "error" | "closed";
export type HearPhase = { mode: "waiting" | "hearing" | "silence"; remainingMs: number };

const HEAR_RETRIES = 3;

export function hear(
  onText: (text: string, final: boolean) => void,
  onEnd: (reason: HearEnd) => void,
  isLive: () => boolean = () => true,
  onPhase?: (phase: HearPhase) => void,
) {
  const host = window as Window & { SpeechRecognition?: new () => Listener; webkitSpeechRecognition?: new () => Listener };
  const Ctor = host.SpeechRecognition || host.webkitSpeechRecognition;
  if (!Ctor) return null;
  const minimumMs = listenSeconds() * 1000;
  const silenceMs = silenceSeconds() * 1000;
  const startedAt = performance.now();
  let stopped = false;
  let parts: string[] = [];
  let interim = "";
  let sessionFinals: string[] = [];
  let activity: HearActivity = { speechActive: false, lastActivityAt: null, eventsReliable: false };
  let session: Listener | null = null;
  let timer = 0;
  let clock = 0;
  let restart = 0;
  let resumeMiss = 0;
  let startFailures = 0;
  let quietEnds = 0;
  let sessionStartedAt = 0;

  const display = () => transcriptText([...parts, ...sessionFinals, interim]);
  const apply = (event: Parameters<typeof reduceHearActivity>[1]) => {
    activity = reduceHearActivity(activity, event);
  };

  const finish = (reason: HearEnd) => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(timer);
    window.clearTimeout(restart);
    window.clearTimeout(resumeMiss);
    window.clearInterval(clock);
    const heard = display();
    const live = session;
    session = null;
    try {
      live?.abort();
    } catch {
      /* The browser already closed this session. */
    }
    if (!isLive()) {
      discardTurn();
      onEnd("closed");
      return;
    }
    if (reason === "sent" && heard) onText(heard, true);
    else discardTurn();
    onEnd(reason);
  };

  const arm = () => {
    window.clearTimeout(timer);
    if (stopped) return;
    const now = performance.now();
    if (speechHasEnded(activity.speechActive, activity.lastActivityAt, now, silenceMs, activity.eventsReliable)) {
      activity = { ...activity, speechActive: false };
    }
    const heard = Boolean(display());
    const pendingInterim = Boolean(interim.trim());
    const clearEnd = voicePipeline() !== "baseline" && activity.eventsReliable && !activity.speechActive && !pendingInterim && heard;
    const hold = endpointHoldMs(silenceMs, clearEnd);
    const decision = decideVoice({
      now,
      startedAt,
      lastActivityAt: activity.lastActivityAt,
      hasTranscript: heard,
      speechActive: activity.speechActive,
      minimumMs,
      silenceMs,
      active: isLive(),
      clearEnd,
    });
    if (onPhase) {
      if (!heard) onPhase({ mode: "waiting", remainingMs: Math.max(0, startedAt + minimumMs - now) });
      else if (activity.speechActive || pendingInterim) onPhase({ mode: "hearing", remainingMs: hold });
      else onPhase({ mode: "silence", remainingMs: Math.max(0, (activity.lastActivityAt ?? now) + hold - now) });
    }
    if (!isLive() || decision.action === "cancel") {
      finish("closed");
      return;
    }
    if (decision.action === "send") {
      markLatency("endpoint-decision", "last");
      markLatency("transcript-finalized", "last");
      finish("sent");
    } else if (decision.action === "idle") finish("idle");
    else if (decision.action === "wait") timer = window.setTimeout(arm, Math.max(40, decision.due - now));
    else {
      const due = (activity.lastActivityAt ?? now) + silenceMs;
      timer = window.setTimeout(arm, Math.max(40, due - now));
    }
  };

  const begin = () => {
    if (stopped || !isLive()) return false;
    const recognition = new Ctor();
    sessionStartedAt = performance.now();
    recognition.lang = "en-US";
    recognition.interimResults = true;
    recognition.continuous = true;
    recognition.onspeechstart = () => {
      if (stopped) return;
      window.clearTimeout(resumeMiss);
      apply({ type: "speech-start", now: performance.now() });
      markLatency("speech-activity", "last");
      arm();
    };
    recognition.onspeechend = () => {
      if (stopped) return;
      window.clearTimeout(resumeMiss);
      apply({ type: "speech-end", now: performance.now() });
      markLatency("speech-recognition-end", "last");
      arm();
    };
    recognition.onresult = (event) => {
      if (stopped || !isLive()) return;
      const finals: string[] = [];
      let nextInterim = "";
      for (let index = 0; index < event.results.length; index += 1) {
        const text = event.results[index]?.[0]?.transcript ?? "";
        if (event.results[index]?.isFinal) finals.push(text);
        else nextInterim = text;
      }
      const before = display();
      sessionFinals = finals;
      interim = nextInterim;
      const heard = display();
      quietEnds = 0;
      apply({ type: "transcript", now: performance.now(), changed: heard !== before, interim: Boolean(nextInterim.trim()) });
      if (!nextInterim.trim() && finals.length) markLatency("transcript-finalized", "last");
      if (heard) onText(heard, false);
      arm();
    };
    recognition.onerror = (event) => {
      if (stopped) return;
      const code = event?.error ?? "";
      if (code === "not-allowed" || code === "service-not-allowed" || code === "audio-capture") finish("error");
    };
    recognition.onend = () => {
      if (stopped) return;
      const added = Boolean(sessionFinals.length || interim.trim());
      if (added) {
        parts = appendTranscript(parts, transcriptText([...sessionFinals, interim]));
        sessionFinals = [];
        interim = "";
        quietEnds = 0;
      } else if (performance.now() - sessionStartedAt < 500) quietEnds += 1;
      apply({ type: "recognition-end" });
      if (activity.speechActive && activity.eventsReliable) {
        window.clearTimeout(resumeMiss);
        resumeMiss = window.setTimeout(() => {
          if (stopped) return;
          apply({ type: "resume-missed", now: performance.now() });
          arm();
        }, 500);
      }
      if (!isLive()) {
        finish("closed");
        return;
      }
      arm();
      if (stopped) return;
      if (quietEnds >= 6) return;
      restart = window.setTimeout(() => {
        if (stopped) return;
        if (!begin()) {
          startFailures += 1;
          if (startFailures >= HEAR_RETRIES) finish(display() ? "sent" : "error");
        }
      }, 200);
    };
    session = recognition;
    try {
      recognition.start();
      return true;
    } catch {
      return false;
    }
  };

  if (!begin()) return null;
  clock = window.setInterval(() => {
    if (!stopped) arm();
  }, 100);
  arm();
  return {
    stop: () => finish("closed"),
    abort: () => finish("closed"),
  };
}
