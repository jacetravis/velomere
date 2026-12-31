import { isDeveloperEmail } from "@/lib/auth/developer";

/** Built-in library decks. Faces live in public/cards/catalog. They stay locked. */
export const DEFAULT_LIBRARY_SLUG = "rider-waite-smith";
/** The automatic table deck this one replaced. */
export const REPLACED_DEFAULT_SLUG = "ttos-chromatic-calibration";
/** Decks no longer part of the default standard library. */
export const RETIRED_LIBRARY_SLUGS = ["this-might-hurt", "etteilla-ii-pussey", "etteilla-ii-orsini", "etteilla-iii-1870"] as const;
/** Standard decks installed only for the developer account. */
export const DEVELOPER_ONLY_LIBRARY_SLUGS = ["thoth"] as const;

export const LIBRARY = [
  {
    slug: "rider-waite-smith",
    name: "Rider–Waite–Smith",
    aliases: ["Rider-Waite-Smith", "Rider–Waite–Smith"],
    back: "/cards/catalog/rider-waite-smith/back.jpg?v=7",
    suits: ["major", "wands", "cups", "swords", "pentacles"],
    look: {
      edge: 53,
      edgeColor: 0,
      edgeSat: 70,
      edgeLight: 67,
      cardThickness: 75,
      cardRadius: 5,
      cardWidth: 59,
      cardLength: 60,
      cardLocked: true,
      cardTemplate: "long-tarot" as const,
      backX: 0,
      backY: 0,
      backScale: 100,
      backRotate: 0,
    },
  },
  {
    slug: "visconti-sforza",
    name: "Visconti–Sforza",
    aliases: ["Visconti-Sforza", "Visconti Sforza"],
    back: "/cards/catalog/visconti-sforza/back.jpg?v=7",
    suits: ["major", "cups", "pentacles", "swords", "wands"],
    look: {
      edge: 25,
      edgeColor: 0,
      edgeSat: 70,
      edgeLight: 28,
      cardThickness: 75,
      cardRadius: 4,
      cardWidth: 55,
      cardLength: 67,
      cardLocked: true,
      cardTemplate: "long-tarot" as const,
      backX: 0,
      backY: 0,
      backScale: 100,
      backRotate: 0,
    },
  },
  {
    slug: "sola-busca",
    name: "Sola Busca",
    aliases: ["Sola Busca"],
    back: "/cards/catalog/sola-busca/back.jpg?v=7",
    suits: ["major", "batons", "cups", "swords", "pentacles"],
    look: {
      edge: 0,
      edgeColor: 0,
      edgeSat: 80,
      edgeLight: 90,
      cardThickness: 75,
      cardRadius: 4,
      cardWidth: 55,
      cardLength: 63,
      cardLocked: true,
      cardTemplate: "long-tarot" as const,
      backX: 0,
      backY: 0,
      backScale: 100,
      backRotate: 0,
    },
  },
  {
    slug: "marseille-dodal",
    name: "Tarot de Marseille — Jean Dodal",
    aliases: ["Jean Dodal", "Marseille — Jean Dodal"],
    back: "/cards/catalog/marseille-dodal/back.jpg?v=7",
    suits: ["major", "batons", "cups", "swords", "pentacles"],
    look: {
      edge: 4,
      edgeColor: 0,
      edgeSat: 50,
      edgeLight: 90,
      cardThickness: 75,
      cardRadius: 4,
      cardWidth: 55,
      cardLength: 63,
      cardLocked: true,
      cardTemplate: "long-tarot" as const,
      backX: 1,
      backY: 2,
      backScale: 108,
      backRotate: 0,
    },
  },
  {
    slug: "marseille",
    name: "Tarot de Besançon — Lequart",
    aliases: ["Marseille", "Tarot de Marseille", "Besançon", "Besancon"],
    back: "/cards/catalog/marseille/back.jpg?v=7",
    suits: ["major", "cups", "batons", "epees", "deniers"],
    look: {
      edge: 4,
      edgeColor: 0,
      edgeSat: 50,
      edgeLight: 90,
      cardThickness: 75,
      cardRadius: 4,
      cardWidth: 55,
      cardLength: 65,
      cardLocked: true,
      cardTemplate: "long-tarot" as const,
      backX: 2,
      backY: 0,
      backScale: 107,
      backRotate: 1,
    },
  },
  {
    slug: "florentine-minchiate",
    name: "Florentine Minchiate — Baragioli",
    aliases: ["Florentine Minchiate", "Minchiate"],
    back: "/cards/catalog/florentine-minchiate/back.jpg?v=7",
    suits: ["major", "batons", "cups", "swords", "pentacles"],
    look: {
      edge: 4,
      edgeColor: 0,
      edgeSat: 50,
      edgeLight: 90,
      cardThickness: 75,
      cardRadius: 4,
      cardWidth: 55,
      cardLength: 58,
      cardLocked: true,
      cardTemplate: "long-tarot" as const,
      backX: 0,
      backY: 0,
      backScale: 103,
      backRotate: 0,
    },
  },
  {
    slug: "etteilla-i-basan",
    name: "Grand Etteilla I — Basan",
    aliases: ["Etteilla I — Basan"],
    back: "/cards/catalog/etteilla-i-basan/back.jpg?v=7",
    suits: ["major", "batons", "cups", "swords", "pentacles"],
    look: {
      edge: 4,
      edgeColor: 0,
      edgeSat: 50,
      edgeLight: 77,
      cardThickness: 90,
      cardRadius: 4,
      cardWidth: 55,
      cardLength: 65,
      cardLocked: true,
      cardTemplate: "long-tarot" as const,
      backX: 0,
      backY: 0,
      backScale: 101,
      backRotate: 0,
    },
  },
  {
    slug: "etteilla-i-grimaud",
    name: "Grand Etteilla I — Grimaud",
    aliases: ["Etteilla I — Grimaud"],
    back: "/cards/catalog/etteilla-i-grimaud/back.jpg?v=7",
    suits: ["major", "batons", "cups", "swords", "pentacles"],
    look: {
      edge: 4,
      edgeColor: 0,
      edgeSat: 50,
      edgeLight: 73,
      cardThickness: 90,
      cardRadius: 4,
      cardWidth: 55,
      cardLength: 62,
      cardLocked: true,
      cardTemplate: "long-tarot" as const,
      backX: 0,
      backY: 0,
      backScale: 100,
      backRotate: 0,
    },
  },
  {
    slug: "thoth",
    name: "Thoth",
    aliases: ["Thoth"],
    back: "/cards/catalog/thoth/back.jpg?v=7",
    suits: ["major", "wands", "cups", "swords", "pentacles"],
    look: {
      edge: 100,
      edgeColor: 0,
      edgeSat: 0,
      edgeLight: 29,
      cardThickness: 75,
      cardRadius: 5,
      cardWidth: 94,
      cardLength: 88,
      cardLocked: true,
      cardTemplate: "long-tarot" as const,
      backX: 0,
      backY: 0,
      backScale: 100,
      backRotate: 0,
    },
  },
  {
    slug: "ttos-chromatic-calibration",
    name: "TToS Chromatic Calibration",
    aliases: ["Chromatic Calibration", "TToS Chromatic Calibration"],
    back: "/cards/catalog/ttos-chromatic-calibration/back.png?v=7",
    suits: ["reference", "grayscale", "classic color", "vivid color", "near neutral"],
    look: {
      edge: 100,
      edgeColor: 0,
      edgeSat: 0,
      edgeLight: 50,
      cardThickness: 75,
      cardRadius: 0,
      cardWidth: 55,
      cardLength: 55,
      cardLocked: true,
      cardTemplate: "long-oracle" as const,
      backX: 0,
      backY: 0,
      backScale: 100,
      backRotate: 0,
    },
  },
] as const;

