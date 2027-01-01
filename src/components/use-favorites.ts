"use client";

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { listResolvedCards } from "@/lib/cards/server";
import { favoritesOf, retargetFavorites } from "@/lib/collections/favorites";
import { useJournal } from "@/lib/journal/store";

export function useFavoritesQuery(enabled: boolean) {
  const curated = useJournal((state) => state.curated);
  const replaceFavorites = useJournal((state) => state.replaceFavorites);
  const refs = favoritesOf(curated);
  const query = useQuery({
    queryKey: ["cards", "favorites", refs.map((ref) => `${ref.deckId}:${ref.cardId}:${ref.cardKey}`).join(",")],
    queryFn: () => (refs.length ? listResolvedCards({ data: { refs } }) : Promise.resolve({ cards: [], missing: [], moved: [] })),
    enabled,
  });
  const moved = query.data?.moved;
  useEffect(() => {
    if (!moved?.length) return;
    replaceFavorites(retargetFavorites(useJournal.getState().curated, moved));
  }, [moved, replaceFavorites]);
  return { refs, ...query };
}
