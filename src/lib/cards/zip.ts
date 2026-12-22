import { strToU8, unzip, zipSync } from "fflate";
import type { CardTemplateId } from "./shape.ts";
import { cleanTablePrefs, type TablePrefs } from "../table-prefs-data.ts";
import { cleanLearnUrl } from "../links.ts";
import { cleanDeckAbout, isAboutEmpty, type DeckAbout } from "./about.ts";
import { normalizeSuit } from "./types.ts";

const GUEST_ARCHIVE_KIND = "solace-guest-library";

export const CARDS_CSV_TEMPLATE = `name,suit,rank,keywords,upright,reversed,image,sort_order,image_scale,image_x,image_y,image_radius,learn_url
Ace of Hearings,hearings,Ace,"listen, attend, opening","The ear opens. This is a beginning, not a verdict.","Noise mistaken for signal.",ace-of-hearings.jpg,,100,0,0,2,
`;

const MAX_CARDS = 200;
const MAX_UNPACKED = 160_000_000;
const TABLE_ARCHIVE_KIND = "solace-archive";

/** A file problem the reader can fix. Other failures stay generic so they cannot leak paths or records. */
export class DeckImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeckImportError";
  }
}

export function shownImportError(err: unknown, fallback: string) {
  if (!(err instanceof DeckImportError)) return fallback;
  const message = err.message.replace(/\s+/g, " ").trim();
  if (!message || message.length > 500) return fallback;
  if (/\/(?:workspace|tmp|root|home|users)\b|node_modules|password|secret|token|stack/i.test(message)) return fallback;
  return message;
}

export type ZipImage = {
  name: string;
  bytes: Uint8Array<ArrayBuffer>;
  type: string;
};

export type ZipDraft = {
  name: string;
  suit: string;
  rank: string;
  keywords: string;
  upright: string;
  reversed: string;
  sortOrder?: number;
  imageScale: number;
  imageScaleX?: number | null;
  imageX: number;
  imageY: number;
  imageRadius: number;
  learnUrl: string;
  imageName: string | null;
  image: ZipImage | null;
};

type Row = {
  name: string;
  suit: string;
  rank: string;
  keywords: string;
  upright: string;
  reversed: string;
  image: string;
  sort: string;
  scale: string;
  scaleX: string;
  x: string;
  y: string;
  radius: string;
  learn: string;
};

const FIELD: Record<string, keyof Row> = {
  name: "name",
  card: "name",
  title: "name",
  suit: "suit",
  rank: "rank",
  keywords: "keywords",
  keyword: "keywords",
  upright: "upright",
  "upright meaning": "upright",
  meaning: "upright",
  reversed: "reversed",
  "reversed meaning": "reversed",
  image: "image",
  "image file": "image",
  filename: "image",
  file: "image",
  picture: "image",
  sort: "sort",
  "sort order": "sort",
  sort_order: "sort",
  image_scale: "scale",
  scale: "scale",
  image_scale_x: "scaleX",
  image_x: "x",
  image_y: "y",
  image_radius: "radius",
  learn_url: "learn",
  learn: "learn",
  url: "learn",
  link: "learn",
  website: "learn",
  video: "learn",
};

function emptyRow(): Row {
  return {
    name: "",
    suit: "",
    rank: "",
    keywords: "",
    upright: "",
    reversed: "",
    image: "",
    sort: "",
    scale: "",
    scaleX: "",
    x: "",
    y: "",
    radius: "",
    learn: "",
  };
}

function splitCsv(text: string): { header: string[]; records: Record<string, string>[] } {
  const src = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i += 1) {
    const char = src[i];
    if (quoted) {
      if (char === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
      continue;
    }
    if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && src[i + 1] === "\n") i += 1;
      row.push(cell);
      cell = "";
      if (row.some((value) => value.trim())) rows.push(row);
      row = [];
    } else {
      cell += char;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((value) => value.trim())) rows.push(row);
  }
  if (rows.length === 0) return { header: [], records: [] };
  const header = rows[0].map((value) => value.trim().toLowerCase());
  const records = rows.slice(1).map((values) => {
    const record: Record<string, string> = {};
    header.forEach((key, index) => {
      if (key) record[key] = (values[index] ?? "").trim();
    });
    return record;
  });
  return { header, records };
}

