"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { adoptDeviceOwner } from "@/lib/auth/guest-vault";
import { createSyncGate } from "@/lib/solace/library-sync-gate";
import { getLibrary, saveLibrary } from "@/lib/journal/server";
import { shrinkDataUrl } from "@/lib/cards/image";
import { cleanAboutMap, type DeckAbout } from "@/lib/cards/about";
import { consentFrom, keptConsents } from "@/lib/consent";
import { cleanWebsite, cleanYoutube } from "@/lib/links";
import { conversationFromBackup } from "@/lib/journal/backup";
import { DEFAULT_LOOK, useJournal, cleanCollectionLayout, cleanCollectionMembers, cleanPageOrder, cleanPersonalTitle, type Conversation, type DeckLook, type Dream, type JournalLabel, type PersonalEntry, type Reading, type Ritual } from "@/lib/journal/store";
import { cleanCurated, emptyCurated, mergeCurated, type CuratedLibrary } from "@/lib/collections/favorites";
import { cleanTablePrefs, type TablePrefs } from "@/lib/table-prefs-data";
import type { CollectionSection } from "@/lib/journal/store";
import { readingHand, setReadingHand, setVelomereHand, velomereHand, type TableHand } from "@/lib/table-hands";
import { applyJournalAccess, confirmJournalAccount, enterSends, journalAccess, prepareJournalAccount, rememberEnterSend } from "@/lib/solace/speech";
import { libraryAttempt, libraryPhase, libraryReadyAccount, setLibraryPhase, setLibraryReady, subscribeLibraryReady } from "@/lib/journal/ready";
import { cancelBackup, noteAccount } from "@/lib/backup/run";
import { disconnectDrive } from "@/lib/backup/drive";
import type { UploadConsent } from "@/lib/consent";

const CLAIM_KEY = "lumen-library-claimed";
let libraryFaultNoted = false;

function reportLibraryFault() {
  if (libraryFaultNoted) return;
  libraryFaultNoted = true;
  try {
    toast("The saved library could not be read. Nothing was reset.");
  } catch {
    /* The table still opens. */
  }
}

type LibraryData = {
  readings: Reading[];
  dreams: Dream[];
  rituals?: Ritual[];
  conversations?: Conversation[];
  personal?: PersonalEntry[];
  personalTitle?: string;
  personalNamed?: boolean;
  deckLooks: Record<string, DeckLook>;
  deckAbouts?: Record<string, DeckAbout>;
  deckOrder: number[];
  tableGlobal?: TablePrefs | null;
  deckTablePrefs?: Record<string, TablePrefs>;
  collectionSections?: CollectionSection[];
  collectionSectionOrder?: string[];
  collectionMembers?: Record<string, number[]>;
  pageOrder?: Record<string, string[]>;
  labels?: JournalLabel[];
  customSuits?: string[];
  suitOrders?: Record<string, string[]>;
  deckConsents?: Record<string, UploadConsent>;
  cardConsents?: Record<string, UploadConsent>;
  shuffleLocked?: boolean;
  shuffleVersion?: number;
  includeReversals: boolean;
  activeDeckId: number | null;
  curated?: CuratedLibrary;
  edge: number;
  edgeColor: number;
  edgeSat: number;
  edgeLight: number;
  cardThickness: number;
  cardRadius: number;
  cardWidth: number;
  cardLength: number;
  cardLocked: boolean;
  cardTemplate: DeckLook["cardTemplate"];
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
  lookVersion?: number;
  readingHand?: TableHand;
  velomereHand?: TableHand;
  enterSends?: boolean;
  journalAccess?: boolean | { card?: boolean; dream?: boolean; ritual?: boolean; solace?: boolean };
};

export function useLibraryPhase(): "idle" | "loading" | "ready" | "failed" {
  return useSyncExternalStore(subscribeLibraryReady, libraryPhase, () => "idle");
}

export function useLibraryAttempt(): number {
  return useSyncExternalStore(subscribeLibraryReady, libraryAttempt, () => 0);
}

export function useLibraryReady(userId: string | null): boolean {
  const current = useSyncExternalStore(subscribeLibraryReady, libraryReadyAccount, () => null);
  return userId !== null && current === userId;
}

