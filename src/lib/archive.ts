import { strToU8, unzip, zipSync } from "fflate";
import { svgToPng } from "@/lib/cards/image";
import { listCards, listDecks } from "@/lib/cards/server";
import { writeDeckZip } from "@/lib/cards/zip";
import { keptConsents } from "@/lib/consent";
import { preferAbout } from "@/lib/cards/about";
import { readDeckAbout } from "@/lib/cards/about-server";
import { useSpreads } from "@/lib/spreads/store";
import { captureTableLibrary } from "@/lib/table-backup";
import { journalAccess } from "@/lib/solace/speech";
import { isDeveloperEmail } from "@/lib/auth/developer";
import { authClient, authEnabled } from "@/lib/auth/client";
import { GUEST_LIBRARY_REJECT_MESSAGE } from "@/lib/table-restore-preview";
import { completeLook, useJournal } from "@/lib/journal/store";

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
  const abouts = { ...(state.deckAbouts ?? {}) };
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
    let stored = null;
    try {
      stored = await readDeckAbout({ data: { deckId: deck.id } });
    } catch {
      stored = null;
    }
    const about = preferAbout(stored, state.deckAbouts?.[String(deck.id)]);
    if (about) abouts[String(deck.id)] = about;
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
    }, undefined, false, about);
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
      personal: state.personal ?? [],
      personalTitle: state.personalTitle ?? "Personal",
      personalNamed: state.personalNamed === true,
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
      deckAbouts: abouts,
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

const GUEST_ARCHIVE_KIND = "solace-guest-library";

/** Full-library replacement is not one transaction across decks, journals, and this browser. It does not run. */
export const TABLE_REPLACE_DEFERRED =
  "This file was checked only. Replacing the table stays off until the new decks can be finished before the old ones are removed. Nothing was changed.";

export async function restoreArchive(data: Uint8Array) {
  const files = await unzipArchive(data);
  const manifestText = textOf(files, "manifest.json");
  if (!manifestText) throw new Error("That file is not a backup of this table.");
  let manifest: { kind?: string; decks?: unknown };
  try {
    manifest = JSON.parse(manifestText) as { kind?: string; decks?: unknown };
  } catch {
    throw new Error("That file is not a backup of this table.");
  }
  if (manifest.kind === GUEST_ARCHIVE_KIND) throw new Error(GUEST_LIBRARY_REJECT_MESSAGE);
  const libraryText = textOf(files, "library.json");
  if (!libraryText || manifest.kind !== KIND || !Array.isArray(manifest.decks)) {
    throw new Error("That file is not a backup of this table.");
  }
  try {
    JSON.parse(libraryText);
  } catch {
    throw new Error("That file is not a backup of this table.");
  }
  throw new Error(TABLE_REPLACE_DEFERRED);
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
