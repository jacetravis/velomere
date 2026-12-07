/**
 * Calm browser-storage notices. Low space is reported only from a usable
 * estimate. A write failure is a separate fact. Nothing here reads records,
 * writes storage, deletes anything, or starts a download.
 */

export type StorageAudience = "guest" | "account" | "unknown";

export type StorageEstimateInput = {
  usage?: unknown;
  quota?: unknown;
} | null | undefined;

export type EstimateReading =
  | { kind: "unavailable"; detail: "missing" | "not-finite" | "empty-quota" | "inconsistent" }
  | { kind: "normal"; usage: number; quota: number; free: number }
  | { kind: "low"; usage: number; quota: number; free: number };

export type StorageNotice = {
  id: "estimate-low" | "write-quota" | "write-unspecified";
  title: string;
  body: string;
  step: string;
};

/** Free space at or below this share of a usable quota is "near capacity". */
export const LOW_FREE_RATIO = 0.05;

const dismissedIds: string[] = [];
const listeners = new Set<(event: { error: unknown; audience: StorageAudience }) => void>();
let lastWrite: { error: unknown; audience: StorageAudience } | null = null;

export function readStorageEstimate(estimate: StorageEstimateInput): EstimateReading {
  if (!estimate || typeof estimate !== "object") return { kind: "unavailable", detail: "missing" };
  const usage = estimate.usage;
  const quota = estimate.quota;
  if (typeof usage !== "number" || typeof quota !== "number" || !Number.isFinite(usage) || !Number.isFinite(quota)) {
    return { kind: "unavailable", detail: "not-finite" };
  }
  if (quota <= 0) return { kind: "unavailable", detail: "empty-quota" };
  if (usage < 0 || usage > quota) return { kind: "unavailable", detail: "inconsistent" };
  const free = quota - usage;
  if (free / quota <= LOW_FREE_RATIO) return { kind: "low", usage, quota, free };
  return { kind: "normal", usage, quota, free };
}

/** A reported quota is a DOM name or legacy code, never a guess from the message text. */
export function readWriteFailure(error: unknown): "quota" | "unspecified" | null {
  if (error == null) return null;
  if (typeof error === "object") {
    const name = "name" in error && typeof error.name === "string" ? error.name : "";
    const code = "code" in error && typeof error.code === "number" ? error.code : Number.NaN;
    if (name === "QuotaExceededError" || name === "NS_ERROR_DOM_QUOTA_REACHED" || code === 22 || code === 1014) return "quota";
  }
  return "unspecified";
}

function formatBytes(bytes: number): string {
  const kib = 1024;
  const mib = kib * 1024;
  const gib = mib * 1024;
  if (bytes < kib) return `${Math.round(bytes)} B`;
  if (bytes < mib) return `${Math.round(bytes / kib)} KB`;
  if (bytes < gib) return `${(bytes / mib).toFixed(1)} MB`;
  return `${(bytes / gib).toFixed(1)} GB`;
}

function stepFor(audience: StorageAudience): string {
  if (audience === "guest") {
    return "You can download a library file from Import & Export. That guest file cannot restore this table. This notice does not download it or delete anything.";
  }
  if (audience === "account") {
    return "You can export the Reading Table backup from Import & Export. Replacing the table stays off until the new decks can be finished before the old ones are removed. This notice does not start the export or delete anything.";
  }
  return "You can use Import & Export if you want a file. A guest library file cannot restore this table. This notice does not download anything or delete anything.";
}

export function selectNotices(input: {
  estimate?: StorageEstimateInput;
  writeError?: unknown;
  audience: StorageAudience;
  dismissed?: readonly string[];
}): StorageNotice[] {
  const hidden = new Set(input.dismissed ?? []);
  const notices: StorageNotice[] = [];
  const reading = readStorageEstimate(input.estimate);
  if (reading.kind === "low") {
    notices.push({
      id: "estimate-low",
      title: "Little free space was reported",
      body: `This browser reports about ${formatBytes(reading.free)} free of ${formatBytes(reading.quota)}. That report can change. It is not a guarantee a later write will succeed, and the browser can still clear site data.`,
      step: stepFor(input.audience),
    });
  }
  const failure = readWriteFailure(input.writeError);
  if (failure === "quota") {
    notices.push({
      id: "write-quota",
      title: "A write was refused",
      body: "This browser refused a write and reported that storage is full. That change was not saved. Nothing already stored was deleted. Free space was not estimated from this error.",
      step: stepFor(input.audience),
    });
  } else if (failure === "unspecified") {
    notices.push({
      id: "write-unspecified",
      title: "A write did not finish",
      body: "A write failed. This browser did not report a storage quota, so this is not a low-space warning. That change was not saved. Nothing already stored was deleted.",
      step: stepFor(input.audience),
    });
  }
  return notices.filter((notice) => !hidden.has(notice.id));
}

export function storageNoticeDismissed(): readonly string[] {
  return dismissedIds;
}

/** Hides one notice for this page session. It does not remove stored records. */
export function dismissStorageNotice(id: string) {
  if (!id || dismissedIds.includes(id)) return;
  dismissedIds.push(id);
}

export function rememberWriteError(error: unknown, audience: StorageAudience) {
  if (readWriteFailure(error) == null) return;
  lastWrite = { error, audience };
  for (const listener of listeners) {
    try {
      listener(lastWrite);
    } catch {
      /* A notice listener must not block the save path. */
    }
  }
}

export function lastWriteError(): { error: unknown; audience: StorageAudience } | null {
  return lastWrite;
}

export function subscribeWriteErrors(listener: (event: { error: unknown; audience: StorageAudience }) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
