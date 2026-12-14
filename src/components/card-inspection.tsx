"use client";

import { cloneElement, isValidElement, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { facingFromSpin, flickIntent, tiltFromDrag, type Sample } from "@/lib/cards/inspection";

const REST_YAW = 0;
const REST_PITCH = 0;
const DEPTH = 18;
const STOCK_STEP = 0.5;
const STOCK_Z = Array.from({ length: Math.round(DEPTH / STOCK_STEP) + 1 }, (_, i) =>
  Number((-DEPTH / 2 + i * STOCK_STEP).toFixed(2)),
).filter((z) => Math.abs(z) <= DEPTH / 2 - 0.6);

function plyColor(z: number) {
  const coat = Math.abs(z) / (DEPTH / 2);
  const core = [210, 190, 164];
  const face = [238, 226, 208];
  const mix = 0.62 + coat * 0.38;
  const rgb = core.map((channel, index) => Math.round(channel + (face[index] - channel) * mix));
  return `rgb(${rgb[0]} ${rgb[1]} ${rgb[2]})`;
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
          {STOCK_Z.map((z, index) => (
            <div
              key={z}
              aria-hidden
              className="card-slab-stock"
              style={{
                transform: `translateZ(${z}px)`,
                backgroundColor: plyColor(z),
                backgroundPosition: `${(index * 11) % 64}px ${(index * 17) % 64}px`,
              }}
            />
          ))}
          <div aria-hidden className="card-slab-sheen card-slab-sheen-top" />
          <div aria-hidden className="card-slab-sheen card-slab-sheen-bottom" />
          <div aria-hidden className="card-slab-sheen card-slab-sheen-left" />
          <div aria-hidden className="card-slab-sheen card-slab-sheen-right" />
          <div className="card-slab-face card-slab-front" style={{ transform: `translateZ(${DEPTH / 2 + 0.35}px)` }}>
            <div className="card-slab-raster">
              {children}
              <div aria-hidden className="card-slab-dof">
                {focusCopy(children)}
              </div>
              <div aria-hidden className="card-slab-light" />
            </div>
          </div>
          <div className="card-slab-face card-slab-back" style={{ transform: `rotateY(180deg) translateZ(${DEPTH / 2 + 0.35}px)` }}>
            <div className="card-slab-raster">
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
    </div>
  );
}