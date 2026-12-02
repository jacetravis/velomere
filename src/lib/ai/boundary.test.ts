import assert from "node:assert/strict";
import test from "node:test";
import {
  aiOpCurrent,
  applyRemoteConsent,
  assertConsentActor,
  beginConsentSession,
  captureAiOp,
  consentStamp,
  onBoundaryHalt,
  replaceHeld,
  retryStill,
  stageDisable,
  type Held,
} from "./boundary.ts";
import type { ConsentRecord } from "./consent.ts";
import { packSettingsArchive, readSettingsArchive } from "./consent.ts";
import { checkedReadBack, commitWhenFresh, continueInspection, finishJob, outcomePatch, startSettingsJob } from "../backup/run.ts";
import { noteAccount } from "../backup/run.ts";
import { setLibraryReady } from "../journal/ready.ts";
import { dismissWelcome, emptyProgress, setAutoWelcomeBlocked, shouldAutoOpenWelcome } from "../tutorials/progress.ts";

function record(state: "enabled" | "disabled", revision: number): ConsentRecord {
  return {
    userId: "a",
    state,
    revision,
    setupVersion: 1,
    setupComplete: true,
    backupChoice: "skipped",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
}

function held(partial: Partial<Held>): Held {
  return {
    userId: "a",
    status: "chosen",
    record: record("enabled", 2),
    persist: "saved",
    error: "",
    deferred: false,
    ...partial,
  };
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function account(id: string) {
  setLibraryReady(id);
  noteAccount(id);
}

test("an older consent refresh cannot overwrite a newer disable", () => {
  beginConsentSession("a");
  replaceHeld(held({ record: record("enabled", 3) }));
  const stamp = consentStamp();
  stageDisable({ state: "disabled", expectedRevision: 3 });
  assert.equal(applyRemoteConsent(record("enabled", 3), stamp), "dropped");
  assert.equal(applyRemoteConsent(record("enabled", 3), consentStamp()), "kept-disable");
  const enabled = captureAiOp();
  beginConsentSession("a");
  replaceHeld(held({ record: record("enabled", 5) }));
  assert.equal(aiOpCurrent(enabled), false);
});

test("a consent retry is dropped when the account session changes", async () => {
  beginConsentSession("a");
  replaceHeld(held({ record: record("disabled", 1), persist: "pending" }));
  const stamp = consentStamp();
  const gate = deferred<ConsentRecord | null>();
  const pending = gate.promise.then(() => retryStill(stamp));
  beginConsentSession("b");
  gate.resolve(record("disabled", 1));
  assert.equal(await pending, false);
  assert.throws(() => assertConsentActor("a"), /account changed/);
});

test("a remote disable halts the current operation generation", () => {
  beginConsentSession("a");
  replaceHeld(held({ record: record("enabled", 2) }));
  const op = captureAiOp();
  let halted = 0;
  const stamp = consentStamp();
  const stop = onBoundaryHalt(() => {
    halted += 1;
  });
  assert.equal(applyRemoteConsent(record("disabled", 3), stamp), "halted");
  assert.equal(halted, 1);
  assert.equal(aiOpCurrent(op), false);
  stop();
});

test("account changes during a file read or drive download do not decode or apply", async () => {
  account("a");
  const job = startSettingsJob("a", { fileKey: "a.zip", password: "", journalRevision: "1", consentRevision: 0 });
  const gate = deferred<Uint8Array>();
  let decoded = 0;
  const pending = continueInspection(job, () => gate.promise, async () => {
    decoded += 1;
    return "applied";
  });
  account("b");
  gate.resolve(new Uint8Array([1]));
  await assert.rejects(pending, /account changed/);
  assert.equal(decoded, 0);
});

test("a newer file selection wins when an older inspection finishes last", async () => {
  account("a");
  const first = startSettingsJob("a", { fileKey: "a.zip", journalRevision: "1", password: "", consentRevision: 0 });
  const second = startSettingsJob("a", { fileKey: "b.zip", journalRevision: "1", password: "", consentRevision: 0 });
  finishJob(first.token);
  const gate = deferred<Uint8Array>();
  let applied = 0;
  const pending = continueInspection(first, () => gate.promise, async () => {
    applied += 1;
    return "a";
  });
  gate.resolve(new Uint8Array([1]));
  await assert.rejects(pending, /account changed/);
  assert.equal(applied, 0);
  let kept = 0;
  const opened = await continueInspection(second, async () => new Uint8Array([2]), async () => {
    kept += 1;
    return "b";
  });
  assert.equal(opened, "b");
  assert.equal(kept, 1);
  finishJob(second.token);
});

test("journal commit is refused when the account or the journal changes after preview", async () => {
  account("a");
  const job = startSettingsJob("a", { journalRevision: "same", fileKey: "j.zip", password: "", consentRevision: 0 });
  let writes = 0;
  const gate = deferred<string>();
  const pending = commitWhenFresh(job, () => gate.promise, () => "changed", () => {
    writes += 1;
  });
  gate.resolve("payload");
  await assert.rejects(pending, /Journals changed/);
  assert.equal(writes, 0);
  const other = startSettingsJob("a", { journalRevision: "same", fileKey: "j.zip", password: "", consentRevision: 0 });
  const late = deferred<string>();
  const commit = commitWhenFresh(other, () => late.promise, () => "same", () => {
    writes += 1;
  });
  account("c");
  late.resolve("payload");
  await assert.rejects(commit, /account changed/);
  assert.equal(writes, 0);
});

test("cancelled verification is not an integrity miss and a mismatch stays retryable", async () => {
  account("a");
  const job = startSettingsJob("a", { journalRevision: "1", fileKey: "x", password: "", consentRevision: 0 });
  const gate = deferred<Uint8Array | null>();
  const pending = checkedReadBack(() => {
    throw new Error("This was cancelled because the account changed.");
  }, new Uint8Array([1, 2]), () => gate.promise);
  gate.resolve(new Uint8Array([1, 2]));
  await assert.rejects(pending, /cancelled/);
  const mismatch = outcomePatch({
    name: "a.zip",
    digest: "digest-1",
    outcome: "mismatch",
    verb: "Uploaded",
    whenKey: "lastDriveUploadAt",
    at: "2026-12-01T00:00:00.000Z",
  });
  assert.equal(mismatch.failed, true);
  assert.equal(mismatch.patch.contentDigest, "");
  assert.equal("lastDriveUploadAt" in mismatch.patch, false);
  assert.match(mismatch.patch.status ?? "", /does not match/);
  finishJob(job.token);
  const verified = outcomePatch({
    name: "a.zip",
    digest: "digest-1",
    outcome: "verified",
    verb: "Uploaded",
    whenKey: "lastDriveUploadAt",
    at: "2026-12-01T00:00:00.000Z",
  });
  assert.equal(verified.patch.contentDigest, "digest-1");
  assert.equal(verified.patch.lastVerifiedAt, "2026-12-01T00:00:00.000Z");
});

test("oversized archive contents are rejected before decompression", () => {
  const name = new TextEncoder().encode("settings.json");
  const payload = new Uint8Array([1, 2, 3, 4]);
  const local = new Uint8Array(30 + name.length + payload.length);
  const view = new DataView(local.buffer);
  view.setUint32(0, 0x04034b50, true);
  view.setUint32(18, payload.length, true);
  view.setUint32(22, 9_000_000, true);
  view.setUint16(26, name.length, true);
  local.set(name, 30);
  local.set(payload, 30 + name.length);
  const central = new Uint8Array(46 + name.length);
  const centralView = new DataView(central.buffer);
  centralView.setUint32(0, 0x02014b50, true);
  centralView.setUint32(20, payload.length, true);
  centralView.setUint32(24, 9_000_000, true);
  centralView.setUint16(28, name.length, true);
  central.set(name, 46);
  const eocd = new Uint8Array(22);
  const end = new DataView(eocd.buffer);
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, 1, true);
  end.setUint16(10, 1, true);
  end.setUint32(12, central.length, true);
  end.setUint32(16, local.length, true);
  const bytes = new Uint8Array(local.length + central.length + eocd.length);
  bytes.set(local, 0);
  bytes.set(central, local.length);
  bytes.set(eocd, local.length + central.length);
  assert.throws(() => readSettingsArchive(bytes), /too large/);
  const honest = packSettingsArchive({
    kind: "solace-archive",
    version: 1,
    purpose: "settings",
    createdAt: "2026-12-01T00:00:00.000Z",
    id: "id",
    catalogVersion: "catalog",
    settings: {
      ai: { state: "disabled", revision: 0, setupVersion: 1, setupComplete: true, backupChoice: "device" },
      theme: null,
      atmosphere: null,
      voice: null,
      table: { readingHand: null, velomereHand: null, includeReversals: null, cutStyle: null, spreadOverlay: null, shuffleLocked: null, global: null, decks: {} },
      tutorials: null,
      journalAccess: null,
      spreads: null,
      collection: null,
    },
  });
  assert.equal(readSettingsArchive(honest).settings.ai.state, "disabled");
});

test("the completion screen blocks the automatic welcome until the reader enters", () => {
  setAutoWelcomeBlocked(true);
  assert.equal(shouldAutoOpenWelcome({ blocked: true, readiness: "complete", welcome: "pending" }), false);
  const declined = dismissWelcome(emptyProgress());
  setAutoWelcomeBlocked(false);
  assert.equal(shouldAutoOpenWelcome({ blocked: false, readiness: "complete", welcome: declined.welcome }), false);
  assert.equal(shouldAutoOpenWelcome({ blocked: false, readiness: "complete", welcome: "pending" }), true);
});
