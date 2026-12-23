"use client";

import { useState, useSyncExternalStore, useEffect, useMemo, useRef, useCallback, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Lock, Mic } from "lucide-react";
import { Link, useBlocker } from "@tanstack/react-router";
import { toast } from "sonner";
import { AccountSignOut, AppShell } from "@/components/app-shell";
import { BuildIdentity } from "@/components/build-identity";
import { InstrumentHousing } from "@/components/instrument-housing";
import { ObsidianHousing } from "@/components/obsidian-housing";
import { resolveInstrument } from "@/lib/solace/instruments";
import { BUBBLE_THEME_KEY, CHAT_THEME_KEY, SURFACE_THEME_EVENT } from "@/lib/solace/surface-themes";
import { deviceVars, socketFrame } from "@/lib/solace/projection";
import { TutorialSettings } from "@/components/tutorials/tutorial-layer";
import { ArchiveSettings } from "@/components/archive-settings";
import { ArtPreferences } from "@/components/art-preferences";
import { FilePicker } from "@/components/file-picker";
import { TestBench } from "@/components/velomere-bench";
import { observationsEnabled, readingContextEnabled, referenceCardsEnabled, rememberObservations, rememberReadingContext, rememberReferenceCards, rememberResonanceLookup, rememberSuggestions, resonanceLookupEnabled, suggestionsEnabled } from "@/lib/solace/capabilities";
import {
  HISTORY_IDLE_TRANSPARENCY_DEFAULT,
  HISTORY_IDLE_TRANSPARENCY_KEY,
  HISTORY_TRANSPARENCY_DEFAULT,
  HISTORY_TRANSPARENCY_KEY,
  BAR_STYLE_DEFAULT,
  BAR_STYLES,
  POPOUT_BAR_KEY,
  POPOUT_EDGE_LEFT_DEFAULT,
  POPOUT_EDGE_LEFT_KEY,
  POPOUT_EDGE_MAX,
  POPOUT_EDGE_RIGHT_DEFAULT,
  POPOUT_EDGE_RIGHT_KEY,
  POPOUT_HEIGHT_DEFAULT,
  POPOUT_HEIGHT_KEY,
  POPOUT_HEIGHT_MIN,
  POPOUT_PREFS_EVENT,
  POPOUT_WIDTH_KEY,
  POPOUT_WIDTH_MIN,
  edgeLabel,
  borderTransparency,
  historyOpacity,
  popoutHeightLimit,
  popoutWidthLimit,
  readPopoutPrefs,
  resolvePopoutHeight,
  resolvePopoutWidth,
  snapStep,
  type BarStyle,
  type DockSpan,
} from "@/lib/solace/continuity";
import { preservedCount, restoreLatestPreserved } from "@/lib/solace/store";
import { requestUploadConsent } from "@/components/upload-consent";
import { Button, SaveButton } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { buildArchive } from "@/lib/archive";
import { TABLE_BACKUP_EXPORT_COPY } from "@/lib/export-labels";
import { decideTableRestore, previewTableRestore, type TableRestorePreview } from "@/lib/table-restore-preview";
import { listDecks } from "@/lib/cards/server";
import { JournalBackup } from "@/components/journal-backup";
import { StorageNotice } from "@/components/storage-notice";
import { PresenceBench } from "@/components/solace-presence";
import { SolaceLatencySettings } from "@/components/solace-latency-settings";
import { RendererCalibration } from "@/components/renderer-calibration";
import { AiSettings } from "@/components/setup-flow";
import { SettingsPortability } from "@/components/settings-portability";
import { useAiEnabled } from "@/lib/ai/client";
import { atmospherePrefs, rememberAtmosphere, sameAtmosphere, type AtmospherePrefs } from "@/lib/solace/atmosphere";
import { isDeveloperEmail } from "@/lib/auth/developer";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import {
  canSpeakAloud,
  deviceVoices,
  isElevenVoice,
  openVoiceDownload,
  rememberRate,
  rememberEnterSend,
  rememberJournalAccess,
  rememberListenSeconds,
  rememberSilenceSeconds,
  rememberHandsFree,
  rememberSpeak,
  rememberVoice,
  rememberedVoice,
  enterSends,
  journalAccess,
  journalAccountVerified,
  listenSeconds,
  silenceSeconds,
  handsFreeEnabled,
  clampListenSeconds,
  LISTEN_SECONDS_MAX,
  LISTEN_SECONDS_MIN,
  SILENCE_SECONDS_MAX,
  SILENCE_SECONDS_MIN,
  SILENCE_SECONDS_DEFAULT,
  speakAloud,
  speakEnabled,
  spokenRate,
  stopSpeaking,
  voiceKey,
} from "@/lib/solace/speech";
import { useJournal } from "@/lib/journal/store";
import { useLibraryReady } from "@/lib/journal/sync";
import {
  setReadingHand,
  setVelomereHand,
  subscribeHands,
  velomereHand,
  type TableHand,
} from "@/lib/table-hands";
import { setThemeId, subscribeTheme, themeId, THEMES, DEFAULT_THEME, type ThemeId } from "@/lib/themes";
import {
  canPromptInstall,
  installHelp,
  installVersion,
  isIos,
  isStandalone,
  promptInstall,
  subscribeInstall,
} from "@/lib/install-app";
import { GRAMMAR_VERSION, VERSION } from "../../velomere-crystal/engine/export-identity.mjs";
import { SettingsDraftProvider, useDraftValue, useSettingsDraft } from "@/lib/settings-draft";
import type { JournalAccess } from "@/lib/solace/speech";

function Section({
  title,
  summary,
  children,
  locked = false,
}: {
  title: string;
  summary: string;
  children?: ReactNode;
  locked?: boolean;
}) {
  if (locked) {
    return (
      <div className="flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-border px-4 py-3" aria-disabled="true">
        <span className="font-display text-xl">{title}</span>
        <Lock className="size-4 shrink-0 text-muted" />
      </div>
    );
  }
  return (
    <details className="group rounded-2xl border border-border p-4">
      <summary className="flex min-h-11 cursor-pointer list-none items-start justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block font-display text-xl">{title}</span>
          <span className="mt-1 block text-sm font-normal text-subtle">{summary}</span>
        </span>
        <ChevronDown className="mt-1 size-4 shrink-0 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-4 grid gap-3">{children}</div>
    </details>
  );
}

function SettingsGroup({
  title,
  summary,
  startOpen,
  children,
}: {
  title: string;
  summary: string;
  startOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(startOpen);
  useEffect(() => {
    if (startOpen) setOpen(true);
  }, [startOpen]);
  return (
    <details
      className="group rounded-2xl border border-border p-4"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-start justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="block font-display text-xl">{title}</span>
          <span className="mt-1 block text-sm font-normal text-subtle">{summary}</span>
        </span>
        <ChevronDown className="mt-1 size-4 shrink-0 text-muted transition-transform group-open:rotate-180" />
      </summary>
      <div className="mt-4 grid gap-3">{children}</div>
    </details>
  );
}

function HandChoice({
  id,
  label,
  note,
  value,
  onChange,
}: {
  id: string;
  label: string;
  note: string;
  value: TableHand;
  onChange: (hand: TableHand) => void;
}) {
  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4 first:border-t-0 first:pt-0 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-sm text-fg">{label}</Label>
        <p className="mt-1 text-xs text-subtle">{note}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2 text-xs tracking-wide text-subtle">
        <span className={value === "right" ? "text-fg" : undefined}>Right</span>
        <Switch
          id={id}
          checked={value === "left"}
          onCheckedChange={(on) => onChange(on ? "left" : "right")}
          aria-label={label}
        />
        <span className={value === "left" ? "text-fg" : undefined}>Left</span>
      </div>
    </div>
  );
}

function DownloadLink({ href, download, children }: { href: string; download: string; children: string }) {
  return (
    <a className="inline-block min-h-11 py-2 text-sm text-fg underline decoration-border underline-offset-4" href={href} download={download}>
      {children}
    </a>
  );
}

