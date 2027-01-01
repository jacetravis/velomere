"use client";

import { useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { FavoriteStar } from "@/components/favorite-star";
import { useFavoritesQuery } from "@/components/use-favorites";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cardKey } from "@/lib/cards/library-plan";
import { suitLabel, type Card } from "@/lib/cards/types";
import { FAVORITES_CAPACITY, FAVORITES_DECK_ID, FAVORITES_NAME, sourceDeckCount, type FavoriteRef } from "@/lib/collections/favorites";
import { useJournal } from "@/lib/journal/store";

export function FavoritesPage() {
  const navigate = useNavigate();
  const setActiveDeckId = useJournal((state) => state.setActiveDeckId);
  const activeDeckId = useJournal((state) => state.activeDeckId);
  const curated = useJournal((state) => state.curated);
  const { refs, data, isLoading, isError, refetch } = useFavoritesQuery(true);
  const [open, setOpen] = useState<Card & { sourceDeckId: number; sourceDeckName: string; catalogSlug: string | null } | null>(null);
  const cards = data?.cards ?? [];
  const unresolved = useMemo(() => {
    const found = new Set(cards.map((card) => card.id));
    return (data?.missing ?? [])
      .map((item) => refs.find((ref) => ref.deckId === item.deckId && ref.cardId === item.cardId))
      .filter((ref): ref is FavoriteRef => !!ref && !found.has(ref.cardId));
  }, [cards, data?.missing, refs]);
  const decks = sourceDeckCount(curated);
  const active = activeDeckId === FAVORITES_DECK_ID;
  return (
    <AppShell>
      <div className="mx-auto grid w-full max-w-3xl gap-4 px-4 py-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl text-fg">{FAVORITES_NAME}</h1>
            <p className="mt-1 text-sm text-muted">
              {refs.length} of {FAVORITES_CAPACITY}
              {decks ? ` · ${decks} ${decks === 1 ? "deck" : "decks"}` : ""}
            </p>
          </div>
          <Button
            type="button"
            variant={active ? "secondary" : "default"}
            onClick={() => {
              setActiveDeckId(FAVORITES_DECK_ID);
              void navigate({ to: "/" });
            }}
          >
            {active ? "Open table" : "Use on the table"}
          </Button>
        </div>
        {refs.length === 0 ? (
          <p className="max-w-md text-sm leading-relaxed text-muted">
            Favorites is empty. Open any card and tap the star beside Close. Nothing can be drawn until a card is here.
          </p>
        ) : null}
        {isError ? (
          <div>
            <p className="text-sm text-muted">Favorites could not be opened.</p>
            <Button type="button" className="mt-3" variant="secondary" onClick={() => refetch()}>Try again</Button>
          </div>
        ) : null}
        {isLoading && refs.length > 0 ? <p className="text-sm text-subtle">Opening your cards.</p> : null}
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {cards.map((card) => (
            <button
              key={card.id}
              type="button"
              className="rounded-2xl bg-surface p-2 text-left"
              onClick={() => setOpen(card)}
            >
              <span className="relative block aspect-[2/3] overflow-hidden rounded-md bg-[#2c2926]">
                {card.imageUrl ? <img src={card.imageUrl} alt="" className="h-full w-full object-cover" /> : null}
              </span>
              <span className="mt-2 block text-sm leading-snug text-fg">{card.name}</span>
              <span className="mt-0.5 block text-[11px] text-subtle">{card.sourceDeckName}</span>
            </button>
          ))}
        </div>
        {unresolved.length ? (
          <div className="grid gap-2">
            <p className="text-sm text-muted">These cards are still saved, but their decks are not available. Nothing was substituted.</p>
            {unresolved.map((ref) => (
              <div key={`${ref.deckId}:${ref.cardId}`} className="flex items-center justify-between gap-3 rounded-2xl bg-surface px-3 py-2">
                <div>
                  <p className="text-sm text-fg">{ref.name || "Unavailable card"}</p>
                  <p className="text-[11px] text-subtle">Source deck unavailable</p>
                </div>
                <Button type="button" variant="secondary" onClick={() => useJournal.getState().removeFavorite(ref.deckId, ref.cardId)}>Remove</Button>
              </div>
            ))}
          </div>
        ) : null}
      </div>
      <Dialog open={open !== null} onOpenChange={(next) => !next && setOpen(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          {open ? (
            <FavoriteStar
              deckId={open.sourceDeckId}
              cardId={open.id}
              catalogSlug={open.catalogSlug}
              cardKey={cardKey(open.suit, open.rank)}
              name={open.name}
            />
          ) : null}
          <DialogHeader>
            <DialogTitle>{open?.name}</DialogTitle>
            <DialogDescription>
              {open ? `${open.sourceDeckName}. ${[suitLabel(open.suit), open.rank].filter(Boolean).join(" · ")}` : ""}
            </DialogDescription>
          </DialogHeader>
          {open?.keywords ? <p className="text-sm text-muted">{open.keywords}</p> : null}
          {open?.upright ? (
            <div>
              <p className="text-xs tracking-[0.16em] text-subtle uppercase">Upright</p>
              <p className="mt-1 text-sm leading-relaxed text-fg">{open.upright}</p>
            </div>
          ) : null}
          {open?.reversed ? (
            <div>
              <p className="text-xs tracking-[0.16em] text-subtle uppercase">Reversed</p>
              <p className="mt-1 text-sm leading-relaxed text-fg">{open.reversed}</p>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
