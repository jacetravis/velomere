"use client";

import { MeaningText } from "@/components/meaning-text";
import { Textarea } from "@/components/ui/textarea";
import { useEffect, useId, useRef, useState } from "react";
import { ExternalLink } from "@/components/external-link";
import { classifyCardText, type SourceClaim, type TrustedSourceEvidence } from "@/lib/cards/detail-provenance";
import {
  SOURCE_FLAG_REASONS,
  clearSourceFlag,
  readSourceFlag,
  saveSourceFlag,
  sourceFlagLabel,
  sourceFlagScopeKey,
  type SourceFlagReason,
  type SourceFlagScope,
} from "@/lib/cards/source-flag";
import { sourceProvenance, type RecordedSource, type ReviewedSourceEvidence, type SourceVerification } from "@/lib/cards/source-provenance";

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

const VERIFICATION_LABEL: Record<SourceVerification, string> = {
  verified: "Verified",
  unverified: "Not verified",
  unknown: "Unknown",
};

function fieldText(state: string, value: string | null) {
  if ((state === "recorded" || state === "legacy") && value) return value;
  return "Unknown";
}

/** Edition, page, link, and verification from recorded values only. */
export function SourceProvenanceNote({
  recorded,
  trusted,
  linkLabel = "Recorded link",
  className = "mt-4",
  face = null,
  ownerId = null,
}: {
  recorded: RecordedSource;
  trusted?: readonly ReviewedSourceEvidence[];
  linkLabel?: string;
  className?: string;
  face?: "up" | "down" | null;
  ownerId?: string | null;
}) {
  const shown = sourceProvenance(recorded, trusted);
  const edition = fieldText(shown.edition.state, shown.edition.value);
  const locator = fieldText(shown.locator.state, shown.locator.value);
  return (
    <div data-source-provenance={shown.verification} className={`grid gap-1 text-sm ${className}`}>
      <p className={LABEL}>Source</p>
      <p>
        Edition <span data-source-edition={shown.edition.state}>{edition}</span>
      </p>
      <p>
        Page or locator <span data-source-locator={shown.locator.state}>{locator}</span>
      </p>
      <p>
        Link{" "}
        {shown.url.actionable && shown.url.value ? (
          <ExternalLink href={shown.url.value}>{linkLabel}</ExternalLink>
        ) : (
          <span data-source-link={shown.url.state}>Unknown</span>
        )}
      </p>
      {shown.url.state === "unsafe" || shown.url.state === "legacy" ? (
        <p className="text-xs text-subtle">This link is not opened.</p>
      ) : null}
      {shown.verification !== "verified" && shown.url.state !== "unknown" ? <SavedLinkNotice /> : null}
      <p>
        Verification <span data-source-verification={shown.verification}>{VERIFICATION_LABEL[shown.verification]}</span>
      </p>
      {shown.verification === "verified" ? (
        <p className="text-xs text-subtle">Reviewed for this deck, card, and text role. Edition, page, and link are not the review.</p>
      ) : null}
      {shown.canonicalStatus ? (
        <p data-canonical-status="">
          Canonical status <span>{shown.canonicalStatus}</span>
        </p>
      ) : null}
      <SourceFlagControl
        face={face}
        ownerId={ownerId}
        deckId={recorded.deckId}
        cardId={recorded.cardId}
        role={recorded.role}
      />
    </div>
  );
}

function SourceFlagControl({ face, ownerId, deckId, cardId, role }: SourceFlagScope) {
  const scope = { face, ownerId, deckId, cardId, role };
  const key = sourceFlagScopeKey(scope);
  const group = useId();
  const firstChoice = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<SourceFlagReason | null>(null);
  const [saved, setSaved] = useState<SourceFlagReason | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!key) return;
    const read = readSourceFlag(scope);
    if (read.status === "saved") setSaved(read.reason);
    else setSaved(null);
  }, [key]);
  useEffect(() => {
    if (open) firstChoice.current?.focus();
  }, [open]);
  if (face !== "up") return null;
  if (!key) return <p data-source-flag="unavailable">Not saved on this device.</p>;
  if (saved) {
    return (
      <div data-source-flag="saved" className="mt-3 grid gap-2">
        <p role="status">Saved on this device. {sourceFlagLabel(saved)}</p>
        <button
          type="button"
          className="min-h-11 justify-self-start text-sm underline underline-offset-4"
          onClick={() => {
            const cleared = clearSourceFlag(scope);
            if (!cleared.cleared) return;
            setSaved(null);
            setChoice(null);
            setOpen(false);
            setFailed(false);
          }}
        >
          Clear source issue
        </button>
      </div>
    );
  }
  return (
    <div data-source-flag="ready" className="mt-3 grid gap-2">
      {open ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const result = saveSourceFlag(scope, choice);
            if (!result.saved || !choice) {
              setFailed(true);
              setSaved(null);
              return;
            }
            setSaved(choice);
            setFailed(false);
          }}
        >
          <fieldset>
            <legend className={LABEL}>Source issue</legend>
            {SOURCE_FLAG_REASONS.map((item, index) => (
              <label key={item.id} className="mt-2 flex min-h-11 items-center gap-2 text-sm">
                <input
                  ref={index === 0 ? firstChoice : undefined}
                  type="radio"
                  name={group}
                  value={item.id}
                  checked={choice === item.id}
                  onChange={() => setChoice(item.id)}
                />
                {item.label}
              </label>
            ))}
          </fieldset>
          <button type="submit" className="mt-2 min-h-11 text-sm underline underline-offset-4" disabled={!choice}>
            Save on this device
          </button>
        </form>
      ) : (
        <button
          type="button"
          className="min-h-11 justify-self-start text-sm underline underline-offset-4"
          aria-expanded={false}
          onClick={() => {
            setOpen(true);
            setFailed(false);
          }}
        >
          Flag a source issue
        </button>
      )}
      {failed ? <p role="status">Not saved on this device.</p> : null}
    </div>
  );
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
