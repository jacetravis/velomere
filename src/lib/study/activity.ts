export type StudyActivity = {
  status: string;
  examined: number;
  total: number;
  filled: number;
  unresolved: number;
  failed: number;
  activeMs: number;
  updatedAt: number | null;
};

export function formatElapsed(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, "0")).join(":");
}

export function readActivity(summary: string, status: string, updatedAt: number | null = null): StudyActivity {
  let parsed: Record<string, unknown> = {};
  try {
    const value = JSON.parse(summary) as unknown;
    if (value && typeof value === "object" && !Array.isArray(value)) parsed = value as Record<string, unknown>;
  } catch {
    parsed = {};
  }
  const number = (key: string) => {
    const value = Number(parsed[key]);
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
  };
  return {
    status,
    examined: number("examined"),
    total: number("total"),
    filled: number("filled"),
    unresolved: number("unresolved"),
    failed: number("failed"),
    activeMs: number("activeMs"),
    updatedAt,
  };
}

/** Active time excludes a true pause. Wall clock is not used as progress. */
export function nextActiveMs(previous: number, running: boolean, startedAt: number | null, now: number) {
  if (!running || startedAt == null) return Math.max(0, previous);
  return Math.max(0, previous) + Math.max(0, now - startedAt);
}
