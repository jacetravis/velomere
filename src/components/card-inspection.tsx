"use client";

import { cloneElement, isValidElement, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { facingFromSpin, flickIntent, tiltFromDrag, type Sample } from "@/lib/cards/inspection";

const REST_YAW = 0;
const REST_PITCH = 0;
const DEPTH = 22;

function stockFacets(radius: number) {
  if (radius < 2) return [];
  const chord = Math.max(4, radius * 0.62);
  const steps: number[] = [];
  for (let deg = 4; deg <= 86; deg += 8) steps.push(deg);
  const corners = ["br", "bl", "tr", "tl"] as const;
  return corners.flatMap((corner) =>
    steps.map((theta) => {
      const t = (theta * Math.PI) / 180;
      const across = radius - Math.sin(t) * radius - chord / 2;
      const along = radius - Math.cos(t) * radius - DEPTH / 2;
      const style: CSSProperties = { width: chord, height: DEPTH };
      if (corner === "br") {
        style.right = across;
        style.bottom = along;
        style.transform = `rotateZ(${-theta}deg) rotateX(90deg)`;
      } else if (corner === "bl") {
        style.left = across;
        style.bottom = along;
        style.transform = `rotateZ(${theta}deg) rotateX(90deg)`;
      } else if (corner === "tr") {
        style.right = across;
        style.top = along;
        style.transform = `rotateZ(${180 + theta}deg) rotateX(90deg)`;
      } else {
        style.left = across;
        style.top = along;
        style.transform = `rotateZ(${180 - theta}deg) rotateX(90deg)`;
      }
      return { key: `${corner}-${theta}`, style };
    }),
  );
}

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

function focusCopy(node: ReactNode) {
  if (!isValidElement<{ className?: string }>(node)) return null;
  const current = node.props.className;
  return cloneElement(node, {
    className: current ? `${current} card-focus-copy` : "card-focus-copy",
  });
}

export function CardInspection({
  enabled,
  quiet = false,
  inspection,
  backSrc,
  backStyle,
  radius = 12,
  children,
}: {
  enabled: boolean;
  quiet?: boolean;
  inspection: ReturnType<typeof useCardInspection>;
  backSrc?: string;
  backStyle?: CSSProperties;
  radius?: number;
  children: ReactNode;
}) {
  if (!enabled) return <>{children}</>;
  return (
    <div
      className={`card-well card-inspect${inspection.owned && !quiet ? " is-owned" : ""}`}
      data-inspection-face={inspection.face}
      style={{
        ["--hold-yaw" as string]: quiet ? 0 : inspection.yaw,
        ["--hold-pitch" as string]: quiet ? 0 : inspection.pitch,
        ["--hold-spin" as string]: inspection.spin,
        ["--slab-radius" as string]: `${radius}px`,
        ["--slab-depth" as string]: `${DEPTH}px`,
      }}
      onPointerDown={quiet ? undefined : inspection.pointerDown}
      onPointerMove={quiet ? undefined : inspection.pointerMove}
      onPointerUp={quiet ? undefined : inspection.pointerUp}
      onPointerCancel={quiet ? undefined : inspection.pointerUp}
    >
      <div aria-hidden className="card-hold-shadow" />
      <div className="card-turn">
        <div className="card-slab">
          <div aria-hidden className="card-slab-stock card-slab-stock-left" />
          <div aria-hidden className="card-slab-stock card-slab-stock-right" />
          <div aria-hidden className="card-slab-stock card-slab-stock-top" />
          <div aria-hidden className="card-slab-stock card-slab-stock-bottom" />
          {stockFacets(radius).map((facet) => (
            <div key={facet.key} aria-hidden className="card-slab-stock card-slab-facet" style={facet.style} />
          ))}
          <div className="card-slab-face card-slab-front" style={{ transform: `translateZ(${DEPTH / 2 + 0.4}px)` }}>
            {children}
            <div aria-hidden className="card-slab-dof">
              {focusCopy(children)}
            </div>
            <div aria-hidden className="card-slab-light" />
          </div>
          <div className="card-slab-face card-slab-back" style={{ transform: `rotateY(180deg) translateZ(${DEPTH / 2 + 0.4}px)` }}>
            {backSrc ? (
              <img src={backSrc} alt="" draggable={false} className="h-full w-full object-cover" style={backStyle} />
            ) : null}
            {backSrc ? (
              <img src={backSrc} alt="" draggable={false} aria-hidden className="card-slab-dof h-full w-full object-cover" style={backStyle} />
            ) : null}
            <div aria-hidden className="card-slab-light" />
          </div>
        </div>
      </div>
    </div>
  );
}