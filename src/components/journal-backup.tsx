"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { archiveIsEncrypted, decryptArchive, forgetLegacyPassword, lockBackupSession, sessionPassword, sha256, unlockBackupSession } from "@/lib/backup/crypto";
import { disconnectDrive, driveConfigured } from "@/lib/backup/drive";
import { backupFileName, forgetFolder, rememberFolder, type BackupFolder } from "@/lib/backup/folder";
import { useDraftValue } from "@/lib/settings-draft";
import { JOURNAL_BACKUP_LABELS, backupPrefs, rememberBackupPrefs, type BackupDestination, type BackupPrefs, type JournalToggleKey } from "@/lib/backup/prefs";
import { driveBackupBytes, driveBackupChoices, ensureDrive, prepareJournalBytes, runAutomaticBackup, saveJournalToFolder, startBackupJob, uploadJournalToDrive, cancelBackup } from "@/lib/backup/run";
import { libraryReadyFor } from "@/lib/journal/ready";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { assertPreviewFresh, categories, scopeOf, type ConflictChoice, type JournalCategory, type PreviewBinding, type RestorePlans } from "@/lib/journal/restore-plan";
import { journalDownloadCopy } from "@/lib/export-labels";
import { commitJournalPlan, journalRevision, planJournalRestore, readBackupPayload } from "@/lib/journal/snapshot";

const CATEGORY_LABEL: Record<JournalCategory, string> = {
  readings: "Card journal",
  dreams: "Dream journal",
  rituals: "Ritual journal",
  conversations: "Solace journal",
  personal: "Personal journal",
};

function selectionDigest(selected: JournalCategory[], replace: JournalCategory[], choices: Partial<Record<JournalCategory, Record<string, ConflictChoice>>>) {
  return JSON.stringify({ selected, replace, choices });
}

export function BackupScheduler() {
  const { user, isPending } = useCurrentUserState();
  const accountId = user?.id ?? "";
  useEffect(() => {
    forgetLegacyPassword();
    lockBackupSession();
    window.addEventListener("pagehide", lockBackupSession);
    return () => {
      window.removeEventListener("pagehide", lockBackupSession);
      lockBackupSession();
    };
  }, [accountId]);
  useEffect(() => {
    if (!accountId || isPending) return;
    const timer = window.setInterval(() => {
      void runAutomaticBackup(accountId);
    }, 60_000);
    return () => {
      window.clearInterval(timer);
      cancelBackup(accountId);
      disconnectDrive(accountId);
    };
  }, [accountId, isPending]);
  return null;
}

function settingSlice(prefs: BackupPrefs) {
  return {
    auto: prefs.auto,
    destination: prefs.destination,
    journals: prefs.journals,
    protect: prefs.protect,
    cadenceMinutes: prefs.cadenceMinutes,
    onlyWhenChanged: prefs.onlyWhenChanged,
  };
}

