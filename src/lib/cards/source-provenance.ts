import { cleanLearnUrl } from "@/lib/links";

/**
 * Read-only source lines for a card detail.
 * A saved link, edition, page, claim, generated line, or evidence id is not a review.
 * Nothing here is fetched, scraped, stored, or written back onto the card.
 */

export type TextRole = "upright" | "reversed";

export type ReviewedSourceEvidence = {
  id: string;
  deckId: string;
  cardId: string;
  role: TextRole;
  text?: string | null;
  contentVersion?: string | null;
  edition?: string | null;
  locator?: string | null;
  page?: string | null;
  url?: string | null;
};

/** No reviewed, identity-bound source is shipped. Synthetic checks pass their own list. */
export const REVIEWED_SOURCE_EVIDENCE: readonly ReviewedSourceEvidence[] = [];

export type RecordedSource = {
  deckId?: string | number | null;
  cardId?: string | number | null;
  role?: string | null;
  text?: string | null;
  contentVersion?: string | null;
  edition?: string | null;
  locator?: string | null;
  page?: string | null;
  url?: string | null;
  evidenceId?: string | null;
  claim?: string | null;
  imported?: boolean;
  legacy?: boolean;
  generated?: boolean;
  /** A status the app already computed. It is not external verification. */
  canonicalStatus?: string | null;
};

export type SourceFieldState = "recorded" | "unknown" | "legacy" | "unsafe";

export type SourceField = {
  state: SourceFieldState;
  value: string | null;
};

export type SourceUrlField = SourceField & { actionable: boolean };

export type SourceVerification = "verified" | "unverified" | "unknown";

export type SourceProvenance = {
  edition: SourceField;
  locator: SourceField;
  url: SourceUrlField;
  verification: SourceVerification;
  canonicalStatus: string | null;
};

const GENERATED = /\n\n\[PERSONALIZED (CONTEXT|COUNTERREADING) — ([^\]]+)\]\n([\s\S]*)$/;

type Normalized = {
  deckId: string | null;
  cardId: string | null;
  role: TextRole | null;
  storedText: string;
  version: string | null;
  edition: string | null;
  locator: string | null;
  urlRaw: string | null;
  evidenceId: string | null;
  claim: string | null;
  imported: boolean;
  legacy: boolean;
  generated: boolean;
  canonicalStatus: string | null;
};

/** A short recorded citation. Empty, overlong, and control characters stay unknown. */
export function recordedCitation(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 240) return null;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  return trimmed;
}

function identity(value: string | number | null | undefined): string | null {
  if (typeof value === "number" && Number.isInteger(value) && value >= 0) return String(value);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  return trimmed;
}

function storedText(value: string | null | undefined) {
  const raw = typeof value === "string" ? value : "";
  const match = raw.match(GENERATED);
  if (match && match.index != null) return raw.slice(0, match.index).trim();
  return raw.trim();
}

function versionOf(value: string | null | undefined) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 120) return null;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  return trimmed;
}

function roleOf(value: string | null | undefined): TextRole | null {
  return value === "upright" || value === "reversed" ? value : null;
}

function normalize(input: RecordedSource | null | undefined): Normalized {
  const source = input ?? {};
  const locator = recordedCitation(source.locator) ?? recordedCitation(source.page);
  const urlRaw = typeof source.url === "string" && source.url.trim() ? source.url.trim() : null;
  return {
    deckId: identity(source.deckId),
    cardId: identity(source.cardId),
    role: roleOf(source.role),
    storedText: storedText(source.text),
    version: versionOf(source.contentVersion),
    edition: recordedCitation(source.edition),
    locator,
    urlRaw,
    evidenceId: recordedCitation(source.evidenceId),
    claim: recordedCitation(source.claim),
    imported: source.imported === true,
    legacy: source.legacy === true,
    generated: source.generated === true,
    canonicalStatus: recordedCitation(source.canonicalStatus),
  };
}

function contentDigest(text: string) {
  let fnv = 2166136261;
  let djb = 5381;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    fnv ^= code;
    fnv = Math.imul(fnv, 16777619);
    djb = Math.imul(djb, 33) ^ code;
  }
  return `cv1:${(fnv >>> 0).toString(16)}:${(djb >>> 0).toString(16)}:${text.length}`;
}

/** Digest of the stored wording. A caller-supplied label is not this value. */
export function reviewedContentVersion(text: string | null | undefined): string | null {
  const stored = storedText(text);
  if (!stored) return null;
  return contentDigest(stored);
}

function recordId(value: string | null | undefined) {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 200) return "";
  return trimmed;
}

function binds(subject: Normalized, evidence: ReviewedSourceEvidence) {
  if (!recordId(evidence.id)) return false;
  if (identity(evidence.deckId) !== subject.deckId || !subject.deckId) return false;
  if (identity(evidence.cardId) !== subject.cardId || !subject.cardId) return false;
  if (evidence.role !== subject.role || !subject.role) return false;
  const evidenceText = storedText(evidence.text);
  const evidenceVersion = versionOf(evidence.contentVersion);
  if (evidenceText) {
    if (evidenceText !== subject.storedText) return false;
    const derived = contentDigest(evidenceText);
    if (evidenceVersion && evidenceVersion !== derived) return false;
    if (subject.version && subject.version !== derived) return false;
    return true;
  }
  if (!evidenceVersion || !subject.storedText) return false;
  const derived = contentDigest(subject.storedText);
  if (evidenceVersion !== derived) return false;
  if (subject.version && subject.version !== derived) return false;
  return true;
}

function urlField(subject: Normalized, match: ReviewedSourceEvidence | null): SourceUrlField {
  if (subject.legacy) {
    return { state: subject.urlRaw ? "legacy" : "unknown", value: null, actionable: false };
  }
  if (subject.urlRaw) {
    const safe = cleanLearnUrl(subject.urlRaw);
    if (!safe) return { state: "unsafe", value: null, actionable: false };
    return { state: "recorded", value: safe, actionable: true };
  }
  if (match) {
    const safe = cleanLearnUrl(typeof match.url === "string" ? match.url : "");
    if (safe) return { state: "recorded", value: safe, actionable: true };
  }
  return { state: "unknown", value: null, actionable: false };
}

function textField(value: string | null, legacy: boolean): SourceField {
  if (!value) return { state: "unknown", value: null };
  if (legacy) return { state: "legacy", value };
  return { state: "recorded", value };
}

/** Missing edition, page, and link stay unknown. Verification fails closed. */
export function sourceProvenance(
  input: RecordedSource | null | undefined,
  trusted: readonly ReviewedSourceEvidence[] = REVIEWED_SOURCE_EVIDENCE,
): SourceProvenance {
  const subject = normalize(input);
  const blocked = subject.legacy || subject.imported || subject.generated || !subject.deckId || !subject.cardId || !subject.role;
  const match = blocked ? null : trusted.find((item) => binds(subject, item)) ?? null;
  const hinted = Boolean(
    subject.legacy ||
      subject.imported ||
      subject.generated ||
      subject.evidenceId ||
      subject.claim ||
      subject.edition ||
      subject.locator ||
      subject.urlRaw,
  );
  return {
    edition: textField(subject.edition ?? (match ? recordedCitation(match.edition) : null), subject.legacy),
    locator: textField(
      subject.locator ?? (match ? recordedCitation(match.locator) ?? recordedCitation(match.page) : null),
      subject.legacy,
    ),
    url: urlField(subject, match),
    verification: match ? "verified" : hinted ? "unverified" : "unknown",
    canonicalStatus: subject.canonicalStatus,
  };
}
