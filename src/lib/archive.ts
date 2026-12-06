import { strToU8, unzip, zipSync } from "fflate";
import { fileToDataUrl, svgToPng } from "@/lib/cards/image";
import {
  createDeck,
  deleteDeck,
  importCards,
  listCards,
  listDecks,
  renameDeck,
  setActiveDeck,
} from "@/lib/cards/server";
import { libraryByName, libraryBySlug } from "@/lib/cards/library";
import { readDeckArchive, writeDeckZip, type ZipDeckSettings } from "@/lib/cards/zip";
import { keptConsents, type UploadConsent } from "@/lib/consent";
import { conversationFromBackup, dreamFromBackup, labelFromBackup, readingFromBackup, ritualFromBackup } from "@/lib/journal/backup";
import { cleanCollectionLayout, cleanCollectionMembers, cleanPageOrder, completeLook, useJournal, type Conversation, type DeckLook, type Dream, type Reading, type Ritual } from "@/lib/journal/store";
import { cleanTablePrefs } from "@/lib/table-prefs-data";
import { setReadingHand, setVelomereHand } from "@/lib/table-hands";
import { isShuffleAnimation, setShuffleAnimation } from "@/lib/shuffle-animation";
import { useSpreads } from "@/lib/spreads/store";
import { applyTableLibrary, captureTableLibrary, parseTableLibrary } from "@/lib/table-backup";
import { applyAccessWithoutIncrease, journalAccess } from "@/lib/solace/speech";
import { isDeveloperEmail } from "@/lib/auth/developer";
import { authClient, authEnabled } from "@/lib/auth/client";
import { GUEST_LIBRARY_REJECT_MESSAGE } from "@/lib/table-restore-preview";
import { replaceOneCustomDeck, unfinishedReplace, unusedAsides } from "@/lib/table-replace-boundary";
import { keepLabelIds, relinkReading, restoreCardConsentKey, restoreReadingLink, type DeckLink } from "@/lib/restore-links";

const KIND = "solace-archive";

type DeckIndex = {
  id: number;
  name: string;
  locked: boolean;
  active: boolean;
  file: string;
};

function extFromMime(type: string, path = "") {
  const hint = `${type} ${path}`.toLowerCase();
  if (hint.includes("svg")) return "svg";
  if (hint.includes("png")) return "png";
  if (hint.includes("webp")) return "webp";
  if (hint.includes("gif")) return "gif";
  return "jpg";
}

async function loadArtwork(url: string) {
  if (url.startsWith("data:")) {
    const base64 = /^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,([\s\S]*)$/.exec(url);
    if (base64) {
      const binary = atob(base64[2]);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
      const head = new TextDecoder().decode(bytes.subarray(0, 240)).trimStart().toLowerCase();
      return exportedImage(bytes, head.startsWith("<?xml") || head.startsWith("<svg") ? "svg" : extFromMime(base64[1] ?? ""));
    }
    const plain = /^data:([^;,]+)?(?:;charset=[^;,]+)?,(.*)$/s.exec(url);
    if (!plain) return null;
    const bytes = new TextEncoder().encode(decodeURIComponent(plain[2]));
    const head = new TextDecoder().decode(bytes.subarray(0, 240)).trimStart().toLowerCase();
    return exportedImage(bytes, head.startsWith("<?xml") || head.startsWith("<svg") ? "svg" : extFromMime(plain[1] ?? ""));
  }
  const response = await fetch(url);
  if (!response.ok) return null;
  const type = response.headers.get("content-type") ?? "";
  const path = url.split("?")[0]?.toLowerCase() ?? "";
  const bytes = new Uint8Array(await response.arrayBuffer());
  const head = new TextDecoder().decode(bytes.subarray(0, 240)).trimStart().toLowerCase();
  const ext =
    head.startsWith("<?xml") || head.startsWith("<svg")
      ? "svg"
      : type
        ? extFromMime(type, path)
        : path.endsWith(".png")
          ? "png"
          : path.endsWith(".webp")
            ? "webp"
            : path.endsWith(".gif")
              ? "gif"
              : path.endsWith(".svg")
                ? "svg"
                : "jpg";
  return exportedImage(bytes, ext);
}

async function exportedImage(bytes: Uint8Array, ext: string) {
  if (ext !== "svg") return { bytes, ext };
  return { bytes: await svgToPng(bytes), ext: "png" };
}

function artworkName(index: number, name: string, ext: string) {
  const stem = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "card";
  return `${String(index + 1).padStart(2, "0")}-${stem}.${ext}`;
}

