/** How long the opening spinner may run before it stops and offers Retry. */
export const STARTUP_WAIT_MS = 12_000;

export type StartupPhase = "idle" | "pending" | "ready" | "failed" | "stalled";

export type StartupRecord = {
  attempt: number;
  phase: StartupPhase;
};

export type GuestOpenResult = {
  userId: string;
  token: string | null;
};

export function initialStartup(): StartupRecord {
  return { attempt: 0, phase: "idle" };
}

/** One start at a time. A pending attempt is not replaced. */
export function startAttempt(state: StartupRecord): StartupRecord | null {
  if (state.phase === "pending") return null;
  return { attempt: state.attempt + 1, phase: "pending" };
}

/** Ready or failed only for the attempt that is still current. */
export function settleAttempt(state: StartupRecord, attempt: number, outcome: "ready" | "failed"): StartupRecord {
  if (state.attempt !== attempt) return state;
  if (state.phase !== "pending" && state.phase !== "stalled") return state;
  return { attempt, phase: outcome };
}

/** The spinner stops only while that attempt is still the one waiting. */
export function stallAttempt(state: StartupRecord, attempt: number): StartupRecord {
  if (state.attempt !== attempt || state.phase !== "pending") return state;
  return { attempt, phase: "stalled" };
}

export function startupSurface(phase: StartupPhase): "spinner" | "retry" | "ready" {
  if (phase === "failed" || phase === "stalled") return "retry";
  if (phase === "ready") return "ready";
  return "spinner";
}

export function createGuestStartup(deps: {
  waitMs: number;
  schedule: (fn: () => void, ms: number) => () => void;
  open: (token: string | null) => Promise<GuestOpenResult>;
  readToken: () => string | null;
  rememberToken: (token: string) => void;
}) {
  let record = initialStartup();
  let guest: GuestOpenResult | null = null;
  let clearTimer = () => {};
  const listeners = new Set<() => void>();
  let opens = 0;

  function emit() {
    for (const listener of listeners) listener();
  }

  function begin() {
    const next = startAttempt(record);
    if (!next) return false;
    record = next;
    guest = null;
    const attempt = next.attempt;
    clearTimer();
    clearTimer = deps.schedule(() => {
      const stalled = stallAttempt(record, attempt);
      if (stalled === record) return;
      record = stalled;
      emit();
    }, deps.waitMs);
    opens += 1;
    void deps.open(deps.readToken()).then(
      (result) => {
        if (record.attempt !== attempt) return;
        if (result.token) deps.rememberToken(result.token);
        guest = result;
        clearTimer();
        record = settleAttempt(record, attempt, "ready");
        emit();
      },
      () => {
        if (record.attempt !== attempt) return;
        clearTimer();
        record = settleAttempt(record, attempt, "failed");
        emit();
      },
    );
    emit();
    return true;
  }

  return {
    get record() {
      return record;
    },
    get guest() {
      return guest;
    },
    get opens() {
      return opens;
    },
    begin,
    retry() {
      if (record.phase !== "failed" && record.phase !== "stalled") return false;
      return begin();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
