import { cleanWebsite } from "@/lib/links";

/** Portable creator record carried beside a deck. Not card text, not a journal. */
export const ABOUT_SCHEMA = "ttos-deck-about/1" as const;

export type AboutOrigin = "creator" | "researched";

export type AboutCreator = {
  name: string;
  role: string;
  portrait?: string;
  biography?: string;
};

export type AboutDeckInfo = {
  title?: string;
  description?: string;
  descriptionOrigin?: AboutOrigin;
  inspiration?: string;
  inspirationOrigin?: AboutOrigin;
  tradition?: string;
  published?: string;
  edition?: string;
  cardCount?: number;
  companions?: string;
  guidebook?: string;
};

export type AboutLinkKind =
  | "website"
  | "youtube"
  | "instagram"
  | "tiktok"
  | "facebook"
  | "kickstarter"
  | "patreon"
  | "store"
  | "other";

export type AboutLink = {
  kind: AboutLinkKind;
  url: string;
  label?: string;
  origin?: AboutOrigin;
  sourceUrl?: string;
  verifiedOn?: string;
};

export type AboutContact = {
  kind: "email" | "page" | "other";
  value: string;
  label?: string;
  origin?: AboutOrigin;
  sourceUrl?: string;
  verifiedOn?: string;
};

/** 1 direct store, 2 official crowdfunding, 3 authorized publisher, 4 verified retailer. */
export type AboutPurchase = {
  rank: 1 | 2 | 3 | 4;
  url: string;
  label?: string;
  origin?: AboutOrigin;
  sourceUrl?: string;
  verifiedOn?: string;
};

export type AboutSource = {
  url: string;
  note?: string;
  verifiedOn?: string;
};

export type DeckAbout = {
  schema: typeof ABOUT_SCHEMA;
  creators: AboutCreator[];
  publisher?: string;
  deck: AboutDeckInfo;
  links: AboutLink[];
  contacts: AboutContact[];
  purchaseLinks: AboutPurchase[];
  sources: AboutSource[];
};

const LINK_KINDS = new Set<AboutLinkKind>([
  "website",
  "youtube",
  "instagram",
  "tiktok",
  "facebook",
  "kickstarter",
  "patreon",
  "store",
  "other",
]);

const LINK_LABEL: Record<AboutLinkKind, string> = {
  website: "Website",
  youtube: "YouTube",
  instagram: "Instagram",
  tiktok: "TikTok",
  facebook: "Facebook",
  kickstarter: "Kickstarter",
  patreon: "Patreon",
  store: "Store",
  other: "Page",
};

export function linkKindLabel(kind: AboutLinkKind): string {
  return LINK_LABEL[kind];
}

export const EXAMPLE_DECK_ABOUT: DeckAbout = {
  schema: ABOUT_SCHEMA,
  creators: [
    {
      name: "Example Author",
      role: "author",
      biography: "A short creator-provided biography.",
      portrait: "https://example.com/portrait.jpg",
    },
    { name: "Example Artist", role: "artist" },
  ],
  publisher: "Example Press",
  deck: {
    title: "Example Deck",
    description: "Creator-provided description of the deck.",
    descriptionOrigin: "creator",
    inspiration: "A note on the work's sources, written by the creator.",
    inspirationOrigin: "creator",
    tradition: "Tarot",
    published: "2020",
    edition: "First printing",
    cardCount: 78,
    companions: "Example companion guide",
    guidebook: "Bound guidebook, first edition",
  },
  links: [{ kind: "website", url: "https://example.com", label: "Official site", origin: "creator" }],
  contacts: [{ kind: "email", value: "studio@example.com", label: "Studio" }],
  purchaseLinks: [{ rank: 1, url: "https://example.com/shop", label: "Purchase original deck", origin: "creator" }],
  sources: [{ url: "https://example.com/about", note: "Creator site", verifiedOn: "2026-12-22" }],
};

function text(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\u0000/g, "").trim().slice(0, max);
}

function origin(value: unknown): AboutOrigin | undefined {
  return value === "creator" || value === "researched" ? value : undefined;
}

function day(value: unknown): string | undefined {
  const raw = text(value, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : undefined;
}

function httpUrl(value: unknown): string | null {
  return cleanWebsite(text(value, 2000));
}

function portrait(value: unknown): string | undefined {
  const raw = text(value, 120_000);
  if (!raw) return undefined;
  if (/^data:image\/(?:png|jpeg|jpg|webp);base64,[a-z0-9+/=\s]+$/i.test(raw) && raw.length <= 120_000) {
    return raw.replace(/\s/g, "");
  }
  return httpUrl(raw) ?? undefined;
}

function email(value: unknown): string | null {
  const raw = text(value, 120);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw)) return null;
  return raw;
}

