"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Info, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ChatWithSolace, WhenAi } from "@/components/entry-links";
import { FavoriteStar } from "@/components/favorite-star";
import { useAiEnabled } from "@/lib/ai/client";
import { CardMeaningBlocks, SourceProvenanceNote, UserNoteField } from "@/components/card-detail-text";
import { MeaningText } from "@/components/meaning-text";
import { ArtZoom } from "@/components/art-zoom";
import { TarotCardFace, VelomereBorder, cardImageSrc, placedArtStyle } from "@/components/tarot-card";
import { placeLoadedImage } from "@/lib/cards/fit";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { listCards, listDecks } from "@/lib/cards/server";
import { suitLabel } from "@/lib/cards/types";
import { cardKey } from "@/lib/cards/library-plan";
import { project, SpreadCommandError, type Assignment, type Session, type SpreadPosition } from "@/lib/spreads/engine";
import { classifyDetailMove, detailPlace, detailSwipeStep, positionGroupLine, revealedPullOrder, stepRevealedOrder, type DetailAxis } from "@/lib/spreads/detail-nav";
import { expandedPositions, fittedSpread, projectFrame, unprojectFrame } from "@/lib/spreads/fit";
import { facingLabel } from "@/lib/spreads/facing-label";
import { clampStack, clearReadingStack, displayPositionLabel, gestureKind, positionRole, rawStackFromVisual, readReadingStack, visualStack, waitingStackOf, writeReadingStack } from "@/lib/spreads/stack";
import { PhysicalCard } from "@/components/tarot-card";
import { zoneCue } from "@/lib/physical-deck/zone-cues";
import { CLEAR_READING } from "@/lib/clear-reading";
import { useSpreads } from "@/lib/spreads/store";
import { applyDeliver, applyDrawWaiting, applyFlip, applyGather, pausePhysical, physicalSpread, physicalState, setPhysicalReading, subscribePhysical } from "@/lib/physical-deck/runtime";
import { displayedTableReading, resumeTableReading } from "@/lib/physical-deck/table-reading";
import { useJournal } from "@/lib/journal/store";
import { requestNoteConflict } from "@/lib/journal/note-prompt";
import { noteMap, readNoteBase, reconcileSpreadNotes, writeNoteBase, type NoteMap } from "@/lib/journal/spread-notes";
import { cardSitting, creatorCredit } from "@/lib/solace/sitting";
import { prepareSpreadContext } from "@/lib/solace/spread-context";
import { useSolace } from "@/lib/solace/store";

function meaningFor(angle: number, upright: string, reversed: string) {
  if (angle === 180) return reversed.trim() ? reversed : "This deck has no separate reversed meaning for this card.";
  if (angle === 90 || angle === 270) return upright;
  return upright;
}

function spreadShare(session: Session) {
  const reading = useJournal.getState().readings.find((item) => item.spreadSessionId === session.id);
  const reconciled = reconcileSpreadNotes(readNoteBase(session.id), session.cardNotes ?? {}, reading?.cardJournals ?? {});
  const notes: NoteMap = { ...reconciled.notes };
  if (reconciled.kind === "conflict") {
    for (const conflict of reconciled.conflicts) {
      const parts = [conflict.table ? `Table: ${conflict.table}` : "", conflict.journal ? `Journal: ${conflict.journal}` : ""].filter(Boolean);
      if (parts.length) notes[conflict.order] = parts.join("\n");
    }
  }
  const title = session.spread.name.slice(0, 120);
  const cards = session.assignments.slice().sort((a, b) => a.positionOrder - b.positionOrder);
  const prepared = prepareSpreadContext({
    title,
    name: session.spread.name,
    revision: session.spread.revision,
    deckName: cards[0]?.deckName,
    reason: session.pullReason,
    question: session.spread.openingQuestion,
    description: session.spread.description,
    reflection: reading?.spreadJournal,
    cards: cards.map((item) => {
      const position = session.spread.positions.find((entry) => entry.id === item.positionId);
      const angle = item.physicalAngle;
      return {
        order: item.positionOrder,
        position: position?.name ?? "Position",
        question: position?.question,
        application: position?.meaningApplication,
        angle,
        cardName: item.cardName,
        deckName: item.deckName,
        keywords: item.keywords,
        upright: item.upright,
        reversed: item.reversed,
        angleNote: position?.angleNotes[String(angle) as "0" | "90" | "180" | "270"],
        readerNote: notes[String(item.positionOrder)],
      };
    }),
  });
  return { title, detail: prepared.detail, omitted: prepared.omittedPositions };
}

function openSpreadChat(session: Session) {
  const share = spreadShare(session);
  useSolace.getState().openWith({ title: share.title, detail: share.detail, source: null });
  if (share.omitted.length) toast(`Positions ${share.omitted.join(", ")} did not fit. Ask about a missing position by its number.`);
}

function spreadJournalLabel(session: Session, saved: { cardJournals?: Record<string, string> } | undefined) {
  if (!saved) return "Add Journal Entry";
  if (sameNotes(noteMap(session.cardNotes), noteMap(saved.cardJournals))) return "Go to journal entry";
  return "Update Journal Entry";
}

function sameNotes(left: NoteMap, right: NoteMap) {
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  for (const key of keys) if ((left[key] ?? "") !== (right[key] ?? "")) return false;
  return true;
}

async function commitSpreadToJournal(session: Session, question: string): Promise<"saved" | "updated" | "open" | "cancelled"> {
  const journal = useJournal.getState();
  const existing = journal.readings.find((item) => item.spreadSessionId === session.id);
  const align = (notes: NoteMap) => {
    const live = useSpreads.getState().session;
    if (live?.id !== session.id) return;
    useSpreads.getState().adopt({ ...live, cardNotes: { ...notes } });
  };
  if (!existing) {
    const lines = session.assignments
      .slice()
      .sort((a, b) => a.positionOrder - b.positionOrder)
      .map((item) => {
        const position = session.spread.positions.find((entry) => entry.id === item.positionId);
        return `${item.positionOrder}. ${position?.name ?? "Position"} — ${item.cardName} (${item.physicalAngle}°)\n${meaningFor(item.physicalAngle, item.upright, item.reversed)}`;
      })
      .join("\n\n");
    const first = session.assignments.find((item) => item.positionOrder === 1);
    const notes = noteMap(session.cardNotes);
    journal.addReading({
      cardId: first?.cardId ?? 0,
      cardName: session.spread.name,
      suit: first?.suit ?? "",
      rank: first?.rank ?? "",
      orientation: first?.physicalAngle === 180 ? "reversed" : "upright",
      keywords: session.spread.name,
      meaningSnapshot: lines,
      notes: lines,
      question,
      deckId: first?.deckId ?? null,
      deckName: first?.deckName ?? "",
      pulledAt: new Date().toISOString(),
      spreadSessionId: session.id,
      spreadCover: session.spread.tile,
      spreadName: session.spread.name,
      ...(Object.keys(notes).length ? { cardJournals: notes } : {}),
    });
    writeNoteBase(session.id, notes);
    return "saved";
  }
  const result = reconcileSpreadNotes(readNoteBase(session.id), session.cardNotes ?? {}, existing.cardJournals ?? {});
  let notes = { ...result.notes };
  if (result.kind === "conflict") {
    const chosen = await requestNoteConflict(result.conflicts);
    if (!chosen) return "cancelled";
    for (const item of chosen) {
      const text = item.text.trim();
      if (text) notes[item.order] = text;
      else delete notes[item.order];
    }
    notes = noteMap(notes);
  }
  writeNoteBase(session.id, notes);
  align(notes);
  if (sameNotes(notes, noteMap(existing.cardJournals))) return "open";
  journal.updateReading(existing.id, { cardJournals: notes });
  return "updated";
}

function alignSpread() {
  const physical = physicalState();
  if (!physical) return;
  const store = useSpreads.getState();
  const plan = resumeTableReading({
    physical,
    session: store.session,
    cards: [],
    recorded: physicalSpread(),
    deckId: physical.deckId,
    deckName: store.session?.assignments[0]?.deckName ?? "Deck",
    adopt: (session) => store.adopt(session),
  });
  if (plan.action === "pause") pausePhysical(plan.reason);
}

function HoldArt({
  onHold,
  cancelHold,
  cover = false,
  children,
}: {
  onHold: () => void;
  cancelHold?: { current: () => void };
  cover?: boolean;
  children?: ReactNode;
}) {
  const press = useRef<{ x: number; y: number; moved: boolean; timer: number } | null>(null);
  const clear = () => {
    const active = press.current;
    if (active) window.clearTimeout(active.timer);
    press.current = null;
  };
  const clearRef = useRef(clear);
  clearRef.current = clear;
  useEffect(() => {
    if (!cancelHold) return;
    cancelHold.current = () => clearRef.current();
    return () => {
      cancelHold.current = () => {};
    };
  }, [cancelHold]);
  return (
    <div
      className={cover ? "absolute inset-0 z-10 touch-none select-none" : "touch-none select-none"}
      data-spread-detail-art=""
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const active = { x: event.clientX, y: event.clientY, moved: false, timer: 0 };
        active.timer = window.setTimeout(() => {
          if (!press.current || press.current.moved) return;
          onHold();
        }, 360);
        press.current = active;
      }}
      onPointerMove={(event) => {
        const active = press.current;
        if (!active || active.moved) return;
        if (Math.hypot(event.clientX - active.x, event.clientY - active.y) > 8) {
          active.moved = true;
          window.clearTimeout(active.timer);
        }
      }}
      onPointerUp={clear}
      onPointerCancel={clear}
      onContextMenu={(event) => event.preventDefault()}
    >
      {children}
    </div>
  );
}

