import assert from "node:assert/strict";
import test from "node:test";
import { DOCUMENTED_CATALOG, relationsFor, type Relation } from "./resonance.ts";

const catalog: Relation[] = [
  { id: "personal-other", class: "personal", from: "star", to: "limit", accountId: "other", sourceStatus: "verified", evidence: "private" },
  { id: "personal-mine", class: "personal", from: "star", to: "limit", accountId: "reader", sourceStatus: "verified", evidence: "my note" },
  { id: "unverified", class: "documented", from: "star", to: "saturn", sourceStatus: "unverified", evidence: "a claim without a source" },
  { id: "interpretive", class: "interpretive", from: "star", to: "hope", sourceStatus: "verified", evidence: "a parallel, not an equivalence" },
];

test("documented claims stay empty until verified, and private edges are filtered before ranking", () => {
  assert.deepEqual(DOCUMENTED_CATALOG, []);
  const mine = relationsFor({ cardKey: "star", accountId: "reader", includePersonal: true, catalog });
  assert.deepEqual(mine.map((item) => item.id), ["interpretive", "personal-mine"]);
  const quiet = relationsFor({ cardKey: "star", accountId: "reader", includePersonal: false, catalog });
  assert.deepEqual(quiet.map((item) => item.id), ["interpretive"]);
  const stranger = relationsFor({ cardKey: "star", accountId: "other", includePersonal: true, catalog });
  assert.equal(stranger.some((item) => item.id === "personal-mine"), false);
  assert.equal(stranger.some((item) => item.id === "unverified"), false);
});
