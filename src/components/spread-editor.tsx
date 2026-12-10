"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useBlocker } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { Button, SaveButton } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { renumber, factorySpreads, useSpreads } from "@/lib/spreads/store";
import { readWriteFailure } from "@/lib/storage-notice";
import { expandedPositions, fittedCardWidth } from "@/lib/spreads/fit";
import type { QuarterTurn, SpreadDefinition, SpreadPosition } from "@/lib/spreads/engine";
import { downloadSpreads } from "@/components/spread-portability";
import { clampStack, factoryStack, gestureKind, positionRole, rawStackFromVisual, visualStack, waitingStackOf, WAITING_STACK_DEFAULT } from "@/lib/spreads/stack";

const TURNS: QuarterTurn[] = [0, 90, 180, 270];
const STACK = "waiting-stack";

export function SpreadEditor({ spreadId }: { spreadId: string }) {
  const source = useSpreads((s) => s.effective(spreadId));
  const saveSpread = useSpreads((s) => s.saveSpread);
  const [draft, setDraft] = useState<SpreadDefinition | null>(source ? structuredClone(source) : null);
  const [selected, setSelected] = useState(source?.positions[0]?.id ?? "");
  const [dirty, setDirty] = useState(false);
  const past = useRef<SpreadDefinition[]>([]);
  const future = useRef<SpreadDefinition[]>([]);
  const dirtyRef = useRef(false);
  const saveLock = useRef(false);
  const [saveNote, setSaveNote] = useState<null | "saved" | "quota" | "failed">(null);
  dirtyRef.current = dirty;
  const shouldBlockFn = useCallback(() => dirtyRef.current, []);
  const blockUnload = useCallback(() => dirtyRef.current, []);
  const blocker = useBlocker({
    shouldBlockFn,
    withResolver: true,
    enableBeforeUnload: blockUnload,
    disabled: !dirty,
  });
  const canvasRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointer: number; id: string; originX: number; originY: number; moved: boolean } | null>(null);
  const liveRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const [live, setLive] = useState<{ id: string; x: number; y: number } | null>(null);
  const [canvasBox, setCanvasBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const node = canvasRef.current;
    if (!node) return;
    const measure = () => setCanvasBox({ w: node.clientWidth, h: node.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [draft == null]);
  if (!draft) {
    return (
      <AppShell>
        <p className="mt-8 text-sm text-muted">That spread is not here.</p>
      </AppShell>
    );
  }
  const change = (next: SpreadDefinition) => {
    past.current = [...past.current.slice(-30), draft];
    future.current = [];
    setDraft(next);
    setDirty(true);
  };
  const placed = expandedPositions(draft.positions);
  const stackRaw = waitingStackOf(draft);
  const stackVisual = visualStack(draft.positions, stackRaw);
  const seed = factorySpreads().find((item) => item.id === (draft.factoryTemplateId || draft.id));
  const recommended = factoryStack(draft, seed ?? { waitingStack: { ...WAITING_STACK_DEFAULT } });
  const marker = canvasBox.w
    ? fittedCardWidth({
        width: canvasBox.w,
        height: canvasBox.h,
        aspect: 0.62,
        positions: placed,
      })
    : 48;
  const stackSelected = selected === STACK;
  const selectedPosition = stackSelected ? undefined : draft.positions.find((item) => item.id === selected);
  const patchPosition = (id: string, patch: Partial<SpreadPosition>) => {
    change({ ...draft, positions: draft.positions.map((item) => (item.id === id ? { ...item, ...patch } : item)) });
  };
  const commitVisual = (id: string, x: number, y: number) => {
    const raw = rawStackFromVisual(draft.positions, { x, y });
    if (id === STACK) {
      change({ ...draft, waitingStack: raw });
      return;
    }
    patchPosition(id, { x: raw.x, y: raw.y });
  };
  const visualAt = (clientX: number, clientY: number, rect: DOMRect) => ({
    x: Math.min(0.94, Math.max(0.06, (clientX - rect.left) / Math.max(1, rect.width))),
    y: Math.min(0.94, Math.max(0.06, (clientY - rect.top) / Math.max(1, rect.height))),
  });
  const beginDrag = (id: string, event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    setSelected(id);
    dragRef.current = { pointer: event.pointerId, id, originX: event.clientX, originY: event.clientY, moved: false };
  };
  const moveDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!drag || drag.pointer !== event.pointerId || !rect) return;
    if (gestureKind(event.clientX - drag.originX, event.clientY - drag.originY) !== "drag") return;
    drag.moved = true;
    const next = { id: drag.id, ...visualAt(event.clientX, event.clientY, rect) };
    liveRef.current = next;
    setLive(next);
  };
  const endDrag = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointer !== event.pointerId) return;
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    const point = liveRef.current;
    liveRef.current = null;
    setLive(null);
    if (!drag.moved || !point) return;
    commitVisual(drag.id, point.x, point.y);
  };
  const cancelDrag = () => {
    dragRef.current = null;
    liveRef.current = null;
    setLive(null);
  };
  const onCanvas = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.button !== 0) return;
    const id = stackSelected ? STACK : selectedPosition?.id;
    if (!id) return;
    const point = visualAt(event.clientX, event.clientY, event.currentTarget.getBoundingClientRect());
    commitVisual(id, point.x, point.y);
  };
  return (
    <AppShell>
      <div className="flex items-center justify-between gap-3">
        <Button asChild variant="ghost"><Link to="/deck/spreads/$spreadId" params={{ spreadId }}>Cancel</Link></Button>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" disabled={!past.current.length} onClick={() => {
            const prev = past.current.pop();
            if (!prev) return;
            future.current.push(draft);
            dragRef.current = null;
            liveRef.current = null;
            setLive(null);
            setDraft(prev);
          }}>Undo</Button>
          <Button type="button" variant="secondary" disabled={!future.current.length} onClick={() => {
            const next = future.current.pop();
            if (!next) return;
            past.current.push(draft);
            dragRef.current = null;
            liveRef.current = null;
            setLive(null);
            setDraft(next);
          }}>Redo</Button>
          <Button type="button" variant="secondary" onClick={() => downloadSpreads([draft], draft.name)}>Export draft</Button>
          <SaveButton dirty={dirty} onClick={() => {
            if (saveLock.current) return;
            saveLock.current = true;
            try {
              const positions = renumber(draft.positions);
              const body = { ...draft, positions };
              if (body.categoryId !== "my-spreads") {
                saveSpread(body);
                setDirty(false);
                dirtyRef.current = false;
                return;
              }
              let result: { status: "saved"; spread: SpreadDefinition } | { status: "failed"; error: unknown };
              try {
                result = useSpreads.getState().saveCustom(body);
              } catch (error) {
                setSaveNote(readWriteFailure(error) === "quota" ? "quota" : "failed");
                return;
              }
              if (result.status !== "saved") {
                setSaveNote(readWriteFailure(result.error) === "quota" ? "quota" : "failed");
                return;
              }
              setDraft(structuredClone(result.spread));
              setDirty(false);
              dirtyRef.current = false;
              setSaveNote("saved");
            } finally {
              saveLock.current = false;
            }
          }}>Save</SaveButton>
        </div>
      </div>
      {saveNote === "saved" ? <p role="status" className="mt-2 text-sm text-subtle">Saved on this device.</p> : null}
      {saveNote === "quota" || saveNote === "failed" ? (
        <p role="status" className="mt-2 text-sm text-subtle">Not saved. Use Save to try again.</p>
      ) : null}
      <div className="mt-4 grid gap-3">
        <Label htmlFor="spread-name">Name</Label>
        <Input id="spread-name" value={draft.name} maxLength={80} onChange={(event) => change({ ...draft, name: event.target.value })} />
        <Label htmlFor="spread-description">Description</Label>
        <Textarea id="spread-description" value={draft.description} onChange={(event) => change({ ...draft, description: event.target.value })} />
        <Label htmlFor="spread-question">Opening question</Label>
        <Input id="spread-question" value={draft.openingQuestion} onChange={(event) => change({ ...draft, openingQuestion: event.target.value })} />
      </div>
      <div
        ref={canvasRef}
        className="relative mt-6 aspect-[3/4] w-full overflow-hidden rounded-2xl border border-border bg-bg"
        onPointerDown={onCanvas}
      >
        <button
          type="button"
          aria-label="Waiting stack"
          aria-pressed={stackSelected}
          className={`absolute z-20 flex -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center border border-dashed text-[10px] ${stackSelected ? "border-fg bg-fg text-bg" : "border-fg/50 bg-fg/10 text-fg"}`}
          style={{
            left: `${(live?.id === STACK ? live.x : stackVisual.x) * 100}%`,
            top: `${(live?.id === STACK ? live.y : stackVisual.y) * 100}%`,
            width: Math.max(28, Math.round(marker * 0.72)),
            aspectRatio: "0.62",
            borderRadius: 4,
            zIndex: 40,
          }}
          onPointerDown={(event) => beginDrag(STACK, event)}
          onPointerMove={moveDrag}
          onPointerUp={endDrag}
          onPointerCancel={cancelDrag}
        >
          Stack
        </button>
        {placed.map((position) => {
          const shown = live?.id === position.id ? { ...position, x: live.x, y: live.y } : position;
          return (
          <button
            key={position.id}
            type="button"
            className={`absolute flex -translate-x-1/2 -translate-y-1/2 touch-none items-center justify-center border text-[10px] ${position.id === selected ? "border-fg bg-fg text-bg" : "border-accent/70 bg-surface text-fg"}`}
            style={{ left: `${shown.x * 100}%`, top: `${shown.y * 100}%`, width: marker, aspectRatio: "0.62", borderRadius: 4, rotate: `${shown.rotationDeg}deg`, zIndex: shown.zIndex }}
            onPointerDown={(event) => beginDrag(position.id, event)}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={cancelDrag}
          >
            {position.order}
            <span className="pointer-events-none absolute top-full left-1/2 mt-0.5 w-max max-w-24 -translate-x-1/2 text-center text-[9px] leading-tight text-subtle" style={{ rotate: `${-shown.rotationDeg}deg` }}>
              {positionRole(position.name, draft.groups?.find((group) => group.cards.includes(position.order))?.meaning)}
            </span>
          </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-subtle">Tap the stack or a card, then tap the table to place it. Drag to move it. This picture matches the reading table. The numbers below are the saved layout.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={() => {
          const position = {
            ...draft.positions[0],
            id: crypto.randomUUID(),
            name: `Position ${draft.positions.length + 1}`,
            order: draft.positions.length + 1,
            x: 0.5,
            y: 0.5,
          };
          change({ ...draft, positions: renumber([...draft.positions, position]) });
          setSelected(position.id);
        }}>Add position</Button>
        <Button type="button" variant="secondary" disabled={!selectedPosition || draft.positions.length < 2} onClick={() => {
          if (!selectedPosition) return;
          const positions = renumber(draft.positions.filter((item) => item.id !== selectedPosition.id));
          change({ ...draft, positions });
          setSelected(positions[0]?.id ?? STACK);
        }}>Remove position</Button>
      </div>
      {stackSelected ? (
        <div className="mt-4 grid gap-3 rounded-xl bg-surface p-4">
          <p className="text-sm">Waiting stack</p>
          <p className="text-xs text-subtle">This is not a card. A new reading starts the face-down stack here. Moving it during a reading does not change this until you save it there.</p>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="stack-x">X</Label>
              <Input id="stack-x" type="number" min={0} max={1} step={0.01} value={stackRaw.x} onChange={(event) => {
                const value = Number(event.target.value);
                if (!Number.isFinite(value)) return;
                change({ ...draft, waitingStack: clampStack(value, stackRaw.y) });
              }} />
            </div>
            <div>
              <Label htmlFor="stack-y">Y</Label>
              <Input id="stack-y" type="number" min={0} max={1} step={0.01} value={stackRaw.y} onChange={(event) => {
                const value = Number(event.target.value);
                if (!Number.isFinite(value)) return;
                change({ ...draft, waitingStack: clampStack(stackRaw.x, value) });
              }} />
            </div>
          </div>
          <Button type="button" variant="secondary" onClick={() => change({ ...draft, waitingStack: recommended })}>Reset to recommended</Button>
        </div>
      ) : null}
      {selectedPosition ? (
        <div className="mt-4 grid gap-3 rounded-xl bg-surface p-4">
          <p className="text-sm">Position {selectedPosition.order}</p>
          <Label htmlFor="pos-name">Name</Label>
          <Input id="pos-name" value={selectedPosition.name} onChange={(event) => patchPosition(selectedPosition.id, { name: event.target.value })} />
          <Label htmlFor="pos-question">Question</Label>
          <Textarea id="pos-question" value={selectedPosition.question} onChange={(event) => patchPosition(selectedPosition.id, { question: event.target.value })} />
          <Label htmlFor="pos-meaning">How the card's meaning applies</Label>
          <Textarea id="pos-meaning" value={selectedPosition.meaningApplication} onChange={(event) => patchPosition(selectedPosition.id, { meaningApplication: event.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="pos-x">X</Label>
              <Input id="pos-x" type="number" min={0} max={1} step={0.01} value={selectedPosition.x} onChange={(event) => patchPosition(selectedPosition.id, { x: Number(event.target.value) })} />
            </div>
            <div>
              <Label htmlFor="pos-y">Y</Label>
              <Input id="pos-y" type="number" min={0} max={1} step={0.01} value={selectedPosition.y} onChange={(event) => patchPosition(selectedPosition.id, { y: Number(event.target.value) })} />
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {TURNS.map((turn) => (
              <Button key={turn} type="button" variant={selectedPosition.rotationDeg === turn ? "default" : "secondary"} onClick={() => patchPosition(selectedPosition.id, { rotationDeg: turn })}>{turn}°</Button>
            ))}
            <Button type="button" variant="secondary" onClick={() => {
              const index = draft.positions.findIndex((item) => item.id === selectedPosition.id);
              if (index <= 0) return;
              const positions = [...draft.positions];
              const [item] = positions.splice(index, 1);
              positions.splice(index - 1, 0, item);
              change({ ...draft, positions: renumber(positions) });
            }}>Earlier</Button>
            <Button type="button" variant="secondary" onClick={() => {
              const index = draft.positions.findIndex((item) => item.id === selectedPosition.id);
              if (index < 0 || index >= draft.positions.length - 1) return;
              const positions = [...draft.positions];
              const [item] = positions.splice(index, 1);
              positions.splice(index + 1, 0, item);
              change({ ...draft, positions: renumber(positions) });
            }}>Later</Button>
          </div>
          <Label htmlFor="pos-note">Note for {selectedPosition.rotationDeg}°</Label>
          <Textarea
            id="pos-note"
            value={selectedPosition.angleNotes[String(selectedPosition.rotationDeg) as "0" | "90" | "180" | "270"]}
            onChange={(event) => patchPosition(selectedPosition.id, { angleNotes: { ...selectedPosition.angleNotes, [String(selectedPosition.rotationDeg)]: event.target.value } })}
          />
        </div>
      ) : null}
      {blocker.status === "blocked" ? (
        <div className="mt-4 rounded-xl bg-surface p-4 text-sm">
          <p>Save these spread edits before leaving?</p>
          <div className="mt-3 flex gap-2">
            <Button type="button" variant="ghost" onClick={() => blocker.proceed?.()}>Discard</Button>
            <Button type="button" onClick={() => blocker.reset?.()}>Stay</Button>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
