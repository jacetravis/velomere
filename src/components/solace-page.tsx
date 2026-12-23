"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { ChevronDown } from "lucide-react";
import { useRef, useState } from "react";
import { AppShell } from "@/components/app-shell";
import { SolaceComposer, SolaceStage, useSolaceSession } from "@/components/solace-session";
import { ArtZoom } from "@/components/art-zoom";
import { MiniCard, VelomereBorder } from "@/components/tarot-card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { Label } from "@/components/ui/label";
import { listCards, listDecks, setActiveDeck } from "@/lib/cards/server";
import { applyStarterDecks, useJournal } from "@/lib/journal/store";
import type { CardOrigin, ConversationOrigin } from "@/lib/solace/origin";
import { setTableReturn } from "@/lib/table-return";
import { useSolace } from "@/lib/solace/store";
import { cn } from "@/lib/utils";

type WayBack =
  | { kind: "journal"; label: string; search: { deck?: number; card?: number; dream?: string; ritual?: string; personal?: string; reading?: string; chat?: string } }
  | { kind: "deck"; label: string; deckId: number; cardId: number }
  | { kind: "table"; label: string };

function wayBack(source: ConversationOrigin | null, journalId: string | null, resumed: boolean): WayBack | null {
  if (resumed && journalId) return { kind: "journal", label: "Back to this journal entry", search: { chat: journalId } };
  if (!source) return null;
  if (source.kind === "dream") return { kind: "journal", label: "Back to this dream", search: { dream: source.entryId } };
  if (source.kind === "ritual") return { kind: "journal", label: "Back to this ritual", search: { ritual: source.entryId } };
  if (source.kind === "personal") return { kind: "journal", label: "Back to this journal", search: { personal: source.entryId } };
  if (source.kind !== "card") return null;
  const deckId = source.deckId != null && source.deckId > 0 ? source.deckId : null;
  const cardId = source.cardId > 0 ? source.cardId : null;
  if (source.from === "deck" && deckId && cardId) return { kind: "deck", label: "Back to this card", deckId, cardId };
  if (source.from === "flip" && !source.readingId) return { kind: "table", label: "Return to table" };
  if (deckId && cardId) {
    return {
      kind: "journal",
      label: "Back to this entry",
      search: { deck: deckId, card: cardId, ...(source.readingId ? { reading: source.readingId } : {}) },
    };
  }
  if (source.from === "flip") return { kind: "table", label: "Return to table" };
  return null;
}