function LibraryBackup() {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [choose, setChoose] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [checking, setChecking] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [backedUp, setBackedUp] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<Extract<TableRestorePreview, { ok: true }> | null>(null);
  const inspectGen = useRef(0);
  const replaceLock = useRef({ held: false });
  const [accessOffer, setAccessOffer] = useState<Array<"card" | "dream" | "ritual" | "solace">>([]);

  const clearPreview = () => {
    setPreview(null);
  };

  const download = async () => {
    if (archiving) return;
    setArchiving(true);
    try {
      const zipped = await buildArchive();
      const blob = new Blob([new Uint8Array(zipped)], { type: "application/zip" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "threshold-of-solace.zip";
      link.click();
      URL.revokeObjectURL(url);
      setBackedUp(true);
      toast("Backup exported");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not export a backup.");
    } finally {
      setArchiving(false);
    }
  };

  const inspect = async (file: File) => {
    if (archiving || checking || confirming) return;
    const generation = inspectGen.current + 1;
    inspectGen.current = generation;
    setNotice(null);
    clearPreview();
    if (!file.name.toLowerCase().endsWith(".zip")) {
      setNotice("Choose a .zip file. Nothing was changed.");
      return;
    }
    if (file.size > 80_000_000) {
      setNotice("That backup is too large. Nothing was changed.");
      return;
    }
    setChecking(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      let decks: Array<{ id: number; name: string; locked: boolean; catalogSlug?: string | null }> = [];
      try {
        const listed = await listDecks();
        decks = listed.map((deck) => ({
          id: deck.id,
          name: deck.name,
          locked: deck.locked,
          catalogSlug: deck.catalogSlug,
        }));
      } catch {
        if (generation !== inspectGen.current) return;
        setNotice("The table could not be checked before import. Nothing was changed.");
        return;
      }
      const state = useJournal.getState();
      const looked = await previewTableRestore(bytes, {
        decks,
        readings: state.readings?.length ?? 0,
        dreams: (state.dreams ?? []).length,
        rituals: (state.rituals ?? []).length,
        conversations: (state.conversations ?? []).length,
        personal: (state.personal ?? []).length,
        labels: (state.labels ?? []).length,
      });
      if (generation !== inspectGen.current) return;
      const blocked = decideTableRestore({ guest: false, preview: looked, choice: "confirm" });
      if (!looked.ok || !blocked.write) {
        setNotice(blocked.write ? looked.message : blocked.message);
        return;
      }
      setPreview(looked);
    } catch {
      if (generation !== inspectGen.current) return;
      setNotice("That file could not be checked. Nothing was changed.");
    } finally {
      if (generation === inspectGen.current) setChecking(false);
    }
  };

  const confirmRestore = () => {
    if (!preview || archiving || checking || confirming) return;
    setNotice("This file was checked only. Replacing the table stays off until the new decks can be finished before the old ones are removed. Nothing was changed.");
    clearPreview();
  };

  const exportCopy = TABLE_BACKUP_EXPORT_COPY;

  return (
    <div className="rounded-2xl bg-surface p-3">
      <StorageNotice audience="account" />
      <h2 className="font-display text-lg">Reading Table library</h2>
      <p className="mt-2 text-sm text-subtle">{exportCopy}</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" variant="secondary" disabled={archiving} onClick={() => setChoose(true)}>
          {archiving ? "Preparing backup…" : "Export / Import"}
        </Button>
      </div>
      <Dialog open={choose} onOpenChange={setChoose}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Export or import</DialogTitle>
            <DialogDescription>{exportCopy}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={archiving}
              onClick={() => {
                setChoose(false);
                void download();
              }}
            >
              {archiving ? "Preparing backup…" : "Export all"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setChoose(false);
                setBackedUp(false);
                setOpen(true);
              }}
            >
              Import all
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next && (archiving || confirming)) return;
          if (!next) {
            inspectGen.current += 1;
            setChecking(false);
            setNotice(null);
            clearPreview();
          }
          setOpen(next);
        }}
      >
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Replace everything?</DialogTitle>
            <DialogDescription>
              Import replaces journals, table settings, and custom decks. Locked standard decks stay. Nothing is written until a safe restore can finish the new decks first. This check does not change the table.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <p className="text-sm text-subtle">{exportCopy}</p>
            <Button type="button" variant="secondary" disabled={archiving || checking || confirming} onClick={() => void download()}>
              {archiving ? "Preparing backup…" : "Export a backup first"}
            </Button>
            {backedUp ? (
              <label className="flex flex-col gap-1.5 text-sm text-muted">
                Backup file
                <FilePicker
                  id="archive-file"
                  accept=".zip,application/zip"
                  disabled={archiving || checking || confirming}
                  label={checking ? "Checking backup" : "Choose backup"}
                  onFile={(file) => void inspect(file)}
                />
              </label>
            ) : (
              <Button type="button" variant="ghost" onClick={() => setBackedUp(true)}>
                I have backed up
              </Button>
            )}
            {notice ? (
              <p role="status" className="text-sm text-fg">
                {notice}
              </p>
            ) : null}
            {preview ? (
              <section aria-label="Backup preview" className="grid gap-2 text-sm text-fg">
                <p>{preview.message}</p>
                <p>{preview.integrity}</p>
                <p>{preview.action}</p>
                {preview.omissions.length ? (
                  <>
                    <h3 className="font-display text-base">Optional omissions</h3>
                    <ul className="grid gap-1">
                      {preview.omissions.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </>
                ) : preview.completeness === "complete" ? (
                  <p>Complete for this format. No optional room fields were missing.</p>
                ) : null}
                <h3 className="font-display text-base">Included</h3>
                <ul className="grid gap-1">
                  {preview.categories.map((item) => (
                    <li key={item.key}>
                      {item.label}: {item.count}
                    </li>
                  ))}
                </ul>
                <h3 className="font-display text-base">Conflicts</h3>
                <ul className="grid gap-1">
                  {preview.conflicts.map((item, index) => (
                    <li key={`${index}-${item}`}>{item}</li>
                  ))}
                </ul>
                {preview.unsupported.length ? (
                  <>
                    <h3 className="font-display text-base">Not restored</h3>
                    <ul className="grid gap-1">
                      {preview.unsupported.map((item, index) => (
                        <li key={`${index}-${item}`}>{item}</li>
                      ))}
                    </ul>
                  </>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="secondary" disabled={archiving || checking} onClick={confirmRestore}>
                    Keep the preview only
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={archiving}
                    onClick={() => {
                      const decision = decideTableRestore({ guest: false, preview, choice: "cancel" });
                      clearPreview();
                      setNotice(decision.write ? "Import cancelled. Nothing was changed." : decision.message);
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </section>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              disabled={archiving || confirming}
              onClick={() => {
                inspectGen.current += 1;
                setChecking(false);
                setNotice(null);
                clearPreview();
                setOpen(false);
              }}
            >
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={accessOffer.length > 0} onOpenChange={(next) => !next && setAccessOffer([])}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Turn on journal sharing?</DialogTitle>
            <DialogDescription>
              This backup would let Solace read more journals. Nothing new is shared until you confirm. The restored entries stay either way.
            </DialogDescription>
          </DialogHeader>
          <ul className="grid gap-1 text-sm text-fg">
            {accessOffer.map((key) => (
              <li key={key}>
                {key === "card" ? "Card journal" : key === "dream" ? "Dream journal" : key === "ritual" ? "Ritual journal" : "Solace journal"}
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setAccessOffer([])}>
              Leave them off
            </Button>
            <Button
              type="button"
              onClick={() => {
                if (!journalAccountVerified()) {
                  toast("Journal sharing stays off until this account’s library is confirmed.");
                  return;
                }
                const patch: Partial<Record<"card" | "dream" | "ritual" | "solace", boolean>> = {};
                for (const key of accessOffer) patch[key] = true;
                rememberJournalAccess(patch);
                setAccessOffer([]);
                toast("Those journals can be shared with Solace");
              }}
            >
              Share these journals
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ListenTimeout() {
  const saved = listenSeconds();
  const [seconds, setSeconds] = useDraftValue("listen-seconds", saved, rememberListenSeconds);
  const [text, setText] = useState(String(seconds));
  useEffect(() => setText(String(seconds)), [seconds]);
  const apply = (value: string) => {
    const next = clampListenSeconds(value);
    setText(String(next));
    setSeconds(next);
  };
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <Label htmlFor="solace-listen" className="text-sm text-fg">Listening timeout</Label>
        <p className="mt-1 text-xs text-subtle">How long she keeps listening if you have not started. The default is 10 seconds. It does not hold a message you have already begun.</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <input
          id="solace-listen"
          type="number"
          inputMode="numeric"
          min={LISTEN_SECONDS_MIN}
          max={LISTEN_SECONDS_MAX}
          step={1}
          value={text}
          aria-label="Listening timeout in seconds"
          className="h-11 w-20 rounded-xl border border-border bg-bg px-3 text-sm tabular-nums"
          onChange={(event) => {
            setText(event.target.value);
            if (event.target.value.trim()) setSeconds(clampListenSeconds(event.target.value));
          }}
          onBlur={() => apply(text)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            apply(text);
          }}
        />
        <span className="text-xs text-subtle">sec</span>
      </div>
    </div>
  );
}

function SilenceTimeout() {
  const saved = silenceSeconds();
  const [seconds, setSeconds] = useDraftValue("silence-seconds", saved, rememberSilenceSeconds);
  const [text, setText] = useState(String(seconds));
  useEffect(() => setText(String(seconds)), [seconds]);
  const apply = (value: string) => {
    const next = Math.min(SILENCE_SECONDS_MAX, Math.max(SILENCE_SECONDS_MIN, Math.round(Number(value)) || SILENCE_SECONDS_DEFAULT));
    setText(String(next));
    setSeconds(next);
  };
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
      <div>
        <Label htmlFor="solace-silence" className="text-sm text-fg">Silence before sending</Label>
        <p className="mt-1 text-xs text-subtle">After you stop, this countdown runs and then the message sends. The default is 6 seconds. Speaking again starts it over.</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <input
          id="solace-silence"
          type="number"
          inputMode="numeric"
          min={SILENCE_SECONDS_MIN}
          max={SILENCE_SECONDS_MAX}
          step={1}
          value={text}
          aria-label="Silence before sending in seconds"
          className="h-11 w-20 rounded-xl border border-border bg-bg px-3 text-sm tabular-nums"
          onChange={(event) => {
            setText(event.target.value);
            if (event.target.value.trim()) {
              const next = Math.min(SILENCE_SECONDS_MAX, Math.max(SILENCE_SECONDS_MIN, Math.round(Number(event.target.value)) || SILENCE_SECONDS_DEFAULT));
              setSeconds(next);
            }
          }}
          onBlur={() => apply(text)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            apply(text);
          }}
        />
        <span className="text-xs text-subtle">sec</span>
      </div>
    </div>
  );
}

function HandsFree() {
  const { user } = useCurrentUserState();
  const accountId = user?.id ?? null;
  const saved = handsFreeEnabled(accountId);
  const [enabled, setEnabled] = useDraftValue(`hands-free:${accountId ?? "none"}`, saved, (on) => rememberHandsFree(accountId, on));
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
      <div>
        <Label htmlFor="solace-hands-free" className="text-sm text-fg">Hands-free conversation</Label>
        <p className="mt-1 text-xs text-subtle">Off until you turn it on. The microphone button still works for one turn. Spoken replies stay a separate switch.</p>
      </div>
      <Switch
        id="solace-hands-free"
        checked={enabled}
        onCheckedChange={setEnabled}
      />
    </div>
  );
}

function BarPreview({ style, transparency, idleTransparency }: { style: BarStyle; transparency: number; idleTransparency: number }) {
  const [edge, setEdge] = useState<"left" | "right">("right");
  const [resting, setResting] = useState(false);
  const [pose, setPose] = useState<"housed" | "float" | "parked">("float");
  const [room, setRoom] = useState(DEFAULT_THEME);
  useEffect(() => {
    setRoom(themeId());
    const stop = subscribeTheme(() => setRoom(themeId()));
    return () => {
      stop();
    };
  }, []);
  const effective = resolveInstrument(style, room);
  if (effective === "obsidian") {
    const amount = resting ? idleTransparency : transparency;
    const frame = socketFrame();
    const mic = (
      <button type="button" tabIndex={-1} className="inline-flex size-11 shrink-0 items-center justify-center rounded-full" aria-hidden="true">
        <Mic className="size-4" />
      </button>
    );
    const field = <textarea readOnly tabIndex={-1} rows={1} className="max-h-24 min-h-10 w-auto min-w-0 flex-1 resize-none rounded-lg px-3 py-2 text-sm" placeholder="Chat" aria-hidden="true" />;
    return (
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-2">
          <button type="button" className="rounded-full border border-border px-3 py-1 text-xs" onClick={() => setEdge("left")}>Left</button>
          <button type="button" className="rounded-full border border-border px-3 py-1 text-xs" onClick={() => setEdge("right")}>Right</button>
          <button type="button" className="rounded-full border border-border px-3 py-1 text-xs" onClick={() => setResting((value) => !value)}>{resting ? "Resting glass" : "Glass in use"}</button>
          <button type="button" className="rounded-full border border-border px-3 py-1 text-xs" onClick={() => setPose("parked")}>Parked</button>
          <button type="button" className="rounded-full border border-border px-3 py-1 text-xs" onClick={() => setPose("float")}>Floating</button>
          <button type="button" className="rounded-full border border-border px-3 py-1 text-xs" onClick={() => setPose("housed")}>On the keyboard</button>
        </div>
        <div className="obsidian-preview" data-bar="obsidian" data-edge={edge} data-pose={pose} style={deviceVars()}>
          <div className="obsidian-preview__card" />
          <section
            className="solace-dock solace-dock--anchored"
            data-bar="obsidian"
            data-edge={edge}
            data-pose={pose}
            aria-hidden="true"
            style={{
              ["--history-solid" as string]: `${Math.round(historyOpacity(amount) * 100)}%`,
              ["--bubble-solid" as string]: `${Math.round(Math.min(0.97, historyOpacity(amount) + (resting ? 0.62 : 0.08)) * 100)}%`,
              ["--history-fade" as string]: `${Math.round(Math.max(0, historyOpacity(amount) - (resting ? 0.8 : 0.5)) * 100)}%`,
              ["--history-border" as string]: `${Math.round(historyOpacity(borderTransparency(amount)) * 100)}%`,
              ...deviceVars(),
              ["--socket-size" as string]: `${frame.size}px`,
              ["--socket-inset" as string]: `${frame.inset}px`,
              ["--socket-bottom" as string]: `${frame.bottom}px`,
              ["--socket-y" as string]: `${frame.bottom}px`,
            }}
          >
            <div className="solace-dock__handle" />
            <div className="solace-dock__thread">
              <div className="relative z-10 flex min-h-full flex-col justify-end gap-1.5">
                <div className="flex flex-col items-end">
                  <div className="solace-bubble solace-bubble--user max-w-[92%] rounded-xl px-2.5 py-1.5 text-left text-sm leading-snug">Hey</div>
                </div>
                <div className="flex flex-col items-start">
                  <div className="solace-bubble solace-bubble--solace max-w-[92%] rounded-xl px-2.5 py-1.5 text-left text-sm leading-snug">Hey. What’s on your mind?</div>
                </div>
              </div>
            </div>
            <form className="solace-dock__composer shrink-0" onSubmit={(event) => event.preventDefault()}>
              <ObsidianHousing />
              <div className="solace-dock__controls relative z-[1] flex items-center gap-1.5">
                {edge === "left" ? field : mic}
                {edge === "left" ? mic : field}
              </div>
            </form>
          </section>
          <button type="button" tabIndex={-1} className="solace-launcher" data-housing="obsidian" aria-hidden="true">
            <span className="solace-launcher__mark" />
          </button>
        </div>
      </div>
    );
  }
  const amount = resting ? idleTransparency : transparency;
  const mic = (
    <button type="button" tabIndex={-1} className="inline-flex size-11 shrink-0 items-center justify-center rounded-full" aria-hidden="true">
      <Mic className="size-4" />
    </button>
  );
  const field = <textarea readOnly tabIndex={-1} rows={1} className="max-h-24 min-h-10 w-auto min-w-0 flex-1 resize-none rounded-lg px-3 py-2 text-sm" placeholder="Chat" aria-hidden="true" />;
  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-2">
        <button type="button" className="rounded-full border border-border px-3 py-1 text-xs" onClick={() => setEdge("left")}>Left</button>
        <button type="button" className="rounded-full border border-border px-3 py-1 text-xs" onClick={() => setEdge("right")}>Right</button>
        <button type="button" className="rounded-full border border-border px-3 py-1 text-xs" onClick={() => setResting((value) => !value)}>{resting ? "Resting glass" : "Glass in use"}</button>
        <button type="button" className="rounded-full border border-border px-3 py-1 text-xs" onClick={() => setPose("parked")}>Parked</button>
        <button type="button" className="rounded-full border border-border px-3 py-1 text-xs" onClick={() => setPose("float")}>Floating</button>
        <button type="button" className="rounded-full border border-border px-3 py-1 text-xs" onClick={() => setPose("housed")}>On the keyboard</button>
      </div>
      <div className="instrument-preview" data-edge={edge} data-pose={pose}>
        <section
          className="solace-dock solace-dock--anchored"
          data-bar={effective}
          data-collection="room"
          data-edge={edge}
          data-pose={pose}
          aria-hidden="true"
          style={{
            ["--history-solid" as string]: `${Math.round(historyOpacity(amount) * 100)}%`,
            ["--bubble-solid" as string]: `${Math.round(Math.min(0.97, historyOpacity(amount) + (resting ? 0.62 : 0.08)) * 100)}%`,
            ["--history-fade" as string]: `${Math.round(Math.max(0, historyOpacity(amount) - (resting ? 0.8 : 0.5)) * 100)}%`,
            ["--history-border" as string]: `${Math.round(historyOpacity(borderTransparency(amount)) * 100)}%`,
          }}
        >
          <div className="solace-dock__handle" />
          <div className="solace-dock__thread">
            <div className="relative z-10 flex min-h-full flex-col justify-end gap-1.5">
              <div className="flex flex-col items-end">
                <div className="solace-bubble solace-bubble--user max-w-[92%] rounded-xl px-2.5 py-1.5 text-left text-sm leading-snug">Hey</div>
              </div>
              <div className="flex flex-col items-start">
                <div className="solace-bubble solace-bubble--solace max-w-[92%] rounded-xl px-2.5 py-1.5 text-left text-sm leading-snug">Hey. What’s on your mind?</div>
              </div>
            </div>
          </div>
          <form className="solace-dock__composer shrink-0" onSubmit={(event) => event.preventDefault()}>
            <InstrumentHousing id={effective} />
            <div className="solace-dock__controls relative z-[1] flex items-center gap-1.5">
              {edge === "left" ? field : mic}
              {edge === "left" ? mic : field}
            </div>
          </form>
        </section>
        <button type="button" tabIndex={-1} className="solace-launcher" data-housing={effective} aria-hidden="true">
          <span className="solace-launcher__mark" />
        </button>
      </div>
    </div>
  );
}

function PopoutShape() {
  const { user } = useCurrentUserState();
  const developer = isDeveloperEmail(user?.primaryEmail);
  const [transparency, setTransparency] = useState(HISTORY_TRANSPARENCY_DEFAULT);
  const [idleTransparency, setIdleTransparency] = useState(HISTORY_IDLE_TRANSPARENCY_DEFAULT);
  const [width, setWidth] = useState<number | null>(null);
  const [height, setHeight] = useState<number | null>(POPOUT_HEIGHT_DEFAULT);
  const [edgeLeft, setEdgeLeft] = useState(POPOUT_EDGE_LEFT_DEFAULT);
  const [edgeRight, setEdgeRight] = useState(POPOUT_EDGE_RIGHT_DEFAULT);
  const [barStyle, setBarStyle] = useState<BarStyle>(BAR_STYLE_DEFAULT);
  const [viewport, setViewport] = useState({ width: 390, height: 800 });
  const [span, setSpan] = useState<DockSpan>("compact");

  useEffect(() => {
    const read = () => {
      let prefs = { transparency: HISTORY_TRANSPARENCY_DEFAULT, idleTransparency: HISTORY_IDLE_TRANSPARENCY_DEFAULT, width: null as number | null, height: POPOUT_HEIGHT_DEFAULT as number | null, edgeLeft: POPOUT_EDGE_LEFT_DEFAULT, edgeRight: POPOUT_EDGE_RIGHT_DEFAULT, barStyle: BAR_STYLE_DEFAULT as BarStyle };
      let nextSpan: DockSpan = "compact";
      try {
        prefs = readPopoutPrefs((key) => window.localStorage.getItem(key));
        const savedSpan = window.localStorage.getItem("solace-dock-span");
        if (savedSpan === "conversation" || savedSpan === "voice" || savedSpan === "compact") nextSpan = savedSpan;
      } catch {
        /* Preferences stay at the defaults when storage is unavailable. */
      }
      setTransparency(prefs.transparency);
      setIdleTransparency(prefs.idleTransparency);
      setWidth(prefs.width);
      setHeight(prefs.height);
      setEdgeLeft(prefs.edgeLeft);
      setEdgeRight(prefs.edgeRight);
      setBarStyle(prefs.barStyle);
      setSpan(nextSpan);
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    };
    read();
    window.addEventListener(POPOUT_PREFS_EVENT, read);
    window.addEventListener("resize", read);
    return () => {
      window.removeEventListener(POPOUT_PREFS_EVENT, read);
      window.removeEventListener("resize", read);
    };
  }, []);

  const widthMax = popoutWidthLimit(viewport.width, edgeLeft, edgeRight);
  const heightMax = popoutHeightLimit(viewport.height);
  const shownWidth = resolvePopoutWidth(width, viewport.width, edgeLeft, edgeRight);
  const shownHeight = resolvePopoutHeight(height, span === "voice" ? "compact" : span, viewport.height);

  const publish = (next: { transparency?: number; idleTransparency?: number; width?: number | null; height?: number | null; edgeLeft?: number; edgeRight?: number; barStyle?: BarStyle }) => {
    try {
      if (next.transparency != null) {
        window.localStorage.setItem(HISTORY_TRANSPARENCY_KEY, String(snapStep(next.transparency, 5, 0, 100)));
      }
      if (next.idleTransparency != null) {
        window.localStorage.setItem(HISTORY_IDLE_TRANSPARENCY_KEY, String(snapStep(next.idleTransparency, 5, 0, 100)));
      }
      if ("width" in next) {
        if (next.width == null) window.localStorage.setItem(POPOUT_WIDTH_KEY, "screen");
        else window.localStorage.setItem(POPOUT_WIDTH_KEY, String(snapStep(next.width, 5, POPOUT_WIDTH_MIN, widthMax)));
      }
      if ("height" in next) {
        if (next.height == null) window.localStorage.setItem(POPOUT_HEIGHT_KEY, "auto");
        else window.localStorage.setItem(POPOUT_HEIGHT_KEY, String(snapStep(next.height, 5, POPOUT_HEIGHT_MIN, heightMax)));
      }
      if (next.edgeLeft != null) {
        window.localStorage.setItem(POPOUT_EDGE_LEFT_KEY, String(snapStep(next.edgeLeft, 1, 0, POPOUT_EDGE_MAX)));
      }
      if (next.edgeRight != null) {
        window.localStorage.setItem(POPOUT_EDGE_RIGHT_KEY, String(snapStep(next.edgeRight, 1, 0, POPOUT_EDGE_MAX)));
      }
      if (next.barStyle != null) {
        window.localStorage.setItem(POPOUT_BAR_KEY, next.barStyle);
        window.localStorage.setItem(BUBBLE_THEME_KEY, next.barStyle);
        window.localStorage.setItem(CHAT_THEME_KEY, next.barStyle);
        window.dispatchEvent(new Event(SURFACE_THEME_EVENT));
      }
    } catch {
      /* The open window keeps its current size if this write fails. */
    }
    window.dispatchEvent(new Event(POPOUT_PREFS_EVENT));
  };

  return (
    <div className="grid gap-3 border-t border-border pt-4">
      <div>
        <p className="text-sm text-fg">Chat window</p>
        <p className="mt-1 text-xs text-subtle">Height is how tall the conversation is, including while the keyboard is open. It stays inside the space above the keyboard, so a taller setting fills that room and a shorter one leaves the page behind it. Width and height move by 5 px and apply as you move them. The default window is the width of the screen, including when the field is not selected. A chosen width is 25% narrower then, and the window is 20% shorter. The glass sliders only change the background behind the history. The words stay solid. 0% is a solid background. The border stays 25% less transparent than whichever glass is in effect. The sides start at the screen. Move them inward for a gap.</p>
      </div>
      <label className="grid gap-1 text-sm" htmlFor="solace-history-transparency">
        While you are using it
        <span className="text-xs text-subtle">{transparency}%. The field is selected.</span>
        <input
          id="solace-history-transparency"
          type="range"
          min={0}
          max={100}
          step={5}
          value={transparency}
          onChange={(event) => publish({ transparency: Number(event.target.value) })}
        />
      </label>
      <label className="grid gap-1 text-sm" htmlFor="solace-history-transparency-idle">
        When you are not using it
        <span className="text-xs text-subtle">{idleTransparency}%. The field is not selected.</span>
        <input
          id="solace-history-transparency-idle"
          type="range"
          min={0}
          max={100}
          step={5}
          value={idleTransparency}
          onChange={(event) => publish({ idleTransparency: Number(event.target.value) })}
        />
      </label>
      <label className="grid gap-1 text-sm" htmlFor="solace-popout-height">
        Chat window height
        <span className="text-xs text-subtle">{shownHeight} px{height == null ? " · follows compact and taller" : ""}. This is the height while you are typing, up to the room above the keyboard.</span>
        <input
          id="solace-popout-height"
          type="range"
          min={POPOUT_HEIGHT_MIN}
          max={heightMax}
          step={5}
          value={Math.min(heightMax, Math.max(POPOUT_HEIGHT_MIN, shownHeight))}
          onChange={(event) => publish({ height: Number(event.target.value) })}
        />
      </label>
      {height != null ? (
        <button type="button" className="justify-self-start text-xs text-subtle underline" onClick={() => publish({ height: null })}>
          Use the automatic height
        </button>
      ) : null}
      <label className="grid gap-1 text-sm" htmlFor="solace-popout-width">
        Width
        <span className="text-xs text-subtle">{shownWidth} px{width == null ? " · the width of the screen" : ""}</span>
        <input
          id="solace-popout-width"
          type="range"
          min={POPOUT_WIDTH_MIN}
          max={widthMax}
          step={5}
          value={shownWidth}
          onChange={(event) => publish({ width: Number(event.target.value) })}
        />
      </label>
      {width != null ? (
        <button type="button" className="justify-self-start text-xs text-subtle underline" onClick={() => publish({ width: null })}>
          Use the screen width
        </button>
      ) : null}
      {developer ? (
      <label className="grid gap-1 text-sm" htmlFor="solace-popout-bar">
        Bar
        <span className="text-xs text-subtle">Developer override. Follow Room Theme returns to the instrument for the room. Everyone else follows the room.</span>
        <BarPreview style={barStyle} transparency={transparency} idleTransparency={idleTransparency} />
        <select
          id="solace-popout-bar"
          className="mt-1 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg"
          value={barStyle}
          onChange={(event) => publish({ barStyle: event.target.value as BarStyle })}
        >
          {BAR_STYLES.map((style) => (
            <option key={style.id} value={style.id}>{style.label}</option>
          ))}
        </select>
      </label>
      ) : (
        <p className="text-sm text-subtle">The instrument follows the room. A room without one uses Obsidian.</p>
      )}
      <label className="grid gap-1 text-sm" htmlFor="solace-popout-edge-left">
        Left edge
        <span className="text-xs text-subtle">{edgeLeft} px · {edgeLabel(edgeLeft)} from the screen</span>
        <input
          id="solace-popout-edge-left"
          type="range"
          min={0}
          max={POPOUT_EDGE_MAX}
          step={1}
          value={edgeLeft}
          onChange={(event) => publish({ edgeLeft: Number(event.target.value) })}
        />
      </label>
      <label className="grid gap-1 text-sm" htmlFor="solace-popout-edge-right">
        Right edge
        <span className="text-xs text-subtle">{edgeRight} px · {edgeLabel(edgeRight)} from the screen</span>
        <input
          id="solace-popout-edge-right"
          type="range"
          min={0}
          max={POPOUT_EDGE_MAX}
          step={1}
          value={edgeRight}
          onChange={(event) => publish({ edgeRight: Number(event.target.value) })}
        />
      </label>
    </div>
  );
}

function ReadingContext() {
  const { user } = useCurrentUserState();
  const accountId = user?.id ?? null;
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const bump = () => setRevision((value) => value + 1);
    window.addEventListener("solace-reading-context", bump);
    return () => window.removeEventListener("solace-reading-context", bump);
  }, []);
  const saved = readingContextEnabled(accountId);
  const lookupSaved = resonanceLookupEnabled(accountId);
  const observationsSaved = observationsEnabled(accountId);
  const suggestionsSaved = suggestionsEnabled(accountId);
  const referenceSaved = referenceCardsEnabled(accountId);
  void revision;
  const [enabled, setEnabled] = useDraftValue(`reading-context:${accountId ?? "none"}`, saved, (on) => rememberReadingContext(accountId, on));
  const [lookup, setLookup] = useDraftValue(`resonance-lookup:${accountId ?? "none"}`, lookupSaved, (on) => rememberResonanceLookup(accountId, on));
  const [observations, setObservations] = useDraftValue(`observations:${accountId ?? "none"}`, observationsSaved, (on) => rememberObservations(accountId, on));
  const [suggestions, setSuggestions] = useDraftValue(`suggestions:${accountId ?? "none"}`, suggestionsSaved, (on) => rememberSuggestions(accountId, on));
  const [references, setReferences] = useDraftValue(`reference-cards:${accountId ?? "none"}`, referenceSaved, (on) => rememberReferenceCards(accountId, on));
  return (
    <div className="grid gap-4 border-t border-border pt-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <Label htmlFor="solace-reading-context" className="text-sm text-fg">Share the face-up cards</Label>
          <p className="mt-1 text-xs text-subtle">Off until you turn it on. Solace can see the cards that are already face up when you write. Turning a card does not send a message. Hidden cards stay hidden.</p>
        </div>
        <Switch
          id="solace-reading-context"
          checked={enabled}
          onCheckedChange={setEnabled}
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <div>
          <Label htmlFor="solace-resonance-lookup" className="text-sm text-fg">Look across installed decks</Label>
          <p className="mt-1 text-xs text-subtle">Off until you turn it on. When you ask about a connection, Solace can use a few keyword parallels from decks on this account. It does not run on every message, and it does not see hidden cards.</p>
        </div>
        <Switch
          id="solace-resonance-lookup"
          checked={lookup}
          onCheckedChange={setLookup}
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <div>
          <Label htmlFor="solace-observations" className="text-sm text-fg">Quiet observations</Label>
          <p className="mt-1 text-xs text-subtle">Off until you turn it on. At most one short local note on the table. It is not sent, spoken, or written into the chat unless you ask.</p>
        </div>
        <Switch
          id="solace-observations"
          checked={observations}
          onCheckedChange={setObservations}
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <div>
          <Label htmlFor="solace-suggestions" className="text-sm text-fg">Reading suggestions</Label>
          <p className="mt-1 text-xs text-subtle">Off until you turn it on. A question or clarifier you can ignore. Nothing is drawn or saved.</p>
        </div>
        <Switch
          id="solace-suggestions"
          checked={suggestions}
          onCheckedChange={setSuggestions}
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <div>
          <Label htmlFor="solace-reference-cards" className="text-sm text-fg">Let Solace show reference cards</Label>
          <p className="mt-1 text-xs text-subtle">Off until you turn it on. During a chat, Solace may set one small read-only card from an installed deck on the table. It is not a draw. This also needs Look across installed decks. Face-up sharing and journals stay their own choices.</p>
        </div>
        <Switch
          id="solace-reference-cards"
          checked={references}
          onCheckedChange={setReferences}
        />
      </div>
    </div>
  );
}

function KeptAside() {
  const { user } = useCurrentUserState();
  const accountId = user?.id ?? null;
  const [count, setCount] = useState(0);
  useEffect(() => {
    setCount(preservedCount(accountId));
  }, [accountId]);
  if (!accountId || count === 0) return null;
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
      <div>
        <p className="text-sm text-fg">A conversation was kept aside on this device</p>
        <p className="mt-1 text-xs text-subtle">It is not opened until you ask. The words stay on this device.</p>
      </div>
      <Button type="button" variant="secondary" onClick={() => {
        const result = restoreLatestPreserved(accountId);
        setCount(preservedCount(accountId));
        toast(result.ok ? "That conversation is back." : result.reason);
      }}>Bring it back</Button>
    </div>
  );
}

