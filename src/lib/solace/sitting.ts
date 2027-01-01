import { suitLabel } from "@/lib/cards/types";
import { shortImage, type CardOrigin, type ConversationOrigin } from "@/lib/solace/origin";

export type Sitting = { title: string; detail: string; source?: ConversationOrigin | null };

export function creatorCredit(creators: { name?: string; role?: string }[] | null | undefined) {
  const list = creators ?? [];
  const named = (role: RegExp) =>
    list
      .filter((item) => item.name && role.test(item.role ?? ""))
      .map((item) => item.name!.trim())
      .filter(Boolean);
  const author = named(/writ|author|text|book/i);
  const artist = named(/art|illustrat|paint|design/i);
  const used = new Set([...author, ...artist]);
  const other = list
    .filter((item) => item.name && !used.has(item.name.trim()))
    .map((item) => (item.role ? `${item.name!.trim()} (${item.role})` : item.name!.trim()));
  return { author: author.join(", "), artist: artist.join(", "), creators: other.join(", ") };
}

export const SOLACE_CONTEXT_LIMIT = 32000;

function lines(parts: Array<string | undefined | null>) {
  return parts
    .map((part) => part?.trim() ?? "")
    .filter(Boolean)
    .join("\n")
    .slice(0, SOLACE_CONTEXT_LIMIT);
}

export function cardSitting(input: {
  name: string;
  deckName?: string;
  collection?: string;
  author?: string;
  artist?: string;
  creators?: string;
  orientation?: string;
  suit?: string;
  rank?: string;
  keywords?: string;
  question?: string;
  notes?: string;
  meaning?: string;
  upright?: string;
  reversed?: string;
  websiteUrl?: string;
  videoUrl?: string;
  pulledAt?: string;
}): Sitting {
  const reversed = input.orientation === "reversed";
  return {
    title: input.name || "This card",
    detail: lines([
      input.name ? `Card: ${input.name}` : "",
      input.pulledAt ? `Drawn: ${input.pulledAt}` : "",
      input.deckName ? `Deck: ${input.deckName}` : "",
      input.collection ? `Collection: ${input.collection}` : "",
      input.author ? `Author: ${input.author}` : "",
      input.artist ? `Artist: ${input.artist}` : "",
      input.creators ? `Creators: ${input.creators}` : "",
      input.orientation ? `Orientation: ${input.orientation}` : "",
      input.suit ? `Suit: ${input.suit}` : "",
      input.rank ? `Rank: ${input.rank}` : "",
      input.keywords ? `Keywords: ${input.keywords}` : "",
      input.question ? `On their mind: ${input.question}` : "",
      input.notes ? `What they wrote: ${input.notes}` : "",
      input.meaning ? `Meaning kept with the entry: ${input.meaning}` : "",
      reversed ? (input.reversed ? `Reversed description: ${input.reversed}` : "") : input.upright ? `Upright description: ${input.upright}` : "",
      input.websiteUrl ? `Website: ${input.websiteUrl}` : "",
      input.videoUrl ? `Video: ${input.videoUrl}` : "",
    ]),
  };
}

/** The same card packet the single-card view hands to Chat with Solace. */
export function flipShare(input: {
  name: string;
  cardId: number;
  deckId: number | null;
  deckName?: string;
  collection?: string;
  author?: string;
  artist?: string;
  creators?: string;
  orientation: "upright" | "reversed";
  suit: string;
  rank: string;
  keywords: string;
  question?: string;
  upright?: string;
  reversed?: string;
  imageUrl?: string | null;
  pulledAt: string;
  readingId?: string | null;
}): Sitting & { source: CardOrigin } {
  const sitting = cardSitting({
    name: input.name,
    deckName: input.deckName,
    collection: input.collection,
    author: input.author,
    artist: input.artist,
    creators: input.creators,
    orientation: input.orientation,
    suit: suitLabel(input.suit),
    rank: input.rank,
    keywords: input.keywords,
    question: input.question,
    upright: input.upright,
    reversed: input.reversed,
    pulledAt: input.pulledAt,
  });
  return {
    ...sitting,
    source: {
      kind: "card",
      from: "flip",
      cardName: input.name,
      cardId: input.cardId,
      deckId: input.deckId,
      deckName: input.deckName ?? "",
      suit: input.suit,
      rank: input.rank,
      orientation: input.orientation,
      keywords: input.keywords,
      imageUrl: shortImage(input.imageUrl),
      pulledAt: input.pulledAt,
      question: input.question ?? "",
      meaning: input.orientation === "reversed" ? (input.reversed ?? "") : (input.upright ?? ""),
      readingId: input.readingId ?? null,
    },
  };
}

export function dreamSitting(input: {
  title?: string;
  dreamedOn?: string;
  dreamedTime?: string;
  body?: string;
  websiteUrl?: string;
  videoUrl?: string;
}): Sitting {
  return {
    title: input.title?.trim() || "A dream",
    detail: lines([
      input.dreamedOn ? `Dreamed: ${input.dreamedOn}${input.dreamedTime ? ` ${input.dreamedTime}` : ""}` : "",
      input.body,
      input.websiteUrl ? `Website: ${input.websiteUrl}` : "",
      input.videoUrl ? `Video: ${input.videoUrl}` : "",
    ]),
  };
}

export function ritualSitting(input: {
  title?: string;
  heldOn?: string;
  heldTime?: string;
  body?: string;
  websiteUrl?: string;
  videoUrl?: string;
}): Sitting {
  return {
    title: input.title?.trim() || "A ritual",
    detail: lines([
      input.heldOn ? `Held: ${input.heldOn}${input.heldTime ? ` ${input.heldTime}` : ""}` : "",
      input.body,
      input.websiteUrl ? `Website: ${input.websiteUrl}` : "",
      input.videoUrl ? `Video: ${input.videoUrl}` : "",
    ]),
  };
}

export function personalSitting(input: {
  title?: string;
  writtenOn?: string;
  writtenTime?: string;
  body?: string;
  websiteUrl?: string;
  videoUrl?: string;
}): Sitting {
  return {
    title: input.title?.trim() || "A note",
    detail: lines([
      input.writtenOn ? `Written: ${input.writtenOn}${input.writtenTime ? ` ${input.writtenTime}` : ""}` : "",
      input.body,
      input.websiteUrl ? `Website: ${input.websiteUrl}` : "",
      input.videoUrl ? `Video: ${input.videoUrl}` : "",
    ]),
  };
}

export function sittingFromOrigin(origin: ConversationOrigin | null | undefined): Sitting | null {
  if (!origin) return null;
  if (origin.kind === "dream") return { ...dreamSitting({ title: origin.title }), source: origin };
  if (origin.kind === "ritual") return { ...ritualSitting({ title: origin.title }), source: origin };
  if (origin.kind === "personal") return { ...personalSitting({ title: origin.title }), source: origin };
  if (origin.kind !== "card") return null;
  return {
    ...cardSitting({
      name: origin.cardName,
      deckName: origin.deckName,
      orientation: origin.orientation,
      suit: origin.suit ? suitLabel(origin.suit) : "",
      rank: origin.rank,
      keywords: origin.keywords,
      question: origin.question,
      meaning: origin.meaning,
      pulledAt: origin.pulledAt,
    }),
    source: origin,
  };
}
