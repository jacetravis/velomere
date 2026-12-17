"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { neutralLight, setNeutralLight, subscribeNeutralLight } from "@/lib/table/neutral-light";

export function RendererCalibration() {
  const on = useSyncExternalStore(subscribeNeutralLight, neutralLight, () => false);
  return (
    <div className="grid gap-3 px-1 pb-2 text-sm leading-relaxed">
      <Button type="button" variant={on ? "default" : "secondary"} aria-pressed={on} onClick={() => setNeutralLight(!on)}>
        {on ? "Neutral light is on" : "Neutral light is off"}
      </Button>
      <p className="text-subtle">
        This view lasts for this tab only. It hides the room lamp, the table-edge wash, the vignette, and the lamp-colored shadows on a moving card. The saved room, the deck, and the shuffle stay as they are.
      </p>
      <ol className="grid list-decimal gap-2 pl-5 text-subtle">
        <li>Import Chromatic Calibration v2 as its own deck. Do not replace the existing Chromatic Calibration deck.</li>
        <li>Turn neutral light on. Choose Chromatic Tableau. Do not shuffle, so the imported order stays the deal order. Deal nineteen cards, gather, then deal the rest.</li>
        <li>Compare the same arrangement with neutral light off, in each room, without moving the cards. Source colors are the sRGB values in the card text. A screen is not a measuring instrument.</li>
      </ol>
    </div>
  );
}
