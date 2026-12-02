import assert from "node:assert/strict";
import test from "node:test";
import { strToU8, zipSync } from "fflate";
import { decryptArchive, encryptArchive, forgetLegacyPassword } from "./crypto.ts";

test("a protected backup round-trips and a wrong password fails", async () => {
  const secret = new TextEncoder().encode("journals stay here");
  const sealed = await encryptArchive(secret, "correct horse");
  const opened = await decryptArchive(sealed, "correct horse");
  assert.equal(new TextDecoder().decode(opened), "journals stay here");
  await assert.rejects(() => decryptArchive(sealed, "wrong horse"), /password/);
});

test("a changed protected payload is rejected", async () => {
  const sealed = await encryptArchive(new TextEncoder().encode("safe"), "correct horse");
  const damaged = new Uint8Array(sealed);
  damaged[damaged.length - 20] ^= 0xff;
  await assert.rejects(() => decryptArchive(damaged, "correct horse"));
});

test("an older protected archive still opens with its original password", async () => {
  const password = "legacy-password";
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations: 100_000, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const payload = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode("older backup")));
  const header = strToU8(JSON.stringify({ kind: "solace-encrypted", salt: btoa(String.fromCharCode(...salt)), iv: btoa(String.fromCharCode(...iv)) }));
  const packed = zipSync({ "encrypted.json": header, "payload.bin": payload });
  const opened = await decryptArchive(packed, password);
  assert.equal(new TextDecoder().decode(opened), "older backup");
});

test("a stored backup password is removed and not read back", () => {
  const store = new Map<string, string>([["solace-drive-password", "secret"], ["solace-drive-prefs", JSON.stringify({ passwordSet: true, enabled: true })]]);
  const keys = [...store.keys()];
  Object.assign(globalThis, {
    window: {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
        key: (index: number) => keys[index] ?? null,
        length: keys.length,
      },
    },
  });
  forgetLegacyPassword();
  assert.equal(store.has("solace-drive-password"), false);
  assert.equal(JSON.parse(store.get("solace-drive-prefs") ?? "{}").passwordSet, undefined);
  delete (globalThis as { window?: unknown }).window;
});