function unzipArchive(data: Uint8Array) {
  return new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(data, (error, result) => {
      if (error || !result) reject(error ?? new Error("Could not read the zip."));
      else resolve(result);
    });
  });
}

async function pictureUrl(file: { bytes: Uint8Array; name: string; type: string } | null, max: number) {
  if (!file) return null;
  const bytes = new Uint8Array(file.bytes.byteLength);
  bytes.set(file.bytes);
  const url = await fileToDataUrl(new File([bytes], file.name, { type: file.type }), max);
  return url.length > 1_500_000 ? null : url;
}

function lookFromSettings(settings: ZipDeckSettings, cardBack: string | null, tableImage: string | null, stockBack: string | null): DeckLook {
  return completeLook({
    edge: settings.edge,
    edgeColor: settings.edgeColor,
    edgeSat: settings.edgeSat,
    edgeLight: settings.edgeLight,
    cardThickness: settings.cardThickness,
    cardRadius: settings.cardRadius,
    cardWidth: settings.cardWidth,
    cardLength: settings.cardLength,
    cardLocked: settings.cardLocked,
    cardTemplate: settings.cardTemplate,
    backX: settings.backX,
    backY: settings.backY,
    backScale: settings.backScale,
    backRotate: settings.backRotate,
    cardBack,
    ...(stockBack != null ? { stockBack } : {}),
    tableImage,
    tableX: settings.tableX,
    tableY: settings.tableY,
    tableScale: settings.tableScale,
    tableRotate: settings.tableRotate,
    tableColor: settings.tableColor,
    tableSat: settings.tableSat,
    tableLight: settings.tableLight,
    tableContrast: settings.tableContrast,
    tableVignette: settings.tableVignette,
    deckScale: settings.deckScale,
  });
}

