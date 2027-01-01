"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { format } from "date-fns";
import { BookOpen, ChevronDown, Lock, LockOpen, PenLine } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AppShell } from "@/components/app-shell";
import { ArtZoom } from "@/components/art-zoom";
import { ChatWithSolace, LinkFields } from "@/components/entry-links";
import { toast } from "sonner";
import { DendriteEncounter } from "@/components/dendrite-encounter";
import { SpreadLay, useSpreadReadingActions } from "@/components/spread-table";
import { TableDrawer, TableFootDrawer } from "@/components/table-drawer";
import { SpreadPreviewBody } from "@/components/spread-diagram";
import { SourceProvenanceNote } from "@/components/card-detail-text";
import { MeaningText } from "@/components/meaning-text";
import { PhysicalCard, savedArtFrame, cardImageSrc } from "@/components/tarot-card";
import { FavoriteStar } from "@/components/favorite-star";
import { useFavoritesQuery } from "@/components/use-favorites";
import { CardInspection, useCardInspection } from "@/components/card-inspection";
import { captionRevealDelay, laySpinForBack } from "@/lib/cards/inspection";
import { applyDeckTablePrefs, deckHistoryKey } from "@/components/reading-table-settings";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { classifyCardText } from "@/lib/cards/detail-provenance";
import { cardFacePx, cardFrame } from "@/lib/cards/shape";
import { cardKey } from "@/lib/cards/library-plan";
import { listCards, listDecks, updateCardMeaning } from "@/lib/cards/server";
import {
  FAVORITES_DECK_ID,
  FAVORITES_NAME,
  assembleReadingDeck,
  favoriteSpreadPlan,
  readingInventory,
  type PhysicalBox,
  type ResolvedCard,
} from "@/lib/collections/favorites";
import { creatorCredit } from "@/lib/solace/sitting";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { readingContextEnabled } from "@/lib/solace/capabilities";
import { clearFaceUpReading, publishFaceUpReading } from "@/lib/solace/reading-surface";
import type { SpreadFace } from "@/lib/solace/reading-context";
import { project } from "@/lib/spreads/engine";
import { PhysicalShuffleMotion, type PicturedScene } from "@/components/physical-shuffle-motion";
import { zoneCue } from "@/lib/physical-deck/zone-cues";
import { clampCamera, emptyTableGesture } from "@/lib/table/camera-gesture";
import {
  applyAcceptSlip,
  applyCut,
  applyDrawSingle,
  applyDrawWaiting,
  applyEject,
  applyGather,
  applyCatalogOrder,
  applyPhysicalMotionShuffle,
  applyPutBack,
  applyReturnWaiting,
  applyStage,
  bootPhysical,
  orderIds,
  pausePhysical,
  peekPhysical,
  physicalLoading,
  physicalPause,
  physicalSpread,
  physicalState,
  setPhysicalReading,
  startFreshPhysical,
  subscribePhysical,
} from "@/lib/physical-deck/runtime";
import { compileVisualPass } from "@/lib/physical-deck/visual/compile";
import { compileCutVisual } from "@/lib/physical-deck/visual/cut";
import { prefersReducedMotion } from "@/lib/physical-deck/visual/playback";
import { interruptThickness, sampleThickness, thicknessFromPointer, type ThumbInterrupt } from "@/lib/physical-deck/motion/thickness";
import { captureSpread } from "@/lib/physical-deck/spread-record";
import { displayedTableReading, resumeTableReading, tableLaysReading } from "@/lib/physical-deck/table-reading";
import { catalogPileOrder, deckHistoryOn } from "@/lib/physical-deck/catalog-order";
import { canonCardText, liftedSingleFace } from "@/lib/solace/shown-face";
import { waitingSheets } from "@/lib/physical-deck/waiting-stack";
import { edgeLook, paperTone, sheetLean } from "@/lib/cards/edge";
import { cutSections, latchShuffleCount, SHUFFLE_MAX, SHUFFLE_MIN } from "@/lib/cards/shuffle-count";
import { DEFAULT_SHUFFLE_ANIMATION, shuffleAnimation, subscribeShuffleAnimation, type ShuffleAnimationId } from "@/lib/shuffle-animation";
import { CUT_HOLD, DEFAULT_CUT_STYLE, EDGE_SLIP, cutStyle, restSheetStep, subscribeCutStyle, type CutStyleId } from "@/lib/cut-style";
import { cutIndex, type PhysicalState } from "@/lib/physical-deck/state";
import { suitLabel, type Card } from "@/lib/cards/types";
import labels from "@/lib/cards/d3-labels.json";
import { cn } from "@/lib/utils";
import { readLinks } from "@/lib/links";
import { SolaceReferenceLayer } from "@/components/solace-reference";
import { clearReference } from "@/lib/solace/reference-surface";
import { shouldAutoFollowLiftedCard } from "@/lib/solace/reference-card";
import { flipShare } from "@/lib/solace/sitting";
import { flipCardMoved } from "@/lib/solace/origin";
import { useSolace } from "@/lib/solace/store";
import {
  clearTableReturn,
  markTableReturnShown,
  noteTableReturnMounted,
  noteTableReturnUnmounted,
  peekTableReturn,
} from "@/lib/table-return";
import { applyStarterDecks, completeLook, useJournal, type Orientation, type Reading } from "@/lib/journal/store";
import { applyTablePrefs, resolveTablePrefs, type TablePrefs } from "@/lib/table-prefs";
import { useSpreads } from "@/lib/spreads/store";
import { FRESH_DECK_BACK } from "@/lib/deck-backs";
import { LIBRARY_LOOK_STAMP, libraryBySlug } from "@/lib/cards/library";
import { readingHand, subscribeHands } from "@/lib/table-hands";
import { subscribeTheme, themeById, themeId, DEFAULT_THEME } from "@/lib/themes";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";

export type Phase = "still" | "shuffling" | "cutting" | "ready" | "drawn";
export type CutBeat = "aside" | "drop" | "tuck";

function cutRatio(event: ReactPointerEvent<HTMLButtonElement>) {
  const pile = event.currentTarget.parentElement;
  if (!(pile instanceof HTMLElement)) return 0.5;
  const box = pile.getBoundingClientRect();
  if (box.height < 1) return 0.5;
  return Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
}

function storyNumber(name: string) {
  const index = labels.findIndex((row) => row.name === name);
  return index + 1;
}

function cardsIn(ids: readonly number[], source: readonly Card[]) {
  const byId = new Map(source.map((card) => [card.id, card]));
  return ids.map((id) => byId.get(id)).filter((card): card is Card => !!card);
}

function healOpenSpread(next: PhysicalState, cards: readonly Card[], deckName: string) {
  const store = useSpreads.getState();
  const plan = resumeTableReading({
    physical: next,
    session: store.session,
    cards: cards.map((card) => {
      const sourced = card as ResolvedCard;
      return {
      id: card.id,
      name: card.name,
      upright: card.upright,
      reversed: card.reversed,
      imageUrl: card.imageUrl,
      keywords: card.keywords,
      suit: card.suit,
      rank: card.rank,
      ...(sourced.sourceDeckId ? { sourceDeckId: sourced.sourceDeckId, sourceDeckName: sourced.sourceDeckName } : {}),
    };
    }),
    recorded: physicalSpread(),
    deckId: next.deckId,
    deckName,
    adopt: (session) => store.adopt(session),
  });
  if (plan.action === "pause") {
    pausePhysical(plan.reason);
    return false;
  }
  return true;
}

const HOLD_ARM_MS = 420;

/** Playback stays quick, but never so fast that a packet teleports. */
function shufflePlaybackRate(progress: number) {
  const climbed = Math.min(1, Math.max(0, progress));
  return 1 + 0.45 * climbed ** 0.9;
}

function holdPlaybackRate(elapsedMs: number, untilFlyMs: number) {
  const base = shufflePlaybackRate(elapsedMs / 7000);
  if (untilFlyMs > 1100) return base;
  const panic = Math.min(1, (1100 - Math.max(0, untilFlyMs)) / 1100);
  return Math.min(1.55, base + (1.55 - base) * panic ** 0.7);
}

const PACKET_GROUPS = [
  [1, 1, 1, 1, 1, 1],
  [1, 1, 1, 1, 2],
  [2, 2, 2],
  [3, 3],
  [2, 4],
  [6],
] as const;

function packetMarkIndex(thickness: number) {
  return Math.round(Math.min(1, Math.max(0, thickness)) * (PACKET_GROUPS.length - 1));
}

function PacketGlyph({ groups, active }: { groups: readonly number[]; active: boolean }) {
  const width = 22;
  const height = 10;
  const gap = groups.length > 1 ? 1.15 : 0;
  const inner = width - gap * (groups.length - 1);
  const total = groups.reduce((sum, count) => sum + count, 0);
  let x = 0;
  const packets = groups.map((count) => {
    const packetWidth = (count / total) * inner;
    const packet = { x, width: packetWidth, count };
    x += packetWidth + gap;
    return packet;
  });
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden
      className={active ? "text-accent" : "text-fg/45"}
    >
      {packets.map((packet) => (
        <rect
          key={packet.x}
          x={packet.x + 0.4}
          y={1.2}
          width={Math.max(0.8, packet.width - 0.8)}
          height={height - 2.4}
          rx={0.8}
          fill="none"
          stroke="currentColor"
          strokeWidth={active ? 0.9 : 0.7}
        />
      ))}
      {packets.map((packet) =>
        Array.from({ length: Math.max(0, packet.count - 1) }, (_, card) => {
          const seam = packet.x + (packet.width * (card + 1)) / packet.count;
          return (
            <line
              key={`${packet.x}-${card}`}
              x1={seam}
              x2={seam}
              y1={2.1}
              y2={height - 2.1}
              stroke="currentColor"
              strokeOpacity={0.55}
              strokeWidth={0.45}
            />
          );
        }),
      )}
    </svg>
  );
}

function liftedShare(
  card: { card: Card; orientation: Orientation; pulledAt: string; question: string; reading: { id: string } | null },
  deck: { id: number | null; name?: string; collection?: string; author?: string; artist?: string; creators?: string },
) {
  return flipShare({
    name: card.card.name,
    cardId: card.card.id,
    deckId: deck.id,
    deckName: deck.name,
    collection: deck.collection,
    author: deck.author,
    artist: deck.artist,
    creators: deck.creators,
    orientation: card.orientation,
    suit: card.card.suit,
    rank: card.card.rank,
    keywords: card.card.keywords,
    question: card.question,
    upright: card.card.upright,
    reversed: card.card.reversed,
    imageUrl: card.card.imageUrl,
    pulledAt: card.pulledAt,
    readingId: card.reading?.id ?? null,
  });
}

function emptySurface(target: EventTarget | null) {
  return target instanceof Element
    && !target.closest("button, a, input, textarea, select, [data-deck], [data-spread-stack]");
}

/** The ordinary deck's place. A laid spread keeps a small quiet slot so touches reach the stack. */
export function DeckRest({ laid, children }: { laid: boolean; children?: ReactNode }) {
  return (
    <div
      className={cn(
        "absolute z-20",
        laid && "pointer-events-none",
        laid ? "top-1/2 left-1/2 h-28 w-28 -translate-x-1/2 -translate-y-1/2" : "inset-0 flex items-center justify-center",
      )}
      inert={laid || undefined}
      data-deck-rest={laid ? "quiet" : "live"}
    >
      {laid ? null : children}
    </div>
  );
}

