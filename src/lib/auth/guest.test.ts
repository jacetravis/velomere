import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  GUEST_DEVICE_KEY,
  GUEST_RESUME_KEY,
  allowNewGuest,
  assertGuestUser,
  clearGuestResume,
  decideGuestAiCharge,
  ensureDeviceKey,
  guestEmail,
  guestIdentityFromDeviceKey,
  guestResumeWanted,
  isGuestEmail,
  markGuestResume,
  type GuestStorage,
} from "./guest.ts";
import { adoptDeviceOwner, deviceVaultName } from "./guest-vault.ts";

const HASH = "ab".repeat(32);

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function memory(seed: Record<string, string> = {}): GuestStorage & { getItem: (key: string) => string | null } {
  const data = { ...seed };
  return {
    getItem: (key) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key]! : null),
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
  };
}

function source(relative: string): string {
  return readFileSync(new URL(relative, import.meta.url), "utf8");
}

test("guest email shape rejects dev, empty, google, and guest_ ids", () => {
  const email = guestEmail(HASH);
  assert.equal(email, `guest.${HASH}@guests.threshold.invalid`);
  assert.equal(isGuestEmail(email), true);
  assert.equal(isGuestEmail(email.toUpperCase()), true);
  assert.equal(isGuestEmail("dev@example.com"), false);
  assert.equal(isGuestEmail(""), false);
  assert.equal(isGuestEmail(null), false);
  assert.equal(isGuestEmail(undefined), false);
  assert.equal(isGuestEmail("reader@gmail.com"), false);
  assert.equal(isGuestEmail("reader@googlemail.com"), false);
  assert.equal(isGuestEmail(`guest_${HASH}`), false);
  assert.equal(isGuestEmail(`guest_${HASH}@guests.threshold.invalid`), false);
});

test("assertGuestUser refuses the shared dev user and a non-guest email", () => {
  const email = guestEmail(HASH);
  assert.throws(() => assertGuestUser({ id: "dev-user", email }), /shared development account/);
  assert.throws(() => assertGuestUser({ id: "user-1", email: "reader@gmail.com" }), /refused/);
  assert.doesNotThrow(() => assertGuestUser({ id: "user-1", email }));
});

test("guestIdentityFromDeviceKey is stable for a sha256 digest and rejects short keys", () => {
  const key = HASH;
  const first = guestIdentityFromDeviceKey(key, sha256);
  const second = guestIdentityFromDeviceKey(key, sha256);
  assert.ok(first);
  assert.deepEqual(second, first);
  assert.equal(first.deviceHash, sha256(key));
  assert.equal(first.email, guestEmail(first.deviceHash));
  assert.equal(isGuestEmail(first.email), true);
  assert.equal(guestIdentityFromDeviceKey("abc", sha256), null);
  assert.equal(guestIdentityFromDeviceKey("a".repeat(63), sha256), null);
  assert.equal(guestIdentityFromDeviceKey("zz".repeat(32), sha256), null);
});

test("allowNewGuest is true below the hourly cap and false at the cap", () => {
  assert.equal(allowNewGuest(19), true);
  assert.equal(allowNewGuest(20), false);
});

test("decideGuestAiCharge skips accounts, refuses a guest without a profile, and caps the day", () => {
  const email = guestEmail(HASH);
  assert.equal(decideGuestAiCharge({ userId: "user-1", email: "reader@gmail.com", hasProfile: true, callsToday: 0 }), "skip");
  assert.equal(decideGuestAiCharge({ userId: "user-1", email, hasProfile: false, callsToday: 0 }), "refuse");
  assert.equal(decideGuestAiCharge({ userId: "user-1", email, hasProfile: true, callsToday: 0 }), "allow");
  assert.equal(decideGuestAiCharge({ userId: "user-1", email, hasProfile: true, callsToday: 40 }), "block");
});

test("ensureDeviceKey reuses a key and reports a storage failure", () => {
  const store = memory();
  assert.equal(ensureDeviceKey(store, () => HASH), HASH);
  assert.equal(ensureDeviceKey(store, () => "cd".repeat(32)), HASH);
  const failing: GuestStorage = {
    getItem: () => null,
    setItem: () => {
      throw new Error("QuotaExceededError");
    },
    removeItem: () => undefined,
  };
  assert.throws(() => ensureDeviceKey(failing, () => HASH), /browser could not start a guest session/);
});

