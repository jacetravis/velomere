"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { flickIntent, otherFace, tiltFromDrag, type InspectionFace, type Sample } from "@/lib/cards/inspection";

export function useCardInspection(enabled: boolean) {
  const [face, setFace] = useState<InspectionFace>("front");
  const [yaw, setYaw] = useState(0);
  const [pitch, setPitch] = useState(0);
  const [spin, setSpin] = useState(0);
  const [owned, setOwned] = useState(false);
  const samples = useRef<Sample[]>([]);
  const origin = useRef({ x: 0, y: 0, width: 180 });
  useEffect(() => {
    if (enabled) return;
    setFace("front");
    setYaw(0);
    setPitch(0);
    setSpin(0);
    setOwned(false);
  }, [enabled]);
  const reset = () => {
    setYaw(0);
    setPitch(0);
  };
  const turn = () => {
    setFace((current) => otherFace(current));
    setSpin((current) => current + 180);
    setYaw(0);
    setPitch(0);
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
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) return;
      if (Math.abs(dx) < 8) return;
      setOwned(true);
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        /* The gesture can finish without capture. */
      }
    }
    samples.current = [...samples.current, { t: event.timeStamp, x: event.clientX, y: event.clientY }].slice(-12);
    const tilt = tiltFromDrag(dx, dy, origin.current.width);
    setYaw(tilt.yaw);
    setPitch(tilt.pitch);
  };
  const pointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    if (!enabled) return;
    const flick = owned ? flickIntent(samples.current, event.timeStamp) : null;
    samples.current = [];
    setOwned(false);
    setYaw(0);
    setPitch(0);
    if (flick) turn();
  };
  return { face, yaw, pitch, spin, owned, reset, turn, pointerDown, pointerMove, pointerUp };
}

export function CardInspection({
  enabled,
  inspection,
  children,
}: {
  enabled: boolean;
  inspection: ReturnType<typeof useCardInspection>;
  children: ReactNode;
}) {
  const reduced = useRef(false);
  useEffect(() => {
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }, []);
  if (!enabled) return <>{children}</>;
  return (
    <div
      className="card-inspect"
      data-inspection-face={inspection.face}
      style={{
        transform: `rotateX(${inspection.pitch}deg) rotateY(${inspection.spin + inspection.yaw}deg)`,
        transition: inspection.owned || reduced.current ? "none" : "transform 480ms cubic-bezier(0.22, 0.7, 0.2, 1)",
        transformStyle: "preserve-3d",
      }}
      onPointerDown={inspection.pointerDown}
      onPointerMove={inspection.pointerMove}
      onPointerUp={inspection.pointerUp}
      onPointerCancel={inspection.pointerUp}
    >
      {children}
    </div>
  );
}
