import assert from "node:assert/strict";
import test from "node:test";
import { clampStack, clearReadingStack, concisePositionLabel, gestureKind, rawStackFromVisual, readReadingStack, visualStack, waitingStackOf, writeReadingStack } from "./stack.ts";

const oak = [
  { x: 0.5, y: 0.22 },
  { x: 0.5, y: 0.48 },
  { x: 0.5, y: 0.74 },
  { x: 0.31, y: 0.32 },
  { x: 0.69, y: 0.32 },
  { x: 0.14, y: 0.44 },
  { x: 0.86, y: 0.44 },
];

test("a short movement stays a tap, including the old four-pixel miss", () => {
  assert.equal(gestureKind(4, 0), "tap");
  assert.equal(gestureKind(0, 11), "tap");
  assert.equal(gestureKind(12, 0), "tap");
  assert.equal(gestureKind(8, 8), "tap");
  assert.equal(gestureKind(13, 0), "drag");
  assert.equal(gestureKind(9, 9), "drag");
  assert.equal(gestureKind(Number.NaN, 1), "cancel");
  assert.equal(gestureKind(1, Number.POSITIVE_INFINITY), "cancel");
});

test("the waiting stack maps onto the table and back without leaving the canvas", () => {
  const raw = { x: 0.5, y: 0.92 };
  const visual = visualStack(oak, raw);
  const back = rawStackFromVisual(oak, visual);
  const again = visualStack(oak, back);
  assert.ok(visual.x >= 0.06 && visual.x <= 0.94);
  assert.ok(visual.y >= 0.06 && visual.y <= 0.94);
  assert.deepEqual(again, visual);
  assert.deepEqual(back, clampStack(back.x, back.y));
  assert.deepEqual(waitingStackOf(undefined), waitingStackOf({}));
  assert.equal(waitingStackOf(undefined).x, 0.5);
  assert.ok(waitingStackOf({ waitingStack: { x: 0.9, y: 0.5 } }).x <= 0.66);
  assert.ok(waitingStackOf({ waitingStack: { x: 0.1, y: 0.5 } }).x >= 0.34);
  assert.equal(clampStack(0.9, 0.5).x, 0.9);
});

test("labels stay short and a reading keeps its own stack", () => {
  assert.equal(concisePositionLabel("1 · The querent, their hidden dreams, their desires, with 2 and 3", 1).length <= 40, true);
  assert.match(concisePositionLabel("4. Obstacles", 4), /^4\s*[·.]/);
  const box = new Map<string, string>();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      sessionStorage: {
        getItem: (key: string) => box.get(key) ?? null,
        setItem: (key: string, value: string) => box.set(key, value),
        removeItem: (key: string) => box.delete(key),
      },
    },
  });
  writeReadingStack("reading-a", { x: 0.2, y: 0.3 });
  writeReadingStack("reading-b", { x: 0.7, y: 0.4 });
  assert.deepEqual(readReadingStack("reading-a"), clampStack(0.2, 0.3));
  clearReadingStack("reading-a");
  assert.equal(readReadingStack("reading-a"), null);
  assert.deepEqual(readReadingStack("reading-b"), clampStack(0.7, 0.4));
  writeReadingStack("reading-b", { x: Number.NaN, y: 0.2 });
  assert.equal(readReadingStack("reading-b"), null);
});
