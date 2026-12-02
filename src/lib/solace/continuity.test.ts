import assert from "node:assert/strict";
import test from "node:test";
import {
  classifySendFailure,
  commitLegacyRecovery,
  conversationReady,
  dockSpanHeight,
  initialDockSpan,
  linkJournal,
  markInterrupted,
  persistRecord,
  planLegacyClaim,
  prepareOutgoing,
  recoverFailedDraft,
  rejectForeignAccount,
  resolveAccountThread,
  runGuardedDispatch,
  safeReturnPath,
  sameDispatch,
  shouldFollowTranscript,
  type DispatchIdentity,
} from "./continuity.ts";
import { EMPTY_SEAT, preferLiveSeat, reseat, type Seat } from "./seat.ts";

function seat(text: string, extra: Partial<Seat> = {}): Seat {
  return {
    ...EMPTY_SEAT,
    conversationId: "conv-1",
    revision: 1,
    updatedAt: 1,
    ...extra,
    messages: extra.messages ?? [{ id: "1", role: "user", content: text }],
  };
}

function identity(patch: Partial<DispatchIdentity> = {}): DispatchIdentity {
  return {
    accountId: "reader",
    generation: 2,
    conversationId: "conv",
    revision: 4,
    op: 1,
    permitted: true,
    ...patch,
  };
}

test("a newer conversation is kept when an older account snapshot is still on the device", () => {
  const stored = seat("old", { revision: 1, updatedAt: 10 });
  const live = seat("new", { revision: 5, updatedAt: 50 });
  assert.equal(preferLiveSeat(live, stored), true);
  const moved = reseat({ bound: null, next: "reader", live, stored, owner: "reader" });
  assert.equal(moved.action, "keep");
  assert.equal(moved.saveCurrent?.seat.messages[0]?.content, "new");
  const resolved = resolveAccountThread({ accountId: "reader", stored, legacyOwner: "reader", legacy: live, empty: EMPTY_SEAT });
  assert.equal(resolved.seat.messages[0]?.content, "new");
  assert.equal(resolved.legacyOffer, false);
});

test("two accounts keep separate threads and an unowned legacy conversation is not assigned", () => {
  const first = reseat({ bound: null, next: "a", live: seat("alpha"), stored: null, owner: null });
  assert.equal(first.saveCurrent?.id, "a");
  const out = reseat({ bound: "a", next: null, live: seat("alpha"), stored: null, owner: "a" });
  assert.equal(out.seat?.messages.length, 0);
  const other = reseat({ bound: null, next: "b", live: EMPTY_SEAT, stored: null, owner: "a" });
  assert.equal(other.seat?.messages.length, 0);
  const back = reseat({ bound: "b", next: "a", live: EMPTY_SEAT, stored: seat("alpha"), owner: "a" });
  assert.equal(back.seat?.messages[0]?.content, "alpha");
  const unowned = resolveAccountThread({
    accountId: "b",
    stored: null,
    legacyOwner: null,
    legacy: seat("not mine"),
    empty: EMPTY_SEAT,
  });
  assert.equal(unowned.seat.messages.length, 0);
  assert.equal(unowned.legacyOffer, true);
  const foreign = resolveAccountThread({
    accountId: "b",
    stored: seat("beta", { conversationId: "b" }),
    legacyOwner: "a",
    legacy: seat("alpha"),
    empty: EMPTY_SEAT,
  });
  assert.equal(foreign.seat.messages[0]?.content, "beta");
});

test("saving to a journal keeps the conversation identity, and the same title does not", () => {
  const linked = linkJournal({ conversationId: "conv", journalId: null, revision: 2 }, "journal-1");
  assert.equal(linked.conversationId, "conv");
  assert.equal(linked.journalId, "journal-1");
  assert.equal(linked.revision, 3);
  const again = linkJournal({ conversationId: "other", journalId: "journal-1", revision: 1 }, "journal-9");
  assert.notEqual(again.conversationId, "conv");
});

