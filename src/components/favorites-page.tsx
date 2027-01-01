"use client";

import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { AppShell } from "@/components/app-shell";
import { CardMeaningBlocks, SourceProvenanceNote } from "@/components/card-detail-text";
import { FavoriteStar } from "@/components/favorite-star";
import { useFavoritesQuery } from "@/components/use-favorites";
import { cardImageSrc, placedArtStyle, VelomereBorder } from "@/components/tarot-card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { preferAbout } from "@/lib/cards/about";
import { readDeckAbout } from "@/lib/cards/about-server";
import { cardKey } from "@/lib/cards/library-plan";
import { suitLabel, type Card } from "@/lib/cards/types";
import { FAVORITES_CAPACITY, FAVORITES_DECK_ID, FAVORITES_NAME, sourceDeckCount, type FavoriteRef, type ResolvedCard } from "@/lib/collections/favorites";
import { useJournal } from "@/lib/journal/store";
import { creatorCredit } from "@/lib/solace/sitting";
import { useCurrentUserState } from "@/lib/auth/use-current-user";

export function FavoritesPage() {
  const navigate = useNavigate();
  const { user } = useCurrentUserState();
  const setActiveDeckId = useJournal((state) => state.setActiveDeckId);
  const activeDeckId = useJournal((state) => state.activeDeckId);
  const curated = useJournal((state) => state.curated);
  const deckAbouts = useJournal((state) => state.deckAbouts);
  const { refs, data, isLoading, isError, refetch } = useFavoritesQuery(true);
  const [open, setOpen] = useState<ResolvedCard | null>(null);
  const [facing, setFacing] = useState<"upright" | "reversed">("upright");
  const cards = data?.cards ?? [];
  const unresolved = useMemo(() => {
    const found = new Set(cards.map((card) => card.id));
    return (data?.missing ?? [])
      .map((item) => refs.find((ref) => ref.deckId === item.deckId && ref.cardId === item.cardId))
      .filter((ref): ref is FavoriteRef => !!ref && !found.has(ref.cardId));
  }, [cards, data?.missing, refs]);
  const sourceIds = useMemo(() => [...new Set(cards.map((card) => card.sourceDeckId).filter((id) => id > 0))].join(","), [cards]);
  useEffect(() => {
    const ids = sourceIds ? sourceIds.split(",").map(Number) : [];
    let cancel = false;
    for (const deckId of ids) {
      void readDeckAbout({ data: { deckId } })
        .then((server) => {
          if (cancel) return;
          const about = preferAbout(server, useJournal.getState().deckAbouts?.[String(deckId)]);
          if (about) useJournal.getState().rememberDeckAbout(deckId, about);
        })
        .catch(() => {});
    }
    return () => {
      cancel = true;
    };
  }, [sourceIds]);
  const decks = sourceDeckCount(curated);
  const active = activeDeckId === FAVORITES_DECK_ID;
  const show = (card: ResolvedCard) => {
    setFacing("upright");
    setOpen(card);
  };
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
              onClick={() => show(card)}
            >
              <span className="relative block aspect-[2/3] overflow-hidden rounded-md bg-[#2c2926]">
                {card.imageUrl ? (
                  <>
                    <img
                      src={cardImageSrc(card.imageUrl)}
                      alt=""
                      className="absolute inset-0 h-full w-full object-contain"
                      style={placedArtStyle(card.imageScale ?? 100, card.imageX ?? 0, card.imageY ?? 0, card.imageScaleX)}
                    />
                    <VelomereBorder src={card.imageUrl} suit={card.suit} />
                  </>
                ) : null}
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
      <FavoriteCardDialog
        card={open}
        facing={facing}
        ownerId={user?.id ?? null}
        about={open ? deckAbouts?.[String(open.sourceDeckId)] : undefined}
        onFacing={setFacing}
        onClose={() => setOpen(null)}
      />
    </AppShell>
  );
}

function FavoriteCardDialog({
  card,
  facing,
  ownerId,
  about,
  onFacing,
  onClose,
}: {
  card: (Card & { sourceDeckId: number; sourceDeckName: string; catalogSlug: string | null }) | null;
  facing: "upright" | "reversed";
  ownerId: string | null;
  about: ReturnType<typeof useJournal.getState>["deckAbouts"][string] | undefined;
  onFacing: (facing: "upright" | "reversed") => void;
  onClose: () => void;
}) {
  const credit = creatorCredit(about?.creators);
  const number = [suitLabel(card?.suit ?? ""), card?.rank].filter(Boolean).join(" · ");
  return (
    <Dialog open={card !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        {card ? (
          <FavoriteStar
            deckId={card.sourceDeckId}
            cardId={card.id}
            catalogSlug={card.catalogSlug}
            cardKey={cardKey(card.suit, card.rank)}
            name={card.name}
          />
        ) : null}
        <DialogHeader>
          <DialogTitle>{card?.name}</DialogTitle>
          <DialogDescription>
            {card ? `${card.sourceDeckName}${number ? `. ${number}` : ""}` : ""}
          </DialogDescription>
        </DialogHeader>
        {card?.imageUrl ? (
          <div
            className="relative mx-auto w-fit transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ transform: facing === "reversed" ? "rotate(180deg)" : "rotate(0deg)" }}
          >
            <img
              src={cardImageSrc(card.imageUrl)}
              alt={card.name}
              draggable={false}
              className="mx-auto max-h-[40dvh] w-auto max-w-full rounded-md object-contain"
              style={placedArtStyle(card.imageScale ?? 100, card.imageX ?? 0, card.imageY ?? 0, card.imageScaleX)}
            />
            <VelomereBorder src={card.imageUrl} suit={card.suit} className="rounded-md" />
          </div>
        ) : null}
        {card ? (
          <button
            type="button"
            className="mx-auto flex items-center gap-1.5 text-xs tracking-wide text-subtle"
            aria-pressed={facing === "reversed"}
            onClick={() => onFacing(facing === "reversed" ? "upright" : "reversed")}
          >
            {facing === "reversed" ? "Reversed" : "Upright"}
          </button>
        ) : null}
        {credit.author ? <p className="text-sm text-fg">Author. {credit.author}</p> : null}
        {credit.artist ? <p className="text-sm text-fg">Artist. {credit.artist}</p> : null}
        {credit.creators ? <p className="text-sm text-fg">{credit.creators}</p> : null}
        {about?.deck.guidebook ? <p className="text-sm text-fg">Guidebook. {about.deck.guidebook}</p> : null}
        {card?.keywords ? <p className="text-sm text-muted">{card.keywords}</p> : null}
        {card ? (
          <>
            <div>
              <p className="text-xs tracking-[0.16em] text-subtle uppercase">Upright</p>
              <CardMeaningBlocks text={card.upright} empty="No upright meaning yet." />
            </div>
            <div>
              <p className="text-xs tracking-[0.16em] text-subtle uppercase">Reversed</p>
              <CardMeaningBlocks text={card.reversed} empty="No reversed meaning yet." />
            </div>
            <SourceProvenanceNote
              face={facing === "reversed" ? "down" : "up"}
              ownerId={ownerId}
              linkLabel="Learn more"
              recorded={{
                deckId: card.sourceDeckId,
                cardId: card.id,
                role: facing,
                text: facing === "reversed" ? card.reversed : card.upright,
                url: card.learnUrl,
              }}
            />
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
