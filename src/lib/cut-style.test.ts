import assert from "node:assert/strict";
import test from "node:test";
import { CUT_STYLES, cutAim } from "./cut-style.ts";

test("each cut style aims differently, and each one moves as the finger travels the deck", () => {
  for (const depth of [0.2, 0.8]) {
    const signatures = CUT_STYLES.map((style) => JSON.stringify(cutAim(style.id, depth, 1)));
    assert.equal(new Set(signatures).size, CUT_STYLES.length);
  }
  for (const style of CUT_STYLES) {
    const high = cutAim(style.id, 0.15, 1);
    const low = cutAim(style.id, 0.85, 1);
    assert.notDeepEqual(
      [high.lift, high.aside, high.follow, high.tilt],
      [low.lift, low.aside, low.follow, low.tilt],
      style.id,
    );
    for (const aim of [high, low]) {
      assert.ok(aim.lift <= 26 && aim.lift >= -2, style.id);
      assert.ok(Math.abs(aim.aside) <= 18, style.id);
      assert.ok(Math.abs(aim.follow) <= 12, style.id);
      assert.ok(Math.abs(aim.tilt) <= 18, style.id);
    }
  }
});