export function parseCsv(text: string): Record<string, string>[] {
  return splitCsv(text).records;
}

function soften(value: string) {
  return value.trim().replace(/\\n/g, "\n");
}

function toRow(record: Record<string, string>): Row {
  const row = emptyRow();
  for (const [key, value] of Object.entries(record)) {
    const field = FIELD[key.trim().toLowerCase()];
    if (field) row[field] = soften(value);
  }
  return row;
}

function mimeFor(name: string): string | null {
  const lower = name.toLowerCase();
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".gif")) return "image/gif";
  return null;
}

function looksLikeSvg(bytes: Uint8Array) {
  const head = new TextDecoder().decode(bytes.subarray(0, 240)).trimStart().toLowerCase();
  return head.startsWith("<?xml") || head.startsWith("<svg");
}

function baseName(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1] ?? "";
}

function isJunk(path: string): boolean {
  const base = baseName(path);
  return (
    !base ||
    base.startsWith(".") ||
    path.split("/").includes("__MACOSX") ||
    base === "Thumbs.db"
  );
}

function titleFromFile(name: string): string {
  const stem = name.replace(/\.[^.]+$/, "");
  return stem.replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim();
}

function rejectIfNotSpreadsheet(text: string) {
  const src = text.replace(/^\uFEFF/, "");
  if (src.includes("\u0000")) {
    throw new DeckImportError("That file is not a spreadsheet. Choose a .csv of cards, or a deck .zip, and try again.");
  }
  const head = src.trimStart().slice(0, 80).toLowerCase();
  if (head.startsWith("pk\u0003")) {
    throw new DeckImportError("That file is a zip, not a spreadsheet. Upload the .zip, or export cards.csv and try again.");
  }
  if (head.startsWith("<!doctype") || head.startsWith("<html") || head.startsWith("<?xml") || head.startsWith("<svg")) {
    throw new DeckImportError("That file is not a card spreadsheet. Choose a .csv with a name column, or download a blank spreadsheet, and try again.");
  }
  if (head.startsWith("{") || head.startsWith("[")) {
    throw new DeckImportError("That file is JSON, not a spreadsheet. Use a .csv, or place this file in a zip as cards.json, and try again.");
  }
}

function unnamedWarnings(skipped: number[]) {
  const notes = skipped.slice(0, 5).map((index) => `Row ${index + 2} has no card name and was left out. Add a name in that row, or delete it.`);
  if (skipped.length > 5) notes.push(`${skipped.length - 5} more rows had no name and were left out.`);
  return notes;
}

function sheetProblem(header: string[], recordCount: number, draftCount: number, source: "spreadsheet" | "cards.csv") {
  if (header.length === 0 && recordCount === 0) {
    return source === "cards.csv"
      ? "cards.csv is empty. Add a header row with a name column, then one row per card, and try again."
      : "That spreadsheet is empty. Add a header row with a name column, then one row per card, and try again.";
  }
  const named = header.some((key) => key === "name" || key === "card" || key === "title");
  if (!named) {
    if (header.some((key) => key.includes(";"))) {
      return source === "cards.csv"
        ? "cards.csv uses semicolons. Export it as a comma-separated file with a name column, and try again."
        : "This spreadsheet uses semicolons. Export it as a comma-separated .csv with a name column, and try again.";
    }
    if (header.some((key) => key.includes("\t"))) {
      return source === "cards.csv"
        ? "cards.csv uses tabs. Export it as a comma-separated file with a name column, and try again."
        : "This spreadsheet uses tabs. Export it as a comma-separated .csv with a name column, and try again.";
    }
    return source === "cards.csv"
      ? "cards.csv has no name column. The first row needs a column titled name (card or title also works). Then try again."
      : "This spreadsheet has no name column. The first row needs a column titled name (card or title also works). Download a blank spreadsheet if you need the usual columns, then try again.";
  }
  if (recordCount === 0) {
    return source === "cards.csv"
      ? "cards.csv has a header but no card rows. Add one row per card under the name column and try again."
      : "The spreadsheet has a header but no card rows. Add one row per card under the name column and try again.";
  }
  if (draftCount === 0) {
    return source === "cards.csv"
      ? "cards.csv has no named cards. Fill in the name column, or delete the empty rows, and try again. Pictures in the zip stay unused while cards.csv is present."
      : "Every card row is missing a name. Fill in the name column, or delete the empty rows, and try again.";
  }
  return null;
}

