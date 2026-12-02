export type RestoreIdentity = {
  accountId: string;
  generation: number;
  password: string;
  journalRevision: string;
};

export type RestorePreview = RestoreIdentity & {
  consentRevision: number;
  fingerprint: string;
};

export type ConsentState = "enabled" | "disabled" | "unchosen";

export function assertPreviewFresh(binding: RestorePreview, live: RestorePreview) {
  assertSameSession(binding, live);
  if (live.consentRevision !== binding.consentRevision) throw new Error("The AI record changed. Open the file again.");
  if (live.fingerprint !== binding.fingerprint) throw new Error("Settings changed after this preview. Open the file again.");
}

/** Identity after a restore has started. The restore's own preference and consent writes must not fail this check. */
export function assertCommitIdentity(binding: RestoreIdentity, live: RestoreIdentity) {
  assertSameSession(binding, live);
}

function assertSameSession(binding: RestoreIdentity, live: RestoreIdentity) {
  if (binding.accountId !== live.accountId || binding.generation !== live.generation) {
    throw new Error("That preview belongs to another session. Open the file again.");
  }
  if (binding.password !== live.password) throw new Error("The password changed. Open the file again.");
  if (binding.journalRevision !== live.journalRevision) throw new Error("Journals changed after this preview. Open the file again.");
}

export function consentIntent(input: {
  ai: "apply-disabled" | "ask-enable" | "ask-choice" | "leave";
  applyMetadata: boolean;
  choice: string;
  enableAi: boolean;
  liveState: ConsentState | null;
}): "enabled" | "disabled" | null {
  if (input.ai === "apply-disabled") return "disabled";
  if (input.ai === "ask-enable") return input.enableAi ? "enabled" : null;
  if (input.ai === "ask-choice") {
    if (input.choice === "enabled" || input.choice === "disabled") return input.choice;
    return null;
  }
  if (input.applyMetadata && (input.liveState === "enabled" || input.liveState === "disabled")) return input.liveState;
  return null;
}

export function restoredConsentMatches(
  intended: "enabled" | "disabled" | null,
  before: ConsentState | null,
  after: ConsentState | null,
) {
  if (intended) return after === intended;
  return after === before;
}