function blankLibrary(): LibraryData {
  return {
    readings: [],
    dreams: [],
    rituals: [],
    conversations: [],
    personal: [],
    personalTitle: "Personal",
    personalNamed: false,
    deckLooks: {},
    deckAbouts: {},
    deckOrder: [],
    tableGlobal: null,
    deckTablePrefs: {},
    collectionSections: [],
    collectionSectionOrder: [],
    collectionMembers: {},
    pageOrder: {},
    labels: [],
    customSuits: [],
    suitOrders: {},
    deckConsents: {},
    cardConsents: {},
    shuffleLocked: true,
    includeReversals: true,
    activeDeckId: null,
    curated: emptyCurated(),
    ...DEFAULT_LOOK,
    lookVersion: 1,
    readingHand: "right",
    velomereHand: "right",
    enterSends: true,
    journalAccess: { card: false, dream: false, ritual: false, solace: false },
  };
}

function snapshot(): LibraryData {
  const state = useJournal.getState();
  return {
    readings: state.readings ?? [],
    dreams: state.dreams ?? [],
    rituals: state.rituals ?? [],
    conversations: state.conversations ?? [],
    personal: state.personal ?? [],
    personalTitle: cleanPersonalTitle(state.personalTitle),
    personalNamed: state.personalNamed === true,
    deckLooks: state.deckLooks ?? {},
    deckAbouts: state.deckAbouts ?? {},
    deckOrder: state.deckOrder ?? [],
    tableGlobal: state.tableGlobal ?? null,
    deckTablePrefs: state.deckTablePrefs ?? {},
    collectionSections: state.collectionSections ?? [],
    collectionSectionOrder: state.collectionSectionOrder ?? [],
    collectionMembers: state.collectionMembers ?? {},
    pageOrder: state.pageOrder ?? {},
    labels: state.labels ?? [],
    customSuits: state.customSuits ?? [],
    suitOrders: keptSuitOrders(state.suitOrders),
    deckConsents: keptConsents(state.deckConsents),
    cardConsents: keptConsents(state.cardConsents),
    shuffleLocked: state.shuffleLocked !== false,
    shuffleVersion: 1,
    includeReversals: state.includeReversals,
    activeDeckId: state.activeDeckId,
    curated: cleanCurated(state.curated),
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
    lookVersion: 1,
    readingHand: readingHand(),
    velomereHand: velomereHand(),
    enterSends: enterSends(),
    journalAccess: journalAccess(),
  };
}

async function tightPicture(url: string | null | undefined, max: number) {
  if (!url || !url.startsWith("data:image/") || url.length <= 180_000) return url ?? null;
  try {
    return await shrinkDataUrl(url, max);
  } catch {
    return url;
  }
}

async function compactLibrary(data: LibraryData): Promise<LibraryData> {
  if (JSON.stringify(data).length < 900_000) return data;
  const deckLooks: Record<string, DeckLook> = {};
  for (const [id, look] of Object.entries(data.deckLooks ?? {})) {
    deckLooks[id] = {
      ...look,
      cardBack: await tightPicture(look.cardBack, 480),
      stockBack: look.stockBack ? await tightPicture(look.stockBack, 480) : look.stockBack,
      tableImage: await tightPicture(look.tableImage, 960),
    };
  }
  return {
    ...data,
    cardBack: await tightPicture(data.cardBack, 480),
    ...(data.stockBack ? { stockBack: await tightPicture(data.stockBack, 480) } : {}),
    tableImage: await tightPicture(data.tableImage, 960),
    deckLooks,
    readings: await Promise.all(
      (data.readings ?? []).map(async (reading) => ({
        ...reading,
        image: await tightPicture(reading.image, 720),
      })),
    ),
    rituals: await Promise.all(
      (data.rituals ?? []).map(async (ritual) => ({
        ...ritual,
        image: await tightPicture(ritual.image, 720),
      })),
    ),
  };
}

async function pushLibrary(data: LibraryData) {
  await saveLibrary({ data: await compactLibrary(data) });
}

let syncAccount: string | null = null;
const libraryGate = createSyncGate();

export function librarySyncCurrent() {
  return Boolean(syncAccount) && libraryGate.current();
}

export async function flushAccountLibrary(options?: { force?: boolean }): Promise<"synced" | "local"> {
  if (!syncAccount) return "local";
  if (!options?.force && libraryGate.current()) return "synced";
  const epoch = libraryGate.capture();
  try {
    await pushLibrary(snapshot());
    libraryGate.notePushed(epoch);
    return "synced";
  } catch {
    return "local";
  }
}

