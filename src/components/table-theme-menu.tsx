"use client";

import { useSyncExternalStore } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { INSTRUMENTS, type InstrumentId } from "@/lib/solace/instruments";
import {
  EMPTY_SURFACE_THEMES,
  rememberSurfaceTheme,
  subscribeSurfaceThemes,
  surfaceThemesSnapshot,
  type SurfaceThemeChoice,
} from "@/lib/solace/surface-themes";
import { DEFAULT_THEME, setThemeId, subscribeTheme, THEMES, themeId, type ThemeId } from "@/lib/themes";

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

function SurfaceChoices({
  kind,
  stored,
}: {
  kind: "bubble" | "chat";
  stored: SurfaceThemeChoice | null;
}) {
  const follow = stored == null || stored === "room";
  return (
    <div className="flex flex-wrap gap-2">
      <Choice pressed={follow} onClick={() => rememberSurfaceTheme(kind, "room")}>Follow table</Choice>
      {INSTRUMENTS.map((item) => (
        <Choice
          key={item.id}
          pressed={stored === item.id}
          onClick={() => rememberSurfaceTheme(kind, item.id as InstrumentId)}
        >
          {item.roomLabel ? `${item.label} · ${item.roomLabel}` : item.label}
        </Choice>
      ))}
    </div>
  );
}

/** Table, Solace bubble, and chat window. Each choice applies immediately and stays on this device. */
export function TableThemeMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (next: boolean) => void }) {
  const room = useSyncExternalStore(subscribeTheme, themeId, () => DEFAULT_THEME);
  const surfaces = useSyncExternalStore(subscribeSurfaceThemes, surfaceThemesSnapshot, () => EMPTY_SURFACE_THEMES);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent id="table-theme-menu" className="max-h-[min(84vh,40rem)] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Themes</DialogTitle>
          <DialogDescription>The table, the Solace bubble, and the chat window. Follow table keeps a surface with the room. A named look stays on that surface only.</DialogDescription>
        </DialogHeader>
        <section className="grid gap-2">
          <h3 className="text-sm text-fg">Table</h3>
          <div className="flex flex-wrap gap-2">
            {THEMES.map((theme) => (
              <Choice key={theme.id} pressed={room === theme.id} onClick={() => setThemeId(theme.id as ThemeId)}>
                {theme.name}
              </Choice>
            ))}
          </div>
        </section>
        <section className="grid gap-2">
          <h3 className="text-sm text-fg">Solace bubble</h3>
          <SurfaceChoices kind="bubble" stored={surfaces.bubble} />
        </section>
        <section className="grid gap-2">
          <h3 className="text-sm text-fg">Chat window</h3>
          <SurfaceChoices kind="chat" stored={surfaces.chat} />
        </section>
      </DialogContent>
    </Dialog>
  );
}