export function readSpreadsheet(text: string): { cards: ZipDraft[]; warnings: string[] } {
  rejectIfNotSpreadsheet(text);
  const { header, records } = splitCsv(text);
  const skipped: number[] = [];
  const cards = draftsFromRows(records.map(toRow), new Map(), skipped);
  const problem = sheetProblem(header, records.length, cards.length, "spreadsheet");
  if (problem) throw new DeckImportError(problem);
  return { cards, warnings: unnamedWarnings(skipped) };
}

export function cardsFromSpreadsheet(text: string): ZipDraft[] {
  return readSpreadsheet(text).cards;
}

function unzipArchive(data: Uint8Array): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) => {
    unzip(data, (error, result) => {
      if (error || !result) reject(error ?? new Error("Could not read the zip."));
      else resolve(result);
    });
  });
}

function draftsFromRows(
  rows: Row[],
  images: Map<string, ZipImage>,
  skipped?: number[],
): ZipDraft[] {
  const drafts: ZipDraft[] = [];
  const seen = new Set<string>();
  rows.forEach((row, index) => {
    const name = row.name.trim();
    if (!name) {
      skipped?.push(index);
      return;
    }
    const suit = normalizeSuit(row.suit);
    const key = `${suit}\n${name.toLowerCase()}`;
    const imageName = row.image.trim();
    const image = imageName
      ? (images.get(imageName.toLowerCase()) ??
        images.get(baseName(imageName).toLowerCase()) ??
        null)
      : null;
    const sort = Number(row.sort);
    const draft: ZipDraft = {
      name,
      suit,
      rank: row.rank.trim(),
      keywords: row.keywords.trim(),
      upright: row.upright.trim(),
      reversed: row.reversed.trim(),
      sortOrder: Number.isFinite(sort) && row.sort.trim() ? sort : undefined,
      imageScale: frameNumber(row.scale, 100, 40, 220),
      imageScaleX: row.scaleX.trim() ? frameNumber(row.scaleX, 100, 40, 220) : null,
      imageX: frameNumber(row.x, 0, -80, 80),
      imageY: frameNumber(row.y, 0, -80, 80),
      imageRadius: frameNumber(row.radius, 2, 0, 40),
      learnUrl: cleanLearnUrl(row.learn) ?? "",
      imageName: imageName || null,
      image,
    };
    if (seen.has(key)) {
      const indexInDrafts = drafts.findIndex(
        (item) => item.suit === suit && item.name.toLowerCase() === name.toLowerCase(),
      );
      if (indexInDrafts >= 0) drafts[indexInDrafts] = draft;
    } else {
      seen.add(key);
      drafts.push(draft);
    }
  });
  return drafts;
}

type OpenedZip = {
  drafts: ZipDraft[];
  images: Map<string, ZipImage>;
  deckText: string | null;
  studyText: string | null;
  aboutText: string | null;
  warnings: string[];
  /** Set for the import screen only. A full restore still reads whatever cards are here. */
  block: string | null;
};

const EMPTY_ZIP = "That zip has no cards. Add cards.csv with a name column, or add pictures of the cards, and try again.";
const TOO_MANY = `Import ${MAX_CARDS} cards or fewer at a time. Remove extra cards and try again.`;

function hasEntry(files: Record<string, Uint8Array>, name: string) {
  for (const rawPath of Object.keys(files)) {
    const path = rawPath.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!isJunk(path) && baseName(path).toLowerCase() === name) return true;
  }
  return false;
}

function entryText(files: Record<string, Uint8Array>, name: string) {
  for (const [rawPath, bytes] of Object.entries(files)) {
    const path = rawPath.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!isJunk(path) && baseName(path).toLowerCase() === name) return new TextDecoder().decode(bytes);
  }
  return null;
}

