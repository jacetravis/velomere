"use client";

import { useEffect, useRef } from "react";
import type { SpokenMark } from "@/lib/solace/speech";

export type PresenceMode = "hidden" | "listening" | "thinking" | "speaking";

export type MoodName = "calm" | "warmth" | "grief" | "wonder" | "edge";

export function readMood(text: string): { name: MoodName; pace: number; tension: number } {
  const line = text.toLowerCase();
  const hits = (words: string[]) => words.reduce((count, word) => count + (line.includes(word) ? 1 : 0), 0);
  const grief = hits(["grief", "grieving", "sorrow", "mourning", "ache", "lonely", "afraid", "sadness", "hurts", "loss"]);
  const warmth = hits(["love", "gentle", "warmth", "kindness", "i am here", "i'm here", "held", "peace", "softly", "dear"]);
  const wonder = hits(["wonder", "mystery", "threshold", "veil", "dream"]);
  const edge = hits(["i won't", "that's enough", "boundary", "i cannot", "do not", "danger"]);
  const asking = (text.match(/\?/g) ?? []).length;
  if (edge > warmth && edge >= grief && edge > 0) return { name: "edge", pace: 0.72, tension: 0.86 };
  if (grief > warmth && grief > 0) return { name: "grief", pace: 1.55, tension: 0.34 };
  if (wonder + asking > warmth && wonder + asking > 0) return { name: "wonder", pace: 1.05, tension: 0.28 };
  if (warmth > 0) return { name: "warmth", pace: 1.22, tension: 0.22 };
  return { name: "calm", pace: 1.08, tension: 0.4 };
}

export function blendMood(line: string, sentence: string) {
  const now = readMood(sentence);
  if (now.name !== "calm") return now;
  return readMood(line);
}

export function wordEmphasis(word: string, kind: "word" | "sentence") {
  const clean = word.replace(/[^a-z']/gi, "");
  const vowels = (clean.match(/[aeiouy]/gi) ?? []).length;
  const length = Math.min(1, clean.length / 9);
  const punct = /[!?]/.test(word) ? 0.38 : /[,;:—]/.test(word) ? 0.14 : 0;
  const sentence = kind === "sentence" ? 0.42 : 0;
  const shout = clean.length > 2 && word === word.toUpperCase() && /[A-Z]/.test(word) ? 0.22 : 0;
  return Math.min(1, 0.26 + vowels * 0.07 + length * 0.28 + punct + sentence + shout);
}

const TINT: Record<MoodName, string> = {
  calm: "var(--color-accent)",
  warmth: "color-mix(in oklab, var(--color-accent) 58%, #e8c4a4)",
  grief: "color-mix(in oklab, var(--color-accent) 42%, #8ea4c9)",
  wonder: "color-mix(in oklab, var(--color-accent) 46%, #f3f6ff)",
  edge: "color-mix(in oklab, var(--color-accent) 38%, #a84832)",
};

const MOTES = [
  { angle: 0.2, orbit: 0.92 },
  { angle: 2.3, orbit: 1.08 },
  { angle: 4.15, orbit: 0.78 },
];

export function SolacePresence({ mode, line, mark }: { mode: PresenceMode; line: string; mark: SpokenMark | null }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const motesRef = useRef<Array<HTMLSpanElement | null>>([]);
  const levelRef = useRef(0.16);
  const targetRef = useRef(0.16);
  const rippleRef = useRef(0);
  const spinRef = useRef(0);
  const moodRef = useRef(readMood(""));
  const emphasisRef = useRef(0.3);
  const markKey = mark ? `${mark.kind}:${mark.word}:${mark.sentence}` : "";

  useEffect(() => {
    if (mode !== "speaking" || !mark) return;
    const mood = blendMood(line, mark.sentence || line);
    moodRef.current = mood;
    const emphasis = wordEmphasis(mark.word, mark.kind);
    emphasisRef.current = emphasis;
    targetRef.current = Math.min(1, 0.22 + emphasis * (mark.kind === "sentence" ? 0.95 : 0.78));
    if (mark.kind === "sentence") rippleRef.current = 1;
  }, [markKey, mode, line, mark]);

  useEffect(() => {
    if (mode === "hidden") return;
    const root = rootRef.current;
    if (!root) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const mood = mode === "speaking" ? moodRef.current : readMood("");
      const floor = mode === "listening" ? 0.16 : mode === "thinking" ? 0.34 + 0.16 * (0.5 + 0.5 * Math.sin(now / (900 * mood.pace))) : 0.12;
      if (mode !== "speaking") targetRef.current = floor;
      const target = targetRef.current;
      const rise = mood.tension > 0.7 ? 16 : 9;
      const fall = (mode === "speaking" ? 1.7 : 2.4) / mood.pace;
      const rate = levelRef.current < target ? rise : fall;
      levelRef.current += (target - levelRef.current) * (1 - Math.exp(-rate * dt));
      if (mode === "speaking") targetRef.current += (floor - targetRef.current) * (1 - Math.exp(-(fall * 0.45) * dt));
      rippleRef.current *= Math.exp(-2.4 * dt);
      if (!reduce) spinRef.current += dt * (mode === "speaking" ? 16 + levelRef.current * 48 : mode === "thinking" ? 7 / mood.pace : 2.2);
      const flicker = reduce ? 0.45 : 0.5 + 0.5 * Math.sin(now / (mode === "speaking" ? 78 / (0.55 + emphasisRef.current) : 240 * mood.pace));
      root.dataset.mood = mood.name;
      root.style.setProperty("--level", levelRef.current.toFixed(3));
      root.style.setProperty("--flicker", flicker.toFixed(3));
      root.style.setProperty("--ripple", rippleRef.current.toFixed(3));
      root.style.setProperty("--spin", `${spinRef.current.toFixed(2)}deg`);
      root.style.setProperty("--spin-back", `${(-spinRef.current * 1.35).toFixed(2)}deg`);
      root.style.setProperty("--tint", TINT[mood.name]);
      const radius = root.offsetWidth * 0.46;
      motesRef.current.forEach((node, index) => {
        if (!node) return;
        const mote = MOTES[index];
        if (!mote) return;
        const angle = (spinRef.current * Math.PI) / 180 + mote.angle;
        const reach = radius * mote.orbit * (0.86 + levelRef.current * 0.18);
        node.style.transform = `translate(${Math.cos(angle) * reach}px, ${Math.sin(angle) * reach * 0.92}px)`;
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [mode]);

  if (mode === "hidden") return null;
  const caption = mode === "thinking" ? "Considering" : "";
  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center">
      <div className="flex flex-col items-center">
        <div ref={rootRef} className="solace-orb" data-mode={mode} data-mood="calm">
          <span className="solace-orb__veil" />
          <span className="solace-orb__ground" />
          <span className="solace-orb__halo" />
          <span className="solace-orb__ripple" />
          <span className="solace-orb__ring" />
          <span className="solace-orb__ring solace-orb__ring--inner" />
          <span className="solace-orb__core" />
          <span className="solace-orb__filament" />
          <span className="solace-orb__spec" />
          {MOTES.map((mote, index) => (
            <span key={mote.angle} ref={(node) => { motesRef.current[index] = node; }} className="solace-orb__mote" />
          ))}
        </div>
        {caption ? <p className="mt-5 text-center font-display text-xl tracking-tight text-fg/80">{caption}</p> : null}
        <p className="sr-only" role="status" aria-live="polite">
          {mode === "thinking" ? "Solace is considering your message." : mode === "speaking" ? "Solace is speaking." : "Listening."}
        </p>
      </div>
    </div>
  );
}
