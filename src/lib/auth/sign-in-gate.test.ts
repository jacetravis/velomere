import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { resolveSignInGateState, signInSurface } from "./sign-in-gate.ts";

describe("resolveSignInGateState", () => {
  it("is pending while the session check is in flight, user or not", () => {
    assert.equal(
      resolveSignInGateState({ isPending: true, hasUser: false }),
      "pending",
    );
    assert.equal(
      resolveSignInGateState({ isPending: true, hasUser: true }),
      "pending",
    );
  });

  it("is signed_in once a user is present", () => {
    assert.equal(
      resolveSignInGateState({ isPending: false, hasUser: true }),
      "signed_in",
    );
  });

  it("is signed_out only after the check resolved with no user", () => {
    assert.equal(
      resolveSignInGateState({ isPending: false, hasUser: false }),
      "signed_out",
    );
  });
});

describe("signInSurface", () => {
  it("keeps the sign-in screen while a pressed button is still opening", () => {
    assert.equal(
      signInSurface({ isPending: true, hasUser: false, departing: true }),
      "sign-in",
    );
  });

  it("shows the opening hold only when nobody has pressed a button", () => {
    assert.equal(
      signInSurface({ isPending: true, hasUser: false, departing: false }),
      "hold",
    );
  });

  it("enters the app once the session is actually signed in", () => {
    assert.equal(
      signInSurface({ isPending: false, hasUser: true, departing: true }),
      "app",
    );
  });
});