export function SolacePage() {
  const messages = useSolace((s) => s.messages);
  const shared = useSolace((s) => s.shared);
  const journalId = useSolace((s) => s.journalId);
  const resumed = useSolace((s) => s.resumed);
  const vowAt = useSolace((s) => s.vowAt);
  const session = useSolaceSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [returning, setReturning] = useState(false);
  const [remap, setRemap] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const canSpeak = resumed === true || Boolean(vowAt);
  const vowed = Boolean(vowAt);
  const settled = (vowed || resumed === true) && messages.length > 0;
  const back = wayBack(shared?.source ?? null, journalId, resumed === true);
  const backBesideVow = !settled && !resumed && vowed && back != null;

  const placeOnTable = async (
    deckId: number,
    cardId: number,
    next?: { deckName: string; cardName: string; suit: string; rank: string; keywords: string; imageUrl: string | null },
  ) => {
    const source = useSolace.getState().shared?.source;
    if (!source || source.kind !== "card") return;
    await setActiveDeck({ data: { id: deckId } });
    const journal = useJournal.getState();
    applyStarterDecks([{ id: deckId, name: next?.deckName || source.deckName }]);
    journal.ensureActiveLook(deckId);
    journal.setActiveDeckId(deckId);
    if (next) {
      useSolace.getState().setSource({
        ...source,
        deckId,
        deckName: next.deckName,
        cardId,
        cardName: next.cardName,
        suit: next.suit,
        rank: next.rank,
        keywords: next.keywords,
        imageUrl: next.imageUrl,
      });
      if (source.readingId) {
        journal.alignReading(source.readingId, {
          deckId,
          deckName: next.deckName,
          cardId,
          cardName: next.cardName,
          suit: next.suit,
          rank: next.rank,
          keywords: next.keywords,
        });
      }
    }
    const face = useSolace.getState().shared?.source;
    const origin = face && face.kind === "card" ? face : source;
    setTableReturn({
      deckId,
      cardId,
      orientation: origin.orientation === "reversed" ? "reversed" : "upright",
      pulledAt: origin.pulledAt,
      question: origin.question,
      readingId: origin.readingId,
    });
    await queryClient.invalidateQueries({ queryKey: ["decks"] });
    await queryClient.invalidateQueries({ queryKey: ["cards"] });
    void navigate({ to: "/" });
  };

  const beginTable = async () => {
    const source = useSolace.getState().shared?.source;
    if (!source || source.kind !== "card") {
      void navigate({ to: "/" });
      return;
    }
    const deckId = source.deckId != null && source.deckId > 0 ? source.deckId : null;
    const cardId = source.cardId > 0 ? source.cardId : null;
    if (!deckId || !cardId) {
      setRemap(true);
      return;
    }
    setReturning(true);
    try {
      const cards = await listCards({ data: { deckId } });
      if (!cards.some((card) => card.id === cardId)) {
        setRemap(true);
        return;
      }
      await placeOnTable(deckId, cardId);
    } catch {
      setRemap(true);
    } finally {
      setReturning(false);
    }
  };

  const leave = () => {
    if (!back) return;
    if (back.kind === "table") {
      void beginTable();
      return;
    }
    if (back.kind === "deck") {
      void navigate({ to: "/deck/$deckId", params: { deckId: String(back.deckId) }, search: { card: back.cardId } });
      return;
    }
    void navigate({ to: "/journal", search: back.search });
  };

  const backButton = back ? (
    <button
      type="button"
      className="shrink-0 rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg disabled:opacity-40"
      disabled={returning}
      onClick={leave}
    >
      {back.label}
    </button>
  ) : null;

  return (
    <AppShell>
      <div>
        <div className="flex items-start justify-between gap-3">
          <h1 className="font-display text-4xl font-medium tracking-tight">Solace</h1>
          <button type="button" className="mt-2 shrink-0 rounded-full border border-border px-3 py-1 text-sm text-fg/80 hover:text-fg" onClick={session.alongside}>
            Continue alongside
          </button>
        </div>
        {settled ? <div className="mt-4 flex justify-end">{backButton}</div> : (
          <p className="mt-2 max-w-lg text-sm leading-relaxed text-muted">
            Write what you’re sitting with. The thread stays with you until you save it.
          </p>
        )}
        {settled || resumed ? null : vowed ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <label className="flex min-w-0 items-start gap-2 text-xs leading-snug text-subtle">
              <input type="checkbox" className="mt-0.5 size-3.5 accent-fg" checked disabled />
              <span>I vow that my interaction with Solace will be respectful towards her.</span>
            </label>
            {backButton}
          </div>
        ) : (
          <label className="mt-6 flex items-start gap-3 text-sm leading-relaxed text-fg">
            <input
              type="checkbox"
              className="mt-1 size-4 accent-fg"
              checked={false}
              onChange={() => {
                if (!vowAt) useSolace.getState().acceptVow();
              }}
            />
            <span>I vow that my interaction with Solace will be respectful towards her.</span>
          </label>
        )}
      </div>

      {shared || (back && !backBesideVow) ? (
        <div className="mt-4 rounded-xl bg-surface px-4 py-3 shadow-border">
          {back && !backBesideVow && !settled ? <div className="mb-3 flex justify-end">{backButton}</div> : null}
          {shared?.source ? <SittingArt source={shared.source} compact={canSpeak} /> : null}
          {shared ? <p className={cn("text-sm text-fg", shared.source && "mt-3")}>Sitting with {shared.title}</p> : null}
          {shared?.detail ? (
            canSpeak ? (
              <div className="mt-3 border-t border-border pt-2">
                <button type="button" className="flex w-full items-center justify-between gap-3 py-1 text-left" aria-expanded={detailsOpen} onClick={() => setDetailsOpen((open) => !open)}>
                  <span className="font-display text-sm tracking-tight text-fg">Details</span>
                  <ChevronDown className={cn("size-4 shrink-0 text-subtle transition-transform", detailsOpen && "rotate-180")} />
                </button>
                {detailsOpen ? <p className="mt-1 max-h-28 overflow-y-auto text-xs leading-relaxed whitespace-pre-wrap text-muted">{shared.detail}</p> : null}
              </div>
            ) : (
              <p className="mt-2 max-h-28 overflow-y-auto text-xs leading-relaxed whitespace-pre-wrap text-muted">{shared.detail}</p>
            )
          ) : null}
        </div>
      ) : null}

      <SolaceStage variant="page" />
      <SolaceComposer variant="page" />
      {remap && shared?.source?.kind === "card" ? (
        <RemapCard
          source={shared.source}
          onCancel={() => setRemap(false)}
          onDone={(deckId, cardId, next) => {
            setRemap(false);
            void placeOnTable(deckId, cardId, next);
          }}
        />
      ) : null}
    </AppShell>
  );
}


