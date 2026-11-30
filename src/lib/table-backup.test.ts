import assert from "node:assert/strict";
import test from "node:test";
import { cutStyle } from "./cut-style.ts";
import { applyTableLibrary, parseTableLibrary } from "./table-backup.ts";
import { themeId } from "./themes.ts";

const memory = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
  },
});
Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: { documentElement: { dataset: {} as Record<string, string> } },
});

test("an older table backup without the new fields changes nothing", () => {
  const parsed = parseTableLibrary({ readings: [], includeReversals: true });
  assert.deepEqual(parsed, {});
});

test("a table backup keeps the cut, the theme, the overlay, and a custom spread", () => {
  const parsed = parseTableLibrary({
    theme: "rite",
    cutStyle: "hop",
    spreadOverlay: "off",
    spreads: {
      activeSpreadId: "mine-one",
      standardOrder: ["std-one-card", "not-a-spread"],
      customOrder: ["mine-one"],
      sectionOrder: ["my-spreads", "standard", "standard"],
      overlays: {
        "std-one-card": {
          id: "std-one-card",
          name: "One, rewritten",
          description: "A private note",
          openingQuestion: "What is here?",
          revision: 3,
          positions: [
            {
              id: "pos-1",
              order: 4,
              name: "Heart",
              question: "Where?",
              meaningApplication: "The card's own meaning.",
              x: 0.2,
              y: 1.4,
              rotationDeg: 90,
              zIndex: 2,
              angleNotes: { "0": "up", "90": "", "180": "down", "270": "" },
            },
          ],
        },
        "made-up": { id: "made-up", name: "No", positions: [{ id: "x", name: "X" }] },
      },
      custom: [
        {
          id: "mine-one",
          name: "Hearth",
          description: "",
          openingQuestion: "What remains?",
          revision: 2,
          tile: "/spreads/one-card.svg",
          positions: [
            {
              id: "hearth",
              name: "Hearth",
              question: "Home?",
              meaningApplication: "",
              x: 0.5,
              y: 0.5,
              rotationDeg: 180,
              zIndex: 1,
              angleNotes: { "0": "", "90": "", "180": "", "270": "" },
            },
          ],
        },
      ],
    },
  });
  assert.equal(parsed.theme, "rite");
  assert.equal(parsed.cutStyle, "hop");
  assert.equal(parsed.spreadOverlay, "off");
  assert.equal(parsed.spreads?.overlays["std-one-card"]?.name, "One, rewritten");
  assert.equal(parsed.spreads?.overlays["std-one-card"]?.positions[0]?.y, 1);
  assert.equal(parsed.spreads?.overlays["made-up"], undefined);
  assert.equal(parsed.spreads?.custom[0]?.name, "Hearth");
  assert.equal(parsed.spreads?.custom[0]?.positions[0]?.rotationDeg, 180);
  assert.deepEqual(parsed.spreads?.standardOrder, ["std-one-card"]);
  assert.deepEqual(parsed.spreads?.sectionOrder, ["my-spreads", "standard"]);
  assert.equal(parsed.spreads?.activeSpreadId, "mine-one");

  applyTableLibrary(parsed);
  assert.equal(themeId(), "rite");
  assert.equal(cutStyle(), "hop");
  assert.equal(memory.get("solace-spread-overlay"), "off");
});
