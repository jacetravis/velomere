import { SOLACE_CONTEXT_LIMIT } from "@/lib/solace/sitting";

export type SpreadShareCard = {
  order: number;
  position: string;
  question?: string;
  application?: string;
  angle: number;
  cardName: string;
  deckName?: string;
  keywords?: string;
  upright: string;
  reversed: string;
  angleNote?: string;
  readerNote?: string;
};

export type SpreadShare = {
  title: string;
  name: string;
  revision?: string | number;
  deckName?: string;
  reason?: string;
  question?: string;
  description?: string;
  reflection?: string;
  cards: SpreadShareCard[];
  limit?: number;
};

function clean(value: string | undefined) {
  return (value ?? "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function stripUrls(value: string) {
  return clean(value.replace(/https?:\/\/\S+/gi, " "));
}

function orientation(angle: number) {
  if (angle === 180) return "reversed";
  if (angle === 90 || angle === 270) return `sideways ${angle}°`;
  return "upright";
}

function usedMeaning(card: SpreadShareCard) {
  if (card.angle === 180) {
    return card.reversed.trim() ? card.reversed : "This deck has no separate reversed meaning for this card.";
  }
  return card.upright;
}

function otherMeaning(card: SpreadShareCard) {
  return card.angle === 180 ? card.upright : card.reversed;
}

export function prepareSpreadContext(share: SpreadShare): { detail: string; payload: string; omittedPositions: number[] } {
  const limit = share.limit ?? SOLACE_CONTEXT_LIMIT;
  const title = clean(share.title) || clean(share.name) || "Spread";
  const cards = [...share.cards].sort((a, b) => a.order - b.order);
  const header = [
    `Spread: ${clean(share.name) || "Spread"}`,
    share.revision != null && String(share.revision).trim() ? `Revision: ${share.revision}` : "",
    share.deckName ? `Deck: ${clean(share.deckName)}` : "",
    `Positions: ${cards.length}`,
    share.reason ? `Reason for the pull: ${clean(share.reason)}` : "",
    share.question ? `Question: ${clean(share.question)}` : "",
  ].filter(Boolean);
  const notice = "Some descriptive wording was shortened so every position could be included.";
  const separate = "This spread is too large to send in full. Ask about a missing position by its number.";

  const identity = (card: SpreadShareCard) =>
    [
      `${card.order}. ${clean(card.position) || "Position"} — ${clean(card.cardName) || "Card"} (${orientation(card.angle)})`,
      card.deckName ? `Deck: ${clean(card.deckName)}` : "",
      card.question ? `Position asks: ${clean(card.question)}` : "",
      card.keywords ? `Keywords: ${clean(card.keywords)}` : "",
      card.readerNote ? `Your note: ${clean(card.readerNote)}` : "",
    ]
      .filter(Boolean)
      .join("\n");

  const finish = (blocks: string[], extra: string, omitted: number[]) => {
    const omittedLine = omitted.length ? `Not included: positions ${omitted.join(", ")}. ${separate}` : "";
    const detail = [...header, extra, ...blocks, clean(share.reflection) ? `Spread reflection: ${clean(share.reflection)}` : "", omittedLine]
      .filter(Boolean)
      .join("\n\n");
    const payload = `${title}\n${detail}`;
    return { detail, payload, omittedPositions: omitted, ok: payload.length <= limit };
  };

  const levels = [0, 1, 2, 3];
  for (const level of levels) {
    const strip = level >= 1;
    const other = level < 2;
    const secondary = level < 3;
    const description = level < 3 ? clean(share.description) : "";
    const blocks = cards.map((card) => {
      const meaning = strip ? stripUrls(usedMeaning(card)) : clean(usedMeaning(card));
      const alternate = other ? (strip ? stripUrls(otherMeaning(card)) : clean(otherMeaning(card))) : "";
      return [
        identity(card),
        secondary && card.application ? `Application: ${strip ? stripUrls(card.application) : clean(card.application)}` : "",
        secondary && card.angleNote ? `Angle note: ${clean(card.angleNote)}` : "",
        meaning ? `Meaning: ${meaning}` : "",
        alternate ? `Other orientation: ${alternate}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    });
    const packed = finish(blocks, description, []);
    if (packed.ok) return { detail: packed.detail, payload: packed.payload, omittedPositions: [] };
  }

  const bareHeader = finish([], "", []).payload.length;
  const identities = cards.map(identity);
  const identityCost = identities.reduce((sum, block) => sum + block.length + 2, 0);
  if (bareHeader + identityCost + notice.length + 8 <= limit) {
    const room = limit - (finish(identities, "", []).payload.length + notice.length + 2);
    const cap = Math.max(0, Math.floor(room / Math.max(1, cards.length)) - 12);
    const blocks = cards.map((card, index) => {
      const meaning = stripUrls(usedMeaning(card)).slice(0, cap);
      return [identities[index], meaning ? `Meaning: ${meaning}` : ""].filter(Boolean).join("\n");
    });
    const packed = finish(blocks, notice, []);
    if (packed.ok) return { detail: packed.detail, payload: packed.payload, omittedPositions: [] };
    const tighter = Math.max(0, cap - 40);
    const again = cards.map((card, index) => {
      const meaning = stripUrls(usedMeaning(card)).slice(0, tighter);
      return [identities[index], meaning ? `Meaning: ${meaning}` : ""].filter(Boolean).join("\n");
    });
    const second = finish(again, notice, []);
    if (second.ok) return { detail: second.detail, payload: second.payload, omittedPositions: [] };
  }

  const kept: string[] = [];
  const omitted: number[] = [];
  for (const card of cards) {
    const next = [...kept, identity(card)];
    if (finish(next, separate, [...omitted, 0]).payload.length > limit) omitted.push(card.order);
    else kept.push(identity(card));
  }
  const packed = finish(kept, separate, omitted.filter((order) => order !== 0));
  if (packed.ok) return { detail: packed.detail, payload: packed.payload, omittedPositions: packed.omittedPositions };
  return {
    detail: `${header.join("\n")}\n\n${separate}`,
    payload: `${title}\n${header.join("\n")}\n\n${separate}`.slice(0, limit),
    omittedPositions: cards.map((card) => card.order),
  };
}
