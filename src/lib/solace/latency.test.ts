import assert from "node:assert/strict";
import test from "node:test";
import { acceptServerTiming, clearLatency, finishTurn, interval, latencyReport, mintTraceId, openTurn, percentile, summarizeTraces, type TurnTrace } from "./latency.ts";

test("percentiles use nearest rank and ignore an empty sample", () => {
  assert.equal(percentile([], 50), null);
  assert.equal(percentile([10, 30, 20], 50), 20);
  assert.equal(percentile([10, 20, 30, 40], 90), 40);
  assert.equal(percentile([5, 15], 95), 15);
});

test("a trace interval never includes text and drops inverted marks", () => {
  const trace: TurnTrace = {
    id: "abc123abc123abcd",
    kind: "voice",
    warm: false,
    network: "4g",
    origin: 0,
    marks: { "speech-recognition-end": 1000, "endpoint-decision": 2300, "speech-onstart": 2200 },
    sync: "current",
    server: null,
  };
  assert.equal(interval(trace, "speech-recognition-end", "endpoint-decision"), 1300);
  assert.equal(interval(trace, "endpoint-decision", "speech-onstart"), null);
  const report = summarizeTraces([trace]);
  const row = report.intervals.find((item) => item.name === "end-of-speech-to-endpoint");
  assert.equal(row?.median, 1300);
  assert.equal(report.warm, 0);
});

test("server timing keeps durations only", () => {
  const timing = acceptServerTiming({ provider: 1800, secondaryReason: "reference-ground", delivery: "incremental", journal: -4, prompt: "slow" });
  assert.equal(timing?.provider, 1800);
  assert.equal(timing?.secondaryReason, "reference-ground");
  assert.equal(timing?.delivery, "incremental");
  assert.equal(timing?.journal, 0);
  assert.equal(timing?.prompt, 0);
  assert.equal(acceptServerTiming({ secondaryReason: "the fool means beginning" })?.secondaryReason, "none");
});

test("the timing report object stays put until a turn is stored", () => {
  clearLatency();
  const first = latencyReport();
  assert.equal(latencyReport(), first);
  openTurn("text", "abc123abc123abcd");
  finishTurn();
  const next = latencyReport();
  assert.notEqual(next, first);
  assert.equal(latencyReport(), next);
  assert.equal(next.samples, 1);
  clearLatency();
  assert.notEqual(latencyReport(), next);
});

test("trace ids carry no caller text", () => {
  const id = mintTraceId(() => 0.1);
  assert.match(id, /^[a-z0-9]{16}$/);
});
