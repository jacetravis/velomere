"use client";

import { MeaningText } from "@/components/meaning-text";
import { Textarea } from "@/components/ui/textarea";
import { classifyCardText, type SourceClaim, type TrustedSourceEvidence } from "@/lib/cards/detail-provenance";

const LABEL = "text-xs tracking-[0.16em] text-subtle uppercase";

export function CardMeaningBlocks({
  text,
  claim = null,
  trusted,
  empty = "No text is recorded.",
  muted = false,
}: {
  text?: string | null;
  claim?: SourceClaim | null;
  trusted?: readonly TrustedSourceEvidence[];
  empty?: string;
  muted?: boolean;
}) {
  const parts = classifyCardText({ text, claim, trusted });
  const body = muted ? "mt-2 text-sm leading-relaxed text-muted" : "mt-2 text-sm leading-relaxed text-fg";
  return (
    <div data-provenance={parts.kind}>
      <p className={LABEL}>{parts.label}</p>
      {parts.kind === "unverified" ? <p className="mt-1 text-xs text-subtle">Provenance is not recorded.</p> : null}
      <MeaningText className={body} text={parts.text || empty} />
      {parts.generated ? (
        <div className="mt-4" data-provenance="generated">
          <p className={LABEL}>Generated text</p>
          <MeaningText className={body} text={parts.generated} />
          <p className="mt-2 text-xs text-subtle">
            Generated text is not a source.{parts.affinity ? ` Affinity ${parts.affinity}.` : ""} The card text above is unchanged.
          </p>
        </div>
      ) : null}
    </div>
  );
}

export function SavedLinkNotice() {
  return <p className="text-xs text-subtle">Saved link. Not a verified source.</p>;
}

export function UserNoteField({
  id,
  value,
  onChange,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div data-provenance="user-note">
      <label htmlFor={id} className={LABEL}>
        User note
      </label>
      <Textarea
        id={id}
        value={value}
        placeholder="Your note for this card. It is not the card text."
        className="mt-2 min-h-24"
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
