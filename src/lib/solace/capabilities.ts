const READING_KEY = "solace-reading-context";
const RESONANCE_KEY = "solace-resonance-lookup";
const OBSERVATION_KEY = "solace-observations";
const SUGGESTION_KEY = "solace-suggestions";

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

/** A settings archive must not turn a new capability on. The reader chooses again in this copy. */
export function capabilityFromBackup(_value: unknown) {
  return false as const;
}
