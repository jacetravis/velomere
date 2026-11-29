import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const files = [
  new URL("./catalog.ts", import.meta.url),
  new URL("./progress.ts", import.meta.url),
  new URL("./match.ts", import.meta.url),
  new URL("./types.ts", import.meta.url),
  new URL("../../components/tutorials/demo-stage.tsx", import.meta.url),
  new URL("../../components/tutorials/tutorial-player.tsx", import.meta.url),
];

const forbidden = [
  "@/lib/journal/store",
  "@/lib/physical-deck",
  "@/lib/solace",
  "@/lib/encounters/server",
  "@/lib/archive",
  "localStorage.setItem(\"lumen",
  "localStorage.setItem(\"solace-cut",
  "localStorage.setItem(\"solace-shuffle",
];

test("guides do not import live deck, journal, solace, or encounter writers", () => {
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    for (const needle of forbidden) {
      assert.equal(source.includes(needle), false, `${file.pathname} mentions ${needle}`);
    }
  }
});

test("tutorial progress writes only its own storage key", () => {
  const progress = readFileSync(new URL("./progress.ts", import.meta.url), "utf8");
  assert.match(progress, /solace-tutorials-v1/);
  assert.equal(progress.includes("localStorage.setItem"), false);
  assert.match(progress, /storage\.setItem\(TUTORIAL_STORAGE_KEY/);
});
