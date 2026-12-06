import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  LOW_FREE_RATIO,
  readStorageEstimate,
  readWriteFailure,
  rememberWriteError,
  selectNotices,
  subscribeWriteErrors,
} from "./storage-notice.ts";

const reading = { id: "spread-24", order: [3, 1, 2], notes: "open row" };

function quotaError() {
  return Object.assign(new Error("The quota has been exceeded."), { name: "QuotaExceededError", code: 22 });
}

test("a usable estimate warns only near capacity", () => {
  const before = JSON.stringify(reading);
  const normal = readStorageEstimate({ usage: 10_000_000, quota: 100_000_000 });
  const near = readStorageEstimate({ usage: 96, quota: 100 });
  const edge = readStorageEstimate({ usage: 95, quota: 100 });
  const above = readStorageEstimate({ usage: 94, quota: 100 });
  assert.equal(normal.kind, "normal");
  assert.equal(near.kind, "low");
  assert.equal(edge.kind, "low");
  assert.equal(above.kind, "normal");
  assert.equal(LOW_FREE_RATIO, 0.05);
  const notices = selectNotices({ estimate: { usage: 96, quota: 100 }, audience: "guest" });
  assert.deepEqual(notices.map((notice) => notice.id), ["estimate-low"]);
  assert.match(notices[0]?.body ?? "", /not a guarantee/);
  assert.match(notices[0]?.body ?? "", /clear site data/);
  assert.match(notices[0]?.step ?? "", /cannot restore/);
  assert.equal(selectNotices({ estimate: { usage: 10, quota: 100 }, audience: "account" }).length, 0);
  assert.equal(JSON.stringify(reading), before);
});

test("a missing or inconsistent estimate is not called low", () => {
  for (const estimate of [null, undefined, {}, { usage: Number.NaN, quota: 100 }, { usage: 1, quota: Number.POSITIVE_INFINITY }, { usage: 0, quota: 0 }, { usage: 50, quota: 40 }, { quota: 100 }]) {
    const readingEstimate = readStorageEstimate(estimate);
    assert.equal(readingEstimate.kind, "unavailable");
    assert.equal(selectNotices({ estimate, audience: "guest" }).length, 0);
  }
});

test("a reported quota failure is not an estimate, and a message that says quota is not one", () => {
  const before = JSON.stringify(reading);
  assert.equal(readWriteFailure(quotaError()), "quota");
  assert.equal(readWriteFailure(Object.assign(new Error("x"), { name: "NS_ERROR_DOM_QUOTA_REACHED" })), "quota");
  assert.equal(readWriteFailure({ code: 22 }), "quota");
  assert.equal(readWriteFailure(new Error("quota")), "unspecified");
  assert.equal(readWriteFailure(new Error("full")), "unspecified");
  assert.equal(readWriteFailure(null), null);
  const refused = selectNotices({ estimate: null, writeError: quotaError(), audience: "guest" });
  assert.deepEqual(refused.map((notice) => notice.id), ["write-quota"]);
  const text = refused.map((notice) => `${notice.body} ${notice.step}`).join("\n");
  assert.match(text, /was not saved/);
  assert.match(text, /Nothing already stored was deleted/);
  assert.match(text, /cannot restore/);
  assert.match(text, /not estimated from this error/);
  assert.doesNotMatch(text, /reports about/);
  assert.doesNotMatch(text, /guaranteed|permanent|forever|saved successfully/i);
  const unspecified = selectNotices({ estimate: { usage: 96, quota: 100 }, writeError: new Error("quota"), audience: "account", dismissed: ["estimate-low"] });
  assert.deepEqual(unspecified.map((notice) => notice.id), ["write-unspecified"]);
  assert.match(unspecified[0]?.body ?? "", /not a low-space warning/);
  assert.match(unspecified[0]?.step ?? "", /Reading Table backup/);
  assert.doesNotMatch(unspecified[0]?.step ?? "", /cannot restore/);
  assert.equal(JSON.stringify(reading), before);
  assert.deepEqual(reading.order, [3, 1, 2]);
});

test("dismissing a notice hides it and does not change the reading", () => {
  const before = JSON.stringify(reading);
  const shown = selectNotices({ estimate: { usage: 99, quota: 100 }, writeError: quotaError(), audience: "unknown" });
  assert.deepEqual(shown.map((notice) => notice.id), ["estimate-low", "write-quota"]);
  const hidden = selectNotices({
    estimate: { usage: 99, quota: 100 },
    writeError: quotaError(),
    audience: "unknown",
    dismissed: ["estimate-low", "write-quota"],
  });
  assert.deepEqual(hidden, []);
  assert.match(shown.map((notice) => notice.step).join("\n"), /cannot restore/);
  assert.equal(JSON.stringify(reading), before);
});

test("a write notice reaches only the subscriber that is still listening", () => {
  const error = quotaError();
  let hits = 0;
  const stop = subscribeWriteErrors((event) => {
    if (event.error === error) hits += 1;
  });
  rememberWriteError(error, "guest");
  stop();
  rememberWriteError(error, "guest");
  assert.equal(hits, 1);
});

test("the notice does not read, delete, or restore, and Settings can show it", () => {
  const source = readFileSync(new URL("./storage-notice.ts", import.meta.url), "utf8");
  const view = readFileSync(new URL("../components/storage-notice.tsx", import.meta.url), "utf8");
  const page = readFileSync(new URL("../components/settings-page.tsx", import.meta.url), "utf8");
  const runtime = readFileSync(new URL("./physical-deck/runtime.ts", import.meta.url), "utf8");
  const journal = readFileSync(new URL("./journal/store.ts", import.meta.url), "utf8");
  for (const file of [source, view]) {
    assert.equal(file.includes("localStorage"), false);
    assert.equal(file.includes("removeItem"), false);
    assert.equal(file.includes("useJournal"), false);
    assert.equal(file.includes("fetch("), false);
    assert.equal(file.includes("restoreArchive"), false);
    assert.equal(file.includes("indexedDB"), false);
  }
  assert.equal(view.includes("Dismiss"), true);
  assert.equal(view.includes("estimate"), true);
  assert.equal(page.includes("<StorageNotice"), true);
  assert.equal(runtime.includes("rememberWriteError"), true);
  assert.equal(runtime.includes("could not save the deck. Handling is paused."), true);
  assert.equal(runtime.includes("reported no room"), true);
  assert.equal(journal.includes("rememberWriteError"), true);
});
