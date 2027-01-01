"use client";

import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { aiSnapshot, commitAiChoice, useAiConsent } from "@/lib/ai/client";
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
import { describeWrite, operationCancelled } from "@/lib/backup/bytes";
import { assertCommitIdentity, assertPreviewFresh, consentIntent, restoredConsentMatches, type RestorePreview } from "@/lib/backup/restore-guard";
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
import { accountGenerationNow, assertSettingsJob, checkedReadBack, commitWhenFresh, continueInspection, finishJob, startSettingsJob, type SettingsJob } from "@/lib/backup/run";
import { CATALOG_VERSION } from "@/lib/cards/catalog-version";
import type { DeckRecord } from "@/lib/cards/server";
import { libraryReadyFor } from "@/lib/journal/ready";
import { useJournal } from "@/lib/journal/store";
import { journalRevision, commitJournalPlan, planJournalRestore, readBackupPayload } from "@/lib/journal/snapshot";
import { categories } from "@/lib/journal/restore-plan";
import { SETTINGS_EXPORT_COPY } from "@/lib/export-labels";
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
        curated: journal.curated,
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
  journalRevision: string;
};

type InspectionSnap = { fileKey: string; password: string; journalRevision: string; consentRevision: number };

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
  const [pendingOwner, setPendingOwner] = useState<{ accountId: string; generation: number } | null>(null);

  const liveAi = (): SettingsDocument["settings"]["ai"] => ({
    state: consent.record?.state ?? "unchosen",
    revision: 0,
    setupVersion: consent.record?.setupVersion ?? 1,
    setupComplete: purpose === "setup" ? true : consent.record?.setupComplete === true,
    backupChoice: consent.record?.backupChoice ?? "pending",
  });

  const commitSetup = async (choice: "device" | "drive", job: { accountId: string; token: number; generation: number }) => {
    assertSettingsJob(job);
    const live = aiSnapshot();
    if (live.userId !== job.accountId) throw new Error("This was cancelled because the account changed.");
    const state = live.record?.state;
    if (state !== "enabled" && state !== "disabled") throw new Error("Choose AI before saving setup.");
    await commitAiChoice({
      state,
      expectedRevision: live.record?.revision ?? 0,
      backupChoice: choice,
      setupComplete: true,
      expectedAccount: job.accountId,
    });
    assertSettingsJob(job);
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
          await commitSetup("device", job);
          assertSettingsJob(job);
          setPendingSetup(null);
          const message = "Download started. This does not confirm the file landed on the device. Setup was marked complete.";
          toast(message);
          onFinished?.(message);
        } catch (error) {
          if (operationCancelled(error)) throw error;
          setPendingOwner({ accountId: job.accountId, generation: job.generation });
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
      const outcome = await checkedReadBack(
        () => assertSettingsJob(job),
        bytes,
        () => downloadDriveFile(token, uploaded.id),
      );
      assertSettingsJob(job);
      if (outcome === "mismatch") {
        const described = describeWrite({ name: uploaded.name, outcome, at: new Date().toISOString(), verb: "Uploaded" });
        throw new Error(`${described.status} Setup was not marked complete.`);
      }
      try {
        await commitSetup("drive", job);
        assertSettingsJob(job);
        setPendingSetup(null);
        const message = outcome === "verified"
          ? "Google Drive accepted the file and it was read back. Setup was marked complete."
          : "Google Drive accepted the file. It was not independently verified. Setup was marked complete.";
        toast(message);
        onFinished?.(message);
      } catch (error) {
        if (operationCancelled(error)) throw error;
        setPendingOwner({ accountId: job.accountId, generation: job.generation });
        setPendingSetup("drive");
        const message = `Google Drive accepted the file${outcome === "verified" ? " and it was read back" : ""}. Setup was not marked complete${error instanceof Error ? `: ${error.message}` : ""}. You can finish that step without making another file.`;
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
    if (!pendingSetup || !pendingOwner) return;
    if (pendingOwner.accountId !== accountId || pendingOwner.generation !== accountGenerationNow()) {
      toast("That step was cancelled because the account changed.");
      setPendingSetup(null);
      return;
    }
    setBusy(true);
    try {
      const live = aiSnapshot();
      if (live.userId !== pendingOwner.accountId) throw new Error("This was cancelled because the account changed.");
      const state = live.record?.state;
      if (state !== "enabled" && state !== "disabled") throw new Error("Choose AI before saving setup.");
      await commitAiChoice({
        state,
        expectedRevision: live.record?.revision ?? 0,
        backupChoice: pendingSetup,
        setupComplete: true,
        expectedAccount: pendingOwner.accountId,
      });
      if (pendingOwner.generation !== accountGenerationNow() || aiSnapshot().userId !== pendingOwner.accountId) {
        throw new Error("This was cancelled because the account changed.");
      }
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
      <p className="text-sm text-subtle">{SETTINGS_EXPORT_COPY}</p>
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
  const inspectRef = useRef<SettingsJob<InspectionSnap> | null>(null);

  useEffect(() => () => {
    if (inspectRef.current) finishJob(inspectRef.current.token);
  }, []);

  const dropPreview = () => {
    setPreview(null);
    setBinding(null);
    setJournalBytes(null);
    setJournalNote("");
    setEnableAi(false);
    setChoice("");
  };

  const clearHeld = () => {
    if (inspectRef.current) finishJob(inspectRef.current.token);
    inspectRef.current = null;
    dropPreview();
  };

  const fingerprint = () => JSON.stringify(currentDocument(accountId, {
    state: consent.record?.state ?? "unchosen",
    revision: 0,
    setupVersion: consent.record?.setupVersion ?? 1,
    setupComplete: consent.record?.setupComplete === true,
    backupChoice: consent.record?.backupChoice ?? "pending",
  }, decksOf()).settings);

  const openInspection = (fileKey: string, secret: string) => {
    if (inspectRef.current) finishJob(inspectRef.current.token);
    dropPreview();
    const job = startSettingsJob<InspectionSnap>(accountId, {
      fileKey,
      password: secret,
      journalRevision: journalRevision(),
      consentRevision: consent.record?.revision ?? 0,
    });
    inspectRef.current = job;
    return job;
  };

  const present = (opened: Uint8Array, job: SettingsJob<InspectionSnap>) => {
    assertSettingsJob(job);
    if (inspectRef.current !== job) return;
    const index = deckIndex(decksOf());
    try {
      const document = readSettingsArchive(opened);
      if (inspectRef.current !== job) return;
      const next = planSettingsRestore(aiSnapshot().record?.state ?? "unchosen", document, index.keys, journalAccess());
      setPreview(next);
      setBinding({
        accountId: job.accountId,
        generation: job.generation,
        password: job.snapshot.password,
        consentRevision: job.snapshot.consentRevision,
        journalRevision: job.snapshot.journalRevision,
        fingerprint: fingerprint(),
        fileKey: job.snapshot.fileKey,
      });
      return;
    } catch (error) {
      const message = error instanceof Error ? error.message : "";
      if (!message.includes("journal") && !message.includes("not a settings")) throw error;
    }
    void readBackupPayload(opened)
      .then((body) => {
        if (inspectRef.current !== job) return;
        try {
          assertSettingsJob(job);
        } catch {
          return;
        }
        const selected = categories.filter((key) => body.library[key] != null);
        setJournalBytes(opened);
        setJournalNote(`${body.manifest.createdAt || "Undated"} · ${body.manifest.purpose || "journal"} · ${selected.join(", ") || "no journals"}`);
        setBinding({
          accountId: job.accountId,
          generation: job.generation,
          password: job.snapshot.password,
          consentRevision: job.snapshot.consentRevision,
          journalRevision: job.snapshot.journalRevision,
          fingerprint: fingerprint(),
          fileKey: job.snapshot.fileKey,
        });
      })
      .catch((error) => {
        if (inspectRef.current !== job) return;
        clearHeld();
        if (!operationCancelled(error)) toast(error instanceof Error ? error.message : "That file was not opened.");
      });
  };

  const decodeHeld = async (bytes: Uint8Array, job: SettingsJob<InspectionSnap>) => {
    assertSettingsJob(job);
    const opened = (await archiveIsEncrypted(bytes)) ? await decryptArchive(bytes, job.snapshot.password) : bytes;
    assertSettingsJob(job);
    return opened;
  };

  const onFile = async (file: File | null) => {
    if (!file || !accountId) {
      clearHeld();
      return;
    }
    let job: SettingsJob<InspectionSnap>;
    try {
      job = openInspection(`${file.name}:${file.size}:${file.lastModified}`, password.trim());
    } catch (error) {
      toast(error instanceof Error ? error.message : "This account is not ready.");
      return;
    }
    setBusy(true);
    try {
      const opened = await continueInspection(job, async () => new Uint8Array(await file.arrayBuffer()), decodeHeld);
      if (inspectRef.current !== job) return;
      present(opened, job);
    } catch (error) {
      if (inspectRef.current !== job) return;
      clearHeld();
      if (!operationCancelled(error)) toast(error instanceof Error ? error.message : "That file was not opened.");
    } finally {
      setBusy(false);
    }
  };

  const freshEnough = () => {
    const job = inspectRef.current;
    if (!job || !binding || binding.accountId !== accountId || binding.generation !== job.generation) {
      throw new Error("That preview belongs to another session. Open the file again.");
    }
    assertSettingsJob(job);
    assertPreviewFresh(
      {
        accountId: binding.accountId,
        generation: binding.generation,
        password: binding.password,
        journalRevision: binding.journalRevision,
        consentRevision: binding.consentRevision,
        fingerprint: binding.fingerprint,
      },
      {
        accountId: accountId ?? "",
        generation: accountGenerationNow(),
        password: password.trim(),
        journalRevision: journalRevision(),
        consentRevision: aiSnapshot().record?.revision ?? 0,
        fingerprint: fingerprint(),
      },
    );
    return job;
  };

  const confirmSettings = async () => {
    if (!preview || !accountId || !binding) return;
    setBusy(true);
    let preferencesApplied = false;
    try {
      const job = freshEnough();
      const index = deckIndex(decksOf());
      const archived = preview.document.settings.ai;
      const before = aiSnapshot();
      const beforeState = before.record?.state ?? "unchosen";
      const intent = consentIntent({
        ai: preview.ai,
        applyMetadata: preview.applyMetadata,
        choice,
        enableAi,
        liveState: beforeState === "enabled" || beforeState === "disabled" ? beforeState : "unchosen",
      });
      if (preview.ai === "ask-choice" && !intent) throw new Error("Choose whether AI is on or off. Nothing was inferred.");
      const applied = applyNonAiSettings(preview.document, index.keys, accountId, index.idForKey);
      preferencesApplied = true;
      const live = aiSnapshot();
      if (live.userId !== accountId) throw new Error("This was cancelled because the account changed.");
      const expected = live.record?.revision ?? 0;
      const backupChoice = archived.backupChoice === "pending" ? live.record?.backupChoice ?? "skipped" : archived.backupChoice;
      const setupComplete = archived.setupComplete || live.record?.setupComplete === true;
      const actor = { expectedAccount: accountId };
      if (intent) {
        const choosing = preview.ai === "ask-choice";
        await commitAiChoice({
          state: intent,
          expectedRevision: expected,
          backupChoice: choosing && backupChoice === "pending" ? "skipped" : backupChoice,
          setupComplete: choosing ? true : setupComplete,
          ...actor,
        });
      }
      if (inspectRef.current !== job) throw new Error("That preview belongs to another session. Open the file again.");
      assertSettingsJob(job);
      assertCommitIdentity(
        {
          accountId: binding.accountId,
          generation: binding.generation,
          password: binding.password,
          journalRevision: binding.journalRevision,
        },
        {
          accountId,
          generation: accountGenerationNow(),
          password: password.trim(),
          journalRevision: journalRevision(),
        },
      );
      const after = aiSnapshot();
      if (after.userId !== accountId) throw new Error("This was cancelled because the account changed.");
      if (!restoredConsentMatches(intent, beforeState === "enabled" || beforeState === "disabled" || beforeState === "unchosen" ? beforeState : null, after.record?.state ?? "unchosen")) {
        throw new Error("The restored AI choice did not match what was confirmed.");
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
    const job = inspectRef.current;
    if (!journalBytes || !binding || !job) return;
    try {
      freshEnough();
    } catch (error) {
      clearHeld();
      toast(error instanceof Error ? error.message : "That preview is no longer valid.");
      return;
    }
    const bytes = journalBytes;
    void commitWhenFresh(job, () => readBackupPayload(bytes), journalRevision, (payload) => {
      const selected = categories.filter((key) => Array.isArray(payload.library[key]));
      const plans = planJournalRestore({ library: payload.library, manifest: payload.manifest, selected, replace: [] });
      commitJournalPlan(plans, {}, payload.library.labels, {
        personalTitle: payload.library.personalTitle,
        personalNamed: payload.library.personalNamed,
      });
    })
      .then(() => {
        clearHeld();
        toast("Journals were merged. Existing entries were kept where they differed. AI was not turned on.");
        onRestored?.();
      })
      .catch((error) => {
        if (operationCancelled(error)) {
          clearHeld();
          return;
        }
        toast(error instanceof Error ? error.message : "The journal restore did not finish.");
      });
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
    const token = driveToken(accountId);
    if (!token) {
      toast("Connect Google Drive again.");
      return;
    }
    let job: SettingsJob<InspectionSnap>;
    try {
      job = openInspection(`drive:${file.id}:${file.modifiedTime ?? ""}`, password.trim());
    } catch (error) {
      toast(error instanceof Error ? error.message : "This account is not ready.");
      return;
    }
    setBusy(true);
    try {
      const opened = await continueInspection(job, () => downloadDriveFile(token, file.id), decodeHeld);
      if (inspectRef.current !== job) return;
      present(opened, job);
      setDriveFiles(null);
    } catch (error) {
      if (inspectRef.current !== job) return;
      clearHeld();
      if (!operationCancelled(error)) toast(error instanceof Error ? error.message : "That Drive file was not opened.");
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