export async function buildArchive(): Promise<Uint8Array> {
  const state = useJournal.getState();
  const decks = await listDecks();
  let includeLocked = false;
  if (authEnabled) {
    try {
      const session = await authClient.getSession();
      includeLocked = isDeveloperEmail(session.data?.user?.email);
    } catch {
      includeLocked = false;
    }
  }
  const files: Record<string, Uint8Array> = {};
  const index: DeckIndex[] = [];
  for (const deck of decks) {
    const cards = deck.locked && !includeLocked ? [] : await listCards({ data: { deckId: deck.id } });
    const look = completeLook(state.deckLooks[String(deck.id)] ?? (deck.active ? state : undefined));
    const packed = [];
    for (const [cardIndex, card] of cards.entries()) {
      const artwork = card.imageUrl ? await loadArtwork(card.imageUrl) : null;
      packed.push({
        name: card.name,
        suit: card.suit,
        rank: card.rank,
        keywords: card.keywords,
        upright: card.upright,
        reversed: card.reversed,
        sortOrder: card.sortOrder,
        imageScale: card.imageScale ?? 100,
        imageScaleX: card.imageScaleX ?? null,
        imageX: card.imageX ?? 0,
        imageY: card.imageY ?? 0,
        imageRadius: card.imageRadius ?? 2,
        learnUrl: card.learnUrl ?? "",
        imageName: artwork ? artworkName(cardIndex, card.name, artwork.ext) : null,
        image: artwork?.bytes ?? null,
      });
    }
    const back = look.cardBack ? await loadArtwork(look.cardBack) : null;
    const table = look.tableImage ? await loadArtwork(look.tableImage) : null;
    const stockPath = typeof look.stockBack === "string" && look.stockBack.startsWith("/") ? look.stockBack : null;
    const stock = !stockPath && look.stockBack ? await loadArtwork(look.stockBack) : null;
    const zipped = writeDeckZip(packed, {
      edge: look.edge,
      edgeColor: look.edgeColor,
      edgeSat: look.edgeSat,
      edgeLight: look.edgeLight,
      cardThickness: look.cardThickness,
      cardRadius: look.cardRadius,
      cardWidth: look.cardWidth,
      cardLength: look.cardLength,
      cardLocked: look.cardLocked,
      cardTemplate: look.cardTemplate,
      backX: look.backX,
      backY: look.backY,
      backScale: look.backScale,
      backRotate: look.backRotate,
      cardBackName: back ? `card-back.${back.ext}` : null,
      cardBack: back?.bytes ?? null,
      stockBackName: stock ? `stock-back.${stock.ext}` : null,
      stockBack: stock?.bytes ?? null,
      stockBackPath: stockPath,
      customSuits: state.customSuits ?? [],
      tableImageName: table ? `table.${table.ext}` : null,
      tableImage: table?.bytes ?? null,
      tableX: look.tableX,
      tableY: look.tableY,
      tableScale: look.tableScale,
      tableRotate: look.tableRotate,
      tableColor: look.tableColor,
      tableSat: look.tableSat,
      tableLight: look.tableLight,
      tableContrast: look.tableContrast,
      tableVignette: look.tableVignette,
      deckScale: look.deckScale,
      tablePrefs: state.deckTablePrefs?.[String(deck.id)] ?? null,
    });
    const file = `decks/${deck.id}.zip`;
    files[file] = zipped;
    index.push({ id: deck.id, name: deck.name, locked: deck.locked, active: deck.active, file });
  }
  files["library.json"] = strToU8(
    JSON.stringify({
      readings: state.readings ?? [],
      dreams: state.dreams ?? [],
      rituals: state.rituals ?? [],
      conversations: state.conversations ?? [],
      labels: state.labels ?? [],
      customSuits: state.customSuits ?? [],
      suitOrders: state.suitOrders ?? {},
      deckConsents: keptConsents(state.deckConsents),
      cardConsents: keptConsents(state.cardConsents),
      shuffleLocked: state.shuffleLocked !== false,
      includeReversals: state.includeReversals === true,
      tableGlobal: state.tableGlobal ?? null,
      collectionSections: state.collectionSections ?? [],
      collectionSectionOrder: state.collectionSectionOrder ?? [],
      collectionMembers: state.collectionMembers ?? {},
      deckOrder: state.deckOrder ?? [],
      pageOrder: state.pageOrder ?? {},
      hand: window.localStorage.getItem("lumen-hand"),
      readingHand: window.localStorage.getItem("lumen-hand"),
      velomereHand: window.localStorage.getItem("velomere-hand"),
      shuffleAnimation: window.localStorage.getItem("solace-shuffle-style"),
      enterSends: window.localStorage.getItem("solace-enter-default-v2") === "on" ? window.localStorage.getItem("solace-enter-send") !== "off" : true,
      journalAccess: journalAccess(),
      ...captureTableLibrary({
        overlays: useSpreads.getState().overlays,
        custom: useSpreads.getState().custom,
        activeSpreadId: useSpreads.getState().activeSpreadId,
        standardOrder: useSpreads.getState().standardOrder,
        customOrder: useSpreads.getState().customOrder,
        sectionOrder: useSpreads.getState().sectionOrder,
      }),
    }),
  );
  files["manifest.json"] = strToU8(JSON.stringify({ kind: KIND, version: 1, createdAt: new Date().toISOString(), decks: index }));
  return zipSync(files);
}

async function cardsFromArchive(cards: Awaited<ReturnType<typeof readDeckArchive>>["cards"]) {
  const prepared = [];
  for (const card of cards) {
    let imageUrl: string | null = null;
    if (card.image) {
      try {
        imageUrl = await pictureUrl(card.image, 960);
      } catch {
        imageUrl = null;
      }
    }
    prepared.push({
      name: card.name,
      suit: card.suit,
      rank: card.rank,
      keywords: card.keywords,
      upright: card.upright,
      reversed: card.reversed,
      imageUrl,
      sortOrder: card.sortOrder,
      imageScale: card.imageScale,
      imageScaleX: card.imageScaleX ?? null,
      imageX: card.imageX,
      imageY: card.imageY,
      imageRadius: card.imageRadius,
      learnUrl: card.learnUrl || null,
    });
  }
  return prepared;
}

const GUEST_ARCHIVE_KIND = "solace-guest-library";

