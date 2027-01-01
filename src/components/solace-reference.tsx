"use client";

import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import { CardMeaningBlocks, SourceProvenanceNote } from "@/components/card-detail-text";
import { cardImageSrc, placedArtStyle, TarotCardFace } from "@/components/tarot-card";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { FavoriteStar } from "@/components/favorite-star";
import { useAiEnabled } from "@/lib/ai/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { listCards } from "@/lib/cards/server";
import { cardKey } from "@/lib/cards/library-plan";
import { useJournal } from "@/lib/journal/store";
import { referenceCardsEnabled, resonanceLookupEnabled } from "@/lib/solace/capabilities";
import { describeJournalCitation, describeReferenceSource, type PublicJournalSource } from "@/lib/solace/reference-card";
import {
  bindReferenceAccount,
  bindReferenceConversation,
  clearReference,
  closeReferenceDetail,
  dismissReference,
  openReferenceDetail,
  peekReference,
  subscribeReference,
  type ReferenceOffer,
} from "@/lib/solace/reference-surface";
import { journalAccess, journalAccountVerified } from "@/lib/solace/speech";
import { useSolace } from "@/lib/solace/store";

/** Official accounts are not guest sessions. This shape still cannot label a journal. */
function isSandboxGuestId(id: string | null | undefined): boolean {
  return typeof id === "string" && /^guest_[0-9a-f]{32}$/.test(id);
}

type Offer = ReferenceOffer;

type InstalledCard = {
  name: string;
  suit: string;
  rank: string;
  keywords: string;
  upright: string;
  reversed: string;
  imageUrl: string | null;
  imageScale?: number;
  imageScaleX?: number | null;
  imageX?: number;
  imageY?: number;
  learnUrl: string | null;
};

function InstalledFace({ card }: { card: InstalledCard | null }) {
  if (card?.imageUrl) {
    return (
      <img
        src={cardImageSrc(card.imageUrl)}
        alt=""
        draggable={false}
        className="absolute inset-0 h-full w-full object-contain"
        style={placedArtStyle(card.imageScale ?? 100, card.imageX ?? 0, card.imageY ?? 0, card.imageScaleX)}
      />
    );
  }
  if (card) return <TarotCardFace card={card} />;
  return null;
}

