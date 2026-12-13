import assert from "node:assert/strict";
import test from "node:test";
import { formatElapsed, nextActiveMs, readActivity } from "./activity.ts";

test("activity time is the recorded active duration, not a moving animation", () => {
  assert.equal(formatElapsed(0), "00:00:00");
  assert.equal(formatElapsed(3661000), "01:01:01");
  const activity = readActivity('{"filled":2,"failed":1,"examined":4,"total":10,"activeMs":5000}', "interrupted");
  assert.equal(activity.filled, 2);
  assert.equal(activity.examined, 4);
  assert.equal(activity.total, 10);
  assert.equal(activity.activeMs, 5000);
  assert.equal(nextActiveMs(5000, false, 1000, 9000), 5000);
  assert.equal(nextActiveMs(5000, true, 1000, 4000), 8000);
  assert.equal(readActivity("not-json", "queued").examined, 0);
});