export function emptyAbout(): DeckAbout {
  return {
    schema: ABOUT_SCHEMA,
    creators: [],
    deck: {},
    links: [],
    contacts: [],
    purchaseLinks: [],
    sources: [],
  };
}

export function isAboutEmpty(about: DeckAbout | null | undefined): boolean {
  if (!about) return true;
  const deck = about.deck ?? {};
  return (
    about.creators.length === 0 &&
    !about.publisher &&
    !deck.title &&
    !deck.description &&
    !deck.inspiration &&
    !deck.tradition &&
    !deck.published &&
    !deck.edition &&
    deck.cardCount == null &&
    !deck.companions &&
    !deck.guidebook &&
    about.links.length === 0 &&
    about.contacts.length === 0 &&
    about.purchaseLinks.length === 0 &&
    about.sources.length === 0
  );
}

/** Drop unsafe URLs. A wrong schema is refused whole. A usable document is returned even if some links were removed. */
export function cleanDeckAbout(value: unknown): { about: DeckAbout | null; dropped: number } {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { about: null, dropped: 0 };
  const raw = value as Record<string, unknown>;
  if (raw.schema != null && raw.schema !== ABOUT_SCHEMA) return { about: null, dropped: 0 };
  let dropped = 0;
  const creators: AboutCreator[] = [];
  if (Array.isArray(raw.creators)) {
    for (const item of raw.creators) {
      if (creators.length >= 12) break;
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const name = text(row.name, 120);
      const role = text(row.role, 40);
      if (!name) continue;
      const biography = text(row.biography, 4000);
      const face = portrait(row.portrait);
      if (row.portrait && !face) dropped += 1;
      creators.push({
        name,
        role: role || "contributor",
        ...(face ? { portrait: face } : {}),
        ...(biography ? { biography } : {}),
      });
    }
  }
  const publisher = text(raw.publisher, 160);
  const deckRaw = raw.deck && typeof raw.deck === "object" && !Array.isArray(raw.deck) ? (raw.deck as Record<string, unknown>) : {};
  const countRaw = deckRaw.cardCount;
  const countNum = typeof countRaw === "number" ? countRaw : Number(countRaw);
  const cardCount = Number.isInteger(countNum) && countNum > 0 && countNum <= 500 ? countNum : undefined;
  const description = text(deckRaw.description, 4000);
  const inspiration = text(deckRaw.inspiration, 4000);
  const deck: AboutDeckInfo = {
    ...(text(deckRaw.title, 160) ? { title: text(deckRaw.title, 160) } : {}),
    ...(description ? { description, ...(origin(deckRaw.descriptionOrigin) ? { descriptionOrigin: origin(deckRaw.descriptionOrigin) } : {}) } : {}),
    ...(inspiration ? { inspiration, ...(origin(deckRaw.inspirationOrigin) ? { inspirationOrigin: origin(deckRaw.inspirationOrigin) } : {}) } : {}),
    ...(text(deckRaw.tradition, 160) ? { tradition: text(deckRaw.tradition, 160) } : {}),
    ...(text(deckRaw.published, 40) ? { published: text(deckRaw.published, 40) } : {}),
    ...(text(deckRaw.edition, 80) ? { edition: text(deckRaw.edition, 80) } : {}),
    ...(cardCount ? { cardCount } : {}),
    ...(text(deckRaw.companions, 500) ? { companions: text(deckRaw.companions, 500) } : {}),
    ...(text(deckRaw.guidebook, 500) ? { guidebook: text(deckRaw.guidebook, 500) } : {}),
  };
  const links: AboutLink[] = [];
  if (Array.isArray(raw.links)) {
    for (const item of raw.links) {
      if (links.length >= 24) break;
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const kind = LINK_KINDS.has(row.kind as AboutLinkKind) ? (row.kind as AboutLinkKind) : "other";
      const url = httpUrl(row.url);
      if (!url) {
        if (text(row.url, 20)) dropped += 1;
        continue;
      }
      const sourceUrl = httpUrl(row.sourceUrl);
      if (row.sourceUrl && !sourceUrl) dropped += 1;
      const label = text(row.label, 80);
      links.push({
        kind,
        url,
        ...(label ? { label } : {}),
        ...(origin(row.origin) ? { origin: origin(row.origin) } : {}),
        ...(sourceUrl ? { sourceUrl } : {}),
        ...(day(row.verifiedOn) ? { verifiedOn: day(row.verifiedOn) } : {}),
      });
    }
  }
  const contacts: AboutContact[] = [];
  if (Array.isArray(raw.contacts)) {
    for (const item of raw.contacts) {
      if (contacts.length >= 12) break;
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const kind = row.kind === "email" || row.kind === "page" || row.kind === "other" ? row.kind : "other";
      const value = kind === "email" ? email(row.value) : kind === "page" ? httpUrl(row.value) : text(row.value, 200);
      if (!value) {
        if (text(row.value, 20)) dropped += 1;
        continue;
      }
      const sourceUrl = httpUrl(row.sourceUrl);
      if (row.sourceUrl && !sourceUrl) dropped += 1;
      const label = text(row.label, 80);
      contacts.push({
        kind,
        value,
        ...(label ? { label } : {}),
        ...(origin(row.origin) ? { origin: origin(row.origin) } : {}),
        ...(sourceUrl ? { sourceUrl } : {}),
        ...(day(row.verifiedOn) ? { verifiedOn: day(row.verifiedOn) } : {}),
      });
    }
  }
  const purchaseLinks: AboutPurchase[] = [];
  if (Array.isArray(raw.purchaseLinks)) {
    for (const item of raw.purchaseLinks) {
      if (purchaseLinks.length >= 8) break;
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const rankNum = Number(row.rank);
      const rank = rankNum === 1 || rankNum === 2 || rankNum === 3 || rankNum === 4 ? rankNum : null;
      const url = httpUrl(row.url);
      if (!rank || !url) {
        if (text(row.url, 20) || row.rank != null) dropped += 1;
        continue;
      }
      const sourceUrl = httpUrl(row.sourceUrl);
      if (row.sourceUrl && !sourceUrl) dropped += 1;
      const label = text(row.label, 80);
      purchaseLinks.push({
        rank,
        url,
        ...(label ? { label } : {}),
        ...(origin(row.origin) ? { origin: origin(row.origin) } : {}),
        ...(sourceUrl ? { sourceUrl } : {}),
        ...(day(row.verifiedOn) ? { verifiedOn: day(row.verifiedOn) } : {}),
      });
    }
  }
  purchaseLinks.sort((a, b) => a.rank - b.rank);
  const sources: AboutSource[] = [];
  if (Array.isArray(raw.sources)) {
    for (const item of raw.sources) {
      if (sources.length >= 16) break;
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const url = httpUrl(row.url);
      if (!url) {
        if (text(row.url, 20)) dropped += 1;
        continue;
      }
      const note = text(row.note, 240);
      sources.push({
        url,
        ...(note ? { note } : {}),
        ...(day(row.verifiedOn) ? { verifiedOn: day(row.verifiedOn) } : {}),
      });
    }
  }
  return {
    about: {
      schema: ABOUT_SCHEMA,
      creators,
      ...(publisher ? { publisher } : {}),
      deck,
      links,
      contacts,
      purchaseLinks,
      sources,
    },
    dropped,
  };
}

