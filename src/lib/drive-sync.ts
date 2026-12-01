import { strToU8, unzip, zipSync } from "fflate";
import { useJournal } from "@/lib/journal/store";

const PREFS_KEY = "solace-drive-prefs";
const SALT_BYTES = 16;
const IV_BYTES = 12;
const ITERATIONS = 100_000;

export type JournalBackupKey = "card" | "dream" | "ritual" | "solace";

export type DrivePrefs = {
  enabled: boolean;
  folderId: string;
  folderName: string;
  journals: Record<JournalBackupKey, boolean>;
  passwordSet: boolean;
  lastSync: string | null;
};

export type BackupPreview = {
  updatedAt: string | null;
  readings: number;
  dreams: number;
  rituals: number;
  conversations: number;
  decks: number;
  encrypted: boolean;
};

const DEFAULT_JOURNALS: Record<JournalBackupKey, boolean> = {
  card: true,
  dream: true,
  ritual: true,
  solace: true,
};

export const JOURNAL_BACKUP_LABELS: Record<JournalBackupKey, string> = {
  card: "Card journal",
  dream: "Dream journal",
  ritual: "Ritual journal",
  solace: "Solace journal",
};

function emptyPrefs(): DrivePrefs {
  return {
    enabled: false,
    folderId: "",
    folderName: "",
    journals: { ...DEFAULT_JOURNALS },
    passwordSet: false,
    lastSync: null,
  };
}

export function drivePrefs(): DrivePrefs {
  if (typeof window === "undefined") return emptyPrefs();
  const raw = window.localStorage.getItem(PREFS_KEY);
  if (!raw) return emptyPrefs();
  try {
    const parsed = JSON.parse(raw) as Partial<DrivePrefs>;
    return {
      enabled: parsed.enabled === true,
      folderId: typeof parsed.folderId === "string" ? parsed.folderId : "",
      folderName: typeof parsed.folderName === "string" ? parsed.folderName : "",
      journals: {
        card: parsed.journals?.card !== false,
        dream: parsed.journals?.dream !== false,
        ritual: parsed.journals?.ritual !== false,
        solace: parsed.journals?.solace !== false,
      },
      passwordSet: parsed.passwordSet === true,
      lastSync: typeof parsed.lastSync === "string" ? parsed.lastSync : null,
    };
  } catch {
    return emptyPrefs();
  }
}

export function rememberDrivePrefs(patch: Partial<DrivePrefs>) {
  const next = { ...drivePrefs(), ...patch };
  if (patch.journals) next.journals = { ...drivePrefs().journals, ...patch.journals };
  window.localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  return next;
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

async function deriveKey(password: string, salt: Uint8Array) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt.buffer as ArrayBuffer, iterations: ITERATIONS, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptArchive(data: Uint8Array, password: string): Promise<Uint8Array> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveKey(password, salt);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv.buffer as ArrayBuffer }, key, data.buffer as ArrayBuffer));
  const header = strToU8(
    JSON.stringify({
      kind: "solace-encrypted",
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
    }),
  );
  return zipSync({
    "encrypted.json": header,
    "payload.bin": sealed,
  });
}

export async function decryptArchive(data: Uint8Array, password: string): Promise<Uint8Array> {
  const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(data, (error, result) => {
      if (error || !result) reject(error ?? new Error("Could not read the backup."));
      else resolve(result);
    });
  });
  const headerText = new TextDecoder().decode(files["encrypted.json"] ?? new Uint8Array());
  const payload = files["payload.bin"];
  if (!headerText || !payload) throw new Error("That file is not a protected backup.");
  const header = JSON.parse(headerText) as { kind?: string; salt?: string; iv?: string };
  if (header.kind !== "solace-encrypted" || !header.salt || !header.iv) {
    throw new Error("That file is not a protected backup.");
  }
  const key = await deriveKey(password, base64ToBytes(header.salt));
  try {
    const opened = await crypto.subtle.decrypt({ name: "AES-GCM", iv: base64ToBytes(header.iv).buffer as ArrayBuffer }, key, payload.buffer as ArrayBuffer);
    return new Uint8Array(opened);
  } catch {
    throw new Error("That password did not open the backup.");
  }
}

