import assert from "node:assert/strict";
import test from "node:test";
import { appendTranscript, clampSeconds, decideVoice, endpointHoldMs, mayResume, reduceHearActivity, speechHasEnded, transcriptText } from "./voice-timing.ts";

const voice = (options: Partial<Parameters<typeof decideVoice>[0]> = {}) => decideVoice({ now: 0, startedAt: 0, ...options });

test("a finished phrase sends after silence, not after the full listen window", () => {
  assert.deepEqual(voice({ now: 4000, startedAt: 0, lastActivityAt: 2000, hasTranscript: true }), { action: "wait", due: 5000 });
  assert.equal(voice({ now: 5000, startedAt: 0, lastActivityAt: 2000, hasTranscript: true }).action, "send");
});

test("late utterance waits three seconds after activity", () => {
  assert.deepEqual(voice({ now: 10000, startedAt: 0, lastActivityAt: 9000, hasTranscript: true }), { action: "wait", due: 12000 });
});

test("sends once due", () => {
  assert.equal(voice({ now: 12000, startedAt: 0, lastActivityAt: 9000, hasTranscript: true }).action, "send");
});

test("unchanged transcript does not end active speech", () => {
  assert.equal(voice({ now: 20000, startedAt: 0, lastActivityAt: 1000, hasTranscript: true, speechActive: true }).action, "wait-for-activity-end");
});

test("empty speech session expires without sending", () => {
  assert.equal(voice({ now: 10000, startedAt: 0 }).action, "idle");
});

test("cancelled session never sends", () => {
  assert.equal(voice({ now: 20000, startedAt: 0, lastActivityAt: 1000, hasTranscript: true, active: false }).action, "cancel");
});

test("blank timing preference uses default", () => {
  assert.equal(clampSeconds("", 10, 1, 120), 10);
});

test("voice time bounds", () => {
  assert.equal(clampSeconds(200, 10, 1, 120), 120);
});

test("resume is independent of TTS, but gated by session and authorization", () => {
  const ready = { enabled: true, token: 1, liveToken: 1, visible: true, authorized: true, busy: false, speaking: false, listening: false };
  assert.equal(mayResume(ready), true);
  for (const key of ["enabled", "visible", "authorized"] as const) assert.equal(mayResume({ ...ready, [key]: false }), false);
  for (const key of ["busy", "speaking", "listening"] as const) assert.equal(mayResume({ ...ready, [key]: true }), false);
  assert.equal(mayResume({ ...ready, liveToken: 2 }), false);
});

test("a stuck speech flag still yields after the silence window", () => {
  assert.equal(speechHasEnded(true, 1000, 3999, 3000), false);
  assert.equal(speechHasEnded(true, 1000, 4000, 3000), true);
  assert.equal(speechHasEnded(false, 1000, 1000, 3000), true);
  assert.equal(speechHasEnded(true, 1000, 3999, 3000, true), false);
  assert.equal(speechHasEnded(true, 1000, 4000, 3000, true), true);
});

test("speech start and end own the silence clock", () => {
  const quiet = { speechActive: false, lastActivityAt: 1000, eventsReliable: false };
  const started = reduceHearActivity(quiet, { type: "speech-start", now: 5000 });
  assert.equal(started.lastActivityAt, 5000);
  assert.equal(started.speechActive, true);
  const unchanged = reduceHearActivity(started, { type: "transcript", now: 8000, changed: false, interim: false });
  assert.equal(unchanged.speechActive, true);
  assert.equal(unchanged.lastActivityAt, 5000);
  const ended = reduceHearActivity(started, { type: "speech-end", now: 6400 });
  assert.equal(ended.speechActive, false);
  assert.equal(ended.lastActivityAt, 6400);
  const finalized = reduceHearActivity(started, { type: "transcript", now: 7000, changed: true, interim: false });
  assert.equal(finalized.speechActive, false);
  assert.equal(finalized.lastActivityAt, 7000);
});

test("a dropped speech-end can settle only after recognition fails to resume", () => {
  const speaking = reduceHearActivity(
    { speechActive: false, lastActivityAt: null, eventsReliable: false },
    { type: "speech-start", now: 10 },
  );
  const still = reduceHearActivity(speaking, { type: "recognition-end" });
  assert.equal(still.speechActive, true);
  const missed = reduceHearActivity(still, { type: "resume-missed", now: 600 });
  assert.equal(missed.speechActive, false);
  assert.equal(missed.lastActivityAt, 600);
});

test("a reliable end does not impose the full silence setting", () => {
  assert.equal(endpointHoldMs(6000, false), 6000);
  assert.equal(endpointHoldMs(6000, true), 1320);
  assert.equal(endpointHoldMs(15000, true), 1800);
  assert.equal(endpointHoldMs(1000, true), 800);
  assert.equal(endpointHoldMs(500, true), 500);
  assert.deepEqual(voice({ now: 2000, startedAt: 0, lastActivityAt: 1000, hasTranscript: true, silenceMs: 6000, clearEnd: true }), { action: "wait", due: 2320 });
  assert.equal(voice({ now: 2320, startedAt: 0, lastActivityAt: 1000, hasTranscript: true, silenceMs: 6000, clearEnd: true }).action, "send");
  assert.equal(voice({ now: 2320, startedAt: 0, lastActivityAt: 1000, hasTranscript: true, silenceMs: 6000 }).action, "wait");
});

test("speech that is still active is not ended early", () => {
  assert.equal(voice({ now: 9000, startedAt: 0, lastActivityAt: 1000, hasTranscript: true, speechActive: true, clearEnd: true }).action, "wait-for-activity-end");
});

test("repeated words stay in the transcript", () => {
  const parts = appendTranscript(appendTranscript([], "hello hello"), "hello");
  assert.equal(transcriptText(parts), "hello hello hello");
});
