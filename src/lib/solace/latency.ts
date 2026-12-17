/**
 * Developer timing for one Solace turn.
 * Stages are opaque. This module never accepts transcript, journal, or card text.
 */

export const LATENCY_STAGES = [
  "speech-activity",
  "speech-recognition-end",
  "transcript-finalized",
  "endpoint-decision",
  "prepare-start",
  "prepare-end",
  "request-dispatched",
  "client-received",
  "speech-prepared",
  "primer-start",
  "primer-end",
  "speech-onstart",
  "speech-complete",
  "listen-resumed",
] as const;

export type LatencyStage = (typeof LATENCY_STAGES)[number];

export type ServerTiming = {
  auth: number;
  quota: number;
  journal: number;
  library: number;
  resonance: number;
  reference: number;
  prompt: number;
  provider: number;
  secondary: number;
  validate: number;
  secondaryReason: string;
  delivery: "buffered" | "incremental";
};

export type TurnTrace = {
  id: string;
  kind: "voice" | "text";
  warm: boolean;
  network: string;
  origin: number;
  marks: Partial<Record<LatencyStage, number>>;
  sync: "unknown" | "current" | "flush" | "local";
  server: ServerTiming | null;
};

export type LatencyInterval = {
  name: string;
  n: number;
  median: number | null;
  p90: number | null;
  p95: number | null;
};

const STAGE_SET = new Set<string>(LATENCY_STAGES);
const REASONS = new Set(["", "none", "json-fallback", "model-fallback", "disrespect", "reference-ground"]);

export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[rank];
}

export function interval(trace: TurnTrace, from: LatencyStage, to: LatencyStage): number | null {
  const start = trace.marks[from];
  const end = trace.marks[to];
  if (start == null || end == null || end < start) return null;
  return Math.round(end - start);
}

const INTERVALS: [string, LatencyStage, LatencyStage][] = [
  ["end-of-speech-to-endpoint", "speech-recognition-end", "endpoint-decision"],
  ["endpoint-to-dispatch", "endpoint-decision", "request-dispatched"],
  ["prepare", "prepare-start", "prepare-end"],
  ["dispatch-to-reply", "request-dispatched", "client-received"],
  ["reply-to-speech-start", "client-received", "speech-onstart"],
  ["primer", "primer-start", "primer-end"],
  ["end-of-speech-to-voice", "speech-recognition-end", "speech-onstart"],
  ["speech-to-listen", "speech-complete", "listen-resumed"],
];

export function summarizeTraces(traces: TurnTrace[]): { samples: number; warm: number; intervals: LatencyInterval[] } {
  const intervals = INTERVALS.map(([name, from, to]) => {
    const values = traces.map((trace) => interval(trace, from, to)).filter((value): value is number => value != null);
    return { name, n: values.length, median: percentile(values, 50), p90: percentile(values, 90), p95: percentile(values, 95) };
  });
  const provider = traces.map((trace) => trace.server?.provider).filter((value): value is number => typeof value === "number");
  intervals.push({ name: "provider", n: provider.length, median: percentile(provider, 50), p90: percentile(provider, 90), p95: percentile(provider, 95) });
  return { samples: traces.length, warm: traces.filter((trace) => trace.warm).length, intervals };
}

export function mintTraceId(random: () => number = Math.random): string {
  let id = "";
  while (id.length < 16) id += Math.floor(random() * 36).toString(36);
  return id.slice(0, 16);
}

function emptyServer(): ServerTiming {
  return {
    auth: 0,
    quota: 0,
    journal: 0,
    library: 0,
    resonance: 0,
    reference: 0,
    prompt: 0,
    provider: 0,
    secondary: 0,
    validate: 0,
    secondaryReason: "none",
    delivery: "buffered",
  };
}

export function acceptServerTiming(value: unknown): ServerTiming | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const timing = emptyServer();
  for (const key of ["auth", "quota", "journal", "library", "resonance", "reference", "prompt", "provider", "secondary", "validate"] as const) {
    const n = Number(raw[key]);
    timing[key] = Number.isFinite(n) && n >= 0 && n < 120000 ? Math.round(n) : 0;
  }
  const reason = typeof raw.secondaryReason === "string" && REASONS.has(raw.secondaryReason) ? raw.secondaryReason : "none";
  timing.secondaryReason = reason;
  timing.delivery = raw.delivery === "incremental" ? "incremental" : "buffered";
  return timing;
}

const KEY = "solace-latency-traces";
const MAX_TRACES = 40;
let traces: TurnTrace[] = [];
let open: TurnTrace | null = null;
let completed = 0;
const listeners = new Set<() => void>();

