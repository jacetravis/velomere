"use client";

import { useLayoutEffect, useRef, type CSSProperties } from "react";
import type { CutScene } from "@/lib/physical-deck/visual/cut";
import { compileFluid, FLUID_EASE, type FluidActor } from "@/lib/physical-deck/visual/choreography";
import type { ZoneMap } from "@/lib/physical-deck/visual/compile";
import type { PicturedScene } from "@/lib/physical-deck/visual/playback";
import { EDGE_SLIP } from "@/lib/cut-style";
import { paperTone } from "@/lib/cards/edge";

const LIPS = 16;

export type MotionProbe = {
  operationId: string | null;
  kind: PicturedScene["kind"];
  style: string | null;
  eventIndex: number | null;
  seq: number | null;
  action: string | null;
  packetCount: number;
  packetIds: number[];
  zones: ZoneMap;
  after: number[];
};

let probe: MotionProbe | null = null;

/** QA hook. Card ids stay off the reader's DOM. */
export function motionProbe() {
  return probe;
}

function publish(next: MotionProbe | null) {
  probe = next;
  if (typeof window !== "undefined" && import.meta.env.DEV) {
    (window as unknown as { __solaceMotion?: () => MotionProbe | null }).__solaceMotion = motionProbe;
  }
}

function paintActor(actor: FluidActor, host: HTMLElement, backSrc: string, backStyle: CSSProperties, edgeColor: string, dir: number, radius: number) {
  const node = document.createElement("div");
  node.className = "trace-proxy";
  node.dataset.fluidRole = actor.role;
  node.dataset.proxyDisplay = "single-card";
  node.style.zIndex = String(actor.zIndex);
  node.style.borderRadius = `${radius}px`;
  if (actor.edgeGap != null) {
    host.style.transformStyle = "flat";
    node.style.transformStyle = "flat";
  }
  if (actor.slab != null) {
    node.style.overflow = "visible";
    node.style.transformOrigin = "50% 50%";
    const thick = actor.slab;
    const stock = `color-mix(in srgb, ${edgeColor} 32%, #e4d9c6)`;
    const stockDeep = `color-mix(in srgb, ${edgeColor} 42%, #d3c7b3)`;
    const face = document.createElement("div");
    face.className = "trace-proxy-face";
    face.style.zIndex = "2";
    face.style.borderRadius = `${radius}px`;
    face.style.background = edgeColor;
    const img = document.createElement("img");
    img.src = backSrc;
    img.alt = "";
    img.draggable = false;
    Object.assign(img.style, backStyle, { width: "100%", height: "100%", objectFit: "cover", borderRadius: "inherit", pointerEvents: "none" });
    face.append(img);
    const side = document.createElement("div");
    side.className = "deck-packet-side";
    side.style.width = `${thick}%`;
    side.style.bottom = `-${thick * 0.72}%`;
    side.style.background = `linear-gradient(${dir > 0 ? 90 : 270}deg, ${stock}, ${stockDeep})`;
    const bottom = document.createElement("div");
    bottom.className = "deck-packet-bottom";
    bottom.style.height = `${thick * 0.72}%`;
    bottom.style[dir > 0 ? "right" : "left"] = `-${thick}%`;
    bottom.style.background = `linear-gradient(180deg, ${stock}, ${stockDeep})`;
    node.append(face, side, bottom);
  } else {
  const cap = actor.edgeGap != null ? 120 : 8;
  const edges = Math.max(1, Math.min(cap, actor.edges ?? 1));
  if (edges > 1) node.style.overflow = "visible";
  if (actor.edgeGap != null) node.style.transformOrigin = "50% 50%";
  const gap = actor.edgeGap ?? 2.8;
  const slip = gap < 1.4 ? EDGE_SLIP : 0.35;
  for (let step = 0; step < edges; step += 1) {
    const depth = edges - 1 - step;
    const face = step === edges - 1;
    const paper = gap < 1.4 ? paperTone(edgeColor, depth) : edgeColor;
    const lip = document.createElement("div");
    lip.className = face ? "trace-proxy-face" : "trace-proxy-edge";
    lip.style.zIndex = String(step + 1);
    lip.style.borderRadius = `${radius}px`;
    const fanX = edges === 1 ? 0 : dir * depth * gap * slip;
    const fanY = edges === 1 ? 0 : depth * gap;
    lip.style.transform = fanX || fanY ? `translate(${fanX}px, ${fanY}px)` : "";
    lip.style.backgroundColor = face ? "" : paper;
    if (face) {
      if (gap >= 1.4) {
        lip.style.boxShadow = `0 ${gap < 2 ? 8 : 16}px ${gap < 2 ? 14 : 28}px rgb(20 14 10 / ${gap < 2 ? 0.2 : 0.32}), inset 0 0 0 1px ${edgeColor}`;
      }
    } else if (gap >= 1.4) {
      lip.style.boxShadow = `inset 0 0 0 1px ${edgeColor}`;
    }
    if (face) {
      const img = document.createElement("img");
      img.src = backSrc;
      img.alt = "";
      img.draggable = false;
      Object.assign(img.style, backStyle, { width: "100%", height: "100%", objectFit: "cover", borderRadius: "inherit", pointerEvents: "none" });
      lip.append(img);
    }
    node.append(lip);
  }
  }
  host.append(node);
  const manual = actor.edgeGap != null;
  const stepped = manual && actor.frames.some((frame) => (frame.zIndex ?? 0) >= 8) && actor.frames.some((frame) => (frame.zIndex ?? 0) < 8);
  if (manual) {
    const above = actor.frames.find((frame) => (frame.zIndex ?? 0) >= 8);
    node.style.zIndex = String(above?.zIndex ?? actor.frames[0]?.zIndex ?? actor.zIndex);
  }
  const animation = node.animate(
    actor.frames.map((frame) => ({
      transform: frame.transform,
      opacity: frame.opacity ?? 1,
      zIndex: manual ? undefined : frame.zIndex ?? actor.zIndex,
      offset: frame.offset,
    })),
    { delay: actor.delay, duration: actor.duration, easing: actor.ease ?? FLUID_EASE, fill: "both" },
  );
  if (stepped) {
    const tuck = actor.frames.find((frame) => (frame.zIndex ?? 0) < 8);
    window.setTimeout(() => {
      node.style.zIndex = String(tuck?.zIndex ?? 2);
    }, actor.delay + actor.duration * (tuck?.offset ?? 0.5));
  }
  return animation;
}