export function SolaceReferenceLayer() {
  const { user } = useCurrentUserState();
  const ai = useAiEnabled();
  const navigate = useNavigate();
  const surface = useSyncExternalStore(subscribeReference, peekReference, peekReference);
  const conversationId = useSolace((state) => state.conversationId);
  const messages = useSolace((state) => state.messages);
  const [viewing, setViewing] = useState<Offer | null>(null);
  const [keyboard, setKeyboard] = useState(false);
  const [perm, setPerm] = useState(0);
  const accountId = user?.id ?? null;

  useEffect(() => {
    bindReferenceAccount(accountId);
  }, [accountId]);
  useEffect(() => {
    bindReferenceConversation(conversationId || null);
  }, [conversationId]);
  useEffect(() => {
    const bump = () => setPerm((value) => value + 1);
    window.addEventListener("solace-reading-context", bump);
    return () => window.removeEventListener("solace-reading-context", bump);
  }, []);
  useEffect(() => {
    if (!ai || !referenceCardsEnabled(accountId) || !resonanceLookupEnabled(accountId)) clearReference();
  }, [ai, accountId, perm]);
  useEffect(() => {
    const shown = peekReference().shown;
    if (shown && !messages.some((turn) => turn.id === shown.replyKey)) clearReference();
  }, [messages]);
  useEffect(() => {
    const update = () => {
      const viewport = window.visualViewport;
      const covered = viewport ? window.innerHeight - viewport.height - viewport.offsetTop : 0;
      setKeyboard(covered > 160);
    };
    update();
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    return () => {
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
    };
  }, []);

  useEffect(() => {
    if (!surface.shown) setViewing(null);
  }, [surface.shown]);

  const shown = surface.shown;
  const deckId = Number(viewing?.deckId ?? shown?.deckId ?? "");
  const cardQuery = useQuery({
    queryKey: ["cards", "reference", deckId],
    queryFn: () => listCards({ data: { deckId } }),
    enabled: user !== null && Number.isFinite(deckId) && deckId > 0 && Boolean(shown || viewing),
  });
  const cardFor = (offer: Offer | null) => cardQuery.data?.find((card) => String(card.id) === offer?.cardId) ?? null;
  useEffect(() => {
    if (!shown || !cardQuery.isSuccess) return;
    if (!cardQuery.data?.some((card) => String(card.id) === shown.cardId)) clearReference();
  }, [shown, cardQuery.isSuccess, cardQuery.data]);
  const art = cardFor(shown);
  const hold = useRef<{ timer: number; x: number; y: number } | null>(null);
  const clearHold = () => {
    if (!hold.current) return;
    window.clearTimeout(hold.current.timer);
    hold.current = null;
  };
  const open = () => {
    if (!shown) return;
    clearHold();
    setViewing(shown);
    openReferenceDetail();
  };
  const beginHold = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    clearHold();
    const point = { x: event.clientX, y: event.clientY };
    hold.current = {
      ...point,
      timer: window.setTimeout(() => {
        hold.current = null;
        open();
      }, 480),
    };
  };
  const moveHold = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const press = hold.current;
    if (!press) return;
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 12) clearHold();
  };
  useEffect(() => () => {
    if (hold.current) window.clearTimeout(hold.current.timer);
  }, []);
  const close = () => {
    setViewing(null);
    closeReferenceDetail();
  };
  const thumb = shown && !keyboard && typeof document !== "undefined"
    ? createPortal(
        <div
          className="pointer-events-none fixed z-20 flex justify-end"
          style={{ top: "calc(env(safe-area-inset-top, 0px) + 6.5rem)", right: "max(0.75rem, env(safe-area-inset-right))" }}
        >
          <div className="pointer-events-auto w-[4.25rem]">
            <button
              type="button"
              className="block w-full select-none text-left opacity-90"
              style={{ WebkitTouchCallout: "none" }}
              aria-label={`Solace reference, ${shown.cardName}, deck ${shown.deckId} ${shown.deckName}, card ${shown.cardId}. Not drawn. Long press for details.`}
              onPointerDown={beginHold}
              onPointerMove={moveHold}
              onPointerUp={clearHold}
              onPointerCancel={clearHold}
              onContextMenu={(event) => {
                event.preventDefault();
                open();
              }}
            >
              <span className="relative block aspect-[2/3] overflow-hidden rounded-md bg-[#f7f3ea]/70 shadow-sm ring-1 ring-white/20">
                <InstalledFace card={art} />
              </span>
              <span className="mt-1 block truncate text-center text-[10px] leading-tight text-fg/75">{shown.cardName}</span>
            </button>
            <p className="sr-only">Not drawn. This card is not on the table.</p>
          </div>
        </div>,
        document.body,
      )
    : null;

  return (
    <>
      {thumb}
      <ReferenceDetail
        accountId={accountId}
        offer={viewing}
        card={cardFor(viewing)}
        pending={cardQuery.isPending}
        onClose={close}
        onDismiss={() => {
          setViewing(null);
          dismissReference();
        }}
        onJournal={(source) => {
          const search = source.category === "card"
            ? { reading: source.entryId }
            : source.category === "dream"
              ? { dream: source.entryId }
              : source.category === "ritual"
                ? { ritual: source.entryId }
                : { chat: source.entryId };
          void navigate({ to: "/journal", search });
        }}
      />
    </>
  );
}

