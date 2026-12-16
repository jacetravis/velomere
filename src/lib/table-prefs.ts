import { setCutStyle, cutStyle } from "@/lib/cut-style";
import { useJournal } from "@/lib/journal/store";
import { setShuffleAnimation, shuffleAnimation } from "@/lib/shuffle-animation";
import { useSpreads } from "@/lib/spreads/store";
import { readingHand, setReadingHand } from "@/lib/table-hands";
import { cleanTablePrefs, defaultTablePrefs, type TablePrefs } from "@/lib/table-prefs-data";

export type { TablePrefs } from "@/lib/table-prefs-data";
export { cleanTablePrefs, defaultTablePrefs } from "@/lib/table-prefs-data";

export function captureTablePrefs(deckScale: number): TablePrefs {
  return (
    cleanTablePrefs({
      spreadId: useSpreads.getState().activeSpreadId,
      deckScale,
      hand: readingHand(),
      includeReversals: useJournal.getState().includeReversals === true,
      shuffleStyle: shuffleAnimation(),
      cutStyle: cutStyle(),
    }) ?? defaultTablePrefs(deckScale)
  );
}

export function resolveTablePrefs(deckId: number | null, deckScale = 100): TablePrefs {
  const state = useJournal.getState();
  const custom = deckId != null ? cleanTablePrefs(state.deckTablePrefs?.[String(deckId)]) : null;
  const global = cleanTablePrefs(state.tableGlobal);
  const base = custom ?? global ?? captureTablePrefs(deckScale);
  const saved = deckId != null ? state.deckLooks[String(deckId)]?.defaultSpreadId : undefined;
  if (typeof saved === "string" && saved && useSpreads.getState().effective(saved)) {
    return { ...base, spreadId: saved };
  }
  return base;
}

export function applyTablePrefs(prefs: TablePrefs) {
  setReadingHand(prefs.hand);
  setShuffleAnimation(prefs.shuffleStyle);
  setCutStyle(prefs.cutStyle);
  useJournal.getState().setIncludeReversals(prefs.includeReversals);
  const spreads = useSpreads.getState();
  if (spreads.activeSpreadId !== prefs.spreadId && spreads.effective(prefs.spreadId)) {
    spreads.setActive(prefs.spreadId);
  }
}
