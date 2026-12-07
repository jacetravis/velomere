import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createHash } from "node:crypto";
import {
  approveDraft,
  beginDraft,
  cancelStyle,
  commitPair,
  collectionDetail,
  createCollection,
  listCollections,
  openSession,
  paintReservedPair,
  previewStyle,
  publishStyle,
  pullPair,
  readArtPreferences,
  readSession,
  reserveInitialCut,
  revealPair,
  saveArtPreferences,
  setCompanionDriver,
  setLock,
} from "../src/lib/encounters/store.mjs";
import { CANON_HASH } from "../src/lib/encounters/event-time.mjs";

function sqlOf(pg) {
  return {
    query: async (text, params = []) => {
      const result = await pg.query(text, params);
      return result.rows;
    },
  };
}

function companionOf(tag) {
  return async ({ geometryPng }) => {
    const source = createHash("sha256").update(geometryPng).digest("hex");
    const png = Buffer.from(`companion-${tag}-${source.slice(0, 12)}`);
    return {
      png,
      sha256: createHash("sha256").update(png).digest("hex"),
      provider: "xai",
      model: "grok-imagine-image-2.0",
      promptVersion: "v19",
      requestId: `test-${tag}`,
      sourcePngSha256: source,
      transmitted: true,
      inputType: "image_url",
      width: 1400,
      height: 2300,
      mime: "image/png",
    };
  };
}

const MIGRATIONS = ["0002_cards.sql", "0003_decks.sql", "0005_owners.sql", "0008_encounters.sql", "0009_generation_events.sql", "0010_cut_reservation.sql", "0011_companion_art.sql"];

async function migrate(pg) {
  for (const name of MIGRATIONS) {
    const sql = await readFile(new URL(`../migrations/${name}`, import.meta.url), "utf8");
    await pg.exec(sql);
  }
}

