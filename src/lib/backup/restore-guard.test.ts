import assert from "node:assert/strict";
import test from "node:test";
import { assertCommitIdentity, assertPreviewFresh, consentIntent, restoredConsentMatches, type RestorePreview } from "./restore-guard.ts";

function preview(patch: Partial<RestorePreview> = {}): RestorePreview {
  return {
    accountId: "acct",
    generation: 3,
    password: "secret",
    journalRevision: "j1",
    consentRevision: 4,
    fingerprint: "theme-a",
    ...patch,
  };
}

test("a successful restore survives the preference and consent changes it just made", () => {
  const binding = preview();
  assert.doesNotThrow(() => assertPreviewFresh(binding, preview()));
  const after = preview({ consentRevision: 5, fingerprint: "theme-b" });
  assert.throws(() => assertPreviewFresh(binding, after), /Settings changed|AI record changed/);
  assert.doesNotThrow(() => assertCommitIdentity(binding, after));
  assert.equal(restoredConsentMatches("disabled", "enabled", "disabled"), true);
  assert.equal(restoredConsentMatches(null, "enabled", "enabled"), true);
  assert.equal(restoredConsentMatches(null, "enabled", "disabled"), false);
});

test("consent metadata follows the live choice and does not replay a captured enable", () => {
  assert.equal(consentIntent({ ai: "apply-disabled", applyMetadata: true, choice: "", enableAi: false, liveState: "enabled" }), "disabled");
  assert.equal(consentIntent({ ai: "ask-enable", applyMetadata: false, choice: "", enableAi: false, liveState: "disabled" }), null);
  assert.equal(consentIntent({ ai: "ask-enable", applyMetadata: false, choice: "", enableAi: true, liveState: "disabled" }), "enabled");
  assert.equal(consentIntent({ ai: "leave", applyMetadata: true, choice: "enabled", enableAi: true, liveState: "disabled" }), "disabled");
  assert.equal(consentIntent({ ai: "leave", applyMetadata: false, choice: "enabled", enableAi: true, liveState: "disabled" }), null);
  assert.equal(consentIntent({ ai: "ask-choice", applyMetadata: false, choice: "enabled", enableAi: false, liveState: "unchosen" }), "enabled");
});

test("a different account, generation, password, or journal still rejects the commit", () => {
  const binding = preview();
  assert.throws(() => assertCommitIdentity(binding, preview({ generation: 9 })), /another session/);
  assert.throws(() => assertCommitIdentity(binding, preview({ accountId: "other" })), /another session/);
  assert.throws(() => assertCommitIdentity(binding, preview({ password: "other" })), /password/);
  assert.throws(() => assertCommitIdentity(binding, preview({ journalRevision: "j2" })), /Journals/);
});
