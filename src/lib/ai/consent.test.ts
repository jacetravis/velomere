import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { zipSync, strToU8 } from "fflate";
import { consentWrite, completedSettingsDocument, mayDispatchAi, packSettingsArchive, planSettingsRestore, readSettingsArchive, setupSatisfied, type SettingsDocument } from "./consent.ts";
import { keepIfCurrent, runConsented } from "./dispatch.ts";
import { describeWrite } from "../backup/bytes.ts";
import { backupContentDigest } from "../journal/snapshot.ts";
import { loadConsent, saveConsent } from "./consent-store.ts";
import { AI_ENDPOINTS } from "./inventory.ts";
import { tutorialForReader } from "../tutorials/filter.ts";
import { resetProgress } from "../tutorials/progress.ts";
import type { Tutorial } from "../tutorials/types.ts";

function adapter(pg: PGlite) {
  return {
    query: async <T>(text: string, params: unknown[] = []) => {
      const result = await pg.query<T>(text, params);
      return result.rows;
    },
  };
}

async function database() {
  const pg = new PGlite();
  const sqlText = readFileSync(new URL("../../../migrations/0019_ai_consent.sql", import.meta.url), "utf8");
  await pg.exec(sqlText);
  return adapter(pg);
}

function document(patch: Partial<SettingsDocument["settings"]> = {}): SettingsDocument {
  return {
    kind: "solace-archive",
    version: 1,
    purpose: "settings",
    createdAt: "2026-12-01T00:00:00.000Z",
    id: "settings-1",
    catalogVersion: "test",
    settings: {
      ai: { state: "disabled", revision: 2, setupVersion: 1, setupComplete: true, backupChoice: "device" },
      theme: "rite",
      atmosphere: { enabled: false, softness: 1, dim: 0.2, readAlong: true },
      voice: { listenSeconds: 10, silenceSeconds: 6, handsFree: false, enterSends: false, speak: false, rate: 1 },
      table: { readingHand: "left", velomereHand: "right", includeReversals: true, cutStyle: "turn", spreadOverlay: "on", shuffleLocked: false, global: null, decks: {} },
      tutorials: { welcome: "dismissed", suggestions: true, completed: { table: 1 }, hints: {} },
      journalAccess: { card: false, dream: false, ritual: false, solace: false },
      spreads: null,
      collection: null,
      ...patch,
    },
  };
}

test("AI stays unavailable until an explicit enable is stored", () => {
  assert.equal(mayDispatchAi("unchosen"), false);
  assert.equal(mayDispatchAi("disabled"), false);
  assert.equal(mayDispatchAi("waiting"), false);
  assert.equal(mayDispatchAi("unavailable"), false);
  assert.equal(mayDispatchAi("enabled"), true);
});

test("a stale device cannot overwrite a newer disable", () => {
  const current = {
    userId: "a",
    state: "disabled" as const,
    revision: 4,
    setupVersion: 1,
    setupComplete: true,
    backupChoice: "skipped" as const,
    updatedAt: "t",
  };
  assert.equal(consentWrite(current, { state: "enabled", expectedRevision: 3 }).ok, false);
  const next = consentWrite(current, { state: "disabled", expectedRevision: 4, backupChoice: "skipped", setupComplete: true });
  assert.equal(next.ok, true);
  if (next.ok) assert.equal(next.next.state, "disabled");
});

test("setup is complete only after a choice and a backup decision", () => {
  const open = consentWrite(null, { state: "disabled", expectedRevision: 0 });
  assert.equal(open.ok, true);
  if (!open.ok) return;
  assert.equal(open.next.setupComplete, false);
  assert.equal(setupSatisfied({ userId: "a", updatedAt: "t", ...open.next }), false);
  const done = consentWrite(null, { state: "enabled", expectedRevision: 0, backupChoice: "skipped", setupComplete: true });
  assert.equal(done.ok && done.next.setupComplete, true);
});

test("disabled is stored as disabled and a missing choice is not an enable", async () => {
  const sql = await database();
  const saved = await saveConsent(sql, "reader-a", { state: "disabled", expectedRevision: 0, backupChoice: "skipped", setupComplete: true });
  assert.equal(saved.ok, true);
  if (!saved.ok) return;
  assert.equal(saved.record.state, "disabled");
  assert.equal(saved.record.setupComplete, true);
  const other = await loadConsent(sql, "reader-b");
  assert.equal(other, null);
  const stale = await saveConsent(sql, "reader-a", { state: "enabled", expectedRevision: 0 });
  assert.equal(stale.ok, false);
  const still = await loadConsent(sql, "reader-a");
  assert.equal(still?.state, "disabled");
});

