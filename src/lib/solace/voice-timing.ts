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

export function speechHasEnded(
  speechActive: boolean,
  lastActivityAt: number | null,
  now: number,
  silenceMs: number,
  _eventsReliable = false,
) {
  if (!speechActive) return true;
  if (lastActivityAt == null) return false;
  // A missing speech-end must not hold the message forever. Silence is measured from the last sound or transcript.
  return now - lastActivityAt >= silenceMs;
}

export type HearActivity = {
  speechActive: boolean;
  lastActivityAt: number | null;
  eventsReliable: boolean;
};

export function reduceHearActivity(
  state: HearActivity,
  event:
    | { type: "speech-start"; now: number }
    | { type: "speech-end"; now: number }
    | { type: "transcript"; now: number; changed: boolean; interim: boolean }
    | { type: "recognition-end" }
    | { type: "resume-missed"; now: number },
): HearActivity {
  if (event.type === "speech-start") {
    return { speechActive: true, lastActivityAt: event.now, eventsReliable: true };
  }
  if (event.type === "speech-end") {
    return { speechActive: false, lastActivityAt: event.now, eventsReliable: true };
  }
  if (event.type === "resume-missed") {
    if (!state.speechActive || !state.eventsReliable) return state;
    return { ...state, speechActive: false, lastActivityAt: event.now };
  }
  if (event.type === "recognition-end") {
    if (state.eventsReliable) return state;
    return { ...state, speechActive: false };
  }
  if (!event.changed) return state;
  if (state.eventsReliable) {
    return { ...state, speechActive: event.interim, lastActivityAt: event.now };
  }
  return {
    ...state,
    speechActive: event.interim,
    lastActivityAt: event.now,
  };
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
