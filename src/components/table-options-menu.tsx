"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useJournal } from "@/lib/journal/store";
import { setShuffleAnimation, SHUFFLE_ANIMATIONS, shuffleAnimation, subscribeShuffleAnimation, type ShuffleAnimationId } from "@/lib/shuffle-animation";
import { readingHand, setReadingHand, subscribeHands, type TableHand } from "@/lib/table-hands";

function Choice({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={`rounded-full border px-3 py-1.5 text-left text-sm ${pressed ? "border-accent bg-bg text-fg" : "border-border text-fg/80"}`}
    >
      {children}
    </button>
  );
}

/** Shuffle, hand, and reversals. Nothing is stored until Save. */
export function TableOptionsMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (next: boolean) => void }) {
  const liveHand = useSyncExternalStore(subscribeHands, readingHand, () => "right" as const);
  const liveShuffle = useSyncExternalStore(subscribeShuffleAnimation, shuffleAnimation, () => shuffleAnimation());
  const liveReversals = useJournal((state) => state.includeReversals);
  const [hand, setHand] = useState<TableHand>("right");
  const [shuffle, setShuffle] = useState<ShuffleAnimationId>("riffle_bridge");
  const [reversals, setReversals] = useState(true);
  const [blocked, setBlocked] = useState(false);
  const seeded = useRef(false);

  useEffect(() => {
    if (!open) {
      seeded.current = false;
      return;
    }
    if (seeded.current) return;
    seeded.current = true;
    setHand(readingHand());
    setShuffle(shuffleAnimation());
    setReversals(useJournal.getState().includeReversals);
    setBlocked(false);
  }, [open]);

  const dirty = hand !== liveHand || shuffle !== liveShuffle || reversals !== liveReversals;

  const close = () => {
    setBlocked(false);
    onOpenChange(false);
  };

  const requestClose = () => {
    if (dirty) {
      setBlocked(true);
      return;
    }
    close();
  };

  const save = () => {
    setReadingHand(hand);
    setShuffleAnimation(shuffle);
    useJournal.getState().setIncludeReversals(reversals);
    close();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : requestClose())}>
      <DialogContent
        id="table-options-menu"
        hideClose
        className="flex max-h-[min(84vh,40rem)] flex-col overflow-hidden"
        onPointerDownOutside={(event) => {
          if (!dirty) return;
          event.preventDefault();
          setBlocked(true);
        }}
        onEscapeKeyDown={(event) => {
          if (!dirty) return;
          event.preventDefault();
          setBlocked(true);
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <DialogHeader className="min-w-0 flex-1 pr-0">
            <DialogTitle>Table</DialogTitle>
            <DialogDescription>Shuffle, hand, and reversed cards. Nothing changes until you save. Save or discard before leaving.</DialogDescription>
          </DialogHeader>
          <button type="button" aria-label="Close" onClick={close} className="grid size-11 shrink-0 place-items-center rounded-full text-muted">
            <X className="size-5" />
          </button>
        </div>
        <div className="grid min-h-0 gap-4 overflow-y-auto">
          <section className="grid gap-2">
            <h3 className="text-sm text-fg">Shuffle</h3>
            <div className="flex flex-wrap gap-2">
              {SHUFFLE_ANIMATIONS.map((item) => (
                <Choice
                  key={item.id}
                  pressed={shuffle === item.id}
                  onClick={() => {
                    setShuffle(item.id);
                    setBlocked(false);
                  }}
                >
                  {item.label}
                </Choice>
              ))}
            </div>
          </section>
          <section className="grid gap-2">
            <h3 className="text-sm text-fg">Hand</h3>
            <div className="flex flex-wrap gap-2">
              {(["left", "right"] as const).map((side) => (
                <Choice
                  key={side}
                  pressed={hand === side}
                  onClick={() => {
                    setHand(side);
                    setBlocked(false);
                  }}
                >
                  {side === "left" ? "Left" : "Right"}
                </Choice>
              ))}
            </div>
          </section>
          <section className="grid gap-2">
            <h3 className="text-sm text-fg">Reversed cards</h3>
            <div className="flex flex-wrap gap-2">
              <Choice pressed={reversals} onClick={() => { setReversals(true); setBlocked(false); }}>On</Choice>
              <Choice pressed={!reversals} onClick={() => { setReversals(false); setBlocked(false); }}>Off</Choice>
            </div>
          </section>
          {blocked ? <p className="text-sm text-fg">Save or discard before leaving.</p> : null}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!dirty}
              onClick={save}
              className="rounded-full bg-accent px-4 py-2 text-sm text-accent-fg disabled:opacity-40"
            >
              Save
            </button>
            <button
              type="button"
              onClick={close}
              className="rounded-full border border-border px-4 py-2 text-sm text-fg/80"
            >
              Discard
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