test("an obsolete dispatch makes no provider call, and a mismatched account is refused", async () => {
  let calls = 0;
  let generation = 2;
  const bound = identity();
  const result = await runGuardedDispatch({
    bound,
    live: () => identity({ generation }),
    prepare: async () => {
      generation = 9;
    },
    dispatch: async () => {
      calls += 1;
    },
  });
  assert.equal(result, "aborted");
  assert.equal(calls, 0);
  let sent = 0;
  const ok = await runGuardedDispatch({
    bound,
    live: () => bound,
    prepare: async () => undefined,
    dispatch: async () => {
      sent += 1;
    },
  });
  assert.equal(ok, "sent");
  assert.equal(sent, 1);
  assert.equal(sameDispatch(bound, identity({ conversationId: "other" })), false);
  assert.equal(sameDispatch(bound, identity({ permitted: false })), false);
  assert.equal(rejectForeignAccount("reader", "other"), true);
  assert.equal(rejectForeignAccount("reader", "reader"), false);
  assert.equal(rejectForeignAccount(undefined, "reader"), true);
  assert.equal(rejectForeignAccount("", "reader"), true);
});

test("a failed send can be retried once, and a newer draft is left alone", () => {
  const first = prepareOutgoing([], "again", () => "u1");
  assert.equal(first.added, true);
  const interrupted = markInterrupted(first.messages, "u1");
  assert.equal(interrupted[0]?.state, "interrupted");
  const retry = prepareOutgoing(interrupted, "again", () => "u2");
  assert.equal(retry.added, false);
  assert.equal(retry.messages.length, 1);
  assert.equal(retry.messages[0]?.state, undefined);
  const other = prepareOutgoing(interrupted, "a newer line", () => "u3");
  assert.equal(other.added, true);
  assert.equal(other.messages.length, 2);
  assert.equal(recoverFailedDraft("still writing", "again"), "still writing");
  assert.equal(recoverFailedDraft("  ", "again"), "again");
});

test("storage failure is reported and a portrait dock stays compact", () => {
  const failed = persistRecord(() => {
    throw new Error("quota");
  }, "{}");
  assert.equal(failed.ok, false);
  if (!failed.ok) assert.match(failed.reason, /quota/);
  assert.equal(persistRecord(() => undefined, "{}").ok, true);
  const phone = 800;
  const compact = dockSpanHeight("compact", phone);
  const taller = dockSpanHeight("conversation", phone);
  assert.ok(compact / phone >= 0.25 && compact / phone <= 0.36);
  assert.ok(taller / phone >= 0.5 && taller / phone <= 0.65);
  assert.ok(taller > compact);
  assert.ok(dockSpanHeight("voice", phone) <= 128);
  assert.ok(dockSpanHeight("voice", phone) < compact);
  assert.equal(dockSpanHeight("compact", phone), dockSpanHeight("compact", phone));
  assert.equal(initialDockSpan("conversation", 480), "compact");
  assert.equal(initialDockSpan("conversation", 800), "conversation");
  assert.equal(shouldFollowTranscript(20), true);
  assert.equal(shouldFollowTranscript(200), false);
  assert.equal(safeReturnPath("/table?card=1"), "/table?card=1");
  assert.equal(safeReturnPath("https://example.com"), null);
  assert.equal(safeReturnPath("//evil"), null);
});

test("switching accounts never copies one conversation onto the other, even if the owner marker and revision disagree", () => {
  const alpha = seat("alpha", { conversationId: "a", revision: 2, updatedAt: 20, draft: "from a" });
  const beta = seat("beta", { conversationId: "b", revision: 1, updatedAt: 10, draft: "from b" });
  const toB = reseat({ bound: "a", next: "b", live: alpha, stored: beta, owner: "a" });
  assert.equal(toB.action, "apply");
  assert.equal(toB.seat?.messages[0]?.content, "beta");
  assert.equal(toB.seat?.draft, "from b");
  assert.equal(toB.savePrevious?.id, "a");
  assert.equal(toB.savePrevious?.seat.messages[0]?.content, "alpha");
  assert.equal(toB.saveCurrent, null);

  const betaLive = seat("beta-live", { conversationId: "b", revision: 9, updatedAt: 90, draft: "b draft" });
  const back = reseat({ bound: "b", next: "a", live: betaLive, stored: alpha, owner: "a" });
  assert.equal(back.seat?.messages[0]?.content, "alpha");
  assert.equal(back.seat?.draft, "from a");
  assert.equal(back.savePrevious?.id, "b");
  assert.equal(back.savePrevious?.seat.draft, "b draft");
  assert.notEqual(back.saveCurrent?.seat.messages[0]?.content, "beta-live");

  const same = reseat({ bound: "a", next: "a", live: alpha, stored: beta, owner: "b" });
  assert.equal(same.action, "keep");
  assert.equal(same.savePrevious, null);
});