function SittingArt({ source, compact }: { source: ConversationOrigin; compact?: boolean }) {
  const { user } = useCurrentUserState();
  const artRef = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; moved: boolean; held: boolean; timer: number } | null>(null);
  const [zoom, setZoom] = useState(false);
  const uploaded = useJournal((s) => {
    if (source.kind === "ritual") return s.rituals.find((ritual) => ritual.id === source.entryId)?.image ?? null;
    if (source.kind === "card" && source.readingId) return s.readings.find((reading) => reading.id === source.readingId)?.image ?? null;
    return null;
  });
  const deckId = source.kind === "card" && source.deckId != null && source.deckId > 0 ? source.deckId : null;
  const { data } = useQuery({
    queryKey: ["cards", deckId],
    queryFn: () => listCards({ data: { deckId: deckId ?? 0 } }),
    enabled: user !== null && source.kind === "card" && !uploaded && deckId != null && source.cardId > 0,
    staleTime: 60_000,
  });
  const found = source.kind === "card" ? data?.find((card) => card.id === source.cardId) : undefined;
  const src = uploaded || (source.kind === "card" ? source.imageUrl || found?.imageUrl || null : null);
  const reversed = source.kind === "card" && source.orientation === "reversed" && !uploaded;
  const settle = () => {
    setZoom(false);
    requestAnimationFrame(() => artRef.current?.scrollIntoView({ block: "start" }));
  };
  const clearPress = () => {
    const active = press.current;
    if (active) window.clearTimeout(active.timer);
    press.current = null;
  };
  if (!src && source.kind !== "card") return null;
  const art = src ? (
    uploaded ? (
      <img
        src={src}
        alt="Journal image"
        draggable={false}
        className={cn(
          "mx-auto rounded-md object-contain",
          compact ? "max-h-20 max-w-20" : "max-h-64 w-full",
        )}
      />
    ) : (
      <div className={cn("relative mx-auto", compact ? "h-20 w-14" : "h-52 w-36", reversed && "rotate-180")}>
        <img
          src={src}
          alt={source.kind === "card" ? source.cardName : "Journal image"}
          draggable={false}
          className="h-full w-full rounded-md object-cover"
        />
        <VelomereBorder src={src} suit={source.kind === "card" ? source.suit : null} className="rounded-md" />
      </div>
    )
  ) : source.kind === "card" ? (
    <MiniCard
      className="mx-auto"
      size={compact ? "sm" : "md"}
      orientation={source.orientation}
      card={{
        name: source.cardName,
        suit: source.suit || "custom",
        rank: source.rank,
        keywords: source.keywords,
        imageUrl: null,
      }}
    />
  ) : null;
  return (
    <>
      <div
        ref={artRef}
        className="scroll-mt-28 touch-none select-none"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          const active = { x: event.clientX, y: event.clientY, moved: false, held: false, timer: 0 };
          active.timer = window.setTimeout(() => {
            if (!press.current || press.current.moved) return;
            press.current.held = true;
            setZoom(true);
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
        onPointerUp={() => {
          const active = press.current;
          clearPress();
          if (active && !active.moved && !active.held) settle();
        }}
        onPointerCancel={clearPress}
        onContextMenu={(event) => event.preventDefault()}
      >
        {art}
      </div>
      {zoom ? (
        <ArtZoom
          card={{
            name: source.kind === "card" ? source.cardName : "Journal image",
            suit: source.kind === "card" ? source.suit || "custom" : "custom",
            rank: source.kind === "card" ? source.rank : "",
            keywords: source.kind === "card" ? source.keywords : "",
            imageUrl: src,
            imageScale: found?.imageScale ?? 100,
            imageX: found?.imageX ?? 0,
            imageY: found?.imageY ?? 0,
            imageRadius: found?.imageRadius ?? 2,
          }}
          orientation={reversed ? "reversed" : "upright"}
          onClose={settle}
        />
      ) : null}
    </>
  );
}

function RemapCard({
  source,
  onCancel,
  onDone,
}: {
  source: CardOrigin;
  onCancel: () => void;
  onDone: (
    deckId: number,
    cardId: number,
    next: { deckName: string; cardName: string; suit: string; rank: string; keywords: string; imageUrl: string | null },
  ) => void;
}) {
  const { user } = useCurrentUserState();
  const { data: decks } = useQuery({
    queryKey: ["decks"],
    queryFn: () => listDecks(),
    enabled: user !== null,
  });
  const [deckId, setDeckId] = useState("");
  const [cardId, setCardId] = useState("");
  const chosen = deckId ? Number(deckId) : null;
  const { data: cards, isLoading } = useQuery({
    queryKey: ["cards", "remap", chosen],
    queryFn: () => listCards({ data: { deckId: chosen } }),
    enabled: user !== null && chosen != null,
  });
  const save = () => {
    const deck = decks?.find((item) => String(item.id) === deckId);
    const card = cards?.find((item) => String(item.id) === cardId);
    if (!deck || !card) return;
    onDone(deck.id, card.id, {
      deckName: deck.name,
      cardName: card.name,
      suit: card.suit,
      rank: card.rank,
      keywords: card.keywords,
      imageUrl: card.imageUrl,
    });
  };
  return (
    <Dialog open onOpenChange={(next) => !next && onCancel()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>This card is no longer on a deck</DialogTitle>
          <DialogDescription>
            {source.cardName} needs a deck before it can return to the table. Choose where it belongs.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="remap-deck">Deck</Label>
            <select
              id="remap-deck"
              value={deckId}
              onChange={(event) => {
                setDeckId(event.target.value);
                setCardId("");
              }}
              className="h-11 rounded-md bg-raised px-3 text-sm text-fg shadow-border"
            >
              <option value="">Choose a deck</option>
              {(decks ?? []).map((deck) => (
                <option key={deck.id} value={deck.id}>
                  {deck.name}
                </option>
              ))}
            </select>
          </div>
          {chosen != null ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="remap-card">Card</Label>
              <select
                id="remap-card"
                value={cardId}
                onChange={(event) => setCardId(event.target.value)}
                disabled={isLoading || (cards ?? []).length === 0}
                className="h-11 rounded-md bg-raised px-3 text-sm text-fg shadow-border"
              >
                <option value="">{isLoading ? "Loading cards…" : (cards ?? []).length === 0 ? "This deck has no cards" : "Choose a card"}</option>
                {(cards ?? []).map((card) => (
                  <option key={card.id} value={card.id}>
                    {card.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" disabled={!deckId || !cardId} onClick={save}>
            Return to table
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