test("settings backup keeps an explicit disable and rejects journals, secrets, and card libraries", () => {
  const bytes = packSettingsArchive(document());
  const read = readSettingsArchive(bytes);
  assert.equal(read.settings.ai.state, "disabled");
  assert.equal(read.settings.atmosphere?.enabled, false);
  assert.equal(read.settings.voice?.handsFree, false);
  assert.equal(JSON.stringify(read).includes("password"), false);
  const leaked = zipSync({
    "manifest.json": strToU8(JSON.stringify({ kind: "solace-archive", version: 1, purpose: "settings", createdAt: "t", id: "x", catalogVersion: "c" })),
    "settings.json": strToU8(JSON.stringify({ ai: { state: "disabled" }, password: "nope" })),
  });
  assert.throws(() => readSettingsArchive(leaked), /not allowed/);
  const journal = zipSync({
    "manifest.json": strToU8(JSON.stringify({ kind: "solace-archive", version: 1, purpose: "settings", createdAt: "t", id: "x", catalogVersion: "c" })),
    "settings.json": strToU8(JSON.stringify({ readings: [] })),
  });
  assert.throws(() => readSettingsArchive(journal), /not a settings-only/);
});

test("restoring an enabled preference does not turn AI on, and a wider journal grant is listed", () => {
  const enabled = document({ ai: { state: "enabled", revision: 1, setupVersion: 1, setupComplete: true, backupChoice: "drive" } });
  const plan = planSettingsRestore("disabled", enabled, new Set(), { card: false, dream: false, ritual: false, solace: false });
  assert.equal(plan.ai, "ask-enable");
  const missing = document({ ai: { state: "unchosen", revision: 0, setupVersion: 1, setupComplete: false, backupChoice: "pending" } });
  assert.equal(planSettingsRestore("unchosen", missing, new Set()).ai, "ask-choice");
  const wider = document({ journalAccess: { card: true, dream: false, ritual: false, solace: true } });
  const access = planSettingsRestore("disabled", wider, new Set(["9"]), { card: true, dream: false, ritual: false, solace: false });
  assert.equal(access.ai, "leave");
  assert.deepEqual(access.journalBlocked, ["solace"]);
});

test("tutorial reset does not invent an AI choice, and AI slides drop when AI is off", () => {
  const cleared = resetProgress();
  assert.equal("state" in cleared, false);
  assert.equal(cleared.welcome, "pending");
  const tutorial: Tutorial = {
    id: "welcome",
    version: 1,
    kind: "welcome",
    title: "Welcome",
    description: "Hello",
    slides: [
      { title: "Room", body: "Yours", demo: "room" },
      { title: "Solace", body: "Optional", demo: "solace", requiresAi: true },
    ],
  };
  assert.equal(tutorialForReader(tutorial, false)?.slides.length, 1);
  assert.equal(tutorialForReader({ ...tutorial, requiresAi: true }, false), null);
});

test("the live AI handlers consult the account gate before provider work", () => {
  const solace = readFileSync(new URL("../solace/server.ts", import.meta.url), "utf8");
  const encounters = readFileSync(new URL("../encounters/server.ts", import.meta.url), "utf8");
  const ask = solace.slice(solace.indexOf("export const askSolace"));
  assert.ok(ask.indexOf("requireAiEnabled") < ask.indexOf("chat/completions"));
  assert.ok(ask.indexOf("requireAiEnabled") < ask.indexOf("accountJournal"));
  const style = encounters.slice(encounters.indexOf("export const previewEncounterStyle"));
  assert.ok(style.indexOf("requireAiEnabled") < style.indexOf("previewStyle"));
  assert.ok(style.includes("withProviderGate"));
  const study = readFileSync(new URL("../study/server.ts", import.meta.url), "utf8");
  const studyCard = study.slice(study.indexOf("export const studyCard"));
  const provider = study.slice(study.indexOf("async function askProvider"));
  assert.ok(studyCard.indexOf("requireAiEnabled") < studyCard.indexOf("askProvider"));
  assert.ok(provider.indexOf("runConsented") < provider.indexOf("api.x.ai/v1/responses"));
  assert.ok(provider.indexOf("const wantWeb") < provider.indexOf("web_search"));
  assert.deepEqual(AI_ENDPOINTS, ["askSolace", "previewEncounterStyle", "studyCard"]);
});

