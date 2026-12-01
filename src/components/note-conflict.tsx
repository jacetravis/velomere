"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { finishNoteConflict, noteConflictOpen, subscribeNoteConflict } from "@/lib/journal/note-prompt";
import type { NoteConflict } from "@/lib/journal/spread-notes";

type Mode = "" | "table" | "journal" | "custom";

export function NoteConflictHost() {
  const [conflicts, setConflicts] = useState<NoteConflict[] | null>(null);
  const [modes, setModes] = useState<Record<string, Mode>>({});
  const [custom, setCustom] = useState<Record<string, string>>({});

  useEffect(() => {
    const sync = () => {
      setConflicts(noteConflictOpen());
      setModes({});
      setCustom({});
    };
    const stop = subscribeNoteConflict(sync);
    sync();
    return () => {
      stop();
    };
  }, []);

  const ready = Boolean(conflicts?.length) && conflicts!.every((item) => modes[item.order]);

  return (
    <Dialog open={conflicts != null} onOpenChange={(next) => !next && finishNoteConflict(null)}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>These notes both changed</DialogTitle>
          <DialogDescription>
            The table and the journal have different notes for the same card. Choose one, or write the note to keep. Nothing is overwritten until you do.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {conflicts?.map((item) => (
            <div key={item.order} className="grid gap-2 rounded-xl bg-surface p-3 text-sm">
              <p className="font-display text-base">Position {item.order}</p>
              <p className="text-subtle">Table: {item.table || "Empty"}</p>
              <p className="text-subtle">Journal: {item.journal || "Empty"}</p>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant={modes[item.order] === "table" ? "default" : "secondary"} onClick={() => setModes((current) => ({ ...current, [item.order]: "table" }))}>
                  Keep table
                </Button>
                <Button type="button" variant={modes[item.order] === "journal" ? "default" : "secondary"} onClick={() => setModes((current) => ({ ...current, [item.order]: "journal" }))}>
                  Keep journal
                </Button>
              </div>
              <Textarea
                rows={3}
                value={custom[item.order] ?? ""}
                placeholder="Or write the note to keep"
                aria-label={`Note for position ${item.order}`}
                onChange={(event) => {
                  const text = event.target.value;
                  setCustom((current) => ({ ...current, [item.order]: text }));
                  setModes((current) => ({ ...current, [item.order]: "custom" }));
                }}
              />
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => finishNoteConflict(null)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={!ready}
            onClick={() => {
              if (!conflicts) return;
              finishNoteConflict(
                conflicts.map((item) => ({
                  order: item.order,
                  text: modes[item.order] === "table" ? item.table : modes[item.order] === "journal" ? item.journal : custom[item.order] ?? "",
                })),
              );
            }}
          >
            Keep these notes
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