export function isEncrypted(data: Uint8Array) {
  if (data.length < 4) return false;
  const head = new TextDecoder().decode(data.subarray(0, Math.min(data.length, 512)));
  return head.includes("encrypted.json") || head.includes("solace-encrypted");
}

export async function previewArchive(data: Uint8Array, password?: string): Promise<BackupPreview> {
  let plain = data;
  let encrypted = false;
  if (isEncrypted(data)) {
    if (!password) throw new Error("This backup is protected. Enter the password.");
    plain = await decryptArchive(data, password);
    encrypted = true;
  }
  const files = await new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(plain, (error, result) => {
      if (error || !result) reject(error ?? new Error("Could not read the backup."));
      else resolve(result);
    });
  });
  const libraryText = new TextDecoder().decode(files["library.json"] ?? new Uint8Array());
  const manifestText = new TextDecoder().decode(files["manifest.json"] ?? new Uint8Array());
  if (!libraryText) throw new Error("That file is not a backup of this table.");
  const library = JSON.parse(libraryText) as {
    readings?: unknown[];
    dreams?: unknown[];
    rituals?: unknown[];
    conversations?: unknown[];
  };
  const manifest = manifestText ? (JSON.parse(manifestText) as { createdAt?: string; decks?: unknown[] }) : {};
  const newest = newestStamp(library);
  return {
    updatedAt: newest ?? manifest.createdAt ?? null,
    readings: Array.isArray(library.readings) ? library.readings.length : 0,
    dreams: Array.isArray(library.dreams) ? library.dreams.length : 0,
    rituals: Array.isArray(library.rituals) ? library.rituals.length : 0,
    conversations: Array.isArray(library.conversations) ? library.conversations.length : 0,
    decks: Array.isArray(manifest.decks) ? manifest.decks.length : 0,
    encrypted,
  };
}

function newestStamp(library: { readings?: unknown[]; dreams?: unknown[]; rituals?: unknown[]; conversations?: unknown[] }) {
  const stamps: string[] = [];
  const collect = (items: unknown[] | undefined, key: string) => {
    if (!Array.isArray(items)) return;
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const value = (item as Record<string, unknown>)[key];
      if (typeof value === "string") stamps.push(value);
    }
  };
  collect(library.readings, "updatedAt");
  collect(library.dreams, "updatedAt");
  collect(library.rituals, "updatedAt");
  collect(library.conversations, "updatedAt");
  stamps.sort();
  return stamps.at(-1) ?? null;
}

export function currentCounts() {
  const state = useJournal.getState();
  return {
    readings: state.readings?.length ?? 0,
    dreams: state.dreams?.length ?? 0,
    rituals: state.rituals?.length ?? 0,
    conversations: state.conversations?.length ?? 0,
  };
}

export function describeChanges(preview: BackupPreview) {
  const current = currentCounts();
  const lines: string[] = [];
  const pair = (label: string, next: number, now: number) => {
    if (next === now) return;
    lines.push(`${label}: ${now} now, ${next} in the backup`);
  };
  pair("Card journal", preview.readings, current.readings);
  pair("Dream journal", preview.dreams, current.dreams);
  pair("Ritual journal", preview.rituals, current.rituals);
  pair("Solace journal", preview.conversations, current.conversations);
  if (preview.decks) lines.push(`${preview.decks} deck${preview.decks === 1 ? "" : "s"} in the backup`);
  return lines.length ? lines : ["The backup matches the current counts."];
}

const PASSWORD_KEY = "solace-drive-password";

export function rememberPassword(password: string) {
  if (!password) {
    window.localStorage.removeItem(PASSWORD_KEY);
    rememberDrivePrefs({ passwordSet: false });
    return;
  }
  window.localStorage.setItem(PASSWORD_KEY, password);
  rememberDrivePrefs({ passwordSet: true });
}

export function storedPassword() {
  if (typeof window === "undefined") return "";
  return window.localStorage.getItem(PASSWORD_KEY) ?? "";
}

export function clearPassword() {
  window.localStorage.removeItem(PASSWORD_KEY);
  rememberDrivePrefs({ passwordSet: false });
}
