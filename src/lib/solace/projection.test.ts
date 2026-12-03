import assert from "node:assert/strict";
import test from "node:test";
import { DEVICE_H, HOUSING_OVERHANG, controlLine, deviceGeometry, projectionFrames, socketAgainstBubble, socketFrame, socketOnScreen } from "./projection.ts";

test("the socket uses the same inset on either edge and the aperture matches the glass", () => {
  const frame = socketFrame();
  assert.equal(frame.overhang, HOUSING_OVERHANG);
  assert.equal(frame.gap, 4);
  assert.equal(frame.size, 52);
  const right = projectionFrames("right", 320);
  const left = projectionFrames("left", 320);
  assert.equal(right.aperture.x, right.glass.x);
  assert.equal(right.aperture.width, right.glass.width);
  assert.equal(left.aperture.width, left.glass.width);
  assert.equal(left.socket.x, frame.inset);
  assert.equal(right.socket.x, 320 - frame.inset - frame.size);
  assert.equal(left.socket.size, right.socket.size);
  assert.equal(left.socket.bottom, right.socket.bottom);
});

test("the rim stays concentric with the live bubble on both edges", () => {
  const housing = { x: 20, bottom: 700 };
  for (const bubble of [
    { x: 34, y: 650, size: 44 },
    { x: 280, y: 500, size: 44 },
  ]) {
    const rim = socketAgainstBubble({ bubble, housing });
    const bubbleCenterX = bubble.x + bubble.size / 2;
    const bubbleCenterY = bubble.y + bubble.size / 2;
    assert.equal(housing.x + rim.left + rim.size / 2, bubbleCenterX);
    assert.equal(housing.bottom - rim.bottom - rim.size / 2, bubbleCenterY);
    assert.equal(rim.size - bubble.size, 8);
  }
});

test("the screen rim is concentric with the bubble and does not change its touch size", () => {
  const bubble = { x: 280, y: 640, size: 44 };
  const rim = socketOnScreen(bubble);
  assert.equal(rim.size, 52);
  assert.equal(rim.left + rim.size / 2, bubble.x + bubble.size / 2);
  assert.equal(rim.top + rim.size / 2, bubble.y + bubble.size / 2);
  assert.equal(rim.size - bubble.size, 8);
});
test("one height drives the lens, the microphone, and both edges", () => {
  const g = deviceGeometry();
  assert.equal(g.h, DEVICE_H);
  assert.equal(g.lens, g.mic);
  assert.equal(g.lens, g.h);
  assert.equal(g.seat, g.h / 2);
  assert.equal(g.pad, g.h + g.gap);
  const panel = { left: 20, bottom: 700, width: 320 };
  const right = controlLine({ panel, edge: "right" });
  const left = controlLine({ panel, edge: "left" });
  assert.equal(right.y, left.y);
  assert.equal(right.recessY, right.y);
  assert.equal(right.lensX, 20 + 320 - g.h / 2);
  assert.equal(left.lensX, 20 + g.h / 2);
  assert.equal(right.micX, left.lensX);
  assert.equal(left.micX, right.lensX);
});
