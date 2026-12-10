/** Device guest access. Not the shared dev user, and not an OAuth account. */

export const GUEST_EMAIL_DOMAIN = "guests.threshold.invalid";
export const GUEST_PROVIDER_ID = "guest";
export const GUEST_DEVICE_KEY = "solace-guest-device";
export const GUEST_RESUME_KEY = "solace-guest-resume";
export const GUEST_DAILY_AI_LIMIT = 40;
export const GUEST_NEW_PER_HOUR = 20;
export const SHARED_DEV_USER_ID = "dev-user";

const DEVICE_KEY_RE = /^[a-f0-9]{64}$/;
const GUEST_EMAIL_RE = /^guest\.[a-f0-9]{64}@guests\.threshold\.invalid$/;

export function normalizeDeviceKey(raw: string | null | undefined): string | null {
  const key = (raw ?? "").trim().toLowerCase();
  return DEVICE_KEY_RE.test(key) ? key : null;
}

export function guestEmail(deviceHash: string): string {
  return `guest.${deviceHash}@${GUEST_EMAIL_DOMAIN}`;
}

export function isGuestEmail(email: string | null | undefined): boolean {
  return GUEST_EMAIL_RE.test((email ?? "").trim().toLowerCase());
}

export function guestIdentityFromDeviceKey(
  deviceKey: string,
  digestHex: (value: string) => string,
): { deviceHash: string; email: string } | null {
  const key = normalizeDeviceKey(deviceKey);
  if (!key) return null;
  const deviceHash = digestHex(key).trim().toLowerCase();
  if (!DEVICE_KEY_RE.test(deviceHash)) return null;
  const email = guestEmail(deviceHash);
  if (!isGuestEmail(email)) return null;
  return { deviceHash, email };
}

/** A guest session must never be the shared development account. */
export function assertGuestUser(user: { id: string; email: string | null | undefined }): void {
  if (!user.id || user.id === SHARED_DEV_USER_ID) {
    throw new Error("Guest access cannot use the shared development account.");
  }
  if (!isGuestEmail(user.email)) {
    throw new Error("Guest access was refused.");
  }
}

export function allowNewGuest(recentCount: number, limit = GUEST_NEW_PER_HOUR): boolean {
  return Number.isFinite(recentCount) && recentCount >= 0 && recentCount < limit;
}

export type GuestAiDecision = "skip" | "allow" | "block" | "refuse";

/** Authenticated accounts skip the cap. A guest email without a guest profile is refused. */
export function decideGuestAiCharge(input: {
  userId: string;
  email: string | null | undefined;
  hasProfile: boolean;
  callsToday: number;
  limit?: number;
}): GuestAiDecision {
  if (!input.userId || input.userId === SHARED_DEV_USER_ID || !isGuestEmail(input.email)) return "skip";
  if (!input.hasProfile) return "refuse";
  const limit = input.limit ?? GUEST_DAILY_AI_LIMIT;
  if (!Number.isFinite(input.callsToday) || input.callsToday >= limit) return "block";
  return "allow";
}

export type GuestStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
};

export function readDeviceKey(storage: GuestStorage): string | null {
  try {
    return normalizeDeviceKey(storage.getItem(GUEST_DEVICE_KEY));
  } catch {
    return null;
  }
}

export function ensureDeviceKey(storage: GuestStorage, randomHex: () => string): string {
  const existing = readDeviceKey(storage);
  if (existing) return existing;
  const created = normalizeDeviceKey(randomHex());
  if (!created) throw new Error("This browser could not start a guest session.");
  try {
    storage.setItem(GUEST_DEVICE_KEY, created);
  } catch {
    throw new Error("This browser could not start a guest session.");
  }
  return created;
}

export function guestResumeWanted(storage: GuestStorage): boolean {
  try {
    return storage.getItem(GUEST_RESUME_KEY) === "1" && readDeviceKey(storage) !== null;
  } catch {
    return false;
  }
}

export function markGuestResume(storage: GuestStorage): void {
  storage.setItem(GUEST_RESUME_KEY, "1");
}

export function clearGuestResume(storage: GuestStorage): void {
  storage.removeItem(GUEST_RESUME_KEY);
}

export function randomDeviceKey(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function clearGuestResumeHere(): void {
  if (typeof window === "undefined") return;
  try {
    clearGuestResume(window.localStorage);
  } catch {
    /* storage unavailable — sign-in still proceeds */
  }
}

export function guestNotice(): string {
  return "As Guest stays on this device. It is not a Google or Grok account. Clearing this browser’s data removes what is only stored here.";
}
