import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { expandedPositions, fittedCardWidth, fittedSpread, projectFrame, unprojectFrame } from "./fit.ts";
import { displayPositionLabel, positionRole } from "./stack.ts";

type Spot = { id: string; x: number; y: number; rotationDeg: number; intentionalOverlapWith?: string[] };

function load(id: string): Spot[] {
  const data = JSON.parse(readFileSync(new URL("../../data/standard-spreads.json", import.meta.url), "utf8")) as {
    spreads: { id: string; positions: Spot[] }[];
  };
  const spread = data.spreads.find((item) => item.id === id);
  if (!spread) throw new Error(id);
  return spread.positions;
}

function separated(cardWidth: number, aspect: number, positions: Spot[], canvasW: number, canvasH: number) {
  const boxes = positions.map((position) => {
    const height = cardWidth / aspect;
    const turned = position.rotationDeg === 90 || position.rotationDeg === 270;
    return {
      ...position,
      x: position.x * canvasW,
      y: position.y * canvasH,
      hw: (turned ? height : cardWidth) / 2,
      hh: (turned ? cardWidth : height) / 2,
    };
  });
  for (const box of boxes) {
    assert.ok(box.x - box.hw >= 7, `${box.id} left`);
    assert.ok(box.x + box.hw <= canvasW - 7, `${box.id} right`);
    assert.ok(box.y - box.hh >= 7, `${box.id} top`);
    assert.ok(box.y + box.hh <= canvasH - 7, `${box.id} bottom`);
  }
  const excused = new Set<string>();
  for (const position of positions) {
    for (const other of position.intentionalOverlapWith ?? []) {
      const key = position.id < other ? `${position.id}|${other}` : `${other}|${position.id}`;
      excused.add(key);
    }
  }
  for (let i = 0; i < boxes.length; i += 1) {
    for (let j = i + 1; j < boxes.length; j += 1) {
      const a = boxes[i];
      const b = boxes[j];
      const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      if (excused.has(key)) continue;
      if (Math.hypot(positions[i].x - positions[j].x, positions[i].y - positions[j].y) < 0.02) continue;
      const apartX = Math.abs(a.x - b.x) >= a.hw + b.hw + 2;
      const apartY = Math.abs(a.y - b.y) >= a.hh + b.hh + 2;
      assert.ok(apartX || apartY, `${a.id} overlaps ${b.id}`);
    }
  }
}

test("the table fit uses the canvas and ignores the waiting stack", () => {
  const cases = [
    ["under-the-oak-method", 390, 640],
    ["under-the-oak-method", 1280, 800],
    ["std-celtic-cross", 390, 640],
    ["std-celtic-cross", 1280, 800],
    ["std-horseshoe", 390, 640],
    ["std-horseshoe", 1280, 800],
    ["std-mind-body-spirit", 390, 640],
    ["std-past-present-future", 1280, 720],
  ] as const;
  for (const [id, width, height] of cases) {
    const raw = load(id);
    const laid = fittedSpread({ width, height, aspect: 0.62, positions: raw });
    const previous = fittedCardWidth({
      width,
      height,
      aspect: 0.62,
      positions: expandedPositions(raw),
    });
    assert.ok(laid.cardWidth + 0.5 >= previous, `${id} ${width}x${height} shrank to ${laid.cardWidth} from ${previous}`);
    assert.ok(laid.cardWidth > 48, `${id} ${width}x${height} is still a thumbnail (${laid.cardWidth})`);
    separated(laid.cardWidth, 0.62, laid.positions, width, height);
    const again = fittedSpread({ width, height, aspect: 0.62, positions: raw });
    assert.equal(again.cardWidth, laid.cardWidth);
    const back = unprojectFrame(laid.positions[0].x, laid.positions[0].y, laid.frame);
    assert.ok(Math.abs(back.x - raw[0].x) < 0.02, `${id} frame did not preserve card 1`);
    const stack = projectFrame(0.5, 0.92, laid.frame);
    assert.ok(stack.x > 0 && stack.x < 1.4);
  }
});

test("oak chips name the group, and a long name becomes the position number", () => {
  assert.equal(positionRole("1 · Querent, hidden dreams, desires (2, 3)", "The querent, their hidden dreams, their desires"), "Querent");
  assert.equal(positionRole("4 · Obstacles in achieving their goals (5)", "Obstacles in achieving their goals"), "Obstacle");
  assert.equal(positionRole("6 · How to overcome the situation (7)", "How to overcome the situation"), "Resolution");
  assert.equal(displayPositionLabel(1, "Querent", 96, "Upright").text, "1 · Querent");
  assert.equal(displayPositionLabel(4, "Obstacle", 96, "Reversed").text, "4 · Obstacle");
  assert.equal(displayPositionLabel(4, "Obstacle", 96, "Reversed").turn, "rev");
  assert.equal(displayPositionLabel(6, "Resolution", 76, null).text, "6 · Resolution");
  assert.equal(displayPositionLabel(9, "Hopes and Fears", 72, "Upright").text, "9");
  assert.equal(displayPositionLabel(3, "Hidden Influence", 70, "Upright").text, "3");
  const page = readFileSync(new URL("../../components/spread-table.tsx", import.meta.url), "utf8");
  assert.equal(page.includes("fittedSpread"), true);
  assert.equal(page.includes("stackFootprint"), false);
});

test("a centered card stays near the middle of a tall table, and a row keeps even gaps", () => {
  const one = fittedSpread({
    width: 390,
    height: 720,
    aspect: 0.62,
    positions: [{ id: "only", x: 0.5, y: 0.5, rotationDeg: 0 }],
  });
  const center = projectFrame(0.5, 0.5, one.frame);
  assert.ok(Math.abs(center.x - 0.5) < 0.04, `one-card x ${center.x}`);
  assert.ok(Math.abs(center.y - 0.5) < 0.04, `one-card y ${center.y}`);
  const row = fittedSpread({
    width: 900,
    height: 520,
    aspect: 0.62,
    positions: [
      { id: "a", x: 0.2, y: 0.5, rotationDeg: 0 },
      { id: "b", x: 0.5, y: 0.5, rotationDeg: 0 },
      { id: "c", x: 0.8, y: 0.5, rotationDeg: 0 },
    ],
  });
  const placed = [0.2, 0.5, 0.8].map((x) => projectFrame(x, 0.5, row.frame));
  const gapAB = placed[1].x - placed[0].x;
  const gapBC = placed[2].x - placed[1].x;
  assert.ok(Math.abs(gapAB - gapBC) < 0.02, `${gapAB} vs ${gapBC}`);
  assert.ok(Math.abs((placed[0].x + placed[2].x) / 2 - 0.5) < 0.04);
  assert.ok(Math.abs(placed[0].y - placed[2].y) < 0.02);
});