function AtmosphereSettings() {
  const saved = atmospherePrefs();
  const [prefs, setPrefs] = useDraftValue("solace-atmosphere", saved, rememberAtmosphere, sameAtmosphere);
  const set = (patch: Partial<AtmospherePrefs>) => setPrefs({ ...prefs, ...patch });
  return (
    <div className="grid gap-3 border-t border-border pt-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <Label htmlFor="solace-air" className="text-sm text-fg">Conversation depth</Label>
          <p className="mt-1 text-xs text-subtle">A quiet softening behind the messages while Solace is considering or speaking. The words and controls stay sharp.</p>
        </div>
        <Switch id="solace-air" checked={prefs.enabled} onCheckedChange={(enabled) => set({ enabled })} />
      </div>
      <label className="grid gap-1 text-sm">
        Background softness
        <input type="range" min={0} max={6} step={0.5} value={prefs.softness} disabled={!prefs.enabled} onChange={(event) => set({ softness: Number(event.target.value) })} />
      </label>
      <label className="grid gap-1 text-sm">
        Background dimming
        <input type="range" min={0} max={0.55} step={0.01} value={prefs.dim} disabled={!prefs.enabled} onChange={(event) => set({ dim: Number(event.target.value) })} />
      </label>
      <div className="flex items-center justify-between gap-3">
        <div>
          <Label htmlFor="solace-read-along" className="text-sm text-fg">Clear text</Label>
          <p className="mt-1 text-xs text-subtle">Leaves the conversation fully clear while she speaks.</p>
        </div>
        <Switch id="solace-read-along" checked={prefs.readAlong} onCheckedChange={(readAlong) => set({ readAlong })} />
      </div>
    </div>
  );
}

