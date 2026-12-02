"use client";

import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { commitAiChoice, useAiConsent } from "@/lib/ai/client";
import { applyNonAiSettings } from "@/lib/ai/apply-settings";
import {
  completedSettingsDocument,
  packSettingsArchive,
  planSettingsRestore,
  portableDeckKey,
  readSettingsArchive,
  SETTINGS_ARCHIVE_VERSION,
  type SettingsDocument,
  type SettingsPreview,
} from "@/lib/ai/consent";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { bytesEqual } from "@/lib/backup/bytes";
import { archiveIsEncrypted, decryptArchive, encryptArchive } from "@/lib/backup/crypto";
import {
  classifyBackupName,
  connectDrive,
  createDriveFolder,
  downloadDriveFile,
  driveConfigured,
  driveToken,
  listAppBackupFolders,
  listDriveBackups,
  uploadDriveBytes,
  type DriveFile,
} from "@/lib/backup/drive";
import { backupPrefs, rememberBackupPrefs } from "@/lib/backup/prefs";
import { accountGenerationNow, assertSettingsJob, finishJob, startSettingsJob } from "@/lib/backup/run";
import { CATALOG_VERSION } from "@/lib/cards/catalog-version";
import type { DeckRecord } from "@/lib/cards/server";
import { libraryReadyFor } from "@/lib/journal/ready";
import { useJournal } from "@/lib/journal/store";
import { commitJournalPlan, planJournalRestore, readBackupPayload } from "@/lib/journal/snapshot";
import { categories } from "@/lib/journal/restore-plan";
import { atmospherePrefs } from "@/lib/solace/atmosphere";
import { enterSends, handsFreeEnabled, journalAccess, listenSeconds, silenceSeconds, speakEnabled, spokenRate } from "@/lib/solace/speech";
import { useSpreads } from "@/lib/spreads/store";
import { cutStyle } from "@/lib/cut-style";
import { readingHand, velomereHand } from "@/lib/table-hands";
import { themeId } from "@/lib/themes";
import { tutorialProgress } from "@/lib/tutorials/progress";

type DeckIndex = { keys: Set<string>; idForKey: Map<string, number> };

function deckIndex(decks: DeckRecord[]): DeckIndex {
  const keys = new Set<string>();
  const idForKey = new Map<string, number>();
  const journal = useJournal.getState();
  for (const id of Object.keys(journal.deckTablePrefs ?? {})) {
    if (!/^\d+$/.test(id)) continue;
    keys.add(id);
    idForKey.set(id, Number(id));
  }
  for (const deck of decks) {
    keys.add(String(deck.id));
    idForKey.set(String(deck.id), deck.id);
    if (deck.catalogSlug) {
      keys.add(deck.catalogSlug);
      idForKey.set(deck.catalogSlug, deck.id);
    }
  }
  return { keys, idForKey };
}

