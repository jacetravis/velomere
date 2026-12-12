import { safeSourceUrl, type Evidence } from "./study-core.ts";

export type CollectionClaim = { value: string; sourceUrl: string };
export type CardReference = { name: string; url: string; note: string; artworkKey?: string };

export type CollectionContext = {
  identity: CollectionClaim | null;
  alternatives: CollectionClaim[];
  artist: CollectionClaim | null;
  publisher: CollectionClaim | null;
  edition: CollectionClaim | null;
  website: CollectionClaim | null;
  guidebook: CollectionClaim | null;
  sources: Evidence[];
  cards: CardReference[];
};

const claimKeys = ["identity", "artist", "publisher", "edition", "website", "guidebook"] as const;

/** Collection research can cover a whole deck. A single card still sees only a small selection. */
export const COLLECTION_SOURCE_CAP = 120;
const CARD_CONTEXT_CAP = 12;

export function emptyCollection(): CollectionContext {
  return {
    identity: null,
    alternatives: [],
    artist: null,
    publisher: null,
    edition: null,
    website: null,
    guidebook: null,
    sources: [],
    cards: [],
  };
}

function cleanEvidence(list: readonly Evidence[]): Evidence[] {
  const sources: Evidence[] = [];
  const seen = new Set<string>();
  for (const source of list) {
    const url = safeSourceUrl(source?.url);
    if (!url || seen.has(url) || typeof source?.title !== "string" || !source.title.trim()) continue;
    seen.add(url);
    sources.push({
      url,
      title: source.title.trim().slice(0, 200),
      scope: source.scope === "exact-deck" ? "exact-deck" : "general",
    });
  }
  return sources;
}

/** Fresh and protected URLs are kept ahead of older uncited ones. */
export function mergeEvidence(
  saved: readonly Evidence[],
  fresh: readonly Evidence[] = [],
  cap = COLLECTION_SOURCE_CAP,
): Evidence[] {
  const protect = new Set(
    fresh.map((source) => safeSourceUrl(source?.url)).filter((url): url is string => Boolean(url)),
  );
  const cleaned = cleanEvidence([...fresh, ...saved]);
  const kept = cleaned.filter((source) => protect.has(source.url));
  for (const source of cleaned) {
    if (kept.length >= cap) break;
    if (!kept.some((item) => item.url === source.url)) kept.push(source);
  }
  return kept.slice(0, cap);
}

function citedUrls(context: CollectionContext): string[] {
  const urls = [
    context.identity?.sourceUrl,
    context.artist?.sourceUrl,
    context.publisher?.sourceUrl,
    context.edition?.sourceUrl,
    context.website?.sourceUrl,
    context.guidebook?.sourceUrl,
    ...context.alternatives.map((item) => item.sourceUrl),
    ...context.cards.map((item) => item.url),
  ];
  return urls.filter((url): url is string => Boolean(url));
}

function asClaim(raw: unknown, evidence: readonly Evidence[], website = false): CollectionClaim | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as { value?: unknown; sourceUrl?: unknown };
  const value = typeof row.value === "string" ? row.value.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  const sourceUrl = safeSourceUrl(row.sourceUrl);
  if (!value || !sourceUrl || !evidence.some((source) => source.url === sourceUrl)) return null;
  if (website && safeSourceUrl(value) !== sourceUrl) return null;
  return { value: website ? sourceUrl : value, sourceUrl };
}

function readRefs(raw: unknown, evidence: readonly Evidence[]): CardReference[] {
  if (!raw || typeof raw !== "object") return [];
  const list = (raw as { cardRefs?: unknown }).cardRefs;
  if (!Array.isArray(list)) return [];
  const refs: CardReference[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const row = item as { name?: unknown; url?: unknown; note?: unknown };
    const name = typeof row.name === "string" ? row.name.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    const url = safeSourceUrl(row.url);
    const note = typeof row.note === "string" ? row.note.replace(/\s+/g, " ").trim().slice(0, 400) : "";
    const artworkKey = typeof (row as { artworkKey?: unknown }).artworkKey === "string"
      ? (row as { artworkKey: string }).artworkKey.trim().slice(0, 80)
      : "";
    if (!name || !url || !evidence.some((source) => source.url === url)) continue;
    refs.push({ name, url, note, ...(artworkKey ? { artworkKey } : {}) });
  }
  return refs;
}

function sameClaim(left: CollectionClaim | null, right: CollectionClaim) {
  return left?.value.trim().toLowerCase() === right.value.trim().toLowerCase() && left.sourceUrl === right.sourceUrl;
}