function EnterToSend() {
  const saved = enterSends();
  const [enabled, setEnabled] = useDraftValue("enter-send", saved, rememberEnterSend);
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <Label htmlFor="solace-enter" className="text-sm text-fg">Enter sends the message</Label>
        <p className="mt-1 text-xs text-subtle">On by default. Shift+Enter still starts a new line.</p>
      </div>
      <Switch
        id="solace-enter"
        checked={enabled}
        onCheckedChange={setEnabled}
      />
    </div>
  );
}

function sameAccess(left: JournalAccess, right: JournalAccess) {
  return left.card === right.card && left.dream === right.dream && left.ritual === right.ritual && left.solace === right.solace;
}

function JournalAccessSettings() {
  const { user } = useCurrentUserState();
  const ready = useLibraryReady(user?.id ?? null);
  const tick = useJournal((state) => state.accessTick ?? 0);
  const verified = ready && journalAccountVerified();
  const saved = useMemo(() => journalAccess(), [tick, ready, user?.id]);
  const [access, setAccess] = useDraftValue(`journal-access:${user?.id ?? "none"}`, saved, (next) => rememberJournalAccess(next), sameAccess);
  const rows = [
    ["card", "Card journal", "Draws, questions, and notes you saved."],
    ["dream", "Dream journal", "Dreams you wrote."],
    ["ritual", "Ritual journal", "Rituals you kept."],
    ["solace", "Solace journal", "Conversations you saved with Solace."],
  ] as const;
  return (
    <div className="grid gap-4 border-t border-border pt-4">
      <div>
        <p className="text-sm text-fg">Journal access</p>
        <p className="mt-1 text-xs text-subtle">Each one is off until you turn it on. Solace can then talk with you from that journal. Turning one off stops future sharing. It does not erase what was already sent or a conversation you already saved. This does not change who she is.</p>
        {verified ? null : <p className="mt-1 text-xs text-subtle">Journal sharing stays off until this account’s library is confirmed.</p>}
      </div>
      {rows.map(([key, label, detail]) => (
        <div key={key} className="flex items-center justify-between gap-3">
          <div>
            <Label htmlFor={`solace-journal-${key}`} className="text-sm text-fg">{label}</Label>
            <p className="mt-1 text-xs text-subtle">{detail}</p>
          </div>
          <Switch
            id={`solace-journal-${key}`}
            checked={access[key]}
            disabled={!verified}
            onCheckedChange={(on) => setAccess({ ...access, [key]: on })}
          />
        </div>
      ))}
    </div>
  );
}

