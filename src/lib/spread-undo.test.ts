import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { bindSpreadUndoToast, deleteCustomSpread, noteSpreadUndo, notedSpreadUndo, undoCustomSpread, type SpreadShelf } from "./spread-undo.ts";
import type { SpreadDefinition } from "./spreads/engine.ts";

const memory = new Map<string, string>();
const storage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => {
    memory.set(key, value);
  },
  removeItem: (key: string) => {
    memory.delete(key);
  },
};
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });

function spread(id: string, name: string): SpreadDefinition {
  return {
    id,
    name,
    description: `${name} body`,
    openingQuestion: "What stays?",
    revision: 2,
    categoryId: "my-spreads",
    tile: "/spreads/one-card.svg",
    positions: [
      {
        id: `${id}-p`,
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

function shelf(ids: string[], active: string, session: { id: string }): SpreadShelf {
  return {
    custom: ids.map((id) => spread(id, id)),
    customOrder: [...ids],
    activeSpreadId: active,
    session,
  };
}

test("a custom spread delete restores that id and order once, and a second undo does nothing", () => {
  const session = { id: "live-reading" };
  const consent = { card: "kept" };
  const removed = deleteCustomSpread(shelf(["a", "b", "c"], "b", session), "b", "std-one-card");
  assert.ok(removed.undo);
  assert.deepEqual(removed.shelf.customOrder, ["a", "c"]);
  assert.equal(removed.shelf.activeSpreadId, "std-one-card");
  assert.equal(removed.shelf.session, session);
  const edited = {
    ...removed.shelf,
    custom: removed.shelf.custom.map((item) => (item.id === "a" ? { ...item, name: "Edited A" } : item)),
  };
  noteSpreadUndo(removed.undo);
  const restored = undoCustomSpread(edited, removed.undo.token);
  assert.equal(restored.restored, true);
  assert.deepEqual(restored.shelf.customOrder, ["a", "b", "c"]);
  assert.equal(restored.shelf.custom.find((item) => item.id === "a")?.name, "Edited A");
  assert.equal(restored.shelf.custom.find((item) => item.id === "b")?.description, "b body");
  assert.equal(restored.shelf.custom.find((item) => item.id === "b")?.positions[0]?.id, "b-p");
  assert.equal(restored.shelf.activeSpreadId, "b");
  assert.equal(restored.shelf.session, session);
  assert.equal(undoCustomSpread(restored.shelf, removed.undo.token).restored, false);
  assert.equal(restored.shelf.custom.filter((item) => item.id === "b").length, 1);
  assert.deepEqual(consent, { card: "kept" });
});

test("undo does not overwrite a spread that reappeared, and a missing delete is not an undo", () => {
  const session = { id: "live-reading" };
  const removed = deleteCustomSpread(shelf(["a", "b"], "a", session), "b", "std-one-card");
  assert.ok(removed.undo);
  noteSpreadUndo(removed.undo);
  const conflict = {
    ...removed.shelf,
    custom: [...removed.shelf.custom, { ...removed.undo.spread, description: "A newer edit" }],
    customOrder: [...removed.shelf.customOrder, "b"],
  };
  const refused = undoCustomSpread(conflict, removed.undo.token);
  assert.equal(refused.restored, false);
  assert.equal(refused.shelf, conflict);
  assert.equal(refused.shelf.custom.find((item) => item.id === "b")?.description, "A newer edit");
  assert.equal(refused.shelf.session, session);
  assert.equal(notedSpreadUndo(), null);
  const missing = deleteCustomSpread(shelf(["a"], "a", session), "gone", "std-one-card");
  assert.equal(missing.undo, null);
  assert.equal(missing.shelf.customOrder.join(), "a");
});

test("an older removal token cannot spend or replace the current one", () => {
  const session = { id: "live-reading" };
  const first = deleteCustomSpread(shelf(["a", "b", "c"], "a", session), "a", "std-one-card");
  const second = deleteCustomSpread(first.shelf, "c", "std-one-card");
  assert.ok(first.undo && second.undo);
  assert.notEqual(first.undo.token, second.undo.token);
  noteSpreadUndo(first.undo);
  noteSpreadUndo(second.undo);
  const stale = undoCustomSpread(second.shelf, first.undo.token);
  assert.equal(stale.restored, false);
  assert.equal(stale.shelf, second.shelf);
  assert.equal(notedSpreadUndo()?.token, second.undo.token);
  const current = undoCustomSpread(second.shelf, second.undo.token);
  assert.equal(current.restored, true);
  assert.deepEqual(current.shelf.customOrder, ["b", "c"]);
  assert.equal(current.shelf.custom.some((item) => item.id === "a"), false);
  assert.equal(current.shelf.session, session);
  const again = deleteCustomSpread(current.shelf, "c", "std-one-card");
  assert.ok(again.undo);
  again.undo.spread.description = "second body";
  noteSpreadUndo(again.undo);
  const oldAgain = undoCustomSpread(again.shelf, second.undo.token);
  assert.equal(oldAgain.restored, false);
  assert.equal(notedSpreadUndo()?.token, again.undo.token);
  const latest = undoCustomSpread(again.shelf, again.undo.token);
  assert.equal(latest.restored, true);
  assert.equal(latest.shelf.custom.find((item) => item.id === "c")?.description, "second body");
});

test("a reorder with no clear neighbors is left alone, and a new reading keeps its active spread", () => {
  const session = { id: "live-reading" };
  const removed = deleteCustomSpread(shelf(["a", "b", "c"], "b", session), "b", "std-one-card");
  assert.ok(removed.undo);
  noteSpreadUndo(removed.undo);
  const reordered = { ...removed.shelf, customOrder: ["a", "x", "c"] };
  const blocked = undoCustomSpread(reordered, removed.undo.token);
  assert.equal(blocked.restored, false);
  assert.equal(blocked.shelf, reordered);
  const again = deleteCustomSpread(shelf(["a", "b", "c"], "b", session), "b", "std-one-card");
  assert.ok(again.undo);
  noteSpreadUndo(again.undo);
  const nextReading = { id: "next-reading" };
  const moved = { ...again.shelf, activeSpreadId: "std-one-card", session: nextReading };
  const kept = undoCustomSpread(moved, again.undo.token);
  assert.equal(kept.restored, true);
  assert.deepEqual(kept.shelf.customOrder, ["a", "b", "c"]);
  assert.equal(kept.shelf.activeSpreadId, "std-one-card");
  assert.equal(kept.shelf.session, nextReading);
});

test("a newer toast dismisses the older one and the button keeps its own token", () => {
  const dismissed: Array<string | number> = [];
  const shown: string[] = [];
  bindSpreadUndoToast("one", (token) => {
    shown.push(token);
    return "toast-one";
  }, (id) => dismissed.push(id));
  bindSpreadUndoToast("two", (token) => {
    shown.push(token);
    return "toast-two";
  }, (id) => dismissed.push(id));
  assert.deepEqual(shown, ["one", "two"]);
  assert.deepEqual(dismissed, ["toast-one"]);
  const page = readFileSync(new URL("../components/spread-detail.tsx", import.meta.url), "utf8");
  assert.equal(page.includes("undoRemovedCustom(current)"), true);
  assert.equal(page.includes("bindSpreadUndoToast"), true);
  assert.equal(page.includes("undoRemovedCustom()"), false);
  assert.equal(page.includes("toast.dismiss"), true);
});

test("the saved spread list drops the record and undo writes it back without a bin or a new reading", async () => {
  memory.delete("solace-spreads");
  const { useSpreads } = await import("./spreads/store.ts");
  if (!useSpreads.persist.hasHydrated()) {
    await new Promise<void>((resolve) => {
      const stop = useSpreads.persist.onFinishHydration(() => {
        stop();
        resolve();
      });
    });
  }
  const session = { id: "live-reading", cards: [4, 9] };
  const first = spread("keep-a", "Alpha");
  const second = spread("keep-b", "Beta");
  const third = spread("keep-c", "Gamma");
  useSpreads.setState({
    custom: [first, second, third],
    customOrder: [first.id, second.id, third.id],
    activeSpreadId: second.id,
    session: session as never,
  });
  const token = useSpreads.getState().removeCustom(second.id);
  assert.equal(typeof token, "string");
  assert.equal(useSpreads.getState().removeCustom(second.id), false);
  assert.deepEqual(useSpreads.getState().customOrder, [first.id, third.id]);
  assert.equal(useSpreads.getState().activeSpreadId, "std-one-card");
  assert.equal(useSpreads.getState().session, session);
  const deleted = JSON.parse(memory.get("solace-spreads") ?? "{}") as { state?: Record<string, unknown> };
  assert.equal(JSON.stringify(deleted.state?.custom ?? "").includes(second.id), false);
  assert.equal(JSON.stringify(deleted).includes("undo"), false);
  assert.equal(JSON.stringify(deleted.state?.session ?? "").includes("live-reading"), true);
  useSpreads.setState({
    custom: useSpreads.getState().custom.map((item) => (item.id === first.id ? { ...item, name: "Edited Alpha" } : item)),
  });
  assert.equal(useSpreads.getState().undoRemovedCustom("not-this-removal"), false);
  assert.equal(useSpreads.getState().custom.some((item) => item.id === second.id), false);
  assert.equal(useSpreads.getState().undoRemovedCustom(token as string), true);
  assert.equal(useSpreads.getState().undoRemovedCustom(token as string), false);
  const back = useSpreads.getState();
  assert.deepEqual(back.customOrder, [first.id, second.id, third.id]);
  assert.equal(back.custom.find((item) => item.id === first.id)?.name, "Edited Alpha");
  assert.equal(back.custom.find((item) => item.id === second.id)?.description, "Beta body");
  assert.equal(back.custom.find((item) => item.id === second.id)?.positions[0]?.id, "keep-b-p");
  assert.equal(back.activeSpreadId, second.id);
  assert.equal(back.session, session);
  const saved = JSON.parse(memory.get("solace-spreads") ?? "{}") as { state?: { custom?: { id: string }[]; customOrder?: string[]; session?: { id: string } } };
  assert.deepEqual(saved.state?.customOrder, [first.id, second.id, third.id]);
  assert.equal(saved.state?.session?.id, "live-reading");
  assert.equal(JSON.stringify(saved).includes("undo"), false);
  assert.equal(back.custom.filter((item) => item.id === second.id).length, 1);
  const older = useSpreads.getState().removeCustom(first.id);
  const newer = useSpreads.getState().removeCustom(third.id);
  assert.notEqual(older, newer);
  assert.equal(useSpreads.getState().undoRemovedCustom(older as string), false);
  assert.equal(useSpreads.getState().custom.some((item) => item.id === third.id), false);
  assert.equal(useSpreads.getState().undoRemovedCustom(newer as string), true);
  assert.equal(useSpreads.getState().custom.some((item) => item.id === first.id), false);
  assert.equal(useSpreads.getState().custom.some((item) => item.id === third.id), true);
  assert.equal(useSpreads.getState().session, session);
});
