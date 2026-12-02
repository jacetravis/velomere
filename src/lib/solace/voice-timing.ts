export function clampSeconds(value: unknown, fallback: number, min: number, max: number) {
  if (value == null || (typeof value === "string" && !value.trim())) return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

export type VoiceDecision =
  | { action: "cancel" }
  | { action: "wait-for-activity-end" }
  | { action: "send" }
  | { action: "idle" }
  | { action: "wait"; due: number };

export function decideVoice({
  now,
  startedAt,
  lastActivityAt = null,
  hasTranscript = false,
  speechActive = false,
  minimumMs = 10000,
  silenceMs = 3000,
  active = true,
}: {
  now: number;
  startedAt: number;
  lastActivityAt?: number | null;
  hasTranscript?: boolean;
  speechActive?: boolean;
  minimumMs?: number;
  silenceMs?: number;
  active?: boolean;
}): VoiceDecision {
  if (!active) return { action: "cancel" };
  const minimumAt = startedAt + minimumMs;
  if (speechActive) return { action: "wait-for-activity-end" };
  if (hasTranscript) {
    if (lastActivityAt == null) return { action: "wait-for-activity-end" };
    const due = lastActivityAt + silenceMs;
    return now >= due ? { action: "send" } : { action: "wait", due };
  }
  const due = Math.max(minimumAt, lastActivityAt == null ? minimumAt : lastActivityAt + silenceMs);
  return now >= due ? { action: "idle" } : { action: "wait", due };
}

export function speechHasEnded(speechActive: boolean, lastActivityAt: number | null, now: number, silenceMs: number) {
  if (!speechActive) return true;
  if (lastActivityAt == null) return false;
  return now - lastActivityAt >= silenceMs;
}

export function mayResume({
  enabled,
  token,
  liveToken,
  visible,
  authorized,
  busy,
  speaking,
  listening,
}: {
  enabled: boolean;
  token: number;
  liveToken: number;
  visible: boolean;
  authorized: boolean;
  busy: boolean;
  speaking: boolean;
  listening: boolean;
}) {
  return enabled && token === liveToken && visible && authorized && !busy && !speaking && !listening;
}

export function appendTranscript(prior: string[], next: string) {
  const piece = next.replace(/\s+/g, " ").trim();
  if (!piece) return prior;
  return [...prior, piece];
}

export function transcriptText(parts: string[]) {
  return parts
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join(" ");
}