export function PacketFace({
  count,
  backSrc,
  backStyle,
  edgeColor,
  dir,
  radius,
}: {
  count: number;
  backSrc: string;
  backStyle: CSSProperties;
  edgeColor: string;
  dir: number;
  radius: number;
}) {
  const lips = Math.max(1, Math.min(count, LIPS));
  const gap = Math.min(3.4, 0.55 + Math.sqrt(Math.max(1, count)) * 0.42);
  return (
    <>
      {Array.from({ length: lips }, (_, step) => {
        const depth = lips - 1 - step;
        const face = step === lips - 1;
        return (
          <div
            key={step}
            className="trace-card"
            style={{
              transform: `translate(${dir * depth * gap * 0.42}px, ${depth * gap}px)`,
              background: face ? undefined : edgeColor,
              borderRadius: radius,
              zIndex: step + 1,
              boxShadow: face ? "0 14px 28px rgb(0 0 0 / 0.38)" : undefined,
            }}
          >
            {face ? <img src={backSrc} alt="" draggable={false} style={backStyle} /> : null}
          </div>
        );
      })}
    </>
  );
}

export function PhysicalShuffleMotion({
  scene,
  generation,
  reduced,
  hand,
  backSrc,
  backStyle,
  edgeColor,
  radius,
  thickness = 75,
  rate = 1,
  onSettled,
}: {
  scene: PicturedScene;
  generation: number;
  reduced: boolean;
  hand: "left" | "right";
  backSrc: string;
  backStyle: CSSProperties;
  edgeColor: string;
  radius: number;
  thickness?: number;
  rate?: number;
  onSettled: (generation: number) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const settled = useRef(onSettled);
  settled.current = onSettled;
  const paint = useRef({ backSrc, backStyle, edgeColor, radius });
  paint.current = { backSrc, backStyle, edgeColor, radius };
  const runningRef = useRef<Animation[]>([]);
  const finishTimer = useRef<number | null>(null);
  const finishRef = useRef<() => void>(() => {});
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const dir = hand === "left" ? -1 : 1;
  const style = scene.kind === "motion" ? scene.style : "cut";
  const operationId = scene.identity?.operationId ?? null;
  const paceOf = (value: number) => Math.min(5.8, Math.max(1, value));

  useLayoutEffect(() => {
    const node = root.current;
    if (!node) return;
    let closed = false;
    const { backSrc: src, backStyle: face, edgeColor: edge, radius: corner } = paint.current;
    const show = compileFluid(scene, dir, reduced, thickness);
    node.replaceChildren();
    node.dataset.motionDriver = show.driver;
    node.dataset.fluidMs = String(show.duration);
    node.dataset.proxyCount = String(show.actors.length);
    const pace = paceOf(rateRef.current);
    const running = show.actors.map((actor) => {
      const animation = paintActor(actor, node, src, face, edge, dir, corner);
      animation.playbackRate = pace;
      return animation;
    });
    runningRef.current = running;
    const first = show.actors[0];
    const operation = scene.identity?.operationId ?? null;
    publish({
      operationId: operation,
      kind: scene.kind,
      style: scene.kind === "motion" ? scene.style : null,
      eventIndex: 0,
      seq: 0,
      action: show.driver,
      packetCount: first?.ids.length ?? 0,
      packetIds: first ? [...first.ids] : [],
      zones: { draw: [...scene.after] },
      after: [...scene.after],
    });
    const finish = () => {
      if (closed) return;
      closed = true;
      settled.current(generation);
    };
    finishRef.current = finish;
    if (finishTimer.current != null) window.clearTimeout(finishTimer.current);
    finishTimer.current = window.setTimeout(finish, show.duration / pace + 32);
    return () => {
      closed = true;
      if (finishTimer.current != null) window.clearTimeout(finishTimer.current);
      finishTimer.current = null;
      runningRef.current = [];
      for (const animation of running) animation.cancel();
      node.replaceChildren();
    };
  }, [scene, generation, reduced, dir, thickness]);

  useLayoutEffect(() => {
    const pace = paceOf(rate);
    let remaining = 0;
    for (const animation of runningRef.current) {
      animation.playbackRate = pace;
      const timing = animation.effect?.getComputedTiming();
      const end = Number(timing?.endTime ?? 0);
      const now = Number(animation.currentTime ?? 0);
      remaining = Math.max(remaining, Math.max(0, end - now) / pace);
    }
    if (runningRef.current.length === 0) return;
    if (finishTimer.current != null) window.clearTimeout(finishTimer.current);
    finishTimer.current = window.setTimeout(() => finishRef.current(), remaining + 32);
  }, [rate]);

  return (
    <div
      ref={root}
      className="trace-motion trace-fluid"
      data-motion-faithful="trace"
      data-operation-id={operationId ?? ""}
      data-motion-kind={scene.kind}
      data-motion-style={style}
      data-event-count={scene.frames.length}
      aria-hidden
    />
  );
}

export type { PicturedScene, CutScene };
