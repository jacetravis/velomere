import assert from "node:assert/strict";
import test from "node:test";
import { DEVELOPER_EMAIL } from "@/lib/auth/developer";
import { capabilityFromBackup, observationsEnabled, readingContextEnabled, referenceCardsEnabled, resonanceLookupEnabled, seedDeveloperAiDefaults, suggestionsEnabled } from "./capabilities.ts";

test("a backup cannot turn reading context on", () => {
  assert.equal(capabilityFromBackup({ reading: true, observations: true, collaboration: true }), false);
  assert.equal(capabilityFromBackup("on"), false);
  assert.equal(capabilityFromBackup(undefined), false);
});

test("the developer account starts with Solace AI choices on, and an explicit off stays off", () => {
  const bag = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => (bag.has(key) ? bag.get(key)! : null),
    setItem: (key: string, value: string) => {
      bag.set(key, String(value));
    },
    removeItem: (key: string) => {
      bag.delete(key);
    },
    clear: () => bag.clear(),
    key: () => null,
    length: 0,
  };
  const previousWindow = globalThis.window;
  const previousStorage = globalThis.localStorage;
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: localStorage });
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage, dispatchEvent: () => true },
  });
  try {
    bag.set("solace-observations:jace", "off");
    seedDeveloperAiDefaults("jace", DEVELOPER_EMAIL);
    assert.equal(readingContextEnabled("jace"), true);
    assert.equal(resonanceLookupEnabled("jace"), true);
    assert.equal(suggestionsEnabled("jace"), true);
    assert.equal(referenceCardsEnabled("jace"), true);
    assert.equal(observationsEnabled("jace"), false);
    seedDeveloperAiDefaults("other", "someone@example.com");
    assert.equal(readingContextEnabled("other"), false);
    assert.equal(resonanceLookupEnabled("other"), false);
  } finally {
    Object.defineProperty(globalThis, "localStorage", { configurable: true, value: previousStorage });
    Object.defineProperty(globalThis, "window", { configurable: true, value: previousWindow });
  }
});
