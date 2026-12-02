import { accessChange, parseJournalAccess } from "@/lib/solace/journal-context";
import { useJournal } from "@/lib/journal/store";
import { appendTranscript, clampSeconds, decideVoice, speechHasEnded, transcriptText } from "@/lib/solace/voice-timing";

const ENTER_KEY = "solace-enter-send";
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
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(ENTER_KEY) === "on";
}

export function rememberEnterSend(on: boolean) {
  window.localStorage.setItem(ENTER_KEY, on ? "on" : "off");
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

export function spokenRate() {
  if (typeof window === "undefined") return 1;
  const raw = Number(window.localStorage.getItem(RATE_KEY));
  if (!Number.isFinite(raw)) return 1;
  return Math.min(1.4, Math.max(0.6, Math.round(raw * 20) / 20));
}

export function rememberRate(rate: number) {
  const next = Math.min(1.4, Math.max(0.6, Math.round(rate * 20) / 20));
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

export function stopSpeaking() {
  speakGeneration += 1;
  window.clearTimeout(speakTimer);
  window.clearTimeout(wordTimer);
  speakTimer = 0;
  wordTimer = 0;
  window.speechSynthesis?.cancel();
}

export function voiceKey(voice: { name?: string; voiceURI?: string; lang?: string }) {
  const uri = voice.voiceURI?.trim();
  if (uri) return uri;
  return `${voice.name ?? ""}|${voice.lang ?? ""}`;
}

let speakTimer = 0;
let wordTimer = 0;
let speakGeneration = 0;

export type SpokenMark = {
  kind: "word" | "sentence";
  word: string;
  sentence: string;
};

function sentenceAround(line: string, index: number) {
  let start = 0;
  const from = Math.max(0, Math.min(index, line.length));
  for (let i = from - 1; i >= 0; i -= 1) {
    if (".!?\n".includes(line[i] ?? "")) {
      start = i + 1;
      break;
    }
  }
  let end = line.length;
  for (let i = from; i < line.length; i += 1) {
    if (".!?\n".includes(line[i] ?? "")) {
      end = i + 1;
      break;
    }
  }
  return line.slice(start, end).trim() || line.trim();
}

function wordAt(line: string, index: number) {
  return line.slice(index).match(/^\s*(\S+)/)?.[1] ?? "";
}

export function speakAloud(
  text: string,
  onEnd?: () => void,
  onBoundary?: (mark: SpokenMark) => void,
  preview?: { rate?: number; voice?: string },
) {
  if (!canSpeakAloud()) return;
  const line = plainSpeech(text).slice(0, 3500);
  if (!line) return;
  const generation = ++speakGeneration;
  const synth = window.speechSynthesis;
  const saved = preview?.voice ?? rememberedVoice();
  const voices = deviceVoices();
  const voice = saved === "eleven" ? voices.find(isElevenVoice) : voices.find((item) => voiceKey(item) === saved);
  const uttered = new SpeechSynthesisUtterance(line);
  if (voice) {
    uttered.voice = voice;
    uttered.lang = (voice.lang || "en-US").replace(/_/g, "-");
  }
  uttered.rate = preview?.rate ?? spokenRate();
  uttered.onend = () => {
    if (generation === speakGeneration) onEnd?.();
  };
  uttered.onerror = () => {
    if (generation === speakGeneration) onEnd?.();
  };
  uttered.onboundary = (event) => {
    if (generation !== speakGeneration) return;
    window.clearTimeout(wordTimer);
    wordTimer = 0;
    const start = event.charIndex ?? 0;
    const heard = event.charLength ? line.slice(start, start + event.charLength).trim() : wordAt(line, start);
    const kind = event.name === "sentence" ? "sentence" : "word";
    onBoundary?.({ kind, word: heard, sentence: sentenceAround(line, start) });
  };
  const words = line.split(/\s+/).filter(Boolean);
  let index = 0;
  let cursor = 0;
  const step = Math.max(140, Math.round(320 / uttered.rate));
  const pump = () => {
    if (generation !== speakGeneration) return;
    const word = words[index] ?? "";
    const at = word ? line.indexOf(word, cursor) : cursor;
    const from = at >= 0 ? at : cursor;
    onBoundary?.({
      kind: /[.!?]$/.test(word) ? "sentence" : "word",
      word,
      sentence: sentenceAround(line, from),
    });
    cursor = from + Math.max(word.length, 1);
    index += 1;
    if (index < words.length) wordTimer = window.setTimeout(pump, step);
  };
  window.clearTimeout(speakTimer);
  window.clearTimeout(wordTimer);
  synth.cancel();
  speakTimer = window.setTimeout(() => {
    if (generation !== speakGeneration) return;
    synth.speak(uttered);
    if (synth.paused) synth.resume();
    wordTimer = window.setTimeout(pump, step);
  }, 120);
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
  let lastActivityAt: number | null = null;
  let speechActive = false;
  let session: Listener | null = null;
  let timer = 0;
  let clock = 0;
  let restart = 0;
  let startFailures = 0;
  let quietEnds = 0;
  let sessionStartedAt = 0;

  const display = () => transcriptText([...parts, ...sessionFinals, interim]);

  const finish = (reason: HearEnd) => {
    if (stopped) return;
    stopped = true;
    window.clearTimeout(timer);
    window.clearTimeout(restart);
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
      onEnd("closed");
      return;
    }
    if (reason === "sent" && heard) onText(heard, true);
    onEnd(reason);
  };

  const arm = () => {
    window.clearTimeout(timer);
    if (stopped) return;
    const now = performance.now();
    if (speechHasEnded(speechActive, lastActivityAt, now, silenceMs)) speechActive = false;
    const heard = Boolean(display());
    const decision = decideVoice({
      now,
      startedAt,
      lastActivityAt,
      hasTranscript: heard,
      speechActive,
      minimumMs,
      silenceMs,
      active: isLive(),
    });
    if (onPhase) {
      if (!heard) onPhase({ mode: "waiting", remainingMs: Math.max(0, startedAt + minimumMs - now) });
      else if (speechActive) onPhase({ mode: "hearing", remainingMs: silenceMs });
      else onPhase({ mode: "silence", remainingMs: Math.max(0, (lastActivityAt ?? now) + silenceMs - now) });
    }
    if (!isLive() || decision.action === "cancel") {
      finish("closed");
      return;
    }
    if (decision.action === "send") finish("sent");
    else if (decision.action === "idle") finish("idle");
    else if (decision.action === "wait") timer = window.setTimeout(arm, Math.max(40, decision.due - now));
    else {
      const due = (lastActivityAt ?? now) + silenceMs;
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
      speechActive = true;
      if (!display() && lastActivityAt == null) lastActivityAt = performance.now();
      arm();
    };
    recognition.onspeechend = () => {
      if (stopped) return;
      speechActive = false;
      if (lastActivityAt == null) lastActivityAt = performance.now();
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
      if (heard !== before || lastActivityAt == null) lastActivityAt = performance.now();
      quietEnds = 0;
      if (nextInterim.trim()) speechActive = true;
      else speechActive = false;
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
      speechActive = false;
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