function ReferenceDetail({
  accountId,
  offer,
  card,
  pending,
  onClose,
  onDismiss,
  onJournal,
}: {
  accountId: string | null;
  offer: Offer | null;
  card: InstalledCard | null;
  pending: boolean;
  onClose: () => void;
  onDismiss: () => void;
  onJournal: (source: PublicJournalSource) => void;
}) {
  const readings = useJournal((state) => state.readings);
  const dreams = useJournal((state) => state.dreams);
  const rituals = useJournal((state) => state.rituals);
  const conversations = useJournal((state) => state.conversations);
  const cited = offer
    ? card
      ? describeReferenceSource({
          status: "exact",
          match: {
            deckId: offer.deckId,
            cardId: offer.cardId,
            deckName: offer.deckName,
            cardName: card.name || offer.cardName,
          },
          learnUrl: card.learnUrl,
        })
      : pending
        ? null
        : describeReferenceSource({
            status: "unmatched",
            match: {
              deckId: offer.deckId,
              cardId: offer.cardId,
              deckName: offer.deckName,
              cardName: offer.cardName,
            },
          })
    : null;
  return (
    <Dialog open={offer !== null} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="flex max-h-[min(90dvh,40rem)] flex-col gap-4 overflow-y-auto">
        {offer && Number(offer.deckId) > 0 && Number(offer.cardId) > 0 ? (
          <FavoriteStar
            deckId={Number(offer.deckId)}
            cardId={Number(offer.cardId)}
            cardKey={card ? cardKey(card.suit, card.rank) : ""}
            name={card?.name || offer.cardName}
          />
        ) : null}
        <div className="flex items-start gap-3">
          {card ? (
            <div className="relative w-[4.75rem] shrink-0 overflow-hidden rounded-md bg-[#f7f3ea]">
              <div className="relative aspect-[2/3]">
                <InstalledFace card={card} />
              </div>
            </div>
          ) : null}
          <DialogHeader className="min-w-0 flex-1">
            <DialogTitle>{card?.name || offer?.cardName}</DialogTitle>
            <DialogDescription>
              {offer?.deckName ? `${offer.deckName}. ` : ""}
              {offer ? `Deck ${offer.deckId}, card ${offer.cardId}. ` : ""}
              Solace reference. Not drawn, and not a position in this reading.
            </DialogDescription>
          </DialogHeader>
        </div>
        {card ? null : pending ? (
          <p className="text-sm text-subtle">Looking up that installed card.</p>
        ) : (
          <p className="text-sm text-subtle">That installed card is not available to show.</p>
        )}
        {card?.keywords ? <p className="text-sm leading-relaxed text-muted">{card.keywords}</p> : null}
        {card?.upright ? (
          <div>
            <p className="text-xs tracking-[0.16em] text-subtle uppercase">Upright</p>
            <CardMeaningBlocks text={card.upright} />
          </div>
        ) : null}
        {card?.reversed ? (
          <div>
            <p className="text-xs tracking-[0.16em] text-subtle uppercase">Reversed</p>
            <CardMeaningBlocks text={card.reversed} />
          </div>
        ) : null}
        <div>
          <p className="text-xs tracking-[0.16em] text-subtle uppercase">From your library</p>
          <ul className="mt-2 grid gap-2 text-sm">
            <li>
              {cited ? (
                <>
                  <p>{cited.summary}</p>
                  <SourceProvenanceNote
                    className="mt-2"
                    linkLabel="Recorded link"
                    recorded={{
                      deckId: offer?.deckId,
                      cardId: offer?.cardId,
                      url: card?.learnUrl ?? null,
                    }}
                  />
                </>
              ) : (
                <p>Checking deck {offer?.deckId}, card {offer?.cardId}.</p>
              )}
              <p className="text-subtle">
                {offer?.grounding === "located-after" ? "Located in your deck after this reply. Not drawn." : "Installed card text supplied for this reply. Not drawn."}
              </p>
            </li>
            {offer?.sources.filter((source): source is PublicJournalSource => source.kind === "journal").map((source) => {
              const citation = journalCitation(source, accountId, { readings, dreams, rituals, conversations });
              return (
                <li key={`${source.category}:${source.entryId}`}>
                  {citation.status === "exact" ? (
                    <button type="button" className="text-left underline underline-offset-2" onClick={() => onJournal(source)}>
                      {citation.summary}
                    </button>
                  ) : (
                    <span>{citation.summary}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={onClose}>Close</Button>
          <Button type="button" variant="secondary" onClick={onDismiss}>Dismiss reference</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function liveJournalRecord(
  source: PublicJournalSource,
  library: {
    readings: { id: string; cardName?: string; spreadName?: string; pulledAt?: string }[];
    dreams: { id: string; title?: string; dreamedOn?: string }[];
    rituals: { id: string; title?: string; heldOn?: string }[];
    conversations: { id: string; updatedAt?: string; savedAt?: string }[];
  },
) {
  if (source.category === "card") {
    const found = library.readings.find((entry) => entry.id === source.entryId);
    if (!found) return null;
    return { id: found.id, title: found.cardName || found.spreadName || "", when: found.pulledAt || "" };
  }
  if (source.category === "dream") {
    const found = library.dreams.find((entry) => entry.id === source.entryId);
    if (!found) return null;
    return { id: found.id, title: found.title || "", when: found.dreamedOn || "" };
  }
  if (source.category === "ritual") {
    const found = library.rituals.find((entry) => entry.id === source.entryId);
    if (!found) return null;
    return { id: found.id, title: found.title || "", when: found.heldOn || "" };
  }
  const found = library.conversations.find((entry) => entry.id === source.entryId);
  if (!found) return null;
  return { id: found.id, title: "", when: found.updatedAt || found.savedAt || "" };
}

function journalCitation(
  source: PublicJournalSource,
  accountId: string | null,
  library: {
    readings: { id: string; cardName?: string; spreadName?: string; pulledAt?: string }[];
    dreams: { id: string; title?: string; dreamedOn?: string }[];
    rituals: { id: string; title?: string; heldOn?: string }[];
    conversations: { id: string; updatedAt?: string; savedAt?: string }[];
  },
) {
  const access = journalAccess();
  const guest = isSandboxGuestId(accountId);
  const accountVerified = journalAccountVerified();
  const live = !guest && accountVerified && access[source.category]
    ? liveJournalRecord(source, library)
    : null;
  return describeJournalCitation({
    source: { category: source.category, entryId: source.entryId },
    access,
    guest,
    accountVerified,
    live,
  });
}
