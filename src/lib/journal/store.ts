"use client";

import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { libraryByName, libraryBySlug } from "@/lib/cards/library";
import { isSuit, normalizeSuit } from "@/lib/cards/types";
import type { CardTemplateId } from "@/lib/cards/shape";
import type { UploadConsent } from "@/lib/consent";
import { cleanOrigin, type ConversationOrigin } from "@/lib/solace/origin";
import { presentSolaceReply, REPLY_CHAR_LIMIT } from "@/lib/solace/reply-envelope";
import type { TablePrefs } from "@/lib/table-prefs-data";
import { cleanAboutMap, isAboutEmpty, type DeckAbout } from "@/lib/cards/about";
import {
  FAVORITES_BACK,
  FAVORITES_DECK_ID,
  FAVORITES_PILE,
  cleanCurated,
  emptyCurated,
  removeFavorite as dropFavorite,
  sameFavoriteRefs,
  toggleFavorite as toggleFavoriteMembership,
  type CuratedLibrary,
  type FavoriteRef,
} from "@/lib/collections/favorites";
import { rememberWriteError } from "@/lib/storage-notice";

export type CollectionSection = { id: string; name: string };

export const BUILTIN_SECTIONS = ["velomere", "reference", "yours", "oracle"];

export const BUILTIN_SECTION_TITLES: Record<string, string> = {
  velomere: "Velomere",
  reference: "Standard decks",
  yours: "Tarot",
  oracle: "Oracle",
};

export function cleanCollectionLayout(sections: unknown, order: unknown) {
  const nextSections: CollectionSection[] = [];
  const seen = new Set<string>();
  if (Array.isArray(sections)) {
    for (const item of sections) {
      if (!item || typeof item !== "object") continue;
      const raw = item as { id?: unknown; name?: unknown };
      const id = typeof raw.id === "string" ? raw.id.trim() : "";
      const name = typeof raw.name === "string" ? raw.name.trim().slice(0, 40) : "";
      if (!/^custom-[a-z0-9-]{4,48}$/.test(id) || !name || seen.has(id)) continue;
      seen.add(id);
      nextSections.push({ id, name });
      if (nextSections.length >= 24) break;
    }
  }
  const allowed = new Set([...BUILTIN_SECTIONS, ...nextSections.map((section) => section.id)]);
  const nextOrder: string[] = [];
  const used = new Set<string>();
  if (Array.isArray(order)) {
    for (const item of order) {
      if (typeof item !== "string" || !allowed.has(item) || used.has(item)) continue;
      used.add(item);
      nextOrder.push(item);
    }
  }
  for (const id of [...BUILTIN_SECTIONS, ...nextSections.map((section) => section.id)]) {
    if (!used.has(id)) nextOrder.push(id);
  }
  return { sections: nextSections, order: nextOrder };
}

export function cleanCollectionMembers(value: unknown, idMap?: Map<number, number>) {
  const members: Record<string, number[]> = {};
  if (!value || typeof value !== "object") return members;
  const seen = new Set<number>();
  for (const [section, ids] of Object.entries(value as Record<string, unknown>)) {
    if (!/^(velomere|reference|oracle|custom-[a-z0-9-]{4,48})$/.test(section) || !Array.isArray(ids)) continue;
    const next: number[] = [];
    for (const id of ids) {
      const raw = Number(id);
      if (!Number.isInteger(raw) || raw <= 0) continue;
      const deckId = idMap ? idMap.get(raw) : raw;
      if (deckId == null || seen.has(deckId)) continue;
      seen.add(deckId);
      next.push(deckId);
    }
    if (next.length) members[section] = next.slice(0, 200);
  }
  return members;
}

const PAGE_SECTION = /^(velomere|reference|yours|oracle|custom-[a-z0-9-]{4,48})$/;

export function cleanPageOrder(value: unknown, idMap?: Map<number, number>) {
  const order: Record<string, string[]> = {};
  if (!value || typeof value !== "object") return order;
  for (const [section, ids] of Object.entries(value as Record<string, unknown>)) {
    if (!PAGE_SECTION.test(section) || !Array.isArray(ids)) continue;
    const remap = section !== "velomere";
    const next: string[] = [];
    const seen = new Set<string>();
    for (const id of ids) {
      const raw = String(id ?? "").trim();
      if (!raw) continue;
      let kept = raw;
      if (remap && /^\d+$/.test(raw)) {
        const num = Number(raw);
        const mapped = idMap ? idMap.get(num) : num;
        if (mapped == null) continue;
        kept = String(mapped);
      }
      if (seen.has(kept)) continue;
      seen.add(kept);
      next.push(kept);
    }
    if (next.length) order[section] = next.slice(0, 200);
  }
  return order;
}

export type Orientation = "upright" | "reversed";

export type DeckLook = {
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
  cardBack: string | null;
  stockBack?: string | null;
  backX: number;
  backY: number;
  backScale: number;
  backRotate: number;
  tableImage: string | null;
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
  /** Per-deck reading table defaults. Absent means the current table choice. */
  readingHand?: "left" | "right";
  deckIncludeReversals?: boolean;
  shuffleStyle?: string;
  cutStyleId?: string;
  deckHistory?: boolean;
  defaultSpreadId?: string;
};