function legacyDarkEdge(look: Partial<DeckLook> | undefined) {
  return (
    !!look &&
    look.edge === 100 &&
    look.edgeColor === 0 &&
    look.edgeSat === 0 &&
    look.edgeLight === 100
  );
}

function currentDarkLooks(data: Partial<LibraryData>): Partial<LibraryData> {
  if (data.lookVersion === 1) return data;
  const deckLooks = { ...(data.deckLooks ?? {}) };
  for (const [id, look] of Object.entries(deckLooks)) {
    if (legacyDarkEdge(look)) deckLooks[id] = { ...look, edgeLight: 26 };
  }
  return {
    ...data,
    ...(legacyDarkEdge(data) ? { edgeLight: 26 } : null),
    deckLooks,
    lookVersion: 1,
  };
}

function keptIds(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function clockTime(value: unknown) {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : "";
}

function keptLabels(value: unknown): JournalLabel[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const label = item as Partial<JournalLabel>;
    const name = typeof label.name === "string" ? label.name.trim().slice(0, 32) : "";
    if (typeof label.id !== "string" || !name) return [];
    if (typeof label.color !== "string" || !/^#[0-9a-fA-F]{6}$/.test(label.color)) return [];
    return [{ id: label.id, name, color: label.color }];
  });
}

function keptSuitOrders(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string[]> = {};
  for (const [key, list] of Object.entries(value as Record<string, unknown>)) {
    if (!/^\d+$/.test(key) || !Array.isArray(list)) continue;
    const suits = list
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim().toLowerCase().slice(0, 40))
      .filter(Boolean)
      .slice(0, 40);
    if (suits.length > 0) out[key] = suits;
  }
  return out;
}

function asLibrary(saved: unknown): Partial<LibraryData> | null {
  let value = saved;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value) as unknown;
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Partial<LibraryData>;
}

function cleanedDeckPrefs(value: unknown) {
  const prefs: Record<string, TablePrefs> = {};
  if (!value || typeof value !== "object") return prefs;
  for (const [id, raw] of Object.entries(value as Record<string, unknown>)) {
    const next = cleanTablePrefs(raw);
    if (next) prefs[id] = next;
  }
  return prefs;
}