function foreignArchiveMessage(files: Record<string, Uint8Array>) {
  const manifestText = entryText(files, "manifest.json");
  const hasCards = hasEntry(files, "cards.csv") || hasEntry(files, "cards.json");
  if (!manifestText && hasEntry(files, "encrypted.json") && hasEntry(files, "payload.bin") && !hasCards) {
    return "This zip is a protected backup, not a deck. Restore backups from Settings. Nothing was added.";
  }
  if (!manifestText) return null;
  let manifest: { kind?: unknown; purpose?: unknown; format?: unknown };
  try {
    const parsed = JSON.parse(manifestText) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    manifest = parsed as { kind?: unknown; purpose?: unknown; format?: unknown };
  } catch {
    return null;
  }
  const kind = typeof manifest.kind === "string" ? manifest.kind : "";
  const purpose = typeof manifest.purpose === "string" ? manifest.purpose : "";
  const format = typeof manifest.format === "string" ? manifest.format : "";
  if (kind === GUEST_ARCHIVE_KIND) return "This is a guest library file, not a deck. It cannot be imported as cards. Nothing was added.";
  if (format === "velomere-archive-v1") return "This is a Velomere Archive, not a deck zip. Nothing was added.";
  if (kind === TABLE_ARCHIVE_KIND && purpose === "settings") return "This is a settings backup, not a deck. Restore it from Settings. Nothing was added.";
  if (kind === TABLE_ARCHIVE_KIND && purpose === "journal") return "This is a journal snapshot, not a deck. Restore it from the journal backup. Nothing was added.";
  if (kind === TABLE_ARCHIVE_KIND) return "This is a table backup, not a deck zip. Restore it from Settings. Nothing was added.";
  return null;
}

function settingsWarning(deckText: string | null) {
  if (!deckText) return null;
  try {
    const parsed = JSON.parse(deckText) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return "deck.json could not be read, so its settings were left out. The cards can still be imported. Fix deck.json, or export the deck again, and retry.";
    }
  } catch {
    return "deck.json could not be read, so its settings were left out. The cards can still be imported. Fix deck.json, or export the deck again, and retry.";
  }
  return null;
}

function aboutFrom(text: string | null): { about: DeckAbout | null; warning: string | null } {
  if (!text) return { about: null, warning: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { about: null, warning: "about.json could not be read, so the creator note was left out. The cards can still be imported." };
  }
  const cleaned = cleanDeckAbout(parsed);
  if (!cleaned.about) {
    return { about: null, warning: "about.json did not match this deck format, so the creator note was left out. The cards can still be imported." };
  }
  const warning = cleaned.dropped
    ? "A link in about.json was left out because it was not a safe web address."
    : null;
  return { about: isAboutEmpty(cleaned.about) ? null : cleaned.about, warning };
}

function packZip(
  drafts: ZipDraft[],
  images: Map<string, ZipImage>,
  deckText: string | null,
  studyText: string | null,
  aboutText: string | null,
  warnings: string[],
  problem: string | null,
  foreign: string | null,
): OpenedZip {
  const block = foreign ?? problem ?? (drafts.length === 0 ? EMPTY_ZIP : null);
  const notes = block ? [] : [...warnings];
  const settings = block ? null : settingsWarning(deckText);
  if (settings) notes.push(settings);
  const about = block ? { about: null, warning: null } : aboutFrom(aboutText);
  if (about.warning) notes.push(about.warning);
  return { drafts, images, deckText, studyText: block ? null : studyText, aboutText: block ? null : aboutText, warnings: notes, block };
}

