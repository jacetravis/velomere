import type { QuarterTurn, SpreadDefinition, SpreadGroup, SpreadPosition, SpreadSource, WaitingStack } from "@/lib/spreads/engine";
import { sameStack, waitingStackOf } from "@/lib/spreads/stack";

export const SPREAD_FORMAT = "solace-spreads";
export const SPREAD_FORMAT_VERSION = 1;
const TURNS = new Set<QuarterTurn>([0, 90, 180, 270]);
const MAX_TEXT = 1_000_000;
const MAX_SPREADS = 40;

export type PortableSpread = {
  id: string;
  name: string;
  description: string;
  openingQuestion: string;
  source?: SpreadSource;
  groups?: SpreadGroup[];
  waitingStack?: WaitingStack;
  positions: SpreadPosition[];
};

export type SpreadFile = {
  format: typeof SPREAD_FORMAT;
  version: typeof SPREAD_FORMAT_VERSION;
  spreads: PortableSpread[];
};

export type ImportPreview = {
  id: string;
  name: string;
  cards: number;
  waitingStack: WaitingStack;
  source: string;
  issues: string[];
  existing: "none" | "identical" | "different" | "factory";
  existingId?: string;
  existingName?: string;
};

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function finiteUnit(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? Math.min(1, Math.max(0, parsed)) : null;
}

function sourceOf(value: unknown): SpreadSource | undefined {
  if (!value || typeof value !== "object") return undefined;
  const raw = value as Record<string, unknown>;
  const page = Number(raw.printedPage);
  const source: SpreadSource = {};
  const title = text(raw.title, 120);
  const art = text(raw.art, 120);
  const writer = text(raw.text, 120);
  const publisher = text(raw.publisher, 120);
  const creator = text(raw.creator, 120);
  if (title) source.title = title;
  if (art) source.art = art;
  if (writer) source.text = writer;
  if (publisher) source.publisher = publisher;
  if (creator) source.creator = creator;
  if (Number.isInteger(page) && page > 0 && page < 10000) source.printedPage = page;
  return Object.keys(source).length ? source : undefined;
}

function groupsOf(value: unknown): SpreadGroup[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const groups: SpreadGroup[] = [];
  for (const item of value.slice(0, 24)) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const meaning = text(raw.meaning, 400);
    const cards = Array.isArray(raw.cards)
      ? raw.cards.filter((card) => Number.isInteger(card) && (card as number) > 0 && (card as number) < 100).slice(0, 24) as number[]
      : [];
    if (!meaning || !cards.length) continue;
    groups.push({ cards, meaning });
  }
  return groups.length ? groups : undefined;
}

function positionOf(value: unknown, index: number): { position: SpreadPosition | null; issue: string | null } {
  if (!value || typeof value !== "object") return { position: null, issue: `Position ${index + 1} is missing.` };
  const raw = value as Record<string, unknown>;
  const id = text(raw.id, 80);
  const name = text(raw.name, 80);
  const x = finiteUnit(raw.x);
  const y = finiteUnit(raw.y);
  const order = Number(raw.order);
  const turn = Number(raw.rotationDeg ?? 0);
  if (!id) return { position: null, issue: `Position ${index + 1} needs an id.` };
  if (!name) return { position: null, issue: `Position ${index + 1} needs a name.` };
  if (!Number.isInteger(order) || order < 1) return { position: null, issue: `${name} has no pull order.` };
  if (x == null || y == null) return { position: null, issue: `${name} has a coordinate that is not a number.` };
  if (!TURNS.has(turn as QuarterTurn)) return { position: null, issue: `${name} has a rotation that is not 0, 90, 180, or 270.` };
  const notes = raw.angleNotes && typeof raw.angleNotes === "object" ? raw.angleNotes as Record<string, unknown> : {};
  const overlap = Array.isArray(raw.intentionalOverlapWith)
    ? raw.intentionalOverlapWith.filter((item): item is string => typeof item === "string").slice(0, 12)
    : undefined;
  return {
    position: {
      id,
      order,
      name,
      question: text(raw.question, 400),
      meaningApplication: text(raw.meaningApplication, 400),
      x,
      y,
      rotationDeg: turn as QuarterTurn,
      zIndex: Number.isFinite(Number(raw.zIndex)) ? Math.round(Number(raw.zIndex)) : order,
      angleNotes: {
        "0": text(notes["0"], 400),
        "90": text(notes["90"], 400),
        "180": text(notes["180"], 400),
        "270": text(notes["270"], 400),
      },
      ...(overlap ? { intentionalOverlapWith: overlap } : {}),
    },
    issue: null,
  };
}

