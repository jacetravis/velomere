import seeds from "../data/standard-spreads.json" with { type: "json" };
import { isCutStyle, setCutStyle, cutStyle, type CutStyleId } from "./cut-style.ts";
import type { QuarterTurn, SpreadDefinition, SpreadPosition } from "./spreads/engine.ts";
import { isThemeId, setThemeId, themeId, type ThemeId } from "./themes.ts";

const TURNS = new Set<QuarterTurn>([0, 90, 180, 270]);
const FACTORY_IDS = new Set(seeds.spreads.map((spread) => spread.id));

export type SpreadLibrary = {
  overlays: Record<string, SpreadDefinition>;
  custom: SpreadDefinition[];
  activeSpreadId: string;
  standardOrder: string[];
  customOrder: string[];
  sectionOrder: string[];
};

export type TableLibraryExtras = {
  theme?: ThemeId;
  cutStyle?: CutStyleId;
  spreadOverlay?: "on" | "off";
  spreads?: SpreadLibrary;
};

function text(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function turn(value: unknown): QuarterTurn {
  return TURNS.has(value as QuarterTurn) ? (value as QuarterTurn) : 0;
}

function unit(value: unknown) {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return 0.5;
  return Math.min(1, Math.max(0, parsed));
}

function cleanPosition(value: unknown, index: number): SpreadPosition | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<SpreadPosition>;
  const id = text(raw.id, 80);
  const name = text(raw.name, 80);
  if (!id || !name) return null;
  const notes = raw.angleNotes;
  return {
    id,
    order: index + 1,
    name,
    question: text(raw.question, 400),
    meaningApplication: text(raw.meaningApplication, 400),
    x: unit(raw.x),
    y: unit(raw.y),
    rotationDeg: turn(raw.rotationDeg),
    zIndex: Number.isFinite(Number(raw.zIndex)) ? Math.round(Number(raw.zIndex)) : index + 1,
    angleNotes: {
      "0": text(notes?.["0"], 400),
      "90": text(notes?.["90"], 400),
      "180": text(notes?.["180"], 400),
      "270": text(notes?.["270"], 400),
    },
    ...(Array.isArray(raw.intentionalOverlapWith)
      ? { intentionalOverlapWith: raw.intentionalOverlapWith.filter((item): item is string => typeof item === "string").slice(0, 12) }
      : {}),
  };
}

function cleanSpread(value: unknown, category: "standard" | "my-spreads"): SpreadDefinition | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<SpreadDefinition>;
  const id = text(raw.id, 80);
  const name = text(raw.name, 80);
  if (!id || !name || !Array.isArray(raw.positions) || raw.positions.length < 1 || raw.positions.length > 24) return null;
  if (category === "standard" && !FACTORY_IDS.has(id)) return null;
  const positions = raw.positions.map(cleanPosition).filter((item): item is SpreadPosition => item != null);
  if (positions.length !== raw.positions.length) return null;
  const tile = text(raw.tile, 160);
  return {
    id,
    name,
    description: text(raw.description, 600),
    openingQuestion: text(raw.openingQuestion, 240),
    revision: Number.isInteger(raw.revision) && (raw.revision as number) > 0 ? Math.min(raw.revision as number, 9999) : 1,
    categoryId: category,
    ...(category === "standard" ? { factoryTemplateId: id } : {}),
    tile: tile.startsWith("/spreads/") ? tile : "/spreads/one-card.svg",
    positions,
  };
}

function orderOf(value: unknown, allowed: Set<string>) {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const order: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !allowed.has(item) || seen.has(item)) continue;
    seen.add(item);
    order.push(item);
  }
  return order;
}

export function captureTableLibrary(spreads: SpreadLibrary): TableLibraryExtras {
  return {
    theme: themeId(),
    cutStyle: cutStyle(),
    spreadOverlay: typeof window !== "undefined" && window.localStorage.getItem("solace-spread-overlay") === "off" ? "off" : "on",
    spreads,
  };
}

export function parseTableLibrary(value: unknown): TableLibraryExtras {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const next: TableLibraryExtras = {};
  const theme = typeof raw.theme === "string" ? raw.theme : null;
  const cut = typeof raw.cutStyle === "string" ? raw.cutStyle : null;
  if (isThemeId(theme)) next.theme = theme;
  if (isCutStyle(cut)) next.cutStyle = cut;
  if (raw.spreadOverlay === "on" || raw.spreadOverlay === "off") next.spreadOverlay = raw.spreadOverlay;
  if (!raw.spreads || typeof raw.spreads !== "object") return next;
  const source = raw.spreads as Record<string, unknown>;
  const overlays: Record<string, SpreadDefinition> = {};
  if (source.overlays && typeof source.overlays === "object") {
    for (const item of Object.values(source.overlays).slice(0, 40)) {
      const spread = cleanSpread(item, "standard");
      if (spread) overlays[spread.id] = spread;
    }
  }
  const custom = Array.isArray(source.custom)
    ? source.custom.map((item) => cleanSpread(item, "my-spreads")).filter((item): item is SpreadDefinition => item != null).slice(0, 40)
    : [];
  const standardIds = new Set([...FACTORY_IDS, ...Object.keys(overlays)]);
  const customIds = new Set(custom.map((spread) => spread.id));
  const known = new Set([...standardIds, ...customIds]);
  const active = text(source.activeSpreadId, 80);
  const sections = orderOf(source.sectionOrder, new Set(["standard", "my-spreads"]));
  next.spreads = {
    overlays,
    custom,
    activeSpreadId: known.has(active) ? active : "std-one-card",
    standardOrder: orderOf(source.standardOrder, standardIds),
    customOrder: orderOf(source.customOrder, customIds),
    sectionOrder: sections.length ? sections : ["standard", "my-spreads"],
  };
  return next;
}

export function applyTableLibrary(value: TableLibraryExtras) {
  if (value.theme) setThemeId(value.theme);
  if (value.cutStyle) setCutStyle(value.cutStyle);
  if (value.spreadOverlay && typeof window !== "undefined") {
    window.localStorage.setItem("solace-spread-overlay", value.spreadOverlay);
  }
}
