"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { tutorialById } from "@/lib/tutorials/catalog";
import { tutorialForReader } from "@/lib/tutorials/filter";
import { useAiEnabled } from "@/lib/ai/client";
import { completeTutorial, completeWelcome, dismissWelcome, updateTutorialProgress } from "@/lib/tutorials/progress";
import { DemoStage } from "@/components/tutorials/demo-stage";

function tabbable(root: HTMLElement) {
  const nodes = root.querySelectorAll<HTMLElement>(
    "a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])",
  );
  return [...nodes].filter((node) => {
    if (node.closest("[inert]")) return false;
    if (node.closest('[aria-hidden="true"]')) return false;
    return node.tabIndex >= 0;
  });
}

function useReducedMotion() {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia("(prefers-reduced-motion: reduce)");
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

export function TutorialPlayer({
  id,
  welcome = false,
  onClose,
}: {
  id: string;
  welcome?: boolean;
  onClose: () => void;
}) {
  const ai = useAiEnabled();
  const tutorial = tutorialForReader(tutorialById(id), ai);
  const reduced = useReducedMotion();
  const titleId = useId();
  const dialog = useRef<HTMLDivElement>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(welcome ? -1 : 0);
  const [playKey, setPlayKey] = useState(0);
  const indexRef = useRef(index);
  const welcomeRef = useRef(welcome);
  const reducedRef = useRef(reduced);
  const dragRef = useRef(0);
  const busyRef = useRef(false);
  indexRef.current = index;
  welcomeRef.current = welcome;
  reducedRef.current = reduced;
  const tutorialRef = useRef(tutorial);
  tutorialRef.current = tutorial;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  useEffect(() => {
    if (!tutorial) onCloseRef.current();
  }, [tutorial]);

  const widthOf = () => viewportRef.current?.clientWidth || 1;

  const paint = (drag: number, ms: number) => {
    const track = trackRef.current;
    const view = viewportRef.current;
    if (!track || !view) return;
    const width = view.clientWidth || 1;
    const motion = ms > 0 && !reducedRef.current;
    track.style.transition = motion ? `transform ${ms}ms cubic-bezier(0.22, 0.7, 0.2, 1)` : "none";
    track.style.width = `${width * 3}px`;
    for (const child of Array.from(track.children) as HTMLElement[]) {
      child.style.flex = `0 0 ${width}px`;
      child.style.width = `${width}px`;
      child.style.maxWidth = `${width}px`;
    }
    track.style.transform = `translate3d(${-width + drag}px, 0, 0)`;
  };

  const canMove = (direction: -1 | 1) => {
    const current = tutorialRef.current;
    if (!current) return false;
    const at = indexRef.current;
    if (direction > 0) return at < current.slides.length - 1;
    if (at > 0) return true;
    return at === 0 && welcomeRef.current;
  };

  const finish = (done: boolean) => {
    const current = tutorialRef.current;
    if (welcomeRef.current) {
      updateTutorialProgress((progress) => (done ? completeWelcome(progress) : progress.welcome === "pending" ? dismissWelcome(progress) : progress));
    }
    if (done && current) updateTutorialProgress((progress) => completeTutorial(progress, current.id, current.version));
    onCloseRef.current();
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;

  const animateTo = (direction: -1 | 1 | 0) => {
    if (direction !== 0 && busyRef.current) return;
    if (direction !== 0 && !canMove(direction)) {
      dragRef.current = 0;
      paint(0, 320);
      return;
    }
    if (reducedRef.current || direction === 0 && dragRef.current === 0) {
      dragRef.current = 0;
      if (direction !== 0) {
        const at = indexRef.current;
        setIndex(direction > 0 ? at + 1 : welcomeRef.current && at === 0 ? -1 : at - 1);
      }
      return;
    }
    const width = widthOf();
    const target = direction === 0 ? 0 : direction > 0 ? -width : width;
    const ms = Math.min(520, Math.max(240, Math.abs(target - dragRef.current) * 0.55));
    busyRef.current = direction !== 0;
    paint(target, ms);
    if (direction === 0) {
      dragRef.current = 0;
      return;
    }
    const track = trackRef.current;
    let settled = false;
    const land = () => {
      if (settled) return;
      settled = true;
      busyRef.current = false;
      dragRef.current = 0;
      const at = indexRef.current;
      setIndex(direction > 0 ? at + 1 : welcomeRef.current && at === 0 ? -1 : at - 1);
    };
    const onEnd = (event: TransitionEvent) => {
      if (event.propertyName !== "transform") return;
      track?.removeEventListener("transitionend", onEnd);
      land();
    };
    track?.addEventListener("transitionend", onEnd);
    window.setTimeout(land, ms + 70);
  };
  const animateRef = useRef(animateTo);
  animateRef.current = animateTo;

  useLayoutEffect(() => {
    dragRef.current = 0;
    busyRef.current = false;
    paint(0, 0);
  }, [index]);

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, []);

  useEffect(() => {
    const node = viewportRef.current;
    const dialogNode = dialog.current;
    dialogNode?.focus();
    if (!node) return;
    let startX = 0;
    let startY = 0;
    let lastY = 0;
    let tracking = false;
    let axis: "" | "x" | "y" = "";
    const onKey = (event: KeyboardEvent) => {
      const root = dialog.current;
      if (event.key === "Tab") {
        if (!root) return;
        const items = tabbable(root);
        event.stopPropagation();
        const active = document.activeElement;
        if (items.length === 0) {
          event.preventDefault();
          root.focus();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const listed = active instanceof HTMLElement && items.includes(active);
        if (event.shiftKey) {
          if (!listed || active === first) {
            event.preventDefault();
            last.focus();
          }
        } else if (!listed || active === last) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        finishRef.current(false);
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        event.stopPropagation();
        if (canMove(1)) animateRef.current(1);
        else finishRef.current(true);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        event.stopPropagation();
        if (canMove(-1)) animateRef.current(-1);
      }
    };
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || busyRef.current) return;
      if ((event.target as Element | null)?.closest?.("button")) return;
      tracking = true;
      axis = "";
      startX = event.clientX;
      startY = lastY = event.clientY;
    };
    const move = (event: PointerEvent) => {
      if (!tracking) return;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      if (!axis) {
        if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
        axis = Math.abs(dx) > Math.abs(dy) * 0.75 ? "x" : "y";
        if (axis === "x") node.setPointerCapture?.(event.pointerId);
      }
      if (axis === "y") {
        const pane = trackRef.current?.children[1] as HTMLElement | undefined;
        if (pane) pane.scrollTop += lastY - event.clientY;
        lastY = event.clientY;
        return;
      }
      event.preventDefault();
      let x = dx;
      if (x < 0 && !canMove(1)) x *= 0.35;
      if (x > 0 && !canMove(-1)) x *= 0.35;
      dragRef.current = x;
      paint(x, 0);
    };
    const up = () => {
      if (!tracking) return;
      const wasX = axis === "x";
      tracking = false;
      axis = "";
      if (!wasX) return;
      const x = dragRef.current;
      const threshold = Math.max(48, widthOf() * 0.18);
      if (x <= -threshold && canMove(1)) animateRef.current(1);
      else if (x >= threshold && canMove(-1)) animateRef.current(-1);
      else animateRef.current(0);
    };
    const onTouchMove = (event: TouchEvent) => {
      if (!tracking || axis === "y") return;
      const touch = event.touches[0];
      if (!touch) return;
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (!axis && Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (Math.abs(dx) >= Math.abs(dy) * 0.75) event.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    node.addEventListener("pointerdown", down);
    node.addEventListener("pointermove", move);
    node.addEventListener("pointerup", up);
    node.addEventListener("pointercancel", up);
    node.addEventListener("touchmove", onTouchMove, { passive: false });
    return () => {
      document.removeEventListener("keydown", onKey);
      node.removeEventListener("pointerdown", down);
      node.removeEventListener("pointermove", move);
      node.removeEventListener("pointerup", up);
      node.removeEventListener("pointercancel", up);
      node.removeEventListener("touchmove", onTouchMove);
    };
  }, [tutorial?.id]);

  if (!tutorial) return null;
  const last = tutorial.slides.length - 1;
  const advanced = tutorial.advancedId ? tutorialById(tutorial.advancedId) : null;
  const show = (at: number) => {
    if (at === -1 && welcome) {
      return (
        <>
          <h2 className="font-display text-3xl leading-tight">{tutorial.title}</h2>
          <p className="mt-3 text-sm leading-relaxed text-muted">{tutorial.description}</p>
          <p className="mt-3 text-sm leading-relaxed text-muted">You can walk through it, or leave it for later. It will not open on its own again unless you ask.</p>
        </>
      );
    }
    const item = tutorial.slides[at];
    if (!item) return <div className="min-h-24" />;
    return (
      <>
        <h2 className="font-display text-3xl leading-tight">{item.title}</h2>
        <div className="mt-3">
          <DemoStage demo={item.demo} playKey={at === index ? playKey : 0} reduced={reduced} />
        </div>
        <p className="mt-3 text-sm leading-relaxed">{item.body}</p>
        {item.aside ? <p className="mt-2 text-xs leading-relaxed text-subtle">{item.aside}</p> : null}
      </>
    );
  };

  if (!tutorial) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-3 sm:items-center" onPointerDown={(event) => { if (event.target === event.currentTarget) finish(false); }}>
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="tutorial-sheet flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-border bg-bg text-fg shadow-2xl outline-none"
      >
        <div className="flex items-center justify-between gap-3 px-4 pt-4">
          <p className="text-[11px] tracking-[0.14em] text-subtle uppercase">
            {welcome && index < 0 ? "Welcome" : "Guide"}
            {index >= 0 ? <span className="sr-only">{` Step ${index + 1} of ${tutorial.slides.length}`}</span> : null}
          </p>
          <button type="button" className="rounded-full px-2 py-1 text-sm text-muted hover:text-fg" onClick={() => finish(false)}>
            Close
          </button>
        </div>
        <div ref={viewportRef} className="tutorial-viewport">
          <div ref={trackRef} className="tutorial-track">
            {[index - 1, index, index + 1].map((at) => (
              <div key={at} className="tutorial-pane" aria-hidden={at !== index} inert={at !== index}>
                {at === index ? <div id={titleId}>{show(at)}</div> : show(at)}
              </div>
            ))}
          </div>
        </div>
        <div className="mt-3 flex items-center justify-center gap-1.5" aria-hidden>
          {tutorial.slides.map((item, dot) => (
            <i key={item.title} className={dot === index ? "size-1.5 rounded-full bg-fg" : "size-1.5 rounded-full bg-fg/25"} />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
          {index >= 0 ? (
            <button type="button" className="rounded-full border border-border px-3 py-2 text-sm" onClick={() => animateTo(-1)} disabled={index === 0 && !welcome}>
              Back
            </button>
          ) : null}
          {index >= 0 ? (
            reduced ? (
              <p className="px-3 py-2 text-sm text-muted">The picture stays still.</p>
            ) : (
              <button type="button" className="rounded-full border border-border px-3 py-2 text-sm" onClick={() => setPlayKey((value) => value + 1)}>
                Replay
              </button>
            )
          ) : null}
          <button type="button" className="ml-auto rounded-full bg-fg px-4 py-2 text-sm text-bg" onClick={() => (index >= last ? finish(true) : animateTo(1))}>
            {index < 0 ? "Begin Tour" : index >= last ? "Finish" : "Next"}
          </button>
          {index < 0 ? (
            <button type="button" className="rounded-full px-3 py-2 text-sm text-muted" onClick={() => finish(false)}>
              Skip for Now
            </button>
          ) : (
            <button type="button" className="rounded-full px-3 py-2 text-sm text-muted" onClick={() => finish(false)}>
              Skip Tutorial
            </button>
          )}
        </div>
        {advanced ? (
          <p className="min-h-8 px-4 pb-3 text-xs text-subtle">
            {index >= last ? `A quieter note on how the movement is recorded is in Settings, under Tutorials: ${advanced.title}.` : ""}
          </p>
        ) : null}
      </div>
    </div>
  );
}
