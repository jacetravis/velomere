import assert from "node:assert/strict";
import test from "node:test";
import { DIRECT_TRANSFER_ENABLED, SCRIPTORIUM_ORIGIN, claimTransfer, directTransferBlocker, scriptoriumHref, type TransferClaim } from "./contract.ts";

const token: TransferClaim = {
  id: "t1",
  ownerId: "reader",
  purpose: "reliquary-import",
  expiresAt: 100,
  digest: "abc",
  used: false,
};

test("the scriptorium entry is the allowlisted origin and direct transfer stays off", () => {
  assert.equal(scriptoriumHref(), `${SCRIPTORIUM_ORIGIN}/`);
  assert.equal(DIRECT_TRANSFER_ENABLED, false);
  assert.match(directTransferBlocker(), /ZIP/);
  assert.equal(claimTransfer(token, { ownerId: "reader", now: 10, digest: "abc", origin: SCRIPTORIUM_ORIGIN }).reason, "disabled");
});

test("a transfer still refuses the wrong owner, a replay, expiry, and a bad digest", () => {
  assert.equal(claimTransfer({ ...token, used: true }, { ownerId: "reader", now: 10, digest: "abc", origin: SCRIPTORIUM_ORIGIN }).reason, "replay");
  assert.equal(claimTransfer(token, { ownerId: "other", now: 10, digest: "abc", origin: SCRIPTORIUM_ORIGIN }).reason, "owner");
  assert.equal(claimTransfer(token, { ownerId: "reader", now: 100, digest: "abc", origin: SCRIPTORIUM_ORIGIN }).reason, "expired");
  assert.equal(claimTransfer(token, { ownerId: "reader", now: 10, digest: "nope", origin: SCRIPTORIUM_ORIGIN }).reason, "integrity");
  assert.equal(claimTransfer(token, { ownerId: "reader", now: 10, digest: "abc", origin: "https://evil.example" }).reason, "origin");
});