test("encounter commit is once, adoption needs approval, style cancel keeps the picture", async () => {
  setCompanionDriver(companionOf("keep"));
  const pg = new PGlite();
  await pg.waitReady;
  await migrate(pg);
  const db = sqlOf(pg);
  const owner = "user-a";
  const other = "user-b";
  const session = await openSession(db, owner, { date: "2026-11-14", affinity: 0 });
  assert.equal(session.status, "EMPTY");
  const pair = await pullPair(db, owner, {
    sessionId: session.id,
    expectedVersion: 0,
    idempotencyKey: "pull-1",
    acceptedAtUtc: "2026-11-15T09:59:00.000Z",
    timeZone: "Pacific/Honolulu",
  });
  assert.equal(pair.active.length, 2);
  assert.notEqual(pair.active[0].id, pair.active[1].id);
  assert.equal(pair.active[0].artLabel, "Geometric Base");
  const events = await db.query(
    "select local_date, affinity, seed_digest from vel_generation_events where session_id = $1",
    [session.id],
  );
  assert.equal(events[0].local_date, "2026-11-14");
  assert.equal(Number(events[0].affinity), 0);
  const kept = await db.query("select recipe_date, affinity from vel_encounter_sessions where id = $1", [session.id]);
  assert.equal(kept[0].recipe_date, "2026-11-14");
  assert.equal(Number(kept[0].affinity), 0);
  const compounds = await db.query("select compound_json from vel_encounter_cards where session_id = $1", [session.id]);
  for (const row of compounds) {
    const compound = JSON.parse(row.compound_json);
    assert.equal(compound.recipeDate, "2026-11-14");
    assert.equal(compound.affinity, 0);
    assert.equal(compound.seedDigest, events[0].seed_digest);
  }
  const again = await pullPair(db, owner, { sessionId: session.id, expectedVersion: 0, idempotencyKey: "pull-1" });
  assert.equal(again.active[0].id, pair.active[0].id);
  await assert.rejects(
    () => commitPair(db, other, { sessionId: session.id, expectedVersion: pair.version, idempotencyKey: "commit-1" }),
    /not yours/,
  );
  const committed = await commitPair(db, owner, { sessionId: session.id, expectedVersion: pair.version, idempotencyKey: "commit-1" });
  assert.equal(committed.alreadyCommitted, false);
  assert.equal(committed.active.length, 1);
  assert.equal(committed.active[0].kind, "emergent");
  const repeat = await commitPair(db, owner, { sessionId: session.id, expectedVersion: committed.version, idempotencyKey: "commit-1" });
  assert.equal(repeat.alreadyCommitted, true);
  assert.equal(repeat.active[0].id, committed.active[0].id);
  const rows = await db.query("select count(*)::int as n from vel_encounter_commits where session_id = $1", [session.id]);
  assert.equal(Number(rows[0].n), 1);
  const draft = await beginDraft(db, owner, committed.active[0].id);
  await assert.rejects(
    () => approveDraft(db, owner, { draftId: draft.id, personal: { name: "Mine", core: "Core", upright: "Up", shadow: "Sh", keywords: ["one"] }, explicitApproval: false }),
    /Approve/,
  );
  const collectionsBefore = await db.query("select count(*)::int as n from vel_collection_memberships");
  assert.equal(Number(collectionsBefore[0].n), 0);
  const saved = await approveDraft(db, owner, {
    draftId: draft.id,
    personal: { name: "Mine", core: "A core I wrote", upright: "I look toward it", shadow: "I look away", keywords: ["mine"] },
    explicitApproval: true,
    reviewed: true,
  });
  assert.equal(saved.collectionName, "Landing Zone");
  const listed = await listCollections(db, owner);
  assert.equal(listed[0].landing, true);
  assert.equal(listed[0].cards, 1);
  const named = await createCollection(db, owner, "Night work");
  const detail = await db.query("select id, render_id, scene_hash, art_role, style_locked from vel_collection_memberships where collection_id = $1", [saved.collectionId]);
  const before = detail[0].render_id;
  const watched = await previewStyle(db, owner, {
    collectionId: saved.collectionId,
    scope: "unlocked_only",
    presetId: "forged_relief",
    idempotencyKey: "style-1",
    confirmUnlockAll: false,
  });
  assert.equal(watched.candidates.length, 1);
  assert.notEqual(watched.candidates[0].renderId, before);
  const during = await db.query("select render_id, scene_hash, art_role, style_locked from vel_collection_memberships where id = $1", [detail[0].id]);
  assert.equal(during[0].render_id, before);
  assert.equal(during[0].scene_hash, detail[0].scene_hash);
  assert.equal(during[0].art_role, detail[0].art_role);
  assert.equal(Number(during[0].style_locked), 0);
  await cancelStyle(db, owner, watched.jobId);
  await setLock(db, owner, { membershipId: detail[0].id, locked: false });
  const preview = await previewStyle(db, owner, {
    collectionId: saved.collectionId,
    scope: "unlocked_only",
    presetId: "forged_relief",
    idempotencyKey: "style-2",
    confirmUnlockAll: false,
  });
  assert.equal(preview.candidates.length, 1);
  assert.notEqual(preview.candidates[0].renderId, before);
  assert.equal(preview.candidates[0].promptVersion, "v19");
  assert.equal(preview.candidates[0].interpretiveFreedom, 50);
  assert.equal(preview.candidates[0].freedomSource, "system-default");
  assert.equal(preview.candidates[0].provider, "xai");
  assert.equal(preview.candidates[0].sceneHash, detail[0].scene_hash);
  assert.notEqual(preview.candidates[0].geometryRenderId, preview.candidates[0].renderId);
  await cancelStyle(db, owner, preview.jobId);
  const after = await db.query("select render_id, style_locked, art_role from vel_collection_memberships where id = $1", [detail[0].id]);
  assert.equal(after[0].render_id, before);
  assert.equal(Number(after[0].style_locked), 0);
  assert.notEqual(after[0].art_role, "companion");
  setCompanionDriver(async () => {
    throw new Error("Image generation unavailable — down");
  });
  await assert.rejects(
    () => previewStyle(db, owner, { collectionId: saved.collectionId, scope: "unlocked_only", presetId: "veiled_luminescence", idempotencyKey: "style-3", confirmUnlockAll: false }),
    /Image generation unavailable/,
  );
  const failed = await db.query("select render_id, style_locked from vel_collection_memberships where id = $1", [detail[0].id]);
  assert.equal(failed[0].render_id, before);
  assert.equal(Number(failed[0].style_locked), 0);
  setCompanionDriver(companionOf("save"));
  const staged = await previewStyle(db, owner, {
    collectionId: saved.collectionId,
    scope: "unlocked_only",
    presetId: "veiled_luminescence",
    idempotencyKey: "style-4",
    confirmUnlockAll: false,
  });
  await assert.rejects(
    () => publishStyle(db, owner, { jobId: staged.jobId, approved: false }),
    /looked at the previews/,
  );
  const unapproved = await db.query("select render_id, art_role, style_locked from vel_collection_memberships where id = $1", [detail[0].id]);
  assert.equal(unapproved[0].render_id, before);
  assert.notEqual(unapproved[0].art_role, "companion");
  await publishStyle(db, owner, { jobId: staged.jobId, approved: true });
  const published = await db.query("select render_id, art_role, geometry_render_id, style_locked from vel_collection_memberships where id = $1", [detail[0].id]);
  assert.equal(published[0].render_id, staged.candidates[0].renderId);
  assert.equal(published[0].art_role, "companion");
  assert.equal(published[0].geometry_render_id, staged.candidates[0].geometryRenderId);
  assert.notEqual(published[0].render_id, published[0].geometry_render_id);
  assert.equal(Number(published[0].style_locked), 1);
  await assert.rejects(
    () => previewStyle(db, owner, { collectionId: saved.collectionId, scope: "unlocked_only", presetId: "forged_relief", idempotencyKey: "style-locked", confirmUnlockAll: false }),
    /No unlocked/,
  );
  await assert.rejects(
    () => previewStyle(db, owner, { collectionId: saved.collectionId, scope: "unlock_all", presetId: "forged_relief", idempotencyKey: "style-locked-all", confirmUnlockAll: false }),
    /confirmation/,
  );
  const held = await db.query("select render_id, geometry_render_id, art_role, style_locked, scene_hash from vel_collection_memberships where id = $1", [detail[0].id]);
  assert.equal(held[0].render_id, staged.candidates[0].renderId);
  assert.equal(held[0].geometry_render_id, staged.candidates[0].geometryRenderId);
  assert.equal(held[0].art_role, "companion");
  assert.equal(Number(held[0].style_locked), 1);
  assert.equal(held[0].scene_hash, detail[0].scene_hash);
  const beforeMeta = await db.query("select quality_json from vel_art_renders where id = $1", [staged.candidates[0].renderId]);
  const savedPrefs = await saveArtPreferences(db, owner, { style: "cyber_matrix", freedom: 100 });
  assert.equal(savedPrefs.freedom, 100);
  assert.equal(savedPrefs.style, "cyber_matrix");
  assert.equal((await readArtPreferences(db, owner)).saved, true);
  const afterMeta = await db.query("select quality_json from vel_art_renders where id = $1", [staged.candidates[0].renderId]);
  assert.equal(afterMeta[0].quality_json, beforeMeta[0].quality_json);
  const afterPrefs = await db.query("select render_id, geometry_render_id, art_role, style_locked, scene_hash from vel_collection_memberships where id = $1", [detail[0].id]);
  assert.deepEqual(afterPrefs[0], held[0]);
  const preset = await db.query("select style_preset from vel_encounter_collections where id = $1", [saved.collectionId]);
  assert.equal(preset[0].style_preset, "veiled_luminescence");
  await setLock(db, owner, { membershipId: detail[0].id, locked: false });
  setCompanionDriver(companionOf("after-pref"));
  const inherited = await previewStyle(db, owner, {
    collectionId: saved.collectionId,
    scope: "unlocked_only",
    presetId: "forged_relief",
    styleTouched: false,
    interpretiveFreedom: 0,
    freedomTouched: false,
    idempotencyKey: "style-5",
    confirmUnlockAll: false,
  });
  const inheritedRender = await db.query("select style_id, quality_json from vel_art_renders where id = $1", [inherited.candidates[0].renderId]);
  assert.equal(inheritedRender[0].style_id, "veiled_luminescence");
  const inheritedMeta = JSON.parse(inheritedRender[0].quality_json).companion;
  assert.equal(inheritedMeta.interpretiveFreedom, 100);
  assert.equal(inheritedMeta.freedomSource, "user-default");
  assert.equal(inheritedMeta.styleSource, "deck");
  assert.equal(afterMeta[0].quality_json, beforeMeta[0].quality_json);
  const otherDeck = await db.query("select count(*)::int as n from vel_collection_memberships where collection_id = $1", [named.id]);
  assert.equal(Number(otherDeck[0].n), 0);
  await assert.rejects(
    () => previewStyle(db, owner, { collectionId: named.id, scope: "unlock_all", presetId: "a custom prompt", idempotencyKey: "bad", confirmUnlockAll: true }),
    /four|Custom|no cards/i,
  );
  await pg.close();
});