function now() {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function networkLabel() {
  if (typeof navigator === "undefined") return "unknown";
  const connection = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection;
  const type = connection?.effectiveType;
  if (type === "slow-2g" || type === "2g" || type === "3g" || type === "4g") return type;
  return "unknown";
}

function notify() {
  for (const listener of listeners) listener();
}

function persist() {
  if (typeof sessionStorage === "undefined") return;
  try {
    const slim = traces.map((trace) => ({
      id: trace.id,
      kind: trace.kind,
      warm: trace.warm,
      network: trace.network,
      origin: 0,
      marks: trace.marks,
      sync: trace.sync,
      server: trace.server,
    }));
    sessionStorage.setItem(KEY, JSON.stringify(slim));
  } catch {
    /* Timing memory is optional. */
  }
}

export function restoreLatency() {
  if (typeof sessionStorage === "undefined") return;
  try {
    const parsed = JSON.parse(sessionStorage.getItem(KEY) ?? "[]") as unknown;
    if (!Array.isArray(parsed)) return;
    const next: TurnTrace[] = [];
    for (const item of parsed.slice(-MAX_TRACES)) {
      if (!item || typeof item !== "object") continue;
      const raw = item as Partial<TurnTrace>;
      if (raw.kind !== "voice" && raw.kind !== "text") continue;
      if (typeof raw.id !== "string" || !/^[a-z0-9]{12,32}$/.test(raw.id)) continue;
      const marks: TurnTrace["marks"] = {};
      if (raw.marks && typeof raw.marks === "object") {
        for (const [stage, at] of Object.entries(raw.marks)) {
          if (!STAGE_SET.has(stage)) continue;
          const n = Number(at);
          if (Number.isFinite(n) && n >= 0) marks[stage as LatencyStage] = n;
        }
      }
      next.push({
        id: raw.id,
        kind: raw.kind,
        warm: raw.warm === true,
        network: typeof raw.network === "string" ? raw.network.slice(0, 16) : "unknown",
        origin: 0,
        marks,
        sync: raw.sync === "current" || raw.sync === "flush" || raw.sync === "local" ? raw.sync : "unknown",
        server: acceptServerTiming(raw.server),
      });
    }
    traces = next;
    completed = next.length;
  } catch {
    traces = [];
  }
}

export function openTurn(kind: "voice" | "text", id = mintTraceId()): TurnTrace {
  open = { id, kind, warm: completed > 0, network: networkLabel(), origin: now(), marks: {}, sync: "unknown", server: null };
  return open;
}

export function currentTurn() {
  return open;
}

export function markLatency(stage: LatencyStage, mode: "first" | "last" = "first") {
  if (!open) {
    if (stage !== "speech-activity" && stage !== "speech-recognition-end" && stage !== "transcript-finalized" && stage !== "endpoint-decision") return;
    openTurn("voice");
  }
  if (!open) return;
  if (mode === "first" && open.marks[stage] != null) return;
  open.marks[stage] = now();
}

export function noteSync(sync: TurnTrace["sync"]) {
  if (open) open.sync = sync;
}

export function noteServerTiming(timing: ServerTiming | null) {
  if (open) open.server = timing;
}

export function finishTurn() {
  if (!open) return null;
  const done = open;
  open = null;
  traces = [...traces, done].slice(-MAX_TRACES);
  completed += 1;
  persist();
  notify();
  return done;
}

export function discardTurn() {
  open = null;
}

export function clearLatency() {
  traces = [];
  open = null;
  completed = 0;
  persist();
  notify();
}

export function latencyTraces() {
  return traces;
}

let reportTraces: TurnTrace[] | null = null;
let reportCache: { samples: number; warm: number; intervals: LatencyInterval[] } | null = null;

/** Same object until the stored turns change. A fresh object every call makes React loop. */
export function latencyReport() {
  if (reportCache && reportTraces === traces) return reportCache;
  reportTraces = traces;
  reportCache = summarizeTraces(traces);
  return reportCache;
}

export function subscribeLatency(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export type VoicePipeline = "baseline" | "optimized" | "incremental";

const PIPELINE_KEY = "solace-voice-pipeline";

export function normalizePipeline(value: unknown): VoicePipeline {
  if (value === "baseline" || value === "incremental") return value;
  return "optimized";
}

export function voicePipeline(): VoicePipeline {
  if (typeof window === "undefined") return "optimized";
  try {
    return normalizePipeline(window.localStorage.getItem(PIPELINE_KEY));
  } catch {
    return "optimized";
  }
}

export function rememberVoicePipeline(pipeline: VoicePipeline) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(PIPELINE_KEY, pipeline);
  window.dispatchEvent(new Event("solace-voice-pipeline"));
}