export function JournalBackup() {
  const { user } = useCurrentUserState();
  const accountId = user?.id ?? "";
  const [revision, setRevision] = useState(0);
  const stored = backupPrefs(accountId);
  const savedSlice = useMemo(() => settingSlice(stored), [accountId, revision, stored.auto, stored.destination, stored.protect, stored.cadenceMinutes, stored.onlyWhenChanged, stored.journals.card, stored.journals.dream, stored.journals.ritual, stored.journals.solace, stored.journals.personal]);
  const [slice, setSlice] = useDraftValue(
    `backup-settings:${accountId || "signed-out"}`,
    savedSlice,
    (next) => {
      if (accountId) rememberBackupPrefs(accountId, next);
    },
    (left, right) =>
      left.auto === right.auto &&
      left.destination === right.destination &&
      left.protect === right.protect &&
      left.cadenceMinutes === right.cadenceMinutes &&
      left.onlyWhenChanged === right.onlyWhenChanged &&
      left.journals.card === right.journals.card &&
      left.journals.dream === right.journals.dream &&
      left.journals.ritual === right.journals.ritual &&
      left.journals.solace === right.journals.solace &&
      left.journals.personal === right.journals.personal,
  );
  const prefs = { ...stored, ...slice };
  const journalDrift =
    stored.journals.card !== slice.journals.card ||
    stored.journals.dream !== slice.journals.dream ||
    stored.journals.ritual !== slice.journals.ritual ||
    stored.journals.solace !== slice.journals.solace ||
    stored.journals.personal !== slice.journals.personal;
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [showRestore, setShowRestore] = useState(false);
  const [restorePassword, setRestorePassword] = useState("");
  const [encrypted, setEncrypted] = useState(false);
  const [sourceName, setSourceName] = useState("");
  const [plain, setPlain] = useState<Uint8Array | null>(null);
  const [plans, setPlans] = useState<RestorePlans | null>(null);
  const [binding, setBinding] = useState<PreviewBinding | null>(null);
  const [createdAt, setCreatedAt] = useState<string | null>(null);
  const [legacy, setLegacy] = useState(false);
  const [scopeText, setScopeText] = useState<{ included: string[]; excluded: string[] }>({ included: [], excluded: [] });
  const [selected, setSelected] = useState<JournalCategory[]>([...categories]);
  const [replace, setReplace] = useState<JournalCategory[]>([]);
  const [replaceArmed, setReplaceArmed] = useState(false);
  const [choices, setChoices] = useState<Partial<Record<JournalCategory, Record<string, ConflictChoice>>>>({});
  const [libraryLabels, setLibraryLabels] = useState<unknown>([]);
  const [manifest, setManifest] = useState<{ version?: number; journalScope?: ReturnType<typeof scopeOf> | null } | null>(null);
  const [library, setLibrary] = useState<Record<string, unknown> | null>(null);
  const [fileDigest, setFileDigest] = useState("");
  const [rawBytes, setRawBytes] = useState<Uint8Array | null>(null);
  const [driveFiles, setDriveFiles] = useState<{ id: string; name: string; modifiedTime?: string }[]>([]);

  useEffect(() => {
    setPassword("");
    setConfirm("");
    setPlans(null);
    setBinding(null);
    lockBackupSession();
    setRevision((item) => item + 1);
  }, [accountId]);

  const save = (patch: Parameters<typeof rememberBackupPrefs>[1]) => {
    setSlice((current) => ({
      ...current,
      ...patch,
      journals: patch.journals ?? current.journals,
    }));
  };

  const persistNow = (patch: Parameters<typeof rememberBackupPrefs>[1]) => {
    if (!accountId) return;
    rememberBackupPrefs(accountId, patch);
    setRevision((item) => item + 1);
  };

  const pickFolder = async () => {
    const picker = (window as Window & { showDirectoryPicker?: (options: { mode: "readwrite" }) => Promise<BackupFolder> }).showDirectoryPicker;
    if (!picker) {
      toast("This browser cannot write to a chosen folder. Download the backup instead.");
      return;
    }
    try {
      const handle = await picker({ mode: "readwrite" });
      const permission = await handle.requestPermission?.({ mode: "readwrite" });
      if (permission && permission !== "granted") {
        toast("Folder permission was not granted.");
        return;
      }
      await rememberFolder(accountId, handle);
      persistNow({ folderName: handle.name, destination: "folder" });
      toast(`Backups can be written to ${handle.name}.`);
    } catch {
      /* The reader closed the picker. */
    }
  };

  const beginJob = () => {
    const saved = backupPrefs(accountId);
    const drift =
      saved.protect !== slice.protect ||
      saved.destination !== slice.destination ||
      saved.auto !== slice.auto ||
      saved.onlyWhenChanged !== slice.onlyWhenChanged ||
      saved.cadenceMinutes !== slice.cadenceMinutes ||
      saved.journals.card !== slice.journals.card ||
      saved.journals.dream !== slice.journals.dream ||
      saved.journals.ritual !== slice.journals.ritual ||
      saved.journals.solace !== slice.journals.solace ||
      saved.journals.personal !== slice.journals.personal;
    if (drift) {
      toast("Commit backup settings first. A backup uses the saved protection, journals, and destination.");
      return null;
    }
    if (!libraryReadyFor(accountId)) {
      toast("The journal is still loading for this account.");
      return null;
    }
    return startBackupJob(accountId, saved);
  };

  const download = async () => {
    if (busy || !accountId) return;
    const job = beginJob();
    if (!job) return;
    if (job.prefs.protect && !sessionPassword(accountId) && (password.length < 8 || password !== confirm)) {
      toast("Enter the same password twice. At least 8 characters. It is not saved.");
      return;
    }
    setBusy(true);
    try {
      const prepared = await prepareJournalBytes(job, job.prefs.protect ? password : undefined);
      if (job.prefs.protect && confirm === password && password) unlockBackupSession(accountId, password);
      const url = URL.createObjectURL(new Blob([new Uint8Array(prepared.bytes)], { type: "application/zip" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = backupFileName();
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      persistNow({ lastDownloadRequestedAt: new Date().toISOString(), status: "Download started" });
      toast("Download started. This does not confirm that the file was saved.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not prepare the backup.");
    } finally {
      setBusy(false);
    }
  };

  const writeFolder = async () => {
    if (busy || !accountId) return;
    const job = beginJob();
    if (!job) return;
    setBusy(true);
    try {
      const name = await saveJournalToFolder(job, job.prefs.protect ? password : undefined);
      if (job.prefs.protect && password) unlockBackupSession(accountId, password);
      setRevision((item) => item + 1);
      toast(`Saved ${name}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Could not write the backup.");
    } finally {
      setBusy(false);
    }
  };

  const connect = async () => {
    if (!driveConfigured()) {
      toast("Google Drive is not configured in this build.");
      return;
    }
    try {
      await ensureDrive(accountId);
      const files = await driveBackupChoices(accountId);
      setDriveFiles(files);
      toast("Google Drive is connected for this session.");
    } catch (error) {
      toast(error instanceof Error ? error.message : "Google Drive was not authorized.");
    }
  };

  const upload = async () => {
    if (busy || !accountId) return;
    const job = beginJob();
    if (!job) return;
    setBusy(true);
    try {
      const uploaded = await uploadJournalToDrive(job, job.prefs.protect ? password : undefined);
      setRevision((item) => item + 1);
      toast(`Uploaded ${uploaded.name}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : "Google Drive upload did not finish.");
    } finally {
      setBusy(false);
    }
  };

  const reviewBytes = async (bytes: Uint8Array, name: string, openedPassword = "") => {
    const sealed = await archiveIsEncrypted(bytes);
    setSourceName(name);
    setRawBytes(bytes);
    setEncrypted(sealed);
    setPlans(null);
    setBinding(null);
    setPlain(null);
    setShowRestore(true);
    if (sealed && !openedPassword) return;
    const opened = sealed ? await decryptArchive(bytes, openedPassword) : bytes;
    const payload = await readBackupPayload(opened);
    const digest = await sha256(bytes);
    const nextSelected = categories.filter((key) => scopeOf(payload.manifest, payload.library)[key] !== "excluded");
    const nextPlans = planJournalRestore({ library: payload.library, manifest: payload.manifest, selected: nextSelected, replace: [] });
    const revision = journalRevision();
    const digestSelection = selectionDigest(nextSelected, [], {});
    setPlain(opened);
    setLibrary(payload.library);
    setManifest(payload.manifest);
    setLibraryLabels(payload.library.labels ?? []);
    setCreatedAt(typeof payload.manifest.createdAt === "string" ? payload.manifest.createdAt : null);
    setLegacy(payload.legacy);
    const scope = scopeOf(payload.manifest, payload.library);
    setScopeText({
      included: categories.filter((key) => scope[key] !== "excluded").map((key) => CATEGORY_LABEL[key]),
      excluded: categories.filter((key) => scope[key] === "excluded").map((key) => CATEGORY_LABEL[key]),
    });
    setSelected(nextSelected);
    setReplace([]);
    setReplaceArmed(false);
    setChoices({});
    setPlans(nextPlans);
    setFileDigest(digest);
    setBinding({ accountId, fileDigest: digest, revision, selectionDigest: digestSelection });
  };

  const refreshPlan = (nextSelected: JournalCategory[], nextReplace: JournalCategory[], nextChoices: typeof choices) => {
    if (!library || !manifest) return;
    try {
      const nextPlans = planJournalRestore({ library, manifest, selected: nextSelected, replace: nextReplace });
      const digestSelection = selectionDigest(nextSelected, nextReplace, nextChoices);
      setPlans(nextPlans);
      setBinding({ accountId, fileDigest, revision: journalRevision(), selectionDigest: digestSelection });
    } catch (error) {
      setPlans(null);
      setBinding(null);
      toast(error instanceof Error ? error.message : "Could not review that backup.");
    }
  };

  const commit = () => {
    if (!plans || !binding || !library || busy) return;
    const live = {
      accountId,
      fileDigest,
      revision: journalRevision(),
      selectionDigest: selectionDigest(selected, replace, choices),
    };
    try {
      assertPreviewFresh(binding, live);
      if (replace.length && !replaceArmed) throw new Error("Confirm the entries that replacement would remove.");
      setBusy(true);
      commitJournalPlan(plans, choices, libraryLabels, {
        personalTitle: library?.personalTitle,
        personalNamed: library?.personalNamed,
      });
      toast("Journals merged from the backup");
      setShowRestore(false);
      setPlans(null);
      setBinding(null);
    } catch (error) {
      toast(error instanceof Error ? error.message : "The restore did not finish. Nothing else was changed.");
    } finally {
      setBusy(false);
    }
  };

  const unlocked = accountId ? Boolean(sessionPassword(accountId)) : false;
  return (
    <div className="grid gap-4">
      <p className="text-xs text-subtle">
        A password protects the backup file, not the journals already on this device. There is no recovery if the password is forgotten. Automatic backup runs only while this app is open.
      </p>
      <div className="flex items-center justify-between gap-3">
        <div>
          <Label htmlFor="backup-auto" className="text-sm text-fg">Automatic backup</Label>
          <p className="mt-1 text-xs text-subtle">Off by default. It does not continue after the browser closes.</p>
        </div>
        <Switch id="backup-auto" checked={prefs.auto} onCheckedChange={(on) => save({ auto: on })} />
      </div>
      <label className="grid gap-1 text-sm">
        Destination
        <select
          className="h-11 rounded-xl border border-border bg-bg px-3"
          value={prefs.destination}
          onChange={(event) => save({ destination: event.target.value as BackupDestination })}
        >
          <option value="download">Download to this device</option>
          <option value="folder">Selected folder</option>
          <option value="drive">Google Drive</option>
        </select>
      </label>
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-sm text-fg">Folder</p>
          <p className="mt-1 text-xs text-subtle">{prefs.folderName || "No writable folder remembered for this account."}</p>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={() => void pickFolder()}>Choose folder</Button>
          {prefs.folderName ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                void forgetFolder(accountId);
                persistNow({ folderName: "", destination: "download" });
              }}
            >
              Forget
            </Button>
          ) : null}
        </div>
      </div>
      <label className="grid gap-1 text-sm">
        While the app is open
        <select
          className="h-11 rounded-xl border border-border bg-bg px-3"
          value={String(prefs.cadenceMinutes)}
          onChange={(event) => save({ cadenceMinutes: Number(event.target.value) })}
        >
          <option value="15">Every 15 minutes</option>
          <option value="60">Hourly</option>
          <option value="360">Every 6 hours</option>
          <option value="1440">Daily</option>
        </select>
      </label>
      <div className="flex items-center justify-between gap-3">
        <Label htmlFor="backup-changed" className="text-sm text-fg">Only when journals changed</Label>
        <Switch id="backup-changed" checked={prefs.onlyWhenChanged} onCheckedChange={(on) => save({ onlyWhenChanged: on })} />
      </div>
      <div className="grid gap-3 border-t border-border pt-4">
        {(Object.keys(JOURNAL_BACKUP_LABELS) as JournalToggleKey[]).map((key) => (
          <div key={key} className="flex items-center justify-between gap-3">
            <Label htmlFor={`backup-${key}`} className="text-sm text-fg">{JOURNAL_BACKUP_LABELS[key]}</Label>
            <Switch
              id={`backup-${key}`}
              checked={prefs.journals[key]}
              onCheckedChange={(on) => save({ journals: { ...prefs.journals, [key]: on } })}
            />
          </div>
        ))}
      </div>
      <div className="flex items-center justify-between gap-3 border-t border-border pt-4">
        <div>
          <Label htmlFor="backup-protect" className="text-sm text-fg">Password-protect the file</Label>
          <p className="mt-1 text-xs text-subtle">The password is asked for when a backup is made. It is not stored.</p>
        </div>
        <Switch id="backup-protect" checked={prefs.protect} onCheckedChange={(on) => save({ protect: on })} />
      </div>
      {prefs.protect ? (
        <div className="grid gap-2">
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder="Password" autoComplete="new-password" className="h-11 rounded-xl border border-border bg-bg px-3 text-sm" />
          <input type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} placeholder="Confirm password" autoComplete="new-password" className="h-11 rounded-xl border border-border bg-bg px-3 text-sm" />
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                if (password.length < 8 || password !== confirm) {
                  toast("Use at least 8 characters, entered the same way twice.");
                  return;
                }
                unlockBackupSession(accountId, password);
                toast("Unlocked for this session. Lock it when you are done.");
              }}
            >
              Unlock for this session
            </Button>
            <Button type="button" variant="ghost" disabled={!unlocked} onClick={() => { lockBackupSession(); toast("Backup password locked."); }}>
              Lock
            </Button>
          </div>
        </div>
      ) : null}
      <p className="text-sm text-subtle">
        {journalDownloadCopy(slice.journals)}
        {journalDrift ? " Unsaved journal switches are not downloaded until backup settings are committed. Nothing is written while they differ." : ""}
      </p>
      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => void download()}>Download backup</Button>
        <Button type="button" variant="secondary" disabled={busy || !prefs.folderName} onClick={() => void writeFolder()}>Save to folder</Button>
        <Button type="button" variant="secondary" disabled={!driveConfigured()} onClick={() => void connect()}>Connect Google Drive</Button>
        <Button type="button" variant="secondary" disabled={busy || !driveConfigured()} onClick={() => void upload()}>Upload to Drive</Button>
        <label className="inline-flex h-11 cursor-pointer items-center rounded-xl border border-border px-4 text-sm">
          Restore from file
          <input
            type="file"
            accept=".zip,application/zip"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = "";
              if (!file) return;
              void file.arrayBuffer().then((buffer) => reviewBytes(new Uint8Array(buffer), file.name)).catch((error) => {
                toast(error instanceof Error ? error.message : "Could not read that backup.");
              });
            }}
          />
        </label>
      </div>
      {driveConfigured() ? (
        <div className="grid gap-2">
          {driveFiles.map((file) => (
            <button
              key={file.id}
              type="button"
              className="text-left text-sm underline"
              onClick={() => {
                void driveBackupBytes(accountId, file.id)
                  .then((bytes) => reviewBytes(bytes, file.name))
                  .catch((error) => toast(error instanceof Error ? error.message : "Could not download that backup."));
              }}
            >
              {file.name}
            </button>
          ))}
        </div>
      ) : (
        <p className="text-xs text-subtle">
          Google Drive upload is not configured. It needs a Google OAuth web client limited to {`https://www.googleapis.com/auth/drive.file`}, provided as {`VITE_GOOGLE_DRIVE_CLIENT_ID`}. Signing in does not grant Drive access. Downloads and folder saves still work.
        </p>
      )}
      {driveConfigured() ? (
        <Button type="button" variant="ghost" onClick={() => { disconnectDrive(accountId); setDriveFiles([]); toast("Google Drive disconnected. Existing files were left in place."); }}>
          Disconnect Google Drive
        </Button>
      ) : null}
      <p className="text-xs text-subtle">
        {prefs.status ? `${prefs.status}. ` : ""}
        {prefs.lastPreparedAt ? `Prepared ${new Date(prefs.lastPreparedAt).toLocaleString()}. ` : ""}
        {prefs.lastDownloadRequestedAt ? `Download requested ${new Date(prefs.lastDownloadRequestedAt).toLocaleString()}. ` : ""}
        {prefs.lastLocalWriteAt ? `Folder write ${new Date(prefs.lastLocalWriteAt).toLocaleString()}. ` : ""}
        {prefs.lastDriveUploadAt ? `Drive upload ${new Date(prefs.lastDriveUploadAt).toLocaleString()}. ` : ""}
      </p>
      <Dialog open={showRestore} onOpenChange={setShowRestore}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Review this backup</DialogTitle>
            <DialogDescription>
              {user?.primaryEmail || user?.displayName || "This account"}. {sourceName || "Backup"}.{" "}
              {createdAt ? `Created ${new Date(createdAt).toLocaleString()}.` : "Creation date was not recorded."}
              {legacy ? " Older backups merge and do not delete journals." : ""}
            </DialogDescription>
          </DialogHeader>
          {encrypted && !plans ? (
            <div className="grid gap-2">
              <Label htmlFor="restore-password">Password</Label>
              <input id="restore-password" type="password" value={restorePassword} onChange={(event) => { setRestorePassword(event.target.value); setPlans(null); setBinding(null); }} className="h-11 rounded-xl border border-border bg-bg px-3 text-sm" />
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  if (!rawBytes) return;
                  void reviewBytes(rawBytes, sourceName, restorePassword).catch((error) => {
                    toast(error instanceof Error ? error.message : "That password did not open the backup.");
                  });
                }}
              >
                Open backup
              </Button>
            </div>
          ) : null}
          {plans ? (
            <div className="grid gap-3 text-sm">
              <p className="text-subtle">Included: {scopeText.included.join(", ") || "none"}. Left untouched: {scopeText.excluded.join(", ") || "none"}.</p>
              {categories.map((key) => {
                const plan = plans[key];
                if (!plan || plan.mode === "preserve") return null;
                return (
                  <div key={key} className="rounded-xl border border-border p-3">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-fg">{CATEGORY_LABEL[key]}</p>
                      <label className="flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={selected.includes(key)}
                          onChange={(event) => {
                            const next = event.target.checked ? [...selected, key] : selected.filter((item) => item !== key);
                            const nextReplace = replace.filter((item) => next.includes(item));
                            setSelected(next);
                            setReplace(nextReplace);
                            refreshPlan(next, nextReplace, choices);
                          }}
                        />
                        Restore
                      </label>
                    </div>
                    <p className="mt-1 text-xs text-subtle">
                      {plan.added.length} added, {plan.conflicts.length} conflicts, {plan.removed.length} would be removed by replacement.
                    </p>
                    {plan.conflicts.map((conflict) => (
                      <label key={conflict.id} className="mt-2 grid gap-1 text-xs">
                        {conflict.id}
                        <select
                          className="h-10 rounded-lg border border-border bg-bg px-2"
                          value={choices[key]?.[conflict.id] ?? ""}
                          onChange={(event) => {
                            const next = { ...choices, [key]: { ...choices[key], [conflict.id]: event.target.value as ConflictChoice } };
                            setChoices(next);
                            refreshPlan(selected, replace, next);
                          }}
                        >
                          <option value="">Choose</option>
                          <option value="local">Keep this device</option>
                          <option value="incoming">Use the backup</option>
                          <option value="both">Keep both</option>
                        </select>
                      </label>
                    ))}
                    {legacy ? null : (
                      <label className="mt-2 flex items-center gap-2 text-xs">
                        <input
                          type="checkbox"
                          checked={replace.includes(key)}
                          onChange={(event) => {
                            const nextReplace = event.target.checked ? [...replace, key] : replace.filter((item) => item !== key);
                            setReplace(nextReplace);
                            setReplaceArmed(false);
                            refreshPlan(selected, nextReplace, choices);
                          }}
                        />
                        Replace this journal
                      </label>
                    )}
                    {replace.includes(key) && plan.removed.length ? (
                      <p className="mt-1 text-xs text-subtle">Would remove: {plan.removed.join(", ")}</p>
                    ) : null}
                  </div>
                );
              })}
              {replace.length ? (
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={replaceArmed} onChange={(event) => setReplaceArmed(event.target.checked)} />
                  I understand replacement removes the entries listed above.
                </label>
              ) : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setShowRestore(false)}>Cancel</Button>
            <Button type="button" disabled={!plans || busy} onClick={commit}>Merge journals</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
