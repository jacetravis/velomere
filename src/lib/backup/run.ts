import { archiveIsEncrypted, encryptArchive, sessionPassword } from "@/lib/backup/crypto";
import { classifyReadback, describeWrite, operationCancelled, type Readback } from "@/lib/backup/bytes";
import { connectDrive, createDriveFolder, disconnectDrive, downloadDriveFile, driveConfigured, driveToken, listDriveBackups, uploadDriveBytes } from "@/lib/backup/drive";
import { backupFileName, readBackupFile, readFolder, writeBackupFile } from "@/lib/backup/folder";
import { backupPrefs, rememberBackupPrefs, type BackupPrefs } from "@/lib/backup/prefs";
import { libraryReadyFor } from "@/lib/journal/ready";
import { backupContentDigest, buildJournalSnapshot, captureJournalLibrary, scopeFromToggles } from "@/lib/journal/snapshot";

let running = false;
let jobSerial = 0;
let accountGeneration = 0;
let boundAccount: string | null = null;

type LiveJob = { accountId: string; generation: number; aborted: boolean };
const liveJobs = new Map<number, LiveJob>();

export type BackupJob = {
  id: string;
  accountId: string;
  token: number;
  generation: number;
  prefs: BackupPrefs;
};

export type SettingsJob<T> = {
  id: string;
  accountId: string;
  token: number;
  generation: number;
  snapshot: T;
};

export function accountGenerationNow() {
  return accountGeneration;
}

export function boundAccountId() {
  return boundAccount;
}

export function noteAccount(accountId: string | null) {
  if (accountId === boundAccount) return accountGeneration;
  boundAccount = accountId;
  accountGeneration += 1;
  cancelBackup();
  return accountGeneration;
}

export function backupBusy() {
  return running;
}

export function cancelBackup(accountId?: string) {
  for (const [token, job] of liveJobs) {
    if (!accountId || job.accountId === accountId) {
      job.aborted = true;
      liveJobs.delete(token);
    }
  }
}

function openJob(accountId: string) {
  if (!accountId || boundAccount !== accountId) throw new Error("This was cancelled because the account changed.");
  const token = ++jobSerial;
  liveJobs.set(token, { accountId, generation: accountGeneration, aborted: false });
  return token;
}

function assertLive(accountId: string, token: number, generation: number) {
  const live = liveJobs.get(token);
  if (!live || live.aborted || live.accountId !== accountId || live.generation !== generation || boundAccount !== accountId || accountGeneration !== generation) {
    throw new Error("This was cancelled because the account changed.");
  }
}

export function finishJob(token: number) {
  liveJobs.delete(token);
}

export function startBackupJob(accountId: string, prefs: BackupPrefs): BackupJob {
  if (!libraryReadyFor(accountId)) throw new Error("The journal is still loading for this account.");
  const token = openJob(accountId);
  return {
    id: crypto.randomUUID(),
    accountId,
    token,
    generation: accountGeneration,
    prefs: { ...prefs, journals: { ...prefs.journals } },
  };
}

export function startSettingsJob<T>(accountId: string, snapshot: T): SettingsJob<T> {
  if (!libraryReadyFor(accountId)) throw new Error("This account is still loading.");
  const token = openJob(accountId);
  return { id: crypto.randomUUID(), accountId, token, generation: accountGeneration, snapshot };
}

export function assertSettingsJob(job: { accountId: string; token: number; generation: number }) {
  assertLive(job.accountId, job.token, job.generation);
}

function assertJob(job: BackupJob) {
  assertLive(job.accountId, job.token, job.generation);
  if (!libraryReadyFor(job.accountId)) throw new Error("This backup was cancelled because the account changed.");
}

