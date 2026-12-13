"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { CUT_STYLES, cutStyle, isCutStyle, setCutStyle, subscribeCutStyle } from "@/lib/cut-style";
import { deckHistoryOn } from "@/lib/physical-deck/catalog-order";
import { setShuffleAnimation, shuffleAnimation, subscribeShuffleAnimation } from "@/lib/shuffle-animation";
import { readingHand, setReadingHand, subscribeHands } from "@/lib/table-hands";
import { useJournal } from "@/lib/journal/store";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

export function deckHistoryKey(userId: string | null | undefined) {
  return `solace-deck-history:${userId ?? "local"}`;
}

export function ReadingTableSettings() {
  const { user } = useCurrentUserState();
  const hand = useSyncExternalStore(subscribeHands, readingHand, () => "right" as const);
  const cut = useSyncExternalStore(subscribeCutStyle, cutStyle, () => cutStyle());
  const shuffle = useSyncExternalStore(subscribeShuffleAnimation, shuffleAnimation, () => shuffleAnimation());
  const includeReversals = useJournal((state) => state.includeReversals);
  const setIncludeReversals = useJournal((state) => state.setIncludeReversals);
  const [history, setHistory] = useState(true);
  useEffect(() => {
    try {
      setHistory(deckHistoryOn(window.localStorage.getItem(deckHistoryKey(user?.id))));
    } catch {
      setHistory(true);
    }
  }, [user?.id]);
  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="settings-reading-hand">Shuffle hand</Label>
        <Switch
          id="settings-reading-hand"
          checked={hand === "left"}
          onCheckedChange={(on) => setReadingHand(on ? "left" : "right")}
          aria-label="Shuffle hand"
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="settings-reversals">Allow reversed cards</Label>
        <Switch id="settings-reversals" checked={includeReversals} onCheckedChange={setIncludeReversals} />
      </div>
      <label className="grid gap-1 text-sm" htmlFor="settings-shuffle-style">
        Shuffle style
        <select
          id="settings-shuffle-style"
          className="h-11 rounded-xl border border-border bg-bg px-3"
          value={shuffle}
          onChange={(event) => {
            const next = event.target.value;
            if (next === "original" || next === "overhand" || next === "riffle_bridge" || next === "hindu" || next === "table_wash" || next === "three_packet_cut") {
              setShuffleAnimation(next);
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
      <label className="grid gap-1 text-sm" htmlFor="settings-cut-style">
        Cut style
        <select
          id="settings-cut-style"
          className="h-11 rounded-xl border border-border bg-bg px-3"
          value={cut}
          onChange={(event) => {
            if (isCutStyle(event.target.value)) setCutStyle(event.target.value);
          }}
        >
          {CUT_STYLES.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
        </select>
      </label>
      <div className="flex items-center justify-between gap-3">
        <div>
          <Label htmlFor="settings-deck-history">Deck history</Label>
          <p className="text-xs text-subtle">On starts from the order you left. Off sorts to card order first.</p>
        </div>
        <Switch
          id="settings-deck-history"
          checked={history}
          onCheckedChange={(on) => {
            setHistory(on);
            try {
              window.localStorage.setItem(deckHistoryKey(user?.id), on ? "on" : "off");
            } catch {
              /* This visit keeps the choice. */
            }
            window.dispatchEvent(new Event("solace-deck-history"));
          }}
        />
      </div>
    </div>
  );
}
