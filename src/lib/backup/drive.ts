export const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
export const DRIVE_CLIENT_ENV = "VITE_GOOGLE_DRIVE_CLIENT_ID";

const FOLDER_MIME = "application/vnd.google-apps.folder";
const FOLDER_NAME = "Threshold of Solace backups";

type MemoryToken = { accountId: string; token: string; expires: number };
let memoryToken: MemoryToken | null = null;
let connectSerial = 0;

export function driveConfigured() {
  const clientId = import.meta.env.VITE_GOOGLE_DRIVE_CLIENT_ID;
  return typeof clientId === "string" && clientId.trim().length > 0;
}

export function disconnectDrive(accountId?: string) {
  connectSerial += 1;
  if (!accountId || memoryToken?.accountId === accountId) memoryToken = null;
}

export function driveToken(accountId: string) {
  if (!memoryToken || memoryToken.accountId !== accountId || Date.now() >= memoryToken.expires) {
    if (memoryToken?.accountId === accountId) memoryToken = null;
    return "";
  }
  return memoryToken.token;
}

type TokenResponse = { access_token?: string; error?: string; expires_in?: number };

type GoogleTokenClient = {
  requestAccessToken: (options?: { prompt?: string }) => void;
};

function googleAccounts() {
  const host = window as Window & {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (response: TokenResponse) => void;
            error_callback?: () => void;
          }) => GoogleTokenClient;
        };
      };
    };
  };
  return host.google?.accounts?.oauth2 ?? null;
}

function loadGis() {
  if (googleAccounts()) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>("script[data-solace-gis]");
    if (existing) {
      existing.addEventListener("load", () => resolve(), { once: true });
      existing.addEventListener("error", () => reject(new Error("Google Drive sign-in did not load.")), { once: true });
      return;
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.dataset.solaceGis = "1";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Google Drive sign-in did not load."));
    document.head.appendChild(script);
  });
}

export function connectDrive(accountId: string) {
  const clientId = import.meta.env.VITE_GOOGLE_DRIVE_CLIENT_ID;
  if (typeof clientId !== "string" || !clientId.trim()) {
    return Promise.reject(new Error("Google Drive is not configured."));
  }
  const serial = ++connectSerial;
  return loadGis().then(
    () =>
      new Promise<void>((resolve, reject) => {
        const oauth = googleAccounts();
        if (!oauth) {
          reject(new Error("Google Drive sign-in did not load."));
          return;
        }
        const client = oauth.initTokenClient({
          client_id: clientId,
          scope: DRIVE_FILE_SCOPE,
          callback: (response) => {
            if (serial !== connectSerial) {
              reject(new Error("Google Drive authorization is no longer for this account."));
              return;
            }
            if (!response.access_token) {
              reject(new Error(response.error || "Google Drive was not authorized."));
              return;
            }
            memoryToken = {
              accountId,
              token: response.access_token,
              expires: Date.now() + Math.max(60, response.expires_in ?? 3600) * 1000,
            };
            resolve();
          },
          error_callback: () => reject(new Error("Google Drive authorization was cancelled.")),
        });
        client.requestAccessToken({ prompt: "consent" });
      }),
  );
}

export type DriveFile = { id: string; name: string; modifiedTime?: string; size?: string };

export type BackupKind = "settings" | "journal" | "library" | "unknown";

export function classifyBackupName(name: string): BackupKind {
  const lower = name.toLowerCase();
  if (lower.includes("settings")) return "settings";
  if (lower.includes("library") || lower.includes("archive") || lower.includes("velomere-full")) return "library";
  if (lower.includes("journal")) return "journal";
  return "unknown";
}

async function driveFetch(token: string, url: string, init: RequestInit, fetchImpl: typeof fetch) {
  const response = await fetchImpl(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
  });
  if (response.status === 401) throw new Error("Google Drive authorization expired.");
  if (response.status === 403) throw new Error("Google Drive refused this backup. Check the quota and the granted access.");
  if (!response.ok) throw new Error("Google Drive did not accept the backup.");
  return response;
}

export async function createDriveFolder(token: string, fetchImpl: typeof fetch = fetch) {
  const response = await driveFetch(
    token,
    "https://www.googleapis.com/drive/v3/files",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: FOLDER_NAME, mimeType: FOLDER_MIME }),
    },
    fetchImpl,
  );
  const body = (await response.json()) as { id?: string };
  if (!body.id) throw new Error("Google Drive did not return a folder.");
  return body.id;
}

export async function uploadDriveBytes({
  token,
  folderId,
  name,
  bytes,
  fetchImpl = fetch,
}: {
  token: string;
  folderId: string;
  name: string;
  bytes: Uint8Array;
  fetchImpl?: typeof fetch;
}) {
  const boundary = `solace-${crypto.randomUUID()}`;
  const meta = JSON.stringify({ name, parents: [folderId], mimeType: "application/zip" });
  const head = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/zip\r\n\r\n`;
  const tail = `\r\n--${boundary}--`;
  const payload = new Blob([head, new Blob([exactBytes(bytes)]), tail]);
  const response = await driveFetch(
    token,
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name",
    { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body: payload },
    fetchImpl,
  );
  const body = (await response.json()) as { id?: string; name?: string };
  if (!body.id) throw new Error("Google Drive did not confirm the upload.");
  return { id: body.id, name: body.name || name };
}

export async function listAppBackupFolders(token: string, fetchImpl: typeof fetch = fetch) {
  const query = encodeURIComponent(`mimeType = '${FOLDER_MIME}' and name = '${FOLDER_NAME.replace(/'/g, "\\'")}' and trashed = false`);
  const response = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,modifiedTime)&pageSize=20`,
    { method: "GET" },
    fetchImpl,
  );
  const body = (await response.json()) as { files?: DriveFile[] };
  return Array.isArray(body.files) ? body.files.filter((file) => file.id && file.name) : [];
}

export async function listDriveBackups(token: string, folderId: string, fetchImpl: typeof fetch = fetch) {
  const query = encodeURIComponent(`'${folderId.replace(/'/g, "\\'")}' in parents and trashed = false`);
  const response = await driveFetch(
    token,
    `https://www.googleapis.com/drive/v3/files?q=${query}&fields=files(id,name,modifiedTime,size)&pageSize=40`,
    { method: "GET" },
    fetchImpl,
  );
  const body = (await response.json()) as { files?: DriveFile[] };
  return Array.isArray(body.files) ? body.files.filter((file) => file.id && file.name.endsWith(".zip")) : [];
}

export async function downloadDriveFile(token: string, fileId: string, fetchImpl: typeof fetch = fetch) {
  const response = await driveFetch(token, `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`, { method: "GET" }, fetchImpl);
  return new Uint8Array(await response.arrayBuffer());
}

function exactBytes(bytes: Uint8Array) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}
