import assert from "node:assert/strict";
import test from "node:test";
import { facingFromSpin, flickIntent, otherFace, tiltFromDrag } from "./inspection.ts";

test("a slow drag stays bounded and does not flip", () => {
  const tilt = tiltFromDrag(800, 40, 200);
  assert.ok(Math.abs(tilt.yaw) <= 48);
  assert.ok(Math.abs(tilt.pitch) <= 34);
  assert.ok(Math.abs(tilt.yaw) > 28);
  const slow = [
    { t: 0, x: 0, y: 0 },
    { t: 400, x: 180, y: 4 },
  ];
  assert.equal(flickIntent(slow, 400), null);
});

test("a quick horizontal flick flips, and a diagonal scroll does not", () => {
  const flick = [
    { t: 0, x: 0, y: 0 },
    { t: 40, x: 70, y: 6 },
  ];
  assert.equal(flickIntent(flick, 40), "right");
  const back = [
    { t: 0, x: 80, y: 0 },
    { t: 50, x: 0, y: 4 },
  ];
  assert.equal(flickIntent(back, 50), "left");
  const scroll = [
    { t: 0, x: 0, y: 0 },
    { t: 30, x: 20, y: 80 },
  ];
  assert.equal(flickIntent(scroll, 30), null);
  assert.equal(otherFace("front"), "back");
  assert.equal(otherFace("back"), "front");
  assert.equal(facingFromSpin(0), "front");
  assert.equal(facingFromSpin(180), "back");
  assert.equal(facingFromSpin(-180), "back");
  assert.equal(facingFromSpin(360), "front");
});