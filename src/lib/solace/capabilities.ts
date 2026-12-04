import { isDeveloperEmail } from "@/lib/auth/developer";

const READING_KEY = "solace-reading-context";
const RESONANCE_KEY = "solace-resonance-lookup";
const OBSERVATION_KEY = "solace-observations";
const SUGGESTION_KEY = "solace-suggestions";
const REFERENCE_KEY = "solace-reference-cards";

function readFlag(key: string, accountId: string | null) {
  if (typeof window === "undefined" || !accountId) return false;
  return window.localStorage.getItem(`${key}:${accountId}`) === "on";
}

function writeFlag(key: string, accountId: string | null, on: boolean) {
  if (typeof window === "undefined" || !accountId) return;
  window.localStorage.setItem(`${key}:${accountId}`, on ? "on" : "off");
  window.dispatchEvent(new Event("solace-reading-context"));
}

let permissionRevision = 1;

export function readingPermissionRevision() {
  return permissionRevision;
}

/** Explicit opt-in. Missing, restored, or unknown values stay off. */
export function readingContextEnabled(accountId: string | null) {
  return readFlag(READING_KEY, accountId);
}

export function rememberReadingContext(accountId: string | null, on: boolean) {
  const previous = readingContextEnabled(accountId);
  writeFlag(READING_KEY, accountId, on);
  if (previous !== on) permissionRevision += 1;
}

/** Installed-deck lookup. Off until this account turns it on. It does not include hidden cards. */
export function resonanceLookupEnabled(accountId: string | null) {
  return readFlag(RESONANCE_KEY, accountId);
}

export function rememberResonanceLookup(accountId: string | null, on: boolean) {
  writeFlag(RESONANCE_KEY, accountId, on);
}

/** Quiet local observations. Off until this account turns them on. */
export function observationsEnabled(accountId: string | null) {
  return readFlag(OBSERVATION_KEY, accountId);
}

export function rememberObservations(accountId: string | null, on: boolean) {
  writeFlag(OBSERVATION_KEY, accountId, on);
}

/** Inert reading suggestions. Off until this account turns them on. */
export function suggestionsEnabled(accountId: string | null) {
  return readFlag(SUGGESTION_KEY, accountId);
}

export function rememberSuggestions(accountId: string | null, on: boolean) {
  writeFlag(SUGGESTION_KEY, accountId, on);
}

/** Read-only reference cards. Off until this account turns them on. A backup cannot enable it. */
export function referenceCardsEnabled(accountId: string | null) {
  return readFlag(REFERENCE_KEY, accountId);
}

export function rememberReferenceCards(accountId: string | null, on: boolean) {
  writeFlag(REFERENCE_KEY, accountId, on);
}

/** A settings archive must not turn a new capability on. The reader chooses again in this copy. */
export function capabilityFromBackup(_value: unknown) {
  return false as const;
}

const DEVELOPER_AI_KEYS = [READING_KEY, RESONANCE_KEY, OBSERVATION_KEY, SUGGESTION_KEY, REFERENCE_KEY];

/**
 * The developer account starts with every Solace AI choice on.
 * A stored off stays off. Other accounts stay off until they choose.
 */
export function seedDeveloperAiDefaults(accountId: string | null, email: string | null | undefined) {
  if (typeof window === "undefined" || !accountId || !isDeveloperEmail(email)) return false;
  let changed = false;
  for (const key of DEVELOPER_AI_KEYS) {
    const storageKey = `${key}:${accountId}`;
    if (window.localStorage.getItem(storageKey) == null) {
      window.localStorage.setItem(storageKey, "on");
      changed = true;
    }
  }
  return changed;
}