async function openZip(data: Uint8Array): Promise<OpenedZip> {
  let files: Record<string, Uint8Array>;
  try {
    files = await unzipArchive(data);
  } catch {
    throw new DeckImportError("That file is not a zip archive. Choose a deck .zip, or a .csv spreadsheet, and try again.");
  }

  let unpacked = 0;
  const images = new Map<string, ZipImage>();
  let csvText: string | null = null;
  let jsonText: string | null = null;
  let deckText: string | null = null;
  let studyText: string | null = null;
  let aboutText: string | null = null;

  for (const [rawPath, bytes] of Object.entries(files)) {
    unpacked += bytes.byteLength;
    if (unpacked > MAX_UNPACKED) {
      throw new DeckImportError("That archive unpacked too large. Remove extra files so it keeps the cards and their pictures, then try again.");
    }
    const path = rawPath.replace(/\\/g, "/").replace(/^\/+/, "");
    if (isJunk(path)) continue;
    const base = baseName(path);
    const lower = base.toLowerCase();
    const type = looksLikeSvg(bytes) ? "image/svg+xml" : mimeFor(base);
    if (type) {
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const image = { name: base, bytes: copy, type };
      images.set(lower, image);
      images.set(path.toLowerCase(), image);
      continue;
    }
    const text = new TextDecoder().decode(bytes);
    if (lower === "cards.csv") csvText = text;
    else if (lower === "cards.json" && csvText === null) jsonText = text;
    else if (lower === "deck.json") deckText = text;
    else if (lower === "study.json") studyText = text.slice(0, 200_000);
    else if (lower === "about.json") aboutText = text.slice(0, 200_000);
  }

  const foreign = foreignArchiveMessage(files);

  if (csvText !== null) {
    const { header, records } = splitCsv(csvText);
    const skipped: number[] = [];
    const drafts = draftsFromRows(records.map(toRow), images, skipped);
    if (drafts.length > MAX_CARDS) throw new DeckImportError(TOO_MANY);
    return packZip(drafts, images, deckText, studyText, aboutText, unnamedWarnings(skipped), sheetProblem(header, records.length, drafts.length, "cards.csv"), foreign);
  }

  if (jsonText !== null) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      throw new DeckImportError("cards.json is not valid JSON. Fix that file, or replace it with cards.csv, and try again.");
    }
    const list = Array.isArray(parsed)
      ? parsed
      : parsed &&
          typeof parsed === "object" &&
          Array.isArray((parsed as { cards?: unknown }).cards)
        ? (parsed as { cards: unknown[] }).cards
        : null;
    if (!list) throw new DeckImportError("cards.json should be a list of cards. Use a JSON array, or an object with a cards list, and try again.");
    const skipped: number[] = [];
    const rows = list.map((item) => {
      const record: Record<string, string> = {};
      if (item && typeof item === "object") {
        for (const [key, value] of Object.entries(item as Record<string, unknown>)) {
          if (value == null) continue;
          record[key] = String(value);
        }
      }
      return toRow(record);
    });
    const drafts = draftsFromRows(rows, images, skipped);
    if (drafts.length > MAX_CARDS) throw new DeckImportError(TOO_MANY);
    const problem = list.length === 0
      ? "cards.json has no cards. Add cards with a name, or replace it with cards.csv, and try again."
      : drafts.length === 0
        ? "cards.json has no named cards. Each entry needs a name, then try again."
        : null;
    return packZip(drafts, images, deckText, studyText, aboutText, unnamedWarnings(skipped), problem, foreign);
  }

  const drafts: ZipDraft[] = [];
  const seen = new Set<string>();
  for (const [key, image] of images) {
    if (key.includes("/")) continue;
    if (seen.has(image.name.toLowerCase())) continue;
    seen.add(image.name.toLowerCase());
    const name = titleFromFile(image.name);
    if (!name) continue;
    drafts.push({
      name,
      suit: "custom",
      rank: "",
      keywords: "",
      upright: "",
      reversed: "",
      imageName: image.name,
      imageScale: 100,
      imageX: 0,
      imageY: 0,
      imageRadius: 2,
      learnUrl: "",
      image,
    });
  }
  if (drafts.length > MAX_CARDS) throw new DeckImportError(TOO_MANY);
  return packZip(drafts, images, deckText, studyText, aboutText, [], null, foreign);
}

export async function readCardZip(data: Uint8Array): Promise<ZipDraft[]> {
  return (await openZip(data)).drafts;
}

const TEMPLATES = new Set<CardTemplateId>(["tarot", "long-tarot", "oracle", "long-oracle"]);

export type ZipDeckSettings = {
  edge: number;
  edgeColor: number;
  edgeSat: number;
  edgeLight: number;
  cardThickness: number;
  cardRadius: number;
  cardWidth: number;
  cardLength: number;
  cardLocked: boolean;
  cardTemplate: CardTemplateId | null;
  backX: number;
  backY: number;
  backScale: number;
  backRotate: number;
  cardBack: ZipImage | null;
  stockBack: ZipImage | null;
  stockBackPath: string | null;
  customSuits: string[];
  tableImage: ZipImage | null;
  tableX: number;
  tableY: number;
  tableScale: number;
  tableRotate: number;
  tableColor: number;
  tableSat: number;
  tableLight: number;
  tableContrast: number;
  tableVignette: number;
  deckScale: number;
  tablePrefs: TablePrefs | null;
};