function currentDocument(accountId: string, ai: SettingsDocument["settings"]["ai"], decks: DeckRecord[]): SettingsDocument {
  const spreads = useSpreads.getState();
  const journal = useJournal.getState();
  const slugOf = new Map(decks.map((deck) => [deck.id, deck.catalogSlug]));
  const tableDecks: SettingsDocument["settings"]["table"]["decks"] = {};
  for (const [id, prefs] of Object.entries(journal.deckTablePrefs ?? {})) {
    const numeric = Number(id);
    if (!Number.isInteger(numeric)) continue;
    tableDecks[portableDeckKey(numeric, slugOf.get(numeric))] = prefs;
  }
  const members: Record<string, string[]> = {};
  for (const [section, ids] of Object.entries(journal.collectionMembers ?? {})) {
    members[section] = ids.map((id) => portableDeckKey(id, slugOf.get(id)));
  }
  return {
    kind: "solace-archive",
    version: SETTINGS_ARCHIVE_VERSION,
    purpose: "settings",
    createdAt: new Date().toISOString(),
    id: crypto.randomUUID(),
    catalogVersion: CATALOG_VERSION,
    settings: {
      ai,
      theme: themeId(),
      atmosphere: atmospherePrefs(),
      voice: {
        listenSeconds: listenSeconds(),
        silenceSeconds: silenceSeconds(),
        handsFree: handsFreeEnabled(accountId || null),
        enterSends: enterSends(),
        speak: speakEnabled(),
        rate: spokenRate(),
      },
      table: {
        readingHand: readingHand(),
        velomereHand: velomereHand(),
        includeReversals: journal.includeReversals,
        cutStyle: cutStyle(),
        spreadOverlay: typeof window !== "undefined" && window.localStorage.getItem("solace-spread-overlay") === "off" ? "off" : "on",
        shuffleLocked: journal.shuffleLocked,
        global: journal.tableGlobal,
        decks: tableDecks,
      },
      tutorials: tutorialProgress(),
      journalAccess: journalAccess(),
      spreads: {
        overlays: spreads.overlays,
        custom: spreads.custom,
        activeSpreadId: spreads.activeSpreadId,
        standardOrder: spreads.standardOrder,
        customOrder: spreads.customOrder,
        sectionOrder: spreads.sectionOrder,
      },
      collection: {
        sections: journal.collectionSections ?? [],
        order: journal.collectionSectionOrder ?? [],
        members,
        pageOrder: journal.pageOrder ?? {},
        deckOrder: (journal.deckOrder ?? []).map((id) => portableDeckKey(id, slugOf.get(id))),
      },
    },
  };
}

