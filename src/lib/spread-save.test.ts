import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { confirmSavedSpread, nextCustomSpread, readDeviceSpreadRaw } from "./spread-save.ts";
import { lastWriteError } from "./storage-notice.ts";
import type { SpreadDefinition } from "./spreads/engine.ts";

const records = new Map<string, string>();
const writes: string[] = [];
let failWrites = false;
let replaceWith: string | null = null;
const storage = {
  getItem: (key: string) => records.get(key) ?? null,
  setItem: (key: string, value: string) => {
    writes.push(value);
    if (failWrites) {
      const error = new Error("full");
      error.name = "QuotaExceededError";
      throw error;
    }
    records.set(key, replaceWith ?? value);
  },
  removeItem: (key: string) => {
    records.delete(key);
  },
};
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });

function spread(name: string, revision = 2): SpreadDefinition {
  return {
    id: "my-kept",
    name,
    description: `${name} body`,
    openingQuestion: "What stays?",
    revision,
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

test("a stale draft revision does not win, and a different readback is not a save", () => {
  const next = nextCustomSpread({ custom: [spread("Alpha", 5)], customOrder: ["my-kept"] }, spread("Beta", 2));
  assert.equal(next.custom.length, 1);
  assert.equal(next.spread.revision, 6);
  assert.equal(next.spread.name, "Beta");
  const raw = JSON.stringify({ state: { custom: [next.spread] }, version: 0 });
  assert.equal(confirmSavedSpread(raw, next.spread).ok, true);
  const moved = { ...next.spread, positions: [{ ...next.spread.positions[0], x: 0.66, angleNotes: { ...next.spread.positions[0].angleNotes, "0": "A different note" } }] };
  assert.equal(confirmSavedSpread(JSON.stringify({ state: { custom: [moved] }, version: 0 }), next.spread).ok, false);
  assert.equal(confirmSavedSpread(JSON.stringify({ state: { custom: [next.spread] }, version: 0 }), moved).ok, false);
  const newer = JSON.stringify({ state: { custom: [{ ...next.spread, name: "Newer", revision: 9 }] }, version: 0 });
  assert.equal(confirmSavedSpread(newer, next.spread).ok, false);
  assert.equal(confirmSavedSpread("{", next.spread).ok, false);
});

test("custom spread Save uses one store write, keeps the draft on failure, and will not overwrite a newer value", async () => {
  records.clear();
  writes.length = 0;
  failWrites = false;
  replaceWith = null;
  const { useSpreads } = await import("./spreads/store.ts");
  if (!useSpreads.persist.hasHydrated()) {
    await new Promise<void>((resolve) => {
      const stop = useSpreads.persist.onFinishHydration(() => {
        stop();
        resolve();
      });
    });
  }
  const session = { id: "live-reading", cards: [1] };
  const stored = spread("Alpha", 5);
  useSpreads.setState({
    custom: [stored],
    customOrder: [stored.id],
    activeSpreadId: "std-one-card",
    session: session as never,
  });
  const beforeWrites = writes.length;
  failWrites = true;
  const failed = useSpreads.getState().saveCustom(spread("Beta", 2));
  failWrites = false;
  assert.equal(failed.status, "failed");
  assert.equal(useSpreads.getState().custom[0]?.name, "Alpha");
  assert.equal(useSpreads.getState().custom[0]?.revision, 5);
  assert.equal(useSpreads.getState().session, session);
  assert.equal(writes.length, beforeWrites + 1);
  assert.equal(lastWriteError()?.error instanceof Error && (lastWriteError()?.error as Error).name, "QuotaExceededError");

  const saved = useSpreads.getState().saveCustom(spread("Beta", 2));
  assert.equal(saved.status, "saved");
  if (saved.status !== "saved") return;
  assert.equal(saved.spread.revision, 6);
  assert.equal(useSpreads.getState().custom.filter((item) => item.id === stored.id).length, 1);
  assert.equal(useSpreads.getState().custom[0]?.name, "Beta");
  assert.equal(useSpreads.getState().session, session);
  await useSpreads.persist.rehydrate();
  assert.equal(useSpreads.getState().custom[0]?.name, "Beta");
  assert.equal(useSpreads.getState().custom[0]?.revision, 6);
  assert.equal((useSpreads.getState().session as { id?: string } | null)?.id, "live-reading");
  const afterReload = useSpreads.getState().session;

  const marker = writes.length;
  replaceWith = JSON.stringify({
    state: { custom: [{ ...spread("Newer", 9), description: "Newer body" }], session: { id: "other-tab" } },
    version: 0,
  });
  const raced = useSpreads.getState().saveCustom(spread("Gamma", 2));
  replaceWith = null;
  assert.equal(raced.status, "failed");
  assert.equal(writes.length, marker + 1);
  assert.equal(records.get("solace-spreads"), JSON.stringify({
    state: { custom: [{ ...spread("Newer", 9), description: "Newer body" }], session: { id: "other-tab" } },
    version: 0,
  }));
  assert.equal(useSpreads.getState().custom[0]?.name, "Beta");
  assert.equal(useSpreads.getState().session, afterReload);

  const previous = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw Object.assign(new Error("denied"), { name: "SecurityError" });
    },
  });
  try {
    const denied = readDeviceSpreadRaw();
    assert.equal(denied.ok, false);
    const blocked = useSpreads.getState().saveCustom(spread("Denied", 2));
    assert.equal(blocked.status, "failed");
    assert.equal(useSpreads.getState().custom[0]?.name, "Beta");
    assert.equal(useSpreads.getState().session, afterReload);
  } finally {
    if (previous) Object.defineProperty(globalThis, "localStorage", previous);
  }
});

test("the custom spread Save control does not touch storage itself", () => {
  const page = readFileSync(new URL("../components/spread-editor.tsx", import.meta.url), "utf8");
  const branch = page.slice(page.indexOf("saveCustom(body)"), page.indexOf('setSaveNote("saved")'));
  assert.ok(branch.includes('result.status !== "saved"'));
  assert.ok(branch.indexOf('result.status !== "saved"') < branch.indexOf("setDirty(false)"));
  assert.equal(branch.includes("setDraft(structuredClone(result.spread))"), true);
  assert.equal(page.includes("localStorage"), false);
  assert.equal(page.includes("Saved on this device."), true);
  assert.equal(page.includes("Use Save to try again."), true);
});