export async function restoreArchive(data: Uint8Array) {
  const files = await unzipArchive(data);
  const manifestText = textOf(files, "manifest.json");
  if (!manifestText) throw new Error("That file is not a backup of this table.");
  let manifest: { kind?: string; decks?: DeckIndex[] };
  try {
    manifest = JSON.parse(manifestText) as { kind?: string; decks?: DeckIndex[] };
  } catch {
    throw new Error("That file is not a backup of this table.");
  }
  if (manifest.kind === GUEST_ARCHIVE_KIND) throw new Error(GUEST_LIBRARY_REJECT_MESSAGE);
  const libraryText = textOf(files, "library.json");
  if (!libraryText || manifest.kind !== KIND || !Array.isArray(manifest.decks)) {
    throw new Error("That file is not a backup of this table.");
  }
  const library = JSON.parse(libraryText) as {
    readings?: Reading[];
    dreams?: Dream[];
    rituals?: Ritual[];
    conversations?: unknown[];
    labels?: { id: string; name: string; color: string }[];
    customSuits?: string[];
    suitOrders?: Record<string, string[]>;
    deckConsents?: unknown;
    cardConsents?: unknown;
    shuffleLocked?: boolean;
    includeReversals?: boolean;
    tableGlobal?: unknown;
    collectionSections?: unknown;
    collectionSectionOrder?: unknown;
    collectionMembers?: unknown;
    deckOrder?: unknown;
    pageOrder?: unknown;
    hand?: string | null;
    readingHand?: string | null;
    velomereHand?: string | null;
    shuffleAnimation?: string | null;
    enterSends?: boolean;
    journalAccess?: boolean | { card?: boolean; dream?: boolean; ritual?: boolean; solace?: boolean };
    theme?: string;
    cutStyle?: string;
    spreadOverlay?: string;
    spreads?: unknown;
  };
  const current = await listDecks();
  const lockedByName = new Map<string, (typeof current)[number]>();
  for (const deck of current) {
    if (!deck.locked) continue;
    const spec = (deck.catalogSlug ? libraryBySlug(deck.catalogSlug) : undefined) ?? libraryByName(deck.name);
    const keys = new Set<string>([deck.name.trim().toLowerCase()]);
    if (spec) {
      keys.add(spec.name.toLowerCase());
      keys.add(spec.slug);
      for (const alias of spec.aliases) keys.add(alias.toLowerCase());
    }
    for (const key of keys) if (!lockedByName.has(key)) lockedByName.set(key, deck);
  }
  const idMap = new Map<number, number>();
  const deckLinks = new Map<number, DeckLink>();
  const looks = new Map<number, DeckLook>();
  const tablePrefs = new Map<number, NonNullable<ReturnType<typeof cleanTablePrefs>>>();
  const created: number[] = [];
  const removed = new Set<number>();
  const standardRider = lockedByName.get("rider-waite-smith") ?? lockedByName.get("rider–waite–smith");
  let activeId = current.find((deck) => deck.active)?.id ?? standardRider?.id ?? null;

  const prepared: {
    deck: DeckIndex;
    look: DeckLook;
    prefs: ReturnType<typeof cleanTablePrefs>;
    lockedMatch: number | null;
    batches: Awaited<ReturnType<typeof cardsFromArchive>>[];
    asides: { id: number; name: string }[];
  }[] = [];

  for (const deck of manifest.decks) {
    const bytes = files[deck.file] ?? findFile(files, deck.file);
    if (!bytes) continue;
    const archive = await readDeckArchive(bytes);
    let cardBack: string | null = null;
    let tableImage: string | null = null;
    if (archive.settings?.cardBack) cardBack = await pictureUrl(archive.settings.cardBack, 480);
    if (archive.settings?.tableImage) tableImage = await pictureUrl(archive.settings.tableImage, 1280);
    let stockBack: string | null = archive.settings?.stockBackPath ?? null;
    if (archive.settings?.stockBack) stockBack = await pictureUrl(archive.settings.stockBack, 480);
    const look = archive.settings ? lookFromSettings(archive.settings, cardBack, tableImage, stockBack) : completeLook(null);
    const prefs = cleanTablePrefs(archive.settings?.tablePrefs);
    if (deck.locked) {
      const match = lockedByName.get(deck.name.trim().toLowerCase());
      if (!match) continue;
      prepared.push({ deck, look, prefs, lockedMatch: match.id, batches: [], asides: [] });
      continue;
    }
    const wanted = deck.name.trim().toLowerCase();
    const asides: { id: number; name: string }[] = [];
    for (const existing of current) {
      if (existing.locked) continue;
      if (existing.name.trim().toLowerCase() !== wanted) continue;
      asides.push({ id: existing.id, name: existing.name });
    }
    const inputs = await cardsFromArchive(archive.cards);
    const batches: Awaited<ReturnType<typeof cardsFromArchive>>[] = [];
    for (let index = 0; index < inputs.length; index += 8) {
      const batch = inputs.slice(index, index + 8);
      if (batch.length > 0) batches.push(batch);
    }
    prepared.push({ deck, look, prefs, lockedMatch: null, batches, asides });
  }

  const deckOps = {
    rename: async (id: number, name: string) => {
      await renameDeck({ data: { id, name } });
    },
    create: async (name: string) => createDeck({ data: { name, sourceId: null } }),
    importBatch: async (deckId: number, cards: Awaited<ReturnType<typeof cardsFromArchive>>) => {
      await importCards({ data: { deckId, cards } });
    },
    deleteDeck: async (id: number) => {
      await deleteDeck({ data: { id } });
    },
  };

  let prior = 0;
  for (const item of prepared) {
    if (item.lockedMatch != null) {
      idMap.set(item.deck.id, item.lockedMatch);
      deckLinks.set(item.deck.id, { archiveId: item.deck.id, localId: item.lockedMatch, cardsStable: true });
      looks.set(item.lockedMatch, item.look);
      if (item.prefs) tablePrefs.set(item.lockedMatch, item.prefs);
      if (item.deck.active) activeId = item.lockedMatch;
      continue;
    }
    const replaced = await replaceOneCustomDeck(
      {
        name: item.deck.name.slice(0, 60) || "Deck",
        batches: item.batches,
        asides: unusedAsides(item.asides, [...removed]),
        priorCommitted: prior,
      },
      deckOps,
    );
    prior += 1;
    idMap.set(item.deck.id, replaced.createdId);
    deckLinks.set(item.deck.id, { archiveId: item.deck.id, localId: replaced.createdId, cardsStable: false });
    looks.set(replaced.createdId, item.look);
    if (item.prefs) tablePrefs.set(replaced.createdId, item.prefs);
    created.push(replaced.createdId);
    for (const id of replaced.removedIds) removed.add(id);
    if (item.deck.active) activeId = replaced.createdId;
  }

  for (const deck of current) {
    if (deck.locked || created.includes(deck.id) || removed.has(deck.id)) continue;
    try {
      await deleteDeck({ data: { id: deck.id } });
    } catch (error) {
      throw unfinishedReplace(prior, error instanceof Error ? error.message : "A custom deck that was not in the file could not be removed.");
    }
  }
  if (activeId) {
    try {
      await setActiveDeck({ data: { id: activeId } });
    } catch (error) {
      throw unfinishedReplace(prior, error instanceof Error ? error.message : "The active deck was not switched.");
    }
  }

  const deckLooks: Record<string, DeckLook> = {};
  const deckTablePrefs: Record<string, NonNullable<ReturnType<typeof cleanTablePrefs>>> = {};
  for (const [id, look] of looks) deckLooks[String(id)] = look;
  for (const [id, prefs] of tablePrefs) deckTablePrefs[String(id)] = prefs;
  const activeLook = activeId != null ? deckLooks[String(activeId)] : undefined;
  const labels = Array.isArray(library.labels)
    ? library.labels.map(labelFromBackup).filter((item): item is NonNullable<ReturnType<typeof labelFromBackup>> => item != null)
    : [];
  const knownLabels = new Set(labels.map((label) => label.id));
  const readings = (Array.isArray(library.readings) ? library.readings : [])
    .map(readingFromBackup)
    .filter((item): item is Reading => item != null)
    .map((reading) => relinkReading(reading, deckLinks, knownLabels));
  const readingHand = library.readingHand ?? library.hand;
  if (readingHand === "left" || readingHand === "right") setReadingHand(readingHand);
  if (library.velomereHand === "left" || library.velomereHand === "right") setVelomereHand(library.velomereHand);
  if (isShuffleAnimation(library.shuffleAnimation)) setShuffleAnimation(library.shuffleAnimation);
  if (typeof library.enterSends === "boolean") window.localStorage.setItem("solace-enter-send", library.enterSends ? "on" : "off");
  const accessOffer = applyAccessWithoutIncrease(library.journalAccess);
  const table = parseTableLibrary(library);
  applyTableLibrary(table);
  if (table.spreads) {
    useSpreads.setState({
      overlays: table.spreads.overlays,
      custom: table.spreads.custom,
      activeSpreadId: table.spreads.activeSpreadId,
      standardOrder: table.spreads.standardOrder,
      customOrder: table.spreads.customOrder,
      sectionOrder: table.spreads.sectionOrder,
      session: null,
    });
  }
  useJournal.setState({
    readings,
    dreams: Array.isArray(library.dreams)
      ? library.dreams
          .map(dreamFromBackup)
          .filter((item): item is Dream => item != null)
          .map((dream) => ({ ...dream, labelIds: keepLabelIds(dream.labelIds, knownLabels) }))
      : [],
    rituals: Array.isArray(library.rituals)
      ? library.rituals
          .map(ritualFromBackup)
          .filter((item): item is Ritual => item != null)
          .map((ritual) => ({ ...ritual, labelIds: keepLabelIds(ritual.labelIds, knownLabels) }))
      : [],
    conversations: Array.isArray(library.conversations)
      ? library.conversations
          .map(conversationFromBackup)
          .filter((item): item is Conversation => item != null)
          .map((conversation) => remapConversationDeck(conversation, deckLinks))
      : [],
    labels,
    customSuits: Array.isArray(library.customSuits) ? library.customSuits : [],
    suitOrders: remapSuitOrders(library.suitOrders, idMap),
    deckConsents: remapKeyedConsents(library.deckConsents, idMap),
    cardConsents: remapCardConsents(library.cardConsents, deckLinks),
    shuffleLocked: library.shuffleLocked !== false,
    includeReversals: library.includeReversals === true,
    deckLooks,
    deckTablePrefs,
    tableGlobal: cleanTablePrefs(library.tableGlobal),
    collectionSections: cleanCollectionLayout(library.collectionSections, library.collectionSectionOrder).sections,
    collectionSectionOrder: cleanCollectionLayout(library.collectionSections, library.collectionSectionOrder).order,
    collectionMembers: cleanCollectionMembers(library.collectionMembers, idMap),
    deckOrder: remappedDeckOrder(library.deckOrder, idMap, current, created),
    pageOrder: cleanPageOrder(library.pageOrder, idMap),
    activeDeckId: activeId,
    ...(activeLook ?? {}),
  });
  return { accessOffer };
}

