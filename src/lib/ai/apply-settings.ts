import type { SettingsDocument } from "@/lib/ai/consent";
import { useJournal } from "@/lib/journal/store";
import { rememberAtmosphere } from "@/lib/solace/atmosphere";
import { applyAccessWithoutIncrease, rememberEnterSend, rememberHandsFree, rememberListenSeconds, rememberRate, rememberSilenceSeconds, rememberSpeak } from "@/lib/solace/speech";
import { useSpreads } from "@/lib/spreads/store";
import { isCutStyle, setCutStyle } from "@/lib/cut-style";
import { parseTableLibrary } from "@/lib/table-backup";
import { setReadingHand, setVelomereHand } from "@/lib/table-hands";
import { isThemeId, setThemeId } from "@/lib/themes";
import { saveProgress } from "@/lib/tutorials/progress";

export function applyNonAiSettings(document: SettingsDocument, knownDeckIds: ReadonlySet<string>, accountId: string) {
  const unknownDecks: string[] = [];
  const { settings } = document;
  if (settings.theme && isThemeId(settings.theme)) setThemeId(settings.theme);
  if (settings.table.readingHand) setReadingHand(settings.table.readingHand);
  if (settings.table.velomereHand) setVelomereHand(settings.table.velomereHand);
  if (settings.table.includeReversals != null) useJournal.getState().setIncludeReversals(settings.table.includeReversals);
  if (settings.table.cutStyle && isCutStyle(settings.table.cutStyle)) setCutStyle(settings.table.cutStyle);
  if (settings.table.spreadOverlay && typeof window !== "undefined") window.localStorage.setItem("solace-spread-overlay", settings.table.spreadOverlay);
  if (settings.table.global) useJournal.getState().saveTableDefaults({ global: settings.table.global });
  for (const [id, prefs] of Object.entries(settings.table.decks)) {
    if (!knownDeckIds.has(id)) {
      unknownDecks.push(id);
      continue;
    }
    useJournal.getState().saveTableDefaults({ deckId: Number(id), deck: prefs });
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
    if (settings.voice.listenSeconds) rememberListenSeconds(settings.voice.listenSeconds);
    if (settings.voice.silenceSeconds) rememberSilenceSeconds(settings.voice.silenceSeconds);
    rememberHandsFree(accountId, settings.voice.handsFree);
    rememberEnterSend(settings.voice.enterSends);
    rememberSpeak(settings.voice.speak);
    if (settings.voice.rate) rememberRate(settings.voice.rate);
  }
  if (settings.tutorials && typeof window !== "undefined") saveProgress(window.localStorage, settings.tutorials);
  const journalBlocked = settings.journalAccess ? applyAccessWithoutIncrease(settings.journalAccess) : [];
  const parsed = settings.spreads ? parseTableLibrary({ spreads: settings.spreads }).spreads : null;
  if (parsed) {
    for (const spread of [...Object.values(parsed.overlays), ...parsed.custom]) useSpreads.getState().saveSpread(spread);
  }
  return { unknownDecks, journalBlocked };
}
