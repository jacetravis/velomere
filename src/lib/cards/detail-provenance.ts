/** Display labels for card and deck detail. Nothing here is stored or fetched. */

export type TrustedSourceEvidence = {
  id: string;
  explicit: "verified-source";
};

/**
 * Checked source records. Empty until a record is added by hand.
 * A title, URL, import, free-text citation, blank legacy field, or model text is not an entry.
 */
export const TRUSTED_SOURCE_EVIDENCE: readonly TrustedSourceEvidence[] = [];

export type SourceClaim = {
  evidenceId?: string | null;
  explicit?: string | null;
  title?: string | null;
  url?: string | null;
  imported?: boolean;
  legacy?: boolean;
  aiText?: boolean;
};

export type CardTextClass = {
  kind: "verified-source" | "unverified";
  label: "Verified source" | "Unverified";
  text: string;
  generated: string;
  affinity: string | null;
};

const GENERATED = /\n\n\[PERSONALIZED (CONTEXT|COUNTERREADING) — ([^\]]+)\]\n([\s\S]*)$/;

function clean(value: string | null | undefined) {
  return typeof value === "string" ? value : "";
}

/** A claim is verified only when it matches a trusted record and does not rest on a weaker hint. */
export function claimIsVerified(claim: SourceClaim | null | undefined, trusted: readonly TrustedSourceEvidence[] = TRUSTED_SOURCE_EVIDENCE) {
  if (!claim) return false;
  if (claim.imported || claim.legacy || claim.aiText) return false;
  if (clean(claim.title).trim() || clean(claim.url).trim()) return false;
  if (claim.explicit !== "verified-source") return false;
  const id = clean(claim.evidenceId).trim();
  if (!id) return false;
  return trusted.some((item) => item.explicit === "verified-source" && item.id === id);
}

/** Split an explicit generated marker. The stored card text is not rewritten. */
export function classifyCardText(input: {
  text?: string | null;
  claim?: SourceClaim | null;
  trusted?: readonly TrustedSourceEvidence[];
}): CardTextClass {
  const raw = clean(input.text);
  const match = raw.match(GENERATED);
  const stored = match && match.index != null ? raw.slice(0, match.index).trim() : raw;
  const generated = match ? (match[3] ?? "").trim() : "";
  const affinity = match ? (match[2] ?? "").trim() || null : null;
  const verified = Boolean(stored.trim()) && claimIsVerified(input.claim, input.trusted);
  return {
    kind: verified ? "verified-source" : "unverified",
    label: verified ? "Verified source" : "Unverified",
    text: stored,
    generated,
    affinity,
  };
}

/** A note field already shown on the card. The words inside it do not change the label. */
export function classifyUserNote(note: string | null | undefined) {
  return {
    kind: "user-note" as const,
    label: "User note" as const,
    text: clean(note),
  };
}