function remappedDeckOrder(value: unknown, idMap: Map<number, number>, current: { id: number; locked: boolean; name: string }[], created: number[]) {
  const next: number[] = [];
  const seen = new Set<number>();
  const push = (id: number | null | undefined) => {
    if (id == null || seen.has(id)) return;
    seen.add(id);
    next.push(id);
  };
  if (Array.isArray(value) && value.length) {
    for (const id of value) push(idMap.get(Number(id)));
  } else {
    for (const deck of current) if (deck.locked) push(deck.id);
    for (const id of created) push(id);
  }
  for (const deck of current) if (deck.locked) push(deck.id);
  for (const id of created) push(id);
  return next;
}

function remapConversationDeck(conversation: Conversation, links: ReadonlyMap<number, DeckLink>): Conversation {
  const origin = conversation.origin;
  if (!origin || origin.kind !== "card") return conversation;
  const next = restoreReadingLink({ deckId: origin.deckId, cardId: origin.cardId }, links);
  if (next.deckId === origin.deckId && next.cardId === origin.cardId) return conversation;
  return { ...conversation, origin: { ...origin, deckId: next.deckId, cardId: next.cardId } };
}

function remapKeyedConsents(raw: unknown, idMap: Map<number, number>): Record<string, UploadConsent> {
  const kept = keptConsents(raw);
  const out: Record<string, UploadConsent> = {};
  for (const [key, consent] of Object.entries(kept)) {
    const nextId = idMap.get(Number(key));
    if (nextId != null) out[String(nextId)] = consent;
  }
  return out;
}