test("conversation contents stay hidden until the loaded session matches", () => {
  assert.equal(conversationReady({ pending: true, accountId: "a", sessionId: "1", loadedAccountId: "a", loadedSessionId: "1" }), false);
  assert.equal(conversationReady({ pending: false, accountId: "a", sessionId: "2", loadedAccountId: "a", loadedSessionId: "1" }), false);
  assert.equal(conversationReady({ pending: false, accountId: null, sessionId: null, loadedAccountId: null, loadedSessionId: null }), false);
  assert.equal(conversationReady({ pending: false, accountId: "a", sessionId: "1", loadedAccountId: "a", loadedSessionId: "1" }), true);
});

test("legacy recovery keeps the original until the new seat is stored, and drops a foreign journal", () => {
  const active = seat("current", { conversationId: "live", draft: "still writing" });
  const legacy = seat("recovered", { conversationId: "old", journalId: "foreign" });
  const held = planLegacyClaim({ active, legacy, ownsJournal: () => false, replace: false });
  assert.equal(held.action, "need-choice");
  assert.equal(held.seat, null);
  const replaced = planLegacyClaim({ active, legacy, ownsJournal: () => false, replace: true });
  assert.equal(replaced.action, "apply");
  assert.equal(replaced.seat?.messages[0]?.content, "recovered");
  assert.equal(replaced.seat?.journalId, null);
  const keptLink = planLegacyClaim({
    active: seat("", { messages: [], draft: "" }),
    legacy,
    ownsJournal: (id) => id === "foreign",
    replace: false,
  });
  assert.equal(keptLink.action, "apply");
  assert.equal(keptLink.seat?.journalId, "foreign");
  let removed = false;
  const failed = commitLegacyRecovery({
    writeSeat: () => {
      throw new Error("quota");
    },
    removeLegacy: () => {
      removed = true;
    },
    seatJson: "{}",
  });
  assert.equal(failed.ok, false);
  assert.equal(removed, false);
  const saved = commitLegacyRecovery({
    writeSeat: () => undefined,
    removeLegacy: () => {
      removed = true;
    },
    seatJson: "{}",
  });
  assert.equal(saved.ok, true);
  assert.equal(removed, true);
});

test("a current provider failure can be recovered, and an account or consent change cannot", () => {
  const ticket = { op: 3, generation: 2, accountId: "a", conversationKey: "conv", revision: 4 };
  assert.equal(
    classifySendFailure({
      ticket,
      live: { op: 3, generation: 2, accountId: "a", conversationId: "conv", revision: 4, permitted: true },
    }),
    "failed",
  );
  assert.equal(
    classifySendFailure({
      ticket,
      live: { op: 3, generation: 2, accountId: "b", conversationId: "conv", revision: 4, permitted: true },
    }),
    "stale",
  );
  assert.equal(
    classifySendFailure({
      ticket,
      live: { op: 4, generation: 2, accountId: "a", conversationId: "conv", revision: 4, permitted: true },
    }),
    "stale",
  );
  assert.equal(
    classifySendFailure({
      ticket,
      live: { op: 3, generation: 9, accountId: "a", conversationId: "conv", revision: 4, permitted: true },
    }),
    "stale",
  );
  assert.equal(
    classifySendFailure({
      ticket,
      live: { op: 3, generation: 2, accountId: "a", conversationId: "conv", revision: 4, permitted: false },
    }),
    "stale",
  );
  assert.equal(
    classifySendFailure({
      ticket,
      live: { op: 3, generation: 2, accountId: "a", conversationId: "other", revision: 4, permitted: true },
    }),
    "stale",
  );
});
