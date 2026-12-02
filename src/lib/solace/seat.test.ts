import assert from "node:assert/strict";
import test from "node:test";
import { EMPTY_SEAT, reseat, type Seat } from "./seat.ts";

function seat(text: string): Seat {
  return {
    messages: [{ id: "1", role: "user", content: text }],
    shared: null,
    journalId: null,
    resumed: false,
    vowAt: null,
  };
}

test("the first account keeps the conversation already on this device", () => {
  const live = seat("hello");
  const moved = reseat({ bound: null, next: "a", live, stored: null, owner: null });
  assert.equal(moved.action, "keep");
  assert.equal(moved.owner, "a");
  assert.equal(moved.saveCurrent?.seat.messages[0]?.content, "hello");
});

test("signing out parks the seat and a different account does not inherit it", () => {
  const live = seat("private");
  const out = reseat({ bound: "a", next: null, live, stored: null, owner: "a" });
  assert.equal(out.seat, EMPTY_SEAT);
  assert.equal(out.savePrevious?.id, "a");
  const other = reseat({ bound: null, next: "b", live: EMPTY_SEAT, stored: null, owner: "a" });
  assert.deepEqual(other.seat, EMPTY_SEAT);
  const back = reseat({ bound: "b", next: "a", live: EMPTY_SEAT, stored: live, owner: "a" });
  assert.equal(back.seat?.messages[0]?.content, "private");
});

test("an older saved seat does not replace a newer conversation for the same account", () => {
  const stored = seat("old");
  stored.revision = 1;
  stored.updatedAt = 10;
  const live = seat("new");
  live.revision = 4;
  live.updatedAt = 40;
  const moved = reseat({ bound: null, next: "a", live, stored, owner: "a" });
  assert.equal(moved.action, "keep");
  assert.equal(moved.saveCurrent?.seat.messages[0]?.content, "new");
});