function frameNumber(value: unknown, fallback: number, min: number, max: number) {
  if (value == null || value === "") return fallback;
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, Math.round(parsed)));
}

function num(value: unknown, fallback: number) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function flag(value: unknown, fallback: boolean) {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return fallback;
}

function settingsFrom(text: string, images: Map<string, ZipImage>): ZipDeckSettings | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const raw = parsed as Record<string, unknown>;
  const backName = typeof raw.cardBack === "string" ? raw.cardBack.trim() : "";
  const stockName = typeof raw.stockBack === "string" ? raw.stockBack.trim() : "";
  const stockPath = typeof raw.stockBackPath === "string" && raw.stockBackPath.startsWith("/") ? raw.stockBackPath : null;
  const tableName = typeof raw.tableImage === "string" ? raw.tableImage.trim() : "";
  const templateRaw = typeof raw.cardTemplate === "string" ? raw.cardTemplate : "";
  const cardTemplate = TEMPLATES.has(templateRaw as CardTemplateId)
    ? (templateRaw as CardTemplateId)
    : null;
  return {
    edge: num(raw.edge, 100),
    edgeColor: num(raw.edgeColor, 0),
    edgeSat: num(raw.edgeSat, 0),
    edgeLight: num(raw.edgeLight, 26),
    cardThickness: num(raw.cardThickness, 75),
    cardRadius: num(raw.cardRadius, 5),
    cardWidth: num(raw.cardWidth, 55),
    cardLength: num(raw.cardLength, 55),
    cardLocked: flag(raw.cardLocked, true),
    cardTemplate,
    backX: num(raw.backX, 0),
    backY: num(raw.backY, 0),
    backScale: num(raw.backScale, 100),
    backRotate: num(raw.backRotate, 0),
    cardBack: backName
      ? (images.get(backName.toLowerCase()) ??
        images.get(baseName(backName).toLowerCase()) ??
        null)
      : null,
    stockBack: stockName
      ? (images.get(stockName.toLowerCase()) ??
        images.get(baseName(stockName).toLowerCase()) ??
        null)
      : null,
    stockBackPath: stockPath,
    customSuits: Array.isArray(raw.customSuits)
      ? raw.customSuits
          .filter((item): item is string => typeof item === "string")
          .map((item) => normalizeSuit(item))
          .filter((item) => item && item !== "custom")
          .slice(0, 40)
      : [],
    tableImage: tableName
      ? (images.get(tableName.toLowerCase()) ??
        images.get(baseName(tableName).toLowerCase()) ??
        null)
      : null,
    tableX: frameNumber(raw.tableX, 0, -80, 80),
    tableY: frameNumber(raw.tableY, 0, -80, 80),
    tableScale: frameNumber(raw.tableScale, 100, 80, 220),
    tableRotate: frameNumber(raw.tableRotate, 0, -180, 180),
    tableColor: frameNumber(raw.tableColor, 0, 0, 360),
    tableSat: frameNumber(raw.tableSat, 100, 0, 200),
    tableLight: frameNumber(raw.tableLight, 100, 40, 180),
    tableContrast: frameNumber(raw.tableContrast, 100, 60, 160),
    tableVignette: frameNumber(raw.tableVignette, 18, 0, 80),
    deckScale: frameNumber(raw.deckScale, 100, 60, 160),
    tablePrefs: cleanTablePrefs(raw.tablePrefs),
  };
}

export async function readDeckArchive(
  data: Uint8Array,
): Promise<{ cards: ZipDraft[]; settings: ZipDeckSettings | null; about: DeckAbout | null }> {
  const opened = await openZip(data);
  return {
    cards: opened.drafts,
    settings: opened.deckText ? settingsFrom(opened.deckText, opened.images) : null,
    about: aboutFrom(opened.aboutText).about,
  };
}

/** Import screen only. A rejected file throws before the caller may write. Full restore keeps using readDeckArchive. */
export async function importDeckFile(
  data: Uint8Array,
): Promise<{ cards: ZipDraft[]; settings: ZipDeckSettings | null; about: DeckAbout | null; warnings: string[]; studyText: string | null }> {
  const opened = await openZip(data);
  if (opened.block) throw new DeckImportError(opened.block);
  return {
    cards: opened.drafts,
    settings: opened.deckText ? settingsFrom(opened.deckText, opened.images) : null,
    about: aboutFrom(opened.aboutText).about,
    warnings: opened.warnings,
    studyText: opened.studyText,
  };
}