export type Reading = {
  id: string;
  cardId: number;
  cardName: string;
  suit: string;
  rank: string;
  orientation: Orientation;
  keywords: string;
  meaningSnapshot: string;
  notes: string;
  question: string;
  pulledAt: string;
  updatedAt: string;
  deckId: number | null;
  deckName: string;
  manual: boolean;
  image: string | null;
  labelIds: string[];
  websiteUrl?: string;
  videoUrl?: string;
  consent?: UploadConsent;
  spreadSessionId?: string;
  spreadCover?: string;
  spreadName?: string;
  spreadJournal?: string;
  cardJournals?: Record<string, string>;
};

export type Dream = {
  id: string;
  title: string;
  body: string;
  dreamedOn: string;
  dreamedTime?: string;
  createdAt: string;
  updatedAt: string;
  labelIds: string[];
  websiteUrl?: string;
  videoUrl?: string;
  consent?: UploadConsent;
};

export type Ritual = {
  id: string;
  title: string;
  body: string;
  heldOn: string;
  heldTime?: string;
  createdAt: string;
  updatedAt: string;
  labelIds: string[];
  image: string | null;
  websiteUrl?: string;
  videoUrl?: string;
  consent?: UploadConsent;
};

export type PersonalEntry = {
  id: string;
  title: string;
  body: string;
  writtenOn: string;
  writtenTime?: string;
  createdAt: string;
  updatedAt: string;
  labelIds: string[];
  websiteUrl?: string;
  videoUrl?: string;
  consent?: UploadConsent;
};

export const PERSONAL_TITLE = "Personal";

export function cleanPersonalTitle(value: unknown) {
  const text = typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, 32) : "";
  return text || PERSONAL_TITLE;
}

export type JournalLabel = {
  id: string;
  name: string;
  color: string;
};

export type ConversationTurn = {
  role: "user" | "assistant";
  content: string;
};

export type Conversation = {
  id: string;
  savedAt: string;
  updatedAt: string;
  turns: ConversationTurn[];
  origin?: ConversationOrigin;
  vowAt?: string;
};

export const DEFAULT_LOOK: DeckLook = {
  edge: 100,
  edgeColor: 0,
  edgeSat: 0,
  edgeLight: 26,
  cardThickness: 75,
  cardRadius: 5,
  cardWidth: 55,
  cardLength: 55,
  cardLocked: true,
  cardTemplate: "tarot",
  cardBack: null,
  backX: 0,
  backY: 0,
  backScale: 100,
  backRotate: 0,
  tableImage: null,
  tableX: 0,
  tableY: 0,
  tableScale: 100,
  tableRotate: 0,
  tableColor: 0,
  tableSat: 100,
  tableLight: 100,
  tableContrast: 100,
  tableVignette: 18,
  deckScale: 100,
};

export const LIGHT_LOOK: DeckLook = {
  ...DEFAULT_LOOK,
  edge: 16,
  edgeColor: 36,
  edgeSat: 18,
  edgeLight: 94,
};

const LOOK_KEYS = Object.keys(DEFAULT_LOOK) as (keyof DeckLook)[];

export function completeLook(look?: Partial<DeckLook> | null): DeckLook {
  return { ...DEFAULT_LOOK, ...(look ?? {}) };
}

function lookFrom(state: DeckLook): DeckLook {
  return {
    edge: state.edge,
    edgeColor: state.edgeColor,
    edgeSat: state.edgeSat,
    edgeLight: state.edgeLight,
    cardThickness: state.cardThickness,
    cardRadius: state.cardRadius,
    cardWidth: state.cardWidth,
    cardLength: state.cardLength,
    cardLocked: state.cardLocked,
    cardTemplate: state.cardTemplate,
    cardBack: state.cardBack,
    ...(state.stockBack !== undefined ? { stockBack: state.stockBack } : {}),
    backX: state.backX,
    backY: state.backY,
    backScale: state.backScale,
    backRotate: state.backRotate,
    tableImage: state.tableImage,
    tableX: state.tableX,
    tableY: state.tableY,
    tableScale: state.tableScale,
    tableRotate: state.tableRotate,
    tableColor: state.tableColor,
    tableSat: state.tableSat,
    tableLight: state.tableLight,
    tableContrast: state.tableContrast,
    tableVignette: state.tableVignette,
    deckScale: state.deckScale,
  };
}

const READING_PREF_KEYS = ["readingHand", "deckIncludeReversals", "shuffleStyle", "cutStyleId", "deckHistory", "defaultSpreadId"] as const;
function looksEqual(a: DeckLook, b: DeckLook) {
  return LOOK_KEYS.every((key) => a[key] === b[key]) && a.stockBack === b.stockBack && READING_PREF_KEYS.every((key) => a[key] === b[key]);
}

function nowIso() {
  return new Date().toISOString();
}

