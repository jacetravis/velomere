"use client";

import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { facingFromSpin, releaseTurn, tiltFromDrag, type Sample } from "@/lib/cards/inspection";
import { edgeLook } from "@/lib/cards/edge";
import { finishLight, finishResponse } from "@/lib/cards/edge-light";
import { cornerFacets, facePlanes, stockDepth, straightWallInset, wallSeam, type CornerFacet } from "@/lib/cards/slab-geometry";

const REST_YAW = 0;
const REST_PITCH = 0;

export type CardDiagnostic = {
  depth?: number;
  grain?: boolean;
  light?: boolean;
  shade?: boolean;
  wire?: boolean;
};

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
    const flick = releaseTurn("up", owned, samples.current, event.timeStamp);
    samples.current = [];
    setOwned(false);
    setYaw(REST_YAW);
    setPitch(REST_PITCH);
    if (flick === "right") setSpin((current) => current + 180);
    else if (flick === "left") setSpin((current) => current - 180);
  };
  const pointerCancel = () => {
    if (!enabled) return;
    samples.current = [];
    setOwned(false);
    setYaw(REST_YAW);
    setPitch(REST_PITCH);
  };
  return { face: facingFromSpin(spin), yaw, pitch, spin, owned, reset, pointerDown, pointerMove, pointerUp, pointerCancel };
}

function facetBox(facet: CornerFacet, depth: number): CSSProperties {
  const x = facet.alongX - facet.span / 2;
  const y = facet.alongY - (depth + 0.4) / 2;
  const place =
    facet.corner === "tl"
      ? { left: x, top: y }
      : facet.corner === "tr"
        ? { right: x, top: y }
        : facet.corner === "bl"
          ? { left: x, bottom: y }
          : { right: x, bottom: y };
  return {
    width: facet.span,
    height: depth + 0.4,
    ...place,
    transform: `rotateZ(${facet.spin}deg) rotateX(90deg)`,
    ["--nx" as string]: facet.nx,
    ["--ny" as string]: facet.ny,
    ["--nz" as string]: 0,
  };
}

export function CardInspection({
  enabled,
  quiet = false,
  inspection,
  backSrc,
  backStyle,
  radius = 12,
  edge = 100,
  edgeColor = 0,
  edgeSat = 0,
  edgeLight = 26,
  facePx,
  diagnostic,
  children,
}: {
  enabled: boolean;
  quiet?: boolean;
  inspection: ReturnType<typeof useCardInspection>;
  backSrc?: string;
  backStyle?: CSSProperties;
  radius?: number;
  edge?: number;
  edgeColor?: number;
  edgeSat?: number;
  edgeLight?: number;
  /** Width of the drawn face, in CSS px. The edge is 2.17728× the fraction of a real card. */
  facePx?: number;
  diagnostic?: CardDiagnostic;
  children: ReactNode;
}) {
  if (!enabled) return <>{children}</>;
  const depth = diagnostic?.depth ?? stockDepth(facePx ?? 0);
  const planes = facePlanes(depth);
  const look = edgeLook(edge, edgeColor, edgeSat, edgeLight);
  const finish = finishLight(look.finish);
  const response = finishResponse(edge);
  const facets = cornerFacets(radius);
  const seam = wallSeam(radius);
  return (
    <div
      className={`card-well card-inspect${inspection.owned && !quiet ? " is-owned" : ""}`}
      data-inspection-face={inspection.face}
      data-finish={look.finish}
      data-catch={response > 0 ? "on" : "off"}
      data-grain={diagnostic?.grain === false ? "off" : "on"}
      data-light={diagnostic?.light === false ? "off" : "on"}
      data-shade={diagnostic?.shade === false ? "off" : "on"}
      data-wire={diagnostic?.wire ? "on" : "off"}
      style={{
        ["--hold-yaw" as string]: quiet ? 0 : inspection.yaw,
        ["--hold-pitch" as string]: quiet ? 0 : inspection.pitch,
        ["--hold-spin" as string]: inspection.spin,
        ["--slab-radius" as string]: `${radius}px`,
        ["--slab-depth" as string]: `${planes.depth}px`,
        ["--card-span" as string]: `${Math.max(120, facePx || 200)}px`,
        ["--slab-edge" as string]: look.background,
        ["--slab-seam" as string]: `${seam}px`,
        ["--slab-inset" as string]: `${straightWallInset(radius)}px`,
        ["--finish-shade" as string]: finish.shade,
        ["--finish-gleam" as string]: response,
        ["--spec-span" as string]: `${finish.span}%`,
      }}
      onPointerDown={quiet ? undefined : inspection.pointerDown}
      onPointerMove={quiet ? undefined : inspection.pointerMove}
      onPointerUp={quiet ? undefined : inspection.pointerUp}
      onPointerCancel={quiet ? undefined : inspection.pointerCancel}
    >
      <div aria-hidden className="card-hold-shadow" />
      <div className="card-turn">
        <div className="card-slab">
          {(["left", "right", "top", "bottom"] as const).map((side) => (
            <div key={side} aria-hidden className={`card-slab-edge card-slab-wall card-slab-wall-${side}`} />
          ))}
          {facets.map((facet) => (
            <div key={facet.id} aria-hidden className="card-slab-edge card-slab-facet" style={facetBox(facet, planes.depth)} />
          ))}
          <div className="card-slab-face card-slab-front" style={{ transform: `translateZ(${planes.frontZ}px)` }}>
            <div className="card-slab-raster">
              {children}
              <div aria-hidden className="card-slab-shade" />
              <div aria-hidden className="card-slab-light" />
            </div>
          </div>
          <div className="card-slab-face card-slab-back" style={{ transform: `rotateY(180deg) translateZ(${planes.frontZ}px)` }}>
            <div className="card-slab-raster">
              {backSrc ? (
                <img src={backSrc} alt="" draggable={false} className="h-full w-full object-cover" style={backStyle} />
              ) : null}
              <div aria-hidden className="card-slab-shade" />
              <div aria-hidden className="card-slab-light" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
