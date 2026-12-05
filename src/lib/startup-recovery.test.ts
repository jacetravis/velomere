import assert from "node:assert/strict";
import test from "node:test";
import {
  createGuestStartup,
  initialStartup,
  settleAttempt,
  stallAttempt,
  startAttempt,
  startupSurface,
  STARTUP_WAIT_MS,
  type GuestOpenResult,
} from "./startup-recovery.ts";

test("a fast open becomes ready and a late timeout does not rewind it", async () => {
  assert.equal(STARTUP_WAIT_MS, 12_000);
  let saved: string | null = null;
  const timers: { fn: () => void; cleared: boolean }[] = [];
  const gate = createGuestStartup({
    waitMs: STARTUP_WAIT_MS,
    schedule(fn) {
      const timer = { fn, cleared: false };
      timers.push(timer);
      return () => {
        timer.cleared = true;
      };
    },
    open: () => Promise.resolve({ userId: "guest_fast", token: "kept" }),
    readToken: () => null,
    rememberToken: (token) => {
      saved = token;
    },
  });
  assert.equal(gate.begin(), true);
  assert.equal(gate.begin(), false);
  assert.equal(gate.opens, 1);
  await Promise.resolve();
  assert.equal(gate.record.phase, "ready");
  assert.equal(gate.guest?.userId, "guest_fast");
  assert.equal(saved, "kept");
  assert.equal(timers[0]?.cleared, true);
  timers[0]?.fn();
  assert.equal(gate.record.phase, "ready");
  assert.equal(startupSurface(gate.record.phase), "ready");
});

test("a hung open stalls without saving a token, and a newer attempt ignores it", async () => {
  let saved = "existing";
  const timers: { fn: () => void }[] = [];
  const pending: { resolve: (result: GuestOpenResult) => void; reject: (error: Error) => void }[] = [];
  const seen: (string | null)[] = [];
  const gate = createGuestStartup({
    waitMs: STARTUP_WAIT_MS,
    schedule(fn) {
      const timer = { fn };
      timers.push(timer);
      return () => {};
    },
    open: (token) => {
      seen.push(token);
      return new Promise((resolve, reject) => {
        pending.push({ resolve, reject });
      });
    },
    readToken: () => (saved === "existing" ? null : saved),
    rememberToken: (token) => {
      saved = token;
    },
  });
  assert.equal(gate.begin(), true);
  assert.deepEqual(seen, [null]);
  timers[0]?.fn();
  assert.equal(gate.record.phase, "stalled");
  assert.equal(startupSurface("stalled"), "retry");
  assert.equal(saved, "existing");
  assert.equal(gate.retry(), true);
  assert.equal(gate.retry(), false);
  assert.equal(gate.opens, 2);
  assert.equal(gate.record.phase, "pending");
  pending[0]?.resolve({ userId: "guest_stale", token: "stale" });
  await Promise.resolve();
  assert.equal(gate.record.phase, "pending");
  assert.equal(saved, "existing");
  assert.equal(gate.guest?.userId, undefined);
  pending[1]?.resolve({ userId: "guest_new", token: "second" });
  await Promise.resolve();
  assert.equal(gate.record.phase, "ready");
  assert.equal(gate.guest?.userId, "guest_new");
  assert.equal(saved, "second");
});

test("a failed open can be retried once, and an older failure is ignored", async () => {
  const pending: { resolve: (result: GuestOpenResult) => void; reject: (error: Error) => void }[] = [];
  const gate = createGuestStartup({
    waitMs: 12_000,
    schedule: () => () => {},
    open: () => new Promise((resolve, reject) => {
      pending.push({ resolve, reject });
    }),
    readToken: () => "same-browser",
    rememberToken: () => {},
  });
  gate.begin();
  pending[0]?.reject(new Error("offline"));
  await Promise.resolve();
  assert.equal(gate.record.phase, "failed");
  assert.equal(startupSurface("failed"), "retry");
  assert.equal(gate.retry(), true);
  pending[0]?.reject(new Error("late"));
  pending[1]?.resolve({ userId: "guest_recovered", token: null });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(gate.record.phase, "ready");
  assert.equal(gate.guest?.userId, "guest_recovered");
});

test("a stalled open can finish on its own, and that token is the one kept", async () => {
  let saved: string | null = null;
  const timers: { fn: () => void }[] = [];
  let resolveOpen: (result: GuestOpenResult) => void = () => {};
  const gate = createGuestStartup({
    waitMs: STARTUP_WAIT_MS,
    schedule(fn) {
      timers.push({ fn });
      return () => {};
    },
    open: () => new Promise((resolve) => {
      resolveOpen = resolve;
    }),
    readToken: () => null,
    rememberToken: (token) => {
      saved = token;
    },
  });
  gate.begin();
  timers[0]?.fn();
  assert.equal(gate.record.phase, "stalled");
  resolveOpen({ userId: "guest_late", token: "late" });
  await Promise.resolve();
  assert.equal(gate.record.phase, "ready");
  assert.equal(gate.guest?.userId, "guest_late");
  assert.equal(saved, "late");
  assert.equal(gate.retry(), false);
});

test("stale attempt numbers do not move a newer startup", () => {
  const started = startAttempt(initialStartup());
  assert.ok(started);
  assert.equal(startAttempt(started), null);
  const stalled = stallAttempt(started, started.attempt);
  assert.equal(stalled.phase, "stalled");
  assert.equal(settleAttempt(stalled, started.attempt, "ready").phase, "ready");
  const retried = startAttempt(stalled);
  assert.ok(retried);
  assert.equal(settleAttempt(retried, started.attempt, "ready"), retried);
  assert.equal(stallAttempt(retried, started.attempt), retried);
  assert.equal(settleAttempt(retried, retried.attempt, "ready").phase, "ready");
});
