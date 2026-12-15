import assert from "node:assert/strict";
import test from "node:test";
import { captionRevealDelay, facingFromSpin, flickIntent, laySpinForBack, nearerSide, otherFace, releaseTurn, tiltFromDrag } from "./inspection.ts";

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

test("dragging lifts the near edge toward the holder", () => {
  const right = nearerSide(48, 0);
  assert.ok(right.x < 0);
  const left = nearerSide(-48, 0);
  assert.ok(left.x > 0);
  const down = nearerSide(0, 34);
  assert.ok(down.y > 0);
  const up = nearerSide(0, -34);
  assert.ok(up.y < 0);
  assert.equal(nearerSide(0, 0).x, 0);
  assert.equal(nearerSide(0, 0).y, 0);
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

test("a card put back onto the deck turns onto its back", () => {
  assert.equal(laySpinForBack(0), 180);
  assert.equal(laySpinForBack(360), 180);
  assert.equal(laySpinForBack(180), 0);
  assert.equal(laySpinForBack(-180), 0);
  assert.equal(laySpinForBack(90), 90);
  assert.equal(laySpinForBack(270), -90);
  assert.equal(laySpinForBack(Number.NaN), 180);
});

test("the caption waits for the first face, and a cancel does not flip", () => {
  assert.equal(captionRevealDelay(false), 520);
  assert.equal(captionRevealDelay(true), 0);
  const flick = [
    { t: 0, x: 0, y: 0 },
    { t: 40, x: 70, y: 6 },
  ];
  assert.equal(releaseTurn("up", true, flick, 40), "right");
  assert.equal(releaseTurn("cancel", true, flick, 40), null);
  assert.equal(releaseTurn("up", false, flick, 40), null);
});