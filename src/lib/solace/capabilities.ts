const READING_KEY = "solace-reading-context";

/** Explicit opt-in. Missing, restored, or unknown values stay off. */
export function readingContextEnabled(accountId: string | null) {
  if (typeof window === "undefined" || !accountId) return false;
  return window.localStorage.getItem(`${READING_KEY}:${accountId}`) === "on";
}

export function rememberReadingContext(accountId: string | null, on: boolean) {
  if (typeof window === "undefined" || !accountId) return;
  window.localStorage.setItem(`${READING_KEY}:${accountId}`, on ? "on" : "off");
  window.dispatchEvent(new Event("solace-reading-context"));
}

/** A settings archive must not turn a new capability on. The reader chooses again in this copy. */
export function capabilityFromBackup(_value: unknown) {
  return false as const;
}