function ids(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function clockTime(value: unknown) {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : "";
}

function keptVow(value: unknown) {
  if (typeof value !== "string") return "";
  const text = value.trim().slice(0, 40);
  return Number.isNaN(new Date(text).getTime()) ? "" : text;
}

function picture(value: unknown) {
  return typeof value === "string" && value.startsWith("data:image/") && value.length <= 1_500_000 ? value : null;
}

export function cleanConversationTurns(messages: { role?: string; content?: string }[]): ConversationTurn[] {
  const turns: ConversationTurn[] = [];
  for (const message of messages.slice(-80)) {
    const raw = typeof message.content === "string" ? message.content.trim() : "";
    const content = message.role === "assistant" ? presentSolaceReply(raw).text.slice(0, REPLY_CHAR_LIMIT) : raw.slice(0, 4000);
    if ((message.role !== "user" && message.role !== "assistant") || !content) continue;
    turns.push({ role: message.role, content });
  }
  return turns;
}

function upsert<T extends { id: string }>(current: T[], incoming: T[]) {
  const next = new Map(incoming.map((item) => [item.id, item]));
  return [...incoming, ...current.filter((item) => !next.has(item.id))];
}

type ReadingDraft = {
  cardId: number;
  cardName: string;
  suit: string;
  rank: string;
  orientation: Orientation;
  keywords: string;
  meaningSnapshot: string;
  notes?: string;
  question?: string;
  pulledAt?: string;
  deckId?: number | null;
  deckName?: string;
  manual?: boolean;
  image?: string | null;
  labelIds?: string[];
  websiteUrl?: string;
  videoUrl?: string;
  consent?: UploadConsent;
  spreadSessionId?: string;
  spreadCover?: string;
  spreadName?: string;
  spreadJournal?: string;
  cardJournals?: Record<string, string>;
};

type JournalData = {
  readings: Reading[];
  dreams: Dream[];
  rituals: Ritual[];
  conversations: Conversation[];
  personal: PersonalEntry[];
  personalTitle: string;
  personalNamed: boolean;
  labels: JournalLabel[];
  customSuits: string[];
  suitOrders: Record<string, string[]>;
  deckConsents: Record<string, UploadConsent>;
  cardConsents: Record<string, UploadConsent>;
  deckLooks: Record<string, DeckLook>;
  deckAbouts: Record<string, DeckAbout>;
  deckOrder: number[];
  tableGlobal: TablePrefs | null;
  deckTablePrefs: Record<string, TablePrefs>;
  collectionSections: CollectionSection[];
  collectionSectionOrder: string[];
  collectionMembers: Record<string, number[]>;
  pageOrder: Record<string, string[]>;
  shuffleLocked: boolean;
  includeReversals: boolean;
  activeDeckId: number | null;
  curated: CuratedLibrary;
} & DeckLook;

type JournalState = JournalData & {
  accessTick: number;
  addReading: (draft: ReadingDraft) => Reading;
  updateReading: (id: string, patch: Partial<Reading>) => void;
  deleteReading: (id: string) => void;
  importReadings: (items: Reading[]) => void;
  alignReading: (
    id: string,
    next: { deckId: number; deckName: string; cardId: number; cardName: string; suit: string; rank: string; keywords: string },
  ) => void;
  remapReadings: (
    deckId: number,
    fromIds: number[],
    next: { cardId: number; cardName: string; suit: string; rank: string; keywords: string },
  ) => void;
  addDream: (draft: {
    title: string;
    body: string;
    dreamedOn: string;
    dreamedTime?: string;
    websiteUrl?: string;
    videoUrl?: string;
    consent?: UploadConsent;
  }) => Dream;
  updateDream: (
    id: string,
    patch: { title: string; body: string; dreamedOn: string; dreamedTime: string; websiteUrl?: string; videoUrl?: string },
  ) => void;
  deleteDream: (id: string) => void;
  importDreams: (items: Dream[]) => void;
  setDreamLabels: (id: string, labelIds: string[]) => void;
  addRitual: (draft: {
    title: string;
    body: string;
    heldOn: string;
    heldTime?: string;
    image?: string | null;
    websiteUrl?: string;
    videoUrl?: string;
    consent?: UploadConsent;
  }) => Ritual;
  updateRitual: (
    id: string,
    patch: {
      title: string;
      body: string;
      heldOn: string;
      heldTime: string;
      image: string | null;
      websiteUrl?: string;
      videoUrl?: string;
      consent?: UploadConsent;
    },
  ) => void;
  deleteRitual: (id: string) => void;
  importRituals: (items: Ritual[]) => void;
  setRitualLabels: (id: string, labelIds: string[]) => void;
  addPersonal: (draft: {
    title: string;
    body: string;
    writtenOn: string;
    writtenTime?: string;
    websiteUrl?: string;
    videoUrl?: string;
    consent?: UploadConsent;
  }) => PersonalEntry;
  updatePersonal: (
    id: string,
    patch: { title: string; body: string; writtenOn: string; writtenTime: string; websiteUrl?: string; videoUrl?: string },
  ) => void;
  deletePersonal: (id: string) => void;
  importPersonal: (items: PersonalEntry[]) => void;
  setPersonalLabels: (id: string, labelIds: string[]) => void;
  namePersonal: (name: string) => void;
  addLabel: (name: string, color: string) => JournalLabel | null;
  deleteLabel: (id: string) => void;
  importLabels: (items: JournalLabel[]) => void;
  addConversation: (turns: { role?: string; content?: string }[], origin?: ConversationOrigin | null, vowAt?: string) => Conversation | null;
  updateConversation: (id: string, turns: { role?: string; content?: string }[], origin?: ConversationOrigin | null, vowAt?: string) => boolean;
  importConversations: (items: Conversation[]) => void;
  deleteConversation: (id: string) => void;
  setIncludeReversals: (value: boolean) => void;
  setShuffleLocked: (value: boolean) => void;
  touchAccess: () => void;
  setActiveDeckId: (id: number) => void;
  toggleFavorite: (ref: FavoriteRef) => "added" | "removed" | "full" | "present";
  removeFavorite: (deckId: number, cardId: number) => void;
  replaceFavorites: (library: unknown) => void;
  setDeckOrder: (order: number[]) => void;
  ensureActiveLook: (id: number) => void;
  saveDeckLook: (id: number, look: Partial<DeckLook>) => void;
  commitDeckLook: (id: number, look: Partial<DeckLook>) => void;
  rememberSuit: (suit: string) => void;
  setSuitOrder: (deckId: number, order: string[]) => void;
  setDeckConsent: (deckId: number, consent: UploadConsent) => void;
  rememberDeckAbout: (deckId: number, about: DeckAbout | null) => void;
  setCardConsent: (deckId: number, cardName: string, consent: UploadConsent) => void;
  saveTableDefaults: (input: { global?: TablePrefs | null; deckId?: number; deck?: TablePrefs | null }) => void;
  setCollectionLayout: (sections: CollectionSection[], order: string[]) => void;
  setDeckSection: (deckId: number, sectionId: string) => void;
  setPageOrder: (section: string, order: string[]) => void;
};

function fresh(): JournalData {
  return {
    readings: [],
    dreams: [],
    rituals: [],
    conversations: [],
    personal: [],
    personalTitle: PERSONAL_TITLE,
    personalNamed: false,
    labels: [],
    customSuits: [],
    suitOrders: {},
    deckConsents: {},
    cardConsents: {},
    deckLooks: {},
    deckAbouts: {},
    deckOrder: [],
    tableGlobal: null,
    deckTablePrefs: {},
    collectionSections: [],
    collectionSectionOrder: [],
    collectionMembers: {},
    pageOrder: {},
    shuffleLocked: true,
    includeReversals: true,
    activeDeckId: null,
    curated: emptyCurated(),
    ...DEFAULT_LOOK,
  };
}

function suitsOf(order: string[]) {
  return order
    .filter((item) => typeof item === "string")
    .map((item) => item.trim().toLowerCase().slice(0, 40))
    .filter(Boolean)
    .slice(0, 40);
}

const memoryStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

function phoneStorage(): StateStorage {
  if (typeof window === "undefined") return memoryStorage;
  let pending: { name: string; value: string } | null = null;
  let timer = 0;
  const flush = () => {
    if (!pending) return;
    const item = pending;
    pending = null;
    try {
      window.localStorage.setItem(item.name, item.value);
    } catch (error) {
      rememberWriteError(error, "unknown");
    }
  };
  window.addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
  return {
    getItem: (name) => (pending?.name === name ? pending.value : window.localStorage.getItem(name)),
    setItem: (name, value) => {
      pending = { name, value };
      window.clearTimeout(timer);
      timer = window.setTimeout(flush, 250);
    },
    removeItem: (name) => {
      if (pending?.name === name) pending = null;
      window.localStorage.removeItem(name);
    },
  };
}

/** A full phone must not reject the in-memory library. */
function quietJSONStorage() {
  const storage = createJSONStorage(phoneStorage);
  if (!storage) return storage;
  return {
    ...storage,
    setItem: (name: string, value: unknown) => {
      try {
        return storage.setItem(name, value);
      } catch (error) {
        rememberWriteError(error, "unknown");
      }
    },
  };
}

export const useJournal = create<JournalState>()(
  persist(
    (set, get) => ({
      ...fresh(),
      accessTick: 0,
      addReading: (draft) => {
        const pulledAt = draft.pulledAt && !Number.isNaN(new Date(draft.pulledAt).getTime()) ? draft.pulledAt : nowIso();
        const reading: Reading = {
          id: crypto.randomUUID(),
          cardId: draft.cardId,
          cardName: draft.cardName,
          suit: draft.suit,
          rank: draft.rank,
          orientation: draft.orientation === "reversed" ? "reversed" : "upright",
          keywords: draft.keywords ?? "",
          meaningSnapshot: draft.meaningSnapshot ?? "",
          notes: draft.notes ?? "",
          question: draft.question ?? "",
          pulledAt,
          updatedAt: nowIso(),
          deckId: typeof draft.deckId === "number" ? draft.deckId : null,
          deckName: draft.deckName ?? "",
          manual: draft.manual === true,
          image: picture(draft.image),
          labelIds: ids(draft.labelIds),
          ...(draft.websiteUrl ? { websiteUrl: draft.websiteUrl } : {}),
          ...(draft.videoUrl ? { videoUrl: draft.videoUrl } : {}),
          ...(draft.consent ? { consent: draft.consent } : {}),
          ...(draft.spreadSessionId
            ? {
                spreadSessionId: draft.spreadSessionId,
                spreadCover: draft.spreadCover,
                spreadName: draft.spreadName,
                ...(draft.spreadJournal?.trim() ? { spreadJournal: draft.spreadJournal } : {}),
                ...(draft.cardJournals && Object.keys(draft.cardJournals).length ? { cardJournals: draft.cardJournals } : {}),
              }
            : {}),
        };
        set((state) => ({ readings: [reading, ...state.readings] }));
        return reading;
      },
      updateReading: (id, patch) =>
        set((state) => ({
          readings: state.readings.map((reading) =>
            reading.id === id ? { ...reading, ...patch, id: reading.id, updatedAt: nowIso() } : reading,
          ),
        })),
      deleteReading: (id) => set((state) => ({ readings: state.readings.filter((reading) => reading.id !== id) })),
      importReadings: (items) => set((state) => ({ readings: upsert(state.readings, items) })),
      alignReading: (id, next) =>
        set((state) => ({
          readings: state.readings.map((reading) =>
            reading.id === id
              ? {
                  ...reading,
                  deckId: next.deckId,
                  deckName: next.deckName,
                  cardId: next.cardId,
                  cardName: next.cardName,
                  suit: next.suit,
                  rank: next.rank,
                  keywords: next.keywords,
                  updatedAt: nowIso(),
                }
              : reading,
          ),
        })),
      remapReadings: (deckId, fromIds, next) =>
        set((state) => ({
          readings: state.readings.map((reading) =>
            reading.deckId === deckId && fromIds.includes(reading.cardId)
              ? { ...reading, ...next, updatedAt: nowIso() }
              : reading,
          ),
        })),
      addDream: (draft) => {
        const createdAt = nowIso();
        const dreamedTime = clockTime(draft.dreamedTime);
        const dream: Dream = {
          id: crypto.randomUUID(),
          title: draft.title.trim().slice(0, 80),
          body: draft.body,
          dreamedOn: draft.dreamedOn,
          ...(dreamedTime ? { dreamedTime } : {}),
          createdAt,
          updatedAt: createdAt,
          labelIds: [],
          ...(draft.websiteUrl ? { websiteUrl: draft.websiteUrl } : {}),
          ...(draft.videoUrl ? { videoUrl: draft.videoUrl } : {}),
          ...(draft.consent ? { consent: draft.consent } : {}),
        };
        set((state) => ({ dreams: [dream, ...state.dreams] }));
        return dream;
      },
      updateDream: (id, patch) =>
        set((state) => ({
          dreams: state.dreams.map((dream) => {
            if (dream.id !== id) return dream;
            const dreamedTime = clockTime(patch.dreamedTime);
            return {
              ...dream,
              title: patch.title.trim().slice(0, 80),
              body: patch.body,
              dreamedOn: patch.dreamedOn,
              dreamedTime: dreamedTime || undefined,
              websiteUrl: patch.websiteUrl,
              videoUrl: patch.videoUrl,
              updatedAt: nowIso(),
            };
          }),
        })),
      deleteDream: (id) => set((state) => ({ dreams: state.dreams.filter((dream) => dream.id !== id) })),
      importDreams: (items) => set((state) => ({ dreams: upsert(state.dreams, items) })),
      setDreamLabels: (id, labelIds) =>
        set((state) => ({
          dreams: state.dreams.map((dream) => (dream.id === id ? { ...dream, labelIds: ids(labelIds), updatedAt: nowIso() } : dream)),
        })),
      addRitual: (draft) => {
        const createdAt = nowIso();
        const heldTime = clockTime(draft.heldTime);
        const ritual: Ritual = {
          id: crypto.randomUUID(),
          title: draft.title.trim().slice(0, 80),
          body: draft.body,
          heldOn: draft.heldOn,
          ...(heldTime ? { heldTime } : {}),
          createdAt,
          updatedAt: createdAt,
          labelIds: [],
          image: picture(draft.image),
          ...(draft.websiteUrl ? { websiteUrl: draft.websiteUrl } : {}),
          ...(draft.videoUrl ? { videoUrl: draft.videoUrl } : {}),
          ...(draft.consent ? { consent: draft.consent } : {}),
        };
        set((state) => ({ rituals: [ritual, ...state.rituals] }));
        return ritual;
      },
      updateRitual: (id, patch) =>
        set((state) => ({
          rituals: state.rituals.map((ritual) => {
            if (ritual.id !== id) return ritual;
            const heldTime = clockTime(patch.heldTime);
            return {
              ...ritual,
              title: patch.title.trim().slice(0, 80),
              body: patch.body,
              heldOn: patch.heldOn,
              heldTime: heldTime || undefined,
              image: picture(patch.image),
              websiteUrl: patch.websiteUrl,
              videoUrl: patch.videoUrl,
              ...(patch.consent ? { consent: patch.consent } : {}),
              updatedAt: nowIso(),
            };
          }),
        })),
      deleteRitual: (id) => set((state) => ({ rituals: state.rituals.filter((ritual) => ritual.id !== id) })),
      importRituals: (items) => set((state) => ({ rituals: upsert(state.rituals, items) })),
      setRitualLabels: (id, labelIds) =>
        set((state) => ({
          rituals: state.rituals.map((ritual) =>
            ritual.id === id ? { ...ritual, labelIds: ids(labelIds), updatedAt: nowIso() } : ritual,
          ),
        })),
      addPersonal: (draft) => {
        const createdAt = nowIso();
        const writtenTime = clockTime(draft.writtenTime);
        const entry: PersonalEntry = {
          id: crypto.randomUUID(),
          title: draft.title.trim().slice(0, 80),
          body: draft.body,
          writtenOn: draft.writtenOn,
          ...(writtenTime ? { writtenTime } : {}),
          createdAt,
          updatedAt: createdAt,
          labelIds: [],
          ...(draft.websiteUrl ? { websiteUrl: draft.websiteUrl } : {}),
          ...(draft.videoUrl ? { videoUrl: draft.videoUrl } : {}),
          ...(draft.consent ? { consent: draft.consent } : {}),
        };
        set((state) => ({ personal: [entry, ...(state.personal ?? [])] }));
        return entry;
      },
      updatePersonal: (id, patch) =>
        set((state) => ({
          personal: (state.personal ?? []).map((entry) => {
            if (entry.id !== id) return entry;
            const writtenTime = clockTime(patch.writtenTime);
            return {
              ...entry,
              title: patch.title.trim().slice(0, 80),
              body: patch.body,
              writtenOn: patch.writtenOn,
              writtenTime: writtenTime || undefined,
              websiteUrl: patch.websiteUrl,
              videoUrl: patch.videoUrl,
              updatedAt: nowIso(),
            };
          }),
        })),
      deletePersonal: (id) => set((state) => ({ personal: (state.personal ?? []).filter((entry) => entry.id !== id) })),
      importPersonal: (items) => set((state) => ({ personal: upsert(state.personal ?? [], items) })),
      setPersonalLabels: (id, labelIds) =>
        set((state) => ({
          personal: (state.personal ?? []).map((entry) =>
            entry.id === id ? { ...entry, labelIds: ids(labelIds), updatedAt: nowIso() } : entry,
          ),
        })),
      namePersonal: (name) => set({ personalTitle: cleanPersonalTitle(name), personalNamed: true }),
      addLabel: (name, color) => {
        const kept = name.trim().slice(0, 32);
        if (!kept || !/^#[0-9a-fA-F]{6}$/.test(color)) return null;
        const label: JournalLabel = { id: crypto.randomUUID(), name: kept, color };
        set((state) => ({ labels: [...state.labels, label] }));
        return label;
      },
      deleteLabel: (id) =>
        set((state) => ({
          labels: state.labels.filter((label) => label.id !== id),
          readings: state.readings.map((reading) => ({ ...reading, labelIds: reading.labelIds.filter((item) => item !== id) })),
          dreams: state.dreams.map((dream) => ({ ...dream, labelIds: dream.labelIds.filter((item) => item !== id) })),
          rituals: state.rituals.map((ritual) => ({ ...ritual, labelIds: ritual.labelIds.filter((item) => item !== id) })),
          personal: (state.personal ?? []).map((entry) => ({ ...entry, labelIds: entry.labelIds.filter((item) => item !== id) })),
        })),
      importLabels: (items) =>
        set((state) => {
          const seen = new Set(state.labels.map((label) => label.id));
          return { labels: [...state.labels, ...items.filter((label) => !seen.has(label.id))] };
        }),
      addConversation: (turns, origin, vowAt) => {
        const cleaned = cleanConversationTurns(turns);
        if (cleaned.length === 0) return null;
        const savedAt = nowIso();
        const kept = cleanOrigin(origin);
        const vow = keptVow(vowAt);
        const conversation: Conversation = {
          id: crypto.randomUUID(),
          savedAt,
          updatedAt: savedAt,
          turns: cleaned,
          ...(kept ? { origin: kept } : {}),
          ...(vow ? { vowAt: vow } : {}),
        };
        set((state) => ({ conversations: [conversation, ...state.conversations] }));
        return conversation;
      },
      updateConversation: (id, turns, origin, vowAt) => {
        const cleaned = cleanConversationTurns(turns);
        const current = get().conversations;
        if (cleaned.length === 0 || !current.some((conversation) => conversation.id === id)) return false;
        const kept = cleanOrigin(origin);
        const vow = keptVow(vowAt);
        set({
          conversations: current.map((conversation) =>
            conversation.id === id
              ? {
                  ...conversation,
                  turns: cleaned,
                  updatedAt: nowIso(),
                  ...(kept ? { origin: kept } : {}),
                  ...(vow ? { vowAt: vow } : {}),
                }
              : conversation,
          ),
        });
        return true;
      },
      importConversations: (items) => set((state) => ({ conversations: upsert(state.conversations, items) })),
      deleteConversation: (id) =>
        set((state) => ({ conversations: state.conversations.filter((conversation) => conversation.id !== id) })),
      setIncludeReversals: (value) => set({ includeReversals: value }),
      setShuffleLocked: (value) => set({ shuffleLocked: value }),
      touchAccess: () => set((state) => ({ accessTick: (state.accessTick ?? 0) + 1 })),
      setActiveDeckId: (id) =>
        set((state) => {
          if (id === FAVORITES_DECK_ID) {
            const key = String(id);
            const look = completeLook({
              ...(state.deckLooks[key] ?? {}),
              cardTemplate: FAVORITES_PILE.template,
              cardWidth: FAVORITES_PILE.width,
              cardLength: FAVORITES_PILE.length,
              cardBack: FAVORITES_BACK,
              stockBack: FAVORITES_BACK,
            });
            return { activeDeckId: id, deckLooks: { ...state.deckLooks, [key]: look }, ...look };
          }
          const look = state.deckLooks[String(id)] ?? lookFrom(state);
          return { activeDeckId: id, ...look };
        }),
      toggleFavorite: (ref) => {
        const current = get().curated;
        const result = toggleFavoriteMembership(current, ref);
        if (result.status === "added" || result.status === "removed") {
          set({ curated: { ...result.curated, revision: (current.revision ?? 0) + 1 } });
        }
        return result.status;
      },
      removeFavorite: (deckId, cardId) =>
        set((state) => {
          const next = dropFavorite(state.curated, deckId, cardId);
          if (sameFavoriteRefs(state.curated, next)) return {};
          return { curated: { ...next, revision: (state.curated.revision ?? 0) + 1 } };
        }),
      replaceFavorites: (library) =>
        set((state) => {
          const next = cleanCurated(library);
          if (sameFavoriteRefs(state.curated, next)) return {};
          return { curated: { ...next, revision: Math.max(next.revision ?? 0, (state.curated.revision ?? 0) + 1) } };
        }),
      setDeckOrder: (order) => set({ deckOrder: order.filter((id) => Number.isFinite(id)) }),
      ensureActiveLook: (id) =>
        set((state) => {
          if (state.activeDeckId === FAVORITES_DECK_ID && id !== FAVORITES_DECK_ID) return {};
          const key = String(id);
          if (id === FAVORITES_DECK_ID) {
            const look = completeLook({
              ...(state.deckLooks[key] ?? {}),
              cardTemplate: FAVORITES_PILE.template,
              cardWidth: FAVORITES_PILE.width,
              cardLength: FAVORITES_PILE.length,
              cardBack: FAVORITES_BACK,
              stockBack: FAVORITES_BACK,
            });
            const stored = state.deckLooks[key];
            if (state.activeDeckId === id && stored && looksEqual(stored, look) && looksEqual(lookFrom(state), look)) return {};
            return {
              activeDeckId: id,
              deckLooks: { ...state.deckLooks, [key]: look },
              ...look,
            };
          }
          const look = state.deckLooks[key] ?? lookFrom(state);
          const has = !!state.deckLooks[key];
          if (has && state.activeDeckId === id && looksEqual(lookFrom(state), look)) return {};
          return {
            activeDeckId: id,
            deckLooks: has ? state.deckLooks : { ...state.deckLooks, [key]: look },
            ...look,
          };
        }),
      saveDeckLook: (id, look) =>
        set((state) => {
          const next = completeLook(look);
          const key = String(id);
          const prev = state.deckLooks[key];
          if (prev && looksEqual(prev, next)) return {};
          return { deckLooks: { ...state.deckLooks, [key]: next } };
        }),
      commitDeckLook: (id, look) =>
        set((state) => {
          const next = completeLook(look);
          const key = String(id);
          const deckLooks = { ...state.deckLooks, [key]: next };
          if (state.activeDeckId === id) return { deckLooks, ...next };
          return { deckLooks };
        }),
      rememberSuit: (suit) =>
        set((state) => {
          const name = normalizeSuit(suit);
          if (!name || name === "custom" || isSuit(name) || state.customSuits.includes(name)) return {};
          return { customSuits: [...state.customSuits, name].slice(0, 40) };
        }),
      setSuitOrder: (deckId, order) =>
        set((state) => ({
          suitOrders: { ...state.suitOrders, [String(deckId)]: suitsOf(order) },
        })),
      setDeckConsent: (deckId, consent) =>
        set((state) => ({ deckConsents: { ...state.deckConsents, [String(deckId)]: consent } })),
      rememberDeckAbout: (deckId, about) =>
        set((state) => {
          const key = String(deckId);
          const next = { ...(state.deckAbouts ?? {}) };
          if (!about || isAboutEmpty(about)) delete next[key];
          else next[key] = about;
          return { deckAbouts: next };
        }),
      setCardConsent: (deckId, cardName, consent) =>
        set((state) => ({
          cardConsents: { ...state.cardConsents, [`${deckId}:${cardName}`]: consent },
        })),
      saveTableDefaults: ({ global, deckId, deck }) =>
        set((state) => ({
          ...(global !== undefined ? { tableGlobal: global } : null),
          ...(deckId != null && deck !== undefined
            ? { deckTablePrefs: { ...state.deckTablePrefs, [String(deckId)]: deck as TablePrefs } }
            : null),
        })),
      setCollectionLayout: (sections, order) =>
        set((state) => {
          const clean = cleanCollectionLayout(sections, order);
          const allowed = new Set(clean.order);
          const collectionMembers: Record<string, number[]> = {};
          for (const [section, ids] of Object.entries(state.collectionMembers ?? {})) {
            if (allowed.has(section) && section !== "yours" && Array.isArray(ids) && ids.length) collectionMembers[section] = ids;
          }
          return { collectionSections: clean.sections, collectionSectionOrder: clean.order, collectionMembers };
        }),
      setDeckSection: (deckId, sectionId) =>
        set((state) => {
          const collectionMembers: Record<string, number[]> = {};
          for (const [section, ids] of Object.entries(state.collectionMembers ?? {})) {
            const next = (ids ?? []).filter((id) => id !== deckId);
            if (next.length) collectionMembers[section] = next;
          }
          if (sectionId && sectionId !== "yours") {
            collectionMembers[sectionId] = [...(collectionMembers[sectionId] ?? []), deckId];
          }
          return { collectionMembers };
        }),
      setPageOrder: (section, order) =>
        set((state) => {
          if (!/^(velomere|reference|yours|oracle|custom-[a-z0-9-]{4,48})$/.test(section)) return {};
          const next = order.map(String).filter(Boolean).slice(0, 200);
          return { pageOrder: { ...(state.pageOrder ?? {}), [section]: next } };
        }),
    }),
    {
      name: "lumen-journal",
      version: 21,
      storage: quietJSONStorage(),
      partialize: (state) => ({
        readings: state.readings,
        dreams: state.dreams,
        rituals: state.rituals,
        conversations: state.conversations,
        personal: state.personal ?? [],
        personalTitle: cleanPersonalTitle(state.personalTitle),
        personalNamed: state.personalNamed === true,
        labels: state.labels,
        customSuits: state.customSuits,
        suitOrders: state.suitOrders,
        deckConsents: state.deckConsents,
        cardConsents: state.cardConsents,
        deckLooks: state.deckLooks,
        deckAbouts: state.deckAbouts,
        deckOrder: state.deckOrder,
        tableGlobal: state.tableGlobal,
        deckTablePrefs: state.deckTablePrefs,
        collectionSections: state.collectionSections,
        collectionSectionOrder: state.collectionSectionOrder,
        collectionMembers: state.collectionMembers,
        pageOrder: state.pageOrder,
        shuffleLocked: state.shuffleLocked,
        includeReversals: state.includeReversals,
        activeDeckId: state.activeDeckId,
        curated: cleanCurated(state.curated),
        ...lookFrom(state),
      }),
      migrate: (persisted, version) => {
        const state = (persisted && typeof persisted === "object" ? { ...(persisted as Record<string, unknown>) } : {}) as Record<string, any>;
        if (version < 12) {
          state.readings = Array.isArray(state.readings)
            ? state.readings.map((item: any) => ({ ...item, labelIds: ids(item?.labelIds) }))
            : [];
          state.dreams = Array.isArray(state.dreams)
            ? state.dreams.map((item: any) => ({ ...item, labelIds: ids(item?.labelIds) }))
            : [];
          state.rituals = Array.isArray(state.rituals)
            ? state.rituals.map((item: any) => ({
                ...item,
                labelIds: ids(item?.labelIds),
                image: typeof item?.image === "string" ? item.image : null,
              }))
            : [];
        }
        if (version < 13) {
          state.readings = (Array.isArray(state.readings) ? state.readings : []).map((item: any) => ({
            ...item,
            deckName: typeof item?.deckName === "string" ? item.deckName : "",
            cardName: typeof item?.cardName === "string" ? item.cardName : "",
          }));
        }
        if (version < 14) {
          state.customSuits = Array.isArray(state.customSuits)
            ? state.customSuits.filter((item: unknown) => typeof item === "string")
            : [];
          if (typeof state.shuffleLocked !== "boolean") state.shuffleLocked = true;
        }
        if (version < 15 && typeof state.shuffleLocked !== "boolean") state.shuffleLocked = true;
        if (version < 16 && !Array.isArray(state.conversations)) state.conversations = [];
        if (version < 17) {
          if (!state.deckConsents || typeof state.deckConsents !== "object") state.deckConsents = {};
          if (!state.cardConsents || typeof state.cardConsents !== "object") state.cardConsents = {};
        }
        if (version < 18) {
          const scrub = (back: unknown) =>
            typeof back === "string" && /\/cards\/velomere|\/cards\/procedural|card-back-velomere|card-border-velomere/i.test(back)
              ? "/cards/catalog/rider-waite-smith/back.jpg?v=2"
              : back;
          state.cardBack = scrub(state.cardBack);
          if (state.deckLooks && typeof state.deckLooks === "object") {
            for (const look of Object.values(state.deckLooks as Record<string, { cardBack?: unknown }>)) {
              if (look && typeof look === "object") look.cardBack = scrub(look.cardBack);
            }
          }
        }
        if (version < 19) state.deckAbouts = cleanAboutMap(state.deckAbouts);
        if (version < 20) {
          state.personal = Array.isArray(state.personal) ? state.personal : [];
          state.personalTitle = cleanPersonalTitle(state.personalTitle);
          state.personalNamed = state.personalNamed === true;
        }
        if (version < 21) state.curated = cleanCurated(state.curated);
        return state as JournalState;
      },
    },
  ),
);

/** Give each locked library deck the official look while it still uses its catalog back. */
export function applyStarterDecks(decks: { id: number; name: string; locked?: boolean; catalogSlug?: string | null }[]) {
  const state = useJournal.getState();
  const deckLooks = { ...state.deckLooks };
  const suitOrders = { ...state.suitOrders };
  let changed = false;
  const touchLook = (id: number, next: DeckLook) => {
    const key = String(id);
    const prev = deckLooks[key];
    if (prev && looksEqual(prev, next)) return;
    deckLooks[key] = next;
    changed = true;
  };
  const touchOrder = (id: number, order: readonly string[]) => {
    const key = String(id);
    const prev = suitOrders[key];
    if (prev && prev.join("\0") === order.join("\0")) return;
    suitOrders[key] = [...order];
    changed = true;
  };
  for (const deck of decks) {
    if (deck.locked === false) continue;
    const spec = (deck.catalogSlug ? libraryBySlug(deck.catalogSlug) : undefined) ?? libraryByName(deck.name);
    if (!spec) continue;
    const key = String(deck.id);
    const current = deckLooks[key];
    const officialBack = !current?.cardBack || current.cardBack.startsWith(`/cards/catalog/${spec.slug}/`);
    const reading = current
      ? {
          ...(current.readingHand ? { readingHand: current.readingHand } : {}),
          ...(typeof current.deckIncludeReversals === "boolean" ? { deckIncludeReversals: current.deckIncludeReversals } : {}),
          ...(current.shuffleStyle ? { shuffleStyle: current.shuffleStyle } : {}),
          ...(current.cutStyleId ? { cutStyleId: current.cutStyleId } : {}),
          ...(typeof current.deckHistory === "boolean" ? { deckHistory: current.deckHistory } : {}),
          ...(current.defaultSpreadId ? { defaultSpreadId: current.defaultSpreadId } : {}),
        }
      : { defaultSpreadId: "std-one-card" };
    const next = completeLook({ ...spec.look, cardBack: spec.back, ...reading });
    if (!current || officialBack) touchLook(deck.id, next);
    if (!suitOrders[key]) touchOrder(deck.id, spec.suits);
  }
  if (changed) useJournal.setState({ deckLooks, suitOrders });
}