test("opening style controls does not rewrite locks or room art", async () => {
  const style = await readFile(new URL("../src/components/encounter-style-deck.tsx", import.meta.url), "utf8");
  const cardStyle = await readFile(new URL("../src/components/card-art-style.tsx", import.meta.url), "utf8");
  const themes = await readFile(new URL("../src/lib/themes.ts", import.meta.url), "utf8");
  const preferences = await readFile(new URL("../src/components/art-preferences.tsx", import.meta.url), "utf8");
  assert.equal(style.includes("if (card.locked) lock.mutate"), false);
  assert.equal(style.includes("locked: stylized"), false);
  assert.ok(style.includes("locked: !card.locked"));
  assert.equal(cardStyle.includes("setEncounterLock"), false);
  assert.equal(themes.includes("style_preset") || themes.includes("render_id") || themes.includes("vel_reader_preferences"), false);
  assert.equal(preferences.includes("previewStyle") || preferences.includes("publishStyle"), false);
});

test("a settled cut keeps the true top and bottom, and hides them until both are revealed", async () => {
  const pg = new PGlite();
  await pg.waitReady;
  await migrate(pg);
  const db = sqlOf(pg);
  const owner = "user-cut";
  const session = await openSession(db, owner, { date: "2020-01-01", affinity: 3 });
  const order = Array.from({ length: 78 }, (_, index) => 77 - index);
  const clock = {
    acceptedAtUtc: "2026-11-15T09:59:00.000Z",
    timeZone: "Pacific/Honolulu",
    tzSource: "device",
  };
  await assert.rejects(
    () => reserveInitialCut(db, owner, { sessionId: session.id, order: order.slice(0, 77), hand: "LEFT", shuffleCount: 1, idempotencyKey: "cut-bad", ...clock }),
    /whole deck/,
  );
  const reserved = await reserveInitialCut(db, owner, { sessionId: session.id, order, hand: "LEFT", shuffleCount: 2, idempotencyKey: "cut-1", ...clock });
  assert.equal(reserved.remaining, 76);
  assert.equal(reserved.reused, false);
  const again = await reserveInitialCut(db, owner, {
    sessionId: session.id,
    order,
    hand: "RIGHT",
    shuffleCount: 9,
    idempotencyKey: "cut-1",
    acceptedAtUtc: "2026-11-15T10:00:02.000Z",
    timeZone: "Pacific/Honolulu",
    tzSource: "device",
  });
  assert.equal(again.reused, true);
  const pendingRows = await db.query("select pending_json, draw_pool_json, status, pair_revealed from vel_encounter_sessions where id = $1", [session.id]);
  const pending = JSON.parse(pendingRows[0].pending_json);
  assert.equal(pending.kind, "pair");
  assert.equal(pending.above, 77);
  assert.equal(pending.below, 0);
  assert.equal(pending.hand, "LEFT");
  assert.equal(pending.localDate, "2026-11-14");
  assert.equal(pending.cutContract, "as-above-so-below/17.3");
  assert.equal(pending.orderHash, createHash("sha256").update(order.join("\0")).digest("hex"));
  assert.equal(JSON.parse(pendingRows[0].draw_pool_json).length, 76);
  assert.equal(Number(pendingRows[0].pair_revealed), 0);
  const painted = await paintReservedPair(db, owner, { sessionId: session.id });
  assert.equal(painted.revealed, false);
  assert.equal(painted.left.face, "BACK");
  assert.equal(painted.right.face, "BACK");
  assert.equal(painted.left.side, "ABOVE");
  assert.equal(painted.right.side, "BELOW");
  const hidden = await readSession(db, owner, session.id);
  assert.equal(hidden.revealed, false);
  assert.equal(hidden.active[0].face, "BACK");
  assert.equal(hidden.active[1].face, "BACK");
  assert.equal(hidden.active[0].name, undefined);
  const shown = await revealPair(db, owner, session.id);
  assert.equal(shown.revealed, true);
  assert.ok(shown.active[0].name);
  assert.ok(shown.active[1].name);
  assert.notEqual(shown.active[0].face, "BACK");
  const cards = await db.query("select canonical_index from vel_encounter_cards where session_id = $1 order by created_at asc", [session.id]);
  assert.equal(Number(cards[0].canonical_index), 77);
  assert.equal(Number(cards[1].canonical_index), 0);
  await pg.close();
});

