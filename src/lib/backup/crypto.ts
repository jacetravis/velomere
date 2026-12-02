import { strToU8, unzip, zipSync } from "fflate";

const LEGACY_PASSWORD_KEY = "solace-drive-password";
const V2_ITERATIONS = 600_000;
const V1_ITERATIONS = 100_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

export type UnlockState = { accountId: string; password: string; until: number };

let unlock: UnlockState | null = null;
const UNLOCK_MS = 15 * 60 * 1000;

type StorageLike = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  key?: (index: number) => string | null;
  length?: number;
};

function storage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  return window.localStorage;
}

export function forgetLegacyPassword() {
  const local = storage();
  if (!local) return;
  local.removeItem(LEGACY_PASSWORD_KEY);
  const keys: string[] = [];
  for (let index = 0; index < (local.length ?? 0); index += 1) {
    const key = local.key?.(index);
    if (key && (key === "solace-drive-prefs" || key.startsWith("solace-backup-prefs"))) keys.push(key);
  }
  for (const key of keys) {
    const raw = local.getItem(key);
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      if (!("passwordSet" in parsed) && !("password" in parsed)) continue;
      delete parsed.passwordSet;
      delete parsed.password;
      local.setItem(key, JSON.stringify(parsed));
    } catch {
      local.removeItem(key);
    }
  }
}

export function lockBackupSession() {
  unlock = null;
}

export function unlockBackupSession(accountId: string, password: string) {
  unlock = { accountId, password, until: Date.now() + UNLOCK_MS };
}

export function sessionPassword(accountId: string) {
  if (!unlock || unlock.accountId !== accountId || Date.now() > unlock.until) {
    unlock = null;
    return "";
  }
  return unlock.password;
}

function exactCopy(data: Uint8Array) {
  const copy = new Uint8Array(data.byteLength);
  copy.set(data);
  return copy;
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

async function deriveKey(password: string, salt: Uint8Array, iterations: number) {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: exactCopy(salt), iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function unzipEntries(data: Uint8Array) {
  return new Promise<Record<string, Uint8Array>>((resolve, reject) => {
    unzip(data, (error, result) => {
      if (error || !result) reject(error ?? new Error("Could not read the backup."));
      else resolve(result);
    });
  });
}

type Envelope = {
  version: 1 | 2;
  salt: Uint8Array;
  iv: Uint8Array;
  payload: Uint8Array;
  aad: Uint8Array | null;
};

function requireLength(bytes: Uint8Array, length: number, label: string) {
  if (bytes.byteLength !== length) throw new Error(`That backup's ${label} is not valid.`);
}

function readEnvelope(files: Record<string, Uint8Array>): Envelope {
  const headerBytes = files["encrypted.json"];
  const payload = files["payload.bin"];
  if (!headerBytes || !payload) throw new Error("That file is not a protected backup.");
  let header: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(headerBytes)) as Record<string, unknown>;
  } catch {
    throw new Error("That file is not a protected backup.");
  }
  if (header.kind !== "solace-encrypted") throw new Error("That file is not a protected backup.");
  if (typeof header.salt !== "string" || typeof header.iv !== "string") throw new Error("That file is not a protected backup.");
  const salt = base64ToBytes(header.salt);
  const iv = base64ToBytes(header.iv);
  requireLength(salt, SALT_BYTES, "salt");
  requireLength(iv, IV_BYTES, "nonce");
  const version = header.version == null ? 1 : header.version;
  if (version === 1) {
    return { version: 1, salt, iv, payload: exactCopy(payload), aad: null };
  }
  if (version !== 2) throw new Error("That backup uses an unsupported protection format.");
  if (header.algorithm !== "AES-GCM-256" || header.kdf !== "PBKDF2-SHA256" || header.iterations !== V2_ITERATIONS) {
    throw new Error("That backup uses an unsupported protection format.");
  }
  const aad = new TextEncoder().encode(
    JSON.stringify({
      algorithm: "AES-GCM-256",
      iterations: V2_ITERATIONS,
      iv: header.iv,
      kdf: "PBKDF2-SHA256",
      kind: "solace-encrypted",
      salt: header.salt,
      version: 2,
    }),
  );
  return { version: 2, salt, iv, payload: exactCopy(payload), aad };
}

export async function encryptArchive(data: Uint8Array, password: string): Promise<Uint8Array> {
  if (!password) throw new Error("A password is required to protect this backup.");
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const saltText = bytesToBase64(salt);
  const ivText = bytesToBase64(iv);
  const aad = new TextEncoder().encode(
    JSON.stringify({
      algorithm: "AES-GCM-256",
      iterations: V2_ITERATIONS,
      iv: ivText,
      kdf: "PBKDF2-SHA256",
      kind: "solace-encrypted",
      salt: saltText,
      version: 2,
    }),
  );
  const key = await deriveKey(password, salt, V2_ITERATIONS);
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: exactCopy(iv), additionalData: aad }, key, exactCopy(data)),
  );
  const header = strToU8(
    JSON.stringify({
      kind: "solace-encrypted",
      version: 2,
      algorithm: "AES-GCM-256",
      kdf: "PBKDF2-SHA256",
      iterations: V2_ITERATIONS,
      salt: saltText,
      iv: ivText,
    }),
  );
  return zipSync({ "encrypted.json": header, "payload.bin": sealed });
}

export async function decryptArchive(data: Uint8Array, password: string): Promise<Uint8Array> {
  if (!password) throw new Error("This backup is protected. Enter the password.");
  const files = await unzipEntries(data);
  const envelope = readEnvelope(files);
  const iterations = envelope.version === 1 ? V1_ITERATIONS : V2_ITERATIONS;
  const key = await deriveKey(password, envelope.salt, iterations);
  try {
    const opened = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: exactCopy(envelope.iv), ...(envelope.aad ? { additionalData: envelope.aad } : {}) },
      key,
      exactCopy(envelope.payload),
    );
    return new Uint8Array(opened);
  } catch {
    throw new Error("That password did not open the backup.");
  }
}

export async function archiveIsEncrypted(data: Uint8Array) {
  try {
    const files = await unzipEntries(data);
    return Boolean(files["encrypted.json"] && files["payload.bin"]);
  } catch {
    return false;
  }
}

export async function sha256(data: Uint8Array) {
  const digest = await crypto.subtle.digest("SHA-256", exactCopy(data));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
