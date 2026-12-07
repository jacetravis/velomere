import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import type { DeckImportVerdict } from "@/lib/cards/deck-import-guard";

/** The choice shown before a deck zip may write. It cannot replace or merge. */
export function DeckImportChoice({
  verdict,
  busy = false,
  autoFocus = true,
  onSkip,
  onRetry,
  onKeepBoth,
}: {
  verdict: DeckImportVerdict;
  busy?: boolean;
  autoFocus?: boolean;
  onSkip: () => void;
  onRetry?: () => void;
  onKeepBoth?: () => void;
}) {
  const skipRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (autoFocus) skipRef.current?.focus();
  }, [autoFocus]);
  const keep = verdict.kind === "exact" && verdict.keepBoth === "available";
  const text =
    verdict.kind === "exact"
      ? `This matches a deck already here: ${verdict.deckName}. Nothing was added. Skip leaves that deck as it is.${verdict.locked ? " That deck was not changed." : ""}${keep ? "" : " Keep both is not available, because a deck already has this name or the name cannot be used. Nothing was replaced."}`
      : verdict.kind === "same-name-different"
        ? `A deck named ${verdict.deckName} is already here, but the cards are not the same. Nothing was replaced or merged.${verdict.locked ? " That deck was not changed." : ""}`
        : verdict.kind === "fresh"
          ? "This deck can be added on its own. Retry tries that save again. Skip adds nothing."
          : verdict.cause === "art"
            ? "The pictures are not known completely, so this was not treated as the same deck. Nothing was added or replaced."
            : verdict.cause === "name"
              ? "That name cannot be used. Nothing was changed."
              : "This file has no stable card list, so it was not compared and not imported. Nothing was changed.";
  return (
    <div data-deck-import={verdict.kind} className="grid gap-3 text-sm">
      <p role="status">{text}</p>
      <div className="flex flex-wrap gap-2">
        <Button ref={skipRef} type="button" variant="secondary" disabled={busy} onClick={onSkip}>
          Skip
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onSkip}>
          Cancel
        </Button>
        <Button type="button" variant="secondary" disabled={busy || !onRetry} onClick={onRetry}>
          Retry
        </Button>
        {keep ? (
          <Button type="button" disabled={busy || !onKeepBoth} onClick={onKeepBoth}>
            Keep both
          </Button>
        ) : null}
      </div>
    </div>
  );
}
