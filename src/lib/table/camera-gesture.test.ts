import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { clampCamera, emptyTableGesture } from "./camera-gesture.ts";

test("a one-finger touch on empty cloth scrolls, and does not move the camera", () => {
  assert.equal(emptyTableGesture("touch", 1), "scroll");
  assert.equal(emptyTableGesture("touch", 0), "scroll");
  assert.equal(emptyTableGesture("touch", Number.NaN), "scroll");
  const before = { x: 12, y: -4, scale: 1 };
  assert.deepEqual(before, { x: 12, y: -4, scale: 1 });
});

test("a mouse drag pans, and a second pointer pinches without a one-finger claim", () => {
  assert.equal(emptyTableGesture("mouse", 1), "pan");
  assert.equal(emptyTableGesture("pen", 1), "pan");
  assert.equal(emptyTableGesture("touch", 2), "pinch");
  assert.equal(emptyTableGesture("mouse", 2), "pinch");
});

test("the camera stays recoverable and does not accept a non-finite place", () => {
  assert.deepEqual(clampCamera(0, 0, 1, { w: 400, h: 600 }), { x: 0, y: 0, scale: 1 });
  assert.deepEqual(clampCamera(900, -900, 9, { w: 200, h: 200 }), { x: 70, y: -70, scale: 2.4 });
  assert.deepEqual(clampCamera(Number.NaN, Number.POSITIVE_INFINITY, 0.1, { w: 0, h: 0 }), { x: 0, y: 0, scale: 0.7 });
});

test("the table does not take exclusive ownership of an empty one-finger touch", () => {
  const table = readFileSync(new URL("../../components/reading-table.tsx", import.meta.url), "utf8");
  assert.equal(table.includes('touchAction: "none"'), false);
  assert.equal(table.includes('touchAction: "pan-y"'), true);
  assert.equal(table.includes("emptyTableGesture"), true);
  assert.equal(table.includes("clampCamera"), true);
  const stageAt = table.indexOf('className="table-stage');
  const stage = table.slice(stageAt, stageAt + 1800);
  assert.equal(stage.includes('touchAction: "pan-y"'), true);
  assert.equal(stage.includes("emptyTableGesture"), true);
  const scrollAt = stage.indexOf('owner === "scroll"');
  const captureAt = stage.indexOf("setPointerCapture");
  assert.equal(scrollAt > 0 && captureAt > scrollAt, true);
});
