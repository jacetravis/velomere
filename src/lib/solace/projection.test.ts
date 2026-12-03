import assert from "node:assert/strict";
import test from "node:test";
import { DEVICE_H, EDGE_WALL, HOUSING_OVERHANG, HOUSING_VISUAL_OVERHANG, SOCKET_GAP, controlLine, deviceGeometry, flushMountedLeft, projectionFrames, renderedLensBox, socketAgainstBubble, socketFrame, socketOnScreen } from "./projection.ts";
import { placeFromAnchor, placePanel } from "./anchor.ts";

test("the socket uses the same inset on either edge and the aperture matches the glass", () => {
  const frame = socketFrame();
  assert.equal(frame.overhang, HOUSING_OVERHANG);
  assert.equal(HOUSING_OVERHANG, 4);
  assert.equal(HOUSING_VISUAL_OVERHANG, 3);
  assert.equal(EDGE_WALL, 2);
  assert.equal(HOUSING_OVERHANG + EDGE_WALL, 6);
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

/** Mirrors the open-state Obsidian CSS: housing overhang, socket inset, and lens margins. */
function settledCenters(panel: { left: number; top: number; width: number; height: number }, edge: "left" | "right") {
  const rem = 16;
  const layout = 44;
  const housingH = 4.089 * rem;
  const socket = (4.089 - 0.9) * rem;
  const lens = socket * 55 / 69;
  const overhang = HOUSING_VISUAL_OVERHANG;
  const socketInset = HOUSING_OVERHANG + SOCKET_GAP;
  const box = renderedLensBox({ panel, edge, anchor: { width: layout, height: layout } });
  const marginLeft = edge === "right"
    ? layout - (socketInset - overhang) - socket / 2 - lens / 2
    : (socketInset - overhang) + socket / 2 - lens / 2;
  const marginTop = 0.36 * rem + layout - housingH / 2 - lens / 2;
  const lensCenter = { x: box.x + marginLeft + lens / 2, y: box.y + marginTop + lens / 2 };
  const housingLeft = panel.left - overhang;
  const housingRight = panel.left + panel.width + overhang;
  const housingBottom = panel.top + panel.height;
  const socketCenter = {
    x: edge === "right" ? housingRight - socketInset - socket / 2 : housingLeft + socketInset + socket / 2,
    y: housingBottom - housingH / 2 + 0.36 * rem,
  };
  return { lensCenter, socketCenter, box };
}

test("the open lens and socket share a center when the housing is free or constrained", () => {
  const cases = [
    { edge: "right" as const, anchor: { x: 200, y: 500, width: 44, height: 44, edge: "right" as const }, viewport: { width: 390, height: 800 }, insets: { top: 64, bottom: 0, left: 14, right: 19 }, panel: { width: 280, height: 350 } },
    { edge: "left" as const, anchor: { x: 40, y: 420, width: 44, height: 44, edge: "left" as const }, viewport: { width: 390, height: 800 }, insets: { top: 64, bottom: 0, left: 14, right: 19 }, panel: { width: 280, height: 350 } },
    { edge: "right" as const, anchor: { x: 338, y: 700, width: 44, height: 44, edge: "right" as const }, viewport: { width: 390, height: 844 }, insets: { top: 56, bottom: 0, left: 14, right: 19 }, panel: { width: 360, height: 350 } },
    { edge: "left" as const, anchor: { x: 0, y: 80, width: 44, height: 44, edge: "left" as const }, viewport: { width: 390, height: 844 }, insets: { top: 56, bottom: 12, left: 14, right: 19 }, panel: { width: 360, height: 420 } },
    { edge: "right" as const, anchor: { x: 700, y: 900, width: 44, height: 44, edge: "right" as const }, viewport: { width: 820, height: 1100 }, insets: { top: 72, bottom: 0, left: 24, right: 32 }, panel: { width: 520, height: 480 } },
    { edge: "left" as const, anchor: { x: 8, y: 640, width: 44, height: 44, edge: "left" as const }, viewport: { width: 768, height: 1024 }, insets: { top: 48, bottom: 0, left: 20, right: 20 }, panel: { width: 400, height: 350 } },
  ];
  for (const sample of cases) {
    const placed = placeFromAnchor({ anchor: sample.anchor, viewport: sample.viewport, insets: sample.insets, panel: sample.panel });
    const { lensCenter, socketCenter } = settledCenters(placed, sample.edge);
    assert.ok(Math.abs(lensCenter.x - socketCenter.x) <= 1, `x ${lensCenter.x} vs ${socketCenter.x}`);
    assert.ok(Math.abs(lensCenter.y - socketCenter.y) <= 1, `y ${lensCenter.y} vs ${socketCenter.y}`);
  }
});

test("an unconstrained housing does not move the saved lens box", () => {
  const anchor = { x: 180, y: 460, width: 44, height: 44, edge: "left" as const };
  const placed = placeFromAnchor({
    anchor,
    viewport: { width: 800, height: 900 },
    insets: { top: 48, bottom: 0, left: 14, right: 19 },
    panel: { width: 300, height: 320 },
  });
  const box = renderedLensBox({ panel: placed, edge: "left", anchor: { width: 44, height: 44 } });
  assert.equal(box.x, anchor.x);
  assert.equal(box.y, anchor.y);
});

test("a wall-mounted housing meets the viewport and keeps its size and lens center", () => {
  const anchorSize = { width: 44, height: 44 };
  const samples = [
    { edge: "right" as const, anchor: { x: 338, y: 640, ...anchorSize, edge: "right" as const }, viewport: { width: 390, height: 844 }, insets: { top: 56, bottom: 0, left: 14, right: 19 }, panel: { width: 357, height: 350 } },
    { edge: "left" as const, anchor: { x: 8, y: 640, ...anchorSize, edge: "left" as const }, viewport: { width: 390, height: 844 }, insets: { top: 56, bottom: 0, left: 14, right: 19 }, panel: { width: 357, height: 350 } },
    { edge: "right" as const, anchor: { x: 768, y: 900, ...anchorSize, edge: "right" as const }, viewport: { width: 820, height: 1100 }, insets: { top: 72, bottom: 0, left: 24, right: 32 }, panel: { width: 520, height: 480 } },
    { edge: "left" as const, anchor: { x: 8, y: 200, ...anchorSize, edge: "left" as const }, viewport: { width: 768, height: 1024 }, insets: { top: 48, bottom: 0, left: 20, right: 20 }, panel: { width: 400, height: 350 } },
  ];
  for (const sample of samples) {
    const floating = placeFromAnchor({ anchor: sample.anchor, viewport: sample.viewport, insets: sample.insets, panel: sample.panel });
    const docked = { ...placePanel({ anchor: sample.anchor, viewport: sample.viewport, insets: sample.insets, panel: sample.panel, narrow: true }), height: sample.panel.height };
    for (const placed of [floating, docked]) {
      const left = flushMountedLeft({ panel: placed, edge: sample.edge, viewportWidth: sample.viewport.width });
      const mounted = { ...placed, left };
      const housingOuter = sample.edge === "right" ? left + placed.width + HOUSING_VISUAL_OVERHANG : left - HOUSING_VISUAL_OVERHANG;
      const target = sample.edge === "right" ? sample.viewport.width : 0;
      assert.ok(Math.abs(housingOuter - target) <= 1);
      assert.equal(mounted.width, placed.width);
      assert.equal(mounted.height, placed.height);
      assert.equal(mounted.top, placed.top);
      const { lensCenter, socketCenter } = settledCenters(mounted, sample.edge);
      assert.ok(Math.abs(lensCenter.x - socketCenter.x) <= 1);
      assert.ok(Math.abs(lensCenter.y - socketCenter.y) <= 1);
    }
  }
});