test("reopening a saved encounter keeps the stored cards and does not invent a missing explanation", async () => {
  const pg = new PGlite();
  await pg.waitReady;
  await migrate(pg);
  const db = sqlOf(pg);
  const owner = "user-revisit";
  const note = "Both passages carry “hearth”. That is not whole-card agreement.";
  const otherNote = "A later compiler wrote a different sentence.";
  const why = "Both passages were checked for “hearth”. The relation is boundary.";
  const hiddenNote = "HIDDEN_RELATION_NOTE_19";
  const geometry = { hash: "scene-child-19", joins: [{ id: "stem" }, { id: "return" }] };
  const leftGeometry = { hash: "scene-left-19", joins: [] };
  const rightGeometry = { hash: "scene-right-19", joins: [] };
  const oldGeometry = { hash: "scene-old-19", joins: [] };
  const pool = [4, 10, 22, 70];
  await db.query(
    `insert into vel_encounter_sessions
       (id, owner_id, recipe_date, affinity, status, active_ids_json, draw_pool_json, history_json, version, pending_json, pair_revealed)
     values
       ('sess-partial-19', $1, '2020-01-01', 0, 'PAIR_READY', $2, $3, '[]', 2, $4, 0),
       ('sess-empty-19', $1, '2019-05-05', 3, 'RENDERING', '[]', $5, '[]', 1, '{"kind":"pair"}', 0),
       ('sess-saved-19', $1, '2021-08-08', 1, 'SINGLE_READY', '["child-19"]', $3, '["commit-19","commit-old-19"]', 6, null, 1)`,
    [
      owner,
      JSON.stringify(["left-hidden-19", "right-hidden-19"]),
      JSON.stringify(pool),
      JSON.stringify({ kind: "pair", above: 77, below: 0 }),
      JSON.stringify([9, 8, 7]),
    ],
  );
  const hiddenMeaning = {
    name: "Should Stay Hidden",
    core: "secret core",
    upright: "secret upright",
    shadow: "secret shadow",
    provenance: { relation: "disagreement", term: "secret", note: hiddenNote, hypotheses: ["do not show this"] },
  };
  await insertCard(db, {
    id: "left-hidden-19",
    owner,
    sessionId: "sess-partial-19",
    kind: "canonical_draw",
    index: 77,
    meaning: hiddenMeaning,
    compound: { orientation: "reversed", provenance: hiddenMeaning.provenance, side: "ABOVE" },
    scene: leftGeometry,
  });
  await insertCard(db, {
    id: "right-hidden-19",
    owner,
    sessionId: "sess-partial-19",
    kind: "canonical_draw",
    index: 0,
    meaning: { ...hiddenMeaning, name: "Also Hidden" },
    compound: { side: "BELOW" },
    scene: rightGeometry,
  });
  await insertCard(db, {
    id: "left-19",
    owner,
    sessionId: "sess-saved-19",
    kind: "canonical_draw",
    index: 11,
    meaning: { name: "Left Source", core: "left core", upright: "left upright", shadow: "left shadow" },
    compound: { orientation: "reversed", side: "ABOVE" },
    scene: leftGeometry,
  });
  await insertCard(db, {
    id: "right-19",
    owner,
    sessionId: "sess-saved-19",
    kind: "canonical_draw",
    index: 22,
    meaning: { name: "Right Source", core: "right core", upright: "right upright", shadow: "right shadow", orientation: "reversed" },
    compound: { orientation: "shadow", side: "BELOW" },
    scene: rightGeometry,
  });
  await insertCard(db, {
    id: "child-19",
    owner,
    sessionId: "sess-saved-19",
    kind: "emergent",
    index: null,
    parents: ["left-19", "right-19"],
    meaning: {
      name: "Kept Meeting",
      core: "kept core",
      upright: "kept upright",
      shadow: "kept shadow",
      provenance: { relation: "mutual-term", term: "other", note: otherNote, hypotheses: ["A different why."] },
    },
    compound: {
      parents: ["Left Source", "Right Source"],
      term: "hearth",
      relation: "boundary",
      outcome: "understood_boundary",
      provenance: { relation: "boundary", term: "hearth", note, hypotheses: [why] },
    },
    scene: geometry,
    outcome: "understood_boundary",
  });
  await insertCard(db, {
    id: "old-child-19",
    owner,
    sessionId: "sess-saved-19",
    kind: "emergent",
    index: null,
    parents: ["left-19", "right-19"],
    meaning: { name: "Older Meeting", core: "old core", upright: "old upright", shadow: "old shadow" },
    compound: { parents: ["Left Source", "Right Source"] },
    scene: oldGeometry,
    outcome: "earned_confluence",
  });
  await db.query(
    `insert into vel_encounter_commits
       (id, session_id, owner_id, left_parent_id, right_parent_id, child_id, outcome, commit_sha256, idempotency_key)
     values
       ('commit-19', 'sess-saved-19', $1, 'left-19', 'right-19', 'child-19', 'understood_boundary', 'sha-child-19', 'commit-key-19'),
       ('commit-old-19', 'sess-saved-19', $1, 'left-19', 'right-19', 'old-child-19', 'earned_confluence', 'sha-old-19', 'commit-key-old-19')`,
    [owner],
  );
  const before = await freezeEncounter(db);

  const partial = await readSession(db, owner, "sess-partial-19");
  assert.equal(partial.status, "PAIR_READY");
  assert.equal(partial.revealed, false);
  assert.deepEqual(partial.pool, pool);
  assert.deepEqual(partial.active.map((card) => card.id), ["left-hidden-19", "right-hidden-19"]);
  assert.equal(partial.active[0].face, "BACK");
  assert.equal(partial.active[1].face, "BACK");
  assert.equal(partial.active[0].relationRecorded, false);
  assert.equal(partial.active[0].cardWhyRecorded, false);
  assert.equal(partial.active[0].orientationRecorded, false);
  const hiddenText = JSON.stringify(partial.active);
  assert.equal(hiddenText.includes(hiddenNote), false);
  assert.equal(hiddenText.includes("Should Stay Hidden"), false);
  assert.equal(hiddenText.includes("secret upright"), false);

  const preparing = await readSession(db, owner, "sess-empty-19");
  assert.equal(preparing.status, "RENDERING");
  assert.deepEqual(preparing.active, []);
  assert.deepEqual(preparing.pool, [9, 8, 7]);
  assert.equal(preparing.history.length, 0);

  const saved = await readSession(db, owner, "sess-saved-19");
  assert.deepEqual(saved.pool, pool);
  assert.deepEqual(saved.active.map((card) => card.id), ["child-19"]);
  const child = saved.active[0];
  assert.equal(child.kind, "emergent");
  assert.equal(child.name, "Kept Meeting");
  assert.equal(child.canonicalIndex, null);
  assert.deepEqual(child.parentIds, ["left-19", "right-19"]);
  assert.equal(child.sceneHash, "scene-child-19");
  assert.equal(child.orientationRecorded, false);
  assert.equal(child.orientation, null);
  assert.equal(child.relationRecorded, true);
  assert.equal(child.relation, "boundary");
  assert.equal(child.relationTerm, "hearth");
  assert.equal(child.relationNote, note);
  assert.deepEqual(child.cardWhy, [why]);
  assert.equal(JSON.stringify(child).includes(otherNote), false);
  assert.equal(child.joins, 2);
  const historyChild = saved.history.find((item) => item.child.id === "child-19");
  assert.equal(historyChild.left.id, "left-19");
  assert.equal(historyChild.right.id, "right-19");
  assert.equal(historyChild.left.canonicalIndex, 11);
  assert.equal(historyChild.right.canonicalIndex, 22);
  assert.equal(historyChild.left.orientation, "reversed");
  assert.equal(historyChild.left.orientationRecorded, true);
  assert.equal(historyChild.right.orientationRecorded, false);
  assert.equal(historyChild.left.relationRecorded, false);
  assert.equal(historyChild.child.relationNote, note);
  const older = saved.history.find((item) => item.child.id === "old-child-19").child;
  assert.equal(older.name, "Older Meeting");
  assert.equal(older.outcome, "earned_confluence");
  assert.equal(older.relationRecorded, false);
  assert.equal(older.relation, null);
  assert.equal(older.relationNote, null);
  assert.equal(older.cardWhyRecorded, false);
  assert.equal(older.orientationRecorded, false);
  assert.equal(older.sceneHash, "scene-old-19");

  const again = await readSession(db, owner, "sess-saved-19");
  assert.equal(again.version, saved.version);
  assert.equal(again.active[0].relationNote, note);
  assert.deepEqual(await freezeEncounter(db), before);

  await db.query(
    `insert into vel_encounter_collections
       (id, owner_id, name, landing_zone, style_preset, style_version, version, deck_id)
     values ('col-19', $1, 'Kept shelf', 0, 'veiled_luminescence', '18.1.0', 1, 19)`,
    [owner],
  );
  const oldSnapshot = { meaning: { name: "Older Meeting", upright: "old upright" }, sceneHash: "scene-old-19", geometry: oldGeometry, kind: "emergent" };
  const keptSnapshot = {
    meaning: {
      name: "Kept Meeting",
      upright: "kept upright",
      provenance: { relation: "boundary", term: "hearth", note, hypotheses: [why] },
    },
    compound: { orientation: "upright" },
    sceneHash: "scene-child-19",
    geometry,
    kind: "emergent",
  };
  await db.query(
    `insert into vel_adopted_cards
       (id, owner_id, source_card_id, source_snapshot_json, personal_json, author_version, approval_json)
     values
       ('adopt-old-19', $1, 'old-child-19', $2, $3, 1, '{}'),
       ('adopt-19', $1, 'child-19', $4, $5, 1, '{}')`,
    [
      owner,
      JSON.stringify(oldSnapshot),
      JSON.stringify({ name: "Older personal", upright: "DO_NOT_USE_AS_WHY", shadow: "personal shadow", keywords: ["old"] }),
      JSON.stringify(keptSnapshot),
      JSON.stringify({ name: "Kept personal", upright: "DO_NOT_USE_AS_WHY", shadow: "personal shadow", keywords: ["kept"] }),
    ],
  );
  await db.query(
    `insert into vel_collection_memberships
       (id, collection_id, adopted_card_id, owner_id, position, render_id, styled, style_locked, scene_hash, geometry_render_id, art_role)
     values
       ('mem-old-19', 'col-19', 'adopt-old-19', $1, 1, null, 0, 0, 'scene-old-19', null, 'geometry'),
       ('mem-19', 'col-19', 'adopt-19', $1, 2, null, 0, 0, 'scene-child-19', null, 'geometry')`,
    [owner],
  );
  const detail = await collectionDetail(db, owner, "col-19");
  assert.equal(detail.deckId, 19);
  assert.deepEqual(detail.cards.map((card) => card.adoptedId), ["adopt-old-19", "adopt-19"]);
  assert.equal(detail.cards[0].name, "Older personal");
  assert.equal(detail.cards[0].upright, "DO_NOT_USE_AS_WHY");
  assert.equal(detail.cards[0].relationRecorded, false);
  assert.equal(detail.cards[0].cardWhyRecorded, false);
  assert.equal(detail.cards[0].orientationRecorded, false);
  assert.equal(detail.cards[0].sceneHash, "scene-old-19");
  assert.equal(detail.cards[1].relation, "boundary");
  assert.equal(detail.cards[1].relationTerm, "hearth");
  assert.equal(detail.cards[1].relationNote, note);
  assert.deepEqual(detail.cards[1].cardWhy, [why]);
  assert.equal(detail.cards[1].orientation, "upright");
  assert.equal(detail.cards[1].upright, "DO_NOT_USE_AS_WHY");
  assert.equal(JSON.stringify(detail.cards[1]).includes(otherNote), false);
  const snapshots = await db.query("select source_snapshot_json from vel_adopted_cards where owner_id = $1 order by id", [owner]);
  assert.equal(snapshots[0].source_snapshot_json, JSON.stringify(keptSnapshot));
  assert.equal(snapshots[1].source_snapshot_json, JSON.stringify(oldSnapshot));

  const source = await readFile(new URL("../src/lib/encounters/store.mjs", import.meta.url), "utf8");
  const readBody = source.slice(source.indexOf("export async function readSession"), source.indexOf("export async function beginDraft"));
  const detailBody = source.slice(source.indexOf("export async function collectionDetail"), source.indexOf("export async function setLock"));
  for (const body of [readBody, detailBody]) {
    assert.equal(body.includes("compileEncounterPair"), false);
    assert.equal(body.includes("renderGeometry"), false);
    assert.equal(body.includes("previewEncounterGeometry"), false);
    assert.equal(body.includes("compileCodexManifest"), false);
    assert.equal(body.includes("explainCodex"), false);
  }
  const table = await readFile(new URL("../src/components/encounter-table.tsx", import.meta.url), "utf8");
  const shelf = await readFile(new URL("../src/components/encounter-style-deck.tsx", import.meta.url), "utf8");
  const bench = await readFile(new URL("../src/components/encounter-diagnostics.tsx", import.meta.url), "utf8");
  for (const file of [table, shelf]) {
    assert.equal(file.includes("Orientation was not recorded."), true);
    assert.equal(file.includes("Why this relation was not recorded."), true);
    assert.equal(file.includes("Why this card was not recorded."), true);
    assert.equal(file.includes("previewEncounterGeometry"), false);
    assert.equal(file.includes("compileEncounterPair"), false);
  }
  assert.equal(bench.includes("previewEncounterGeometry"), true);
  assert.equal(bench.includes("Show this relation"), true);
  assert.equal(bench.includes("Why this card?"), true);
  await pg.close();
});