function download(bytes: Uint8Array, name: string) {
  const blob = new Blob([new Uint8Array(bytes)], { type: "application/zip" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function formatSize(size?: string) {
  const value = Number(size);
  if (!Number.isFinite(value) || value <= 0) return "Size unavailable";
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

type Binding = {
  accountId: string;
  generation: number;
  password: string;
  consentRevision: number;
  fingerprint: string;
  fileKey: string;
};

function useDeckReader() {
  const client = useQueryClient();
  return () => (client.getQueryData<DeckRecord[]>(["decks"]) ?? []);
}

export function SettingsSavePanel({ purpose = "settings", onFinished }: { purpose?: "setup" | "settings"; onFinished?: (message: string) => void }) {
  const { user } = useCurrentUserState();
  const accountId = user?.id ?? "";
  const consent = useAiConsent();
  const decksOf = useDeckReader();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingSetup, setPendingSetup] = useState<"device" | "drive" | null>(null);

  const liveAi = (): SettingsDocument["settings"]["ai"] => ({
    state: consent.record?.state ?? "unchosen",
    revision: 0,
    setupVersion: consent.record?.setupVersion ?? 1,
    setupComplete: purpose === "setup" ? true : consent.record?.setupComplete === true,
    backupChoice: consent.record?.backupChoice ?? "pending",
  });

  const commitSetup = async (choice: "device" | "drive") => {
    const state = consent.record?.state;
    if (state !== "enabled" && state !== "disabled") throw new Error("Choose AI before saving setup.");
    await commitAiChoice({
      state,
      expectedRevision: consent.record?.revision ?? 0,
      backupChoice: choice,
      setupComplete: true,
    });
  };

  const run = async (choice: "device" | "drive") => {
    if (!accountId || !libraryReadyFor(accountId)) {
      toast("This account is still loading. Nothing was saved.");
      return;
    }
    const base = currentDocument(accountId, liveAi(), decksOf());
    const document = base.settings.ai.state === "unchosen" ? base : completedSettingsDocument(base, choice);
    let job: ReturnType<typeof startSettingsJob<{ document: SettingsDocument; password: string; choice: "device" | "drive" }>>;
    try {
      job = startSettingsJob(accountId, { document, password: password.trim(), choice });
    } catch (error) {
      toast(error instanceof Error ? error.message : "This account is not ready.");
      return;
    }
    setBusy(true);
    try {
      assertSettingsJob(job);
      let bytes = packSettingsArchive(job.snapshot.document);
      if (job.snapshot.password) bytes = await encryptArchive(bytes, job.snapshot.password);
      assertSettingsJob(job);
      if (choice === "device") {
        download(bytes, "threshold-settings.zip");
        try {
          await commitSetup("device");
          assertSettingsJob(job);
          setPendingSetup(null);
          const message = "Download started. This does not confirm the file landed on the device. Setup was marked complete.";
          toast(message);
          onFinished?.(message);
        } catch (error) {
          setPendingSetup("device");
          const message = `Download started. Setup was not marked complete${error instanceof Error ? `: ${error.message}` : ""}. You can finish that step without making another file.`;
          toast(message);
        }
        return;
      }
      if (!driveConfigured()) throw new Error("Google Drive is not configured in this copy. Save to this device instead.");
      let token = driveToken(accountId);
      if (!token) {
        await connectDrive(accountId);
        assertSettingsJob(job);
        token = driveToken(accountId);
      }
      if (!token) throw new Error("Google Drive was not authorized.");
      let folderId = backupPrefs(accountId).driveFolderId;
      if (!folderId) {
        folderId = await createDriveFolder(token);
        assertSettingsJob(job);
        rememberBackupPrefs(accountId, { driveFolderId: folderId });
      }
      const uploaded = await uploadDriveBytes({ token, folderId, name: "threshold-settings.zip", bytes });
      assertSettingsJob(job);
      if (!uploaded.id) throw new Error("Google Drive did not confirm the upload.");
      let verified = false;
      try {
        const back = await downloadDriveFile(token, uploaded.id);
        assertSettingsJob(job);
        verified = bytesEqual(back, bytes);
      } catch {
        verified = false;
      }
      try {
        await commitSetup("drive");
        assertSettingsJob(job);
        setPendingSetup(null);
        const message = verified
          ? "Google Drive accepted the file and it was read back. Setup was marked complete."
          : "Google Drive accepted the file. It was not independently verified. Setup was marked complete.";
        toast(message);
        onFinished?.(message);
      } catch (error) {
        setPendingSetup("drive");
        const message = `Google Drive accepted the file${verified ? " and it was read back" : ""}. Setup was not marked complete${error instanceof Error ? `: ${error.message}` : ""}. You can finish that step without making another file.`;
        toast(message);
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : "The settings file was not saved.");
    } finally {
      finishJob(job.token);
      setBusy(false);
    }
  };

  const finishOnly = async () => {
    if (!pendingSetup) return;
    setBusy(true);
    try {
      await commitSetup(pendingSetup);
      setPendingSetup(null);
      toast("Setup was marked complete. The earlier file was not created again.");
      onFinished?.("Setup was marked complete.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Setup was still not marked complete.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-3">
      <p className="text-sm text-subtle">A settings file keeps your choices. It does not include journals, deck pictures, or sign-in. A download starts in the browser. It is not a confirmed save.</p>
      <label className="grid gap-1 text-sm">
        Optional password
        <input className="rounded-xl border border-border bg-bg px-3 py-2" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </label>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => void run("device")}>Save to this device</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => void run("drive")}>Save to Google Drive</Button>
      </div>
      {pendingSetup ? <Button type="button" variant="ghost" disabled={busy} onClick={() => void finishOnly()}>Finish setup without a new file</Button> : null}
    </div>
  );
}

export function SettingsRestorePanel({ onRestored }: { onRestored?: () => void }) {
  const { user } = useCurrentUserState();
  const accountId = user?.id ?? "";
  const consent = useAiConsent();
  const decksOf = useDeckReader();
  const [password, setPassword] = useState("");
  const [preview, setPreview] = useState<SettingsPreview | null>(null);
  const [binding, setBinding] = useState<Binding | null>(null);
  const [journalNote, setJournalNote] = useState("");
  const [journalBytes, setJournalBytes] = useState<Uint8Array | null>(null);
  const [enableAi, setEnableAi] = useState(false);
  const [choice, setChoice] = useState<"" | "enabled" | "disabled">("");
  const [busy, setBusy] = useState(false);
  const [driveFiles, setDriveFiles] = useState<DriveFile[] | null>(null);
  const [driveNote, setDriveNote] = useState("");
  const serial = useRef(0);

  const clearHeld = () => {
    setPreview(null);
    setBinding(null);
    setJournalBytes(null);
    setJournalNote("");
    setEnableAi(false);
    setChoice("");
  };

  const fingerprint = () => JSON.stringify(currentDocument(accountId, {
    state: consent.record?.state ?? "unchosen",
    revision: 0,
    setupVersion: consent.record?.setupVersion ?? 1,
    setupComplete: consent.record?.setupComplete === true,
    backupChoice: consent.record?.backupChoice ?? "pending",
  }, decksOf()).settings);

  const inspect = async (bytes: Uint8Array, fileKey: string, secret: string) => {
    const mine = ++serial.current;
    clearHeld();
    const opened = (await archiveIsEncrypted(bytes)) ? await decryptArchive(bytes, secret) : bytes;
    if (mine !== serial.current) return;
    const index = deckIndex(decksOf());
    try {
      const document = readSettingsArchive(opened);
      if (mine !== serial.current) return;
      const next = planSettingsRestore(consent.record?.state ?? "unchosen", document, index.keys, journalAccess());
      setPreview(next);
      setBinding({
        accountId,
        generation: accountGenerationNow(),
        password: secret,
        consentRevision: consent.record?.revision ?? 0,
        fingerprint: fingerprint(),
        fileKey,
      });
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!message.includes("journal") && !message.includes("not a settings")) throw error;
    }
    const payload = await readBackupPayload(opened);
    if (mine !== serial.current) return;
    const selected = categories.filter((key) => payload.library[key] != null);
    setJournalBytes(opened);
    setJournalNote(`${payload.manifest.createdAt || "Undated"} · ${payload.manifest.purpose || "journal"} · ${selected.join(", ") || "no journals"}`);
    setBinding({
      accountId,
      generation: accountGenerationNow(),
      password: secret,
      consentRevision: consent.record?.revision ?? 0,
      fingerprint: fingerprint(),
      fileKey,
    });
  };

  const onFile = async (file: File | null) => {
    clearHeld();
    if (!file || !accountId) return;
    setBusy(true);
    try {
      await inspect(new Uint8Array(await file.arrayBuffer()), `${file.name}:${file.size}:${file.lastModified}`, password.trim());
    } catch (error) {
      clearHeld();
      toast(error instanceof Error ? error.message : "That file was not opened.");
    } finally {
      setBusy(false);
    }
  };

  const freshEnough = () => {
    if (!binding || binding.accountId !== accountId || binding.generation !== accountGenerationNow()) {
      throw new Error("That preview belongs to another session. Open the file again.");
    }
    if (binding.password !== password.trim()) throw new Error("The password changed. Open the file again.");
    if ((consent.record?.revision ?? 0) !== binding.consentRevision) throw new Error("The AI record changed. Open the file again.");
    if (fingerprint() !== binding.fingerprint) throw new Error("Settings changed after this preview. Open the file again.");
  };

  const confirmSettings = async () => {
    if (!preview || !accountId || !binding) return;
    setBusy(true);
    let preferencesApplied = false;
    try {
      freshEnough();
      const index = deckIndex(decksOf());
      const archived = preview.document.settings.ai;
      const applied = applyNonAiSettings(preview.document, index.keys, accountId, index.idForKey);
      preferencesApplied = true;
      const expected = consent.record?.revision ?? 0;
      const backupChoice = archived.backupChoice === "pending" ? consent.record?.backupChoice ?? "skipped" : archived.backupChoice;
      const setupComplete = archived.setupComplete || consent.record?.setupComplete === true;
      if (preview.ai === "apply-disabled") {
        await commitAiChoice({ state: "disabled", expectedRevision: expected, backupChoice, setupComplete });
      } else if (preview.ai === "ask-enable" && enableAi) {
        await commitAiChoice({ state: "enabled", expectedRevision: expected, backupChoice, setupComplete });
      } else if (preview.ai === "ask-choice") {
        if (choice !== "enabled" && choice !== "disabled") throw new Error("Choose whether AI is on or off. Nothing was inferred.");
        await commitAiChoice({ state: choice, expectedRevision: expected, backupChoice: backupChoice === "pending" ? "skipped" : backupChoice, setupComplete: true });
      } else if (preview.applyMetadata && (consent.record?.state === "enabled" || consent.record?.state === "disabled")) {
        await commitAiChoice({
          state: consent.record.state,
          expectedRevision: expected,
          backupChoice,
          setupComplete,
        });
      }
      clearHeld();
      const skipped = applied.unknownDecks.length ? ` ${applied.unknownDecks.length} deck preferences had no matching deck here.` : "";
      toast(`Settings restored. Journals and decks were not replaced.${skipped}`);
      onRestored?.();
    } catch (error) {
      const message = error instanceof Error ? error.message : "The restore did not finish.";
      toast(preferencesApplied ? `Some preferences were restored on this device. The account record was not finished: ${message}` : message);
    } finally {
      setBusy(false);
    }
  };

  const confirmJournal = () => {
    if (!journalBytes || !binding) return;
    try {
      freshEnough();
    } catch (error) {
      clearHeld();
      toast(error instanceof Error ? error.message : "That preview is no longer valid.");
      return;
    }
    const bytes = journalBytes;
    void (async () => {
      const payload = await readBackupPayload(bytes);
      const selected = categories.filter((key) => Array.isArray(payload.library[key]));
      const plans = planJournalRestore({ library: payload.library, manifest: payload.manifest, selected, replace: [] });
      commitJournalPlan(plans, {}, payload.library.labels);
      clearHeld();
      toast("Journals were merged. Existing entries were kept where they differed. AI was not turned on.");
      onRestored?.();
    })().catch((error) => toast(error instanceof Error ? error.message : "The journal restore did not finish."));
  };

  const fromDrive = async () => {
    clearHeld();
    if (!driveConfigured()) {
      toast("Google Drive is not configured. Choose a file on this device.");
      return;
    }
    if (!accountId || !libraryReadyFor(accountId)) return;
    let job: ReturnType<typeof startSettingsJob<{ password: string }>>;
    try {
      job = startSettingsJob(accountId, { password: password.trim() });
    } catch (error) {
      toast(error instanceof Error ? error.message : "This account is not ready.");
      return;
    }
    setBusy(true);
    try {
      assertSettingsJob(job);
      let token = driveToken(accountId);
      if (!token) {
        await connectDrive(accountId);
        assertSettingsJob(job);
        token = driveToken(accountId);
      }
      if (!token) throw new Error("Google Drive was not authorized.");
      const remembered = backupPrefs(accountId).driveFolderId;
      const discovered = await listAppBackupFolders(token);
      assertSettingsJob(job);
      const folderIds = [...new Set([remembered, ...discovered.map((folder) => folder.id)].filter(Boolean))];
      if (!folderIds.length) {
        setDriveFiles([]);
        setDriveNote("No backup folder created by this app is visible. Google Drive access here is limited to files this app created or that you opened with it. Restore from a file on this device instead.");
        return;
      }
      const files: DriveFile[] = [];
      for (const folderId of folderIds) {
        const listed = await listDriveBackups(token, folderId);
        assertSettingsJob(job);
        files.push(...listed);
      }
      setDriveFiles(files);
      setDriveNote(files.length ? "Choose one file. Nothing is restored until you confirm the preview." : "Those folders have no zip backups yet. You can still restore from a file on this device.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Google Drive did not return a backup list.");
    } finally {
      finishJob(job.token);
      setBusy(false);
    }
  };

  const pickDrive = async (file: DriveFile) => {
    if (!accountId) return;
    setBusy(true);
    try {
      const token = driveToken(accountId);
      if (!token) throw new Error("Connect Google Drive again.");
      const bytes = await downloadDriveFile(token, file.id);
      await inspect(bytes, `drive:${file.id}:${file.modifiedTime ?? ""}`, password.trim());
      setDriveFiles(null);
    } catch (error) {
      clearHeld();
      toast(error instanceof Error ? error.message : "That Drive file was not opened.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-3">
      <label className="grid gap-1 text-sm">
        Password, if the file has one
        <input
          className="rounded-xl border border-border bg-bg px-3 py-2"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => {
            setPassword(event.target.value);
            clearHeld();
          }}
        />
      </label>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <label className="inline-flex cursor-pointer items-center justify-center rounded-full border border-border px-4 py-2 text-sm">
          Restore from this device
          <input className="sr-only" type="file" accept=".zip,application/zip" onChange={(event) => void onFile(event.target.files?.[0] ?? null)} />
        </label>
        <Button type="button" variant="ghost" onClick={() => void fromDrive()} disabled={busy}>Restore from Google Drive</Button>
      </div>
      <Dialog open={driveFiles != null} onOpenChange={(open) => !open && setDriveFiles(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Choose a backup</DialogTitle>
            <DialogDescription>{driveNote}</DialogDescription>
          </DialogHeader>
          <ul className="grid max-h-[50vh] gap-2 overflow-y-auto text-sm">
            {driveFiles?.map((file) => (
              <li key={file.id}>
                <button type="button" className="grid w-full gap-0.5 rounded-xl border border-border px-3 py-2 text-left" onClick={() => void pickDrive(file)}>
                  <span>{file.name}</span>
                  <span className="text-xs text-subtle">
                    {file.modifiedTime ? new Date(file.modifiedTime).toLocaleString() : "Date unavailable"}
                    {" · "}
                    {formatSize(file.size)}
                    {" · "}
                    {classifyBackupName(file.name)}
                    {" · protection checked after you open it"}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </DialogContent>
      </Dialog>
      <Dialog open={preview != null} onOpenChange={(open) => !open && clearHeld()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Restore settings</DialogTitle>
            <DialogDescription>{preview ? `${preview.createdAt}` : ""}</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-1 text-sm">
            {preview?.lines.map((line) => <li key={line}>{line}</li>)}
          </ul>
          <p className="text-xs text-subtle">Left untouched: {preview?.omitted.join(", ")}.</p>
          {preview?.ai === "ask-enable" ? (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={enableAi} onChange={(event) => setEnableAi(event.target.checked)} />
              Turn AI on. Leave this unchecked and AI stays off.
            </label>
          ) : null}
          {preview?.ai === "ask-choice" ? (
            <div className="grid gap-2">
              <Button type="button" variant={choice === "disabled" ? "secondary" : "ghost"} onClick={() => setChoice("disabled")}>Keep AI off</Button>
              <Button type="button" variant={choice === "enabled" ? "secondary" : "ghost"} onClick={() => setChoice("enabled")}>Use AI features</Button>
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={clearHeld}>Cancel</Button>
            <Button type="button" onClick={() => void confirmSettings()} disabled={busy || (preview?.ai === "ask-choice" && choice === "")}>Restore settings</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={journalBytes != null} onOpenChange={(open) => !open && clearHeld()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Restore journals</DialogTitle>
            <DialogDescription>{journalNote}</DialogDescription>
          </DialogHeader>
          <p className="text-sm">This merges into the journals already here. It does not replace the library, turn AI on, or grant new journal access. A settings-only file is not treated as a full library restore.</p>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={clearHeld}>Cancel</Button>
            <Button type="button" onClick={confirmJournal}>Merge journals</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function SettingsPortability() {
  return (
    <div className="grid gap-6">
      <SettingsSavePanel />
      <SettingsRestorePanel />
    </div>
  );
}