export function parseSpreadFile(raw: string): { ok: true; file: SpreadFile } | { ok: false; error: string } {
  if (typeof raw !== "string" || !raw.trim()) return { ok: false, error: "That file is empty." };
  if (raw.length > MAX_TEXT) return { ok: false, error: "That file is too large to import." };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "That file is not JSON." };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { ok: false, error: "That file is not a spread document." };
  const body = parsed as Record<string, unknown>;
  if (body.format !== SPREAD_FORMAT) return { ok: false, error: "That file is not a Solace spread file." };
  if (body.version !== SPREAD_FORMAT_VERSION) return { ok: false, error: `This app reads spread files of version ${SPREAD_FORMAT_VERSION}.` };
  if (!Array.isArray(body.spreads) || body.spreads.length < 1) return { ok: false, error: "That file does not contain a spread." };
  if (body.spreads.length > MAX_SPREADS) return { ok: false, error: `A spread file can hold at most ${MAX_SPREADS} spreads.` };
  const spreads: PortableSpread[] = [];
  const issues: string[] = [];
  for (const item of body.spreads) {
    const read = readSpread(item);
    if (!read.spread) {
      issues.push(read.issue);
      continue;
    }
    spreads.push(read.spread);
    issues.push(...read.issues);
  }
  if (issues.length || spreads.length !== body.spreads.length) {
    return { ok: false, error: issues[0] || "That file could not be read." };
  }
  const seen = new Set<string>();
  for (const spread of spreads) {
    if (seen.has(spread.id)) return { ok: false, error: `${spread.name} is listed more than once.` };
    seen.add(spread.id);
  }
  return { ok: true, file: { format: SPREAD_FORMAT, version: SPREAD_FORMAT_VERSION, spreads } };
}

function readSpread(value: unknown): { spread: PortableSpread | null; issue: string; issues: string[] } {
  if (!value || typeof value !== "object") return { spread: null, issue: "A spread in that file is missing.", issues: [] };
  const raw = value as Record<string, unknown>;
  const id = text(raw.id, 80);
  const name = text(raw.name, 80);
  if (!id || !name) return { spread: null, issue: "A spread needs a name and an id.", issues: [] };
  if (!Array.isArray(raw.positions) || raw.positions.length < 1 || raw.positions.length > 24) {
    return { spread: null, issue: `${name} needs between 1 and 24 positions.`, issues: [] };
  }
  const positions: SpreadPosition[] = [];
  const issues: string[] = [];
  const ids = new Set<string>();
  for (let index = 0; index < raw.positions.length; index += 1) {
    const read = positionOf(raw.positions[index], index);
    if (!read.position) return { spread: null, issue: `${name}: ${read.issue}`, issues: [] };
    if (ids.has(read.position.id)) return { spread: null, issue: `${name} repeats position ${read.position.id}.`, issues: [] };
    ids.add(read.position.id);
    positions.push(read.position);
  }
  const orders = positions.map((item) => item.order).sort((a, b) => a - b);
  for (let index = 0; index < orders.length; index += 1) {
    if (orders[index] !== index + 1) return { spread: null, issue: `${name} does not pull in the order 1 through ${positions.length}.`, issues: [] };
  }
  let waitingStack: WaitingStack | undefined;
  if (raw.waitingStack != null) {
    if (typeof raw.waitingStack !== "object") return { spread: null, issue: `${name} has a waiting stack that is not a location.`, issues: [] };
    const point = raw.waitingStack as Record<string, unknown>;
    const x = finiteUnit(point.x);
    const y = finiteUnit(point.y);
    if (x == null || y == null) return { spread: null, issue: `${name} has a waiting stack coordinate that is not a number.`, issues: [] };
    waitingStack = { x, y };
  }
  return {
    spread: {
      id,
      name,
      description: text(raw.description, 2000),
      openingQuestion: text(raw.openingQuestion, 400),
      ...(sourceOf(raw.source) ? { source: sourceOf(raw.source) } : {}),
      ...(groupsOf(raw.groups) ? { groups: groupsOf(raw.groups) } : {}),
      ...(waitingStack ? { waitingStack } : {}),
      positions: [...positions].sort((a, b) => a.order - b.order),
    },
    issue: "",
    issues,
  };
}

export function exportDocument(spreads: SpreadDefinition[]): SpreadFile {
  return {
    format: SPREAD_FORMAT,
    version: SPREAD_FORMAT_VERSION,
    spreads: spreads.map(toPortable),
  };
}

export function toPortable(spread: SpreadDefinition): PortableSpread {
  return {
    id: spread.id,
    name: spread.name,
    description: spread.description,
    openingQuestion: spread.openingQuestion,
    ...(spread.source ? { source: spread.source } : {}),
    ...(spread.groups?.length ? { groups: spread.groups } : {}),
    waitingStack: waitingStackOf(spread),
    positions: spread.positions.map((position) => ({
      ...position,
      angleNotes: { ...position.angleNotes },
      intentionalOverlapWith: position.intentionalOverlapWith ? [...position.intentionalOverlapWith] : undefined,
    })),
  };
}

