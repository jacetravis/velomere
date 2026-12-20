"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { INSTRUMENTS, resolveInstrument, type InstrumentId } from "@/lib/solace/instruments";
import {
  commitPairedThemes,
  EMPTY_SURFACE_THEMES,
  pairedSolaceChoice,
  subscribeSurfaceThemes,
  surfaceThemesSnapshot,
  type SurfaceThemeChoice,
} from "@/lib/solace/surface-themes";
import { DEFAULT_THEME, subscribeTheme, themeById, themeId, THEMES, type ThemeId } from "@/lib/themes";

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

/** Table theme, with one Solace theme for the bubble and the chat window. Nothing is stored until Save. */
export function TableThemeMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (next: boolean) => void }) {
  const room = useSyncExternalStore(subscribeTheme, themeId, () => DEFAULT_THEME);
  const surfaces = useSyncExternalStore(subscribeSurfaceThemes, surfaceThemesSnapshot, () => EMPTY_SURFACE_THEMES);
  const [draftTable, setDraftTable] = useState<ThemeId>(DEFAULT_THEME);
  const [unlocked, setUnlocked] = useState(false);
  const [manual, setManual] = useState<InstrumentId>("obsidian");
  const [blocked, setBlocked] = useState(false);
  const seeded = useRef(false);

  useEffect(() => {
    if (!open) {
      seeded.current = false;
      return;
    }
    if (seeded.current) return;
    seeded.current = true;
    const savedTable = themeId();
    const paired = pairedSolaceChoice(surfaces.bubble, surfaces.chat);
    const savedUnlocked = paired == null || paired !== "room";
    setDraftTable(savedTable);
    setUnlocked(savedUnlocked);
    setManual(paired && paired !== "room" ? paired : paired == null ? "obsidian" : resolveInstrument("room", savedTable));
    setBlocked(false);
  }, [open, surfaces.bubble, surfaces.chat]);

  const savedPaired = pairedSolaceChoice(surfaces.bubble, surfaces.chat);
  const savedUnlocked = savedPaired == null || savedPaired !== "room";
  const savedManual = savedPaired && savedPaired !== "room" ? savedPaired : savedPaired == null ? "obsidian" : resolveInstrument("room", room);
  const dirty = draftTable !== room || unlocked !== savedUnlocked || (unlocked && manual !== savedManual);
  const preview = themeById(draftTable);
  const matched = resolveInstrument("room", draftTable);
  const matchedLabel = INSTRUMENTS.find((item) => item.id === matched)?.label ?? "Obsidian";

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
    const solace: SurfaceThemeChoice = unlocked ? manual : "room";
    commitPairedThemes(draftTable, solace);
    close();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : requestClose())}>
      <DialogContent
        id="table-theme-menu"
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
            <DialogTitle>Themes</DialogTitle>
            <DialogDescription>The table starts as Moonwell. Solace starts as Obsidian. Lock Solace to follow the table, or choose one theme for the bubble and the chat window. Save or discard before leaving.</DialogDescription>
          </DialogHeader>
          <button type="button" aria-label="Close" onClick={close} className="grid size-11 shrink-0 place-items-center rounded-full text-muted">
            <X className="size-5" />
          </button>
        </div>
        <div className="grid min-h-0 gap-4 overflow-y-auto">
        <section className="grid gap-2">
          <h3 className="text-sm text-fg">Table</h3>
          <img src={preview.table} alt="" className="h-24 w-full rounded-xl object-cover" />
          <p className="text-xs text-subtle">{preview.name}. {preview.note}</p>
          <div className="flex flex-wrap gap-2">
            {THEMES.map((theme) => (
              <Choice
                key={theme.id}
                pressed={draftTable === theme.id}
                onClick={() => {
                  setDraftTable(theme.id);
                  setBlocked(false);
                }}
              >
                {theme.name}
              </Choice>
            ))}
          </div>
        </section>
        <section className="grid gap-2">
          <h3 className="text-sm text-fg">Solace</h3>
          {unlocked ? (
            <>
              <p className="text-xs text-subtle">Unlocked. The bubble and the chat window share this theme.</p>
              <div className="flex flex-wrap gap-2">
                {INSTRUMENTS.map((item) => (
                  <Choice
                    key={item.id}
                    pressed={manual === item.id}
                    onClick={() => {
                      setManual(item.id);
                      setBlocked(false);
                    }}
                  >
                    {item.roomLabel ? `${item.label} · ${item.roomLabel}` : item.label}
                  </Choice>
                ))}
              </div>
              <button
                type="button"
                className="justify-self-start text-sm text-fg/80 underline"
                onClick={() => {
                  setUnlocked(false);
                  setBlocked(false);
                }}
              >
                Lock to the table
              </button>
            </>
          ) : (
            <>
              <p className="text-xs text-subtle">Locked to the table. Solace uses {matchedLabel}.</p>
              <button
                type="button"
                className="justify-self-start rounded-full border border-border px-3 py-1.5 text-sm text-fg/80"
                onClick={() => {
                  setManual(matched);
                  setUnlocked(true);
                  setBlocked(false);
                }}
              >
                Unlock Solace theme
              </button>
            </>
          )}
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