function applyLibrary(data: Partial<LibraryData>) {
  const layout = cleanCollectionLayout(data.collectionSections, data.collectionSectionOrder);
  useJournal.setState({
    readings: Array.isArray(data.readings)
      ? data.readings.flatMap((reading) => {
          if (!reading || typeof reading !== "object") return [];
          return [{
            ...reading,
            question: typeof reading.question === "string" ? reading.question : "",
            deckName: typeof reading.deckName === "string" ? reading.deckName : "",
            cardName: typeof reading.cardName === "string" ? reading.cardName : "",
            manual: reading.manual === true,
            image: typeof reading.image === "string" ? reading.image : null,
            labelIds: keptIds(reading.labelIds),
            websiteUrl: cleanWebsite(typeof reading.websiteUrl === "string" ? reading.websiteUrl : "") || undefined,
            videoUrl: cleanYoutube(typeof reading.videoUrl === "string" ? reading.videoUrl : "") || undefined,
            consent: consentFrom(reading.consent) || undefined,
          }];
        })
      : [],
    dreams: Array.isArray(data.dreams)
      ? data.dreams.flatMap((dream) => {
          if (!dream || typeof dream !== "object") return [];
          return [{
            ...dream,
            labelIds: keptIds(dream.labelIds),
            dreamedTime: clockTime(dream.dreamedTime) || undefined,
            websiteUrl: cleanWebsite(typeof dream.websiteUrl === "string" ? dream.websiteUrl : "") || undefined,
            videoUrl: cleanYoutube(typeof dream.videoUrl === "string" ? dream.videoUrl : "") || undefined,
            consent: consentFrom(dream.consent) || undefined,
          }];
        })
      : [],
    ...(Array.isArray(data.rituals)
      ? {
          rituals: data.rituals.flatMap((ritual) => {
            if (!ritual || typeof ritual !== "object") return [];
            return [{
              ...ritual,
              labelIds: keptIds(ritual.labelIds),
              heldTime: clockTime(ritual.heldTime) || undefined,
              websiteUrl: cleanWebsite(typeof ritual.websiteUrl === "string" ? ritual.websiteUrl : "") || undefined,
              videoUrl: cleanYoutube(typeof ritual.videoUrl === "string" ? ritual.videoUrl : "") || undefined,
              consent: consentFrom(ritual.consent) || undefined,
              image:
                typeof ritual.image === "string" &&
                ritual.image.startsWith("data:image/") &&
                ritual.image.length <= 1_500_000
                  ? ritual.image
                  : null,
            }];
          }),
        }
      : {}),
    ...(Array.isArray(data.conversations)
      ? {
          conversations: data.conversations
            .map(conversationFromBackup)
            .filter((item): item is Conversation => item != null),
        }
      : {}),
    ...(Array.isArray(data.personal)
      ? {
          personal: data.personal.flatMap((entry) => {
            if (!entry || typeof entry !== "object" || typeof entry.id !== "string" || typeof entry.body !== "string" || !entry.body.trim()) return [];
            const createdAt = typeof entry.createdAt === "string" ? entry.createdAt : new Date().toISOString();
            const writtenOn = typeof entry.writtenOn === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.writtenOn) ? entry.writtenOn : createdAt.slice(0, 10);
            const writtenTime = clockTime(entry.writtenTime);
            return [{
              id: entry.id,
              title: typeof entry.title === "string" ? entry.title : "",
              body: entry.body,
              writtenOn,
              ...(writtenTime ? { writtenTime } : {}),
              createdAt,
              updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : createdAt,
              labelIds: keptIds(entry.labelIds),
              websiteUrl: cleanWebsite(typeof entry.websiteUrl === "string" ? entry.websiteUrl : "") || undefined,
              videoUrl: cleanYoutube(typeof entry.videoUrl === "string" ? entry.videoUrl : "") || undefined,
              consent: consentFrom(entry.consent) || undefined,
            }];
          }),
        }
      : {}),
    ...(typeof data.personalTitle === "string" && data.personalTitle.trim() ? { personalTitle: cleanPersonalTitle(data.personalTitle) } : {}),
    ...(data.personalNamed === true ? { personalNamed: true } : {}),
    ...(Array.isArray(data.labels) ? { labels: keptLabels(data.labels) } : null),
    ...(Array.isArray(data.customSuits)
      ? {
          customSuits: data.customSuits
            .filter((item): item is string => typeof item === "string")
            .map((item) => item.trim().toLowerCase().slice(0, 40))
            .filter(Boolean),
        }
      : {}),
    ...(data.suitOrders !== undefined ? { suitOrders: keptSuitOrders(data.suitOrders) } : {}),
    ...(data.deckConsents !== undefined ? { deckConsents: keptConsents(data.deckConsents) } : {}),
    ...(data.cardConsents !== undefined ? { cardConsents: keptConsents(data.cardConsents) } : {}),
    ...(typeof data.shuffleLocked === "boolean" ? { shuffleLocked: data.shuffleLocked } : {}),
    deckLooks: data.deckLooks && typeof data.deckLooks === "object" ? data.deckLooks : {},
    deckAbouts: cleanAboutMap(data.deckAbouts),
    deckOrder: Array.isArray(data.deckOrder) ? data.deckOrder : [],
    tableGlobal: cleanTablePrefs(data.tableGlobal),
    deckTablePrefs: cleanedDeckPrefs(data.deckTablePrefs),
    collectionSections: layout.sections,
    collectionSectionOrder: layout.order,
    collectionMembers: cleanCollectionMembers(data.collectionMembers),
    pageOrder: cleanPageOrder(data.pageOrder),
    includeReversals: data.includeReversals === true,
    activeDeckId: typeof data.activeDeckId === "number" ? data.activeDeckId : null,
    curated: cleanCurated(data.curated),
    ...(typeof data.edge === "number" ? { edge: data.edge } : null),
    ...(typeof data.edgeColor === "number" ? { edgeColor: data.edgeColor } : null),
    ...(typeof data.edgeSat === "number" ? { edgeSat: data.edgeSat } : null),
    ...(typeof data.edgeLight === "number" ? { edgeLight: data.edgeLight } : null),
    ...(typeof data.cardThickness === "number" ? { cardThickness: data.cardThickness } : null),
    ...(typeof data.cardRadius === "number" ? { cardRadius: data.cardRadius } : null),
    ...(typeof data.cardWidth === "number" ? { cardWidth: data.cardWidth } : null),
    ...(typeof data.cardLength === "number" ? { cardLength: data.cardLength } : null),
    ...(typeof data.cardLocked === "boolean" ? { cardLocked: data.cardLocked } : null),
    ...(data.cardTemplate !== undefined ? { cardTemplate: data.cardTemplate } : null),
    ...(data.cardBack !== undefined ? { cardBack: data.cardBack } : null),
    ...(data.stockBack === null || typeof data.stockBack === "string" ? { stockBack: data.stockBack } : null),
    ...(typeof data.backX === "number" ? { backX: data.backX } : null),
    ...(typeof data.backY === "number" ? { backY: data.backY } : null),
    ...(typeof data.backScale === "number" ? { backScale: data.backScale } : null),
    ...(typeof data.backRotate === "number" ? { backRotate: data.backRotate } : null),
    ...(data.tableImage !== undefined ? { tableImage: typeof data.tableImage === "string" ? data.tableImage : null } : null),
    ...(typeof data.tableX === "number" ? { tableX: data.tableX } : null),
    ...(typeof data.tableY === "number" ? { tableY: data.tableY } : null),
    ...(typeof data.tableScale === "number" ? { tableScale: data.tableScale } : null),
    ...(typeof data.tableRotate === "number" ? { tableRotate: data.tableRotate } : null),
    ...(typeof data.tableColor === "number" ? { tableColor: data.tableColor } : null),
    ...(typeof data.tableSat === "number" ? { tableSat: data.tableSat } : null),
    ...(typeof data.tableLight === "number" ? { tableLight: data.tableLight } : null),
    ...(typeof data.tableContrast === "number" ? { tableContrast: data.tableContrast } : null),
    ...(typeof data.tableVignette === "number" ? { tableVignette: data.tableVignette } : null),
    ...(typeof data.deckScale === "number" ? { deckScale: data.deckScale } : null),
  });
  try {
    if (data.readingHand === "left" || data.readingHand === "right") setReadingHand(data.readingHand);
    if (data.velomereHand === "left" || data.velomereHand === "right") setVelomereHand(data.velomereHand);
    if (data.enterSends === true || (data.enterSends === false && window.localStorage.getItem("solace-enter-default-v2") === "on")) rememberEnterSend(data.enterSends);
    applyJournalAccess(data.journalAccess);
  } catch {
    /* A full device store keeps the library open in this sitting. */
  }
}

