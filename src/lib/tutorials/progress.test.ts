import assert from "node:assert/strict";
import test from "node:test";
import {
  TUTORIAL_STORAGE_KEY,
  completeTutorial,
  completeWelcome,
  dismissHint,
  dismissWelcome,
  emptyProgress,
  isTutorialCurrent,
  loadProgress,
  parseProgress,
  resetProgress,
  saveProgress,
  setSuggestions,
  type TutorialStorage,
} from "./progress.ts";

function memory(seed: Record<string, string> = {}): TutorialStorage & { all: () => Record<string, string> } {
  const data = { ...seed };
  return {
    getItem: (key) => (key in data ? data[key]! : null),
    setItem: (key, value) => {
      data[key] = value;
    },
    removeItem: (key) => {
      delete data[key];
    },
    all: () => ({ ...data }),
  };
}

test("a new person is offered the welcome, and finishing or skipping it does not return", () => {
  const fresh = emptyProgress();
  assert.equal(fresh.welcome, "pending");
  assert.equal(completeWelcome(fresh).welcome, "completed");
  assert.equal(dismissWelcome(fresh).welcome, "dismissed");
  assert.equal(fresh.welcome, "pending");
});

test("tutorial progress is stored under its own key and a reset leaves every other preference", () => {
  const store = memory({ "lumen-hand": "left", "solace-cut-style-v2": "turn", [TUTORIAL_STORAGE_KEY]: JSON.stringify(completeTutorial(emptyProgress(), "table", 1)) });
  const loaded = loadProgress(store);
  assert.equal(isTutorialCurrent(loaded, "table", 1), true);
  const cleared = resetProgress();
  saveProgress(store, cleared);
  assert.equal(store.all()["lumen-hand"], "left");
  assert.equal(store.all()["solace-cut-style-v2"], "turn");
  assert.equal(loadProgress(store).welcome, "pending");
  assert.deepEqual(loadProgress(store).completed, {});
  assert.equal(Object.keys(store.all()).sort().join(","), ["lumen-hand", "solace-cut-style-v2", TUTORIAL_STORAGE_KEY].sort().join(","));
});

test("a finished guide is current only for the version that was finished", () => {
  let progress = completeTutorial(emptyProgress(), "journal", 1);
  progress = dismissHint(progress, "journal");
  progress = setSuggestions(progress, false);
  assert.equal(isTutorialCurrent(progress, "journal", 1), true);
  assert.equal(isTutorialCurrent(progress, "journal", 2), false);
  assert.equal(progress.suggestions, false);
  assert.equal(progress.hints.journal, true);
  const again = parseProgress(JSON.stringify(progress));
  assert.deepEqual(again, progress);
  assert.equal(parseProgress("{").welcome, "pending");
});