export function sourceLabel(source: SpreadSource | undefined) {
  if (!source) return "No source recorded";
  const bits = [source.title, source.creator, source.art ? `Art: ${source.art}` : "", source.text ? `Text: ${source.text}` : "", source.publisher, source.printedPage ? `p. ${source.printedPage}` : ""].filter(Boolean);
  return bits.join(" · ") || "No source recorded";
}

function fingerprint(spread: Pick<PortableSpread, "name" | "description" | "openingQuestion" | "positions" | "waitingStack" | "groups">) {
  return JSON.stringify({
    name: spread.name,
    description: spread.description,
    openingQuestion: spread.openingQuestion,
    waitingStack: waitingStackOf(spread),
    groups: spread.groups ?? [],
    positions: spread.positions.map((position) => ({
      order: position.order,
      name: position.name,
      question: position.question,
      meaningApplication: position.meaningApplication,
      x: position.x,
      y: position.y,
      rotationDeg: position.rotationDeg,
      zIndex: position.zIndex,
      angleNotes: position.angleNotes,
    })),
  });
}

export function previewImport(file: SpreadFile, library: { custom: SpreadDefinition[]; factory: SpreadDefinition[] }): ImportPreview[] {
  return file.spreads.map((spread) => {
    const factory = library.factory.find((item) => item.id === spread.id);
    const custom = library.custom.find((item) => item.id === spread.id)
      ?? library.custom.find((item) => fingerprint(toPortable(item)) === fingerprint(spread));
    const same = custom ? fingerprint(toPortable(custom)) === fingerprint(spread) : false;
    const existing: ImportPreview["existing"] = factory && !custom
      ? "factory"
      : same
        ? "identical"
        : custom
          ? "different"
          : "none";
    return {
      id: spread.id,
      name: spread.name,
      cards: spread.positions.length,
      waitingStack: waitingStackOf(spread),
      source: sourceLabel(spread.source),
      issues: [],
      existing,
      existingId: custom?.id ?? factory?.id,
      existingName: custom?.name ?? factory?.name,
    };
  });
}

export type ImportAction = "skip" | "keep" | "replace";

export function applyImportPlan(input: {
  custom: SpreadDefinition[];
  factoryIds: ReadonlySet<string>;
  file: SpreadFile;
  choices: { id: string; action: ImportAction }[];
}): { ok: true; spreads: SpreadDefinition[] } | { ok: false; error: string } {
  const choice = new Map(input.choices.map((item) => [item.id, item.action]));
  if (input.file.spreads.some((spread) => !choice.has(spread.id))) return { ok: false, error: "Choose what to do with every spread before importing." };
  const next = [...input.custom];
  for (const portable of input.file.spreads) {
    const action = choice.get(portable.id) ?? "skip";
    if (action === "skip") continue;
    if (action === "replace") {
      if (input.factoryIds.has(portable.id)) return { ok: false, error: `${portable.name} is a built-in spread and cannot be replaced.` };
      const index = next.findIndex((item) => item.id === portable.id);
      if (index < 0) return { ok: false, error: `${portable.name} is not an editable spread on this device.` };
      next[index] = definitionFromPortable(portable, portable.id);
      continue;
    }
    if (action === "keep") {
      let id = portable.id.startsWith("my-") ? portable.id : `my-${portable.id}`;
      if (input.factoryIds.has(portable.id) || input.factoryIds.has(id) || next.some((item) => item.id === id || item.id === portable.id)) {
        id = `my-${crypto.randomUUID()}`;
      }
      next.push(definitionFromPortable(portable, id));
    }
  }
  return { ok: true, spreads: next };
}

export function definitionFromPortable(portable: PortableSpread, id: string): SpreadDefinition {
  return {
    id,
    name: portable.name,
    description: portable.description,
    openingQuestion: portable.openingQuestion,
    revision: 1,
    categoryId: "my-spreads",
    tile: "/spreads/one-card.svg",
    ...(portable.source ? { source: portable.source } : {}),
    ...(portable.groups ? { groups: portable.groups } : {}),
    ...(portable.waitingStack ? { waitingStack: waitingStackOf(portable) } : {}),
    positions: portable.positions.map((position) => ({ ...position, angleNotes: { ...position.angleNotes } })),
  };
}

export function spreadsEquivalent(left: SpreadDefinition, right: SpreadDefinition) {
  return fingerprint(toPortable(left)) === fingerprint(toPortable(right)) && sameStack(waitingStackOf(left), waitingStackOf(right));
}
