"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { commitAiChoice, useAiConsent } from "@/lib/ai/client";
import { applyNonAiSettings } from "@/lib/ai/apply-settings";
import { packSettingsArchive, planSettingsRestore, readSettingsArchive, SETTINGS_ARCHIVE_VERSION, type SettingsDocument, type SettingsPreview } from "@/lib/ai/consent";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { archiveIsEncrypted, decryptArchive, encryptArchive } from "@/lib/backup/crypto";
import { connectDrive, createDriveFolder, driveConfigured, driveToken, listDriveBackups, uploadDriveBytes, downloadDriveFile } from "@/lib/backup/drive";
import { backupPrefs, rememberBackupPrefs } from "@/lib/backup/prefs";
import { CATALOG_VERSION } from "@/lib/cards/catalog-version";
import { useJournal } from "@/lib/journal/store";
import { commitJournalPlan, planJournalRestore, readBackupPayload } from "@/lib/journal/snapshot";
import { categories, type JournalCategory } from "@/lib/journal/restore-plan";
import { atmospherePrefs } from "@/lib/solace/atmosphere";
import { enterSends, handsFreeEnabled, journalAccess, listenSeconds, silenceSeconds, speakEnabled, spokenRate } from "@/lib/solace/speech";
import { useSpreads } from "@/lib/spreads/store";
import { cutStyle } from "@/lib/cut-style";
import { readingHand, velomereHand } from "@/lib/table-hands";
import { themeId } from "@/lib/themes";
import { tutorialProgress } from "@/lib/tutorials/progress";

function knownDeckIds() {
  const state = useJournal.getState();
  return new Set(
    [...Object.keys(state.deckLooks ?? {}), ...(state.deckOrder ?? []).map(String), state.activeDeckId ? String(state.activeDeckId) : ""].filter(Boolean),
  );
}

function currentDocument(accountId: string, ai: SettingsDocument["settings"]["ai"]): SettingsDocument {
  const spreads = useSpreads.getState();
  const journal = useJournal.getState();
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
        global: journal.tableGlobal,
        decks: journal.deckTablePrefs ?? {},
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
  URL.revokeObjectURL(url);
}

async function plainBytes(bytes: Uint8Array, password: string) {
  if (!(await archiveIsEncrypted(bytes))) return bytes;
  if (!password) throw new Error("This backup is protected. Enter its password. There is no recovery if it is forgotten.");
  return decryptArchive(bytes, password);
}

