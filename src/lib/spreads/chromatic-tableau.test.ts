import assert from "node:assert/strict";
import test from "node:test";
import { fittedSpread } from "./fit.ts";
import { factorySpreads } from "./store.ts";
import { positionRole } from "./stack.ts";

test("Chromatic Tableau is a nineteen-card grid with no place roles", () => {
  const found = factorySpreads().filter((spread) => spread.id === "std-chromatic-tableau");
  assert.equal(found.length, 1);
  const spread = found[0]!;
  assert.equal(spread.name, "Chromatic Tableau");
  assert.equal(spread.positions.length, 19);
  assert.equal(new Set(factorySpreads().map((item) => item.id)).size, factorySpreads().length);
  assert.deepEqual(spread.positions.map((position) => position.order), Array.from({ length: 19 }, (_, index) => index + 1));
  const rows = new Map<number, typeof spread.positions>();
  for (const position of spread.positions) {
    assert.equal(position.rotationDeg, 0);
    assert.equal(positionRole(position.name), "");
    assert.match(position.meaningApplication, /No separate place meaning/);
    const row = rows.get(position.y) ?? [];
    row.push(position);
    rows.set(position.y, row);
  }
  const bands = [...rows.keys()].sort((a, b) => a - b);
  assert.deepEqual(bands.map((y) => rows.get(y)!.length), [5, 5, 5, 4]);
  const pitches = bands.map((y) => {
    const xs = rows.get(y)!.map((position) => position.x).sort((a, b) => a - b);
    return xs.slice(1).map((x, index) => x - xs[index]);
  });
  for (const pitch of pitches) {
    assert.ok(pitch.every((step) => Math.abs(step - pitch[0]) < 1e-9));
    assert.ok(Math.abs(pitch[0] - pitches[0][0]) < 1e-9);
  }
  const first = rows.get(bands[0])!.map((position) => position.x);
  const last = rows.get(bands[3])!.map((position) => position.x);
  const mid = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
  assert.ok(Math.abs(mid(first) - mid(last)) < 1e-9);
  assert.ok(last[0] > Math.min(...first) && last[last.length - 1] < Math.max(...first));
  for (const [width, height, aspect] of [[390, 640, 0.62], [390, 640, 0.667], [1280, 800, 0.62], [768, 900, 0.667]] as const) {
    for (const margin of [8, 44]) {
      const laid = fittedSpread({ width, height, aspect, positions: spread.positions, margin });
      assert.ok(laid.cardWidth > 24, `${width}x${height} margin ${margin} collapsed to ${laid.cardWidth}`);
      const boxes = laid.positions.map((position) => ({
        x: position.x * width,
        y: position.y * height,
        hw: laid.cardWidth / 2,
        hh: laid.cardWidth / aspect / 2,
      }));
      for (let i = 0; i < boxes.length; i += 1) {
        for (let j = i + 1; j < boxes.length; j += 1) {
          const a = boxes[i];
          const b = boxes[j];
          const apart = Math.abs(a.x - b.x) >= a.hw + b.hw + 2 || Math.abs(a.y - b.y) >= a.hh + b.hh + 2;
          assert.equal(apart, true, `${width}x${height} cards ${i + 1} and ${j + 1} overlap`);
        }
      }
    }
  }
});