test("guest resume needs the flag and a device key, and clearing removes only the flag", () => {
  const store = memory();
  assert.equal(guestResumeWanted(store), false);
  markGuestResume(store);
  assert.equal(guestResumeWanted(store), false);
  store.setItem(GUEST_DEVICE_KEY, "not-a-key");
  assert.equal(guestResumeWanted(store), false);
  store.setItem(GUEST_DEVICE_KEY, HASH);
  assert.equal(guestResumeWanted(store), true);
  clearGuestResume(store);
  assert.equal(store.getItem(GUEST_RESUME_KEY), null);
  assert.equal(store.getItem(GUEST_DEVICE_KEY), HASH);
  assert.equal(guestResumeWanted(store), false);
});

test("adoptDeviceOwner parks spreads and restores them without dropping the parked copy", () => {
  const store = memory({ "solace-spreads": "first-spreads" });
  assert.equal(adoptDeviceOwner(store, "owner-a"), true);
  assert.equal(store.getItem("solace-spreads"), "first-spreads");
  assert.equal(adoptDeviceOwner(store, "owner-a"), false);
  assert.equal(store.getItem("solace-spreads"), "first-spreads");
  assert.equal(adoptDeviceOwner(store, "owner-b"), true);
  assert.equal(store.getItem("solace-spreads"), null);
  assert.equal(store.getItem(deviceVaultName("owner-a", "solace-spreads")), "first-spreads");
  store.setItem("solace-spreads", "second-spreads");
  assert.equal(adoptDeviceOwner(store, "owner-a"), true);
  assert.equal(store.getItem("solace-spreads"), "first-spreads");
  assert.equal(store.getItem(deviceVaultName("owner-b", "solace-spreads")), "second-spreads");
  assert.equal(store.getItem(deviceVaultName("owner-a", "solace-spreads")), "first-spreads");
});

test("guest source stays off the dev user, the anonymous plugin, and trusted providers", () => {
  const api = source("./guest-api.ts");
  assert.match(api, /assertSameSiteRequest/);
  assert.equal(api.includes("authMiddleware"), false);

  const session = source("./guest-session.server.ts");
  assert.match(session, /assertGuestUser/);
  assert.match(session, /GUEST_PROVIDER_ID/);
  assert.equal(session.includes('id: "dev-user"'), false);
  assert.equal(session.includes("anonymous"), false);

  const server = source("./server.ts");
  const trustedAt = server.indexOf("trustedProviders");
  const verifiedAt = server.indexOf("requireLocalEmailVerified", trustedAt);
  assert.ok(trustedAt >= 0 && verifiedAt > trustedAt);
  assert.equal(server.slice(trustedAt, verifiedAt).includes("guest"), false);

  const solace = source("../solace/server.ts");
  const ask = solace.slice(solace.indexOf("export const askSolace"));
  const askAi = ask.indexOf("requireAiEnabled");
  const askCharge = ask.indexOf("chargeGuestAiUse");
  const askChat = ask.indexOf("chat/completions");
  assert.ok(askAi >= 0 && askAi < askCharge && askCharge < askChat);

  const encounters = source("../encounters/server.ts");
  const previewStart = encounters.indexOf("export const previewEncounterStyle");
  const previewEnd = encounters.indexOf("export const publishEncounterStyle", previewStart);
  const preview = encounters.slice(previewStart, previewEnd);
  const previewAi = preview.indexOf("requireAiEnabled");
  const previewCharge = preview.indexOf("chargeGuestAiUse");
  const previewStyle = preview.indexOf("previewStyle");
  assert.ok(previewAi >= 0 && previewAi < previewCharge && previewCharge < previewStyle);

  const screen = source("../../components/sign-in-screen.tsx");
  assert.match(screen, /As Guest/);
  assert.match(screen, /Continue with/);
  assert.match(screen, /role="progressbar"/);
  assert.match(screen, /beginSignInFlight/);

  const setup = source("../../components/setup-flow.tsx");
  assert.match(setup, /backupChoice: "skipped"/);
  assert.match(setup, /setupComplete: true/);

  const tutorials = source("../../components/tutorials/tutorial-layer.tsx");
  assert.match(tutorials, /isGuestEmail/);
});
