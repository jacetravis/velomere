let readyUserId: string | null = null;
let phase: "idle" | "loading" | "ready" | "failed" = "idle";
let attempt = 0;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function setLibraryReady(userId: string | null) {
  const nextPhase = userId ? "ready" : phase === "failed" ? "failed" : "idle";
  if (readyUserId === userId && phase === nextPhase) return;
  readyUserId = userId;
  phase = nextPhase;
  emit();
}

export function setLibraryPhase(next: "idle" | "loading" | "ready" | "failed") {
  const user = next === "ready" ? readyUserId : null;
  if (phase === next && readyUserId === user) return;
  phase = next;
  if (next !== "ready") readyUserId = null;
  emit();
}

export function libraryPhase() {
  return phase;
}

export function retryLibrarySync() {
  attempt += 1;
  emit();
}

export function libraryAttempt() {
  return attempt;
}

export function libraryReadyFor(accountId: string | null) {
  return Boolean(accountId) && readyUserId === accountId && phase === "ready";
}

export function subscribeLibraryReady(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function libraryReadyAccount() {
  return readyUserId;
}
