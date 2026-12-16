"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { CUT_STYLES, cutStyle, isCutStyle, setCutStyle, subscribeCutStyle } from "@/lib/cut-style";
import { deckHistoryOn } from "@/lib/physical-deck/catalog-order";
import { setShuffleAnimation, shuffleAnimation, subscribeShuffleAnimation } from "@/lib/shuffle-animation";
import { readingHand, setReadingHand, subscribeHands } from "@/lib/table-hands";
import { useJournal, type DeckLook } from "@/lib/journal/store";
import type { ShuffleAnimationId } from "@/lib/shuffle-animation";
import type { CutStyleId } from "@/lib/cut-style";
import type { TableHand } from "@/lib/table-hands";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { useSpreads } from "@/lib/spreads/store";
import { installDeckSpread } from "@/lib/deck-table-spread";

export function deckHistoryKey(userId: string | null | undefined) {
  return `solace-deck-history:${userId ?? "local"}`;
}


export function applyDeckTablePrefs(
  look: Partial<DeckLook> | null | undefined,
  userId?: string | null,
  options?: { forceSpread?: boolean; spread?: boolean },
) {
  if (!look) return;
  if (look.readingHand === "left" || look.readingHand === "right") setReadingHand(look.readingHand);
  if (typeof look.deckIncludeReversals === "boolean") useJournal.getState().setIncludeReversals(look.deckIncludeReversals);
  if (typeof look.shuffleStyle === "string") setShuffleAnimation(look.shuffleStyle as ShuffleAnimationId);
  if (typeof look.cutStyleId === "string" && isCutStyle(look.cutStyleId)) setCutStyle(look.cutStyleId);
  if (typeof look.deckHistory === "boolean") {
    try {
      window.localStorage.setItem(deckHistoryKey(userId), look.deckHistory ? "on" : "off");
    } catch {
      /* This visit keeps the choice. */
    }
    window.dispatchEvent(new Event("solace-deck-history"));
  }
  if (options?.spread !== false && typeof look.defaultSpreadId === "string" && look.defaultSpreadId) {
    installDeckSpread(look.defaultSpreadId, options?.forceSpread === true);
  }
}

type DeckScope = {
  deckId: number;
  look: Partial<DeckLook>;
  active: boolean;
  onChange: (patch: Partial<DeckLook>) => void;
};

export function ReadingTableSettings({ deck }: { deck?: DeckScope } = {}) {
  const { user } = useCurrentUserState();
  const liveHand = useSyncExternalStore(subscribeHands, readingHand, () => "right" as const);
  const liveCut = useSyncExternalStore(subscribeCutStyle, cutStyle, () => cutStyle());
  const liveShuffle = useSyncExternalStore(subscribeShuffleAnimation, shuffleAnimation, () => shuffleAnimation());
  const liveReversals = useJournal((state) => state.includeReversals);
  const setIncludeReversals = useJournal((state) => state.setIncludeReversals);
  const [liveHistory, setLiveHistory] = useState(true);
  useEffect(() => {
    try {
      setLiveHistory(deckHistoryOn(window.localStorage.getItem(deckHistoryKey(user?.id))));
    } catch {
      setLiveHistory(true);
    }
  }, [user?.id]);
  const scoped = Boolean(deck);
  const hand: TableHand = deck?.look.readingHand === "left" || deck?.look.readingHand === "right" ? deck.look.readingHand : liveHand;
  const includeReversals = typeof deck?.look.deckIncludeReversals === "boolean" ? deck.look.deckIncludeReversals : liveReversals;
  const shuffle = typeof deck?.look.shuffleStyle === "string" ? deck.look.shuffleStyle : liveShuffle;
  const cut = typeof deck?.look.cutStyleId === "string" && isCutStyle(deck.look.cutStyleId) ? deck.look.cutStyleId : liveCut;
  const history = typeof deck?.look.deckHistory === "boolean" ? deck.look.deckHistory : liveHistory;
  const liveSpread = useSpreads((s) => s.activeSpreadId);
  const standardOrder = useSpreads((s) => s.standardOrder);
  const customOrder = useSpreads((s) => s.customOrder);
  const customSpreads = useSpreads((s) => s.custom);
  const overlays = useSpreads((s) => s.overlays);
  const spreads = useMemo(() => {
    const { standard, mine } = useSpreads.getState().list();
    return [...standard, ...mine];
  }, [standardOrder, customOrder, customSpreads, overlays]);
  const id = (name: string) => (deck ? `deck-${deck.deckId}-${name}` : `settings-${name}`);
  const write = (patch: Partial<DeckLook>) => {
    if (deck) {
      deck.onChange(patch);
      return;
    }
    applyDeckTablePrefs(patch, user?.id);
  };
  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={id("reading-hand")}>Shuffle hand</Label>
        <Switch
          id={id("reading-hand")}
          checked={hand === "left"}
          onCheckedChange={(on) => write({ readingHand: on ? "left" : "right" })}
          aria-label="Shuffle hand"
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor={id("reversals")}>Allow reversed cards</Label>
        <Switch
          id={id("reversals")}
          checked={includeReversals}
          onCheckedChange={(on) => {
            if (!scoped) setIncludeReversals(on);
            write({ deckIncludeReversals: on });
          }}
        />
      </div>
      <label className="grid gap-1 text-sm" htmlFor={id("shuffle-style")}>
        Shuffle style
        <select
          id={id("shuffle-style")}
          className="h-11 rounded-xl border border-border bg-bg px-3"
          value={shuffle}
          onChange={(event) => {
            const next = event.target.value;
            if (next === "original" || next === "overhand" || next === "riffle_bridge" || next === "hindu" || next === "table_wash" || next === "three_packet_cut") {
              write({ shuffleStyle: next });
            }
          }}
        >
          <option value="original">Original</option>
          <option value="overhand">Overhand</option>
          <option value="riffle_bridge">Riffle & Bridge</option>
          <option value="hindu">Hindu</option>
          <option value="table_wash">Table Wash</option>
          <option value="three_packet_cut">Three-Packet Cut</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm" htmlFor={id("cut-style")}>
        Cut style
        <select
          id={id("cut-style")}
          className="h-11 rounded-xl border border-border bg-bg px-3"
          value={cut}
          onChange={(event) => {
            if (isCutStyle(event.target.value)) write({ cutStyleId: event.target.value });
          }}
        >
          {CUT_STYLES.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      </label>
      <div className="flex items-center justify-between gap-3">
        <div>
          <Label htmlFor={id("deck-history")}>Deck history</Label>
          <p className="text-xs text-subtle">On starts from the order you left. Off sorts to card order first.</p>
        </div>
        <Switch
          id={id("deck-history")}
          checked={history}
          onCheckedChange={(on) => write({ deckHistory: on })}
        />
      </div>
      <label className="grid gap-1 text-sm" htmlFor={id("default-spread")}>
        Default spread
        <select
          id={id("default-spread")}
          className="h-11 rounded-xl border border-border bg-bg px-3"
          value={deck?.look.defaultSpreadId ?? liveSpread}
          onChange={(event) => write({ defaultSpreadId: event.target.value })}
        >
          {spreads.map((spread) => (
            <option key={spread.id} value={spread.id}>{spread.name}</option>
          ))}
        </select>
        <span className="text-xs text-subtle">The table dropdown can still change it for one sitting.</span>
      </label>
    </div>
  );
}