export function SettingsPortability({ compact = false }: { compact?: boolean }) {
  const { user } = useCurrentUserState();
  const accountId = user?.id ?? "";
  const consent = useAiConsent();
  const [password, setPassword] = useState("");
  const [preview, setPreview] = useState<SettingsPreview | null>(null);
  const [journalNote, setJournalNote] = useState("");
  const [journalBytes, setJournalBytes] = useState<Uint8Array | null>(null);
  const [enableAi, setEnableAi] = useState(false);
  const [busy, setBusy] = useState(false);

  const aiState = consent.record?.state ?? "unchosen";
  const capture = () =>
    currentDocument(accountId, {
      state: aiState,
      revision: consent.record?.revision ?? 0,
      setupVersion: consent.record?.setupVersion ?? 1,
      setupComplete: consent.record?.setupComplete === true,
      backupChoice: "device",
    });

  const saveDevice = async () => {
    const doc = capture();
    let bytes = packSettingsArchive(doc);
    if (password.trim()) bytes = await encryptArchive(bytes, password.trim());
    download(bytes, "threshold-settings.zip");
    if (consent.record && accountId) {
      await commitAiChoice({
        state: consent.record.state,
        expectedRevision: consent.record.revision,
        backupChoice: "device",
        setupComplete: true,
      }).catch(() => undefined);
    }
    toast(password.trim() ? "Settings file saved on this device, protected with the password you typed." : "Settings file saved on this device.");
  };

  const saveDrive = async () => {
    if (!driveConfigured()) {
      toast("Google Drive is not configured in this copy. Save to this device instead.");
      return;
    }
    if (!accountId) return;
    setBusy(true);
    try {
      let token = driveToken(accountId);
      if (!token) {
        await connectDrive(accountId);
        token = driveToken(accountId);
      }
      if (!token) throw new Error("Google Drive was not authorized.");
      let folderId = backupPrefs(accountId).driveFolderId;
      if (!folderId) {
        folderId = await createDriveFolder(token);
        rememberBackupPrefs(accountId, { driveFolderId: folderId });
      }
      const doc = capture();
      let bytes = packSettingsArchive(doc);
      if (password.trim()) bytes = await encryptArchive(bytes, password.trim());
      const uploaded = await uploadDriveBytes({ token, folderId, name: "threshold-settings.zip", bytes });
      if (!uploaded.id) throw new Error("Google Drive did not confirm the upload.");
      if (consent.record) {
        await commitAiChoice({
          state: consent.record.state,
          expectedRevision: consent.record.revision,
          backupChoice: "drive",
          setupComplete: true,
        }).catch(() => undefined);
      }
      toast("Settings file uploaded to Google Drive.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Google Drive did not take the file. Nothing was marked as uploaded.");
    } finally {
      setBusy(false);
    }
  };

  const inspect = async (bytes: Uint8Array) => {
    const opened = await plainBytes(bytes, password.trim());
    try {
      const document = readSettingsArchive(opened);
      setJournalBytes(null);
      setJournalNote("");
      setEnableAi(false);
      setPreview(planSettingsRestore(aiState, document, knownDeckIds(), journalAccess()));
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!message.includes("journal") && !message.includes("not a settings")) throw error;
    }
    const payload = await readBackupPayload(opened);
    const selected = categories.filter((key) => payload.library[key] != null);
    setPreview(null);
    setJournalBytes(opened);
    setJournalNote(`${payload.manifest.createdAt || "Undated"} · ${payload.manifest.purpose || "archive"} · ${selected.join(", ") || "no journals"}`);
  };

  const onFile = async (file: File | null) => {
    if (!file) return;
    setBusy(true);
    try {
      await inspect(new Uint8Array(await file.arrayBuffer()));
    } catch (error) {
      toast(error instanceof Error ? error.message : "That file was not restored.");
    } finally {
      setBusy(false);
    }
  };

  const confirmSettings = async () => {
    if (!preview || !accountId) return;
    setBusy(true);
    try {
      const applied = applyNonAiSettings(preview.document, knownDeckIds(), accountId);
      const expected = consent.record?.revision ?? 0;
      const archived = preview.document.settings.ai;
      if (preview.ai === "apply-disabled") {
        await commitAiChoice({
          state: "disabled",
          expectedRevision: expected,
          backupChoice: archived.backupChoice === "pending" ? consent.record?.backupChoice ?? "skipped" : archived.backupChoice,
          setupComplete: archived.setupComplete && archived.backupChoice !== "pending",
        });
      } else if (preview.ai === "ask-enable" && enableAi) {
        await commitAiChoice({
          state: "enabled",
          expectedRevision: expected,
          backupChoice: archived.backupChoice === "pending" ? "skipped" : archived.backupChoice,
          setupComplete: true,
        });
      }
      setPreview(null);
      const skipped = applied.unknownDecks.length ? ` ${applied.unknownDecks.length} deck preferences had no matching deck here.` : "";
      toast(`Settings restored. Journals and decks were not replaced.${skipped}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : "The restore did not finish. Check what changed before trying again.");
    } finally {
      setBusy(false);
    }
  };

  const confirmJournal = () => {
    if (!journalBytes) return;
    void (async () => {
      const payload = await readBackupPayload(journalBytes);
      const selected = categories.filter((key) => Array.isArray(payload.library[key]));
      const plans = planJournalRestore({ library: payload.library, manifest: payload.manifest, selected, replace: [] });
      commitJournalPlan(plans, {}, payload.library.labels);
      setJournalBytes(null);
      toast("Journals were merged. Existing entries were kept where they differed. AI was not turned on.");
    })().catch((error) => toast(error instanceof Error ? error.message : "The journal restore did not finish."));
  };

  const fromDrive = async () => {
    if (!driveConfigured()) {
      toast("Google Drive is not configured. Choose a file on this device.");
      return;
    }
    if (!accountId) return;
    setBusy(true);
    try {
      let token = driveToken(accountId);
      if (!token) {
        await connectDrive(accountId);
        token = driveToken(accountId);
      }
      const folderId = backupPrefs(accountId).driveFolderId;
      if (!token || !folderId) throw new Error("Connect Google Drive and choose the backup folder in Backups first.");
      const files = await listDriveBackups(token, folderId);
      const file = files.find((item) => item.name.includes("settings")) ?? files[0];
      if (!file) throw new Error("No backup was found in that folder.");
      await inspect(await downloadDriveFile(token, file.id));
    } catch (error) {
      toast(error instanceof Error ? error.message : "Google Drive did not return a backup.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid gap-3">
      {compact ? null : <p className="text-sm text-subtle">A settings file keeps your choices. It does not include journals, deck pictures, or sign-in.</p>}
      <label className="grid gap-1 text-sm">
        Optional password
        <input className="rounded-xl border border-border bg-bg px-3 py-2" type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} />
      </label>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button type="button" variant="secondary" onClick={() => void saveDevice()} disabled={busy}>Save to this device</Button>
        <Button type="button" variant="secondary" onClick={() => void saveDrive()} disabled={busy}>Save to Google Drive</Button>
        <label className="inline-flex cursor-pointer items-center justify-center rounded-full border border-border px-4 py-2 text-sm">
          Choose a file
          <input className="sr-only" type="file" accept=".zip,application/zip" onChange={(event) => void onFile(event.target.files?.[0] ?? null)} />
        </label>
        <Button type="button" variant="ghost" onClick={() => void fromDrive()} disabled={busy}>Choose from Google Drive</Button>
      </div>
      <Dialog open={preview != null} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Restore settings</DialogTitle>
            <DialogDescription>{preview ? `${preview.createdAt} · ${preview.id}` : ""}</DialogDescription>
          </DialogHeader>
          <ul className="grid gap-1 text-sm">
            {preview?.lines.map((line) => <li key={line}>{line}</li>)}
          </ul>
          <p className="text-xs text-subtle">Left untouched: {preview?.omitted.join(", ")}.</p>
          {preview?.unknownDecks.length ? <p className="text-xs text-subtle">{preview.unknownDecks.length} deck preferences do not match a deck on this account and will be skipped.</p> : null}
          {preview?.ai === "ask-enable" ? (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={enableAi} onChange={(event) => setEnableAi(event.target.checked)} />
              Turn AI on. Leave this unchecked and AI stays off.
            </label>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setPreview(null)}>Cancel</Button>
            <Button type="button" onClick={() => void confirmSettings()} disabled={busy}>Restore settings</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={journalBytes != null} onOpenChange={(open) => !open && setJournalBytes(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Restore journals</DialogTitle>
            <DialogDescription>{journalNote}</DialogDescription>
          </DialogHeader>
          <p className="text-sm">This merges into the journals already here. It does not turn AI on, and it does not grant new journal access.</p>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setJournalBytes(null)}>Cancel</Button>
            <Button type="button" onClick={confirmJournal}>Merge journals</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
