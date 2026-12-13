import type { ExtractedPage } from "./extract.ts";

export type ReferenceCard = { id: string; name: string; suit: string; rank: string };

export type ReferenceMatch = {
  cardId: string;
  page: number;
  quote: string;
  certainty: "supported" | "uncertain";
};

function usableName(name: string) {
  const trimmed = name.trim();
  if (trimmed.length < 3) return "";
  if (/^card\s+\d{3,}$/i.test(trimmed)) return "";
  return trimmed.toLowerCase();
}

/** Match supplied pages to cards by their own names. Nothing is forced into a tarot suit. */
export function matchReferences(cards: readonly ReferenceCard[], pages: readonly ExtractedPage[]): ReferenceMatch[] {
  const hits: ReferenceMatch[] = [];
  for (const page of pages) {
    const text = page.text.toLowerCase();
    const named = cards.filter((card) => {
      const name = usableName(card.name);
      return name.length > 0 && text.includes(name);
    });
    for (const card of named) {
      const name = card.name.trim();
      const at = page.text.toLowerCase().indexOf(name.toLowerCase());
      const quote = page.text.slice(Math.max(0, at), Math.min(page.text.length, at + name.length + 80)).trim();
      hits.push({
        cardId: card.id,
        page: page.page,
        quote: quote.slice(0, 180),
        certainty: named.length === 1 ? "supported" : "uncertain",
      });
    }
  }
  return hits.slice(0, 200);
}
