/** Local source-issue flags. Nothing here is fetched, exported, or written onto a card. */

export const SOURCE_FLAG_REASONS = [
  { id: "wrong-card", label: "Wrong card, edition, or page" },
  { id: "broken-link", label: "Missing or broken link" },
  { id: "attribution", label: "Attribution or citation concern" },
  { id: "other", label: "Other" },
] as const;

export type SourceFlagReason = (typeof SOURCE_FLAG_REASONS)[number]["id"];

export type SourceFlagScope = {
  ownerId?: string | null;
  deckId?: string | number | null;
  cardId?: string | number | null;
  role?: string | null;
  face?: "up" | "down" | null;
};

export type FlagStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

const PREFIX = "solace-source-flag:v1:";
const REASONS = new Set<string>(SOURCE_FLAG_REASONS.map((item) => item.id));
const SLOT = /^\d+:\d+:(?:upright|reversed)$/;
const CAP = 40;
const GUEST_SHAPED = /^guest_[0-9a-f]{32}$/;

/** A signed-in account id. Guest-shaped ids are not an official account. */
export function sourceFlagAccountId(ownerId: string | null | undefined): string | null {
  if (typeof ownerId !== "string") return null;
  const id = ownerId.trim();
  if (!id || id.length > 200 || GUEST_SHAPED.test(id)) return null;
  return id;
}

export function sourceFlagLabel(reason: SourceFlagReason) {
  return SOURCE_FLAG_REASONS.find((item) => item.id === reason)?.label ?? "Other";
}

function digits(value: string | number | null | undefined) {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return String(value);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  return trimmed;
}

/** Null unless the face is up and the account, deck, card, and role are exact. */
export function sourceFlagScopeKey(scope: SourceFlagScope | null | undefined): string | null {
  if (!scope || scope.face !== "up") return null;
  if (!sourceFlagAccountId(scope.ownerId)) return null;
  const deckId = digits(scope.deckId);
  const cardId = digits(scope.cardId);
  if (!deckId || !cardId) return null;
  if (scope.role !== "upright" && scope.role !== "reversed") return null;
  return `${deckId}:${cardId}:${scope.role}`;
}

function bucket(ownerId: string) {
  return `${PREFIX}${ownerId}`;
}

function reasonOf(value: unknown): SourceFlagReason | null {
  return typeof value === "string" && REASONS.has(value) ? (value as SourceFlagReason) : null;
}

function readMap(store: FlagStore, ownerId: string) {
  const raw = store.getItem(bucket(ownerId));
  const out: Record<string, SourceFlagReason> = {};
  if (!raw) return out;
  const parsed = JSON.parse(raw) as unknown;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return out;
  for (const [key, value] of Object.entries(parsed)) {
    const reason = reasonOf(value);
    if (!SLOT.test(key) || !reason) continue;
    out[key] = reason;
    if (Object.keys(out).length >= CAP) break;
  }
  return out;
}

function browserStore(): FlagStore | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readSourceFlag(
  scope: SourceFlagScope | null | undefined,
  store: FlagStore | null = browserStore(),
): { status: "saved"; reason: SourceFlagReason } | { status: "none" } | { status: "unavailable" } {
  const key = sourceFlagScopeKey(scope);
  const ownerId = sourceFlagAccountId(scope?.ownerId);
  if (!key || !store || !ownerId) return { status: "unavailable" };
  try {
    const reason = readMap(store, ownerId)[key];
    return reason ? { status: "saved", reason } : { status: "none" };
  } catch {
    return { status: "unavailable" };
  }
}

export function saveSourceFlag(
  scope: SourceFlagScope | null | undefined,
  reason: string | null | undefined,
  store: FlagStore | null = browserStore(),
): { saved: true } | { saved: false } {
  const key = sourceFlagScopeKey(scope);
  const next = reasonOf(reason);
  const ownerId = sourceFlagAccountId(scope?.ownerId);
  if (!key || !next || !store || !ownerId) return { saved: false };
  try {
    const map = readMap(store, ownerId);
    if (!map[key] && Object.keys(map).length >= CAP) return { saved: false };
    map[key] = next;
    const body = JSON.stringify(map);
    if (body.includes("http://") || body.includes("https://")) return { saved: false };
    store.setItem(bucket(ownerId), body);
    if (readMap(store, ownerId)[key] !== next) return { saved: false };
    return { saved: true };
  } catch {
    return { saved: false };
  }
}

export function clearSourceFlag(
  scope: SourceFlagScope | null | undefined,
  store: FlagStore | null = browserStore(),
): { cleared: true } | { cleared: false } {
  const key = sourceFlagScopeKey(scope);
  const ownerId = sourceFlagAccountId(scope?.ownerId);
  if (!key || !store || !ownerId) return { cleared: false };
  try {
    const map = readMap(store, ownerId);
    delete map[key];
    if (Object.keys(map).length === 0) store.removeItem(bucket(ownerId));
    else store.setItem(bucket(ownerId), JSON.stringify(map));
    if (readMap(store, ownerId)[key]) return { cleared: false };
    return { cleared: true };
  } catch {
    return { cleared: false };
  }
}