/** Keep the first sourced claim. A later unsourced or conflicting guess does not replace it. */
export function mergeCollection(
  previous: CollectionContext,
  raw: unknown,
  evidence: readonly Evidence[],
  card?: { artworkKey: string; names: readonly string[] },
): CollectionContext {
  const next = emptyCollection();
  next.identity = previous.identity;
  next.artist = previous.artist;
  next.publisher = previous.publisher;
  next.edition = previous.edition;
  next.website = previous.website;
  next.guidebook = previous.guidebook;
  next.alternatives = [...previous.alternatives];
  const incoming = cleanEvidence(evidence);
  const cite = new Set([...citedUrls(previous), ...incoming.map((source) => source.url)]);
  const protectedSources = cleanEvidence([
    ...incoming,
    ...previous.sources.filter((source) => cite.has(safeSourceUrl(source.url) ?? "")),
  ]);
  const rest = previous.sources.filter((source) => !cite.has(safeSourceUrl(source.url) ?? ""));
  next.sources = mergeEvidence(rest, protectedSources, COLLECTION_SOURCE_CAP);
  next.cards = [...previous.cards];
  const bag = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  for (const key of claimKeys) {
    const claim = asClaim(bag[key], next.sources, key === "website");
    if (!claim) continue;
    if (!next[key]) {
      next[key] = claim;
      continue;
    }
    if (sameClaim(next[key], claim)) continue;
    if (key === "identity" && next.alternatives.length < 4 && !next.alternatives.some((item) => sameClaim(item, claim))) {
      next.alternatives.push(claim);
    }
  }
  if (Array.isArray(bag.alternatives)) {
    for (const item of bag.alternatives) {
      const claim = asClaim(item, next.sources);
      if (!claim || next.alternatives.length >= 4) continue;
      if (sameClaim(next.identity, claim) || next.alternatives.some((entry) => sameClaim(entry, claim))) continue;
      next.alternatives.push(claim);
    }
  }
  const names = (card?.names ?? []).map((name) => name.trim().toLowerCase()).filter(Boolean);
  for (const ref of readRefs(bag, next.sources)) {
    const known = names.includes(ref.name.trim().toLowerCase());
    const stamped = known && card ? { ...ref, artworkKey: card.artworkKey } : ref;
    const duplicate = next.cards.some((item) => item.url === stamped.url && item.name.trim().toLowerCase() === stamped.name.trim().toLowerCase());
    if (duplicate || next.cards.length >= 80) continue;
    next.cards.push(stamped);
  }
  return next;
}

export function collectionCoversCard(context: CollectionContext, card: { artworkKey: string; name: string }): boolean {
  if ((!context.identity && !context.artist) || context.sources.length === 0) return false;
  const name = card.name.trim().toLowerCase();
  const placeholder = /^card\s+\d{3,}$/i.test(card.name.trim());
  return context.cards.some((ref) => {
    if (ref.artworkKey && ref.artworkKey === card.artworkKey) return true;
    return !placeholder && name.length > 0 && ref.name.trim().toLowerCase() === name;
  });
}

export function forgetArtwork(context: CollectionContext, artworkKey: string): CollectionContext {
  if (!artworkKey) return context;
  return { ...context, cards: context.cards.filter((ref) => ref.artworkKey !== artworkKey) };
}

export function evidenceForCard(context: CollectionContext, card: { artworkKey: string; name: string }): Evidence[] {
  const urls: string[] = [];
  const add = (url: string | undefined) => {
    if (url && !urls.includes(url)) urls.push(url);
  };
  for (const claim of [context.identity, context.artist, context.publisher, context.edition, context.website, context.guidebook, ...context.alternatives]) {
    add(claim?.sourceUrl);
  }
  const name = card.name.trim().toLowerCase();
  const placeholder = /^card\s+\d{3,}$/i.test(card.name.trim());
  for (const ref of context.cards) {
    const named = !placeholder && name.length > 0 && ref.name.trim().toLowerCase() === name;
    if (ref.artworkKey === card.artworkKey || named) add(ref.url);
  }
  return context.sources.filter((source) => urls.includes(source.url)).slice(0, CARD_CONTEXT_CAP);
}

export function formatCollection(context: CollectionContext, focus?: { artworkKey: string; name: string }): string {
  const lines: string[] = [];
  const line = (label: string, claim: CollectionClaim | null) => {
    if (claim) lines.push(`${label}: ${claim.value} (${claim.sourceUrl})`);
  };
  line("Likely deck", context.identity);
  if (context.alternatives.length) lines.push(`Other possible decks: ${context.alternatives.map((item) => item.value).join("; ")}`);
  line("Artist", context.artist);
  line("Publisher", context.publisher);
  line("Edition", context.edition);
  line("Official website", context.website);
  line("Guidebook", context.guidebook);
  const name = focus?.name.trim().toLowerCase() ?? "";
  const placeholder = /^card\s+\d{3,}$/i.test(focus?.name ?? "");
  const refs = focus
    ? context.cards.filter((ref) => ref.artworkKey === focus.artworkKey || (!placeholder && name.length > 0 && ref.name.trim().toLowerCase() === name))
    : context.cards.slice(0, 4);
  if (refs.length) {
    lines.push("Sources for this card:");
    for (const ref of refs.slice(0, 4)) lines.push(`- ${ref.name}: ${ref.url}${ref.note ? ` — ${ref.note}` : ""}`);
  }
  const hidden = context.cards.length - refs.length;
  if (hidden > 0) lines.push(`${hidden} other saved card sources were left out of this request.`);
  if (!lines.length) return "No collection research is saved yet. Unknown stays unknown.";
  return `${lines.join("\n")}\nUnknown fields were not guessed. Cite these addresses only; do not invent others.`;
}

export function collectionFromJson(raw: string | null | undefined): CollectionContext {
  if (!raw) return emptyCollection();
  try {
    const parsed = JSON.parse(raw) as { sources?: Evidence[]; cards?: unknown; cardRefs?: unknown };
    const sources = mergeEvidence([], Array.isArray(parsed?.sources) ? parsed.sources : [], COLLECTION_SOURCE_CAP);
    const cardRefs = Array.isArray(parsed.cardRefs) ? parsed.cardRefs : parsed.cards;
    return mergeCollection(emptyCollection(), { ...parsed, cardRefs }, sources);
  } catch {
    return emptyCollection();
  }
}
