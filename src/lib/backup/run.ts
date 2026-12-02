import { archiveIsEncrypted, encryptArchive, sessionPassword } from "@/lib/backup/crypto";
import { connectDrive, createDriveFolder, disconnectDrive, downloadDriveFile, driveConfigured, driveToken, listDriveBackups, uploadDriveBytes } from "@/lib/backup/drive";
import { backupFileName, readFolder, writeBackupFile } from "@/lib/backup/folder";
import { backupPrefs, rememberBackupPrefs, type BackupPrefs } from "@/lib/backup/prefs";
import { libraryReadyFor } from "@/lib/journal/ready";
import { buildJournalSnapshot, journalRevision, scopeFromToggles } from "@/lib/journal/snapshot";

let running = false;
let jobSerial = 0;
let activeJob: BackupJob | null = null;

export type BackupJob = {
  accountId: string;
  token: number;
  prefs: BackupPrefs;
};

export function backupBusy() {
  return running;
}

export function cancelBackup(accountId?: string) {
  if (!accountId || activeJob?.accountId === accountId) {
    jobSerial += 1;
    activeJob = null;
  }
}

export function startBackupJob(accountId: string, prefs: BackupPrefs): BackupJob {
  if (!libraryReadyFor(accountId)) throw new Error("The journal is still loading for this account.");
  const job: BackupJob = {
    accountId,
    token: ++jobSerial,
    prefs: { ...prefs, journals: { ...prefs.journals } },
  };
  activeJob = job;
  return job;
}

function assertJob(job: BackupJob) {
  if (!activeJob || activeJob.token !== job.token || activeJob.accountId !== job.accountId || !libraryReadyFor(job.accountId)) {
    throw new Error("This backup was cancelled because the account changed.");
  }
}

async function protectBytes(accountId: string, bytes: Uint8Array, prefs: BackupPrefs) {
  if (!prefs.protect) return bytes;
  const password = sessionPassword(accountId);
  if (!password) {
    rememberBackupPrefs(accountId, { status: "Waiting for unlock" });
    throw new Error("Waiting for unlock. Automatic backups stay protected and are not saved without the password.");
  }
  return encryptArchive(bytes, password);
}

export async function prepareJournalBytes(job: BackupJob, password?: string) {
  assertJob(job);
  const prefs = job.prefs;
  const scope = scopeFromToggles(prefs.journals);
  if (Object.values(scope).every((value) => value === "excluded")) throw new Error("Choose at least one journal to back up.");
  const secret = password || sessionPassword(job.accountId);
  if (prefs.protect && !secret) throw new Error("Enter the backup password. It is not saved on this device.");
  const snapshot = buildJournalSnapshot(scope, new Date(), job.accountId);
  assertJob(job);
  const bytes = prefs.protect ? await encryptArchive(snapshot.bytes, secret) : snapshot.bytes;
  assertJob(job);
  if (prefs.protect && !(await archiveIsEncrypted(bytes))) throw new Error("The backup was not encrypted.");
  rememberBackupPrefs(job.accountId, { lastPreparedAt: snapshot.createdAt, status: "Backup prepared" });
  return { bytes, createdAt: snapshot.createdAt, encrypted: prefs.protect };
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
  const verified = await archiveIsEncrypted(prepared.bytes);
  if (prepared.encrypted !== verified) throw new Error("The saved backup did not match its protection.");
  rememberBackupPrefs(job.accountId, {
    lastLocalWriteAt: new Date().toISOString(),
    lastVerifiedAt: new Date().toISOString(),
    contentDigest: journalRevision(),
    status: `Saved ${name}`,
  });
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
  rememberBackupPrefs(job.accountId, {
    lastDriveUploadAt: new Date().toISOString(),
    lastVerifiedAt: new Date().toISOString(),
    contentDigest: journalRevision(),
    driveFolderId: folderId,
    status: `Uploaded ${uploaded.name}`,
  });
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
  if (!libraryReadyFor(accountId)) return;
  const prefs = backupPrefs(accountId);
  if (!prefs.auto || prefs.destination === "download") return;
  const last = prefs.destination === "folder" ? prefs.lastLocalWriteAt : prefs.lastDriveUploadAt;
  if (last && Date.now() - new Date(last).getTime() < prefs.cadenceMinutes * 60_000) return;
  if (typeof document !== "undefined" && document.hidden) return;
  const revision = journalRevision();
  if (prefs.onlyWhenChanged && prefs.contentDigest === revision && (prefs.lastLocalWriteAt || prefs.lastDriveUploadAt)) return;
  const job = startBackupJob(accountId, prefs);
  running = true;
  try {
    if (prefs.destination === "folder") await saveJournalToFolder(job);
    else if (prefs.destination === "drive") await uploadJournalToDrive(job);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Backup did not finish.";
    if (libraryReadyFor(accountId)) rememberBackupPrefs(accountId, { status: message });
    if (message.includes("authorization")) disconnectDrive(accountId);
  } finally {
    running = false;
  }
}

export async function ensureDrive(accountId: string) {
  if (!driveConfigured()) throw new Error("Google Drive is not configured.");
  if (!driveToken(accountId)) await connectDrive(accountId);
  return driveToken(accountId);
}
