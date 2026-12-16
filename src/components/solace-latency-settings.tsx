"use client";

import { useSyncExternalStore } from "react";
import { clearLatency, latencyReport, rememberVoicePipeline, restoreLatency, subscribeLatency, voicePipeline, type VoicePipeline } from "@/lib/solace/latency";

let restored = false;

function ensureRestored() {
  if (restored || typeof window === "undefined") return;
  restored = true;
  restoreLatency();
}

export function SolaceLatencySettings() {
  ensureRestored();
  const report = useSyncExternalStore(subscribeLatency, latencyReport, latencyReport);
  const pipeline = useSyncExternalStore(subscribePipeline, voicePipeline, () => "optimized" as VoicePipeline);
  return (
    <section className="rounded-2xl border border-border px-4 py-4">
      <h2 className="font-display text-xl">Solace voice timing</h2>
      <p className="mt-1 text-sm text-subtle">
        Compares the previous full silence wait with the shorter settled-end wait. Answers, history, and the model stay the same. Numbers are durations only.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {([
          ["optimized", "Optimized"],
          ["baseline", "Previous timing"],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            className={`min-h-11 rounded-full border px-4 text-sm ${pipeline === id ? "border-fg text-fg" : "border-border text-subtle"}`}
            onClick={() => {
              rememberVoicePipeline(id);
              window.dispatchEvent(new Event("solace-voice-pipeline"));
            }}
          >
            {label}
          </button>
        ))}
        <button type="button" className="min-h-11 rounded-full border border-border px-4 text-sm text-subtle" onClick={() => clearLatency()}>
          Clear samples
        </button>
      </div>
      <p className="mt-3 text-xs text-subtle">{report.samples} samples · {report.warm} warm</p>
      <div className="mt-2 grid gap-1">
        {report.intervals.map((row) => (
          <p key={row.name} className="font-mono text-xs text-subtle">
            {row.name} n={row.n} median={row.median ?? "—"} p90={row.p90 ?? "—"} p95={row.p95 ?? "—"}
          </p>
        ))}
      </div>
    </section>
  );
}

function subscribePipeline(listener: () => void) {
  if (typeof window === "undefined") return () => {};
  window.addEventListener("solace-voice-pipeline", listener);
  return () => window.removeEventListener("solace-voice-pipeline", listener);
}
