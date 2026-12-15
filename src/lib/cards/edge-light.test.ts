import assert from "node:assert/strict";
import test from "node:test";
import { edgeLightDot, finishLight, localLamp } from "./edge-light.ts";

const top = { x: 0, y: -1, z: 0 };
const bottom = { x: 0, y: 1, z: 0 };
const left = { x: -1, y: 0, z: 0 };
const right = { x: 1, y: 0, z: 0 };
const front = { x: 0, y: 0, z: 1 };
const back = { x: 0, y: 0, z: -1 };

test("a fixed lamp lights the top edge and the face, not the back or the bottom", () => {
  assert.ok(edgeLightDot(top, 0, 0, 0) > 0.7);
  assert.ok(edgeLightDot(front, 0, 0, 0) > 0.6);
  assert.ok(edgeLightDot(bottom, 0, 0, 0) < -0.7);
  assert.ok(edgeLightDot(back, 0, 0, 0) < -0.6);
  assert.ok(Math.abs(edgeLightDot(left, 0, 0, 0)) < 1e-9);
  assert.ok(Math.abs(edgeLightDot(right, 0, 0, 0)) < 1e-9);
});

test("turning the card moves the catch to the edge that faces the lamp", () => {
  assert.ok(edgeLightDot(left, 40, 0, 0) > edgeLightDot(right, 40, 0, 0));
  assert.ok(edgeLightDot(back, 180, 0, 0) > edgeLightDot(front, 180, 0, 0));
  assert.ok(edgeLightDot(back, 0, 0, 180) > 0.6);
  assert.ok(edgeLightDot(front, 0, 0, 180) < -0.6);
  assert.ok(edgeLightDot(top, 0, 0, 180) > 0.7);
});

test("the highlight travels toward the edge that faces the lamp", () => {
  const rest = localLamp(0, 0, 0);
  assert.ok(Math.abs(rest.x) < 1e-9);
  assert.ok(rest.y < -0.7);
  const turned = localLamp(40, 0, 0);
  assert.ok(turned.x < rest.x);
  const pitched = localLamp(0, 28, 0);
  assert.ok(pitched.y > rest.y);
});

test("matte has no glint, and metallic keeps a narrower one than shine", () => {
  const matte = finishLight("Matte");
  const shine = finishLight("Shine");
  const metal = finishLight("Metallic");
  assert.equal(matte.gleam, 0);
  assert.ok(shine.gleam < metal.gleam);
  assert.ok(metal.gleam <= 0.85);
  assert.ok(metal.span < shine.span);
  assert.ok(matte.shade < metal.shade);
});