function remapCardConsents(raw: unknown, links: ReadonlyMap<number, DeckLink>): Record<string, UploadConsent> {
  const kept = keptConsents(raw);
  const out: Record<string, UploadConsent> = {};
  for (const [key, consent] of Object.entries(kept)) {
    const next = restoreCardConsentKey(key, links);
    if (next) out[next] = consent;
  }
  return out;
}

function remapSuitOrders(raw: unknown, idMap: Map<number, number>): Record<string, string[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, string[]> = {};
  for (const [key, list] of Object.entries(raw as Record<string, unknown>)) {
    const nextId = idMap.get(Number(key));
    if (nextId == null || !Array.isArray(list)) continue;
    const suits = list
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim().toLowerCase().slice(0, 40))
      .filter(Boolean)
      .slice(0, 40);
    if (suits.length > 0) out[String(nextId)] = suits;
  }
  return out;
}

function textOf(files: Record<string, Uint8Array>, name: string) {
  const bytes = files[name] ?? findFile(files, name);
  return bytes ? new TextDecoder().decode(bytes) : null;
}

function findFile(files: Record<string, Uint8Array>, name: string) {
  const lower = name.toLowerCase();
  const found = Object.entries(files).find(([path]) => path.replace(/\\/g, "/").toLowerCase().endsWith(lower));
  return found?.[1];
}