export type ZipCardFile = {
  name: string;
  suit: string;
  rank: string;
  keywords: string;
  upright: string;
  reversed: string;
  sortOrder: number;
  imageScale: number;
  imageScaleX?: number | null;
  imageX: number;
  imageY: number;
  imageRadius: number;
  learnUrl?: string | null;
  imageName: string | null;
  image: Uint8Array | null;
};

export type ZipLookFile = {
  edge: number;
  edgeColor: number;
  edgeSat: number;
  edgeLight: number;
  cardThickness: number;
  cardRadius: number;
  cardWidth: number;
  cardLength: number;
  cardLocked: boolean;
  cardTemplate: string | null;
  backX: number;
  backY: number;
  backScale: number;
  backRotate: number;
  cardBackName: string | null;
  cardBack: Uint8Array | null;
  stockBackName: string | null;
  stockBack: Uint8Array | null;
  stockBackPath: string | null;
  customSuits: string[];
  tableImageName: string | null;
  tableImage: Uint8Array | null;
  tableX: number;
  tableY: number;
  tableScale: number;
  tableRotate: number;
  tableColor: number;
  tableSat: number;
  tableLight: number;
  tableContrast: number;
  tableVignette: number;
  deckScale: number;
  tablePrefs?: TablePrefs | null;
};

function csvCell(value: string) {
  if (/[",\n\r]/.test(value)) return `"${value.replaceAll('"', '""')}"`;
  return value;
}

export function writeDeckZip(
  cards: ZipCardFile[],
  look: ZipLookFile,
  extras?: Record<string, Uint8Array>,
  preferExtras = false,
  about?: DeckAbout | null,
): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const lines = ["name,suit,rank,keywords,upright,reversed,image,sort_order,image_scale,image_scale_x,image_x,image_y,image_radius,learn_url"];
  for (const card of cards) {
    lines.push(
      [
        csvCell(card.name),
        csvCell(card.suit),
        csvCell(card.rank),
        csvCell(card.keywords),
        csvCell(card.upright),
        csvCell(card.reversed),
        csvCell(card.imageName ?? ""),
        String(card.sortOrder),
        String(card.imageScale ?? 100),
        card.imageScaleX == null ? "" : String(card.imageScaleX),
        String(card.imageX ?? 0),
        String(card.imageY ?? 0),
        String(card.imageRadius ?? 2),
        csvCell(card.learnUrl ?? ""),
      ].join(","),
    );
    if (card.image && card.imageName) files[`images/${card.imageName}`] = card.image;
  }
  files["cards.csv"] = strToU8(`${lines.join("\n")}\n`);
  files["deck.json"] = strToU8(
    JSON.stringify({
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
      cardBack: look.cardBackName,
      customSuits: look.customSuits ?? [],
      tableImage: look.tableImageName,
      tableX: look.tableX ?? 0,
      tableY: look.tableY ?? 0,
      tableScale: look.tableScale ?? 100,
      tableRotate: look.tableRotate ?? 0,
      tableColor: look.tableColor ?? 0,
      tableSat: look.tableSat ?? 100,
      tableLight: look.tableLight ?? 100,
      tableContrast: look.tableContrast ?? 100,
      tableVignette: look.tableVignette ?? 18,
      deckScale: look.deckScale ?? 100,
      ...(look.tablePrefs ? { tablePrefs: look.tablePrefs } : {}),
      stockBack: look.stockBackName,
      stockBackPath: look.stockBackPath,
    }),
  );
  if (about && !isAboutEmpty(about)) files["about.json"] = strToU8(JSON.stringify(about));
  if (look.cardBack && look.cardBackName) files[`back/${look.cardBackName}`] = look.cardBack;
  if (look.stockBack && look.stockBackName) files[`back/${look.stockBackName}`] = look.stockBack;
  if (look.tableImage && look.tableImageName) files[`table/${look.tableImageName}`] = look.tableImage;
  if (extras) {
    for (const [name, bytes] of Object.entries(extras)) {
      if (bytes?.length && (preferExtras || !files[name])) files[name] = bytes;
    }
  }
  return zipSync(files);
}
