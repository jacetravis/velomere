import type { SettingsDocument } from "@/lib/ai/consent";
import { useJournal } from "@/lib/journal/store";
import { cleanCurated } from "@/lib/collections/favorites";
import { rememberAtmosphere } from "@/lib/solace/atmosphere";
import { applyAccessWithoutIncrease, rememberEnterSend, rememberHandsFree, rememberListenSeconds, rememberRate, rememberSilenceSeconds, rememberSpeak } from "@/lib/solace/speech";
import { useSpreads } from "@/lib/spreads/store";
import { isCutStyle, setCutStyle } from "@/lib/cut-style";
import { parseTableLibrary } from "@/lib/table-backup";
import { setReadingHand, setVelomereHand } from "@/lib/table-hands";
import { isThemeId, setThemeId } from "@/lib/themes";
import { saveProgress } from "@/lib/tutorials/progress";

function resolveDeckId(key: string, knownDeckIds: ReadonlySet<string>, deckIdsByKey?: ReadonlyMap<string, number>) {
  if (deckIdsByKey?.has(key)) return deckIdsByKey.get(key) ?? null;
  if (/^\d+$/.test(key) && knownDeckIds.has(key)) return Number(key);
  return null;
}

export function applyNonAiSettings(
  document: SettingsDocument,
  knownDeckIds: ReadonlySet<string>,
  accountId: string,
  deckIdsByKey?: ReadonlyMap<string, number>,
) {
  const unknownDecks: string[] = [];
  const { settings } = document;
  if (settings.theme && isThemeId(settings.theme)) setThemeId(settings.theme);
  if (settings.table.readingHand) setReadingHand(settings.table.readingHand);
  if (settings.table.velomereHand) setVelomereHand(settings.table.velomereHand);
  if (settings.table.includeReversals != null) useJournal.getState().setIncludeReversals(settings.table.includeReversals);
  if (settings.table.cutStyle && isCutStyle(settings.table.cutStyle)) setCutStyle(settings.table.cutStyle);
  if (typeof settings.table.shuffleLocked === "boolean") useJournal.getState().setShuffleLocked(settings.table.shuffleLocked);
  if (settings.table.spreadOverlay && typeof window !== "undefined") window.localStorage.setItem("solace-spread-overlay", settings.table.spreadOverlay);
  if (settings.table.global) useJournal.getState().saveTableDefaults({ global: settings.table.global });
  for (const [id, prefs] of Object.entries(settings.table.decks)) {
    const deckId = resolveDeckId(id, knownDeckIds, deckIdsByKey);
    if (deckId == null) {
      unknownDecks.push(id);
      continue;
    }
    useJournal.getState().saveTableDefaults({ deckId, deck: prefs });
  }
  if (settings.atmosphere) {
    rememberAtmosphere({
      enabled: settings.atmosphere.enabled,
      softness: settings.atmosphere.softness,
      dim: settings.atmosphere.dim,
      readAlong: settings.atmosphere.readAlong,
    });
  }
  if (settings.voice) {
    if (Number.isFinite(settings.voice.listenSeconds)) rememberListenSeconds(settings.voice.listenSeconds);
    if (Number.isFinite(settings.voice.silenceSeconds)) rememberSilenceSeconds(settings.voice.silenceSeconds);
    rememberHandsFree(accountId, settings.voice.handsFree);
    rememberEnterSend(settings.voice.enterSends);
    rememberSpeak(settings.voice.speak);
    if (Number.isFinite(settings.voice.rate)) rememberRate(settings.voice.rate);
  }
  if (settings.tutorials && typeof window !== "undefined") saveProgress(window.localStorage, settings.tutorials);
  const journalBlocked = settings.journalAccess ? applyAccessWithoutIncrease(settings.journalAccess) : [];
  const parsed = settings.spreads ? parseTableLibrary({ spreads: settings.spreads }).spreads : null;
  if (parsed) {
    for (const spread of [...Object.values(parsed.overlays), ...parsed.custom]) useSpreads.getState().saveSpread(spread);
  }
  const collection = settings.collection;
  if (collection) {
    useJournal.getState().setCollectionLayout(collection.sections, collection.order);
    for (const [section, keys] of Object.entries(collection.members)) {
      for (const key of keys) {
        const deckId = resolveDeckId(key, knownDeckIds, deckIdsByKey);
        if (deckId == null) unknownDecks.push(key);
        else useJournal.getState().setDeckSection(deckId, section);
      }
    }
    const order = collection.deckOrder.flatMap((key) => {
      const deckId = resolveDeckId(key, knownDeckIds, deckIdsByKey);
      if (deckId == null) {
        unknownDecks.push(key);
        return [];
      }
      return [deckId];
    });
    if (order.length) useJournal.getState().setDeckOrder(order);
    if (collection.curated) useJournal.getState().replaceFavorites(cleanCurated(collection.curated));
    for (const [section, keys] of Object.entries(collection.pageOrder)) {
      const mapped = keys.map((key) => {
        if (!/^\d+$/.test(key) && !knownDeckIds.has(key)) return key;
        const deckId = resolveDeckId(key, knownDeckIds, deckIdsByKey);
        if (deckId == null) {
          unknownDecks.push(key);
          return "";
        }
        return String(deckId);
      }).filter(Boolean);
      if (mapped.length) useJournal.getState().setPageOrder(section, mapped);
    }
  }
  return { unknownDecks: [...new Set(unknownDecks)], journalBlocked };
}