function SolaceVoice() {
  const savedSpeak = speakEnabled();
  const savedRate = spokenRate();
  const savedVoice = rememberedVoice();
  const [enabled, setEnabled] = useDraftValue("speak-replies", savedSpeak, (on) => {
    rememberSpeak(on);
    if (!on) stopSpeaking();
  });
  const [rate, setRate] = useDraftValue("speak-rate", savedRate, rememberRate);
  const [voiceURI, setVoiceURI] = useDraftValue("speak-voice", savedVoice, rememberVoice);
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [installNote, setInstallNote] = useState(false);
  useEffect(() => {
    if (!canSpeakAloud()) return;
    const load = () => setVoices(deviceVoices());
    load();
    window.speechSynthesis.addEventListener("voiceschanged", load);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", load);
  }, []);
  const preview = { rate, voice: voiceURI };
  return (
    <div className="grid gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Label htmlFor="solace-speak" className="text-sm text-fg">Read replies aloud</Label>
          <p className="mt-1 text-xs text-subtle">New replies in the Solace chat are spoken. A reply can still be read on its own.</p>
        </div>
        <Switch
          id="solace-speak"
          checked={enabled}
          disabled={!canSpeakAloud()}
          onCheckedChange={setEnabled}
        />
      </div>
      <div className="border-t border-border pt-4">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="solace-rate" className="text-sm text-fg">Speaking speed</Label>
          <span className="text-xs text-subtle tabular-nums">{rate.toFixed(2)}×</span>
        </div>
        <input
          id="solace-rate"
          type="range"
          min={0.6}
          max={1.4}
          step={0.05}
          value={rate}
          className="mt-3 w-full"
          onChange={(event) => setRate(Number(event.target.value))}
        />
        <div className="mt-1 flex justify-between text-[11px] text-subtle">
          <span>Slower</span>
          <span>Faster</span>
        </div>
        <Button type="button" variant="secondary" className="mt-3" disabled={!canSpeakAloud()} onClick={() => speakAloud("I'm here.", undefined, undefined, preview)}>
          Hear this speed
        </Button>
      </div>
      <div className="border-t border-border pt-4">
        <p className="text-sm text-fg">Voice</p>
        <p className="mt-1 text-xs text-subtle">Solace uses ElevenReader when your phone offers it. Other voices are the ones this browser can see.</p>
        <div className="mt-3 max-h-72 overflow-y-auto rounded-xl border border-border">
          <button
            type="button"
            className={`flex w-full items-center justify-between gap-3 border-b border-border px-3 py-3 text-left ${voiceURI === "" || voiceURI === "eleven" ? "bg-surface" : ""}`}
            onClick={() => {
              setVoiceURI("eleven");
              speakAloud("This is ElevenReader.", undefined, undefined, { ...preview, voice: "eleven" });
            }}
          >
            <span>
              <span className="block text-sm">ElevenReader</span>
              <span className="block text-xs text-subtle">The text-to-speech engine on this phone</span>
            </span>
            {voiceURI === "eleven" ? <span className="text-xs text-subtle">Selected</span> : null}
          </button>
          {voices.length === 0 ? <p className="px-3 py-3 text-sm text-subtle">No other voices are ready yet.</p> : null}
          {voices.map((voice) => {
            const key = voiceKey(voice);
            const selected = key === voiceURI;
            return (
              <button
                key={key}
                type="button"
                className={`flex w-full items-center justify-between gap-3 border-b border-border px-3 py-3 text-left last:border-b-0 ${selected ? "bg-surface" : ""}`}
                onClick={() => {
                  setVoiceURI(key);
                  speakAloud(`This is ${voice.name}.`, undefined, undefined, { ...preview, voice: key });
                }}
              >
                <span>
                  <span className="block text-sm">{voice.name}</span>
                  <span className="block text-xs text-subtle">{isElevenVoice(voice) ? "ElevenReader" : voice.lang}</span>
                </span>
                {selected ? <span className="text-xs text-subtle">Selected</span> : null}
              </button>
            );
          })}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              const opened = openVoiceDownload();
              setInstallNote(true);
              if (!opened) toast("Open your phone's text-to-speech settings to download a voice.");
            }}
          >
            Download voices
          </Button>
          <Button type="button" variant="ghost" onClick={() => setVoices(deviceVoices())}>
            Refresh voices
          </Button>
        </div>
        {installNote ? (
          <p className="mt-3 text-xs leading-relaxed text-subtle">
            Keep ElevenReader as the preferred engine. Tap the gear beside it and install a voice there. Then come back and tap Refresh voices. If ElevenReader still is not listed, open Solace in Samsung Internet. That browser uses the engine you chose.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function TablePreferences() {
  const saved = useSyncExternalStore(subscribeHands, velomereHand, () => "right" as const);
  const [velomere, setVelomere] = useDraftValue("velomere-hand", saved, setVelomereHand);
  return (
    <div className="grid gap-4">
      <HandChoice
        id="velomere-hand"
        label="Velomere Table hand"
        note={velomere === "left" ? "Left hand lifts the left side. The top card is still the one above." : "Right hand lifts the right side. The top card is still the one above."}
        value={velomere}
        onChange={setVelomere}
      />
    </div>
  );
}

function RoomThemes() {
  const saved = useSyncExternalStore(subscribeTheme, themeId, () => DEFAULT_THEME);
  const [current, setCurrent] = useDraftValue("room-theme", saved, setThemeId);
  useEffect(() => {
    document.documentElement.dataset.theme = current;
  }, [current]);
  useEffect(() => () => {
    document.documentElement.dataset.theme = themeId();
  }, []);
  return (
    <div className="grid gap-3">
      {THEMES.map((theme) => {
        const selected = current === theme.id;
        return (
          <button
            key={theme.id}
            type="button"
            aria-pressed={selected}
            onClick={() => setCurrent(theme.id as ThemeId)}
            className={`flex items-center gap-3 rounded-2xl border p-2 text-left ${selected ? "border-accent bg-surface" : "border-border"}`}
          >
            <img src={theme.table} alt="" className="h-16 w-24 shrink-0 rounded-xl object-cover" />
            <span className="min-w-0">
              <span className="block font-display text-xl">{theme.name}</span>
              <span className="mt-1 block text-sm text-subtle">{theme.note}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function InstallApp() {
  const [help, setHelp] = useState(false);
  const [installed, setInstalled] = useState(false);
  useSyncExternalStore(subscribeInstall, installVersion, () => 0);
  useEffect(() => {
    setInstalled(isStandalone());
  }, []);
  if (installed) return null;
  return (
    <>
      <button
        type="button"
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-2xl bg-accent px-4 py-4 text-left text-accent-fg"
        onClick={() => {
          if (canPromptInstall()) {
            void promptInstall();
            return;
          }
          if (isIos()) {
            window.location.assign("/?install=1&platform=ios");
            return;
          }
          setHelp(true);
        }}
      >
        <span className="min-w-0">
          <span className="block font-display text-xl">Install app</span>
          <span className="mt-1 block text-sm opacity-80">Add this to your phone’s home screen.</span>
        </span>
      </button>
      <Dialog open={help} onOpenChange={setHelp}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Install app</DialogTitle>
            <DialogDescription>{installHelp()}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" onClick={() => setHelp(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function SettingsPage() {
  return (
    <SettingsDraftProvider>
      <SettingsBody />
    </SettingsDraftProvider>
  );
}

const unsavedButton = "bg-[var(--color-unsaved)] text-[var(--color-unsaved-fg)] shadow-none hover:bg-[var(--color-unsaved)] hover:opacity-90";

function SettingsCommit({ dirty, onCommit, onDiscard }: { dirty: boolean; onCommit: () => void; onDiscard: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SaveButton dirty={dirty} className={dirty ? unsavedButton : undefined} onClick={onCommit}>Commit changes</SaveButton>
      <Button type="button" variant="secondary" disabled={!dirty} className={!dirty ? "disabled:opacity-100" : undefined} onClick={onDiscard}>Discard changes</Button>
    </div>
  );
}

function SettingsBody() {
  const { user, isPending } = useCurrentUserState();
  const ai = useAiEnabled();
  const showBuiltTools = !isPending && isDeveloperEmail(user?.primaryEmail);
  const session = useSettingsDraft();
  const dirty = session?.dirty ?? false;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const bypass = useRef(false);
  const shouldBlockFn = useCallback(() => !bypass.current && dirtyRef.current, []);
  const blocker = useBlocker({
    shouldBlockFn,
    withResolver: true,
    enableBeforeUnload: shouldBlockFn,
  });
  const stay = () => {
    if (blocker.status === "blocked") blocker.reset?.();
  };
  const commit = async () => {
    try {
      await session?.commitAll();
      toast("Settings saved.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Some settings could not be saved.");
    }
  };
  const leaveWith = async (kind: "commit" | "discard") => {
    try {
      if (kind === "commit") await session?.commitAll();
      else session?.discardAll();
    } catch (error) {
      toast(error instanceof Error ? error.message : "Some settings could not be saved.");
      return;
    }
    bypass.current = true;
    if (blocker.status === "blocked") blocker.proceed?.();
    window.setTimeout(() => {
      bypass.current = false;
    }, 500);
  };
  const save = () => void commit();
  const discard = () => session?.discardAll();
  return (
    <AppShell>
      <h1 className="font-display text-4xl">Settings</h1>
      <p className="mt-2 text-sm text-subtle">Configuration and the tools that built the tables. Open a section when you need it. Changes wait until you commit them.</p>
      <div className="mt-6">
        <SettingsCommit dirty={dirty} onCommit={save} onDiscard={discard} />
      </div>
      <div className="mt-6 grid gap-3">
        <SettingsGroup
          title="User Settings"
          summary="The room, the table, Solace, and the backups."
          startOpen={!isPending}
        >
          <Section
            title="Room"
            summary="The whole app, and the table under the cards. A deck with its own table picture keeps that picture."
          >
            <RoomThemes />
          </Section>
          <Section
            title="Table Preferences"
            summary="The Velomere Table keeps its own hand. Reading table choices for the main table are set on each deck."
          >
            <TablePreferences />
          </Section>
          <Section
            title="Solace"
            summary="How a message is sent, how long she listens, how tall the chat window is, and which journals Solace may read."
          >
            {ai ? (
              <>
                <EnterToSend />
                <ListenTimeout />
                <SilenceTimeout />
                <HandsFree />
                <PopoutShape />
                <ReadingContext />
                <KeptAside />
                <AtmosphereSettings />
                <JournalAccessSettings />
              </>
            ) : (
              <p className="px-1 pb-2 text-sm text-subtle">These controls stay hidden while AI is off. Turn AI features on to bring them back. Nothing already saved is deleted.</p>
            )}
          </Section>
          {ai ? (
            <Section
              title="Solace Voice"
              summary="How Solace sounds when she reads a reply, and how fast she speaks."
            >
              <SolaceVoice />
            </Section>
          ) : null}
          <Section
            title="AI features"
            summary="Optional. The table, journals, and guide stay available either way. This choice is saved immediately."
          >
            <AiSettings />
          </Section>
          <Section
            title="Tutorials"
            summary="The welcome, and a guide for each page. Resetting them forgets only the guides."
          >
            <TutorialSettings />
          </Section>
          <InstallApp />
          <AccountSignOut />
          <Section
            title="Settings file"
            summary="Theme, table, tutorials, and the AI choice. Journals, deck pictures, and sign-in are not included."
          >
            <SettingsPortability />
          </Section>
          <Section
            title="Backups"
            summary="Journal backups stay on this device unless you download them, save them to a folder, or connect Google Drive. A full library archive is still under Import & Export."
          >
            <JournalBackup />
          </Section>
          <Section
            title="Import & Export"
            summary="A deck zip or spreadsheet is imported on that deck’s page, up to 100 MB. A Velomere Archive is a different file. The Reading Table backup is a third file, and it overwrites."
          >
            <div className="grid gap-4">
              <LibraryBackup />
              <ArchiveSettings embedded />
            </div>
          </Section>
        </SettingsGroup>
        {showBuiltTools ? (
          <SettingsGroup
            title="Developer's Workbench"
            summary="Downloads and the tools that built the tables. New settings go here, at the top."
            startOpen={false}
          >
            {/* New Settings items go at the top of Developer's Workbench. */}
            <Section
              title="Renderer calibration"
              summary="A temporary neutral view for comparing source color with the rendered card. The saved room is not changed."
            >
              <RendererCalibration />
            </Section>
            <SolaceLatencySettings />
            <Section title="Solace presence" summary="Renderer states, synthetic timing, and reduced motion. This does not call Solace or use the microphone.">
              <PresenceBench />
            </Section>
            <Link to="/guide" className="flex min-h-11 items-center justify-between gap-3 rounded-2xl border border-border px-4 py-4">
              <span className="min-w-0">
                <span className="block font-display text-xl">Guide</span>
                <span className="mt-1 block text-sm text-subtle">Living meanings for the Velomere cards.</span>
              </span>
              <ChevronDown className="size-4 shrink-0 -rotate-90 text-muted" />
            </Link>
            <Section
              title="Velomere Art Preferences"
              summary="Default artistic style and interpretive freedom. Veiled Luminescence and Balanced stay the defaults until you save something else. Approved pictures are not restyled."
            >
              <ArtPreferences embedded />
            </Section>
            <Section
              title="Deck Creation & Processing"
              summary="The published build, the deck process, and the dialogic reference decks. These files do not replace a deck you already saved."
            >
              <div className="grid gap-6">
                <div>
                  <h2 className="font-display text-lg">Full build</h2>
                  <p className="mt-2 text-sm text-subtle">The published server and client of this app. Deck downloads and the reference-deck photographs stay separate, so they are not inside this file. Rewritten on every production build from the engine below.</p>
                  <p className="mt-3 font-mono text-xs text-fg">{VERSION}</p>
                  <p className="mt-1 font-mono text-xs text-subtle">{GRAMMAR_VERSION}</p>
                  <DownloadLink href="/downloads/velomere-full-build.txt" download="velomere-full-build.txt">Download velomere-full-build.txt</DownloadLink>
                </div>
                <div>
                  <h2 className="font-display text-lg">Deck process</h2>
                  <p className="mt-2 text-sm text-subtle">The whole Create path, in writing and in the files that draw it. Sources, recipe, operators, and every file a deck writes. Rewritten on every production build. Same export as the full build.</p>
                  <p className="mt-3 font-mono text-xs text-fg">{VERSION}</p>
                  <p className="mt-1 font-mono text-xs text-subtle">{GRAMMAR_VERSION}</p>
                  <DownloadLink href="/downloads/velomere-deck-process.txt" download="velomere-deck-process.txt">Download velomere-deck-process.txt</DownloadLink>
                </div>
                <div>
                  <h2 className="font-display text-lg">Dialogic deck</h2>
                  <p className="mt-2 text-sm text-subtle">One full deck drawn 2026-11-13, affinity 0, with VELoMERE — Dialogic Rootline. Each card is one core and one stream. A strand may leave and rejoin. The Dendrite back is shared. Saved decks are not replaced by this file. Human recognition of these pictures is not yet measured.</p>
                  <DownloadLink href="/downloads/velomere-dialogic-neutral-deck.txt" download="velomere-dialogic-neutral-deck.txt">Download the neutral deck</DownloadLink>
                  <p className="mt-4 text-sm text-subtle">The same date with a guest. Affinity 1 is The Shuffle, 14 is The Dance, 78 is Witness of Sigils. Paths join only when a term is attested in both passages. Otherwise the top stays open. Agreement is not assumed.</p>
                  <div className="mt-1 flex flex-col">
                    <DownloadLink href="/downloads/velomere-dialogic-affinity-1.txt" download="velomere-dialogic-affinity-1.txt">Affinity 1 · The Shuffle</DownloadLink>
                    <DownloadLink href="/downloads/velomere-dialogic-affinity-14.txt" download="velomere-dialogic-affinity-14.txt">Affinity 14 · The Dance</DownloadLink>
                    <DownloadLink href="/downloads/velomere-dialogic-affinity-78.txt" download="velomere-dialogic-affinity-78.txt">Affinity 78 · Witness of Sigils</DownloadLink>
                    <DownloadLink href="/downloads/velomere-rootline-neutral-deck.txt" download="velomere-rootline-neutral-deck.txt">Earlier rising-path neutral deck</DownloadLink>
                    <DownloadLink href="/downloads/velomere-v10-neutral-deck.txt" download="velomere-v10-neutral-deck.txt">Earlier readable-encounter neutral deck</DownloadLink>
                  </div>
                </div>
              </div>
            </Section>
            <Section
              title="Codex of Becoming — staged review"
              summary="Test plates only. Nothing here is approved, locked, or written onto a deck."
            >
              <div className="grid gap-4 text-sm">
                <p className="text-subtle">The Velomere, The Null, and Narrow Question. Original geometry is on the left of each row in the files below. Codex paintings keep the same engraved register at freedom 20, 60, and 95. Veiled Luminescence is the comparison, not the new style. Explain Symbols on a card reads the same register from that card’s stored score.</p>
                {[
                  ["The Velomere · geometry", "/codex-review/velomere-geometry.jpg"],
                  ["The Velomere · Codex · freedom 20", "/codex-review/velomere-codex-20.jpg"],
                  ["The Velomere · Codex · freedom 60", "/codex-review/velomere-codex-60.jpg"],
                  ["The Velomere · Codex · freedom 95", "/codex-review/velomere-codex-95.jpg"],
                  ["The Velomere · Veiled Luminescence · freedom 60", "/codex-review/velomere-veiled-60.jpg"],
                  ["The Null · geometry", "/codex-review/null-geometry.jpg"],
                  ["The Null · Codex · freedom 60", "/codex-review/null-codex-60.jpg"],
                  ["Narrow Question · geometry", "/codex-review/question-geometry.jpg"],
                  ["Narrow Question · Codex · freedom 60", "/codex-review/question-codex-60.jpg"],
                ].map(([label, src]) => (
                  <figure key={src}>
                    <img src={src} alt="" className="w-full max-w-xs rounded-xl" />
                    <figcaption className="mt-1 text-xs text-subtle">{label}</figcaption>
                  </figure>
                ))}
              </div>
            </Section>
            <Section
              title="Developer Tools"
              summary="The Rootline test bench. It draws only when you ask. Saved decks stay as they were."
            >
              <TestBench embedded />
            </Section>
          </SettingsGroup>
        ) : null}
      </div>
      <div className="mt-6 pb-4">
        <SettingsCommit dirty={dirty} onCommit={save} onDiscard={discard} />
      </div>
      <BuildIdentity />
      <Dialog open={blocker.status === "blocked"} onOpenChange={(next) => !next && stay()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Unsaved settings</DialogTitle>
            <DialogDescription>These changes are not saved yet. Save them, or discard them, before leaving.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={stay}>Stay</Button>
            <Button type="button" variant="secondary" onClick={() => void leaveWith("discard")}>Discard changes</Button>
            <Button type="button" className={unsavedButton} onClick={() => void leaveWith("commit")}>Commit changes</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
