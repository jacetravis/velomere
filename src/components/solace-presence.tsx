"use client";

import { useEffect, useRef, useState } from "react";
import {
  blendExpression,
  carryEmphasis,
  createField,
  expression,
  fieldSettled,
  filaments,
  readExpression,
  retarget,
  stepField,
  type Expression,
  type FieldState,
  type PresenceMode,
} from "@/lib/solace/presence-field";
import type { SpokenMark } from "@/lib/solace/speech-marks";

export type { PresenceMode };

type Rgb = { r: number; g: number; b: number };

function parseColor(value: string, fallback: Rgb): Rgb {
  const hex = value.trim().match(/^#([0-9a-f]{6})$/i);
  if (!hex?.[1]) return fallback;
  return { r: parseInt(hex[1].slice(0, 2), 16), g: parseInt(hex[1].slice(2, 4), 16), b: parseInt(hex[1].slice(4, 6), 16) };
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return { r: a.r + (b.r - a.r) * t, g: a.g + (b.g - a.g) * t, b: a.b + (b.b - a.b) * t };
}

function rgba(color: Rgb, alpha: number) {
  return `rgba(${Math.round(color.r)}, ${Math.round(color.g)}, ${Math.round(color.b)}, ${alpha})`;
}

function themeColors(node: HTMLElement) {
  const style = getComputedStyle(node);
  return {
    accent: parseColor(style.getPropertyValue("--color-accent"), { r: 228, g: 192, b: 122 }),
    fg: parseColor(style.getPropertyValue("--color-fg"), { r: 244, g: 234, b: 210 }),
    bg: parseColor(style.getPropertyValue("--color-bg"), { r: 7, g: 6, b: 5 }),
  };
}

const LABEL: Partial<Record<PresenceMode, string>> = {
  considering: "Considering",
  paused: "Paused",
  error: "Not available",
};

const fields = new Map<string, FieldState>();

export function releasePresence(scope: string) {
  if (!scope || scope === "bench") return;
  fields.delete(scope);
}

export function SolacePresence({
  mode,
  line,
  mark,
  forced,
  reduced,
  speed = 1,
  scope = "unscoped",
}: {
  mode: PresenceMode;
  line: string;
  mark: SpokenMark | null;
  forced?: Partial<Expression> | null;
  reduced?: boolean;
  speed?: number;
  scope?: string;
}) {
  const frameRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fieldRef = useRef<FieldState>(fields.get(scope) ?? createField(mode));
  const modeRef = useRef(mode);
  const lineRef = useRef(line);
  const forcedRef = useRef(forced);
  const speedRef = useRef(speed);
  const reducedRef = useRef(reduced);
  const seenRef = useRef(0);
  const sentenceRef = useRef("");
  const kickRef = useRef<() => void>(() => {});
  const sizeRef = useRef({ width: 0, height: 0 });
  modeRef.current = mode;
  lineRef.current = line;
  forcedRef.current = forced;
  speedRef.current = speed;
  reducedRef.current = reduced;
  const live = mode === "idle" ? "idle" : mode === "considering" || mode === "speaking" ? "open" : "compact";

  useEffect(() => {
    if (!mark || mark.seq === seenRef.current || mode !== "speaking") return;
    seenRef.current = mark.seq;
    sentenceRef.current = mark.sentence || line;
    const length = Math.max(1, line.length);
    const progress = Math.min(1, Math.max(0, mark.charIndex / length));
    const amount = mark.kind === "sentence" ? 0.48 + Math.min(0.2, mark.word.length / 40) : 0.28 + Math.min(0.45, mark.word.length / 18);
    fieldRef.current = carryEmphasis(fieldRef.current, progress, amount);
  }, [mark, mode, line]);

  useEffect(() => {
    const frame = frameRef.current;
    const canvas = canvasRef.current;
    if (!frame || !canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    fieldRef.current = fields.get(scope) ?? createField(modeRef.current);
    let raf = 0;
    let running = true;
    let last = performance.now();
    const colors = { current: themeColors(frame) };
    const measure = () => {
      const rect = frame.getBoundingClientRect();
      sizeRef.current = { width: rect.width, height: rect.height };
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.max(1, Math.round(rect.width * dpr));
      const height = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    measure();
    const theme = new MutationObserver(() => {
      colors.current = themeColors(frame);
    });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    const paint = (now: number) => {
      if (!running) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const mediaReduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const reduce = reducedRef.current ?? mediaReduce;
      const spoken = modeRef.current === "speaking" ? lineRef.current : "";
      const phrase = modeRef.current === "speaking" ? sentenceRef.current || spoken : "";
      const felt = { ...blendExpression(readExpression(spoken), readExpression(phrase), phrase && phrase !== spoken ? 0.62 : 0), ...forcedRef.current };
      felt.emphasis = fieldRef.current.pulse;
      fieldRef.current = stepField(retarget(fieldRef.current, modeRef.current, felt), dt * Math.max(0.2, speedRef.current), reduce);
      if (modeRef.current !== "idle" && !document.hidden) {
        const { width, height } = sizeRef.current;
        const dpr = canvas.width / Math.max(1, width);
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        context.clearRect(0, 0, width, height);
        const pose = fieldRef.current.pose;
        const ink = mix(colors.current.accent, colors.current.fg, pose.expression.warmth * 0.35);
        const deep = mix(ink, colors.current.bg, pose.expression.weight * 0.45);
        const wash = context.createRadialGradient(width * 0.5, height * 0.55, 4, width * 0.5, height * 0.5, width * (0.18 + pose.openness * 0.28));
        wash.addColorStop(0, rgba(ink, 0.05 + pose.luminosity * 0.08));
        wash.addColorStop(1, rgba(ink, 0));
        context.fillStyle = wash;
        context.fillRect(0, 0, width, height);
        context.lineCap = "round";
        context.lineJoin = "round";
        const drawn = filaments(fieldRef.current);
        const place = (point: { x: number; y: number }) => ({ x: width * (0.5 + point.x), y: height * (0.52 + point.y * 0.78) });
        for (const filament of drawn) {
          context.beginPath();
          filament.points.forEach((point, index) => {
            const at = place(point);
            if (index === 0) context.moveTo(at.x, at.y);
            else context.lineTo(at.x, at.y);
          });
          context.strokeStyle = rgba(ink, 0.05 + pose.luminosity * 0.08);
          context.lineWidth = 2.4 + pose.softness * 3.2;
          context.stroke();
        }
        const bridges = pose.expression.coherence;
        for (let strand = 0; strand < drawn.length - 1; strand += 1) {
          for (const step of [7, 13, 19]) {
            const from = drawn[strand]?.points[step];
            const to = drawn[strand + 1]?.points[step];
            if (!from || !to) continue;
            const a = place(from);
            const b = place(to);
            context.beginPath();
            context.moveTo(a.x, a.y);
            context.lineTo(b.x, b.y);
            context.strokeStyle = rgba(deep, (0.04 + bridges * 0.08) * (0.4 + from.light));
            context.lineWidth = 0.6;
            context.stroke();
          }
        }
        for (const filament of drawn) {
          for (let index = 1; index < filament.points.length; index += 1) {
            const previous = filament.points[index - 1];
            const point = filament.points[index];
            if (!previous || !point) continue;
            const from = place(previous);
            const to = place(point);
            context.beginPath();
            context.moveTo(from.x, from.y);
            context.lineTo(to.x, to.y);
            context.strokeStyle = rgba(mix(ink, deep, 0.4 - point.light * 0.25), 0.12 + point.light * (0.22 + pose.luminosity * 0.45));
            context.lineWidth = 0.45 + point.light * (0.7 + pose.softness);
            context.stroke();
          }
        }
      }
      const settled = fieldSettled(fieldRef.current);
      const dormant = document.hidden || (modeRef.current === "idle" && settled);
      if (dormant || (reduce && settled && modeRef.current !== "speaking")) {
        raf = 0;
        return;
      }
      raf = requestAnimationFrame(paint);
    };
    const start = () => {
      if (raf || !running) return;
      last = performance.now();
      colors.current = themeColors(frame);
      raf = requestAnimationFrame(paint);
    };
    kickRef.current = start;
    const onVisible = () => {
      if (!document.hidden) start();
    };
    start();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      fields.set(scope, fieldRef.current);
      running = false;
      kickRef.current = () => {};
      cancelAnimationFrame(raf);
      observer.disconnect();
      theme.disconnect();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [scope]);

  useEffect(() => {
    kickRef.current();
  }, [mode, mark, reduced, speed, forced]);

  const label = LABEL[mode] ?? "";
  return (
    <div ref={frameRef} className="solace-presence" data-live={live} aria-hidden={mode === "idle"}>
      <canvas ref={canvasRef} className="solace-presence__canvas" />
      {label ? <p className="solace-presence__label">{label}</p> : null}
      <p className="sr-only" role="status">
        {mode === "considering"
          ? "Solace is considering your message."
          : mode === "speaking"
            ? "Solace is speaking."
            : mode === "listening"
              ? "Listening."
              : mode === "paused"
                ? "Listening is paused."
                : mode === "error"
                  ? "Solace is not available."
                  : ""}
      </p>
    </div>
  );
}

const SAMPLE = "There is grief in the leaving, and still a tenderness. Perhaps the threshold can stay quiet.";

export function PresenceBench() {
  const [mode, setMode] = useState<PresenceMode>("considering");
  const [reduced, setReduced] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [mark, setMark] = useState<SpokenMark | null>(null);
  const [warmth, setWarmth] = useState(0.2);
  const [tension, setTension] = useState(0.15);
  const [weight, setWeight] = useState(0.2);
  const [wonder, setWonder] = useState(0.2);
  const timer = useRef(0);
  useEffect(() => () => window.clearInterval(timer.current), []);
  const speak = () => {
    window.clearInterval(timer.current);
    const words = SAMPLE.split(/\s+/);
    let index = 0;
    let cursor = 0;
    setMode("speaking");
    timer.current = window.setInterval(() => {
      const word = words[index];
      if (!word) {
        window.clearInterval(timer.current);
        setMode("idle");
        return;
      }
      const at = SAMPLE.indexOf(word, cursor);
      setMark({
        seq: index + 1,
        source: "estimate",
        kind: /[.!?]$/.test(word) ? "sentence" : "word",
        word,
        sentence: SAMPLE,
        charIndex: Math.max(0, at),
      });
      cursor = Math.max(0, at) + word.length;
      index += 1;
    }, 220);
  };
  const modes: PresenceMode[] = ["idle", "listening", "considering", "speaking", "paused", "error"];
  return (
    <div className="grid gap-3">
      <p className="text-sm text-subtle">A local view of the presence. It does not call Solace or open the microphone.</p>
      <SolacePresence
        scope="bench"
        mode={mode}
        line={SAMPLE}
        mark={mark}
        reduced={reduced}
        speed={speed}
        forced={expression({ warmth, tension, weight, wonder })}
      />
      <div className="flex flex-wrap gap-2">
        {modes.map((item) => (
          <button key={item} type="button" className="rounded-full border border-border px-3 py-1 text-sm capitalize" onClick={() => setMode(item)}>
            {item}
          </button>
        ))}
        <button type="button" className="rounded-full border border-border px-3 py-1 text-sm" onClick={speak}>
          Synthetic speech
        </button>
      </div>
      <label className="flex items-center justify-between gap-3 text-sm">
        Reduced motion
        <input type="checkbox" checked={reduced} onChange={(event) => setReduced(event.target.checked)} />
      </label>
      <label className="grid gap-1 text-sm">
        Transition speed
        <input type="range" min={0.4} max={2} step={0.1} value={speed} onChange={(event) => setSpeed(Number(event.target.value))} />
      </label>
      {(
        [
          ["Warmth", warmth, setWarmth],
          ["Tension", tension, setTension],
          ["Weight", weight, setWeight],
          ["Wonder", wonder, setWonder],
        ] as const
      ).map(([name, value, setValue]) => (
        <label key={name} className="grid gap-1 text-sm">
          {name}
          <input type="range" min={0} max={1} step={0.01} value={value} onChange={(event) => setValue(Number(event.target.value))} />
        </label>
      ))}
    </div>
  );
}