export async function prepareJournalBytes(job: BackupJob, password?: string) {
  assertJob(job);
  const prefs = job.prefs;
  const scope = scopeFromToggles(prefs.journals);
  if (Object.values(scope).every((value) => value === "excluded")) throw new Error("Choose at least one journal to back up.");
  const secret = password || sessionPassword(job.accountId);
  if (prefs.protect && !secret) throw new Error("Enter the backup password. It is not saved on this device.");
  const snapshot = buildJournalSnapshot(scope, new Date(), job.accountId, prefs.protect);
  assertJob(job);
  const bytes = prefs.protect ? await encryptArchive(snapshot.bytes, secret) : snapshot.bytes;
  assertJob(job);
  if (prefs.protect && !(await archiveIsEncrypted(bytes))) throw new Error("The backup was not encrypted.");
  rememberBackupPrefs(job.accountId, { lastPreparedAt: snapshot.createdAt, status: "Backup prepared" });
  return { bytes, createdAt: snapshot.createdAt, encrypted: prefs.protect, contentDigest: snapshot.contentDigest };
}

export async function checkedReadBack(assertLive: () => void, prepared: Uint8Array, readBack: () => Promise<Uint8Array | null>): Promise<Readback> {
  try {
    const back = await readBack();
    assertLive();
    return classifyReadback(back, prepared);
  } catch (error) {
    if (operationCancelled(error)) throw error;
    return "unverified";
  }
}

export async function continueInspection<S, T>(job: SettingsJob<S>, read: () => Promise<Uint8Array>, decode: (bytes: Uint8Array, job: SettingsJob<S>) => Promise<T>): Promise<T> {
  const bytes = await read();
  assertSettingsJob(job);
  const value = await decode(bytes, job);
  assertSettingsJob(job);
  return value;
}

export async function commitWhenFresh<S extends { journalRevision: string }, T>(job: SettingsJob<S>, read: () => Promise<T>, currentRevision: () => string, apply: (value: T) => void) {
  assertSettingsJob(job);
  const value = await read();
  assertSettingsJob(job);
  if (currentRevision() !== job.snapshot.journalRevision) throw new Error("Journals changed after this preview. Open the file again.");
  assertSettingsJob(job);
  apply(value);
}

export function outcomePatch(input: { name: string; digest: string; outcome: Readback; verb: "Saved" | "Uploaded"; whenKey: "lastLocalWriteAt" | "lastDriveUploadAt"; at: string; driveFolderId?: string }) {
  const described = describeWrite({ name: input.name, outcome: input.outcome, at: input.at, verb: input.verb });
  if (input.outcome === "mismatch") {
    return {
      patch: {
        lastVerifiedAt: null,
        contentDigest: "",
        status: described.status,
        ...(input.driveFolderId ? { driveFolderId: input.driveFolderId } : null),
      },
      failed: true,
    };
  }
  return {
    patch: {
      [input.whenKey]: input.at,
      lastVerifiedAt: described.lastVerifiedAt,
      contentDigest: input.digest,
      status: described.status,
      ...(input.driveFolderId ? { driveFolderId: input.driveFolderId } : null),
    },
    failed: false,
  };
}

function rememberOutcome(job: BackupJob, input: { name: string; digest: string; outcome: Readback; verb: "Saved" | "Uploaded"; whenKey: "lastLocalWriteAt" | "lastDriveUploadAt"; driveFolderId?: string }) {
  assertJob(job);
  const decided = outcomePatch({ ...input, at: new Date().toISOString() });
  rememberBackupPrefs(job.accountId, decided.patch);
  if (decided.failed) throw new Error(decided.patch.status);
}

export async function saveJournalToFolder(job: BackupJob, password?: string) {
  assertJob(job);
  const folder = await readFolder(job.accountId);
  assertJob(job);
  if (!folder) throw new Error("Choose a folder first.");
  const permission = await folder.queryPermission?.({ mode: "readwrite" });
  assertJob(job);
  if (permission && permission !== "granted") throw new Error("Folder permission was not granted.");
  const prepared = await prepareJournalBytes(job, password);
  const name = backupFileName();
  await writeBackupFile(folder, name, prepared.bytes);
  assertJob(job);
  const outcome = await checkedReadBack(
    () => assertJob(job),
    prepared.bytes,
    async () => readBackupFile(folder, name),
  );
  if (prepared.encrypted && !(await archiveIsEncrypted(prepared.bytes))) throw new Error("The backup was not encrypted.");
  assertJob(job);
  rememberOutcome(job, { name, digest: prepared.contentDigest, outcome, verb: "Saved", whenKey: "lastLocalWriteAt" });
  return name;
}

