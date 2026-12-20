import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CLEAR_READING,
  applyReset,
  askReset,
  confirmReset,
  dismissReset,
  finishReset,
  idleResetGate,
  resetScope,
  type ReadingFixture,
  type ResetKind,
} from "./clear-reading.ts";

function library(): ReadingFixture {
  return {
    readings: ["saved-reading"],
    journals: ["dream"],
    decks: ["imported"],
    art: ["approved"],
    prefs: "left-hand",
    consent: "kept",
    guides: { welcome: "completed", done: ["table"] },
    sitting: "open-sitting",
    spreadOverlay: "edited-spread",
    customSpread: "my-spread",
  };
}

function sameLibrary(left: ReadingFixture, right: ReadingFixture) {
  assert.deepEqual(left, right);
}

test("cancel and escape leave the library, and a confirm runs once", () => {
  const gate = idleResetGate();
  const before = library();
  const held = structuredClone(before);
  assert.equal(askReset(gate, "tutorial-progress"), true);
  assert.equal(askReset(gate, "encounter-sitting"), false);
  dismissReset(gate);
  sameLibrary(before, held);
  assert.equal(confirmReset(gate), null);
  assert.equal(askReset(gate, "encounter-sitting"), true);
  dismissReset(gate);
  assert.equal(gate.pending, null);
  assert.equal(askReset(gate, "tutorial-progress"), true);
  assert.equal(confirmReset(gate), "tutorial-progress");
  assert.equal(confirmReset(gate), null);
  finishReset(gate);
  assert.equal(confirmReset(gate), null);
  sameLibrary(before, held);
});

test("ordinary clear does not take a reset scope, and each confirm changes only its own scope", () => {
  const kinds: ResetKind[] = ["tutorial-progress", "encounter-sitting", "spread-overlay", "custom-spread"];
  for (const kind of kinds) {
    const before = library();
    const after = applyReset(kind, before);
    assert.deepEqual(after.readings, before.readings);
    assert.deepEqual(after.journals, before.journals);
    assert.deepEqual(after.decks, before.decks);
    assert.deepEqual(after.art, before.art);
    assert.equal(after.prefs, before.prefs);
    assert.equal(after.consent, before.consent);
    if (kind === "tutorial-progress") {
      assert.deepEqual(after.guides, { welcome: "pending", done: [] });
      assert.equal(after.sitting, before.sitting);
    } else if (kind === "encounter-sitting") {
      assert.equal(after.sitting, null);
      assert.deepEqual(after.guides, before.guides);
    } else if (kind === "spread-overlay") {
      assert.equal(after.spreadOverlay, null);
      assert.equal(after.customSpread, before.customSpread);
    } else {
      assert.equal(after.customSpread, null);
      assert.equal(after.spreadOverlay, before.spreadOverlay);
    }
    assert.equal(resetScope(kind).confirm.length > 0, true);
    assert.equal(resetScope(kind).body.includes("stay"), true);
  }
  assert.equal(CLEAR_READING.label, "Gather cards");
  assert.equal(CLEAR_READING.tableNote.includes("Saved readings"), true);
  assert.equal(CLEAR_READING.spreadNote.includes("saved journal"), true);
  assert.equal(JSON.stringify(CLEAR_READING).includes("Reset"), false);
});

test("the table clear stays a clear, and reset buttons do not mutate before confirm", () => {
  const table = readFileSync(new URL("../components/reading-table.tsx", import.meta.url), "utf8");
  const clearAt = table.indexOf("const clearTable");
  const clearBody = table.slice(clearAt, clearAt + 1600);
  assert.equal(clearBody.includes("applyGather()"), true);
  assert.equal(clearBody.includes("beginCountedShuffle"), true);
  assert.equal(clearBody.includes("useSpreads.getState().discard()"), true);
  assert.equal(clearBody.includes("resetProgress"), false);
  assert.equal(clearBody.includes("deleteDeck"), false);
  assert.equal(table.includes("onGather={clearTable}"), true);
  assert.equal(table.includes("{CLEAR_READING.tableNote}"), false);
  assert.equal(table.includes("Turn the card over"), false);
  assert.equal(table.includes(">Reset the view<"), false);
  const spread = readFileSync(new URL("../components/spread-table.tsx", import.meta.url), "utf8");
  assert.equal(spread.includes("onClick={releaseReading}>{CLEAR_READING.label}"), true);
  assert.equal(spread.includes("{CLEAR_READING.spreadNote}"), false);
  const settings = readFileSync(new URL("../components/tutorials/tutorial-layer.tsx", import.meta.url), "utf8");
  const buttonAt = settings.indexOf("Reset guides");
  assert.equal(buttonAt, -1);
  assert.equal(settings.includes('askReset(resetGate.current, "tutorial-progress")'), true);
  assert.equal(settings.includes("dismissReset(resetGate.current)"), true);
  const askAt = settings.indexOf('askReset(resetGate.current, "tutorial-progress")');
  assert.equal(settings.slice(askAt, askAt + 120).includes("resetProgress"), false);
  const runAt = settings.indexOf("confirmReset(resetGate.current)");
  assert.equal(settings.slice(runAt, runAt + 400).includes("resetProgress()"), true);
  const encounter = readFileSync(new URL("../components/encounter-table.tsx", import.meta.url), "utf8");
  assert.equal(encounter.includes("onClick={resetTable}"), false);
  assert.equal(encounter.includes('askReset(resetGate.current, "encounter-sitting")'), true);
  assert.equal(encounter.includes('confirmReset(resetGate.current) !== "encounter-sitting"'), true);
  const detail = readFileSync(new URL("../components/spread-detail.tsx", import.meta.url), "utf8");
  assert.equal(detail.includes("confirmReset(gate.current)"), true);
  assert.equal(detail.includes("dismissReset(gate.current)"), true);
  assert.equal(detail.includes("Keep both"), false);
});
