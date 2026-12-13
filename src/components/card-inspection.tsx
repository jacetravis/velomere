"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { facingFromSpin, flickIntent, tiltFromDrag, type Sample } from "@/lib/cards/inspection";

const REST_YAW = 8;
const REST_PITCH = 5;
const DEPTH = 12;

export function useCardInspection(enabled: boolean) {
  const [spin, setSpin] = useState(0);
  const [yaw, setYaw] = useState(REST_YAW);
  const [pitch, setPitch] = useState(REST_PITCH);
  const [owned, setOwned] = useState(false);
  const samples = useRef<Sample[]>([]);
  const origin = useRef({ x: 0, y: 0, width: 180 });
  useEffect(() => {
    if (enabled) {
      setYaw(REST_YAW);
      setPitch(REST_PITCH);
      return;
    }
    setSpin(0);
    setYaw(0);
    setPitch(0);
    setOwned(false);
  }, [enabled]);
  const reset = () => {
    setSpin(0);
    setYaw(REST_YAW);
    setPitch(REST_PITCH);
  };
  const pointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (!enabled || event.button !== 0) return;
    origin.current = { x: event.clientX, y: event.clientY, width: event.currentTarget.clientWidth || 180 };
    samples.current = [{ t: event.timeStamp, x: event.clientX, y: event.clientY }];
  };
  const pointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (!enabled) return;
    const dx = event.clientX - origin.current.x;
    const dy = event.clientY - origin.current.y;
    if (!owned) {
      if (Math.hypot(dx, dy) < 8) return;
      setOwned(true);
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        /* The gesture can finish without capture. */
      }
    }
    samples.current = [...samples.current, { t: event.timeStamp, x: event.clientX, y: event.clientY }].slice(-12);
    const tilt = tiltFromDrag(dx, dy, origin.current.width);
    setYaw(REST_YAW + tilt.yaw);
    setPitch(REST_PITCH + tilt.pitch);
  };
  const pointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    if (!enabled) return;
    const flick = owned ? flickIntent(samples.current, event.timeStamp) : null;
    samples.current = [];
    setOwned(false);
    setYaw(REST_YAW);
    setPitch(REST_PITCH);
    if (flick === "right") setSpin((current) => current + 180);
    else if (flick === "left") setSpin((current) => current - 180);
  };
  return { face: facingFromSpin(spin), yaw, pitch, spin, owned, reset, pointerDown, pointerMove, pointerUp };
}

export function CardInspection({
  enabled,
  inspection,
  backSrc,
  backStyle,
  radius = 12,
  children,
}: {
  enabled: boolean;
  inspection: ReturnType<typeof useCardInspection>;
  backSrc?: string;
  backStyle?: CSSProperties;
  radius?: number;
  children: ReactNode;
}) {
  const reduced = useRef(false);
  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);
  if (!enabled) return <>{children}</>;
  const depth = `${DEPTH}px`;
  return (
    <div
      className="card-well card-inspect"
      data-inspection-face={inspection.face}
      style={{ ["--slab-depth" as string]: depth, ["--slab-radius" as string]: `${radius}px` }}
      onPointerDown={inspection.pointerDown}
      onPointerMove={inspection.pointerMove}
      onPointerUp={inspection.pointerUp}
      onPointerCancel={inspection.pointerUp}
    >
      <div
        className="card-slab"
        style={{
          transform: `rotateX(${inspection.pitch}deg) rotateY(${inspection.spin + inspection.yaw}deg)`,
          transition: inspection.owned || reduced.current ? "none" : "transform 620ms cubic-bezier(0.22, 0.8, 0.24, 1)",
        }}
      >
        <div className="card-slab-face card-slab-front" style={{ transform: `translateZ(${DEPTH / 2}px)` }}>
          {children}
        </div>
        <div className="card-slab-face card-slab-back" style={{ transform: `rotateY(180deg) translateZ(${DEPTH / 2}px)` }}>
          {backSrc ? (
            <img src={backSrc} alt="" draggable={false} className="h-full w-full object-cover" style={backStyle} />
          ) : null}
        </div>
        <div aria-hidden className="card-slab-edge card-slab-edge-left" />
        <div aria-hidden className="card-slab-edge card-slab-edge-right" />
        <div aria-hidden className="card-slab-edge card-slab-edge-top" />
        <div aria-hidden className="card-slab-edge card-slab-edge-bottom" />
      </div>
    </div>
  );
}