export async function uploadJournalToDrive(job: BackupJob, password?: string) {
  assertJob(job);
  if (!driveConfigured()) throw new Error("Google Drive is not configured.");
  const token = driveToken(job.accountId);
  if (!token) throw new Error("Connect Google Drive before uploading.");
  let folderId = job.prefs.driveFolderId;
  if (!folderId) {
    folderId = await createDriveFolder(token);
    assertJob(job);
    rememberBackupPrefs(job.accountId, { driveFolderId: folderId });
  }
  const prepared = await prepareJournalBytes(job, password);
  const uploaded = await uploadDriveBytes({ token, folderId, name: backupFileName(), bytes: prepared.bytes });
  assertJob(job);
  const outcome = await checkedReadBack(
    () => assertJob(job),
    prepared.bytes,
    () => downloadDriveFile(token, uploaded.id),
  );
  assertJob(job);
  rememberOutcome(job, { name: uploaded.name, digest: prepared.contentDigest, outcome, verb: "Uploaded", whenKey: "lastDriveUploadAt", driveFolderId: folderId });
  return uploaded;
}

export async function driveBackupChoices(accountId: string) {
  const token = driveToken(accountId);
  const folderId = backupPrefs(accountId).driveFolderId;
  if (!token || !folderId) return [];
  return listDriveBackups(token, folderId);
}

export async function driveBackupBytes(accountId: string, fileId: string) {
  const token = driveToken(accountId);
  if (!token) throw new Error("Connect Google Drive before restoring.");
  return downloadDriveFile(token, fileId);
}

export async function runAutomaticBackup(accountId: string) {
  if (running) return;
  if (!libraryReadyFor(accountId) || boundAccount !== accountId) return;
  const prefs = backupPrefs(accountId);
  if (!prefs.auto || prefs.destination === "download") return;
  const last = prefs.destination === "folder" ? prefs.lastLocalWriteAt : prefs.lastDriveUploadAt;
  const broken = prefs.status.includes("does not match");
  if (!broken && last && Date.now() - new Date(last).getTime() < prefs.cadenceMinutes * 60_000) return;
  if (typeof document !== "undefined" && document.hidden) return;
  const scope = scopeFromToggles(prefs.journals);
  let digest = prefs.contentDigest;
  try {
    digest = backupContentDigest(scope, captureJournalLibrary(scope, accountId), prefs.protect);
  } catch {
    return;
  }
  if (!broken && prefs.onlyWhenChanged && prefs.contentDigest === digest && (prefs.lastLocalWriteAt || prefs.lastDriveUploadAt)) return;
  const job = startBackupJob(accountId, prefs);
  running = true;
  try {
    if (prefs.destination === "folder") await saveJournalToFolder(job);
    else if (prefs.destination === "drive") await uploadJournalToDrive(job);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Backup did not finish.";
    if (libraryReadyFor(accountId) && boundAccount === accountId) rememberBackupPrefs(accountId, { status: message });
    if (message.includes("authorization")) disconnectDrive(accountId);
  } finally {
    finishJob(job.token);
    running = false;
  }
}

export async function ensureDrive(accountId: string) {
  if (!driveConfigured()) throw new Error("Google Drive is not configured.");
  if (boundAccount !== accountId) throw new Error("This was cancelled because the account changed.");
  if (!driveToken(accountId)) await connectDrive(accountId);
  if (boundAccount !== accountId) throw new Error("This was cancelled because the account changed.");
  return driveToken(accountId);
}