export function ReadingTable() {
  const navigate = useNavigate();
  const { user, isPending } = useCurrentUserState();
  const activeDeckId = useJournal((s) => s.activeDeckId);
  const ensureActiveLook = useJournal((s) => s.ensureActiveLook);
  const { data: decks } = useQuery({
    queryKey: ["decks"],
    queryFn: () => listDecks(),
    enabled: user !== null,
  });
  useEffect(() => {
    if (!decks) return;
    applyStarterDecks(decks);
    if (useJournal.getState().activeDeckId === FAVORITES_DECK_ID) {
      ensureActiveLook(FAVORITES_DECK_ID);
      return;
    }
    const active = decks.find((item) => item.active);
    if (active) ensureActiveLook(active.id);
  }, [decks, ensureActiveLook, LIBRARY_LOOK_STAMP]);
  const favoritesOn = activeDeckId === FAVORITES_DECK_ID;
  const favoriteQuery = useFavoritesQuery(user !== null && favoritesOn);
  const active = favoritesOn
    ? { id: FAVORITES_DECK_ID, name: FAVORITES_NAME, catalogSlug: null as string | null }
    : decks?.find((item) => item.active) ?? decks?.find((item) => item.id === activeDeckId);
  const { data: cards, isLoading: cardsLoading, isError: cardsError, refetch: refetchCards } = useQuery({
    queryKey: ["cards", "table", activeDeckId],
    queryFn: () => listCards({ data: { deckId: activeDeckId } }),
    refetchOnMount: "always",
    enabled: user !== null && !favoritesOn,
  });
  const isLoading = favoritesOn ? favoriteQuery.isLoading : cardsLoading;
  const isError = favoritesOn ? favoriteQuery.isError : cardsError;
  const refetch = favoritesOn ? favoriteQuery.refetch : refetchCards;
  const includeReversals = useJournal((s) => s.includeReversals);
  const savedLook = useJournal((s) => {
    const id = s.activeDeckId;
    return id != null ? s.deckLooks[String(id)] : undefined;
  });
  const flatEdge = useJournal((s) => s.edge);
  const flatEdgeColor = useJournal((s) => s.edgeColor);
  const flatEdgeSat = useJournal((s) => s.edgeSat);
  const flatEdgeLight = useJournal((s) => s.edgeLight);
  const flatThickness = useJournal((s) => s.cardThickness);
  const flatRadius = useJournal((s) => s.cardRadius);
  const flatWidth = useJournal((s) => s.cardWidth);
  const flatLength = useJournal((s) => s.cardLength);
  const flatTemplate = useJournal((s) => s.cardTemplate);
  const flatBack = useJournal((s) => s.cardBack);
  const flatBackX = useJournal((s) => s.backX);
  const flatBackY = useJournal((s) => s.backY);
  const flatBackScale = useJournal((s) => s.backScale);
  const flatBackRotate = useJournal((s) => s.backRotate);
  const edge = savedLook?.edge ?? flatEdge;
  const edgeColor = savedLook?.edgeColor ?? flatEdgeColor;
  const edgeSat = savedLook?.edgeSat ?? flatEdgeSat;
  const edgeLight = savedLook?.edgeLight ?? flatEdgeLight;
  const cardThickness = savedLook?.cardThickness ?? flatThickness;
  const cardRadius = savedLook?.cardRadius ?? flatRadius;
  const cardWidth = savedLook?.cardWidth ?? flatWidth;
  const cardLength = savedLook?.cardLength ?? flatLength;
  const cardTemplate = savedLook?.cardTemplate ?? flatTemplate;
  const cardBack = savedLook?.cardBack ?? flatBack;
  const backX = savedLook?.backX ?? flatBackX;
  const backY = savedLook?.backY ?? flatBackY;
  const backScale = savedLook?.backScale ?? flatBackScale;
  const backRotate = savedLook?.backRotate ?? flatBackRotate;
  const flatTableImage = useJournal((s) => s.tableImage);
  const flatTableX = useJournal((s) => s.tableX);
  const flatTableY = useJournal((s) => s.tableY);
  const flatTableScale = useJournal((s) => s.tableScale);
  const flatTableRotate = useJournal((s) => s.tableRotate);
  const flatTableColor = useJournal((s) => s.tableColor);
  const flatTableSat = useJournal((s) => s.tableSat);
  const flatTableLight = useJournal((s) => s.tableLight);
  const flatTableContrast = useJournal((s) => s.tableContrast);
  const flatTableVignette = useJournal((s) => s.tableVignette);
  const room = themeById(useSyncExternalStore(subscribeTheme, themeId, () => DEFAULT_THEME));
  const table = {
    image: savedLook?.tableImage ?? flatTableImage,
    x: savedLook?.tableX ?? flatTableX,
    y: savedLook?.tableY ?? flatTableY,
    scale: savedLook?.tableScale ?? flatTableScale,
    rotate: savedLook?.tableRotate ?? flatTableRotate,
    color: savedLook?.tableColor ?? flatTableColor,
    saturation: savedLook?.tableSat ?? flatTableSat,
    luminous: savedLook?.tableLight ?? flatTableLight,
    contrast: savedLook?.tableContrast ?? flatTableContrast,
    vignette: savedLook?.tableVignette ?? flatTableVignette,
  };
  const addReading = useJournal((s) => s.addReading);
  const [question, setQuestion] = useState("");
  const [reasonOpen, setReasonOpen] = useState(false);
  const [pullLabels, setPullLabels] = useState<string[]>([]);
  const [descOpen, setDescOpen] = useState(false);
  const [descEdit, setDescEdit] = useState(false);
  const [descUpright, setDescUpright] = useState("");
  const [descReversed, setDescReversed] = useState("");
  const [descLearn, setDescLearn] = useState("");
  const [savingMeaning, setSavingMeaning] = useState(false);
  const questionRef = useRef("");
  const reasonField = useRef<HTMLTextAreaElement>(null);
  const labels = useJournal((s) => s.labels) ?? [];
  questionRef.current = question;

  const deckLooks = useJournal((s) => s.deckLooks);
  const deckAbouts = useJournal((s) => s.deckAbouts);
  const rememberedFavorites = useRef(new Map<number, ResolvedCard>());
  const favoriteKey = favoriteQuery.refs.map((ref) => `${ref.deckId}:${ref.cardId}`).join(",");
  const deck = useMemo(() => {
    if (!favoritesOn) return cards ?? [];
    const live = favoriteQuery.data?.cards ?? [];
    for (const card of live) rememberedFavorites.current.set(card.id, card);
    const saved = peekPhysical(user?.id ?? "local", FAVORITES_DECK_ID);
    const inventory = saved ? readingInventory(saved.inventory, live.map((card) => card.id)) : null;
    return assembleReadingDeck({
      live,
      inventory,
      remembered: rememberedFavorites.current,
      refs: favoriteQuery.refs,
    });
  }, [favoritesOn, cards, favoriteQuery.data, favoriteKey, user?.id]);
  const homeOf = (card: Card | null | undefined) => {
    const sourced = card as ResolvedCard | null | undefined;
    if (favoritesOn && sourced && sourced.sourceDeckId > 0) {
      return { id: sourced.sourceDeckId, name: sourced.sourceDeckName || "Deck" };
    }
    return { id: active?.id ?? activeDeckId ?? null, name: active?.name ?? "Deck" };
  };
  const shareDeck = (card: Card | null | undefined) => {
    const home = homeOf(card);
    const credit = creatorCredit(deckAbouts?.[String(home.id ?? "")]?.creators);
    return {
      ...home,
      ...credit,
      ...(favoritesOn ? { collection: FAVORITES_NAME } : {}),
    };
  };

  const [phase, setPhase] = useState<Phase>("still");
  const [order, setOrder] = useState<Card[]>([]);
  const [origin, setOrigin] = useState(0);
  const [cutPreview, setCutPreview] = useState<number | null>(null);
  const [cutBeat, setCutBeat] = useState<CutBeat | null>(null);
  const cutLock = useRef(false);
  const shuffleRun = useRef(0);
  const shuffleTimers = useRef<number[]>([]);
  const holding = useRef(false);
  const thicknessRef = useRef(0.5);
  const thicknessDrag = useRef(false);
  const activePointer = useRef<number | null>(null);
  const pendingHold = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  const holdWait = useRef<number | null>(null);
  const scrollHold = useRef<{ html: string; body: string } | null>(null);
  const lockedThickness = useRef<number | undefined>(undefined);
  const countThickness = useRef<number | undefined>(undefined);
  const springToken = useRef(0);
  const parkRef = useRef<(reason?: ThumbInterrupt) => void>(() => {});
  const thicknessTrack = useRef<HTMLDivElement>(null);
  const [packetThickness, setPacketThickness] = useState(0.5);
  const [aim, setAim] = useState<number | null>(null);
  const [, setThicknessReturn] = useState(false);
  const runKind = useRef<"count" | "hold" | null>(null);
  const [held, setHeld] = useState(false);
  const [worked, setWorked] = useState(false);
  const [cutMotion, setCutMotion] = useState<number | null>(null);
  const [playback, setPlayback] = useState<null | { generation: number; scene: PicturedScene; reduced: boolean; rate: number }>(null);
  const [motionStatus, setMotionStatus] = useState("");
  const motionGen = useRef(0);
  const playbackRef = useRef(playback);
  playbackRef.current = playback;
  const passRef = useRef<null | { token: number; mode: "hold" | "count" | "cut"; index: number; total: number }>(null);
  const countPlan = useRef<number[] | null>(null);
  const styleRef = useRef<ShuffleAnimationId>(DEFAULT_SHUFFLE_ANIMATION);
  const abandonRef = useRef<() => void>(() => {});
  const ownCommit = useRef(false);
  const [drawn, setDrawn] = useState<{
    card: Card;
    orientation: Orientation;
    pulledAt: string;
    question: string;
    reading: Reading | null;
  } | null>(null);
  const [lifted, setLifted] = useState(false);
  const riseOnDraw = useRef(false);
  const returnTimer = useRef<number | null>(null);
  const returning = useRef(false);
  const returnAt = useRef(0);
  const [meetWith, setMeetWith] = useState<{ number: number; name: string } | null>(null);
  const hand = useSyncExternalStore(subscribeHands, readingHand, () => "right" as const);
  const deckSpreadId = deckLooks[String(active?.id ?? activeDeckId ?? "")]?.defaultSpreadId ?? "";
  useEffect(() => {
    const id = active?.id ?? activeDeckId;
    if (id == null) return;
    applyDeckTablePrefs(deckLooks[String(id)], user?.id, { spread: false });
  }, [active?.id, activeDeckId, deckLooks, user?.id]);
  useEffect(() => {
    const id = active?.id ?? activeDeckId;
    if (id == null) return;
    let cancel = false;
    const run = () => {
      if (cancel) return;
      applyDeckTablePrefs(useJournal.getState().deckLooks[String(id)], user?.id);
    };
    const unsub = useSpreads.persist.onFinishHydration(run);
    run();
    return () => {
      cancel = true;
      unsub();
    };
  }, [active?.id, activeDeckId, deckSpreadId, user?.id]);
  const [shufflingTimes, setShufflingTimes] = useState(1);
  const [, setShuffleStep] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const inspection = useCardInspection(flipped);
  const [panel, setPanel] = useState<"meaning" | "journal" | null>(null);
  const meaningBodyRef = useRef<HTMLDivElement>(null);
  const sheetDrag = useRef<{ id: number; x: number; y: number; lastY: number; lastT: number; vy: number; active: boolean } | null>(null);
  const sheetSuppress = useRef(false);
  const sheetLeave = useRef<number | null>(null);
  const [sheetY, setSheetY] = useState(0);
  const [sheetMotion, setSheetMotion] = useState<"drag" | "settle" | "leave" | null>(null);
  const closeMeaningSheet = () => {
    if (sheetLeave.current != null) window.clearTimeout(sheetLeave.current);
    sheetLeave.current = null;
    sheetDrag.current = null;
    setSheetY(0);
    setSheetMotion(null);
    setPanel(null);
  };
  const [zoomOpen, setZoomOpen] = useState(false);
  const [deckScale, setDeckScale] = useState(100);
  const [faceBox, setFaceBox] = useState({ w: 0, root: 16 });
  const tableBaseline = useRef<TablePrefs | null>(null);
  useEffect(() => {
    const read = () => setFaceBox({
      w: window.innerWidth,
      root: Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16,
    });
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, []);
  useLayoutEffect(() => {
    const header = document.querySelector("header");
    const node = document.querySelector<HTMLElement>(".table-fit");
    if (!node) return;
    const place = () => {
      const bottom = header?.getBoundingClientRect().bottom ?? 0;
      node.style.top = `${Math.max(0, Math.round(bottom))}px`;
    };
    place();
    const html = document.documentElement;
    const body = document.body;
    const previous = { html: html.style.overflow, body: body.style.overflow };
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("resize", place);
      html.style.overflow = previous.html;
      body.style.overflow = previous.body;
    };
  }, []);
  useEffect(() => {
    const id = active?.id ?? activeDeckId;
    if (id == null) return;
    const stored = useJournal.getState().deckLooks[String(id)]?.deckScale;
    const base = resolveTablePrefs(id, stored);
    tableBaseline.current = base;
    setDeckScale(base.deckScale);
    applyTablePrefs(base);
    return () => {
      const restore = tableBaseline.current;
      if (restore) applyTablePrefs(restore);
    };
  }, [active?.id, activeDeckId]);
  const [spreadGuides, setSpreadGuides] = useState(() => {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem("solace-spread-overlay") === "on";
  });
  useEffect(() => {
    const sync = () => setSpreadGuides(window.localStorage.getItem("solace-spread-overlay") === "on");
    window.addEventListener("solace-device-owner", sync);
    return () => window.removeEventListener("solace-device-owner", sync);
  }, []);
  useEffect(() => {
    window.localStorage.setItem("solace-spread-overlay", spreadGuides ? "on" : "off");
  }, [spreadGuides]);
  const [deckHistory, setDeckHistory] = useState(true);
  const deckHistoryRef = useRef(true);
  const deckHistoryTouched = useRef(false);
  useEffect(() => {
    const key = deckHistoryKey(user?.id);
    if (deckHistoryTouched.current) {
      try {
        window.localStorage.setItem(key, deckHistoryRef.current ? "on" : "off");
      } catch {
        /* The choice still applies to this visit. */
      }
      return;
    }
    try {
      const on = deckHistoryOn(window.localStorage.getItem(key));
      deckHistoryRef.current = on;
      setDeckHistory(on);
    } catch {
      deckHistoryRef.current = true;
      setDeckHistory(true);
    }
  }, [user?.id]);
  useEffect(() => {
    const sync = () => {
      if (deckHistoryTouched.current) return;
      try {
        const on = deckHistoryOn(window.localStorage.getItem(deckHistoryKey(user?.id)));
        deckHistoryRef.current = on;
        setDeckHistory(on);
      } catch {
        /* This visit keeps the choice. */
      }
    };
    window.addEventListener("solace-deck-history", sync);
    return () => window.removeEventListener("solace-deck-history", sync);
  }, [user?.id]);
  useEffect(() => {
    const stop = () => {
      if (holdWait.current != null) {
        window.clearTimeout(holdWait.current);
        holdWait.current = null;
      }
      pendingHold.current = null;
      setAim(null);
      if (!holding.current && !thicknessDrag.current) return;
      parkRef.current("blur");
      abandonRef.current();
    };
    window.addEventListener("blur", stop);
    window.addEventListener("orientationchange", stop);
    const hide = () => {
      if (document.visibilityState === "hidden") stop();
    };
    document.addEventListener("visibilitychange", hide);
    return () => {
      stop();
      window.removeEventListener("blur", stop);
      window.removeEventListener("orientationchange", stop);
      document.removeEventListener("visibilitychange", hide);
    };
  }, []);
  useEffect(() => {
    const block = (event: TouchEvent) => {
      if (!holding.current) return;
      if (event.cancelable) event.preventDefault();
    };
    const lift = (event: PointerEvent) => {
      if (activePointer.current == null || event.pointerId !== activePointer.current) return;
      if (!holding.current && !thicknessDrag.current) return;
      parkRef.current("release");
    };
    document.addEventListener("touchmove", block, { passive: false });
    window.addEventListener("pointerup", lift);
    return () => {
      document.removeEventListener("touchmove", block);
      window.removeEventListener("pointerup", lift);
    };
  }, []);
  const [pendingSpread, setPendingSpread] = useState<string | null>(null);
  const [previewSpread, setPreviewSpread] = useState<string | null>(null);
  const [physicalNote, setPhysicalNote] = useState<string | null>(null);
  const [canFresh, setCanFresh] = useState(false);
  const bootKey = useRef("");
  const spreadOverlays = useSpreads((s) => s.overlays);
  const spreadCustom = useSpreads((s) => s.custom);
  const spreadStandardOrder = useSpreads((s) => s.standardOrder);
  const spreadCustomOrder = useSpreads((s) => s.customOrder);
  const queryClient = useQueryClient();
  const orderRef = useRef<Card[]>([]);
  const deckRef = useRef<Card[]>([]);
  const deckNameRef = useRef(active?.name || "Deck");
  deckNameRef.current = active?.name || deckNameRef.current;
  const phaseRef = useRef<Phase>("still");
  const appliedReturn = useRef<string | null>(null);
  const flyTimer = useRef<number | null>(null);
  const surgeTimer = useRef<number | null>(null);
  const flyAt = useRef(0);
  const holdStarted = useRef(0);
  const collectLock = useRef(false);
  const pileRef = useRef<HTMLButtonElement>(null);
  const flyRef = useRef<HTMLDivElement>(null);
  const [flight, setFlight] = useState(0);
  const [returns, setReturns] = useState<{ id: number; x: number; y: number; left: number; top: number }[]>([]);
  const animationChoice = useSyncExternalStore(subscribeShuffleAnimation, shuffleAnimation, () => DEFAULT_SHUFFLE_ANIMATION);
  const cutChoice = useSyncExternalStore(subscribeCutStyle, cutStyle, () => DEFAULT_CUT_STYLE);
  const returnSeq = useRef(0);
  const [handoff, setHandoff] = useState(false);
  const handing = useRef(false);
  const tableBand = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [slabBox, setSlabBox] = useState({ w: 0, h: 0 });
  const slabBoxRef = useRef(slabBox);
  slabBoxRef.current = slabBox;
  useEffect(() => {
    const node = tableBand.current;
    if (!node) return;
    const read = () => {
      const next = { w: node.clientWidth, h: node.clientHeight };
      setSlabBox((prev) => (prev.w === next.w && prev.h === next.h ? prev : next));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const [tableView, setTableView] = useState({ x: 0, y: 0, scale: 1 });
  const tableViewRef = useRef(tableView);
  tableViewRef.current = tableView;
  const viewDrag = useRef<{ id: number; x: number; y: number; ox: number; oy: number } | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ distance: number; scale: number; midX: number; midY: number; ox: number; oy: number } | null>(null);
  const viewFramed = useRef(false);
  const [slip, setSlip] = useState<{ card: Card; left: number; top: number; x: number; y: number; rot: number; spin: number; width: number; landed: boolean } | null>(null);
  useEffect(() => {
    if (!slip) return;
    const body = document.body;
    const previous = body.style.position;
    if (getComputedStyle(body).position === "static") body.style.position = "relative";
    return () => {
      body.style.position = previous;
    };
  }, [slip]);
  orderRef.current = order;
  useEffect(() => {
    const faces = favoritesOn ? deck : order.slice(0, 1);
    for (const card of faces) {
      if (!card?.imageUrl) continue;
      const preload = new Image();
      preload.src = cardImageSrc(card.imageUrl);
    }
  }, [favoritesOn, deck, order]);
  deckRef.current = deck;
  phaseRef.current = phase;

  const clearShuffle = () => {
    for (const id of shuffleTimers.current) window.clearTimeout(id);
    shuffleTimers.current = [];
  };

  useEffect(() => {
    noteTableReturnMounted();
    return () => noteTableReturnUnmounted();
  }, []);

  useEffect(() => {
    if (isPending || !deck.length || activeDeckId == null) return;
    const owner = user?.id ?? "local";
    const identity = `${owner}:${activeDeckId}:${deck.map((card) => card.id).join(",")}`;
    let historical = false;
    const request = peekTableReturn();
    if (request && activeDeckId === request.deckId) {
      const card = deck.find((item) => item.id === request.cardId);
      const key = `${request.deckId}:${request.cardId}:${request.pulledAt}`;
      if (!card) {
        clearTableReturn();
        toast("That card is no longer in this deck.");
      } else if (appliedReturn.current !== key) {
        appliedReturn.current = key;
        markTableReturnShown(key);
        historical = true;
        const reading = request.readingId
          ? (useJournal.getState().readings ?? []).find((item) => item.id === request.readingId) ?? null
          : null;
        setDrawn({
          card,
          orientation: request.orientation,
          pulledAt: request.pulledAt || new Date().toISOString(),
          question: request.question ?? "",
          reading,
        });
        setPhase("drawn");
        setFlipped(true);
      }
    }
    if (bootKey.current === identity) {
      if (favoritesOn) {
        const fresh = cardsIn(orderIds(), deck);
        if (fresh.length === orderRef.current.length && fresh.some((card, index) => card !== orderRef.current[index])) {
          orderRef.current = fresh;
          setOrder(fresh);
        }
        const gained = deck.some((card) => card.imageUrl && orderRef.current.find((item) => item.id === card.id)?.imageUrl !== card.imageUrl);
        const physical = gained ? physicalState() : null;
        if (physical && !physicalPause()) healOpenSpread(physical, deck, FAVORITES_NAME);
        setDrawn((current) => {
          if (!current) return current;
          const next = deck.find((card) => card.id === current.card.id);
          if (!next || next.imageUrl === current.card.imageUrl) return current;
          return { ...current, card: next };
        });
      }
      return;
    }
    bootKey.current = identity;
    motionGen.current += 1;
    passRef.current = null;
    setPlayback(null);
    const openIds = (useSpreads.getState().session?.assignments ?? [])
      .filter((item) => item.deckId === activeDeckId)
      .map((item) => item.cardId);
    if (!peekPhysical(owner, activeDeckId) && openIds.length > 0) {
      pausePhysical("This reading started before each card's place was saved. Handling is paused so those cards are not shuffled away.");
      setPhysicalNote(physicalPause());
      setCanFresh(true);
      orderRef.current = [];
      setOrder([]);
      if (!historical) setPhase("still");
      return;
    }
    try {
      const next = bootPhysical(owner, activeDeckId, deck.map((card) => card.id));
      const note = physicalPause();
      const restoring = !next && physicalLoading() && !note;
      setPhysicalNote(note ?? (restoring ? "Restoring the deck…" : null));
      setCanFresh(!!note);
      if (!next || note) {
        orderRef.current = [];
        setOrder([]);
        if (!historical) setPhase("still");
        return;
      }
      if (!healOpenSpread(next, deck, active?.name ?? "Deck")) {
        setPhysicalNote(physicalPause());
        setCanFresh(true);
        orderRef.current = [];
        setOrder([]);
        if (!historical) setPhase("still");
        return;
      }
      const cards = cardsIn(next.drawPile, deck);
      orderRef.current = cards;
      setOrder(cards);
      setOrigin(0);
      if (historical) {
        setPhase("drawn");
        return;
      }
      if (next.mode === "single" && next.table.single) {
        const card = deck.find((item) => item.id === next.table.single?.cardId);
        if (card) {
          setDrawn({
            card,
            orientation: next.orientations[String(card.id)] === 180 ? "reversed" : "upright",
            pulledAt: new Date().toISOString(),
            question: "",
            reading: null,
          });
          setPhase("drawn");
          setFlipped(true);
          return;
        }
      }
      if (next.slippedCard != null) {
        const card = deck.find((item) => item.id === next.slippedCard);
        if (card) setSlip({ card, left: 24, top: 24, x: 0, y: 0, rot: 8, spin: 8, width: 120, landed: true });
      }
      setDrawn(null);
      setFlipped(false);
      setPhase(cards.length ? "ready" : "still");
      setCutPreview(null);
      setCutBeat(null);
      setCutMotion(null);
    } catch (err) {
      setPhysicalNote(err instanceof Error ? err.message : "The deck could not be restored.");
      setCanFresh(!!physicalPause());
      orderRef.current = [];
      setOrder([]);
      setPhase("still");
    }
  }, [deck, activeDeckId, user?.id, isPending]);

  useEffect(() => {
    const name = active?.name;
    if (!name || name === "Deck") return;
    const next = physicalState();
    if (!next || physicalPause() || physicalLoading()) return;
    healOpenSpread(next, deckRef.current, name);
  }, [active?.name]);

  useEffect(() => {
    return subscribePhysical(() => {
      const note = physicalPause();
      const restoring = physicalLoading() && !note;
      setPhysicalNote(note ?? (restoring ? "Restoring the deck…" : null));
      setCanFresh(!!note);
      if (restoring) return;
      if (note) {
        shuffleRun.current += 1;
        motionGen.current += 1;
        passRef.current = null;
        setPlayback(null);
        const live = physicalState();
        const cards = live ? cardsIn(live.drawPile, deckRef.current) : [];
        orderRef.current = cards;
        setOrder(cards);
        if (phaseRef.current !== "drawn") setPhase(cards.length ? "ready" : "still");
        return;
      }
      const next = physicalState();
      if (!next) return;
      if (phaseRef.current === "shuffling" || phaseRef.current === "cutting") {
        if (ownCommit.current) return;
        const live = physicalState();
        const revision = playbackRef.current?.scene.identity?.revisionTo;
        if (live && revision != null && live.revision !== revision) {
          shuffleRun.current += 1;
          motionGen.current += 1;
          passRef.current = null;
          holding.current = false;
          setPlayback(null);
          setHeld(false);
          const cards = cardsIn(live.drawPile, deckRef.current);
          orderRef.current = cards;
          setOrder(cards);
          setPhase(cards.length ? "ready" : "still");
        }
        return;
      }
      if (!healOpenSpread(next, deckRef.current, deckNameRef.current)) return;
      const cards = cardsIn(next.drawPile, deckRef.current);
      orderRef.current = cards;
      setOrder(cards);
      if (phaseRef.current === "drawn") return;
      if (next.mode === "single" && next.table.single) {
        const card = deckRef.current.find((item) => item.id === next.table.single?.cardId);
        if (card) {
          setDrawn({
            card,
            orientation: next.orientations[String(card.id)] === 180 ? "reversed" : "upright",
            pulledAt: new Date().toISOString(),
            question: "",
            reading: null,
          });
          setPhase("drawn");
          setFlipped(true);
          return;
        }
      }
      setPhase(cards.length ? "ready" : "still");
    });
  }, []);

  useEffect(() => {
    return () => {
      shuffleRun.current += 1;
      motionGen.current += 1;
      for (const id of shuffleTimers.current) window.clearTimeout(id);
    };
  }, []);

  useEffect(() => {
    const stop = () => {
      if (phaseRef.current !== "shuffling" && phaseRef.current !== "cutting") return;
      parkRef.current("blur");
      abandonRef.current();
    };
    const onHide = () => {
      if (document.hidden) stop();
    };
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    window.addEventListener("blur", stop);
    document.addEventListener("visibilitychange", onHide);
    motionQuery.addEventListener("change", stop);
    return () => {
      window.removeEventListener("blur", stop);
      document.removeEventListener("visibilitychange", onHide);
      motionQuery.removeEventListener("change", stop);
    };
  }, []);

  const settleShuffle = () => {
    passRef.current = null;
    countPlan.current = null;
    setPlayback(null);
    setCutPreview(null);
    setCutBeat(null);
    setCutMotion(null);
    cutLock.current = false;
    holding.current = false;
    runKind.current = null;
    setHeld(false);
    setMotionStatus((status) => (status === "Shuffling" ? "Shuffle completed" : status === "Cutting" ? "Cut completed" : status));
    setPhase(orderRef.current.length ? "ready" : "still");
  };

  const notePhysical = (err: unknown) => {
    const message = physicalPause() ?? (err instanceof Error ? err.message : "The deck could not be saved.");
    setPhysicalNote(message);
    setCanFresh(!!physicalPause());
    toast(message);
  };

  const showPile = (ids?: readonly number[]) => {
    const cards = cardsIn(ids ?? orderIds(), deckRef.current);
    orderRef.current = cards;
    setOrder(cards);
    return cards;
  };

  const handlingBlocked = () => physicalLoading() || !!physicalPause() || !physicalState();

  const beginFresh = () => {
    if (activeDeckId == null) return;
    const source = favoritesOn ? (favoriteQuery.data?.cards ?? deckRef.current) : deckRef.current;
    if (!source.length) {
      toast(favoritesOn ? "Favorites needs a card before it can be drawn." : "The deck could not be prepared.");
      return;
    }
    try {
      const next = startFreshPhysical(source.map((card) => card.id), activeDeckId);
      useSpreads.getState().discard();
      deckRef.current = source;
      const cards = cardsIn(next.drawPile, source);
      orderRef.current = cards;
      setOrder(cards);
      setDrawn(null);
      setFlipped(false);
      setPanel(null);
      setSlip(null);
      setOrigin(0);
      setHandoff(false);
      handing.current = false;
      setPhysicalNote(null);
      setCanFresh(false);
      setPlayback(null);
      motionGen.current += 1;
      passRef.current = null;
      countPlan.current = null;
      shuffleRun.current += 1;
      setPhase(cards.length ? "ready" : "still");
      bootKey.current = `${user?.id ?? "local"}:${activeDeckId}:${source.map((card) => card.id).join(",")}`;
    } catch (err) {
      notePhysical(err);
    }
  };

  const gripUsesThickness = (style: string) =>
    style === "overhand" || style === "hindu" || style === "riffle_bridge" || style === "table_wash";

  const showScene = (scene: PicturedScene, label: "Shuffling" | "Cutting", rate = 1) => {
    const generation = motionGen.current + 1;
    motionGen.current = generation;
    setPlayback({ generation, scene, reduced: prefersReducedMotion(), rate });
    setMotionStatus(label);
    return generation;
  };

  const abandonPicture = () => {
    shuffleRun.current += 1;
    clearShuffle();
    motionGen.current += 1;
    passRef.current = null;
    countPlan.current = null;
    holding.current = false;
    flyAt.current = 0;
    if (flyTimer.current != null) {
      window.clearTimeout(flyTimer.current);
      flyTimer.current = null;
    }
    if (surgeTimer.current != null) {
      window.clearTimeout(surgeTimer.current);
      surgeTimer.current = null;
    }
    setHeld(false);
    setPlayback(null);
    setMotionStatus((status) => (status === "Shuffling" ? "Shuffle completed" : status === "Cutting" ? "Cut completed" : status));
    setCutPreview(null);
    setCutBeat(null);
    setCutMotion(null);
    cutLock.current = false;
    runKind.current = null;
    if (phaseRef.current === "shuffling" || phaseRef.current === "cutting") {
      setPhase(orderRef.current.length ? "ready" : "still");
    }
  };
  abandonRef.current = abandonPicture;

  const commitMotion = (
    ratio: number,
    turn: number,
    thickness: number | undefined,
    readerChoices: { ratio?: boolean; passCount?: boolean },
    cutPlan?: { sequence: readonly number[]; index: number },
  ) => {
    const before = orderRef.current.map((card) => card.id);
    ownCommit.current = true;
    let next;
    try {
      next = applyPhysicalMotionShuffle({
        before,
        style: styleRef.current,
        ratio,
        turn,
        thickness,
        reversals: includeReversals,
        readerChoices,
        cutSequence: cutPlan?.sequence,
        cutSequenceIndex: cutPlan?.index,
      });
    } finally {
      ownCommit.current = false;
    }
    const operation = next.operations.at(-1);
    showPile(next.drawPile);
    if (!operation || operation.kind !== "motion_shuffle" || !operation.meta.motion || operation.revisionTo !== next.revision) return null;
    const scene = compileVisualPass(before, operation.meta.motion, {
      operationId: operation.id,
      sessionId: next.sessionId,
      revisionFrom: operation.revisionFrom,
      revisionTo: operation.revisionTo,
      beforeHash: operation.beforeHash,
      afterHash: operation.afterHash,
    });
    if (!scene.grammarOk) throw new Error(scene.grammarError ?? "This shuffle does not match its grip.");
    return scene;
  };

  const runCountPass = (index: number, token: number, total: number) => {
    if (shuffleRun.current !== token) return;
    const ratios = countPlan.current;
    if (!ratios || ratios.length !== total) {
      shuffleRun.current += 1;
      countPlan.current = null;
      notePhysical(new Error("The shuffle lost its planned cuts."));
      setPhase("still");
      return;
    }
    const ratio = ratios[index];
    if (ratio == null) {
      shuffleRun.current += 1;
      countPlan.current = null;
      notePhysical(new Error("The shuffle lost its planned cuts."));
      setPhase("still");
      return;
    }
    const sampled = countThickness.current;
    try {
      const scene = commitMotion(ratio, index + 1, sampled, { ratio: false, passCount: true }, { sequence: ratios, index });
      if (!scene) {
        settleShuffle();
        return;
      }
      passRef.current = { token, mode: "count", index, total };
      setShuffleStep(index + 1);
      setShufflingTimes(total);
      const rate = prefersReducedMotion() || total <= 1 ? 1 : shufflePlaybackRate(index / (total - 1));
      showScene(scene, "Shuffling", rate);
    } catch (err) {
      shuffleRun.current += 1;
      setPlayback(null);
      notePhysical(err);
      setPhase("still");
    }
  };

  const runHoldPass = (count: number, token: number) => {
    if (shuffleRun.current !== token) return;
    if (!holding.current) {
      settleShuffle();
      return;
    }
    const sampled = lockedThickness.current;
    const ratio = ((count - 1) % 7 + 1) / 7;
    try {
      const scene = commitMotion(ratio, count, sampled, { ratio: false });
      if (!scene) {
        settleShuffle();
        return;
      }
      passRef.current = { token, mode: "hold", index: count, total: count };
      setShuffleStep(count);
      setShufflingTimes(count);
      const until = flyAt.current > 0 ? flyAt.current - performance.now() : 8000;
      const rate = prefersReducedMotion() ? 1 : holdPlaybackRate(performance.now() - holdStarted.current, until);
      showScene(scene, "Shuffling", rate);
    } catch (err) {
      shuffleRun.current += 1;
      setPlayback(null);
      notePhysical(err);
      setPhase("still");
    }
  };

  const finishScene = (generation: number) => {
    if (generation !== motionGen.current) return;
    const pass = passRef.current;
    if (!pass || pass.token !== shuffleRun.current) {
      setPlayback(null);
      return;
    }
    if (pass.mode === "hold") {
      if (!holding.current) {
        passRef.current = null;
        settleShuffle();
        return;
      }
      runHoldPass(pass.index + 1, pass.token);
      return;
    }
    if (pass.mode === "count") {
      if (pass.index + 1 >= pass.total) {
        passRef.current = null;
        settleShuffle();
        return;
      }
      runCountPass(pass.index + 1, pass.token, pass.total);
      return;
    }
    passRef.current = null;
    settleShuffle();
  };

  const releaseHoldTimers = () => {
    flyAt.current = 0;
    if (flyTimer.current != null) {
      window.clearTimeout(flyTimer.current);
      flyTimer.current = null;
    }
    if (surgeTimer.current != null) {
      window.clearTimeout(surgeTimer.current);
      surgeTimer.current = null;
    }
  };

  const beginCountedShuffle = (times: number, style: ShuffleAnimationId) => {
    if (handlingBlocked() || orderRef.current.length < 2) return false;
    const mode = physicalState()?.mode;
    if (mode !== "ready" && mode !== "collecting") return false;
    const passes = Math.min(SHUFFLE_MAX, Math.max(SHUFFLE_MIN, Math.round(times)));
    styleRef.current = style;
    countThickness.current = gripUsesThickness(style) ? sampleThickness(thicknessRef.current) : undefined;
    const token = shuffleRun.current + 1;
    shuffleRun.current = token;
    countPlan.current = cutSections(passes);
    runKind.current = "count";
    holding.current = false;
    setHeld(false);
    setWorked(true);
    clearShuffle();
    releaseHoldTimers();
    motionGen.current += 1;
    setPlayback(null);
    setDrawn(null);
    setFlipped(false);
    setPanel(null);
    setCutPreview(null);
    setCutBeat(null);
    setCutMotion(null);
    cutLock.current = false;
    phaseRef.current = "shuffling";
    setPhase("shuffling");
    setOrigin(0);
    runCountPass(0, token, passes);
    return true;
  };

  const shuffle = (times = 3) => {
    if (phase === "shuffling" || phase === "cutting" || playback) return;
    beginCountedShuffle(times, animationChoice);
  };

  const beginHold = () => {
    if (handlingBlocked() || order.length < 2 || phase === "cutting" || phase === "shuffling" || playback || slip) return;
    const mode = physicalState()?.mode;
    if (mode !== "ready" && mode !== "collecting") return;
    styleRef.current = animationChoice;
    const token = shuffleRun.current + 1;
    shuffleRun.current = token;
    countPlan.current = null;
    lockedThickness.current = gripUsesThickness(animationChoice) ? sampleThickness(thicknessRef.current) : undefined;
    runKind.current = "hold";
    holding.current = true;
    holdStarted.current = performance.now();
    setHeld(true);
    setWorked(true);
    clearShuffle();
    setDrawn(null);
    setFlipped(false);
    setPanel(null);
    setCutPreview(null);
    setCutBeat(null);
    setPhase("shuffling");
    setOrigin(0);
    if (flyTimer.current != null) window.clearTimeout(flyTimer.current);
    if (surgeTimer.current != null) window.clearTimeout(surgeTimer.current);
    const delay = 7400 + Math.random() * 2200;
    flyAt.current = performance.now() + delay;
    surgeTimer.current = window.setTimeout(() => {
      surgeTimer.current = null;
      if (shuffleRun.current !== token || !holding.current) return;
      setPlayback((current) => (current ? { ...current, rate: 1.55 } : current));
    }, Math.max(500, delay - 1100));
    flyTimer.current = window.setTimeout(() => {
      flyTimer.current = null;
      if (shuffleRun.current !== token || !holding.current) return;
      const current = orderRef.current;
      if (current.length === 0) return;
      holding.current = false;
      shuffleRun.current += 1;
      passRef.current = null;
      motionGen.current += 1;
      clearShuffle();
      setPlayback(null);
      const index = Math.floor(Math.random() * current.length);
      const card = current[index];
      if (!card) return;
      try {
        applyEject(index);
      } catch (err) {
        notePhysical(err);
        return;
      }
      showPile();
      setOrigin(0);
      setCutPreview(null);
      setCutBeat(null);
      setCutMotion(null);
      cutLock.current = false;
      setHeld(false);
      setPhase("ready");
      const deckBox = tableBand.current?.querySelector("[data-deck]")?.getBoundingClientRect();
      const pileNode = pileRef.current;
      const pileBox = pileNode && getComputedStyle(pileNode).visibility !== "hidden" ? pileNode.getBoundingClientRect() : null;
      const cardW = (deckBox?.width || 140) * 0.46;
      const cardH = cardW / Math.max(0.35, frame.aspect);
      const scrollX = window.scrollX;
      const scrollY = window.scrollY;
      const pageW = document.documentElement.clientWidth;
      const pageH = Math.max(document.documentElement.scrollHeight, window.innerHeight);
      const toPage = (box: DOMRect) => ({
        left: box.left + scrollX,
        right: box.right + scrollX,
        top: box.top + scrollY,
        bottom: box.bottom + scrollY,
        width: box.width,
        height: box.height,
      });
      const deckPage = deckBox ? toPage(deckBox) : null;
      const pilePage = pileBox ? toPage(pileBox) : null;
      const hits = (cx: number, cy: number, box: { left: number; right: number; top: number; bottom: number; width: number } | null) => {
        if (!box || box.width < 8) return false;
        return cx + cardW / 2 > box.left - 16 && cx - cardW / 2 < box.right + 16 && cy + cardH / 2 > box.top - 16 && cy - cardH / 2 < box.bottom + 16;
      };
      let landX = pageW / 2;
      let landY = scrollY + 56;
      for (let attempt = 0; attempt < 28; attempt += 1) {
        const cx = cardW / 2 + 8 + Math.random() * Math.max(8, pageW - cardW - 16);
        const cy = cardH / 2 + 8 + Math.random() * Math.max(8, pageH - cardH - 16);
        if (!hits(cx, cy, deckPage) && !hits(cx, cy, pilePage)) {
          landX = cx;
          landY = cy;
          break;
        }
      }
      const startX = (deckPage?.left ?? scrollX + pageW / 2) + (deckBox?.width ?? cardW) / 2;
      const startY = (deckPage?.top ?? scrollY + pageH * 0.4) + (deckBox?.height ?? cardH) / 2;
      const rot = Math.round((Math.random() * 36 - 18) * 10) / 10;
      const spin = rot + (Math.random() < 0.5 ? -1 : 1) * (64 + Math.random() * 80);
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      setSlip({ card, left: startX, top: startY, x: landX - startX, y: landY - startY, rot, spin, width: cardW, landed: reduce });
    }, delay);
    runHoldPass(1, token);
  };

  const endHold = () => {
    if (holdWait.current != null) {
      window.clearTimeout(holdWait.current);
      holdWait.current = null;
    }
    pendingHold.current = null;
    setAim(null);
    flyAt.current = 0;
    holding.current = false;
    const previous = scrollHold.current;
    scrollHold.current = null;
    if (previous) {
      document.documentElement.style.overflow = previous.html;
      document.body.style.overflow = previous.body;
    }
    const track = thicknessTrack.current;
    if (track) track.style.touchAction = "";
    if (flyTimer.current != null) {
      window.clearTimeout(flyTimer.current);
      flyTimer.current = null;
    }
    if (surgeTimer.current != null) {
      window.clearTimeout(surgeTimer.current);
      surgeTimer.current = null;
    }
  };

  const parkThickness = (reason: ThumbInterrupt = "release") => {
    const active = thicknessDrag.current || holding.current;
    const pointerId = activePointer.current;
    const track = thicknessTrack.current;
    thicknessDrag.current = false;
    activePointer.current = null;
    if (track && pointerId != null && track.hasPointerCapture(pointerId)) {
      try { track.releasePointerCapture(pointerId); } catch { /* The pointer already ended. */ }
    }
    endHold();
    if (!active) return;
    const token = springToken.current + 1;
    springToken.current = token;
    setThicknessReturn(true);
    window.requestAnimationFrame(() => {
      if (springToken.current !== token) return;
      const parked = interruptThickness(reason);
      thicknessRef.current = parked.thickness;
      setPacketThickness(parked.thickness);
    });
  };
  parkRef.current = parkThickness;

  const moveThickness = (clientX: number) => {
    const track = thicknessTrack.current;
    if (!track) return;
    const box = track.getBoundingClientRect();
    const next = thicknessFromPointer(clientX, box.left, box.width, 0);
    thicknessRef.current = next;
    setPacketThickness(next);
  };

  const previewCut = (ratio: number | null) => {
    if (ratio == null && cutLock.current) return;
    setCutPreview(ratio);
  };

  const cut = (ratio: number) => {
    if (handlingBlocked() || cutLock.current || order.length < 2 || phase === "shuffling" || phase === "cutting" || phase === "drawn" || playback) {
      return;
    }
    if (physicalState()?.mode !== "ready" && physicalState()?.mode !== "collecting") return;
    const before = orderRef.current.map((card) => card.id);
    let next;
    ownCommit.current = true;
    try {
      next = applyCut(before, ratio);
    } catch (err) {
      ownCommit.current = false;
      notePhysical(err);
      return;
    }
    ownCommit.current = false;
    const operation = next.operations.at(-1);
    const index = operation?.meta.index;
    showPile(next.drawPile);
    if (!operation || operation.kind !== "cut" || typeof index !== "number") return;
    cutLock.current = true;
    let scene;
    try {
      scene = compileCutVisual(before, index, {
        operationId: operation.id,
        revisionFrom: operation.revisionFrom,
        revisionTo: operation.revisionTo,
        index,
      }, cutChoice);
    } catch (err) {
      cutLock.current = false;
      notePhysical(err);
      setPhase(orderRef.current.length ? "ready" : "still");
      return;
    }
    const token = shuffleRun.current + 1;
    shuffleRun.current = token;
    runKind.current = null;
    passRef.current = { token, mode: "cut", index, total: 1 };
    cutLock.current = true;
    setOrigin(0);
    setCutPreview(null);
    setCutBeat(null);
    setPhase("cutting");
    showScene(scene, "Cutting");
  };

  const collectNative = (card: Card): "skip" | "blocked" | "taken" => {
    if (handlingBlocked()) return "blocked";
    const state = useSpreads.getState();
    const selected = state.effective(state.activeSpreadId);
    const displayed = displayedTableReading({
      session: state.session,
      selectedId: state.activeSpreadId,
      selected,
      recorded: physicalSpread(),
    });
    const spread = displayed.session?.spread ?? selected;
    if (!spread || spread.positions.length < 2) return "skip";
    const physical = physicalState();
    if (!physical || (physical.mode !== "ready" && physical.mode !== "collecting")) return "blocked";
    const live = displayed.session;
    if (live && live.spread.id === spread.id && live.status !== "collecting") return "blocked";
    if (physical.mode === "collecting" && (!live || live.status !== "collecting" || live.spread.id !== spread.id)) return "blocked";
    if (collectLock.current) return "blocked";
    collectLock.current = true;
    let moved = false;
    try {
      if (!live || live.spread.id !== spread.id) state.begin();
      const current = useSpreads.getState().session;
      if (!current || current.status !== "collecting") return "blocked";
      setPhysicalReading({ spreadId: current.spread.id, sessionId: current.id }, captureSpread(current.spread));
      const physical = physicalState();
      if (physical?.slippedCard === card.id) applyAcceptSlip("waiting");
      else if (physical?.drawPile[0] === card.id && physical.slippedCard == null) applyDrawWaiting();
      else throw new Error("That is not the top card.");
      moved = true;
      const home = homeOf(card);
      useSpreads.getState().draw(`draw-${current.id}-v${current.version + 1}`, {
        deckId: activeDeckId ?? 0,
        deckName: home.name ?? "Deck",
        sourceDeckId: favoritesOn ? home.id ?? undefined : undefined,
        sourceDeckName: favoritesOn ? home.name : undefined,
        cardId: card.id,
        cardName: card.name,
        upright: card.upright,
        reversed: card.reversed,
        imageUrl: card.imageUrl,
        keywords: card.keywords,
        suit: card.suit,
        rank: card.rank,
      });
      showPile();
      setOrigin(0);
      setFlight((value) => value + 1);
      return "taken";
    } catch (err) {
      if (moved) {
        try {
          applyReturnWaiting();
          showPile();
        } catch (undo) {
          notePhysical(undo);
        }
      }
      toast(err instanceof Error ? err.message : "That card stayed in the deck.");
      return "blocked";
    } finally {
      window.setTimeout(() => {
        collectLock.current = false;
      }, 740);
    }
  };

  const reveal = (card: Card) => {
    const spreadDraw = collectNative(card);
    if (spreadDraw !== "skip") return spreadDraw === "taken";
    if (handlingBlocked()) return false;
    try {
      if (physicalState()?.slippedCard === card.id) applyAcceptSlip("single");
      else if (physicalState()?.drawPile[0] === card.id && physicalState()?.slippedCard == null) applyDrawSingle();
      else throw new Error("That is not the top card.");
    } catch (err) {
      notePhysical(err);
      return false;
    }
    const placed = physicalState()?.table.single?.cardId;
    const real = deckRef.current.find((item) => item.id === placed) ?? card;
    const orientation: Orientation = physicalState()?.orientations[String(real.id)] === 180 ? "reversed" : "upright";
    const asked = questionRef.current.trim();
    showPile();
    setZoomOpen(false);
    riseOnDraw.current = true;
    setDrawn({
      card: real,
      orientation,
      pulledAt: new Date().toISOString(),
      question: asked,
      reading: null,
    });
    setPhase("drawn");
    setFlipped(true);
    return true;
  };

  const draw = () => {
    if (handlingBlocked() || phase === "shuffling" || phase === "cutting" || phase === "drawn" || slip) return;
    const card = orderRef.current[0];
    if (!card || physicalState()?.drawPile[0] !== card.id) return;
    reveal(card);
  };

  const commitPutBack = () => {
    returning.current = false;
    if (returnTimer.current != null) {
      window.clearTimeout(returnTimer.current);
      returnTimer.current = null;
    }
    if (physicalState()?.mode === "single") {
      try {
        applyPutBack();
        showPile();
      } catch (err) {
        notePhysical(err);
        setLifted(true);
        return;
      }
    }
    setLifted(false);
    setDrawn(null);
    setFlipped(false);
    setPanel(null);
    setZoomOpen(false);
    setPhase(orderRef.current.length ? "ready" : "still");
  };

  const putBack = () => {
    if (returning.current) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !lifted) {
      commitPutBack();
      return;
    }
    returning.current = true;
    returnAt.current = performance.now();
    setLifted(false);
    returnTimer.current = window.setTimeout(() => {
      returnTimer.current = null;
      if (!returning.current) return;
      commitPutBack();
    }, 1400);
  };

  const returnWaiting = () => {
    if (handlingBlocked() || phase === "shuffling" || phase === "cutting" || slip) return;
    const pile = pileRef.current;
    const slab = tableBand.current;
    const deckNode = slab?.querySelector("[data-deck]");
    if (!pile || !slab || !deckNode) return;
    const expected = physicalState()?.waitingStack.at(-1);
    if (expected == null) return;
    try {
      applyReturnWaiting();
    } catch (err) {
      notePhysical(err);
      return;
    }
    const cardId = useSpreads.getState().restoreLatest();
    if (cardId !== expected) {
      pausePhysical("The side stack and the deck disagreed. Handling is paused so nothing is overwritten.");
      setPhysicalNote(physicalPause());
      setCanFresh(true);
      return;
    }
    handing.current = false;
    setHandoff(false);
    showPile();
    setOrigin(0);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const slabBox = slab.getBoundingClientRect();
    const from = pile.getBoundingClientRect();
    const to = deckNode.getBoundingClientRect();
    const id = returnSeq.current + 1;
    returnSeq.current = id;
    setReturns((current) => [
      ...current,
      {
        id,
        left: from.left + from.width / 2 - slabBox.left,
        top: from.top + from.height / 2 - slabBox.top,
        x: to.left + to.width / 2 - (from.left + from.width / 2),
        y: to.top + to.height * 0.46 - (from.top + from.height / 2),
      },
    ]);
  };

  const sized = cardFrame(cardTemplate ?? "tarot", cardWidth ?? 55, cardLength ?? 55);
  const facePx = cardFacePx(cardTemplate ?? "tarot", cardWidth ?? 55, cardLength ?? 55, deckScale, faceBox.w, faceBox.root);
  const scaleFactor = (0.96 * deckScale / 100).toFixed(4);
  const fitCap = slabBox.w > 80 && slabBox.h > 80
    ? Math.max(96, Math.min(slabBox.w - 96, (slabBox.h - 96) * (sized.aspect > 0 ? sized.aspect : 0.58)))
    : null;
  const rootPx = faceBox.root > 0 ? faceBox.root : 16;
  const framePx = fitCap != null ? Math.min(facePx, fitCap) : facePx;
  const drawnFacePx = Math.max(0, framePx - 1.8 * rootPx);
  const frame = {
    ...sized,
    aspect: sized.aspect,
    width: fitCap
      ? `min(calc((${sized.width}) * ${scaleFactor}), ${Math.round(fitCap)}px)`
      : `calc((${sized.width}) * ${scaleFactor})`,
  };
  const backStyle = {
    transform: `translate(${backX ?? 0}%, ${backY ?? 0}%) rotate(${backRotate ?? 0}deg) scale(${(backScale ?? 100) / 100})`,
  };
  const backSrc = cardBack || ((active?.name ?? "").trim().toLowerCase() === "velomere" ? "/card-back.jpg" : FRESH_DECK_BACK);
  const faceStyle = {
    width: `calc(${frame.width} - 1.8rem)`,
    ["--card-width" as string]: `calc(${frame.width} - 1.8rem)`,
    ["--card-aspect" as string]: String(frame.aspect),
    ["--radius-lg" as string]: `${cardRadius ?? 5}px`,
    aspectRatio: frame.aspect,
  };
  const drawnStyle = faceStyle;
  const revealedPose = favoritesOn && flipped && lifted && !!drawn;
  const sourceBox: PhysicalBox | null = revealedPose && drawn
    ? (() => {
        const home = homeOf(drawn.card);
        const look = home.id != null ? deckLooks[String(home.id)] : undefined;
        return {
          template: look?.cardTemplate ?? "tarot",
          width: look?.cardWidth ?? 100,
          length: look?.cardLength ?? 100,
        };
      })()
    : null;
  const sourceFrame = sourceBox ? cardFrame(sourceBox.template, sourceBox.width, sourceBox.length) : null;
  const shownStyle = sourceFrame
    ? {
        ...faceStyle,
        width: `calc(${sourceFrame.width} - 1.8rem)`,
        ["--card-width" as string]: `calc(${sourceFrame.width} - 1.8rem)`,
        ["--card-aspect" as string]: String(sourceFrame.aspect),
        aspectRatio: sourceFrame.aspect,
      }
    : drawnStyle;
  const shownAspect = sourceFrame?.aspect ?? frame.aspect;

  useLayoutEffect(() => {
    const node = flyRef.current;
    const slab = tableBand.current;
    const pile = pileRef.current;
    if (!flight || !node || !slab || !pile) return;
    const slabBox = slab.getBoundingClientRect();
    const to = pile.getBoundingClientRect();
    const deck = slab.querySelector("[data-deck]")?.getBoundingClientRect();
    const from = deck && deck.width > 8 ? deck : slabBox;
    const x = to.left + to.width / 2 - (from.left + from.width / 2);
    const y = to.top + to.height / 2 - (from.top + from.height / 2);
    node.style.left = `${from.left + from.width / 2 - slabBox.left}px`;
    node.style.top = `${from.top + from.height / 2 - slabBox.top}px`;
    node.style.setProperty("--fly-x", `${x}px`);
    node.style.setProperty("--fly-y", `${y}px`);
    node.classList.remove("is-flying");
    void node.offsetWidth;
    node.classList.add("is-flying");
  }, [flight]);

  const selectedSpread = useSpreads((s) => s.effective(s.activeSpreadId));
  const spreadId = useSpreads((s) => s.activeSpreadId);
  const session = useSpreads((s) => s.session);
  const recordedSpread = useSyncExternalStore(subscribePhysical, physicalSpread, physicalSpread);
  const displayed = displayedTableReading({
    session,
    selectedId: spreadId,
    selected: selectedSpread,
    recorded: recordedSpread,
  });
  const spreadLive = displayed.session;
  const spreadSize = displayed.spread?.positions.length ?? 1;
  const spreadLaid = tableLaysReading(displayed);
  const readingActions = useSpreadReadingActions(spreadLaid && spreadLive ? spreadLive : null);
  useLayoutEffect(() => {
    if (!drawn || spreadLaid) {
      setLifted(false);
      return;
    }
    if (returning.current) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!riseOnDraw.current || reduce) {
      setLifted(true);
      return;
    }
    setLifted(false);
    const id = requestAnimationFrame(() => {
      if (returning.current) return;
      riseOnDraw.current = false;
      setLifted(true);
    });
    return () => cancelAnimationFrame(id);
  }, [drawn?.card.id, drawn?.pulledAt, spreadLaid]);
  useEffect(() => {
    if (!drawn || spreadLaid || panel !== null) return;
    const html = document.documentElement;
    const body = document.body;
    const previous = { html: html.style.overflow, body: body.style.overflow };
    const x = window.scrollX;
    const y = window.scrollY;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    const pin = () => {
      if (window.scrollX !== x || window.scrollY !== y) window.scrollTo(x, y);
    };
    pin();
    window.addEventListener("scroll", pin);
    return () => {
      window.removeEventListener("scroll", pin);
      html.style.overflow = previous.html;
      body.style.overflow = previous.body;
    };
  }, [drawn, spreadLaid, panel]);
  useEffect(() => () => {
    if (returnTimer.current != null) window.clearTimeout(returnTimer.current);
  }, []);
  const [shareTable, setShareTable] = useState(false);
  useEffect(() => {
    const sync = () => setShareTable(readingContextEnabled(user?.id ?? null));
    sync();
    window.addEventListener("solace-reading-context", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("solace-reading-context", sync);
      window.removeEventListener("storage", sync);
    };
  }, [user?.id]);
  useEffect(() => {
    const shareLifted = () => {
      if (!drawn || !flipped) return;
      const share = liftedShare(drawn, shareDeck(drawn.card));
      if (flipCardMoved(useSolace.getState().shared?.source, share.source)) {
        useSolace.getState().followShared(share);
      }
    };
    if (!shareTable) {
      clearFaceUpReading();
      if (shouldAutoFollowLiftedCard(shareTable, spreadLaid)) shareLifted();
      return;
    }
    const faces: SpreadFace[] = [];
    if (spreadLaid && spreadLive) {
      const view = project(spreadLive, spreadSize);
      let sequence = 0;
      for (const item of view.positions) {
        if (item.visual !== "revealed_face_up" || !item.revealed) continue;
        sequence += 1;
        const angle = item.revealed.physicalAngle;
        const orientation = angle === 180 ? "reversed" : angle === 0 ? "upright" : angle === 90 || angle === 270 ? "sideways" : "unknown";
        const meaning = canonCardText(orientation === "upright" ? item.revealed.upright : orientation === "reversed" ? item.revealed.reversed : "");
        faces.push({
          position: item.position.name,
          cardKey: `${item.revealed.deckId}:${item.revealed.cardId}`,
          deckKey: String(item.revealed.deckId),
          deckName: item.revealed.deckName,
          name: item.revealed.cardName,
          orientation,
          revealSequence: sequence,
          ...(item.revealed.suit ? { suit: item.revealed.suit } : {}),
          ...(item.revealed.keywords ? { keywords: item.revealed.keywords } : {}),
          ...(meaning ? { meaning } : {}),
        });
      }
      publishFaceUpReading({ spread: spreadLive.spread.name, question, faces, readingId: spreadLive.id });
      return;
    }
    const shown = liftedSingleFace({
      positionName: displayed.spread?.positions[0]?.name || "The card",
      deckKey: String(homeOf(drawn?.card ?? null).id ?? active?.id ?? activeDeckId ?? ""),
      card: drawn
        ? {
            id: drawn.card.id,
            name: drawn.card.name,
            suit: suitLabel(drawn.card.suit),
            keywords: drawn.card.keywords,
            upright: drawn.card.upright,
            reversed: drawn.card.reversed,
          }
        : null,
      orientation: drawn?.orientation === "reversed" ? "reversed" : "upright",
      visible: !!(drawn && flipped),
    });
    if (shown && drawn) {
      publishFaceUpReading({
        spread: displayed.spread?.name || "One card",
        question: drawn.question,
        faces: [shown],
        readingId: `single-${drawn.pulledAt}`,
      });
      if (shouldAutoFollowLiftedCard(shareTable, false)) shareLifted();
      return;
    }
    publishFaceUpReading({ spread: "Reading", faces: [], readingId: spreadLive?.id ?? "table" });
  }, [shareTable, spreadLaid, spreadLive, spreadSize, drawn, flipped, question, active?.id, active?.name, activeDeckId, displayed.spread]);
  useEffect(() => () => {
    clearFaceUpReading();
    clearReference();
  }, []);
  const waitingCount = spreadLive?.assignments.filter((item) => item.location === "waiting_stack").length ?? 0;
  const waitingShown = Math.max(0, waitingCount - (flight > 0 ? 1 : 0));
  const tableCards = spreadLaid && spreadLive
    ? spreadLive.assignments.filter((item) => item.location === "table").length
    : drawn ? 1 : 0;
  const spreadChoices = useMemo(() => {
    const { standard, mine } = useSpreads.getState().list();
    return [...standard, ...mine];
  }, [spreadOverlays, spreadCustom, spreadStandardOrder, spreadCustomOrder]);
  const tableIsFresh = !slip && !drawn && !flipped && phase !== "drawn" && phase !== "shuffling" && phase !== "cutting" && (!spreadLive || (spreadLive.drawnCount === 0 && spreadLive.status === "collecting"));
  const clearTable = () => {
    if (physicalPause()) {
      setPhysicalNote(physicalPause());
      setCanFresh(true);
      toast(physicalPause() ?? "Handling is paused.");
      return;
    }
    try {
      const before = physicalState();
      const cardsWereOut = !!drawn || !!slip || !!(before && (
        before.mode !== "ready"
        || before.slippedCard != null
        || before.waitingStack.length > 0
        || before.drawHistory.length > 0
        || Object.keys(before.table).length > 0
      ));
      setPhysicalReading(null);
      if (before) {
        const next = applyGather();
        showPile(next?.drawPile);
      }
      if (!deckHistory) {
        try {
          const live = physicalState();
          if (live) {
            const ordered = catalogPileOrder(deckRef.current, live.drawPile);
            showPile(applyCatalogOrder(ordered).drawPile);
          }
        } catch (err) {
          toast(err instanceof Error ? err.message : "The deck could not be sorted into its card order.");
        }
      }
      useSpreads.getState().discard();
      setDrawn(null);
      setFlipped(false);
      setPanel(null);
      setZoomOpen(false);
      clearReference();
      setHandoff(false);
      handing.current = false;
      setFlight(0);
      setSlip(null);
      setOrigin(0);
      setPhase(orderRef.current.length ? "ready" : "still");
      if (cardsWereOut) beginCountedShuffle(1, "table_wash");
    } catch (err) {
      notePhysical(err);
    }
  };
  const applySpread = (id: string) => {
    if (physicalPause()) {
      toast(physicalPause() ?? "Handling is paused.");
      setPendingSpread(null);
      return;
    }
    try {
      setPhysicalReading(null);
      if (physicalState()) {
        const next = applyGather();
        showPile(next?.drawPile);
      }
    } catch (err) {
      notePhysical(err);
      return;
    }
    useSpreads.getState().discard();
    useSpreads.getState().setActive(id);
    const deckId = active?.id ?? activeDeckId;
    const journal = useJournal.getState();
    const prev = deckId != null ? journal.deckLooks[String(deckId)] : undefined;
    if (deckId != null && prev && active?.catalogSlug && libraryBySlug(active.catalogSlug) && prev.defaultSpreadId !== id) {
      journal.saveDeckLook(deckId, { ...prev, defaultSpreadId: id });
    }
    setDrawn(null);
    setFlipped(false);
    setPanel(null);
    setZoomOpen(false);
    setHandoff(false);
    handing.current = false;
    setFlight(0);
    setSlip(null);
    setOrigin(0);
    setPhase(orderRef.current.length ? "ready" : "still");
    setPendingSpread(null);
  };
  const chooseSpread = (id: string) => {
    if (id === spreadId) return;
    if (!tableIsFresh) {
      setPendingSpread(id);
      return;
    }
    applySpread(id);
  };

  const revealLine = useRef("");
  useEffect(() => {
    if (drawn && flipped) {
      const facing = drawn.orientation === "reversed" ? "Reversed" : "Upright";
      const text = `${drawn.card.name}, ${facing}.`;
      revealLine.current = text;
      setMotionStatus(text);
      return;
    }
    if (!drawn && revealLine.current) {
      const previous = revealLine.current;
      revealLine.current = "";
      setMotionStatus((status) => (status === previous ? "" : status));
    }
  }, [drawn, flipped]);

  const pinchArmed = useRef(false);
  const armPinch = useRef<(() => void) | null>(null);
  useEffect(() => {
    const node = tableBand.current;
    if (!node) return;
    const blockTouch = (event: TouchEvent) => {
      if (pointers.current.size < 2) return;
      if (event.cancelable) event.preventDefault();
    };
    const disarm = () => {
      if (!pinchArmed.current) return;
      node.removeEventListener("touchmove", blockTouch);
      pinchArmed.current = false;
    };
    const arm = () => {
      if (pinchArmed.current) return;
      node.addEventListener("touchmove", blockTouch, { passive: false });
      pinchArmed.current = true;
    };
    armPinch.current = arm;
    const release = (event: PointerEvent) => {
      const id = event.pointerId;
      pointers.current.delete(id);
      if (viewDrag.current?.id === id) viewDrag.current = null;
      if (pointers.current.size < 2) {
        pinch.current = null;
        disarm();
      }
      const stage = stageRef.current;
      if (stage?.hasPointerCapture(id)) stage.releasePointerCapture(id);
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.05 : 0.95;
      setTableView((view) => clampCamera(view.x, view.y, view.scale * factor, slabBoxRef.current));
    };
    node.addEventListener("wheel", onWheel, { passive: false });
    window.addEventListener("pointerup", release);
    window.addEventListener("pointercancel", release);
    return () => {
      armPinch.current = null;
      node.removeEventListener("wheel", onWheel);
      disarm();
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", release);
    };
  }, []);

  useEffect(() => {
    const reason = question.trim();
    setDrawn((current) => (current && current.question !== reason ? { ...current, question: reason } : current));
    const live = useSpreads.getState().session;
    if (live && reason && live.pullReason !== reason) useSpreads.getState().remember(reason);
  }, [question]);

  useEffect(() => {
    const settled = spreadLaid || phase === "drawn";
    if (settled && !viewFramed.current) {
      viewDrag.current = null;
      pinch.current = null;
      setTableView({ x: 0, y: 0, scale: 1 });
    }
    viewFramed.current = settled;
  }, [spreadLaid, phase]);

  useEffect(() => {
    if (!spreadLive) {
      handing.current = false;
      setHandoff(false);
      return;
    }
    if (spreadLive.status !== "collected" || handing.current) return;
    if (physicalPause() || physicalLoading() || !physicalState()) return;
    handing.current = true;
    const reason = question.trim();
    if (reason) useSpreads.getState().remember(reason);
    setHandoff(true);
    const id = spreadLive.id;
    window.setTimeout(() => {
      const live = useSpreads.getState().session;
      if (!live || live.id !== id || live.status !== "collected") return;
      try {
        if (physicalState()?.mode === "collecting") applyStage();
        else if (physicalState()?.mode !== "revealing" && physicalState()?.mode !== "complete") {
          throw new Error("The deck is not ready to lay out this spread.");
        }
        useSpreads.getState().stage(`stage-${id}`);
      } catch (err) {
        const livePhysical = physicalState();
        if (livePhysical) healOpenSpread(livePhysical, deckRef.current, active?.name ?? "Deck");
        toast(err instanceof Error ? err.message : "The spread could not be laid out.");
      }
    }, 860);
  }, [spreadLive, question]);

  const meaningPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (panel !== "meaning" || event.button !== 0) return;
    const line = meaningBodyRef.current?.getBoundingClientRect().top;
    if (line != null && event.clientY >= line - 2) return;
    if (sheetLeave.current != null) window.clearTimeout(sheetLeave.current);
    sheetDrag.current = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      lastY: event.clientY,
      lastT: event.timeStamp,
      vy: 0,
      active: false,
    };
  };
  const meaningPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = sheetDrag.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    const dt = event.timeStamp - drag.lastT;
    if (dt > 0) drag.vy = (event.clientY - drag.lastY) / dt;
    drag.lastY = event.clientY;
    drag.lastT = event.timeStamp;
    if (!drag.active) {
      if (dy < 12) {
        if (dy < -10 || Math.abs(dx) > 16) sheetDrag.current = null;
        return;
      }
      drag.active = true;
      sheetSuppress.current = true;
      setSheetMotion("drag");
      try {
        event.currentTarget.setPointerCapture(event.pointerId);
      } catch {
        /* The gesture can finish without capture. */
      }
    }
    setSheetY(Math.max(0, dy));
  };
  const meaningPointerEnd = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = sheetDrag.current;
    if (!drag || drag.id !== event.pointerId) return;
    sheetDrag.current = null;
    if (!drag.active) return;
    const travel = Math.max(0, event.clientY - drag.y);
    const height = event.currentTarget.offsetHeight || window.innerHeight;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (travel > Math.min(150, height * 0.22) || drag.vy > 0.55) {
      if (reduced) {
        closeMeaningSheet();
        return;
      }
      setSheetMotion("leave");
      setSheetY(height + 48);
      sheetLeave.current = window.setTimeout(() => closeMeaningSheet(), 280);
      return;
    }
    setSheetMotion("settle");
    setSheetY(0);
  };

  return (
    <AppShell>
      <div className="table-fit fixed inset-x-0 bottom-0 z-20 mx-auto flex w-full max-w-3xl flex-col overflow-hidden px-4 pt-2">
        <div
          ref={tableBand}
          role="group"
          aria-label={zoneCue("table", tableCards).name}
          className={cn("marble-slab relative order-3 min-h-0 flex-1", (handoff || spreadLaid) && "is-opening")}
          style={{
            ...(phase === "cutting" || phase === "shuffling" || cutPreview != null || phase === "drawn" ? { overflow: "visible" } : null),
          }}
        >
          <img
            src={room.table}
            alt=""
            draggable={false}
            className="table-photo pointer-events-none absolute inset-0 z-0 h-full w-full object-cover"
            style={{
              filter: `blur(${lifted && drawn && !spreadLaid ? "2.4px" : "0px"})`,
            }}
          />
          <div className="table-overhead pointer-events-none absolute inset-0 z-[1]" aria-hidden />
          <TableDrawer
            tableSrc={room.table}
            journalLabel={readingActions?.journalLabel ?? null}
            onJournal={readingActions?.onJournal ?? (() => {})}
            showChat={readingActions?.showChat ?? false}
            onChat={readingActions?.onChat ?? (() => {})}
            spreadId={spreadId}
            spreads={spreadChoices}
            onSpread={(id) => {
              const chosen = spreadChoices.find((item) => item.id === id);
              if (chosen?.categoryId === "my-spreads" && id !== spreadId) {
                setPreviewSpread(id);
                return;
              }
              chooseSpread(id);
            }}
            onReason={() => setReasonOpen(true)}
            soft={Boolean(drawn && lifted && !spreadLaid)}
          />
          <TableFootDrawer
            tableSrc={room.table}
            showOverlay={spreadSize > 1}
            overlayOn={spreadGuides}
            onOverlay={() => setSpreadGuides((on) => !on)}
            onGather={clearTable}
            soft={Boolean(drawn && lifted && !spreadLaid)}
          />
          <p className="sr-only" role="status" aria-live="polite">{motionStatus}</p>
          <div
            className="table-vignette pointer-events-none absolute inset-0 z-10"
            style={{
              background: `radial-gradient(ellipse at center, transparent 46%, rgb(var(--lamp-cast) / ${table.vignette / 180}))`,
            }}
          />
          <div
            ref={stageRef}
            className="table-stage absolute inset-0 z-20"
            style={{
              transform: `translate(${tableView.x}px, ${tableView.y}px) scale(${tableView.scale})`,
              transformOrigin: "center center",
              touchAction: "pan-y",
            }}
            onPointerDown={(event) => {
              if (event.button !== 0 || !emptySurface(event.target)) return;
              pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
              const owner = emptyTableGesture(event.pointerType, pointers.current.size);
              const node = event.currentTarget;
              if (owner === "scroll") return;
              if (owner === "pan") {
                const view = tableViewRef.current;
                viewDrag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, ox: view.x, oy: view.y };
                try {
                  node.setPointerCapture(event.pointerId);
                } catch {
                  /* The pointer can end before capture. */
                }
                return;
              }
              viewDrag.current = null;
              armPinch.current?.();
              const pts = [...pointers.current.values()];
              const a = pts[0];
              const b = pts[1];
              if (a && b && !pinch.current) {
                pinch.current = {
                  distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
                  scale: tableViewRef.current.scale,
                  midX: (a.x + b.x) / 2,
                  midY: (a.y + b.y) / 2,
                  ox: tableViewRef.current.x,
                  oy: tableViewRef.current.y,
                };
              }
              for (const id of pointers.current.keys()) {
                try {
                  node.setPointerCapture(id);
                } catch {
                  /* A pointer that already ended cannot be captured. */
                }
              }
            }}
            onPointerMove={(event) => {
              const point = pointers.current.get(event.pointerId);
              if (point) {
                point.x = event.clientX;
                point.y = event.clientY;
              }
              if (pinch.current && pointers.current.size >= 2) {
                const pts = [...pointers.current.values()];
                const a = pts[0];
                const b = pts[1];
                if (!a || !b) return;
                const distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
                const scale = pinch.current.scale * (distance / pinch.current.distance);
                const midX = (a.x + b.x) / 2;
                const midY = (a.y + b.y) / 2;
                const next = clampCamera(
                  pinch.current.ox + (midX - pinch.current.midX),
                  pinch.current.oy + (midY - pinch.current.midY),
                  scale,
                  slabBoxRef.current,
                );
                setTableView((view) => (view.x === next.x && view.y === next.y && view.scale === next.scale ? view : next));
                return;
              }
              const drag = viewDrag.current;
              if (!drag || drag.id !== event.pointerId || event.pointerType === "touch") return;
              const next = clampCamera(
                drag.ox + event.clientX - drag.x,
                drag.oy + event.clientY - drag.y,
                tableViewRef.current.scale,
                slabBoxRef.current,
              );
              setTableView((view) => (view.x === next.x && view.y === next.y && view.scale === next.scale ? view : next));
            }}
            onPointerUp={(event) => {
              pointers.current.delete(event.pointerId);
              if (pointers.current.size < 2) pinch.current = null;
              if (viewDrag.current?.id === event.pointerId) viewDrag.current = null;
              if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
            }}
            onPointerCancel={(event) => {
              pointers.current.delete(event.pointerId);
              if (pointers.current.size < 2) pinch.current = null;
              if (viewDrag.current?.id === event.pointerId) viewDrag.current = null;
              if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
            }}
          >
          {spreadLaid && spreadLive ? (
            <SpreadLay
              session={spreadLive}
              backSrc={backSrc}
              backStyle={backStyle}
              shape={{ width: frame.width, aspect: frame.aspect, radius: cardRadius ?? 5, px: facePx }}
              mixed={favoritesOn ? favoriteSpreadPlan(deck, deckLooks, deckScale, faceBox.w, faceBox.root) : null}
              artFor={(cardId) => savedArtFrame(deck.find((card) => card.id === cardId))}
              guides={spreadGuides}
            />
          ) : null}
          <DeckRest laid={spreadLaid}>
          {spreadLaid ? null : isError ? (
            <div className="text-center">
              <p className="text-sm text-muted">The deck could not be opened.</p>
              <Button className="mt-4" variant="secondary" onClick={() => refetch()}>
                Try again
              </Button>
            </div>
          ) : !isLoading && deck.length === 0 ? (
            <div className="max-w-sm text-center">
              <p className="font-display text-2xl">{favoritesOn ? "Favorites is empty" : "An empty table"}</p>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                {favoritesOn
                  ? favoriteQuery.refs.length
                    ? "Some saved cards are still listed, but none can be drawn until their decks are available again."
                    : "Open a card and tap the star beside Close. Nothing is drawn from an empty Favorites deck."
                  : "Add the cards of your deck, then come back to draw."}
              </p>
              <Button asChild className="mt-5">
                <Link to={favoritesOn ? "/deck/favorites" : "/deck"}>{favoritesOn ? "Open Favorites" : "Open decks"}</Link>
              </Button>
            </div>
          ) : physicalNote && order.length === 0 && !drawn ? (
            <div className="max-w-sm px-6 text-center">
              <p className="text-sm text-muted">{physicalNote}</p>
              {canFresh ? (
                <Button type="button" className="mt-4" variant="secondary" onClick={beginFresh}>
                  Start a fresh recorded order
                </Button>
              ) : null}
            </div>
          ) : (
            <>
            <DeckStack
              phase={phase}
              preview={cutPreview}
              beat={cutBeat}
              motion={cutMotion}
              count={order.length}
              origin={origin}
              edge={edge ?? 100}
              edgeColor={edgeColor ?? 0}
              edgeSat={edgeSat ?? 0}
              edgeLight={edgeLight ?? 26}
              thickness={cardThickness ?? 75}
              radius={cardRadius ?? 5}
              frame={frame}
              scale={deckScale}
              approach
              soft={Boolean(drawn && lifted && !spreadLaid)}
              backSrc={backSrc}
              backStyle={backStyle}
              hand={hand}
              shuffleStyle={animationChoice}
              cutStyle={cutChoice}
              playback={playback}
              onPlaybackDone={finishScene}
              onPreview={previewCut}
              onCut={cut}
              onTap={draw}
              successor={() => document.querySelector<HTMLElement>("[data-return-card]")
                ?? document.querySelector<HTMLElement>('[data-spread-order="1"]')}
              departing={handoff}
            />
            {drawn ? (
              <HeldCard
                lifted={lifted}
                spin={inspection.spin}
                behind={panel !== null}
                caption={
                  <>
                    <div className="card-held-panel">
                      <p className="text-[0.62rem] leading-none tracking-[0.16em] uppercase">
                        {drawn.orientation === "reversed" ? "Reversed" : "Upright"} · {suitLabel(drawn.card.suit)}
                      </p>
                      <p className="mt-1 font-display text-xl leading-tight break-words">{drawn.card.name}</p>
                      {drawn.card.keywords ? <p className="mt-0.5 text-sm leading-snug">{drawn.card.keywords}</p> : null}
                      <button
                        type="button"
                        className="mt-1 text-sm underline decoration-white/40 underline-offset-4"
                        onClick={() => {
                          setDescOpen(true);
                          setPanel("meaning");
                        }}
                      >
                        View current description
                      </button>
                    </div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        className="card-held-panel flex items-center justify-center gap-1.5 text-sm"
                        onClick={() => setPanel("journal")}
                      >
                        <PenLine className="size-4 shrink-0" />
                        Add Journal Entry
                      </button>
                      <button
                        type="button"
                        className="card-held-panel text-sm"
                        onClick={() =>
                          void navigate({
                            to: "/journal",
                            search: {
                              ...(homeOf(drawn.card).id && (homeOf(drawn.card).id as number) > 0 ? { deck: homeOf(drawn.card).id as number } : {}),
                              ...(drawn.card.id > 0 ? { card: drawn.card.id } : {}),
                            },
                          })
                        }
                      >
                        Past entries
                      </button>
                    </div>
                  </>
                }
                onLanded={() => {
                  if (!returning.current) return;
                  if (performance.now() - returnAt.current < 680) return;
                  if (returnTimer.current != null) window.clearTimeout(returnTimer.current);
                  returnTimer.current = null;
                  commitPutBack();
                }}
              >
                  <DrawnFace
                    label="Return this card to the deck"
                    onReturn={putBack}
                    onHold={() => setZoomOpen(true)}
                  >
                    <CardInspection
                      enabled={flipped}
                      quiet={!lifted}
                      inspection={inspection}
                      backSrc={backSrc}
                      backStyle={backStyle}
                      radius={cardRadius ?? 5}
                      facePx={drawnFacePx}
                      edge={edge ?? 100}
                      edgeColor={edgeColor ?? 0}
                      edgeSat={edgeSat ?? 0}
                      edgeLight={edgeLight ?? 26}
                    >
                      <PhysicalCard
                        art
                        className={cn("table-lit", favoritesOn && "favorites-morph")}
                        flipped={flipped}
                        card={drawn.card}
                        orientation={drawn.orientation}
                        style={shownStyle}
                        frame={{
                          ...savedArtFrame(drawn.card),
                          radius: cardRadius ?? 5,
                        }}
                        fitAspect={shownAspect}
                        backSrc={backSrc}
                        backStyle={backStyle}
                      />
                    </CardInspection>
                  </DrawnFace>
                </HeldCard>
            ) : null}
            {slip && typeof document !== "undefined"
              ? createPortal(
                  <button
                    type="button"
                    className={`card-slip${slip.landed ? " is-landed" : ""}`}
                    style={{
                      ["--slip-left" as string]: `${slip.left}px`,
                      ["--slip-top" as string]: `${slip.top}px`,
                      ["--slip-x" as string]: `${slip.x}px`,
                      ["--slip-y" as string]: `${slip.y}px`,
                      ["--slip-rot" as string]: `${slip.rot}deg`,
                      ["--slip-spin" as string]: `${slip.spin}deg`,
                      ["--slip-width" as string]: `${slip.width}px`,
                      aspectRatio: frame.aspect,
                      borderRadius: Math.max(1, (cardRadius ?? 5) * 0.46),
                    }}
                    aria-label="A card slipped out of the shuffle. Tap it to draw it."
                    onAnimationEnd={() => setSlip((current) => (current ? { ...current, landed: true } : current))}
                    onClick={() => {
                      if (!slip.landed) return;
                      const card = slip.card;
                      if (reveal(card)) setSlip(null);
                    }}
                  >
                    <img src={backSrc} alt="" draggable={false} className="h-full w-full rounded-[inherit] object-cover" />
                  </button>,
                  document.body,
                )
              : null}
            </>
          )}
          </DeckRest>
          </div>
          {spreadSize > 1 && !spreadLaid ? (
            <button
              type="button"
              ref={pileRef}
              className={cn("absolute bottom-3 z-30 disabled:pointer-events-none", hand === "left" ? "left-3" : "right-3")}
              style={{ width: `calc(${frame.width} * 0.4)`, visibility: waitingShown > 0 ? "visible" : "hidden" }}
              aria-label={waitingShown > 0 ? `${zoneCue("waiting-stack", waitingShown).name} Return the latest card to the deck.` : "Return the latest card to the deck"}
              disabled={waitingCount < 1 || phase === "shuffling" || phase === "cutting" || !!slip}
              onClick={returnWaiting}
              onBlur={(event) => {
                const node = event.currentTarget;
                handoffFocus(node, () => document.querySelector<HTMLElement>('[data-spread-order="1"]')
                  ?? document.querySelector<HTMLElement>(".deck-side:not(:disabled)"));
              }}
            >
              <div className="relative" style={{ aspectRatio: frame.aspect }}>
                {waitingSheets(waitingShown).map((sheet) => (
                  <div
                    key={sheet.index}
                    className="absolute inset-0 overflow-hidden shadow-card"
                    style={{
                      borderRadius: `${Math.max(1, (cardRadius ?? 5) * 0.46)}px`,
                      transform: `translate(${sheet.offset * (hand === "left" ? -1.2 : 1.2)}px, ${sheet.offset * 1.6}px)`,
                      zIndex: sheet.zIndex,
                    }}
                  >
                    <img src={backSrc} alt="" draggable={false} className="h-full w-full object-cover" style={backStyle} />
                  </div>
                ))}
              </div>
            </button>
          ) : null}
          {flight > 0 && spreadSize > 1 && !spreadLaid ? (
            <div
              key={flight}
              ref={flyRef}
              className="pile-flight overflow-hidden shadow-card"
              style={{ width: frame.width, aspectRatio: frame.aspect, borderRadius: `${cardRadius ?? 5}px` }}
              onAnimationEnd={() => setFlight(0)}
            >
              <img src={backSrc} alt="" draggable={false} className="h-full w-full object-cover" style={backStyle} />
            </div>
          ) : null}
          {returns.map((item) => (
            <div
              key={item.id}
              className="pile-return overflow-hidden shadow-card"
              style={{
                width: frame.width,
                aspectRatio: frame.aspect,
                borderRadius: `${cardRadius ?? 5}px`,
                ["--return-left" as string]: `${item.left}px`,
                ["--return-top" as string]: `${item.top}px`,
                ["--return-x" as string]: `${item.x}px`,
                ["--return-y" as string]: `${item.y}px`,
              }}
              onAnimationEnd={() => setReturns((current) => current.filter((flightItem) => flightItem.id !== item.id))}
            >
              <img src={backSrc} alt="" draggable={false} className="h-full w-full object-cover" style={backStyle} />
            </div>
          ))}
        </div>

        {!(spreadLaid && spreadLive) ? (
          <div className={cn("table-chrome order-1 mb-2 flex w-full flex-col items-center gap-2", lifted && drawn && !spreadLaid && "is-soft")}>
            {spreadSize > 1 ? (
              <p className="sr-only">
                {spreadLive?.drawnCount ?? 0} of {spreadSize} cards drawn for {spreadLive?.spread.name ?? spreadChoices.find((item) => item.id === spreadId)?.name ?? "this spread"}
              </p>
            ) : null}
            <div
              ref={thicknessTrack}
              role="slider"
              aria-label="Hold to Shuffle. Drag to scroll the page. Touch location selects packet size. Release to stop."
              aria-orientation="horizontal"
              aria-valuemin={0}
              aria-valuemax={1}
              aria-valuenow={Number(packetThickness.toFixed(2))}
              aria-valuetext={held ? "Holding. Packet size is locked." : packetThickness < 0.42 ? "Thin packets" : packetThickness > 0.58 ? "Thick packets" : "Neutral packets"}
              aria-disabled={order.length < 2 || !!slip || !!physicalNote || phase === "cutting" || undefined}
              tabIndex={order.length < 2 || !!slip || !!physicalNote || phase === "cutting" ? -1 : 0}
              data-packet-thickness={packetThickness.toFixed(3)}
              data-holding={held ? "true" : "false"}
              data-thickness-locked={held ? "true" : "false"}
              className={cn(
                "relative w-full touch-pan-y rounded-2xl border border-border bg-raised select-none outline-none focus-visible:ring-2 focus-visible:ring-accent/50",
                held && "touch-none",
                (order.length < 2 || !!slip || !!physicalNote || phase === "cutting") && "pointer-events-none opacity-40",
              )}
              onContextMenu={(event) => event.preventDefault()}
              onPointerDown={(event) => {
                if (event.button !== 0 || !event.isPrimary) return;
                if (activePointer.current != null || pendingHold.current) return;
                if (order.length < 2 || !!slip || !!physicalNote || phase === "cutting" || phase === "shuffling") return;
                const pointerId = event.pointerId;
                const x = event.clientX;
                const y = event.clientY;
                pendingHold.current = { pointerId, x, y };
                const trackNow = thicknessTrack.current;
                if (trackNow) {
                  const box = trackNow.getBoundingClientRect();
                  setAim(thicknessFromPointer(x, box.left, box.width, 0));
                }
                holdWait.current = window.setTimeout(() => {
                  const pending = pendingHold.current;
                  if (!pending || pending.pointerId !== pointerId) return;
                  pendingHold.current = null;
                  holdWait.current = null;
                  const track = thicknessTrack.current;
                  if (!track) return;
                  const previous = thicknessRef.current;
                  springToken.current += 1;
                  setThicknessReturn(false);
                  moveThickness(x);
                  beginHold();
                  if (!holding.current) {
                    thicknessRef.current = previous;
                    setPacketThickness(previous);
                    setAim(null);
                    return;
                  }
                  activePointer.current = pointerId;
                  thicknessDrag.current = true;
                  if (!scrollHold.current) {
                    scrollHold.current = {
                      html: document.documentElement.style.overflow,
                      body: document.body.style.overflow,
                    };
                    document.documentElement.style.overflow = "hidden";
                    document.body.style.overflow = "hidden";
                  }
                  track.style.touchAction = "none";
                  try {
                    track.setPointerCapture(pointerId);
                  } catch {
                    /* The pointer already ended. */
                  }
                }, HOLD_ARM_MS);
              }}
              onPointerMove={(event) => {
                const pending = pendingHold.current;
                if (pending && event.pointerId === pending.pointerId) {
                  const dx = event.clientX - pending.x;
                  const dy = event.clientY - pending.y;
                  if (Math.abs(dy) > 10 || Math.abs(dx) > 22) {
                    if (holdWait.current != null) window.clearTimeout(holdWait.current);
                    holdWait.current = null;
                    pendingHold.current = null;
                    setAim(null);
                  }
                  return;
                }
                if (activePointer.current != null && event.pointerId !== activePointer.current) return;
                if (holding.current) {
                  event.preventDefault();
                  return;
                }
                if (!thicknessDrag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
                event.preventDefault();
              }}
              onPointerUp={(event) => {
                const pending = pendingHold.current;
                if (pending && event.pointerId === pending.pointerId) {
                  if (holdWait.current != null) window.clearTimeout(holdWait.current);
                  holdWait.current = null;
                  pendingHold.current = null;
                  setAim(null);
                  return;
                }
                if (activePointer.current != null && event.pointerId !== activePointer.current) return;
                if (!thicknessDrag.current) return;
                parkThickness("release");
              }}
              onPointerCancel={(event) => {
                const pending = pendingHold.current;
                if (pending && event.pointerId === pending.pointerId) {
                  if (holdWait.current != null) window.clearTimeout(holdWait.current);
                  holdWait.current = null;
                  pendingHold.current = null;
                  setAim(null);
                  return;
                }
                if (activePointer.current != null && event.pointerId !== activePointer.current) return;
                if (!holding.current && !thicknessDrag.current) return;
                parkThickness("cancel");
                abandonPicture();
              }}
              onPointerLeave={(event) => {
                const pending = pendingHold.current;
                if (!pending || event.pointerId !== pending.pointerId) return;
                if (holdWait.current != null) window.clearTimeout(holdWait.current);
                holdWait.current = null;
                pendingHold.current = null;
                setAim(null);
              }}
              onLostPointerCapture={() => {
                if (holding.current) return;
                if (!thicknessDrag.current) return;
                parkThickness("lost-capture");
              }}
              onKeyDown={(event) => {
                if (event.key === " " || event.key === "Enter") {
                  event.preventDefault();
                  if (!event.repeat) beginHold();
                  return;
                }
                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                event.preventDefault();
                if (holding.current || thicknessDrag.current) return;
                setThicknessReturn(false);
                const next = sampleThickness(thicknessRef.current + (event.key === "ArrowLeft" ? -0.08 : 0.08));
                thicknessRef.current = next;
                setPacketThickness(next);
              }}
              onKeyUp={(event) => {
                if (event.key === " " || event.key === "Enter" || event.key === "Escape") {
                  event.preventDefault();
                  parkThickness("key");
                }
              }}
              onBlur={() => {
                if (!holding.current && !thicknessDrag.current) return;
                parkThickness("blur");
              }}
            >
              <div className="pointer-events-none flex items-center gap-1.5 px-3 py-2">
                <span className="flex min-w-0 flex-1 items-center justify-between">
                  {PACKET_GROUPS.slice(0, 3).map((groups, index) => (
                    <PacketGlyph key={groups.join("-")} groups={groups} active={aim != null && packetMarkIndex(aim) === index} />
                  ))}
                </span>
                <span className="relative grid shrink-0 place-items-center px-2">
                  <span className="invisible col-start-1 row-start-1 font-display text-sm leading-none font-medium tracking-wide">
                    Hold to Shuffle
                  </span>
                  <span
                    className={cn(
                      "col-start-1 row-start-1 text-center font-display text-sm leading-none font-medium tracking-wide",
                      held ? "text-accent" : "text-fg",
                    )}
                  >
                    {held ? "Shuffling" : "Hold to Shuffle"}
                  </span>
                </span>
                <span className="flex min-w-0 flex-1 items-center justify-between">
                  {PACKET_GROUPS.slice(3).map((groups, index) => (
                    <PacketGlyph key={groups.join("-")} groups={groups} active={aim != null && packetMarkIndex(aim) === index + 3} />
                  ))}
                </span>
              </div>
            </div>
            {physicalNote ? (
              <div className="grid w-full gap-2 text-center">
                <p className="text-xs text-subtle">{physicalNote}</p>
                {canFresh ? (
                  <Button type="button" variant="secondary" onClick={beginFresh}>
                    Start a fresh recorded order
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {meetWith ? (
          <div className="order-4">
            <p className="sr-only">Holding {meetWith.name}.</p>
            <button type="button" className="sr-only" onClick={() => setMeetWith(null)}>
              Forget {meetWith.name}
            </button>
          </div>
        ) : null}
      </div>

      <Dialog open={reasonOpen} onOpenChange={setReasonOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reason for pull</DialogTitle>
            <DialogDescription>What this reading is for. It stays with the journal entry.</DialogDescription>
          </DialogHeader>
          <label htmlFor="pull-reason" className="sr-only">Reason for pull</label>
          <textarea
            id="pull-reason"
            ref={reasonField}
            rows={4}
            value={question}
            maxLength={2000}
            placeholder="A feeling, a question, the reason for this pull."
            className="min-h-28 w-full resize-none rounded-xl border border-border bg-bg px-3 py-3 text-sm leading-6 text-fg placeholder:text-fg/30 focus:outline-none"
            onChange={(event) => setQuestion(event.target.value)}
          />
          {labels.length > 0 ? (
            <div className="flex flex-col gap-2">
              {labels.map((label) => {
                const on = pullLabels.includes(label.id);
                return (
                  <label key={label.id} className="flex items-center gap-2 text-sm text-fg">
                    <input
                      type="checkbox"
                      className="size-4 accent-fg"
                      checked={on}
                      onChange={() =>
                        setPullLabels((current) =>
                          on ? current.filter((id) => id !== label.id) : [...current, label.id],
                        )
                      }
                    />
                    <span className="size-2.5 rounded-full" style={{ backgroundColor: label.color }} />
                    {label.name}
                  </label>
                );
              })}
            </div>
          ) : null}
          <div className="flex justify-end">
            <Button type="button" onClick={() => setReasonOpen(false)}>Done</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={previewSpread != null} onOpenChange={(open) => { if (!open) setPreviewSpread(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Preview {spreadChoices.find((item) => item.id === previewSpread)?.name ?? "spread"}</DialogTitle>
          </DialogHeader>
          {(() => {
            const chosen = spreadChoices.find((item) => item.id === previewSpread);
            return chosen ? <SpreadPreviewBody spread={chosen} /> : null;
          })()}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" autoFocus onClick={() => setPreviewSpread(null)}>Close</Button>
            <Button type="button" onClick={() => {
              const id = previewSpread;
              setPreviewSpread(null);
              if (id) chooseSpread(id);
            }}>Use this spread</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={pendingSpread != null} onOpenChange={(open) => !open && setPendingSpread(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Change the spread?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted">The table is not at its start. Changing spreads clears the cards and begins again.</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setPendingSpread(null)}>Keep this table</Button>
            <Button type="button" onClick={() => pendingSpread && applySpread(pendingSpread)}>Clear and change</Button>
          </div>
        </DialogContent>
      </Dialog>
      <Sheet
        open={panel !== null}
        onOpenChange={(open) => {
          if (!open) closeMeaningSheet();
        }}
      >
        <SheetContent
          data-meaning-sheet={panel === "meaning" ? "" : undefined}
          style={
            panel === "meaning" && sheetMotion
              ? {
                  transform: `translate3d(0, ${sheetY}px, 0)`,
                  transition: sheetMotion === "drag" ? "none" : "transform 280ms cubic-bezier(0.22, 0.8, 0.24, 1)",
                }
              : undefined
          }
          onPointerDown={meaningPointerDown}
          onPointerMove={meaningPointerMove}
          onPointerUp={meaningPointerEnd}
          onPointerCancel={meaningPointerEnd}
          onClickCapture={(event) => {
            if (!sheetSuppress.current) return;
            event.preventDefault();
            event.stopPropagation();
            sheetSuppress.current = false;
          }}
        >
          {drawn && panel === "meaning" ? (
            <FavoriteStar
              className="top-2 right-14"
              deckId={homeOf(drawn.card).id ?? 0}
              cardId={drawn.card.id}
              catalogSlug={(drawn.card as ResolvedCard).catalogSlug ?? active?.catalogSlug ?? null}
              cardKey={cardKey(drawn.card.suit, drawn.card.rank)}
              name={drawn.card.name}
            />
          ) : null}
          {drawn && panel === "meaning" ? (
          <div className="stagger-in mt-2 flex min-h-0 w-full max-w-md flex-1 flex-col items-center text-center">
            <div className="w-full shrink-0 touch-none">
            <p className="text-xs tracking-[0.18em] text-muted uppercase">
              {drawn.orientation === "reversed" ? "Reversed" : "Upright"} ·{" "}
              {suitLabel(drawn.card.suit)}
            </p>
            <SheetTitle data-meaning-title="" className="mt-1 max-w-full px-4 text-3xl break-words">
              {drawn.card.name}
            </SheetTitle>
            {storyNumber(drawn.card.name) > 0 ? (
              <Link
                to="/guide"
                search={{ card: drawn.card.name }}
                className="mt-2 text-sm text-subtle underline decoration-border underline-offset-4"
              >
                Living Meanings
              </Link>
            ) : null}
            {drawn.card.keywords ? (
              <p className="mt-2 text-sm text-muted">{drawn.card.keywords}</p>
            ) : null}
            <p className="mt-3 text-xs text-subtle tabular-nums">
              Drawn {format(new Date(drawn.pulledAt), "MMM d, yyyy · h:mm a")}
            </p>
            <div className={cn("mt-4 w-full bg-surface text-left shadow-border", descOpen ? "rounded-t-xl" : "rounded-xl")}>
              <button
                type="button"
                className="flex w-full items-center justify-between gap-3 px-4 py-3"
                aria-expanded={descOpen}
                onClick={() => {
                  if (sheetSuppress.current) return;
                  setDescOpen((open) => !open);
                  setDescEdit(false);
                }}
              >
                <span className="flex items-center gap-2 text-sm">
                  <BookOpen className="size-4" />
                  View Current Description
                </span>
                <ChevronDown className={cn("size-4 text-muted transition-transform", descOpen && "rotate-180")} />
              </button>
            </div>
            </div>
            <div ref={meaningBodyRef} className="flex min-h-0 w-full flex-1 flex-col items-center overflow-y-auto overscroll-contain text-center">
              {descOpen ? (
                <div className="w-full rounded-b-xl border-t border-border bg-surface px-4 py-4 text-left shadow-border">
                  {descEdit ? (
                    <div className="flex flex-col gap-3">
                      <Label htmlFor="desc-upright">Upright</Label>
                      <Textarea id="desc-upright" value={descUpright} onChange={(event) => setDescUpright(event.target.value)} />
                      <Label htmlFor="desc-reversed">Reversed</Label>
                      <Textarea id="desc-reversed" value={descReversed} onChange={(event) => setDescReversed(event.target.value)} />
                      <Label htmlFor="desc-learn">Learn more</Label>
                      <Input
                        id="desc-learn"
                        value={descLearn}
                        placeholder="https://… or a YouTube link"
                        onChange={(event) => setDescLearn(event.target.value)}
                      />
                      <p className="text-xs text-subtle">A website or a YouTube video. A new line in a meaning is a break. Start a line with - for a bullet.</p>
                      <div className="flex gap-2">
                        <Button
                          type="button"
                          disabled={savingMeaning}
                          onClick={() => {
                            if (!drawn) return;
                            setSavingMeaning(true);
                            void updateCardMeaning({
                              data: { id: drawn.card.id, upright: descUpright, reversed: descReversed, learnUrl: descLearn },
                            })
                              .then((saved) => {
                                setDrawn({
                                  ...drawn,
                                  card: { ...drawn.card, upright: saved.upright, reversed: saved.reversed, learnUrl: saved.learnUrl },
                                });
                                setDescEdit(false);
                                void queryClient.invalidateQueries({ queryKey: ["cards"] });
                                toast("Description saved");
                              })
                              .catch((err: unknown) =>
                                toast(err instanceof Error ? err.message : "Could not save that description."),
                              )
                              .finally(() => setSavingMeaning(false));
                          }}
                        >
                          {savingMeaning ? "Saving…" : "Save"}
                        </Button>
                        <Button type="button" variant="ghost" onClick={() => setDescEdit(false)}>
                          Discard
                        </Button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      {(() => {
                        const shown = splitMeaning(
                          drawn.orientation === "reversed" ? drawn.card.reversed : drawn.card.upright,
                        );
                        return (
                          <>
                            <p className="text-xs tracking-[0.16em] text-subtle uppercase">{shown.label}</p>
                            {shown.kind === "unverified" ? <p className="mt-1 text-xs text-subtle">Provenance is not recorded.</p> : null}
                            <MeaningText
                              className="mt-2 text-sm leading-relaxed text-fg"
                              text={shown.canon || "No description written yet."}
                            />
                            {shown.proposal ? (
                              <>
                                <p className="mt-4 text-xs tracking-[0.16em] text-subtle uppercase">Generated text</p>
                                <MeaningText className="mt-2 text-sm leading-relaxed text-fg" text={shown.proposal} />
                                <p className="mt-2 text-xs text-subtle">
                                  Generated text is not a source.{shown.affinity ? ` Affinity ${shown.affinity}.` : ""} The card text above is unchanged.
                                </p>
                              </>
                            ) : null}
                            <SourceProvenanceNote
                              face="up"
                              ownerId={user?.id ?? null}
                              linkLabel="Learn more"
                              recorded={{
                                deckId: homeOf(drawn.card).id,
                                cardId: drawn.card.id,
                                role: drawn.orientation,
                                text: drawn.orientation === "reversed" ? drawn.card.reversed : drawn.card.upright,
                                url: drawn.card.learnUrl,
                              }}
                            />
                          </>
                        );
                      })()}
                      <Button
                        type="button"
                        variant="secondary"
                        className="mt-4"
                        onClick={() => {
                          setDescUpright(drawn.card.upright ?? "");
                          setDescReversed(drawn.card.reversed ?? "");
                          setDescLearn(drawn.card.learnUrl ?? "");
                          setDescEdit(true);
                        }}
                      >
                        Edit
                      </Button>
                    </div>
                  )}
                </div>
              ) : null}
            <div className="mt-2 grid w-full grid-cols-1 gap-2 sm:grid-cols-2">
              <Button variant="secondary" onClick={() => setPanel("journal")}>
                <PenLine />
                Add Journal Entry
              </Button>
              <Button
                variant="secondary"
                onClick={() =>
                  void navigate({
                    to: "/journal",
                    search: {
                      ...(homeOf(drawn.card).id && (homeOf(drawn.card).id as number) > 0 ? { deck: homeOf(drawn.card).id as number } : {}),
                      ...(drawn.card.id > 0 ? { card: drawn.card.id } : {}),
                    },
                  })
                }
              >
                Past entries
              </Button>
            </div>
            <ChatWithSolace className="mt-2" sitting={liftedShare(drawn, shareDeck(drawn.card))} />
            {storyNumber(drawn.card.name) > 0 && meetWith && meetWith.number !== storyNumber(drawn.card.name) ? (
              <DendriteEncounter embedded initialFirst={meetWith.number} initialSecond={storyNumber(drawn.card.name)} />
            ) : null}
            {storyNumber(drawn.card.name) > 0 ? (
              <Button
                variant="secondary"
                className="mt-3"
                onClick={() => {
                  setMeetWith({ number: storyNumber(drawn.card.name), name: drawn.card.name });
                  putBack();
                }}
              >
                Hold, then draw the card it meets
              </Button>
            ) : null}
            </div>
          </div>
          ) : null}
          {drawn && panel === "journal" ? (
            <JournalPanel
              card={drawn.card}
              orientation={drawn.orientation}
              pulledAt={drawn.pulledAt}
              question={question}
              labelIds={pullLabels}
              reading={drawn.reading}
              deckId={homeOf(drawn.card).id}
              deckName={homeOf(drawn.card).name ?? "Deck"}
              onKept={(reading) => setDrawn({ ...drawn, reading })}
            />
          ) : null}
        </SheetContent>
      </Sheet>
      {zoomOpen && drawn ? (
        <ArtZoom
          card={drawn.card}
          orientation={drawn.orientation}
          onClose={() => setZoomOpen(false)}
        />
      ) : null}
      <SolaceReferenceLayer />
    </AppShell>
  );
}

const SHUFFLE_INSET = 16;

function rawShuffleValue(track: HTMLElement, clientX: number) {
  const rect = track.getBoundingClientRect();
  const span = Math.max(1, rect.width - SHUFFLE_INSET * 2);
  const t = (clientX - rect.left - SHUFFLE_INSET) / span;
  return SHUFFLE_MIN + Math.min(1, Math.max(0, t)) * (SHUFFLE_MAX - SHUFFLE_MIN);
}

export function ShuffleSlider({
  value,
  disabled,
  locked,
  onToggleLock,
  onChange,
  onCommit,
}: {
  value: number;
  disabled?: boolean;
  locked?: boolean;
  onToggleLock: () => void;
  onChange: (count: number) => void;
  onCommit: (count: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef(value);
  const drag = useRef<{ lastRaw: number; lastTime: number; velocity: number } | null>(null);
  valueRef.current = value;
  const place = ((value - SHUFFLE_MIN) / (SHUFFLE_MAX - SHUFFLE_MIN)) * 100;
  const quiet = disabled || locked;

  const moveTo = (clientX: number) => {
    const track = trackRef.current;
    const motion = drag.current;
    if (!track || !motion) return;
    const raw = rawShuffleValue(track, clientX);
    const now = performance.now();
    const dt = Math.max(16, now - motion.lastTime);
    const instant = ((raw - motion.lastRaw) / dt) * 1000;
    motion.velocity = motion.velocity * 0.45 + instant * 0.55;
    motion.lastRaw = raw;
    motion.lastTime = now;
    const next = latchShuffleCount(valueRef.current, raw, motion.velocity);
    if (next !== valueRef.current) {
      valueRef.current = next;
      onChange(next);
    }
  };

  return (
    <div className="w-full">
      <div className="mb-1 flex items-center justify-between">
        <span className="text-xs tracking-[0.16em] text-subtle uppercase">Shuffles</span>
        <span className="flex items-center gap-2">
          <button
            type="button"
            className="inline-flex size-9 items-center justify-center text-muted"
            aria-pressed={locked === true}
            aria-label={locked ? "Unlock the shuffle count" : "Lock the shuffle count"}
            onClick={onToggleLock}
          >
            {locked ? <Lock className="size-4" /> : <LockOpen className="size-4" />}
          </button>
          <span className="font-display text-lg tabular-nums text-fg">{value}</span>
        </span>
      </div>
      <div
        ref={trackRef}
        role="slider"
        aria-label="Number of shuffles"
        aria-valuemin={SHUFFLE_MIN}
        aria-valuemax={SHUFFLE_MAX}
        aria-valuenow={value}
        aria-disabled={quiet || undefined}
        tabIndex={quiet ? -1 : 0}
        className={cn(
          "relative flex h-12 w-full touch-none items-center select-none outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-fg/30",
          quiet ? "cursor-default opacity-50" : "cursor-pointer",
        )}
        onPointerDown={(event) => {
          if (quiet || !trackRef.current) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const raw = rawShuffleValue(trackRef.current, event.clientX);
          drag.current = { lastRaw: raw, lastTime: performance.now(), velocity: 0 };
          const next = latchShuffleCount(valueRef.current, raw, 0);
          valueRef.current = next;
          onChange(next);
        }}
        onPointerMove={(event) => {
          if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
          moveTo(event.clientX);
        }}
        onPointerUp={(event) => {
          if (!drag.current || quiet) return;
          moveTo(event.clientX);
          drag.current = null;
          onCommit(valueRef.current);
        }}
        onKeyDown={(event: ReactKeyboardEvent<HTMLDivElement>) => {
          if (quiet) return;
          const step = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0;
          if (!step && event.key !== "Home" && event.key !== "End") return;
          event.preventDefault();
          const next =
            event.key === "Home"
              ? SHUFFLE_MIN
              : event.key === "End"
                ? SHUFFLE_MAX
                : Math.min(SHUFFLE_MAX, Math.max(SHUFFLE_MIN, valueRef.current + step));
          valueRef.current = next;
          onChange(next);
        }}
        onKeyUp={(event) => {
          if (quiet) return;
          if (
            event.key === "ArrowRight" ||
            event.key === "ArrowLeft" ||
            event.key === "ArrowUp" ||
            event.key === "ArrowDown" ||
            event.key === "Home" ||
            event.key === "End"
          ) {
            onCommit(valueRef.current);
          }
        }}
      >
        <span className="absolute right-4 left-4 h-px bg-border" />
        <span
          className="absolute left-4 h-px bg-fg/50"
          style={{ width: `calc((100% - 2rem) * ${place / 100})` }}
        />
        <span
          className="absolute h-4 w-4 rounded-full border border-fg/25 bg-paper shadow-card"
          style={{
            left: `calc(1rem + (100% - 2rem) * ${place / 100})`,
            transform: "translateX(-50%)",
          }}
        />
      </div>
      <div className="flex justify-between px-3 text-[10px] tracking-[0.14em] text-subtle uppercase">
        <span>1</span>
        <span>{locked ? "Locked" : "Release to shuffle"}</span>
        <span>20</span>
      </div>
    </div>
  );
}

function focusIsLost() {
  const active = document.activeElement;
  return active == null || active === document.body || active === document.documentElement;
}

/** When a control unmounts, move focus only if nothing else took it. */
function handoffFocus(node: HTMLElement, pick: () => HTMLElement | null) {
  queueMicrotask(() => {
    if (node.isConnected || !focusIsLost()) return;
    pick()?.focus({ preventScroll: true });
  });
}

export function DeckCutButton({
  count,
  concealed = false,
  disabled = false,
  onCut,
}: {
  count: number;
  concealed?: boolean;
  disabled?: boolean;
  onCut: (ratio: number) => void;
}) {
  if (count < 2 || concealed) return null;
  return (
    <Button
      type="button"
      variant="secondary"
      className="w-full"
      data-cut-deck="true"
      disabled={disabled}
      onKeyDown={(event) => {
        if (event.repeat && (event.key === "Enter" || event.key === " ")) event.preventDefault();
      }}
      onClick={() => onCut(0.5)}
      onBlur={(event) => {
        const node = event.currentTarget;
        handoffFocus(
          node,
          () => document.querySelector<HTMLElement>("[data-return-card]")
            ?? document.querySelector<HTMLElement>(".deck-side:not(:disabled)"),
        );
      }}
    >
      Cut the deck
    </Button>
  );
}

/** Enough sheets that each edge is a real pixel. A full 78-card stack is thinner than a shadow. */
const STACK_SHEETS = 16;

export function DeckStack({
  phase,
  preview,
  beat,
  motion,
  count,
  origin,
  edge,
  edgeColor,
  edgeSat,
  edgeLight,
  thickness,
  radius,
  frame,
  scale = 100,
  backSrc,
  backStyle,
  hand,
  shuffleStyle = "original",
  cutStyle = "turn",
  playback = null,
  onPlaybackDone,
  onPreview,
  onCut,
  onTap,
  successor,
  working = false,
  approach = false,
  departing = false,
  soft = false,
}: {
  phase: Phase;
  preview: number | null;
  beat: CutBeat | null;
  motion: number | null;
  count: number;
  origin: number;
  edge: number;
  edgeColor: number;
  edgeSat: number;
  edgeLight: number;
  thickness: number;
  radius: number;
  frame: { width: string; aspect: number };
  scale?: number;
  backSrc: string;
  backStyle: CSSProperties;
  hand: "right" | "left";
  shuffleStyle?: string;
  cutStyle?: CutStyleId;
  playback?: { generation: number; scene: PicturedScene; reduced: boolean; rate?: number } | null;
  onPlaybackDone?: (generation: number) => void;
  onPreview: (ratio: number | null) => void;
  onCut: (ratio: number) => void;
  onTap: () => void;
  successor?: () => HTMLElement | null;
  working?: boolean;
  approach?: boolean;
  departing?: boolean;
  soft?: boolean;
}) {
  const shuffling = phase === "shuffling";
  const cutting = phase === "cutting";
  const drawn = phase === "drawn";
  const busy = shuffling || cutting || drawn || playback != null;
  const dir = hand === "left" ? -1 : 1;
  const aiming = preview != null && beat == null && !shuffling && !cutting && playback == null;
  const sheets = count < 2 ? Math.max(1, count) : Math.min(STACK_SHEETS, count);
  const visualOrigin = sheets < 2 ? 0 : Math.round((origin * sheets) / count) % sheets;
  const step = (0.62 * (thickness / 75)) / 0.25;
  const edgePaint = edgeLook(edge, edgeColor, edgeSat, edgeLight).color;
  const gesture = useRef<{ x: number; y: number; dragged: boolean } | null>(null);
  const [opened, setOpened] = useState(false);
  useLayoutEffect(() => {
    if (!aiming) {
      setOpened(false);
      return;
    }
    const id = requestAnimationFrame(() => setOpened(true));
    return () => cancelAnimationFrame(id);
  }, [aiming]);
  const depth = Math.min(0.9, Math.max(0.1, preview ?? 0.5));
  const cards = Math.max(count, 1);
  const split = count < 2 ? 1 : cutIndex(count, preview ?? depth);

  return (
    <div
      className={cn("deck-table", approach && "is-approach", approach && shuffling && "is-lifted", departing && "is-departing")}
      data-hand={hand}
      data-deck=""
      data-shuffle-style={shuffleStyle}
      style={{ width: frame.width, ["--radius-lg" as string]: `${radius}px`, ["--pile-z" as string]: `${(scale * 0.001).toFixed(3)}px` }}
    >
      <div className="deck-ground" style={{ aspectRatio: frame.aspect }} aria-hidden />
      <div
        className={cn("deck-pile", drawn && "has-drawn", soft && "is-soft", aiming && "is-aiming", approach && shuffling && "is-lifted", working && "is-working")}
        data-cut={beat ?? undefined}
        data-pace={motion ?? undefined}
        style={{ aspectRatio: frame.aspect } as CSSProperties}
      >
        {playback ? (
          <PhysicalShuffleMotion
            scene={playback.scene}
            generation={playback.generation}
            reduced={playback.reduced}
            hand={hand}
            backSrc={backSrc}
            backStyle={backStyle}
            edgeColor={edgePaint}
            radius={radius}
            thickness={thickness}
            rate={playback.rate ?? 1}
            onSettled={onPlaybackDone ?? (() => {})}
          />
        ) : aiming ? (
          Array.from({ length: cards }, (_, index) => {
            const upper = opened && index < split;
            const packetStart = opened ? (upper ? 0 : split) : 0;
            const packetCount = opened ? (upper ? split : cards - split) : cards;
            const rank = index - packetStart;
            const fromBottom = packetCount - 1 - rank;
            const edgeBudget = Math.min(15, Math.max(0, cards - 1));
            const upperCards = opened ? split : cards;
            const upperLip = upperCards <= 1 ? 0 : Math.max(1, Math.round((upperCards / cards) * edgeBudget));
            const lip = !opened ? edgeBudget : upper ? upperLip : Math.max(packetCount <= 1 ? 0 : 1, edgeBudget - upperLip);
            const face = rank === 0;
            const underFace = rank === 1 && packetCount > 1;
            const onLip = !face && fromBottom < Math.max(0, lip - (underFace ? 1 : 0));
            const shown = face || underFace || onLip;
            const visualRank = !shown || face ? (face ? 0 : 1) : underFace ? 1 : Math.max(1, lip - fromBottom);
            const shift = visualRank * restSheetStep(thickness);
            const x = opened && upper ? dir * CUT_HOLD.x : 0;
            const y = opened && upper ? CUT_HOLD.y : 0;
            return (
              <div
                key={index}
                className={cn("deck-aim", face && upper && "is-held")}
                style={{
                  zIndex: (upper ? 400 : 120) - visualRank,
                  opacity: shown ? 1 : 0,
                  transitionProperty: "transform, opacity",
                  transitionDuration: opened ? "280ms" : "240ms",
                  transitionTimingFunction: "cubic-bezier(0.22, 0.7, 0.2, 1)",
                  transform: `translate(${x}%, ${y}%) translate(${dir * shift * EDGE_SLIP}px, ${shift}px)`,
                }}
              >
                <div
                  className={cn("deck-card", !face && "is-edge", !shown && "is-buried")}
                  style={{ backgroundColor: paperTone(edgePaint, index), zIndex: 1 }}
                >
                  {face ? <img src={backSrc} alt="" decoding="sync" fetchPriority="high" style={backStyle} /> : null}
                </div>
              </div>
            );
          })
        ) : (
          Array.from({ length: sheets }, (_, index) => {
            const v = (index - visualOrigin + sheets) % sheets;
            const lean = sheetLean(index);
            const showFace = v === 0;
            return (
              <div
                key={index}
                className="deck-card"
                style={{
                  backgroundColor: paperTone(edgePaint, index),
                  transform: `translate(${dir * v * step * 0.25 + lean.slip}px, ${v * step * 0.18}px) rotate(${lean.tilt}deg)`,
                  zIndex: sheets - v,
                }}
              >
                {showFace ? <img src={backSrc} alt="" decoding="sync" fetchPriority="high" style={backStyle} /> : null}
              </div>
            );
          })
        )}
        <button
          type="button"
          className="deck-side"
          aria-label={count >= 2
            ? `${zoneCue("draw-pile", count).name} Tap the deck to flip the top card. Drag to cut.`
            : `${zoneCue("draw-pile", count).name} Tap the deck to flip the top card.`}
          disabled={busy}
          onPointerDown={(event) => {
            if (busy) return;
            try {
              event.currentTarget.setPointerCapture(event.pointerId);
            } catch {
              // The cut still follows the pointer if capture is unavailable.
            }
            gesture.current = { x: event.clientX, y: event.clientY, dragged: false };
          }}
          onPointerMove={(event) => {
            const active = gesture.current;
            if (busy || !active) return;
            const dragging = event.buttons > 0 || event.currentTarget.hasPointerCapture?.(event.pointerId);
            if (!dragging) return;
            const distance = Math.hypot(event.clientX - active.x, event.clientY - active.y);
            if (distance > 10) active.dragged = true;
            if (active.dragged) onPreview(cutRatio(event));
          }}
          onPointerUp={(event) => {
            if (busy) return;
            const node = event.currentTarget;
            const focused = document.activeElement === node;
            const active = gesture.current;
            gesture.current = null;
            if (active?.dragged) onCut(cutRatio(event));
            else onTap();
            onPreview(null);
            if (!focused || !successor) return;
            requestAnimationFrame(() => {
              if (node.isConnected || !focusIsLost()) return;
              successor()?.focus({ preventScroll: true });
            });
          }}
          onPointerCancel={() => {
            gesture.current = null;
            onPreview(null);
          }}
          onPointerLeave={(event) => {
            if (!event.currentTarget.hasPointerCapture(event.pointerId)) onPreview(null);
          }}
          onClick={(event) => {
            if (event.detail !== 0) return;
            const node = event.currentTarget;
            const focused = document.activeElement === node;
            onTap();
            if (!focused || !successor) return;
            requestAnimationFrame(() => {
              if (node.isConnected || !focusIsLost()) return;
              successor()?.focus({ preventScroll: true });
            });
          }}
          onBlur={(event) => {
            if (!successor) return;
            const node = event.currentTarget;
            handoffFocus(node, successor);
          }}
        />
      </div>
    </div>
  );
}

function HeldCard({ children, caption, lifted, spin, behind, onLanded }: { children: ReactNode; caption?: ReactNode; lifted: boolean; spin: number; behind?: boolean; onLanded?: () => void }) {
  const anchor = useRef<HTMLDivElement>(null);
  const lift = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [seat, setSeat] = useState<{ x: number; y: number; scale: number; yaw: number; roll: number; heldY: number } | null>(null);
  const [risen, setRisen] = useState(false);
  const [named, setNamed] = useState(false);
  useLayoutEffect(() => {
    const node = anchor.current;
    if (!node) return;
    let frame = 0;
    const place = () => {
      const rect = node.getBoundingClientRect();
      setBox((current) => {
        if (
          current
          && Math.abs(current.left - rect.left) < 0.5
          && Math.abs(current.top - rect.top) < 0.5
          && Math.abs(current.width - rect.width) < 0.5
          && Math.abs(current.height - rect.height) < 0.5
        ) return current;
        return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      });
      frame = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(frame);
  }, []);
  useLayoutEffect(() => {
    const node = lift.current;
    if (!node || !box || seat) return;
    const pile = document.querySelector<HTMLElement>(".marble-slab .deck-pile");
    const previous = node.style.transform;
    node.style.transform = "none";
    const plain = node.getBoundingClientRect();
    if (plain.width < 2 || plain.height < 2) {
      node.style.transform = previous;
      return;
    }
    const leftHand = pile?.closest("[data-hand]")?.getAttribute("data-hand") === "left";
    const yaw = leftHand ? 7 : -7;
    const roll = leftHand ? -7 : 7;
    const deck = pile?.getBoundingClientRect();
    const targetX = deck ? deck.left + deck.width / 2 : plain.left + plain.width / 2;
    const targetY = deck ? deck.top + deck.height / 2 : plain.top + plain.height / 2;
    const scale = pile && pile.offsetWidth > 0 ? (pile.offsetWidth * 0.84) / plain.width : 0.84;
    let x = targetX - (plain.left + plain.width / 2);
    let y = targetY - (plain.top + plain.height / 2);
    node.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale}) rotateX(12deg) rotateY(${yaw}deg) rotateZ(${roll}deg)`;
    const posed = node.getBoundingClientRect();
    x += targetX - (posed.left + posed.width / 2);
    y += targetY - (posed.top + posed.height / 2);
    node.style.transform = previous;
    setSeat({ x, y, scale, yaw, roll, heldY: -0.4 * plain.height });
  }, [box, seat]);
  useLayoutEffect(() => {
    if (!lifted || !seat) {
      setRisen(false);
      return;
    }
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setRisen(true);
      return;
    }
    const id = requestAnimationFrame(() => setRisen(true));
    return () => cancelAnimationFrame(id);
  }, [lifted, seat]);
  useEffect(() => {
    if (!risen) {
      setNamed(false);
      return;
    }
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const delay = captionRevealDelay(reduce);
    if (delay === 0) {
      setNamed(true);
      return;
    }
    const id = window.setTimeout(() => setNamed(true), delay);
    return () => window.clearTimeout(id);
  }, [risen]);
  useEffect(() => {
    if (!named) {
      window.dispatchEvent(new CustomEvent("solace-card-seat", { detail: null }));
      window.dispatchEvent(new CustomEvent("solace-gather-seat", { detail: null }));
      return;
    }
    let frame = 0;
    const place = () => {
      const card = lift.current?.getBoundingClientRect();
      const sheet = document.querySelector<HTMLElement>("[data-meaning-sheet]");
      const sheetBox = sheet?.getBoundingClientRect();
      const size = 44;
      let x: number;
      let y: number;
      if (sheetBox && sheetBox.width > 2 && sheetBox.height > 2) {
        const title = sheet?.querySelector<HTMLElement>("[data-meaning-title]")?.getBoundingClientRect();
        y = title ? title.top + (title.height - size) / 2 : sheetBox.top + 88;
        x = sheetBox.right - size - 16;
        if (title && x < title.right + 8) y = title.bottom + 10;
        y = Math.min(window.innerHeight - size - 12, Math.max(8, y));
        x = Math.min(window.innerWidth - size - 12, Math.max(8, x));
      } else if (card && card.width > 2 && card.height > 2) {
        y = Math.min(window.innerHeight - size - 12, Math.max(8, card.bottom - size * 0.92));
        x = Math.min(window.innerWidth - size - 14, Math.max(8, card.right + 12));
      } else {
        frame = requestAnimationFrame(place);
        return;
      }
      window.dispatchEvent(new CustomEvent("solace-card-seat", { detail: { x, y } }));
      if (card && card.width > 2) {
        window.dispatchEvent(new CustomEvent("solace-gather-seat", { detail: { x: Math.max(8, card.left - 12 - size), y: Math.min(window.innerHeight - size - 12, Math.max(8, card.bottom - size * 0.92)) } }));
      }
      frame = requestAnimationFrame(place);
    };
    place();
    return () => {
      cancelAnimationFrame(frame);
      window.dispatchEvent(new CustomEvent("solace-card-seat", { detail: null }));
      window.dispatchEvent(new CustomEvent("solace-gather-seat", { detail: null }));
    };
  }, [named]);
  return (
    <>
      <div ref={anchor} className="pointer-events-none absolute inset-0" aria-hidden />
      {box
        ? createPortal(
            <div
              className={cn("card-held-stage pointer-events-none fixed flex items-center justify-center", behind ? "z-40" : "z-[70]")}
              style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
            >
              <div
                ref={lift}
                className={cn("card-held-lift", seat && "is-seated", risen && "is-up")}
                onTransitionEnd={(event) => {
                  if (event.propertyName !== "--held-pose" || event.target !== event.currentTarget) return;
                  onLanded?.();
                }}
                style={{
                  ["--seat-x" as string]: `${seat?.x ?? 0}px`,
                  ["--seat-y" as string]: `${seat?.y ?? 0}px`,
                  ["--seat-scale" as string]: String(seat?.scale ?? 0.84),
                  ["--seat-yaw" as string]: `${seat?.yaw ?? -7}deg`,
                  ["--seat-roll" as string]: `${seat?.roll ?? 7}deg`,
                  ["--held-y" as string]: `${seat?.heldY ?? 0}px`,
                  ["--lay-spin" as string]: risen ? 0 : laySpinForBack(spin),
                }}
              >
                {children}
              </div>
              {caption ? (
                <div className={cn("card-held-caption", named && "is-shown")} aria-hidden={named ? undefined : true}>
                  {caption}
                </div>
              ) : null}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export function DrawnFace({
  children,
  onReturn,
  onHold,
  onOpen,
  label,
}: {
  children: ReactNode;
  onReturn: () => void;
  onHold: () => void;
  onOpen?: () => void;
  label?: string;
}) {
  const press = useRef<{ x: number; y: number; moved: boolean; held: boolean; timer: number } | null>(null);
  const gate = useRef(false);
  const clear = () => {
    const active = press.current;
    if (active) window.clearTimeout(active.timer);
    press.current = null;
  };
  const release = (node?: HTMLElement | null) => {
    if (gate.current) return;
    gate.current = true;
    requestAnimationFrame(() => {
      gate.current = false;
    });
    const focused = node != null && document.activeElement === node;
    if (onOpen) onOpen();
    else onReturn();
    if (!focused || !node) return;
    requestAnimationFrame(() => {
      if (node.isConnected || !focusIsLost()) return;
      document.querySelector<HTMLElement>(".deck-side:not(:disabled)")?.focus({ preventScroll: true });
    });
  };
  return (
    <button
      type="button"
      className="card-return relative touch-none"
      data-return-card=""
      aria-label={label ?? "Return this card to the deck"}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        const active = {
          x: event.clientX,
          y: event.clientY,
          moved: false,
          held: false,
          timer: 0,
        };
        active.timer = window.setTimeout(() => {
          if (!press.current || press.current.moved) return;
          press.current.held = true;
          onHold();
        }, 360);
        press.current = active;
      }}
      onPointerMove={(event) => {
        const active = press.current;
        if (!active) return;
        if (Math.hypot(event.clientX - active.x, event.clientY - active.y) > 8) active.moved = true;
      }}
      onPointerUp={(event) => {
        const node = event.currentTarget;
        const active = press.current;
        clear();
        if (active && !active.moved && !active.held) release(node);
      }}
      onPointerCancel={clear}
      onClick={(event) => {
        if (event.detail !== 0) return;
        release(event.currentTarget);
      }}
      onContextMenu={(event) => event.preventDefault()}
      onBlur={(event) => {
        const node = event.currentTarget;
        handoffFocus(node, () => document.querySelector<HTMLElement>(".deck-side:not(:disabled)"));
      }}
    >
      {children}
    </button>
  );
}

function splitMeaning(text: string | null | undefined) {
  const parts = classifyCardText({ text });
  return {
    kind: parts.kind,
    label: parts.label,
    canon: parts.text,
    proposal: parts.generated,
    affinity: parts.affinity,
  };
}

function MeaningPanel({
  card,
  orientation,
  deckId,
  ownerId,
  face,
}: {
  card: Card;
  orientation: Orientation;
  deckId: number | null;
  ownerId: string | null;
  face: "up" | "down";
}) {
  const primary = splitMeaning(orientation === "reversed" ? card.reversed : card.upright);
  const other = splitMeaning(orientation === "reversed" ? card.upright : card.reversed);
  const otherLabel = orientation === "reversed" ? "Upright" : "Reversed";
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pr-1">
      <SheetHeader>
        <SheetTitle>{card.name}</SheetTitle>
        <SheetDescription>
          {orientation === "reversed" ? "Reversed" : "Upright"} · {suitLabel(card.suit)}
        </SheetDescription>
      </SheetHeader>
      <p className="mt-6 text-xs tracking-[0.16em] text-subtle uppercase">{primary.label}</p>
      {primary.kind === "unverified" ? <p className="mt-1 text-xs text-subtle">Provenance is not recorded.</p> : null}
      <MeaningText className="mt-2 text-sm leading-relaxed text-fg" text={primary.canon || "No meaning written yet."} />
      {primary.proposal ? (
        <div className="mt-6" data-provenance="generated">
          <p className="text-xs tracking-[0.16em] text-subtle uppercase">Generated text</p>
          <MeaningText className="mt-2 text-sm leading-relaxed text-fg" text={primary.proposal} />
          <p className="mt-2 text-xs text-subtle">
            Generated text is not a source.{primary.affinity ? ` Affinity ${primary.affinity}.` : ""} The card text above is unchanged.
          </p>
        </div>
      ) : null}
      {other.canon || other.proposal ? (
        <div className="mt-8">
          <p className="text-xs tracking-[0.16em] text-subtle uppercase">{otherLabel}</p>
          <p className="mt-2 text-xs tracking-[0.16em] text-subtle uppercase">{other.label}</p>
          {other.kind === "unverified" ? <p className="mt-1 text-xs text-subtle">Provenance is not recorded.</p> : null}
          {other.canon ? <MeaningText className="mt-2 text-sm leading-relaxed text-muted" text={other.canon} /> : null}
          {other.proposal ? (
            <>
              <p className="mt-4 text-xs tracking-[0.16em] text-subtle uppercase">Generated text</p>
              <MeaningText className="mt-2 text-sm leading-relaxed text-muted" text={other.proposal} />
              <p className="mt-2 text-xs text-subtle">
                Generated text is not a source.{other.affinity ? ` Affinity ${other.affinity}.` : ""} The card text above is unchanged.
              </p>
            </>
          ) : null}
        </div>
      ) : null}
      <SourceProvenanceNote
        face={face}
        ownerId={ownerId}
        linkLabel="Learn more"
        recorded={{
          deckId,
          cardId: card.id,
          role: orientation,
          text: orientation === "reversed" ? card.reversed : card.upright,
          url: card.learnUrl,
        }}
      />
    </div>
  );
}

function JournalPanel({
  card,
  orientation,
  pulledAt,
  question,
  labelIds,
  reading,
  deckId,
  deckName,
  onKept,
}: {
  card: Card;
  orientation: Orientation;
  pulledAt: string;
  question: string;
  labelIds: string[];
  reading: Reading | null;
  deckId: number | null;
  deckName: string;
  onKept: (reading: Reading) => void;
}) {
  const addReading = useJournal((s) => s.addReading);
  const updateReading = useJournal((s) => s.updateReading);
  const [notes, setNotes] = useState(reading?.notes ?? "");
  const [website, setWebsite] = useState(reading?.websiteUrl ?? "");
  const [video, setVideo] = useState(reading?.videoUrl ?? "");
  useEffect(() => {
    setNotes(reading?.notes ?? "");
    setWebsite(reading?.websiteUrl ?? "");
    setVideo(reading?.videoUrl ?? "");
  }, [reading?.id, card.id]);
  const save = useMutation({
    mutationFn: async (links: { websiteUrl?: string; videoUrl?: string }) => {
      if (reading) {
        updateReading(reading.id, { notes, question, labelIds, websiteUrl: links.websiteUrl, videoUrl: links.videoUrl });
        return { ...reading, notes, question, labelIds, websiteUrl: links.websiteUrl, videoUrl: links.videoUrl };
      }
      const meaning = orientation === "reversed" ? card.reversed : card.upright;
      return addReading({
        cardId: card.id,
        cardName: card.name,
        suit: card.suit,
        rank: card.rank,
        orientation,
        keywords: card.keywords,
        meaningSnapshot: meaning,
        deckId,
        deckName,
        notes,
        question,
        labelIds,
        pulledAt,
        manual: false,
        websiteUrl: links.websiteUrl,
        videoUrl: links.videoUrl,
      });
    },
    onSuccess: (saved) => {
      onKept(saved);
      toast("Saved to the journal");
    },
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto pb-4">
        <SheetHeader>
          <SheetTitle>Add Journal Entry</SheetTitle>
          <SheetDescription>
            {card.name}
            {orientation === "reversed" ? " · reversed" : ""} ·{" "}
            {format(new Date(pulledAt), "MMM d, h:mm a")}
          </SheetDescription>
        </SheetHeader>
        <Label htmlFor="notes" className="mt-6">
          What did this card bring up?
        </Label>
        <Textarea
          id="notes"
          className="mt-2 min-h-36"
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          onFocus={(event) => {
            const field = event.currentTarget;
            window.setTimeout(() => field.scrollIntoView({ block: "center", behavior: "smooth" }), 280);
          }}
          placeholder="A feeling, a question, a sentence you do not want to lose."
        />
        <div className="mt-4">
          <LinkFields id="table-entry" website={website} video={video} onWebsite={setWebsite} onVideo={setVideo} />
        </div>
      </div>
      <Button
        className="mt-2 shrink-0"
        onClick={() => {
          const links = readLinks(website, video);
          if (!links.ok) {
            toast(links.message);
            return;
          }
          save.mutate(links);
        }}
        disabled={save.isPending}
      >
        Keep this entry
      </Button>
    </div>
  );
}
