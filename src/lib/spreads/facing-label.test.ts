import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { facingLabel } from "./facing-label.ts";

test("a live quarter-turn is named, and anything else stays unknown", () => {
  assert.equal(facingLabel(0), "Upright");
  assert.equal(facingLabel(180), "Reversed");
  assert.equal(facingLabel(90), "Sideways");
  assert.equal(facingLabel(270), "Sideways");
  assert.equal(facingLabel(undefined), "Unknown");
  assert.equal(facingLabel(null), "Unknown");
  assert.equal(facingLabel(45), "Unknown");
  const page = readFileSync(new URL("../../components/spread-table.tsx", import.meta.url), "utf8");
  const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
  assert.equal(page.includes("Flip first card"), true);
  assert.equal(page.includes("spread-face-label"), true);
  assert.equal(page.includes("facingLabel(slot.revealed?.physicalAngle)"), true);
  const labelAt = page.indexOf("spread-face-label");
  const rotateAt = page.lastIndexOf("rotate:", labelAt);
  assert.ok(rotateAt >= 0 && rotateAt < labelAt);
  assert.equal(css.includes(".spread-face-label"), true);
  assert.equal(css.includes("max-width: min(9.5rem, 46vw)"), true);
  assert.equal(css.includes("white-space: normal"), true);
  assert.equal(css.includes("max-width: 390px"), true);
});