function waitForHydration() {
  if (useJournal.persist.hasHydrated()) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, 4000);
    const unsub = useJournal.persist.onFinishHydration(() => {
      window.clearTimeout(timer);
      unsub();
      resolve();
    });
  });
}

function readLibraryWithLimit() {
  return new Promise<{ data: ReturnType<typeof asLibrary>; timedOut: boolean }>((resolve) => {
    const timer = window.setTimeout(() => resolve({ data: null, timedOut: true }), 8000);
    void getLibrary()
      .then((data) => {
        window.clearTimeout(timer);
        resolve({ data: asLibrary(data), timedOut: false });
      })
      .catch(() => {
        window.clearTimeout(timer);
        resolve({ data: null, timedOut: false });
      });
  });
}

export function LibrarySync() {
  const { user, isPending } = useCurrentUserState();
  const userId = user?.id ?? null;
  const queryClient = useQueryClient();
  const ready = useRef<string | null>(null);
  const canPush = useRef(false);
  const attempt = useSyncExternalStore(subscribeLibraryReady, libraryAttempt, () => 0);

  useEffect(() => {
    noteAccount(isPending ? null : userId);
    if (isPending || !userId) {
      ready.current = null;
      syncAccount = null;
      prepareJournalAccount(null);
      setLibraryPhase("idle");
      cancelBackup();
      disconnectDrive();
      return;
    }
    let cancel = false;
    ready.current = null;
    canPush.current = false;
    syncAccount = null;
    libraryGate.reset();
    prepareJournalAccount(null);
    setLibraryPhase("loading");
    void (async () => {
      await waitForHydration();
      if (cancel) return;
      let adopted = false;
      try {
        adopted = adoptDeviceOwner(window.localStorage, userId);
      } catch {
        adopted = false;
      }
      if (adopted) {
        try {
          const [
            { reloadTutorialProgress },
            { announceTheme },
            { reloadDeviceSpreads },
            { reloadSolaceIdentity },
            { announceShuffleAnimation },
            { announceCutStyle },
            { announceHands },
          ] = await Promise.all([
            import("@/lib/tutorials/progress"),
            import("@/lib/themes"),
            import("@/lib/spreads/store"),
            import("@/lib/solace/store"),
            import("@/lib/shuffle-animation"),
            import("@/lib/cut-style"),
            import("@/lib/table-hands"),
          ]);
          if (cancel) return;
          reloadTutorialProgress();
          announceTheme();
          announceShuffleAnimation();
          announceCutStyle();
          announceHands();
          window.dispatchEvent(new Event("solace-atmosphere"));
          window.dispatchEvent(new Event("solace-device-owner"));
          await reloadDeviceSpreads();
          if (cancel) return;
          await reloadSolaceIdentity();
        } catch {
          /* A device vault miss does not lock the library. */
        }
      }
      if (cancel) return;
      const loaded = await readLibraryWithLimit();
      if (cancel) return;
      if (loaded.timedOut) {
        try {
          prepareJournalAccount(userId);
          confirmJournalAccount(userId);
        } catch {
          /* A full device store keeps the library open in this sitting. */
        }
        ready.current = userId;
        syncAccount = userId;
        canPush.current = false;
        setLibraryReady(userId);
        reportLibraryFault();
        return;
      }
      const saved = loaded.data;
      prepareJournalAccount(userId);
      let claim: string | null = null;
      try {
        claim = window.localStorage.getItem(CLAIM_KEY);
      } catch {
        claim = null;
      }
      const keep = async (data: LibraryData) => {
        try {
          await pushLibrary(data);
        } catch {
          /* The open copy stays. A failed save does not lock the table. */
        }
      };
      let applied = false;
      const epochAtApply = libraryGate.capture();
      try {
        if (saved) {
          const next = currentDarkLooks(saved);
          const upgraded = saved.shuffleVersion === 1 ? next : { ...next, shuffleLocked: true };
          const kept = { ...upgraded, curated: mergeCurated(useJournal.getState().curated, upgraded.curated) };
          applyLibrary(kept);
          if (saved.lookVersion !== 1 || saved.shuffleVersion !== 1) await keep(snapshot());
        } else if (!claim) {
          try {
            window.localStorage.setItem(CLAIM_KEY, userId);
          } catch {
            /* The claim can be written later. This sitting still opens. */
          }
          await keep(snapshot());
        } else if (claim !== userId) {
          const blank = blankLibrary();
          applyLibrary(blank);
          await keep(blank);
        }
        applied = true;
      } catch {
        /* The server copy was read. A local write must not lock the table. */
      }
      if (cancel) return;
      canPush.current = applied;
      if (applied && libraryGate.capture() === epochAtApply) libraryGate.notePushed(epochAtApply);
      try {
        confirmJournalAccount(userId);
      } catch {
        /* A full device store keeps the library open in this sitting. */
      }
      ready.current = userId;
      syncAccount = userId;
      setLibraryReady(userId);
      void queryClient.invalidateQueries({ queryKey: ["decks"] });
      void queryClient.invalidateQueries({ queryKey: ["cards"] });
    })().catch(() => {
      if (cancel) return;
      let held: string | null = null;
      try {
        held = window.localStorage.getItem(CLAIM_KEY);
      } catch {
        held = null;
      }
      if (held && held !== userId) {
        try {
          applyLibrary(blankLibrary());
        } catch {
          /* The empty sitting is already in memory if the write could not land. */
        }
      }
      try {
        prepareJournalAccount(userId);
      } catch {
        /* A full device store keeps the library open in this sitting. */
      }
      try {
        confirmJournalAccount(userId);
      } catch {
        /* A full device store keeps the library open in this sitting. */
      }
      ready.current = userId;
      syncAccount = userId;
      canPush.current = false;
      setLibraryReady(userId);
      reportLibraryFault();
    });
    return () => {
      cancel = true;
      syncAccount = null;
      prepareJournalAccount(null);
      if (libraryPhase() !== "failed") setLibraryPhase("idle");
      cancelBackup();
      disconnectDrive();
    };
  }, [userId, isPending, queryClient, attempt]);

  useEffect(() => {
    if (!userId) return;
    let timer = 0;
    const unsub = useJournal.subscribe(() => {
      libraryGate.noteEdit();
      if (!canPush.current || ready.current !== userId) return;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (!canPush.current || ready.current !== userId) return;
        const epoch = libraryGate.capture();
        void pushLibrary(snapshot()).then(() => libraryGate.notePushed(epoch)).catch(() => undefined);
      }, 800);
    });
    return () => {
      unsub();
      window.clearTimeout(timer);
    };
  }, [userId]);

  return null;
}
