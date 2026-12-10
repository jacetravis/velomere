import { refreshClientSession, rememberSessionToken } from "@/lib/auth/client";
import { enterGuest } from "@/lib/auth/guest-api";
import {
  assertGuestUser,
  ensureDeviceKey,
  markGuestResume,
  randomDeviceKey,
  readDeviceKey,
} from "@/lib/auth/guest";

/** Open the guest session for this browser and keep the bearer for server calls. */
export async function enterAsGuest(): Promise<void> {
  if (typeof window === "undefined") throw new Error("Guest access opens in the browser.");
  let storage: Storage;
  try {
    storage = window.localStorage;
  } catch {
    throw new Error("This browser could not store a guest session. Nothing was saved.");
  }
  const deviceKey = ensureDeviceKey(storage, randomDeviceKey);
  const session = await enterGuest({ data: { deviceKey } });
  assertGuestUser({ id: session.userId, email: session.email });
  if (!session.token || readDeviceKey(storage) !== deviceKey) {
    rememberSessionToken(null);
    throw new Error("Guest session did not open.");
  }
  if (!rememberSessionToken(session.token)) {
    throw new Error("This browser could not store a guest session. Nothing was saved.");
  }
  markGuestResume(storage);
  const open = await refreshClientSession();
  if (!open) {
    rememberSessionToken(null);
    throw new Error("Guest session did not open.");
  }
}