export type LibraryDeck = (typeof LIBRARY)[number];

export function libraryByName(name: string): LibraryDeck | undefined {
  const key = name.trim().toLowerCase();
  return LIBRARY.find(
    (deck) => deck.name.toLowerCase() === key || deck.aliases.some((alias) => alias.toLowerCase() === key),
  );
}

export function libraryBySlug(slug: string): LibraryDeck | undefined {
  return LIBRARY.find((deck) => deck.slug === slug);
}

/** Official slugs this account may keep. Thoth stays with the developer account only. */
export function librarySlugsForAccount(email: string | null | undefined): string[] {
  const reserved = new Set<string>(DEVELOPER_ONLY_LIBRARY_SLUGS);
  const keepReserved = isDeveloperEmail(email);
  return LIBRARY.map((deck) => deck.slug).filter((slug) => keepReserved || !reserved.has(slug));
}

export function isLibraryName(name: string): boolean {
  return libraryByName(name) != null;
}

/** Changes when a library deck's edge is revised, so an open table picks up a new official side. */
export const LIBRARY_LOOK_STAMP = LIBRARY.map((deck) =>
  [
    deck.slug,
    deck.look.edge,
    deck.look.edgeSat,
    deck.look.edgeLight,
    deck.look.edgeColor,
    deck.look.cardWidth,
    deck.look.cardLength,
    deck.look.backScale,
    deck.back,
  ].join(":"),
).join("|");
