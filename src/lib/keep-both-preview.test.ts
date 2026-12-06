import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { planRestore, resolveMerge } from "./journal/restore-plan.ts";
import { previewKeepBoth, type KeepBothRecord } from "./keep-both-preview.ts";

const owner = "synthetic-owner-23";

function plan(local: KeepBothRecord[], incoming: KeepBothRecord[], incomingOwnerId = owner) {
  return previewKeepBoth({ ownerId: owner, incomingOwnerId, local, incoming });
}

test("identical ids stay one record and a shared name is not an identity", () => {
  const local = [
    { id: "same", name: "Kept Stone", body: "one" },
    { id: "local-only", name: "Kept Stone", body: "here" },
  ];
  const incoming = [
    { id: "same", body: "one", name: "Kept Stone" },
    { id: "other", name: "Kept Stone", body: "there" },
  ];
  const before = JSON.stringify({ local, incoming });
  const preview = plan(local, incoming);
  assert.equal(preview.writes, false);
  assert.equal(preview.tableBackup, "replace-only");
  assert.equal(preview.blocked, null);
  const identical = preview.rows.find((row) => row.id === "same");
  assert.equal(identical?.kind, "identical");
  assert.equal(identical?.keepBoth, "not-needed");
  assert.equal(identical?.incomingDestination, "same record as same; no second copy");
  assert.equal(preview.rows.find((row) => row.id === "local-only")?.kind, "local-only");
  assert.equal(preview.rows.find((row) => row.id === "other")?.kind, "incoming-only");
  assert.equal(preview.rows.some((row) => row.kind === "collision" && row.id !== "same"), false);
  assert.equal(JSON.stringify({ local, incoming }), before);
});

test("a different body or a deck link refuses a second copy and does not overwrite", () => {
  const local = [{ id: "r", body: "local note", links: { deckId: 4, cardId: 9 } }];
  const incoming = [{ id: "r", body: "file note", links: { deckId: 4, cardId: 9 } }];
  const unlinkedLocal = [{ id: "note", body: "local" }];
  const unlinkedIncoming = [{ id: "note", body: "file" }];
  const linked = plan(local, incoming);
  const plain = plan(unlinkedLocal, unlinkedIncoming);
  const linkedRow = linked.rows[0];
  const plainRow = plain.rows[0];
  assert.equal(linkedRow?.kind, "collision");
  assert.equal(linkedRow?.keepBoth, "refused");
  assert.match(linkedRow?.localDestination ?? "", /stays at r/);
  assert.match(linkedRow?.localDestination ?? "", /does not overwrite/);
  assert.match(linkedRow?.incomingDestination ?? "", /not copied/);
  assert.match(linkedRow?.reason ?? "", /deck/);
  assert.match(linkedRow?.reason ?? "", /card/);
  assert.match(linkedRow?.reason ?? "", /replace the local row/);
  assert.doesNotMatch(linkedRow?.incomingDestination ?? "", /~/);
  assert.equal(plainRow?.keepBoth, "refused");
  assert.equal(plainRow?.incomingDestination, "no safe second id is assigned");
  assert.match(plainRow?.reason ?? "", /journal snapshot/);
  assert.match(plainRow?.reason ?? "", /does not perform that copy/);
});

test("another owner, a duplicate id, and a missing id plan nothing and copy no text", () => {
  const local = [{ id: "r", body: "private-local-23", name: "Secret Name" }];
  const incoming = [{ id: "r", body: "private-incoming-23" }];
  const before = JSON.stringify({ local, incoming });
  const foreign = plan(local, incoming, "other-owner");
  assert.equal(foreign.blocked, "another-owner");
  assert.deepEqual(foreign.rows, []);
  assert.equal(foreign.writes, false);
  assert.equal(JSON.stringify(foreign).includes("private-local-23"), false);
  assert.equal(JSON.stringify(foreign).includes("Secret Name"), false);
  assert.throws(() => plan([{ id: "r", body: "a" }, { id: "r", body: "b" }], []), /Duplicate local id/);
  assert.throws(() => plan([{ id: " ", body: "a" }], []), /no id/);
  assert.equal(JSON.stringify({ local, incoming }), before);
});

test("journal merge can keep an unlinked row only by explicit choice, and this planner is not that writer", () => {
  const current = { readings: [{ id: "r", body: "local" }], dreams: [], rituals: [], conversations: [] };
  const planned = planRestore({
    current,
    incoming: { readings: [{ id: "r", body: "file" }] },
    manifest: { version: 2, journalScope: { readings: "included", dreams: "excluded", rituals: "excluded", conversations: "excluded" } },
  });
  assert.equal(planned.readings.mode, "merge");
  assert.equal(planned.readings.records[0]?.body, "local");
  const kept = resolveMerge(planned.readings, { r: "both" });
  assert.deepEqual(kept.map((item) => item.id), ["r", "r~restored"]);
  const preview = plan([{ id: "r", body: "local" }], [{ id: "r", body: "file" }]);
  assert.equal(preview.rows[0]?.keepBoth, "refused");
  assert.equal(preview.rows[0]?.incomingDestination.includes("~restored"), false);
  const source = readFileSync(new URL("./keep-both-preview.ts", import.meta.url), "utf8");
  assert.equal(source.includes("resolveMerge"), false);
  assert.equal(source.includes("restoreArchive"), false);
  assert.equal(source.includes("useJournal"), false);
  const page = readFileSync(new URL("../components/settings-page.tsx", import.meta.url), "utf8");
  assert.equal(page.includes("previewKeepBoth"), false);
  assert.equal(page.includes("Keep both"), false);
});
