import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { clampDrawerPull, drawerVelocity, settleDrawer } from "./drawer-gesture.ts";

test("a tap toggles, and a flick finishes open or closed", () => {
  assert.equal(settleDrawer({ pull: 4, span: 120, wander: 3, velocity: 0.1 }), "toggle");
  assert.equal(settleDrawer({ pull: 4, span: 120, wander: 6, velocity: 0.9 }), "toggle");
  assert.equal(settleDrawer({ pull: 10, span: 120, wander: 12, velocity: 0.9 }), "open");
  assert.equal(settleDrawer({ pull: 110, span: 120, wander: 28, velocity: -0.8 }), "close");
  assert.equal(settleDrawer({ pull: 20, span: 120, wander: 24, velocity: 0.7 }), "open");
});

test("a slow drag settles past the threshold and stays clamped", () => {
  assert.equal(settleDrawer({ pull: 70, span: 120, wander: 70, velocity: 0.1 }), "open");
  assert.equal(settleDrawer({ pull: 40, span: 120, wander: 40, velocity: 0 }), "close");
  assert.equal(settleDrawer({ pull: 120 * 0.42, span: 120, wander: 50, velocity: 0 }), "open");
  assert.equal(clampDrawerPull(-12, 80), 0);
  assert.equal(clampDrawerPull(200, 80), 80);
  assert.equal(clampDrawerPull(Number.NaN, 80), 0);
  assert.equal(clampDrawerPull(10, Number.NaN), 0);
  assert.equal(settleDrawer({ pull: Number.NaN, span: 0, wander: Number.NaN, velocity: Number.NaN }), "close");
});

test("flick speed uses the last brief window, not a long slow start", () => {
  assert.equal(drawerVelocity([{ y: 0, t: 0 }]), 0);
  assert.equal(drawerVelocity([{ y: 0, t: 0 }, { y: 4, t: 4 }]), 0);
  assert.equal(drawerVelocity([{ y: 0, t: 0 }, { y: 40, t: 40 }]), 1);
  const slowThenFlick = [
    { y: 0, t: 0 },
    { y: 30, t: 400 },
    { y: 30, t: 430 },
    { y: 70, t: 470 },
  ];
  assert.ok(drawerVelocity(slowThenFlick) > 0.55);
  assert.equal(drawerVelocity([{ y: Number.NaN, t: 0 }, { y: 10, t: 20 }]), 0);
});

test("table tools move into the drawer and the table lamp is left alone", () => {
  const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
  const table = readFileSync(new URL("../../components/reading-table.tsx", import.meta.url), "utf8");
  const spread = readFileSync(new URL("../../components/spread-table.tsx", import.meta.url), "utf8");
  const drawer = readFileSync(new URL("../../components/table-drawer.tsx", import.meta.url), "utf8");
  assert.match(css, /\.table-overhead::before \{[^}]*ellipse 400% 400% at 140% -30%/s);
  assert.match(css, /\.table-overhead::after \{[^}]*linear-gradient\(208deg, transparent 0%, transparent 48%, rgb\(var\(--lamp-cast\) \/ 0\.14\) 100%\)/s);
  assert.match(css, /\.marble-slab::before \{[^}]*height: 4px/s);
  assert.equal(table.includes("bottom-28 left-4"), false);
  assert.equal(table.includes("left: 8, bottom: 56"), false);
  assert.equal(spread.includes("Reset stack"), false);
  assert.equal(spread.includes("Save stack here"), false);
  assert.match(table, /<TableDrawer/);
  assert.equal(drawer.includes("Reset stack"), false);
  assert.equal(drawer.includes("Save stack here"), false);
  assert.match(drawer, />\s*Reset\s*</);
  assert.match(drawer, /const runTool = /);
  assert.equal((drawer.match(/onClick=\{\(\) => runTool\(/g) ?? []).length, 6);
  assert.equal((drawer.match(/onPointerDown=\{holdTool\}/g) ?? []).length, 7);
  assert.match(drawer, /table-drawer--foot/);
  assert.match(drawer, /Chat with Solace/);
  assert.match(css, /\.table-drawer--foot \{[^}]*bottom:\s*0/s);
  assert.match(css, /mask-image: linear-gradient\(to bottom, transparent 0, #000 1\.6rem\)/);
  assert.match(css, /\.table-drawer \{[^}]*clip-path:\s*inset\(0 -48px -48px -48px\)/s);
  assert.match(css, /\.table-drawer\.is-soft \{[^}]*blur\(2\.4px\)/s);
  assert.match(css, /\.table-drawer\.is-soft \.table-drawer-sheet \{[^}]*pointer-events:\s*none/s);
  assert.match(table, /soft=\{Boolean\(drawn && lifted && !spreadLaid\)\}/);
  assert.match(drawer, /inert=\{soft \|\| undefined\}/);
  assert.match(drawer, /rootRef/);
  assert.equal(drawer.includes('["--drawer-pull" as string]: "0px"'), true);
});
