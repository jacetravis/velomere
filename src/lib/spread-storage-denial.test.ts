import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { notedSpreadUndo } from "./spread-undo.ts";
import type { SpreadDefinition } from "./spreads/engine.ts";

const box = new Map<string, string>();
let mode: "ok" | "denied" | "quota" = "ok";
const storage = {
  getItem: (key: string) => {
    if (mode === "denied") throw Object.assign(new Error("denied"), { name: "SecurityError" });
    return box.get(key) ?? null;
  },
  setItem: (key: string, value: string) => {
    if (mode === "denied") throw Object.assign(new Error("denied"), { name: "SecurityError" });
    if (mode === "quota") throw Object.assign(new Error("full"), { name: "QuotaExceededError" });
    box.set(key, value);
  },
  removeItem: (key: string) => {
    if (mode === "denied") throw Object.assign(new Error("denied"), { name: "SecurityError" });
    box.delete(key);
  },
};
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });

function spread(name: string): SpreadDefinition {
  return {
    id: "my-kept",
    name,
    description: `${name} body`,
    openingQuestion: "What stays?",
    revision: 2,
    categoryId: "my-spreads",
    tile: "/spreads/one-card.svg",
    positions: [
      {
        id: "my-kept-p",
        order: 1,
        name: "Place",
        question: "Ask",
        meaningApplication: `${name} meaning`,
        x: 0.2,
        y: 0.4,
        rotationDeg: 0,
        zIndex: 1,
        angleNotes: { "0": "up", "90": "side", "180": "rev", "270": "side" },
      },
    ],
  };
}

test("denied spread storage does not throw on a reading step, and delete, undo, and save do not claim success", async () => {
  box.set("solace-physical-v1:guest:4", "order-41-42-43");
  box.set("lumen-journal", "{\"readings\":[\"kept-journal\"]}");
  const { useSpreads } = await import("./spreads/store.ts");
  if (!useSpreads.persist.hasHydrated()) {
    await new Promise<void>((resolve) => {
      const stop = useSpreads.persist.onFinishHydration(() => {
        stop();
        resolve();
      });
    });
  }
  const kept = spread("Alpha");
  useSpreads.setState({ custom: [kept], customOrder: [kept.id], activeSpreadId: "std-one-card", session: null });
  const other = useSpreads.getState().standardOrder.find((id) => id !== "std-one-card");
  assert.ok(other);
  mode = "denied";
  assert.doesNotThrow(() => useSpreads.getState().setActive(other));
  assert.equal(useSpreads.getState().activeSpreadId, other);
  const session = useSpreads.getState().begin();
  const drawn = useSpreads.getState().draw("draw-denied", {
    deckId: 4,
    deckName: "Synthetic",
    cardId: 41,
    cardName: "Kept Stone",
    upright: "up",
    reversed: "down",
    imageUrl: null,
    keywords: "",
    suit: "cups",
    rank: "ace",
  });
  assert.equal(drawn.assignments.length, 1);
  assert.equal(drawn.assignments[0]?.cardName, "Kept Stone");
  assert.equal(useSpreads.getState().removeCustom(kept.id), false);
  assert.equal(useSpreads.getState().custom[0]?.name, "Alpha");
  assert.equal(notedSpreadUndo(), null);
  assert.equal(box.get("solace-physical-v1:guest:4"), "order-41-42-43");
  assert.equal(box.get("lumen-journal"), "{\"readings\":[\"kept-journal\"]}");
  mode = "ok";
  const token = useSpreads.getState().removeCustom(kept.id);
  assert.equal(typeof token, "string");
  assert.equal(useSpreads.getState().custom.some((item) => item.id === kept.id), false);
  mode = "denied";
  assert.equal(useSpreads.getState().undoRemovedCustom(token as string), false);
  assert.equal(useSpreads.getState().custom.some((item) => item.id === kept.id), false);
  assert.equal(notedSpreadUndo()?.token, token);
  mode = "ok";
  assert.equal(useSpreads.getState().undoRemovedCustom(token as string), true);
  assert.equal(useSpreads.getState().custom[0]?.name, "Alpha");
  mode = "quota";
  const failed = useSpreads.getState().saveCustom({ ...spread("Beta"), positions: [{ ...spread("Beta").positions[0], x: 0.77 }] });
  assert.equal(failed.status, "failed");
  if (failed.status === "failed") assert.equal(failed.error instanceof Error && failed.error.name, "QuotaExceededError");
  assert.equal(useSpreads.getState().custom[0]?.name, "Alpha");
  assert.equal(box.get("solace-spreads")?.includes("\"x\":0.77"), false);
  mode = "ok";
  const edited = spread("Beta");
  edited.positions[0].x = 0.33;
  edited.positions[0].y = 0.71;
  edited.positions[0].angleNotes["0"] = "north edge";
  const saved = useSpreads.getState().saveCustom(edited);
  assert.equal(saved.status, "saved");
  await useSpreads.persist.rehydrate();
  const back = useSpreads.getState().custom.find((item) => item.id === kept.id);
  assert.equal(back?.name, "Beta");
  assert.equal(back?.positions[0]?.x, 0.33);
  assert.equal(back?.positions[0]?.y, 0.71);
  assert.equal(back?.positions[0]?.angleNotes["0"], "north edge");
  assert.equal(back?.positions[0]?.id, "my-kept-p");
  assert.equal(box.get("solace-physical-v1:guest:4"), "order-41-42-43");
  assert.equal(box.get("lumen-journal"), "{\"readings\":[\"kept-journal\"]}");
  assert.equal(session.id.length > 0, true);
  const page = readFileSync(new URL("../components/spread-detail.tsx", import.meta.url), "utf8");
  const start = page.indexOf("const token = removeCustom");
  const branch = page.slice(start, page.indexOf("bindSpreadUndoToast", start));
  assert.ok(branch.indexOf("if (!token)") < branch.indexOf("navigate("));
  assert.equal(page.includes("That spread was not removed."), true);
});
