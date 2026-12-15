import assert from "node:assert/strict";
import test from "node:test";
import {
  FACETS_PER_CORNER,
  STOCK_DEPTH,
  cornerFacets,
  facePlanes,
  spinForOutward,
  straightWallInset,
  wallSeam,
} from "./slab-geometry.ts";

test("the drawn card keeps the diagnostic thickness and matching faces", () => {
  const planes = facePlanes();
  assert.equal(planes.depth, STOCK_DEPTH);
  assert.equal(STOCK_DEPTH, 18);
  assert.ok(Math.abs(planes.frontZ - 9.35) < 1e-9);
  assert.ok(Math.abs(planes.backZ + 9.35) < 1e-9);
  assert.ok(Math.abs(planes.faceGap - 18.7) < 1e-9);
  assert.ok(Math.abs(planes.frontZ + planes.backZ) < 1e-9);
});

test("spin aims the outward normal after the edge is stood up", () => {
  assert.ok(Math.abs(spinForOutward(0, 1)) < 1e-6);
  assert.ok(Math.abs(spinForOutward(-1, 0) - 90) < 1e-6);
  assert.ok(Math.abs(spinForOutward(1, 0) + 90) < 1e-6);
  assert.ok(Math.abs(Math.abs(spinForOutward(0, -1)) - 180) < 1e-6);
});

test("corners are closed facets, not another stack of card faces", () => {
  const radius = 12;
  const pieces = cornerFacets(radius);
  assert.equal(pieces.length, FACETS_PER_CORNER * 4);
  const span = pieces[0]?.span ?? 0;
  assert.ok(span < radius);
  assert.ok(span > 0);
  const delta = Math.PI / 2 / FACETS_PER_CORNER;
  const half = Math.atan(span / 2 / radius);
  assert.ok(half > delta / 2);
  for (const piece of pieces) {
    assert.ok(Math.abs(Math.hypot(piece.nx, piece.ny) - 1) < 1e-6);
    assert.ok(piece.alongX >= -1e-6 && piece.alongX <= radius + 1e-6);
    assert.ok(piece.alongY >= -1e-6 && piece.alongY <= radius + 1e-6);
    assert.ok(Number.isFinite(piece.spin));
  }
  const tl = pieces.filter((piece) => piece.corner === "tl");
  assert.ok(Math.abs((tl[0]?.nx ?? 0) + 1) < 0.2);
  assert.ok(Math.abs((tl.at(-1)?.ny ?? 0) + 1) < 0.2);
  const tr = pieces.find((piece) => piece.id === "tr-0");
  assert.ok((tr?.nx ?? 0) > 0.9);
});

test("straight walls stop before the rounded corner", () => {
  assert.ok(straightWallInset(12) > 10);
  assert.ok(straightWallInset(12) < 12);
  assert.equal(straightWallInset(0), 0);
  assert.equal(wallSeam(0), 0);
  assert.equal(cornerFacets(0).length, 0);
  assert.equal(cornerFacets(Number.NaN).length, 0);
  const inset = straightWallInset(7);
  assert.ok(inset + wallSeam(7) <= 7 + 1e-9);
});