const SIDE_SCALE = 0.26;
const CARD_RATIO = 2.75 / 4.75;

function stripMetrics(width: number, height: number, ratio: number) {
  const shape = Math.min(0.9, Math.max(0.35, ratio));
  const tall = 1 / shape;
  const byHeight = height > 0 ? (height - 4) / tall : Number.POSITIVE_INFINITY;
  const hero = Math.max(120, Math.min(320, width * 0.58, byHeight));
  const thumb = hero * SIDE_SCALE;
  const edgePitch = width / 2 - 8 - thumb / 2;
  const hugPitch = hero / 2 + thumb / 2 + 16;
  const pitch = Math.max(hero / 2 + 8, Math.min(edgePitch, hugPitch));
  return { hero, pitch, lane: 16, block: hero * tall + 4 };
}

function slotVisual(slot: number) {
  const dist = Math.abs(slot);
  const near = Math.min(dist, 1);
  const scale = 1 - near * (1 - SIDE_SCALE);
  const opacity = dist <= 1 ? 1 : Math.max(0, 1 - (dist - 1) / 0.7);
  return { scale, opacity, z: Math.round(40 - dist * 8) };
}

function DetailArt({ card, labeled, ratio, fit, onRatio }: { card: Assignment; labeled: boolean; ratio: number; fit?: boolean; onRatio?: (ratio: number) => void }) {
  const turned = card.physicalAngle === 180;
  const imageRef = useRef<HTMLImageElement>(null);
  const [placed, setPlaced] = useState<{ scale: number; x: number; y: number } | null>(null);
  const measure = (image: HTMLImageElement) => {
    if (!fit || !(ratio > 0)) {
      if (image.naturalWidth > 0 && image.naturalHeight > 0) onRatio?.(image.naturalWidth / image.naturalHeight);
      return;
    }
    const next = placeLoadedImage(image, ratio, true);
    if (!next) return;
    setPlaced((prev) =>
      prev && prev.scale === next.imageScale && prev.x === next.imageX && prev.y === next.imageY
        ? prev
        : { scale: next.imageScale, x: next.imageX, y: next.imageY },
    );
  };
  useEffect(() => {
    setPlaced(null);
    const image = imageRef.current;
    if (image?.complete && image.naturalWidth > 0) measure(image);
  }, [card.imageUrl, ratio, fit]);
  const face = {
    name: card.cardName,
    suit: card.suit,
    rank: card.rank,
    keywords: card.keywords,
    imageUrl: card.imageUrl,
    imageScale: 100,
    imageX: 0,
    imageY: 0,
    imageRadius: 2,
  };
  return (
    <div className="relative w-full overflow-hidden rounded-md" style={{ aspectRatio: ratio, transform: turned ? "rotate(180deg)" : undefined }}>
      {card.imageUrl ? (
        <>
          <img
            ref={imageRef}
            src={cardImageSrc(card.imageUrl)}
            alt={labeled ? card.cardName : ""}
            draggable={false}
            className="pointer-events-none h-full w-full object-contain select-none [-webkit-touch-callout:none]"
            style={fit && placed ? placedArtStyle(placed.scale, placed.x, placed.y) : undefined}
            onLoad={(event) => measure(event.currentTarget)}
          />
          <VelomereBorder src={card.imageUrl} suit={card.suit} />
        </>
      ) : (
        <div className="h-full overflow-hidden bg-[#f7f3ea]">
          <TarotCardFace card={face} />
        </div>
      )}
    </div>
  );
}

