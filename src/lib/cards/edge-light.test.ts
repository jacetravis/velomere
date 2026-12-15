import assert from "node:assert/strict";
import test from "node:test";
import { edgeLightDot, finishLight, finishResponse, localLamp } from "./edge-light.ts";

const top = { x: 0, y: -1, z: 0 };
const bottom = { x: 0, y: 1, z: 0 };
const left = { x: -1, y: 0, z: 0 };
const right = { x: 1, y: 0, z: 0 };
const front = { x: 0, y: 0, z: 1 };
const back = { x: 0, y: 0, z: -1 };

test("a lamp at the reader's right shoulder lights the right and the top, not the left or the bottom", () => {
  const rightLit = edgeLightDot(right, 0, 0, 0);
  const topLit = edgeLightDot(top, 0, 0, 0);
  assert.ok(rightLit > 0.7);
  assert.ok(topLit > 0.45);
  assert.ok(rightLit > topLit);
  assert.ok(edgeLightDot(left, 0, 0, 0) < -0.7);
  assert.ok(edgeLightDot(bottom, 0, 0, 0) < -0.45);
  assert.ok(edgeLightDot(front, 0, 0, 0) > 0.2);
  assert.ok(edgeLightDot(back, 0, 0, 0) < -0.2);
});

test("turning the card moves the catch to the edge that faces the lamp", () => {
  assert.ok(edgeLightDot(right, 0, 0, 0) > edgeLightDot(left, 0, 0, 0));
  assert.ok(edgeLightDot(left, 180, 0, 0) > edgeLightDot(right, 180, 0, 0));
  assert.ok(edgeLightDot(back, 180, 0, 0) > edgeLightDot(front, 180, 0, 0));
  assert.ok(edgeLightDot(back, 0, 0, 180) > 0.2);
  assert.ok(edgeLightDot(front, 0, 0, 180) < -0.2);
  assert.ok(edgeLightDot(top, 0, 0, 180) > 0.45);
});

test("the highlight sits in the upper right and travels as the card turns", () => {
  const rest = localLamp(0, 0, 0);
  assert.ok(rest.x > 0.7);
  assert.ok(rest.y < -0.5);
  assert.ok(rest.y > -0.7);
  assert.ok(rest.z > 0.2);
  const turned = localLamp(40, 0, 0);
  assert.ok(turned.x < rest.x);
  assert.ok(turned.x > 0.3);
  const pitched = localLamp(0, 28, 0);
  assert.ok(pitched.y > rest.y);
});

test("the catch follows the deck slider from matte through shine to metallic", () => {
  assert.equal(finishResponse(0), 0);
  assert.equal(finishResponse(36), 0);
  assert.ok(Math.abs(finishResponse(52) - 0.36) < 0.001);
  assert.ok(finishResponse(60) > finishResponse(52));
  assert.ok(finishResponse(60) < 1);
  assert.equal(finishResponse(68), 1);
  assert.equal(finishResponse(100), 1);
});

test("matte has no glint, and metallic is exaggerated so the catch can be seen", () => {
  const matte = finishLight("Matte");
  const shine = finishLight("Shine");
  const metal = finishLight("Metallic");
  assert.equal(matte.gleam, 0);
  assert.equal(metal.gleam, 1);
  assert.ok(shine.gleam < metal.gleam);
  assert.ok(metal.span > shine.span);
  assert.ok(metal.shade > 0.6);
});