export function cleanAboutMap(value: unknown): Record<string, DeckAbout> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const next: Record<string, DeckAbout> = {};
  for (const [key, item] of Object.entries(value)) {
    if (!/^\d{1,12}$/.test(key)) continue;
    const cleaned = cleanDeckAbout(item).about;
    if (cleaned && !isAboutEmpty(cleaned)) next[key] = cleaned;
  }
  return next;
}

export type AboutAction = {
  href: string;
  label: string;
};

/** Direct store, then crowdfunding, then publisher, then retailer. Otherwise the creator site or contact page. */
export function aboutSupportAction(about: DeckAbout | null | undefined): AboutAction | null {
  if (!about) return null;
  const purchase = [...about.purchaseLinks].sort((a, b) => a.rank - b.rank)[0];
  if (purchase) {
    const label =
      purchase.label ||
      (purchase.rank === 1
        ? "Purchase original deck"
        : purchase.rank === 2
          ? "Official campaign"
          : purchase.rank === 3
            ? "Publisher"
            : "Authorized retailer");
    return { href: purchase.url, label };
  }
  const site = about.links.find((item) => item.kind === "website");
  if (site) return { href: site.url, label: "Creator website" };
  const page = about.contacts.find((item) => item.kind === "page");
  if (page) return { href: page.value, label: "Contact the creator" };
  return null;
}

/** Server copy wins when it has content. A local copy fills a gap. Neither overwrites the other. */
export function preferAbout(server: DeckAbout | null | undefined, local: DeckAbout | null | undefined): DeckAbout | null {
  if (server && !isAboutEmpty(server)) return server;
  if (local && !isAboutEmpty(local)) return local;
  return server ?? local ?? null;
}
