import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { confirmedSnapshotName, openSavedReading, visibleSnapshotLines, type NamedReading } from "./reading-snapshot.ts";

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
Object.assign(globalThis, { addEventListener() {}, removeEventListener() {} });
Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: { addEventListener() {}, visibilityState: "visible", documentElement: { dataset: {} } },
});

function card(patch: Partial<NamedReading>): NamedReading {
  return {
    id: "reading-1",
    cardId: 7,
    cardName: "The Moon",
    orientation: "reversed",
    notes: "",
    meaningSnapshot: "A recorded meaning",
    deckId: 4,
    ...patch,
  };
}

test("reopening a saved reading uses its existing name and does not invent a card link", () => {
  const single = card({});
  const opened = openSavedReading(single);
  assert.equal(opened.name, "The Moon");
  assert.equal(opened.lines[0]?.angle, 180);
  assert.deepEqual(opened.link, { deckId: 4, cardId: 7 });
  assert.equal(opened.missing, null);
  const unlinked = openSavedReading(card({ cardId: 0, deckId: null }));
  assert.equal(unlinked.link, null);
  assert.equal(unlinked.missing, "This saved reading does not link to a card.");
  const spread = openSavedReading(card({
    id: "spread-1",
    cardId: 0,
    deckId: null,
    cardName: "Cross",
    spreadSessionId: "session-1",
    spreadName: "Cross",
    notes: "1. Now — The Moon (180°)\nSeen\n\n2. Next — The Star (0°)\nAhead",
  }));
  assert.equal(spread.name, "Cross");
  assert.deepEqual(spread.lines.map((line) => line.cardName), ["The Moon", "The Star"]);
  assert.equal(spread.link, null);
  assert.equal(spread.missing, null);
  const nameless = openSavedReading(card({
    spreadSessionId: "session-2",
    spreadName: " ",
    notes: "not a card line",
  }));
  assert.equal(nameless.name, "");
  assert.equal(nameless.missing, "This saved reading has no name.");
  assert.equal(JSON.stringify(single), JSON.stringify(card({})));
});

test("the same name stays two readings, a declined name saves nothing, and face-down names are omitted", () => {
  const first = card({ id: "a", notes: "1. Here — The Moon (0°)\nOne", spreadSessionId: "s", spreadName: "Cross" });
  const second = card({ id: "b", notes: "1. Here — The Star (180°)\nTwo", spreadSessionId: "s", spreadName: "Cross" });
  assert.equal(openSavedReading(first).id, "a");
  assert.equal(openSavedReading(second).lines[0]?.cardName, "The Star");
  assert.equal(confirmedSnapshotName("  Evening  ", false), null);
  assert.equal(confirmedSnapshotName("   ", true), null);
  assert.equal(confirmedSnapshotName("  Evening  ", true), "Evening");
  const lines = visibleSnapshotLines([
    { face: "down", order: 2, position: "Hidden", cardName: "Secret Card", angle: 0 },
    { face: "up", order: 1, position: "Shown", cardName: "The Moon", angle: 180 },
  ]);
  assert.deepEqual(lines, [{ order: 1, position: "Shown", cardName: "The Moon", angle: 180 }]);
  assert.equal(JSON.stringify(lines).includes("Secret"), false);
  const source = readFileSync(new URL("./reading-snapshot.ts", import.meta.url), "utf8");
  assert.equal(source.includes("setItem"), false);
  assert.equal(source.includes("addReading"), false);
});

test("reloading the journal keeps the named reading and leaves the physical deck untouched", async () => {
  const physicalKey = "solace-physical-v1:reader-snapshot:4";
  const physical = "{\"snapshot\":\"deck-left-alone\"}";
  memory.set(physicalKey, physical);
  memory.set("lumen-journal", JSON.stringify({
    state: {
      readings: [card({ id: "kept-reading", notes: "synthetic-snapshot-name" })],
    },
    version: 18,
  }));
  const { useJournal } = await import("./store.ts");
  await useJournal.persist.rehydrate();
  const kept = useJournal.getState().readings.find((item) => item.id === "kept-reading");
  assert.equal(kept?.cardName, "The Moon");
  assert.equal(openSavedReading(kept ?? card({})).name, "The Moon");
  assert.equal(memory.get(physicalKey), physical);
  assert.equal([...memory.keys()].some((key) => key.includes("snapshot-store")), false);
});
