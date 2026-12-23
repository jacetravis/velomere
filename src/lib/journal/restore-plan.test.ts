import assert from "node:assert/strict";
import test from "node:test";
import { assertPreviewFresh, categories, contentRevision, planRestore, resolveMerge, scopeOf } from "./restore-plan.ts";

const record = (id: string, body = "local") => ({ id, body, updatedAt: "2026-12-01T00:00:00Z" });
const current = { readings: [record("r")], dreams: [record("d")], rituals: [record("t")], conversations: [record("c")], personal: [record("p")] };
const manifest = { version: 2, journalScope: { readings: "included", dreams: "excluded", rituals: "excluded", conversations: "excluded" } as const };
const plan = (incoming: object, options: Record<string, unknown> = {}) => planRestore({ current, incoming, manifest, ...options });

test("excluded journals survive restore", () => {
  const planned = plan({ readings: [record("new")] });
  for (const key of categories.slice(1)) assert.deepEqual(planned[key].records, current[key]);
});

test("merge of included empty journal preserves local records", () => {
  assert.deepEqual(plan({ readings: [] }).readings.records, current.readings);
});

test("explicit replacement of included empty journal previews deletion", () => {
  const planned = plan({ readings: [] }, { replace: ["readings"] });
  assert.deepEqual(planned.readings.removed, ["r"]);
  assert.deepEqual(planned.readings.records, []);
});

test("excluded journal cannot be replaced", () => {
  assert.throws(() => plan({ readings: [] }, { replace: ["dreams"] }));
});

test("legacy empty arrays cannot authorize deletion", () => {
  const planned = plan({ readings: [] }, { manifest: { version: 1 } });
  assert.deepEqual(planned.readings.records, current.readings);
  assert.throws(() => plan({ readings: [] }, { manifest: { version: 1 }, replace: ["readings"] }));
});

test("scope mismatch fails closed", () => {
  assert.throws(() => scopeOf(manifest, { readings: [], dreams: [] }));
});

test("duplicate record IDs fail before mutation", () => {
  assert.throws(() => plan({ readings: [record("a"), record("a")] }));
});

test("equal count divergent record is conflict", () => {
  const planned = plan({ readings: [record("r", "remote")] });
  assert.equal(planned.readings.conflicts.length, 1);
  assert.deepEqual(planned.readings.records, current.readings);
});

test("identical records deduplicate", () => {
  assert.deepEqual(plan({ readings: [record("r")] }).readings.conflicts, []);
});

test("merge adds missing records without deleting local records", () => {
  const planned = plan({ readings: [record("a")] });
  assert.deepEqual(planned.readings.records.map((item) => item.id), ["r", "a"]);
});

test("unselected included journal stays untouched", () => {
  assert.deepEqual(plan({ readings: [record("a")] }, { selected: [] }).readings.records, current.readings);
});

test("preview must match account, file, revision and selection", () => {
  const binding = { accountId: "a", fileDigest: "h", revision: 1, selectionDigest: "s" };
  assert.doesNotThrow(() => assertPreviewFresh(binding, binding));
  for (const key of Object.keys(binding) as (keyof typeof binding)[]) {
    assert.throws(() => assertPreviewFresh(binding, { ...binding, [key]: "different" }));
  }
});

test("keeping both versions does not discard either record", () => {
  const planned = plan({ readings: [record("r", "remote")] });
  const resolved = resolveMerge(planned.readings, { r: "both" });
  assert.deepEqual(resolved.map((item) => item.id), ["r", "r~restored"]);
  assert.throws(() => resolveMerge(planned.readings, {}));
});

test("a content change is visible even when the id and updated time stay the same", () => {
  const first = contentRevision([{ id: "r", updatedAt: "2026-01-01T00:00:00.000Z", note: "before" }]);
  const next = contentRevision([{ id: "r", updatedAt: "2026-01-01T00:00:00.000Z", note: "after" }]);
  assert.notEqual(first, next);
});
