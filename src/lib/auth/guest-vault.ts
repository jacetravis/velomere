import type { GuestStorage } from "@/lib/auth/guest";

export const DEVICE_OWNER_KEY = "solace-device-owner";

/** Live keys that are not already scoped by account. Parked, never copied across owners. */
export const DEVICE_VAULT_KEYS = [
  "solace-spreads",
  "solace-tutorials-v1",
  "solace-theme",
  "solace-bubble-theme",
  "solace-chat-theme",
  "solace-chat",
  "solace-atmosphere",
  "solace-shuffle-style",
  "solace-cut-style-v2",
  "solace-spread-overlay",
  "lumen-hand",
  "velomere-hand",
] as const;

export function deviceVaultName(ownerId: string, key: string): string {
  return `solace-device-vault:${ownerId}:${key}`;
}

/**
 * Point this browser’s unscoped keys at `userId`.
 * The first owner keeps what is already here.
 * A later owner gets only their own parked copy — the previous owner’s copy is parked, not deleted, and not merged.
 */
export function adoptDeviceOwner(storage: GuestStorage, userId: string): boolean {
  if (!userId) throw new Error("This device has no reader to keep.");
  const from = storage.getItem(DEVICE_OWNER_KEY);
  if (from === userId) return false;
  if (from) {
    for (const key of DEVICE_VAULT_KEYS) {
      const current = storage.getItem(key);
      const parked = deviceVaultName(from, key);
      if (current == null) storage.removeItem(parked);
      else storage.setItem(parked, current);
    }
    for (const key of DEVICE_VAULT_KEYS) {
      const saved = storage.getItem(deviceVaultName(userId, key));
      if (saved == null) storage.removeItem(key);
      else storage.setItem(key, saved);
    }
  }
  storage.setItem(DEVICE_OWNER_KEY, userId);
  return true;
}
