import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_ANCHOR,
  dragExceeded,
  nudgeAnchor,
  parseAnchor,
  placeAnchor,
  placeFromAnchor,
  placePanel,
  preferenceFromPoint,
  fullWidthRest,
} from "./anchor.ts";

const viewport = { width: 390, height: 800 };
const insets = { top: 68, right: 12, bottom: 84, left: 12 };
const anchor = { width: 48, height: 48 };

test("a drag settles to an edge without treating the gesture as a tap, and the preference survives a keyboard", () => {
  assert.equal(dragExceeded(2, 3), false);
  assert.equal(dragExceeded(12, 0), true);
  const from = preferenceFromPoint({ x: 20, y: 300, viewport, insets, anchor });
  assert.equal(from.edge, "left");
  const placed = placeAnchor({ preference: from, viewport, insets, anchor });
  assert.equal(placed.x, insets.left);
  const keyboard = placeAnchor({ preference: from, viewport, insets: { ...insets, bottom: 84 + 320 }, anchor });
  assert.ok(keyboard.y + anchor.height <= viewport.height - (84 + 320) + 0.5);
  assert.equal(from.along, preferenceFromPoint({ x: 20, y: 300, viewport, insets, anchor }).along);
  const reset = nudgeAnchor({ edge: "left", along: 0.2 }, "Home");
  assert.deepEqual(reset, DEFAULT_ANCHOR);
  const lower = nudgeAnchor(DEFAULT_ANCHOR, "ArrowUp");
  assert.equal(lower?.edge, "right");
  assert.ok((lower?.along ?? 1) < 1);
});

test("the open panel tucks the bubble onto its lower corner instead of leaving a gap under the thread", () => {
  const low = placeAnchor({ preference: DEFAULT_ANCHOR, viewport, insets, anchor });
  const wide = placePanel({
    anchor: { ...low, ...anchor, edge: "right" },
    viewport: { width: 900, height: 800 },
    insets: { top: insets.top, bottom: insets.bottom },
    panel: { width: 384, height: 260 },
    narrow: false,
  });
  assert.equal(wide.placement, "overlay");
  assert.ok(wide.top < low.y);
  assert.ok(wide.top + 260 >= low.y + anchor.height);
  assert.ok(wide.top + 260 - (wide.bubble.y + anchor.height) <= 8);
  const sheet = placePanel({
    anchor: { ...low, ...anchor, edge: "right" },
    viewport,
    insets: { top: insets.top, bottom: insets.bottom },
    panel: { width: 384, height: 220 },
    narrow: true,
  });
  assert.equal(sheet.placement, "overlay");
  assert.ok(sheet.bubble.y + anchor.height <= sheet.top + 220);
  assert.ok(sheet.top + 220 - (sheet.bubble.y + anchor.height) <= 8);
  assert.ok(sheet.bubble.x + anchor.width <= sheet.left + sheet.width);
  assert.ok(sheet.left >= 8);
  assert.ok(sheet.left + sheet.width <= viewport.width - 8);
  const stored = parseAnchor({ edge: "left", along: 2 });
  assert.equal(stored.edge, "left");
  assert.equal(stored.along, 1);
  assert.deepEqual(parseAnchor(null), DEFAULT_ANCHOR);
});

test("a high anchor still keeps the open bubble on the panel's lower corner", () => {
  const high = placeAnchor({ preference: { edge: "right", along: 0 }, viewport, insets, anchor });
  const panel = placePanel({
    anchor: { ...high, ...anchor, edge: "right" },
    viewport,
    insets: { top: insets.top, bottom: insets.bottom },
    panel: { width: 384, height: 220 },
    narrow: true,
  });
  assert.equal(panel.placement, "overlay");
  assert.ok(panel.bubble.y > high.y);
  assert.ok(panel.top + 220 - (panel.bubble.y + anchor.height) <= 8);
  assert.ok(panel.bubble.y >= panel.top);
  assert.ok(panel.left >= 8);
  assert.ok(panel.left + panel.width <= viewport.width - 8);
});

test("with no page inset the open panel can sit on the top and bottom edges", () => {
  const screen = { width: 390, height: 800 };
  const bubble = { width: 40, height: 40 };
  const edge = { top: 0, right: 8, bottom: 0, left: 8 };
  const low = placeAnchor({ preference: DEFAULT_ANCHOR, viewport: screen, insets: edge, anchor: bubble });
  assert.ok(low.y + bubble.height >= screen.height - 1);
  const open = placePanel({
    anchor: { ...low, ...bubble, edge: "right" },
    viewport: screen,
    insets: { top: 0, bottom: 0 },
    panel: { width: 384, height: 260 },
    narrow: true,
  });
  assert.ok(Math.abs(open.top + 260 - screen.height) <= 1);
  const high = placeAnchor({ preference: { edge: "right", along: 0 }, viewport: screen, insets: edge, anchor: bubble });
  assert.ok(high.y <= 1);
  const raised = placePanel({
    anchor: { ...high, ...bubble, edge: "right" },
    viewport: screen,
    insets: { top: 0, bottom: 0 },
    panel: { width: 384, height: 260 },
    narrow: true,
  });
  assert.ok(raised.top <= 1);
});

test("a panel narrower than 160px stays inside the requested side gaps", () => {
  const placed = placePanel({
    anchor: { x: 8, y: 400, width: 44, height: 44, edge: "left" },
    viewport: { width: 120, height: 400 },
    insets: { top: 0, bottom: 0, left: 14, right: 19 },
    panel: { width: 300, height: 180 },
    narrow: true,
  });
  assert.ok(placed.left >= 14);
  assert.ok(placed.left + placed.width <= 120 - 19);
});

test("a resting full-width window locks to the floor and keeps the lens on its edge", () => {
  const right = fullWidthRest({
    viewport: { width: 390, height: 800 },
    topInset: 48,
    height: 255,
    edge: "right",
    anchor: { width: 44, height: 44 },
  });
  assert.equal(right.left, 0);
  assert.equal(right.width, 390);
  assert.equal(right.top + right.height, 800);
  assert.equal(right.height, 255);
  assert.deepEqual(right.bubble, { x: 346, y: 756 });
  const left = fullWidthRest({
    viewport: { width: 390, height: 800 },
    topInset: 48,
    height: 900,
    edge: "left",
    anchor: { width: 44, height: 44 },
  });
  assert.equal(left.height, 752);
  assert.equal(left.top, 48);
  assert.equal(left.bubble.x, 0);
  assert.equal(left.bubble.y, left.top + left.height - 44);
});

test("opening beside the bubble does not move it, on either edge", () => {
  const bubble = { x: 300, y: 640, width: 44, height: 44, edge: "right" as const };
  const right = placeFromAnchor({
    anchor: bubble,
    viewport: { width: 390, height: 800 },
    insets: { top: 48, bottom: 0, left: 14, right: 19 },
    panel: { width: 340, height: 350 },
  });
  assert.deepEqual(right.bubble, { x: 300, y: 640 });
  assert.equal(right.left + right.width, 344);
  assert.equal(right.top + right.height, 684);
  const left = placeFromAnchor({
    anchor: { x: 16, y: 200, width: 44, height: 44, edge: "left" },
    viewport: { width: 390, height: 800 },
    insets: { top: 48, bottom: 0, left: 14, right: 19 },
    panel: { width: 340, height: 350 },
  });
  assert.equal(left.bubble.x, 16);
  assert.equal(left.left, 16);
  assert.ok(left.left + left.width <= 390 - 19);
});
