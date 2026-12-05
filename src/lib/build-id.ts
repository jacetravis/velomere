const FINGERPRINT = /^[a-f0-9]{64}$/;
const REVISION = /^[0-9a-f]{40}$/;

export type BuildIdentityInput = {
  fingerprint?: unknown;
  revision?: unknown;
};

export type BuildIdView = {
  fingerprintLabel: string;
  revisionLabel: string;
  copyText: string;
};

/** Labels for Settings. A missing or malformed value stays "unavailable"; it is never replaced with a sample revision. */
export function buildIdView(identity: BuildIdentityInput | null | undefined): BuildIdView {
  const fingerprint = typeof identity?.fingerprint === "string" && FINGERPRINT.test(identity.fingerprint) ? identity.fingerprint : null;
  const revision = typeof identity?.revision === "string" && REVISION.test(identity.revision) ? identity.revision : null;
  const fingerprintLabel = fingerprint ?? "unavailable";
  const revisionLabel = revision ?? "unavailable";
  return {
    fingerprintLabel,
    revisionLabel,
    copyText: `fingerprint: ${fingerprintLabel}\nsource revision: ${revisionLabel}`,
  };
}