test("dispatch boundaries make no model call unless the account is enabled", async () => {
  let calls = 0;
  const fetchOnce = async () => {
    calls += 1;
    return "sent";
  };
  for (const load of [
    async () => null,
    async () => ({ state: "disabled" }),
    async () => { throw new Error("database"); },
  ]) {
    await assert.rejects(() => runConsented(load, fetchOnce), /turned off/);
  }
  assert.equal(calls, 0);
  const sent = await runConsented(async () => ({ state: "enabled" }), fetchOnce);
  assert.equal(sent, "sent");
  assert.equal(calls, 1);
  let enabled = true;
  await runConsented(async () => (enabled ? { state: "enabled" } : { state: "disabled" }), async () => {
    enabled = false;
    return "first";
  });
  await assert.rejects(() => runConsented(async () => (enabled ? { state: "enabled" } : { state: "disabled" }), fetchOnce), /turned off/);
  assert.equal(calls, 1);
  assert.equal(keepIfCurrent(1, 2, "late"), null);
  assert.equal(keepIfCurrent(2, 2, "current"), "current");
});

test("a disabled backup keeps setup metadata even when AI is already off, and an enabled backup does not claim AI is off", () => {
  const read = readSettingsArchive(packSettingsArchive(document()));
  assert.equal(read.settings.ai.revision, 0);
  const same = planSettingsRestore("disabled", read, new Set());
  assert.equal(same.ai, "leave");
  assert.equal(same.applyMetadata, true);
  const alreadyOn = document({ ai: { state: "enabled", revision: 9, setupVersion: 1, setupComplete: true, backupChoice: "drive" } });
  const onPlan = planSettingsRestore("enabled", alreadyOn, new Set());
  assert.equal(onPlan.ai, "leave");
  assert.match(onPlan.lines[0], /already on/);
  assert.doesNotMatch(onPlan.lines[0], /stay off/);
  const freshOff = planSettingsRestore("unchosen", read, new Set());
  assert.equal(freshOff.ai, "apply-disabled");
  const ask = planSettingsRestore("disabled", alreadyOn, new Set());
  assert.equal(ask.ai, "ask-enable");
  const legacy = document({ ai: { state: "unchosen", revision: 4, setupVersion: 1, setupComplete: false, backupChoice: "pending" } });
  assert.equal(planSettingsRestore("enabled", legacy, new Set()).ai, "ask-choice");
  const finished = completedSettingsDocument(document({ ai: { state: "disabled", revision: 1, setupVersion: 1, setupComplete: false, backupChoice: "pending" } }), "device");
  assert.equal(finished.settings.ai.setupComplete, true);
  assert.equal(finished.settings.ai.backupChoice, "device");
  assert.equal(finished.settings.voice?.handsFree, false);
  assert.equal(finished.settings.table.shuffleLocked, false);
});

test("backup digests follow the archived bytes, not a later journal, and verification is not implied", () => {
  const scope = { readings: "included", dreams: "excluded", rituals: "excluded", conversations: "excluded", personal: "excluded" } as const;
  const first = backupContentDigest(scope, { readings: [{ id: "1" }] }, false);
  const later = backupContentDigest(scope, { readings: [{ id: "1" }, { id: "2" }] }, false);
  const locked = backupContentDigest(scope, { readings: [{ id: "1" }] }, true);
  const wider = backupContentDigest({ ...scope, dreams: "included" }, { readings: [{ id: "1" }], dreams: [] }, false);
  assert.notEqual(first, later);
  assert.notEqual(first, locked);
  assert.notEqual(first, wider);
  const verified = describeWrite({ name: "a.zip", outcome: "verified", at: "2026-12-01T00:00:00.000Z", verb: "Uploaded" });
  assert.equal(verified.lastVerifiedAt, "2026-12-01T00:00:00.000Z");
  const unverified = describeWrite({ name: "a.zip", outcome: "unverified", at: "2026-12-01T00:00:00.000Z", verb: "Saved" });
  assert.equal(unverified.lastVerifiedAt, null);
  assert.match(unverified.status, /not independently verified/);
  const mismatch = describeWrite({ name: "a.zip", outcome: "mismatch", at: "2026-12-01T00:00:00.000Z", verb: "Uploaded" });
  assert.equal(mismatch.lastVerifiedAt, null);
  assert.equal(mismatch.keepDigest, false);
  assert.match(mismatch.status, /does not match/);
});

