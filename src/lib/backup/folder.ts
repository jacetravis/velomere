export type WritableFile = {
  write: (data: Blob) => Promise<void>;
  close: () => Promise<void>;
};

export type FolderSaved = { size: number; arrayBuffer?: () => Promise<ArrayBuffer> };

export type FolderFile = {
  createWritable: () => Promise<WritableFile>;
  getFile: () => Promise<FolderSaved>;
};

export type BackupFolder = {
  name: string;
  queryPermission?: (options: { mode: "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (options: { mode: "readwrite" }) => Promise<PermissionState>;
  getFileHandle: (name: string, options: { create: boolean }) => Promise<FolderFile>;
};

const DB_NAME = "solace-backup-folders";
const STORE = "handles";

function openDb() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Could not open backup storage."));
  });
}

export async function rememberFolder(accountId: string, handle: BackupFolder) {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(handle, accountId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not remember that folder."));
  });
  db.close();
}

export async function readFolder(accountId: string): Promise<BackupFolder | null> {
  if (typeof indexedDB === "undefined") return null;
  const db = await openDb();
  const handle = await new Promise<BackupFolder | null>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const request = tx.objectStore(STORE).get(accountId);
    request.onsuccess = () => resolve((request.result as BackupFolder | undefined) ?? null);
    request.onerror = () => reject(request.error ?? new Error("Could not read the backup folder."));
  });
  db.close();
  return handle;
}

export async function forgetFolder(accountId: string) {
  if (typeof indexedDB === "undefined") return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).delete(accountId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Could not forget that folder."));
  });
  db.close();
}

export function backupFileName(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
  const suffix = Math.random().toString(36).slice(2, 6);
  return `solace-journal-${stamp}-${suffix}.zip`;
}

export async function readBackupFile(folder: BackupFolder, name: string): Promise<Uint8Array | null> {
  if (!name.endsWith(".zip") || name.includes("/") || name.includes("\\")) return null;
  const handle = await folder.getFileHandle(name, { create: false });
  const saved = await handle.getFile();
  if (typeof saved.arrayBuffer !== "function") return null;
  return new Uint8Array(await saved.arrayBuffer());
}

export async function writeBackupFile(folder: BackupFolder, name: string, bytes: Uint8Array) {
  if (!name.endsWith(".zip") || name.includes("/") || name.includes("\\")) throw new Error("Unsafe backup name.");
  const handle = await folder.getFileHandle(name, { create: true });
  const writable = await handle.createWritable();
  await writable.write(new Blob([exactBytes(bytes)], { type: "application/zip" }));
  await writable.close();
  const saved = await handle.getFile();
  if (saved.size !== bytes.byteLength) throw new Error("The folder write did not finish.");
}

function exactBytes(bytes: Uint8Array) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}
