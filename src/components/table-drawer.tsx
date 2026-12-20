"use client";

import { Layers, Palette, RefreshCw, Shuffle } from "lucide-react";
import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { TableOptionsMenu } from "@/components/table-options-menu";
import { TableThemeMenu } from "@/components/table-theme-menu";
import { clampDrawerPull, drawerVelocity, settleDrawer } from "@/lib/table/drawer-gesture";

export type TableStackTools = {
  reset: () => void;
  save: () => void;
};

type Drag = {
  id: number;
  y: number;
  origin: number;
  wander: number;
  onHandle: boolean;
  samples: { y: number; t: number }[];
};

/**
 * A lip under the table menu. Tap, drag, and flick open the tools that used
 * to float on the cloth. The face is lit with the room lamp; it does not
 * repaint the table.
 */
export function TableDrawer({
  tableSrc,
  journalLabel,
  onJournal,
  showChat,
  onChat,
  spreadId,
  spreads,
  onSpread,
  onReason,
  soft = false,
}: {
  tableSrc: string;
  journalLabel: string | null;
  onJournal: () => void;
  showChat: boolean;
  onChat: () => void;
  spreadId: string;
  spreads: { id: string; name: string }[];
  onSpread: (id: string) => void;
  onReason: () => void;
  soft?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const pullRef = useRef(0);
  const spanRef = useRef(0);
  const openRef = useRef(false);
  const dragRef = useRef<Drag | null>(null);
  const pointerHandled = useRef(false);
  const acted = useRef(0);
  const [open, setOpen] = useState(false);

  const paint = (px: number, dragging: boolean) => {
    const root = rootRef.current;
    const sheet = sheetRef.current;
    pullRef.current = px;
    const state = dragging ? "on" : "off";
    if (root) {
      root.dataset.dragging = state;
      root.style.setProperty("--drawer-pull", `${px}px`);
    }
    if (sheet) sheet.dataset.dragging = state;
  };

  const animateTo = (px: number) => {
    const root = rootRef.current;
    const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!root || reduced) {
      paint(px, false);
      return;
    }
    paint(pullRef.current, false);
    void root.offsetHeight;
    pullRef.current = px;
    root.style.setProperty("--drawer-pull", `${px}px`);
  };

  useLayoutEffect(() => {
    const node = bodyRef.current;
    if (!node) return;
    const measure = () => {
      const next = node.getBoundingClientRect().height;
      spanRef.current = Number.isFinite(next) ? next : 0;
      if (dragRef.current) return;
      const target = openRef.current ? spanRef.current : 0;
      if (Math.abs(pullRef.current - target) < 0.5) return;
      animateTo(target);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [journalLabel, showChat]);

  const commitOpen = (next: boolean) => {
    openRef.current = next;
    setOpen(next);
    animateTo(next ? spanRef.current : 0);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target;
    if (target instanceof Element && target.closest(".table-drawer-tool, .table-drawer-controls")) return;
    dragRef.current = {
      id: event.pointerId,
      y: event.clientY,
      origin: pullRef.current,
      wander: 0,
      onHandle: target instanceof Element && !!target.closest(".table-drawer-pull"),
      samples: [{ y: event.clientY, t: event.timeStamp }],
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* The pointer can end before capture. */
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dy = event.clientY - drag.y;
    drag.wander = Math.max(drag.wander, Math.abs(dy));
    drag.samples.push({ y: event.clientY, t: event.timeStamp });
    if (drag.samples.length > 8) drag.samples.shift();
    paint(clampDrawerPull(drag.origin + dy, spanRef.current), true);
  };

  const finishPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    pointerHandled.current = true;
    window.setTimeout(() => {
      pointerHandled.current = false;
    }, 400);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    drag.samples.push({ y: event.clientY, t: event.timeStamp });
    const wander = Math.max(drag.wander, Math.abs(event.clientY - drag.y));
    if (drag.onHandle && wander < 22) {
      commitOpen(!openRef.current);
      return;
    }
    const decision = settleDrawer({
      pull: pullRef.current,
      span: spanRef.current,
      wander,
      velocity: drawerVelocity(drag.samples),
    });
    const next = decision === "toggle" ? !openRef.current : decision === "open";
    commitOpen(next);
  };

  const runTool = (action: () => void) => {
    const now = performance.now();
    if (now - acted.current < 500) return;
    acted.current = now;
    action();
    requestAnimationFrame(() => commitOpen(false));
  };
  const holdTool = (event: ReactPointerEvent<HTMLElement>) => {
    event.stopPropagation();
  };

  const onPullClick = () => {
    if (pointerHandled.current) return;
    commitOpen(!openRef.current);
  };

  return (
    <div
      ref={rootRef}
      className={soft ? "table-drawer is-soft" : "table-drawer"}
      inert={soft || undefined}
      data-dragging="off"
      style={{ ["--drawer-pull" as string]: "0px" }}
    >
      <div
        ref={sheetRef}
        className="table-drawer-sheet"
        data-dragging="off"
        style={{
          ["--drawer-table" as string]: `url("${tableSrc}")`,
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
      >
        <div
          ref={bodyRef}
          id="table-drawer-tools"
          className="table-drawer-body"
          inert={open ? undefined : true}
        >
          <div className="table-drawer-controls">
            <label htmlFor="spread-choice" className="sr-only">Spread</label>
            <select
              id="spread-choice"
              className="table-drawer-select"
              value={spreadId}
              onPointerDown={holdTool}
              onChange={(event) => runTool(() => onSpread(event.target.value))}
            >
              {spreads.map((spread) => (
                <option key={spread.id} value={spread.id}>{spread.name}</option>
              ))}
            </select>
            <button type="button" className="table-drawer-tool" onPointerDown={holdTool} onClick={() => runTool(onReason)}>
              Reason for pull
            </button>
          </div>
          {journalLabel ? (
            <button type="button" className="table-drawer-tool table-drawer-tool--wide" onPointerDown={holdTool} onClick={() => runTool(onJournal)}>
              {journalLabel}
            </button>
          ) : null}
          {showChat ? (
            <button type="button" className="table-drawer-tool table-drawer-tool--wide" onPointerDown={holdTool} onClick={() => runTool(onChat)}>
              Chat with Solace
            </button>
          ) : null}
        </div>
        <button
          type="button"
          className="table-drawer-pull"
          aria-expanded={open}
          aria-controls="table-drawer-tools"
          aria-label={open ? "Close reading actions" : "Open reading actions"}
          onClick={onPullClick}
        >
          <span className="table-drawer-groove" aria-hidden />
        </button>
      </div>
    </div>
  );
}

/** A lip on the bottom edge. Upward tap, drag, and flick open the table tools. */
export function TableFootDrawer({
  tableSrc,
  showOverlay,
  overlayOn,
  onOverlay,
  onGather,
  soft = false,
}: {
  tableSrc: string;
  showOverlay: boolean;
  overlayOn: boolean;
  onOverlay: () => void;
  onGather: () => void;
  soft?: boolean;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const pullRef = useRef(0);
  const spanRef = useRef(0);
  const openRef = useRef(false);
  const dragRef = useRef<Drag | null>(null);
  const pointerHandled = useRef(false);
  const acted = useRef(0);
  const [open, setOpen] = useState(false);
  const [themesOpen, setThemesOpen] = useState(false);
  const [tableOpen, setTableOpen] = useState(false);

  const paint = (px: number, dragging: boolean) => {
    const root = rootRef.current;
    const sheet = sheetRef.current;
    pullRef.current = px;
    const state = dragging ? "on" : "off";
    if (root) {
      root.dataset.dragging = state;
      root.style.setProperty("--drawer-pull", `${px}px`);
    }
    if (sheet) sheet.dataset.dragging = state;
  };

  const animateTo = (px: number) => {
    const root = rootRef.current;
    const reduced = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!root || reduced) {
      paint(px, false);
      return;
    }
    paint(pullRef.current, false);
    void root.offsetHeight;
    pullRef.current = px;
    root.style.setProperty("--drawer-pull", `${px}px`);
  };

  const commitOpen = (next: boolean) => {
    openRef.current = next;
    setOpen(next);
    animateTo(next ? spanRef.current : 0);
  };

  useLayoutEffect(() => {
    const node = bodyRef.current;
    if (!node) return;
    const measure = () => {
      const next = node.getBoundingClientRect().height;
      spanRef.current = Number.isFinite(next) && next > 0 ? next : spanRef.current;
      if (dragRef.current) return;
      const target = openRef.current ? spanRef.current : 0;
      if (Math.abs(pullRef.current - target) < 0.5) return;
      animateTo(target);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [showOverlay, overlayOn]);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target;
    if (target instanceof Element && target.closest(".table-drawer-tool, .table-drawer-controls")) return;
    dragRef.current = {
      id: event.pointerId,
      y: event.clientY,
      origin: pullRef.current,
      wander: 0,
      onHandle: target instanceof Element && !!target.closest(".table-drawer-pull"),
      samples: [{ y: -event.clientY, t: event.timeStamp }],
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* The pointer can end before capture. */
    }
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dy = drag.y - event.clientY;
    drag.wander = Math.max(drag.wander, Math.abs(dy));
    drag.samples.push({ y: -event.clientY, t: event.timeStamp });
    if (drag.samples.length > 8) drag.samples.shift();
    paint(clampDrawerPull(drag.origin + dy, spanRef.current), true);
  };

  const finishPointer = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    pointerHandled.current = true;
    window.setTimeout(() => {
      pointerHandled.current = false;
    }, 400);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    drag.samples.push({ y: -event.clientY, t: event.timeStamp });
    const wander = Math.max(drag.wander, Math.abs(event.clientY - drag.y));
    if (drag.onHandle && wander < 22) {
      commitOpen(!openRef.current);
      return;
    }
    const decision = settleDrawer({
      pull: pullRef.current,
      span: spanRef.current,
      wander,
      velocity: drawerVelocity(drag.samples),
    });
    const next = decision === "toggle" ? !openRef.current : decision === "open";
    commitOpen(next);
  };

  const runTool = (action: () => void) => {
    const now = performance.now();
    if (now - acted.current < 500) return;
    acted.current = now;
    action();
    requestAnimationFrame(() => commitOpen(false));
  };
  const holdTool = (event: ReactPointerEvent<HTMLElement>) => {
    event.stopPropagation();
  };

  return (
    <div
      ref={rootRef}
      className={soft ? "table-drawer table-drawer--foot is-soft" : "table-drawer table-drawer--foot"}
      inert={soft || undefined}
      data-dragging="off"
      style={{ ["--drawer-pull" as string]: "0px" }}
    >
      <div
        ref={sheetRef}
        className="table-drawer-sheet"
        data-dragging="off"
        style={{ ["--drawer-table" as string]: `url("${tableSrc}")` }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
      >
        <button
          type="button"
          className="table-drawer-pull"
          aria-expanded={open}
          aria-controls="table-foot-tools"
          aria-label={open ? "Close table tools" : "Open table tools"}
          onClick={() => {
            if (pointerHandled.current) return;
            commitOpen(!openRef.current);
          }}
        >
          <span className="table-drawer-groove" aria-hidden />
        </button>
        <div
          ref={bodyRef}
          id="table-foot-tools"
          className="table-drawer-body"
          inert={open ? undefined : true}
        >
          <div className="table-drawer-row">
            <button type="button" className="table-drawer-tool" aria-label="Reset" onPointerDown={holdTool} onClick={() => runTool(onGather)}>
              <RefreshCw className="size-4" />
              Reset
            </button>
            {showOverlay ? (
              <button
                type="button"
                className="table-drawer-tool"
                aria-pressed={overlayOn}
                aria-label={overlayOn ? "Hide the spread overlay" : "Show the spread overlay"}
                onPointerDown={holdTool}
                onClick={() => runTool(onOverlay)}
              >
                <Layers className="size-4" />
                Overlay
              </button>
            ) : null}
            <button
              type="button"
              className="table-drawer-tool"
              aria-expanded={themesOpen}
              aria-haspopup="dialog"
              aria-controls="table-theme-menu"
              onPointerDown={holdTool}
              onClick={() => runTool(() => setThemesOpen(true))}
            >
              <Palette className="size-4" />
              Themes
            </button>
            <button
              type="button"
              className="table-drawer-tool"
              aria-expanded={tableOpen}
              aria-haspopup="dialog"
              aria-controls="table-options-menu"
              onPointerDown={holdTool}
              onClick={() => runTool(() => setTableOpen(true))}
            >
              <Shuffle className="size-4" />
              Table
            </button>
          </div>
        </div>
      </div>
      <TableThemeMenu open={themesOpen} onOpenChange={setThemesOpen} />
      <TableOptionsMenu open={tableOpen} onOpenChange={setTableOpen} />
    </div>
  );
}