async function insertCard(db, card) {
  await db.query(
    `insert into vel_encounter_cards
       (id, owner_id, session_id, kind, canon_hash, canonical_index, parent_ids_json, semantics_json, compound_json, outcome, evidence_json, scene_hash, scene_json)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'[]',$11,$12)`,
    [
      card.id,
      card.owner,
      card.sessionId,
      card.kind,
      CANON_HASH,
      card.index,
      JSON.stringify(card.parents || []),
      JSON.stringify(card.meaning),
      JSON.stringify(card.compound),
      card.outcome || "solo",
      card.scene.hash,
      JSON.stringify(card.scene),
    ],
  );
}

async function freezeEncounter(db) {
  const cards = await db.query(
    "select id, compound_json, semantics_json, scene_hash, scene_json, canonical_index, parent_ids_json from vel_encounter_cards order by id",
  );
  const sessions = await db.query(
    "select id, status, active_ids_json, draw_pool_json, history_json, version, pair_revealed, pending_json from vel_encounter_sessions order by id",
  );
  const commits = await db.query(
    "select id, outcome, left_parent_id, right_parent_id, child_id from vel_encounter_commits order by id",
  );
  const counts = await db.query(
    `select
       (select count(*)::int from vel_encounter_cards) as cards,
       (select count(*)::int from vel_art_renders) as renders,
       (select count(*)::int from vel_generation_events) as events,
       (select count(*)::int from vel_encounter_commits) as commits`,
  );
  return {
    cards,
    sessions,
    commits,
    counts: {
      cards: Number(counts[0].cards),
      renders: Number(counts[0].renders),
      events: Number(counts[0].events),
      commits: Number(counts[0].commits),
    },
  };
}