function DetailFilmstrip({
  cards,
  place,
  prevName,
  nextName,
  canPrev,
  canNext,
  pitchRef,
  liveRef,
  applyRef,
  cancelHold,
  onHold,
  onStep,
  aspect,
}: {
  cards: { offset: number; card: Assignment; positionName: string }[];
  place: string;
  prevName: string;
  nextName: string;
  canPrev: boolean;
  canNext: boolean;
  pitchRef: { current: number };
  liveRef: { current: number };
  applyRef: { current: (value: number) => void };
  cancelHold?: { current: () => void };
  onHold: () => void;
  onStep: (delta: -1 | 1) => void;
  aspect?: number;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const nodes = useRef(new Map<number, HTMLDivElement>());
  const [size, setSize] = useState({ w: 320, h: 0 });
  const locked = aspect != null && aspect > 0;
  const [ratio, setRatio] = useState(locked ? aspect : CARD_RATIO);
  const rememberRatio = (next: number) => {
    if (locked || !Number.isFinite(next) || next <= 0) return;
    setRatio((prev) => (Math.abs(prev - next) < 0.004 ? prev : next));
  };
  useEffect(() => {
    if (locked) setRatio(aspect);
  }, [aspect, locked]);
  useEffect(() => {
    const node = stageRef.current;
    if (!node) return;
    const read = () => {
      const next = { w: node.clientWidth, h: node.clientHeight };
      setSize((prev) => (prev.w === next.w && prev.h === next.h ? prev : next));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const metrics = stripMetrics(size.w, size.h, ratio);
  pitchRef.current = metrics.pitch || 140;
  const paint = (value: number) => {
    for (const item of cards) {
      const node = nodes.current.get(item.card.positionOrder);
      if (!node) continue;
      const slot = item.offset + value;
      const look = slotVisual(slot);
      node.style.transform = `translate(-50%, -50%) translateX(${slot * metrics.pitch}px) scale(${look.scale})`;
      node.style.opacity = String(look.opacity);
      node.style.zIndex = String(look.z);
    }
  };
  useLayoutEffect(() => {
    applyRef.current = paint;
    paint(liveRef.current);
  });
  const shown = [...cards].sort((a, b) => Math.abs(b.offset) - Math.abs(a.offset));
  return (
    <div className="flex flex-col items-center">
      <div
        ref={stageRef}
        className="relative -mx-6 w-[calc(100%+3rem)] overflow-hidden max-h-[min(58dvh,34rem)]"
        style={{ height: metrics.block }}
        data-spread-detail-nav=""
      >
        {shown.map((item) => {
          const slot = item.offset + liveRef.current;
          const look = slotVisual(slot);
          const style: CSSProperties = {
            width: metrics.hero,
            transform: `translate(-50%, -50%) translateX(${slot * metrics.pitch}px) scale(${look.scale})`,
            opacity: look.opacity,
            zIndex: look.z,
          };
          const side = item.offset < 0 ? "prev" : "next";
          const toward = item.offset < 0 ? -1 : 1;
          const neighbor = Math.abs(item.offset) === 1;
          return (
            <div
              key={item.card.positionOrder}
              ref={(node) => {
                if (node) nodes.current.set(item.card.positionOrder, node);
                else nodes.current.delete(item.card.positionOrder);
              }}
              className="absolute top-1/2 left-1/2 will-change-transform"
              style={style}
              data-spread-detail-current={item.offset === 0 ? "" : undefined}
              data-spread-detail-thumb={neighbor ? side : undefined}
            >
              <div className="relative">
                <DetailArt card={item.card} labeled={item.offset === 0} ratio={ratio} fit={locked} onRatio={locked || item.offset !== 0 ? undefined : rememberRatio} />
                {item.offset === 0 ? (
                  <HoldArt cover onHold={onHold} cancelHold={cancelHold} />
                ) : neighbor ? (
                  <button
                    type="button"
                    className="absolute inset-0 z-10"
                    aria-label={toward < 0 ? `Previous position, ${item.positionName}` : `Next position, ${item.positionName}`}
                    onClick={() => onStep(toward)}
                  />
                ) : null}
              </div>
            </div>
          );
        })}
        <button
          type="button"
          className="absolute top-1/2 z-50 flex size-8 items-center justify-center rounded-full bg-bg/55 text-fg shadow-sm disabled:opacity-25"
          style={{ left: `calc(50% - ${metrics.hero / 2 + metrics.lane / 2}px)`, transform: "translate(-50%, -50%)" }}
          aria-label="Previous card"
          disabled={!canPrev}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onStep(-1)}
        >
          <ChevronLeft className="size-4" />
        </button>
        <button
          type="button"
          className="absolute top-1/2 z-50 flex size-8 items-center justify-center rounded-full bg-bg/55 text-fg shadow-sm disabled:opacity-25"
          style={{ left: `calc(50% + ${metrics.hero / 2 + metrics.lane / 2}px)`, transform: "translate(-50%, -50%)" }}
          aria-label="Next card"
          disabled={!canNext}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={() => onStep(1)}
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
      <p className="mt-2 text-center text-xs text-subtle">Hold the card to enlarge.</p>
      <div className="mt-2 grid w-full grid-cols-3 items-start gap-2">
        <p data-spread-detail-side="prev" className="line-clamp-3 text-center text-[10px] leading-snug text-subtle">{prevName}</p>
        <p className="text-center text-xs tabular-nums tracking-wide text-subtle" data-spread-detail-place="">{place}</p>
        <p data-spread-detail-side="next" className="line-clamp-3 text-center text-[10px] leading-snug text-subtle">{nextName}</p>
      </div>
    </div>
  );
}

function SpreadCardRead({
  card,
  position,
  groupLine = "",
  nav = null,
  strip = null,
  cancelHold,
  onZoom,
  aspect,
}: {
  card: Assignment;
  position: SpreadPosition | null;
  groupLine?: string;
  nav?: ReactNode;
  strip?: {
    cards: { offset: number; card: Assignment; positionName: string }[];
    place: string;
    prevName: string;
    nextName: string;
    canPrev: boolean;
    canNext: boolean;
    pitchRef: { current: number };
    liveRef: { current: number };
    applyRef: { current: (value: number) => void };
    onStep: (delta: -1 | 1) => void;
  } | null;
  cancelHold?: { current: () => void };
  onZoom?: (open: boolean) => void;
  aspect?: number;
}) {
  const { user } = useCurrentUserState();
  const [zoom, setZoom] = useState(false);
  const onZoomRef = useRef(onZoom);
  onZoomRef.current = onZoom;
  useEffect(() => {
    onZoomRef.current?.(zoom);
  }, [zoom]);
  const angle = card.physicalAngle;
  const turned = angle === 180;
  const angleNote = position?.angleNotes[String(angle) as "0" | "90" | "180" | "270"];
  const face = {
    name: card.cardName,
    suit: card.suit,
    rank: card.rank,
    keywords: card.keywords,
    imageUrl: card.imageUrl,
    imageScale: 100,
    imageX: 0,
    imageY: 0,
    imageRadius: 2,
  };
  return (
    <>
      {strip ? (
        <DetailFilmstrip
          cards={strip.cards}
          place={strip.place}
          prevName={strip.prevName}
          nextName={strip.nextName}
          canPrev={strip.canPrev}
          canNext={strip.canNext}
          pitchRef={strip.pitchRef}
          liveRef={strip.liveRef}
          applyRef={strip.applyRef}
          cancelHold={cancelHold}
          onHold={() => setZoom(true)}
          onStep={strip.onStep}
          aspect={aspect}
        />
      ) : (
      <div className="flex flex-col items-center">
        <HoldArt onHold={() => setZoom(true)} cancelHold={cancelHold}>
          {card.imageUrl ? (
            <div
              className="relative mx-auto w-fit transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ transform: turned ? "rotate(180deg)" : "rotate(0deg)" }}
            >
              <img
                src={cardImageSrc(card.imageUrl)}
                alt={card.cardName}
                draggable={false}
                className="pointer-events-none mx-auto max-h-[34dvh] w-auto max-w-full rounded-md object-contain select-none [-webkit-touch-callout:none]"
              />
              <VelomereBorder src={card.imageUrl} suit={card.suit} className="rounded-md" />
            </div>
          ) : (
            <div
              className="mx-auto w-full max-w-[12rem] overflow-hidden rounded-md bg-[#f7f3ea] transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{ aspectRatio: "2 / 3", transform: turned ? "rotate(180deg)" : "rotate(0deg)" }}
            >
              <TarotCardFace card={face} />
            </div>
          )}
        </HoldArt>
        <p className="mt-2 text-center text-xs text-subtle">Hold the card to enlarge.</p>
        {nav}
      </div>
      )}
      <div>
        <p className="font-display text-2xl font-medium tracking-tight">{position?.name ?? "Position"}</p>
        <p className="mt-1 text-xs tracking-[0.16em] text-subtle uppercase" data-spread-detail-angle={angle}>{angle}°</p>
        {position?.question ? <p className="mt-3 text-sm leading-relaxed text-fg">{position.question}</p> : null}
        {position?.meaningApplication ? (
          <MeaningText className="mt-2 text-sm leading-relaxed text-muted" text={position.meaningApplication} />
        ) : null}
        {groupLine ? <p className="mt-2 text-sm leading-relaxed text-subtle" data-spread-detail-group="">{groupLine}</p> : null}
        {angleNote ? <p className="mt-2 text-sm leading-relaxed text-subtle">{angleNote}</p> : null}
      </div>
      <div className="flex flex-col gap-4 border-t border-border pt-4">
        <p className="font-display text-3xl font-medium tracking-tight" data-spread-detail-card-name="">{card.cardName}</p>
        {card.keywords ? <p className="text-sm leading-relaxed text-muted">{card.keywords}</p> : null}
        <div>
          <p className="text-xs tracking-[0.16em] text-subtle uppercase">Upright</p>
          <CardMeaningBlocks text={card.upright} empty="No upright meaning yet." />
        </div>
        <div>
          <p className="text-xs tracking-[0.16em] text-subtle uppercase">Reversed</p>
          <CardMeaningBlocks text={card.reversed} empty="No reversed meaning yet." />
        </div>
        <SourceProvenanceNote
          face={card.face}
          ownerId={user?.id ?? null}
          recorded={{
            deckId: card.deckId,
            cardId: card.cardId,
            role: card.physicalAngle === 180 ? "reversed" : card.physicalAngle === 0 ? "upright" : null,
            text: card.physicalAngle === 180 ? card.reversed : card.physicalAngle === 0 ? card.upright : null,
          }}
        />
      </div>
      {zoom ? (
        <ArtZoom
          card={face}
          orientation={turned ? "reversed" : "upright"}
          onClose={() => setZoom(false)}
        />
      ) : null}
    </>
  );
}

function CardPullNote({
  card,
  position,
  value,
  groupLine = "",
  nav = null,
  strip = null,
  cancelHold,
  onZoom,
  aspect,
}: {
  card: Assignment;
  position: SpreadPosition | null;
  value: string;
  groupLine?: string;
  nav?: ReactNode;
  strip?: {
    cards: { offset: number; card: Assignment; positionName: string }[];
    place: string;
    prevName: string;
    nextName: string;
    canPrev: boolean;
    canNext: boolean;
    pitchRef: { current: number };
    liveRef: { current: number };
    applyRef: { current: (value: number) => void };
    onStep: (delta: -1 | 1) => void;
  } | null;
  cancelHold?: { current: () => void };
  onZoom?: (open: boolean) => void;
  aspect?: number;
}) {
  const noteCard = useSpreads((s) => s.noteCard);
  const [text, setText] = useState(value);
  const [notedOrder, setNotedOrder] = useState(card.positionOrder);
  if (card.positionOrder !== notedOrder) {
    setNotedOrder(card.positionOrder);
    setText(value);
  }
  return (
    <div className="grid gap-4 text-sm">
      <SpreadCardRead card={card} position={position} groupLine={groupLine} nav={nav} strip={strip} cancelHold={cancelHold} onZoom={onZoom} aspect={aspect} />
      <UserNoteField
        id={`spread-card-note-${card.positionOrder}`}
        value={text}
        onChange={(next) => {
          setText(next);
          noteCard(card.positionOrder, next);
        }}
      />
    </div>
  );
}

function detailTargetIgnored(target: EventTarget | null) {
  return target instanceof Element && !!target.closest("textarea, input, select, [contenteditable='true']");
}

function useReducedMotion() {
  return useSyncExternalStore(
    (notify) => {
      const query = window.matchMedia("(prefers-reduced-motion: reduce)");
      query.addEventListener("change", notify);
      return () => query.removeEventListener("change", notify);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

export function SpreadDetailDialog({
  session,
  order,
  onOrder,
  aspect,
}: {
  session: Session | null;
  order: number | null;
  onOrder: (order: number | null) => void;
  aspect?: number;
}) {
  const trail = useMemo(() => revealedPullOrder(session?.assignments ?? []), [session?.assignments]);
  const orders = useMemo(() => trail.map((item) => item.positionOrder), [trail]);
  const card = trail.find((item) => item.positionOrder === order) ?? null;
  const position = card ? session?.spread.positions.find((item) => item.id === card.positionId) ?? null : null;
  const place = card ? detailPlace(orders, card.positionOrder) : { place: 0, total: 0 };
  const groupLine = positionGroupLine(position, session?.spread.groups);
  const reduced = useReducedMotion();
  const scrollRef = useRef<HTMLDivElement>(null);
  const press = useRef<{
    id: number;
    x: number;
    y: number;
    lastX: number;
    lastY: number;
    origin: number;
    axis: DetailAxis;
    ignore: boolean;
    pointerType: string;
    onArt: boolean;
  } | null>(null);
  const cancelHold = useRef<() => void>(() => {});
  const zoomRef = useRef(false);
  const suppressClick = useRef(false);
  const pendingDir = useRef(0);
  const [seenOrder, setSeenOrder] = useState<number | null>(order);
  const [motion, setMotion] = useState(0);
  const note = card ? session?.cardNotes?.[String(card.positionOrder)] ?? "" : "";
  const prev = card ? stepRevealedOrder(orders, card.positionOrder, -1) : null;
  const next = card ? stepRevealedOrder(orders, card.positionOrder, 1) : null;
  const named = (item: Assignment | null) => {
    if (!session || !item) return "";
    return session.spread.positions.find((entry) => entry.id === item.positionId)?.name ?? "";
  };
  const trailIndex = card ? orders.indexOf(card.positionOrder) : -1;
  const stripCards = [-2, -1, 0, 1, 2].flatMap((offset) => {
    const item = trailIndex < 0 ? undefined : trail[trailIndex + offset];
    if (!item) return [];
    return [{ offset, card: item, positionName: named(item) }];
  });
  const shiftRef = useRef(0);
  const applyRef = useRef<(value: number) => void>(() => {});
  const pitchRef = useRef(140);
  const glideToken = useRef(0);
  const pendingLand = useRef<(() => void) | null>(null);
  const orderRef = useRef(order);
  const reducedRef = useRef(reduced);
  reducedRef.current = reduced;
  const edgeRef = useRef({ prev: false, next: false });
  edgeRef.current = { prev: prev != null, next: next != null };
  const animRef = useRef(0);
  if (order !== seenOrder) {
    setSeenOrder(order);
    setMotion(pendingDir.current);
    pendingDir.current = 0;
    if (order !== orderRef.current) {
      pendingLand.current = null;
      glideToken.current += 1;
      cancelAnimationFrame(animRef.current);
      shiftRef.current = 0;
      orderRef.current = order;
    }
  }
  const writeShift = (value: number) => {
    shiftRef.current = value;
    applyRef.current(value);
  };
  const commitPending = () => {
    const land = pendingLand.current;
    if (!land) return false;
    pendingLand.current = null;
    glideToken.current += 1;
    cancelAnimationFrame(animRef.current);
    land();
    return true;
  };
  const glide = (from: number, to: number, done?: () => void) => {
    pendingLand.current = null;
    const token = ++glideToken.current;
    cancelAnimationFrame(animRef.current);
    if (reducedRef.current || from === to) {
      writeShift(to);
      done?.();
      return;
    }
    pendingLand.current = done ?? null;
    const start = performance.now();
    const tick = (now: number) => {
      if (token !== glideToken.current) return;
      const elapsed = Math.min(1, (now - start) / 520);
      const eased = 1 - (1 - elapsed) ** 3;
      writeShift(from + (to - from) * eased);
      if (elapsed < 1) {
        animRef.current = requestAnimationFrame(tick);
        return;
      }
      pendingLand.current = null;
      done?.();
    };
    animRef.current = requestAnimationFrame(tick);
  };
  const settle = (delta: -1 | 1) => {
    commitPending();
    const current = orderRef.current;
    if (zoomRef.current || current == null) return false;
    const destination = stepRevealedOrder(orders, current, delta);
    if (destination == null) {
      glide(shiftRef.current, 0);
      return false;
    }
    const land = () => {
      pendingDir.current = delta;
      shiftRef.current = 0;
      orderRef.current = destination;
      onOrder(destination);
    };
    if (reducedRef.current) {
      land();
      return true;
    }
    glide(shiftRef.current, delta === 1 ? -1 : 1, land);
    return true;
  };
  const stepRef = useRef(settle);
  stepRef.current = settle;
  useEffect(() => () => cancelAnimationFrame(animRef.current), []);
  useEffect(() => {
    const node = scrollRef.current;
    if (!node || order == null) return;
    node.scrollTop = 0;
    const block = (event: TouchEvent) => {
      if (press.current?.axis === "horizontal" && event.cancelable) event.preventDefault();
    };
    node.addEventListener("touchmove", block, { passive: false });
    return () => node.removeEventListener("touchmove", block);
  }, [order]);
  useEffect(() => {
    if (order == null) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.metaKey || event.ctrlKey || zoomRef.current) return;
      if (detailTargetIgnored(event.target)) return;
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      stepRef.current(event.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [order]);
  const onZoom = (open: boolean) => {
    zoomRef.current = open;
  };
  const strip = {
    cards: stripCards,
    place: `${place.place} of ${place.total}`,
    prevName: named(trailIndex > 0 ? trail[trailIndex - 1] ?? null : null),
    nextName: named(trail[trailIndex + 1] ?? null),
    canPrev: prev != null,
    canNext: next != null,
    pitchRef,
    liveRef: shiftRef,
    applyRef,
    onStep: settle,
  };
  return (
    <Dialog
      open={card != null}
      onOpenChange={(open) => {
        if (open) return;
        pendingLand.current = null;
        glideToken.current += 1;
        cancelAnimationFrame(animRef.current);
        pendingDir.current = 0;
        writeShift(0);
        onOrder(null);
      }}
    >
      <DialogContent
        ref={scrollRef}
        data-spread-detail-scroll=""
        className="max-h-[85vh] overflow-y-auto overscroll-contain touch-pan-y"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          suppressClick.current = false;
          if (event.button !== 0) return;
          const editable = detailTargetIgnored(event.target);
          const control = event.target instanceof Element && !!event.target.closest("button, a");
          if (!editable && !control && event.pointerType !== "touch") {
            event.preventDefault();
            window.getSelection()?.removeAllRanges();
          }
          if (!commitPending()) {
            glideToken.current += 1;
            cancelAnimationFrame(animRef.current);
          }
          press.current = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
            lastX: event.clientX,
            lastY: event.clientY,
            origin: shiftRef.current,
            axis: "undecided",
            ignore: zoomRef.current || detailTargetIgnored(event.target),
            pointerType: event.pointerType,
            onArt: event.target instanceof Element && !!event.target.closest("[data-spread-detail-art]"),
          };
        }}
        onPointerMove={(event) => {
          const active = press.current;
          if (!active || active.id !== event.pointerId || active.ignore) return;
          const dx = event.clientX - active.x;
          const dy = event.clientY - active.y;
          const previousY = active.lastY;
          active.lastX = event.clientX;
          active.lastY = event.clientY;
          const nextMove = classifyDetailMove(dx, dy, active.axis);
          if (nextMove.axis === "horizontal" && active.axis !== "horizontal") cancelHold.current();
          active.axis = nextMove.axis;
          if (nextMove.axis === "horizontal") {
            if (event.cancelable) event.preventDefault();
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
            const pitch = pitchRef.current || 140;
            let travel = dx / pitch;
            if (!edgeRef.current.prev && travel > 0) travel *= 0.22;
            if (!edgeRef.current.next && travel < 0) travel *= 0.22;
            writeShift(Math.max(-1.08, Math.min(1.08, active.origin + travel)));
            return;
          }
          if (nextMove.axis === "vertical" && (active.pointerType !== "touch" || active.onArt)) {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
            const scroller = scrollRef.current;
            if (scroller) {
              const delta = event.clientY - previousY;
              scroller.scrollTop += active.pointerType === "touch" ? -delta : delta;
            }
          }
        }}
        onPointerUp={(event) => {
          const active = press.current;
          press.current = null;
          if (!active || active.id !== event.pointerId || active.ignore) return;
          const dx = event.clientX - active.x;
          const dy = event.clientY - active.y;
          const delta = detailSwipeStep(dx, dy, active.axis, zoomRef.current);
          if (active.axis === "horizontal") suppressClick.current = true;
          if (delta !== 0) settle(delta);
          else if (shiftRef.current !== 0) glide(shiftRef.current, 0);
        }}
        onPointerCancel={() => {
          const active = press.current;
          press.current = null;
          if (!active || active.ignore) return;
          const dx = active.lastX - active.x;
          const dy = active.lastY - active.y;
          const delta = detailSwipeStep(dx, dy, active.axis, zoomRef.current);
          if (active.axis === "horizontal") suppressClick.current = true;
          if (delta !== 0) settle(delta);
          else if (shiftRef.current !== 0) glide(shiftRef.current, 0);
        }}
        onClickCapture={(event) => {
          if (!suppressClick.current) return;
          suppressClick.current = false;
          event.preventDefault();
          event.stopPropagation();
        }}
      >
        {card ? (
          <FavoriteStar
            deckId={card.sourceDeckId && card.sourceDeckId > 0 ? card.sourceDeckId : card.deckId}
            cardId={card.cardId}
            cardKey={cardKey(card.suit, card.rank)}
            name={card.cardName}
          />
        ) : null}
        <DialogHeader className="sr-only">
          <DialogTitle>{card ? `${card.cardName}, ${place.place} of ${place.total}` : "Card"}</DialogTitle>
        </DialogHeader>
        {card ? (
          <div
            data-spread-detail-card={card.positionOrder}
            data-spread-detail-motion={reduced ? "reduce" : motion > 0 ? "next" : motion < 0 ? "prev" : "open"}
          >
            <CardPullNote
              card={card}
              position={position}
              value={note}
              groupLine={groupLine}
              strip={strip}
              cancelHold={cancelHold}
              onZoom={onZoom}
              aspect={aspect}
            />
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function CardOverview({
  card,
  position,
  onClose,
}: {
  card: Assignment;
  position: SpreadPosition | null;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const reversed = card.physicalAngle === 180;
  const orientation = reversed ? "reversed" : "upright";
  const homeId = card.sourceDeckId && card.sourceDeckId > 0 ? card.sourceDeckId : card.deckId;
  const homeName = card.sourceDeckName || card.deckName;
  const credit = creatorCredit(useJournal((state) => state.deckAbouts)?.[String(homeId)]?.creators);
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <FavoriteStar
          deckId={homeId}
          cardId={card.cardId}
          cardKey={cardKey(card.suit, card.rank)}
          name={card.cardName}
        />
        <DialogHeader className="sr-only">
          <DialogTitle>{card.cardName}</DialogTitle>
        </DialogHeader>
        <SpreadCardRead card={card} position={position} />
        <Button
          variant="secondary"
          onClick={() =>
            void navigate({
              to: "/journal",
              search: {
                ...(homeId > 0 ? { deck: homeId } : {}),
                ...(card.cardId > 0 ? { card: card.cardId } : {}),
              },
            })
          }
        >
          Past entries
        </Button>
        <ChatWithSolace
          sitting={cardSitting({
            name: card.cardName,
            deckName: homeName,
            collection: card.sourceDeckId ? "Favorites" : undefined,
            author: credit.author,
            artist: credit.artist,
            creators: credit.creators,
            orientation,
            suit: suitLabel(card.suit),
            rank: card.rank,
            keywords: card.keywords,
            upright: card.upright,
            reversed: card.reversed,
            meaning: reversed ? card.reversed : card.upright,
          })}
          source={{
            kind: "card",
            from: "flip",
            cardName: card.cardName,
            cardId: card.cardId,
            deckId: homeId,
            deckName: homeName,
            suit: card.suit,
            rank: card.rank,
            orientation,
            keywords: card.keywords,
            imageUrl: card.imageUrl,
            pulledAt: card.revealedAt ?? "",
            question: "",
            meaning: reversed ? card.reversed : card.upright,
            readingId: null,
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

export function SpreadTable() {
  const navigate = useNavigate();
  const { user } = useCurrentUserState();
  const activeDeckId = useJournal((s) => s.activeDeckId);
  const { data: decks } = useQuery({ queryKey: ["decks"], queryFn: () => listDecks(), enabled: user !== null });
  const { data: cards } = useQuery({
    queryKey: ["cards", "spread-table", activeDeckId],
    queryFn: () => listCards({ data: { deckId: activeDeckId ?? 0 } }),
    enabled: user !== null && activeDeckId != null && activeDeckId > 0,
  });
  const selectedSpread = useSpreads((s) => s.effective(s.activeSpreadId));
  const selectedId = useSpreads((s) => s.activeSpreadId);
  const session = useSpreads((s) => s.session);
  const recordedSpread = useSyncExternalStore(subscribePhysical, physicalSpread, physicalSpread);
  const displayed = displayedTableReading({
    session,
    selectedId,
    selected: selectedSpread,
    recorded: recordedSpread,
  });
  const spread = displayed.spread ?? selectedSpread;
  const begin = useSpreads((s) => s.begin);
  const draw = useSpreads((s) => s.draw);
  const flip = useSpreads((s) => s.flip);
  const deliver = useSpreads((s) => s.deliver);
  const discard = useSpreads((s) => s.discard);
  const [infoOrder, setInfoOrder] = useState<number | null>(null);
  const [detailOrder, setDetailOrder] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const deck = decks?.find((item) => item.id === activeDeckId) ?? decks?.find((item) => item.active);
  const view = useMemo(() => project(displayed.session, spread?.positions.length ?? 1), [displayed.session, spread]);
  const live = displayed.session;
  const savedSpread = useJournal((s) => (live ? s.readings.find((item) => item.spreadSessionId === live.id) : undefined));
  const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const take = (current: Session) => {
    const used = new Set(current.assignments.map((item) => item.cardId));
    const topId = physicalState()?.drawPile[0];
    const card = (cards ?? []).find((item) => item.id === topId && !used.has(item.id));
    if (!card || topId == null) throw new SpreadCommandError("The top card is not available.");
    applyDrawWaiting();
    return {
      deckId: deck?.id ?? activeDeckId ?? 0,
      deckName: deck?.name ?? "Deck",
      cardId: card.id,
      cardName: card.name,
      upright: card.upright,
      reversed: card.reversed,
      imageUrl: card.imageUrl,
      keywords: card.keywords,
      suit: card.suit,
      rank: card.rank,
    };
  };

  const releaseReading = () => {
    try {
      setPhysicalReading(null);
      if (physicalState()) applyGather();
    } catch (err) {
      alignSpread();
      toast(err instanceof Error ? err.message : "The cards could not be returned to the deck.");
      return;
    }
    discard();
  };

  const run = (work: () => void) => {
    if (busy) return;
    setBusy(true);
    try {
      work();
    } catch (err) {
      alignSpread();
      toast(err instanceof Error ? err.message : "That step did not finish.");
    } finally {
      window.setTimeout(() => setBusy(false), reduce ? 0 : 280);
    }
  };

  const journal = () => {
    if (!live || live.status !== "complete") return;
    void (async () => {
      const outcome = await commitSpreadToJournal(live, live.spread.openingQuestion);
      if (outcome === "cancelled") return;
      if (outcome === "saved") {
        toast("The spread was kept.");
        return;
      }
      if (outcome === "updated") {
        toast("The journal entry was updated.");
        return;
      }
      const saved = useJournal.getState().readings.find((item) => item.spreadSessionId === live.id);
      if (saved) void navigate({ to: "/journal", search: { reading: saved.id } });
    })();
  };

  const talk = () => {
    if (!live || live.status !== "complete") return;
    openSpreadChat(live);
    void navigate({ to: "/solace" });
  };

  const info = live?.spread.positions.find((item) => item.order === infoOrder) ?? spread?.positions.find((item) => item.order === infoOrder);

  return (
    <div className="mt-4">
      <p className="font-display text-2xl">{spread?.name ?? "Spread"}</p>
      <p className="mt-1 text-sm text-muted">{view.deckVisible ? `${view.drawnCount} of ${view.requiredCount} drawn` : view.nextAction === "journal_or_solace" ? "The spread is open." : `${spread?.name ?? "Spread"}`}</p>
      {view.deckVisible ? (
        <div className="mt-8 flex flex-col items-center gap-4">
          <img src="/card-back.jpg" alt="" className="h-48 w-32 rounded-md object-cover shadow-card" />
          <Button
            type="button"
            disabled={!cards?.length || busy}
            onClick={() => run(() => {
              if (!live || live.spread.id !== spread?.id || live.status === "complete") begin();
              const current = useSpreads.getState().session;
              if (!current) return;
              draw(crypto.randomUUID(), take(current));
            })}
          >
            Draw {Math.min(view.drawnCount + 1, view.requiredCount)} of {view.requiredCount}
          </Button>
          {live ? <Button type="button" variant="ghost" onClick={releaseReading}>{CLEAR_READING.label}</Button> : null}
        </div>
      ) : (
        <div className="relative mt-6">
          <div className="relative aspect-[1.65] w-full overflow-hidden rounded-2xl bg-[#1c1917]">
            {view.positions.map((slot) => (
              <div key={slot.position.id} className="absolute -translate-x-1/2 -translate-y-1/2" style={{ left: `${slot.position.x * 100}%`, top: `${slot.position.y * 100}%`, zIndex: slot.position.zIndex }}>
                <button
                  type="button"
                  aria-label={slot.visual === "revealed_face_up" ? slot.revealed?.cardName : slot.visual === "first_face_down" ? "Flip first card" : `Position ${slot.position.order}, ${slot.position.name}`}
                  className={`relative flex h-24 w-16 items-center justify-center overflow-hidden rounded-md border ${slot.visual === "ghost" ? "border-dashed border-fg/30 bg-fg/5" : "border-transparent bg-[#2c2926] shadow-card"} ${view.nextAction === "flip_first" && slot.visual === "first_face_down" ? "ring-2 ring-fg" : ""} ${view.nextAction === "reveal_next_from_stack" && slot.visual === "ghost" && view.nextPosition?.order === slot.position.order ? "ring-1 ring-fg/70" : ""}`}
                  style={{ rotate: `${slot.position.rotationDeg}deg`, transition: reduce ? "none" : "transform 280ms ease" }}
                  onClick={() => {
                    if (slot.visual === "first_face_down") run(() => { applyFlip(); flip(crypto.randomUUID()); });
                    else if (slot.visual === "revealed_face_up") setDetailOrder(slot.position.order);
                  }}
                >
                  {slot.visual === "revealed_face_up" && slot.revealed?.imageUrl ? <img src={slot.revealed.imageUrl} alt="" className="h-full w-full object-cover" /> : null}
                  {slot.visual === "first_face_down" ? <img src="/card-back.jpg" alt="" className="h-full w-full object-cover" /> : null}
                  {slot.visual === "ghost" ? <span className="text-xs text-muted">{slot.position.order}</span> : null}
                  {slot.visual === "revealed_face_up" && view.nextPosition?.order === slot.position.order ? null : null}
                </button>
                <button type="button" aria-label={`About position ${slot.position.order}`} className="absolute -right-3 -top-3 flex size-6 items-center justify-center rounded-full bg-surface text-muted" onClick={() => setInfoOrder(slot.position.order)}>
                  <Info className="size-3.5" />
                </button>
              </div>
            ))}
          </div>
          {view.waitingStackRemaining > 0 ? (
            <button
              type="button"
              className={`mt-4 flex items-center gap-3 rounded-2xl bg-surface p-3 ${view.nextAction === "reveal_next_from_stack" ? "ring-2 ring-fg" : "opacity-70"}`}
              disabled={view.nextAction !== "reveal_next_from_stack"}
              onClick={() => {
                try {
                  applyDeliver();
                  deliver(crypto.randomUUID());
                } catch (err) {
                  alignSpread();
                  toast(err instanceof Error ? err.message : "That step did not finish.");
                }
              }}
            >
              <img src="/card-back.jpg" alt="" className="h-16 w-11 rounded-md object-cover" />
              <span className="text-left text-sm">
                <span className="block">{view.waitingStackRemaining} waiting</span>
                <span className="block text-muted">{view.nextPosition ? `Reveal next card: Position ${view.nextPosition.order} — ${view.nextPosition.name}` : "Waiting"}</span>
              </span>
            </button>
          ) : null}
          {view.nextAction === "flip_first" ? <p className="mt-3 text-sm text-muted">Flip first card</p> : null}
          <div className="mt-4 grid gap-2">
            {live?.assignments.filter((item) => item.face === "up").map((item) => (
              <button key={item.positionId} type="button" className="rounded-xl bg-surface px-3 py-2 text-left text-sm" onClick={() => setDetailOrder(item.positionOrder)}>
                {item.positionOrder}. {live.spread.positions.find((position) => position.id === item.positionId)?.name} — {item.cardName}
              </button>
            ))}
          </div>
          {view.nextAction === "journal_or_solace" ? (
            <div className="mt-4 grid gap-2">
              <Button type="button" variant="secondary" onClick={journal}>
                {live ? spreadJournalLabel(live, savedSpread) : "Add Journal Entry"}
              </Button>
              <WhenAi>
                <Button type="button" variant="secondary" onClick={talk}>Chat with Solace</Button>
              </WhenAi>
              <Button type="button" variant="ghost" onClick={releaseReading}>{CLEAR_READING.label}</Button>
            </div>
          ) : (
            <div>
              <Button type="button" variant="ghost" className="mt-3" onClick={releaseReading}>{CLEAR_READING.label}</Button>
            </div>
          )}
        </div>
      )}
      <Dialog open={info != null} onOpenChange={(open) => !open && setInfoOrder(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{info ? `${info.order}. ${info.name}` : "Position"}</DialogTitle>
          </DialogHeader>
          {info && spread ? (
            <div className="grid gap-2 text-sm">
              <p>{spread.description}</p>
              <p className="text-muted">{spread.openingQuestion}</p>
              <p>{info.question}</p>
              <p className="text-subtle">{info.meaningApplication}</p>
              <p className="text-subtle">{info.rotationDeg}°. {info.angleNotes[String(info.rotationDeg) as "0" | "90" | "180" | "270"]}</p>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
      <SpreadDetailDialog session={live ?? null} order={detailOrder} onOrder={setDetailOrder} />
    </div>
  );
}

function motionReduced() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function spreadFocusLost() {
  const active = document.activeElement;
  return active == null || active === document.body || active === document.documentElement;
}

export function SpreadLay({
  session,
  backSrc,
  backStyle,
  shape,
  mixed = null,
  guides = true,
  artFor,
  onStackTools,
}: {
  session: Session;
  backSrc: string;
  backStyle?: CSSProperties;
  shape: { width: string; aspect: number; radius: number; px?: number };
  mixed?: {
    slotAspect: number;
    slotPx: number;
    pile: { aspect: number; widthRatio: number };
    boxFor: (cardId: number) => { aspect: number; widthRatio: number };
  } | null;
  guides?: boolean;
  artFor?: (cardId: number) => { scale: number; scaleX?: number | null; x: number; y: number } | null;
  onStackTools?: (tools: { reset: () => void; save: () => void } | null) => void;
}) {
  const view = project(session, session.spread.positions.length);
  const [busy, setBusy] = useState(false);
  const [infoOrder, setInfoOrder] = useState<number | null>(null);
  const [detailOrder, setDetailOrder] = useState<number | null>(null);
  const [overview, setOverview] = useState<Assignment | null>(null);
  const [lifted, setLifted] = useState<number[] | null>(null);
  const pressRef = useRef<{ x: number; y: number; timer: number } | null>(null);
  const skipClick = useRef(false);
  const [travel, setTravel] = useState<{ order: number; x: number; y: number; rotation: number } | null>(null);
  const [showFace, setShowFace] = useState(false);
  const [arriving, setArriving] = useState(() => session.status === "staged" && !motionReduced());
  const [stackGlow, setStackGlow] = useState(session.status === "revealing");
  const canvasRef = useRef<HTMLDivElement>(null);
  const dealt = useRef(session.status !== "staged");
  const [canvasBox, setCanvasBox] = useState({ w: 0, h: 0 });
  const [pile, setPile] = useState<{ x: number; y: number; moved: boolean }>(() => {
    const remembered = readReadingStack(session.id);
    if (remembered) return { ...remembered, moved: true };
    return { ...visualStack(session.spread.positions, waitingStackOf(session.spread)), moved: false };
  });
  const pileRef = useRef(pile);
  const dragRef = useRef<{ pointer: number; ox: number; oy: number; originX: number; originY: number; moved: boolean } | null>(null);
  const deliverGate = useRef(false);
  const placedPreview = useMemo(() => expandedPositions(session.spread.positions), [session.spread]);
  const layout = canvasBox.w > 0 && canvasBox.h > 0
    ? fittedSpread({
        width: canvasBox.w,
        height: canvasBox.h,
        aspect: mixed?.slotAspect ?? shape.aspect,
        positions: session.spread.positions,
        margin: 44,
      })
    : null;
  const placed = layout?.positions ?? placedPreview;
  const maxFit = layout?.cardWidth ?? 0;
  const deckPx = (mixed?.slotPx ?? shape.px) && (mixed?.slotPx ?? shape.px)! > 0 ? (mixed?.slotPx ?? shape.px)! : 0;
  const fitted = maxFit > 0 && deckPx > 0 ? Math.min(maxFit, deckPx) : maxFit;
  const frame = layout?.frame ?? null;
  const templateStack = useMemo(() => {
    const raw = waitingStackOf(session.spread);
    if (!frame) return visualStack(session.spread.positions, raw);
    const point = projectFrame(raw.x, raw.y, frame);
    return clampStack(point.x, point.y);
  }, [session.spread, frame]);
  const flip = useSpreads((s) => s.flip);
  const deliver = useSpreads((s) => s.deliver);
  const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const info = session.spread.positions.find((item) => item.order === infoOrder);
  const infoGroup = info ? session.spread.groups?.find((group) => group.cards.includes(info.order)) : undefined;
  const infoGroupLine = info && infoGroup && !info.meaningApplication.includes(infoGroup.meaning) ? infoGroup.meaning : "";
  useEffect(() => {
    const node = canvasRef.current;
    if (!node) return;
    const measure = () => setCanvasBox({ w: node.clientWidth, h: node.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const cardStyle: CSSProperties = {
    width: fitted ? `${fitted}px` : "30%",
    aspectRatio: String(mixed?.slotAspect ?? shape.aspect),
    ["--card-aspect" as string]: String(mixed?.slotAspect ?? shape.aspect),
    ["--card-width" as string]: fitted ? `${fitted}px` : "30%",
    ["--radius-lg" as string]: `${shape.radius}px`,
    borderRadius: shape.radius,
  };
  const pileRatio = mixed ? mixed.pile.widthRatio * 0.72 : 0.72;
  const pilePx = fitted > 0 ? fitted * pileRatio : 72;
  const pileStyle: CSSProperties = {
    width: pilePx,
    aspectRatio: String(mixed?.pile.aspect ?? shape.aspect),
    borderRadius: `${Math.max(1, shape.radius * 0.28)}px`,
  };
  const containPile = (x: number, y: number) => {
    const ix = canvasBox.w > 40 ? Math.min(0.46, (pilePx / 2 + 8) / canvasBox.w) : 0.1;
    const iy = canvasBox.h > 40 ? Math.min(0.46, (pilePx / Math.max(0.35, mixed?.pile.aspect ?? shape.aspect) / 2 + 8) / canvasBox.h) : 0.1;
    return {
      x: Math.min(1 - ix, Math.max(ix, x)),
      y: Math.min(1 - iy, Math.max(iy, y)),
    };
  };
  useEffect(() => {
    const remembered = readReadingStack(session.id);
    if (!remembered && pileRef.current.moved) return;
    const source = remembered ?? templateStack;
    const held = containPile(source.x, source.y);
    const next = { ...held, moved: Boolean(remembered) };
    pileRef.current = next;
    setPile(next);
  }, [session.id, session.spread, templateStack.x, templateStack.y, canvasBox.w, canvasBox.h, pilePx]);
  useEffect(() => {
    if (!travel) return;
    const frame = window.requestAnimationFrame(() => setShowFace(true));
    const stop = window.setTimeout(() => {
      setTravel(null);
      setBusy(false);
    }, reduce ? 0 : 900);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(stop);
    };
  }, [travel, reduce]);
  useEffect(() => {
    if (dealt.current || session.status !== "staged") return;
    dealt.current = true;
    setArriving(!reduce);
  }, [session.status, reduce]);
  useEffect(() => {
    setStackGlow(session.status === "revealing");
  }, [session.status]);
  const cardsAt = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || !fitted) return [] as Assignment[];
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const cardW = fitted;
    const cardH = fitted / Math.max(0.35, mixed?.slotAspect ?? shape.aspect);
    const found = placed.flatMap((spot) => {
      const assignment = session.assignments.find((item) => item.positionId === spot.id && item.face === "up" && item.location === "table");
      if (!assignment) return [];
      const dx = px - spot.x * rect.width;
      const dy = py - spot.y * rect.height;
      const rad = (-spot.rotationDeg * Math.PI) / 180;
      const lx = dx * Math.cos(rad) - dy * Math.sin(rad);
      const ly = dx * Math.sin(rad) + dy * Math.cos(rad);
      if (Math.abs(lx) > cardW / 2 || Math.abs(ly) > cardH / 2) return [];
      return [assignment];
    });
    return found.sort((a, b) => {
      const az = placed.find((item) => item.id === a.positionId)?.zIndex ?? 0;
      const bz = placed.find((item) => item.id === b.positionId)?.zIndex ?? 0;
      return bz - az;
    });
  };
  const openHeld = (clientX: number, clientY: number) => {
    const hits = cardsAt(clientX, clientY);
    if (!hits.length) return;
    skipClick.current = true;
    if (hits.length === 1) {
      setLifted(null);
      setOverview(hits[0]);
      return;
    }
    setLifted(hits.map((item) => item.positionOrder));
  };
  const traveling = session.assignments.find((item) => item.positionOrder === travel?.order);
  const run = (work: () => void) => {
    if (busy) return;
    setBusy(true);
    try {
      work();
    } catch (err) {
      alignSpread();
      toast(err instanceof Error ? err.message : "That step did not finish.");
    } finally {
      window.setTimeout(() => setBusy(false), reduce ? 0 : 280);
    }
  };
  const overStack = (x: number, y: number) => {
    const node = canvasRef.current?.querySelector<HTMLElement>("[data-spread-stack]");
    if (!node) return false;
    const boxes = [node.getBoundingClientRect()];
    const cue = node.querySelector(".zone-cue-wait");
    if (cue) boxes.push(cue.getBoundingClientRect());
    const pad = 18;
    return boxes.some((box) => box.width > 0 && x >= box.left - pad && x <= box.right + pad && y >= box.top - pad && y <= box.bottom + pad);
  };
  const placeNext = (node?: HTMLElement | null) => {
    if (deliverGate.current) return;
    if (view.nextAction !== "reveal_next_from_stack") return;
    const next = view.nextPosition;
    if (!next) return;
    const position = placed.find((item) => item.order === next.order);
    if (!position) return;
    const focused = node != null && document.activeElement === node;
    const order = next.order;
    deliverGate.current = true;
    window.setTimeout(() => {
      deliverGate.current = false;
    }, 280);
    try {
      applyDeliver();
      try {
        deliver(crypto.randomUUID());
      } catch (err) {
        alignSpread();
        throw err;
      }
      if (!reduce) {
        setShowFace(false);
        setTravel({ order: next.order, x: position.x, y: position.y, rotation: position.rotationDeg });
      }
    } catch (err) {
      deliverGate.current = false;
      alignSpread();
      toast(err instanceof Error ? err.message : "That step did not finish.");
      return;
    }
    if (!focused || !node) return;
    requestAnimationFrame(() => {
      if (node.isConnected || !spreadFocusLost()) return;
      document.querySelector<HTMLElement>(`[data-spread-order="${order}"]`)?.focus();
    });
  };
  const keepReadingStack = (next: { x: number; y: number }) => {
    pileRef.current = { ...next, moved: true };
    setPile(pileRef.current);
    writeReadingStack(session.id, next);
  };
  const resetReadingStack = () => {
    clearReadingStack(session.id);
    const next = { ...templateStack, moved: false };
    pileRef.current = next;
    setPile(next);
  };
  const saveStackDefault = () => {
    const seen = frame
      ? unprojectFrame(pileRef.current.x, pileRef.current.y, frame)
      : rawStackFromVisual(session.spread.positions, pileRef.current);
    const raw = clampStack(seen.x, seen.y);
    const store = useSpreads.getState();
    const current = store.effective(session.spread.id) ?? session.spread;
    const next = { ...current, waitingStack: raw };
    if (next.categoryId === "my-spreads") {
      const result = store.saveCustom(next);
      if (result.status !== "saved") {
        toast("The stack place was not saved.");
        return;
      }
    } else {
      store.saveSpread(next);
    }
    clearReadingStack(session.id);
    const live = useSpreads.getState().session;
    if (live?.id === session.id) store.adopt({ ...live, spread: { ...live.spread, waitingStack: raw } });
    toast("This spread will start the stack here.");
  };
  const stackApi = useRef<{ reset: () => void; save: () => void }>({ reset: () => {}, save: () => {} });
  stackApi.current = { reset: resetReadingStack, save: saveStackDefault };
  useEffect(() => {
    if (!onStackTools) return;
    if (view.waitingStackRemaining <= 0) {
      onStackTools(null);
      return;
    }
    onStackTools({
      reset: () => stackApi.current.reset(),
      save: () => stackApi.current.save(),
    });
  }, [onStackTools, view.waitingStackRemaining]);
  useEffect(() => () => onStackTools?.(null), [onStackTools]);
  return (
    <div className="absolute inset-0 z-20">
      <div ref={canvasRef} className="absolute inset-0">
      {lifted ? (
        <button type="button" className="absolute inset-0 z-[55] bg-black/45" aria-label="Close the card choice" onClick={() => setLifted(null)} />
      ) : null}
      {lifted ? (
        <p className="sr-only">Choose a card</p>
      ) : null}
      {view.positions.map((slot) => {
        const spot = placed.find((item) => item.id === slot.position.id) ?? slot.position;
        const liftIndex = lifted?.indexOf(slot.position.order) ?? -1;
        const shift = liftIndex < 0 ? "" : ` translate(${(liftIndex - ((lifted?.length ?? 1) - 1) / 2) * 42}px, -52px) scale(1.08)`;
        const facing = slot.visual === "revealed_face_up" ? facingLabel(slot.revealed?.physicalAngle) : null;
        const role = positionRole(slot.position.name, session.spread.groups?.find((group) => group.cards.includes(slot.position.order))?.meaning);
        const chip = displayPositionLabel(slot.position.order, role, fitted || 96, facing);
        const turned = spot.rotationDeg === 90 || spot.rotationDeg === 270;
        const faceBox = slot.visual === "revealed_face_up" && slot.revealed
          ? mixed?.boxFor(slot.revealed.cardId) ?? null
          : slot.visual === "first_face_down"
            ? mixed?.pile ?? null
            : null;
        const span = faceBox ? (fitted || 72) * faceBox.widthRatio : fitted || 72;
        const labelTop = turned ? `calc(50% + ${span / 2}px)` : "100%";
        const turnTop = turned ? `calc(50% - ${span / 2}px)` : "6%";
        return (
        <div key={slot.position.id} className="absolute" style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%`, zIndex: liftIndex >= 0 ? 70 + liftIndex : slot.position.zIndex, pointerEvents: slot.visual === "ghost" ? "none" : "auto", transform: `translate(-50%, -50%)${shift}`, transition: "transform 280ms var(--ease-smooth-out)", visibility: travel?.order === slot.position.order || (arriving && slot.position.order === 1) ? "hidden" : "visible" }}>
          <div className="relative flex items-center justify-center" style={{ ...cardStyle, rotate: `${spot.rotationDeg}deg` }}>
          {slot.visual === "first_face_down" || slot.visual === "revealed_face_up" ? (
            <button
              type="button"
              data-spread-order={slot.position.order}
              aria-label={slot.visual === "first_face_down" ? "Flip first card" : `${slot.revealed?.cardName}, ${facing}`}
              className={`spread-key relative z-10 block leading-none ${mixed ? "favorites-morph" : ""}`}
              style={faceBox
                ? { width: `${faceBox.widthRatio * 100}%`, aspectRatio: String(faceBox.aspect), borderRadius: shape.radius }
                : { width: "100%", borderRadius: shape.radius }}
              onClick={(event) => {
                if (skipClick.current) {
                  skipClick.current = false;
                  return;
                }
                if (overStack(event.clientX, event.clientY)) {
                  placeNext(canvasRef.current?.querySelector<HTMLElement>("[data-spread-stack]"));
                  return;
                }
                if (liftIndex >= 0) {
                  const chosen = session.assignments.find((item) => item.positionOrder === slot.position.order && item.face === "up");
                  if (chosen) setOverview(chosen);
                  setLifted(null);
                  return;
                }
                if (slot.visual === "first_face_down") run(() => { applyFlip(); flip(crypto.randomUUID()); });
                else setDetailOrder(slot.position.order);
              }}
              onContextMenu={(event) => event.preventDefault()}
              onPointerDown={(event) => {
                if (event.button !== 0 || slot.visual !== "revealed_face_up") return;
                const point = { x: event.clientX, y: event.clientY };
                const timer = window.setTimeout(() => openHeld(point.x, point.y), 480);
                pressRef.current = { ...point, timer };
              }}
              onPointerMove={(event) => {
                const press = pressRef.current;
                if (!press) return;
                if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 12) {
                  window.clearTimeout(press.timer);
                  pressRef.current = null;
                }
              }}
              onPointerUp={() => {
                if (!pressRef.current) return;
                window.clearTimeout(pressRef.current.timer);
                pressRef.current = null;
              }}
              onPointerCancel={() => {
                if (!pressRef.current) return;
                window.clearTimeout(pressRef.current.timer);
                pressRef.current = null;
              }}
            >
              <PhysicalCard
                art
                className={slot.visual === "first_face_down" && !arriving ? "card-beckon" : ""}
                flipped={slot.visual === "revealed_face_up"}
                card={slot.revealed ? { name: slot.revealed.cardName, suit: slot.revealed.suit, rank: slot.revealed.rank, imageUrl: slot.revealed.imageUrl, keywords: slot.revealed.keywords } : { name: "", suit: "", rank: "", imageUrl: null, keywords: "" }}
                backSrc={backSrc}
                backStyle={backStyle}
                frame={{
                  radius: shape.radius,
                  ...(slot.revealed ? artFor?.(slot.revealed.cardId) ?? {} : {}),
                }}
                fitAspect={faceBox?.aspect ?? shape.aspect}
                style={{ ...cardStyle, width: "100%", aspectRatio: String(faceBox?.aspect ?? cardStyle.aspectRatio) }}
              />
            </button>
          ) : guides ? (
            <div
              className={`relative z-10 flex h-full w-full items-center justify-center border border-dashed border-fg/30 bg-fg/5 ${view.nextPosition?.order === slot.position.order && view.nextAction === "reveal_next_from_stack" ? "ring-1 ring-fg/40" : ""}`}
              style={{ aspectRatio: String(mixed?.slotAspect ?? shape.aspect), borderRadius: shape.radius }}
            />
          ) : (
            <div className="h-full w-full" style={{ aspectRatio: String(mixed?.slotAspect ?? shape.aspect) }} />
          )}
          </div>
          {guides && chip.turn ? (
            <span className="spread-face-turn" style={{ top: turnTop, transform: "translate(-50%, 4px)" }}>{chip.turn}</span>
          ) : null}
          {guides ? (
          <button
            type="button"
            aria-label={facing ? `About ${slot.position.name}, ${facing}` : `About ${slot.position.name}`}
            className="spread-face-label"
            style={{ top: labelTop, transform: "translate(-50%, calc(-100% - 6px))", fontSize: chip.font }}
            onClick={() => setInfoOrder(slot.position.order)}
          >
            <span>{chip.text}</span>
          </button>
          ) : null}
        </div>
        );
      })}
      {view.waitingStackRemaining > 0 ? (
        <button
          type="button"
          data-spread-stack=""
          data-remaining={view.waitingStackRemaining}
          aria-label={view.nextPosition ? `${zoneCue("waiting-stack", view.waitingStackRemaining).name} Reveal next card, position ${view.nextPosition.order}, ${view.nextPosition.name}. ${view.waitingStackRemaining} left. Drag to move the stack.` : `${zoneCue("waiting-stack", view.waitingStackRemaining).name} ${view.waitingStackRemaining} cards left. Drag to move the stack.`}
          className={`spread-key absolute z-40 -translate-x-1/2 -translate-y-1/2 touch-none ${view.nextAction === "reveal_next_from_stack" ? "" : "opacity-80"}`}
          style={{ left: `${pile.x * 100}%`, top: `${pile.y * 100}%`, borderRadius: Math.max(1, shape.radius * 0.34) }}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            skipClick.current = true;
            window.setTimeout(() => {
              skipClick.current = false;
            }, 450);
            const rect = canvasRef.current?.getBoundingClientRect();
            if (!rect) return;
            dragRef.current = {
              pointer: event.pointerId,
              ox: event.clientX - (pileRef.current.x * rect.width + rect.left),
              oy: event.clientY - (pileRef.current.y * rect.height + rect.top),
              originX: event.clientX,
              originY: event.clientY,
              moved: false,
            };
            event.currentTarget.setPointerCapture(event.pointerId);
          }}
          onPointerMove={(event) => {
            const drag = dragRef.current;
            const rect = canvasRef.current?.getBoundingClientRect();
            if (!drag || drag.pointer !== event.pointerId || !rect || rect.width < 1 || rect.height < 1) return;
            const kind = gestureKind(event.clientX - drag.originX, event.clientY - drag.originY);
            if (kind !== "drag") return;
            drag.moved = true;
            const pilePx = fitted > 0 ? fitted * 0.72 : 72;
            const insetX = (pilePx / 2 + 8) / rect.width;
            const insetY = (pilePx / 2 + 8) / rect.height;
            const x = Math.min(1 - insetX, Math.max(insetX, (event.clientX - drag.ox - rect.left) / rect.width));
            const y = Math.min(1 - insetY, Math.max(insetY, (event.clientY - drag.oy - rect.top) / rect.height));
            const next = { x, y, moved: true };
            pileRef.current = next;
            setPile(next);
          }}
          onPointerUp={(event) => {
            const drag = dragRef.current;
            if (!drag || drag.pointer !== event.pointerId) return;
            dragRef.current = null;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
            if (drag.moved || gestureKind(event.clientX - drag.originX, event.clientY - drag.originY) === "drag") {
              keepReadingStack(pileRef.current);
              return;
            }
            placeNext(event.currentTarget);
          }}
          onPointerCancel={(event) => {
            const drag = dragRef.current;
            if (!drag || drag.pointer !== event.pointerId) return;
            dragRef.current = null;
            if (drag.moved) keepReadingStack(pileRef.current);
          }}
          onLostPointerCapture={(event) => {
            const drag = dragRef.current;
            if (!drag || drag.pointer !== event.pointerId) return;
            dragRef.current = null;
            if (drag.moved) keepReadingStack(pileRef.current);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            placeNext(event.currentTarget);
          }}
          onClick={(event) => {
            if (event.detail !== 0) return;
            placeNext(event.currentTarget);
          }}
          onBlur={(event) => {
            const node = event.currentTarget;
            const order = view.nextPosition?.order;
            queueMicrotask(() => {
              if (node.isConnected || !spreadFocusLost()) return;
              if (order == null) return;
              document.querySelector<HTMLElement>(`[data-spread-order="${order}"]`)?.focus();
            });
          }}
        >
          <span className={`relative block shadow-card ${stackGlow ? "card-beckon" : ""}`} style={pileStyle} data-stack-face="">
            <img src={backSrc} alt="" className="absolute inset-0 h-full w-full object-cover" style={backStyle} />
            <span className="sr-only">{view.waitingStackRemaining}</span>
          </span>
        </button>
      ) : null}
      </div>
      {arriving ? (
        <div
          className="spread-deliver"
          style={{ ["--land-x" as string]: `${(placed.find((item) => item.order === 1)?.x ?? 0.5) * 100}%`, ["--land-y" as string]: `${(placed.find((item) => item.order === 1)?.y ?? 0.5) * 100}%`, ["--land-rot" as string]: `${placed.find((item) => item.order === 1)?.rotationDeg ?? 0}deg` }}
          onAnimationEnd={() => setArriving(false)}
        >
          <PhysicalCard art flipped={false} card={{ name: "", suit: "", rank: "", imageUrl: null, keywords: "" }} backSrc={backSrc} backStyle={backStyle} frame={{ radius: shape.radius }} style={cardStyle} />
        </div>
      ) : null}
      {travel && traveling ? (
        <div
          className="spread-deliver"
          style={{ ["--land-x" as string]: `${travel.x * 100}%`, ["--land-y" as string]: `${travel.y * 100}%`, ["--land-rot" as string]: `${travel.rotation}deg` }}
          onAnimationEnd={() => {
            setTravel(null);
            setBusy(false);
          }}
        >
          <PhysicalCard
            art
            flipped={showFace}
            card={{ name: traveling.cardName, suit: traveling.suit, rank: traveling.rank, imageUrl: traveling.imageUrl, keywords: traveling.keywords }}
            backSrc={backSrc}
            backStyle={backStyle}
            frame={{
              radius: shape.radius,
              ...(artFor?.(traveling.cardId) ?? {}),
            }}
            fitAspect={shape.aspect}
            style={cardStyle}
          />
        </div>
      ) : null}
      <Dialog open={info != null} onOpenChange={(open) => !open && setInfoOrder(null)}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{info ? `${info.order}. ${info.name}` : "Position"}</DialogTitle></DialogHeader>
          {info ? <div className="grid gap-2 text-sm"><p>{session.spread.description}</p><p>{info.question}</p>{infoGroupLine ? <p>{infoGroupLine}</p> : null}<p className="text-subtle">{info.meaningApplication}</p><p className="text-subtle">{info.rotationDeg}°. {info.angleNotes[String(info.rotationDeg) as "0" | "90" | "180" | "270"]}</p></div> : null}
        </DialogContent>
      </Dialog>
      <SpreadDetailDialog session={session} order={detailOrder} onOrder={setDetailOrder} aspect={shape.aspect} />
      {overview ? (
        <CardOverview
          card={overview}
          position={session.spread.positions.find((item) => item.id === overview.positionId) ?? null}
          onClose={() => setOverview(null)}
        />
      ) : null}
    </div>
  );
}

export function useSpreadReadingActions(session: Session | null) {
  const saved = useJournal((s) => (session ? s.readings.find((item) => item.spreadSessionId === session.id) : undefined));
  const navigate = useNavigate();
  const ai = useAiEnabled();
  if (!session || session.status !== "complete") return null;
  const journal = () => {
    void (async () => {
      const outcome = await commitSpreadToJournal(session, session.pullReason || session.spread.openingQuestion);
      if (outcome === "cancelled") return;
      if (outcome === "saved") {
        toast("The spread was kept.");
        return;
      }
      if (outcome === "updated") {
        toast("The journal entry was updated.");
        return;
      }
      const existing = useJournal.getState().readings.find((item) => item.spreadSessionId === session.id);
      if (existing) void navigate({ to: "/journal", search: { reading: existing.id } });
    })();
  };
  const talk = () => {
    openSpreadChat(session);
    void navigate({ to: "/solace" });
  };
  return {
    journalLabel: spreadJournalLabel(session, saved),
    onJournal: journal,
    showChat: ai,
    onChat: talk,
  };
}

export function SpreadReadingBar({ session }: { session: Session; tableSrc?: string }) {
  useSpreadReadingActions(session);
  return null;
}
