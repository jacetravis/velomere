"use client";

import { Star } from "lucide-react";
import { toast } from "sonner";
import {
  FAVORITES_FULL_MESSAGE,
  isFavorited,
  type FavoriteRef,
} from "@/lib/collections/favorites";
import { useJournal } from "@/lib/journal/store";
import { cn } from "@/lib/utils";

export function FavoriteStar({
  deckId,
  cardId,
  catalogSlug = null,
  cardKey,
  name,
  className,
}: Omit<FavoriteRef, "catalogSlug"> & { catalogSlug?: string | null; className?: string }) {
  const curated = useJournal((state) => state.curated);
  const toggleFavorite = useJournal((state) => state.toggleFavorite);
  if (!Number.isInteger(deckId) || deckId <= 0 || !Number.isInteger(cardId) || cardId <= 0) return null;
  const on = isFavorited(curated, deckId, cardId);
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? "Remove from Favorites" : "Add to Favorites"}
      className={cn(
        "absolute top-3 right-16 z-30 flex size-11 items-center justify-center rounded-full bg-black/55 text-white shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70",
        className,
      )}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const status = toggleFavorite({ deckId, cardId, catalogSlug, cardKey, name });
        if (status === "full") toast(FAVORITES_FULL_MESSAGE);
      }}
    >
      <Star className="size-5" fill={on ? "currentColor" : "none"} strokeWidth={1.6} />
    </button>
  );
}
