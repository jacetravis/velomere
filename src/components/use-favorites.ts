"use client";

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { listCards, listResolvedCards } from "@/lib/cards/server";
import { favoritesOf, retargetFavorites, withSourcePictures } from "@/lib/collections/favorites";
import { useJournal } from "@/lib/journal/store";

export function useFavoritesQuery(enabled: boolean) {
  const curated = useJournal((state) => state.curated);
  const replaceFavorites = useJournal((state) => state.replaceFavorites);
  const refs = favoritesOf(curated);
  const query = useQuery({
    queryKey: ["cards", "favorites", refs.map((ref) => `${ref.deckId}:${ref.cardId}:${ref.cardKey}`).join(",")],
    queryFn: async () => {
      if (!refs.length) return { cards: [], missing: [], moved: [] };
      const resolved = await listResolvedCards({ data: { refs } });
      const needs = [...new Set(resolved.cards.filter((card) => !card.imageUrl && card.sourceDeckId > 0).map((card) => card.sourceDeckId))];
      if (!needs.length) return resolved;
      const loaded = await Promise.all(
        needs.map(async (deckId) => {
          try {
            return await listCards({ data: { deckId } });
          } catch {
            return [];
          }
        }),
      );
      const pictures = new Map<number, string | null>();
      for (const cards of loaded) {
        for (const card of cards) pictures.set(card.id, card.imageUrl);
      }
      return { ...resolved, cards: withSourcePictures(resolved.cards, pictures) };
    },
    enabled,
  });
  const moved = query.data?.moved;
  useEffect(() => {
    if (!moved?.length) return;
    replaceFavorites(retargetFavorites(useJournal.getState().curated, moved));
  }, [moved, replaceFavorites]);
  return { refs, ...query };
}
