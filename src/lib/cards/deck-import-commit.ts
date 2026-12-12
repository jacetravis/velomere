import { cleanLearnUrl } from "@/lib/links";
import {
  applyDeckImport,
  artFromUrl,
  contentCard,
  type CommitResult,
  type DeckContentCard,
  type ExistingDeck,
  type IncomingDeck,
} from "./deck-import-guard.ts";
import { defaultSort, normalizeSuit } from "./types.ts";

type Sql = {
  query<T>(text: string, params?: unknown[]): Promise<T[]>;
};

export type ImportedCardRow = {
  name: string;
  suit: string;
  rank: string;
  keywords: string;
  upright: string;
  reversed: string;
  imageUrl: string | null;
  sortOrder?: number | null;
  imageScale?: number | null;
  imageScaleX?: number | null;
  imageX?: number | null;
  imageY?: number | null;
  imageRadius?: number | null;
  learnUrl?: string | null;
};

/**
 * Insert one new deck and every card on the open transaction, or insert nothing.
 * Existing deck and card rows are only read and locked. This function does not change them.
 */
export async function commitImportedDeck(
  sql: Sql,
  userId: string,
  input: { decision: "import" | "keep-both"; name: string; cards: readonly ImportedCardRow[] },
): Promise<CommitResult> {
  await sql.query(`select pg_advisory_xact_lock(hashtext($1))`, [userId]);
  await sql.query(`select id from decks where user_id = $1 order by id for update`, [userId]);
  const incoming = incomingFrom(input.name, input.cards);
  return applyDeckImport({
    decision: input.decision,
    incoming,
    read: () => readLibrary(sql, userId),
    insert: async (name, cards) => {
      if (cards.length !== input.cards.length) throw new Error("The card list changed before it could be saved.");
      const created = await sql.query<{ id: number }>(
        `insert into decks (name, locked, active, user_id) values ($1, false, false, $2) returning id`,
        [name, userId],
      );
      const deckId = Number(created[0]?.id);
      if (!Number.isInteger(deckId) || deckId <= 0) throw new Error("Could not create the deck.");
      for (let index = 0; index < cards.length; index += 1) {
        const card = cards[index];
        const source = input.cards[index];
        if (!card || !source) throw new Error("The card list changed before it could be saved.");
        const learnRaw = String(source.learnUrl ?? "").trim();
        const learnUrl = learnRaw ? cleanLearnUrl(learnRaw) : null;
        if (learnRaw && !learnUrl) throw new Error("Use a full website or YouTube link.");
        await sql.query(
          `insert into cards (name, suit, rank, keywords, upright, reversed, image_url, is_seed, sort_order, image_scale, image_scale_x, image_x, image_y, image_radius, deck_id, learn_url)
           values ($1, $2, $3, $4, $5, $6, $7, false, $8, $9, $10, $11, $12, $13, $14, $15)`,
          [
            card.name,
            normalizeSuit(card.suit || "custom"),
            card.rank ?? "",
            card.keywords ?? "",
            card.upright ?? "",
            card.reversed ?? "",
            source.imageUrl,
            card.sortOrder ?? defaultSort(card.suit || "custom"),
            card.imageScale ?? 100,
            card.imageScaleX ?? null,
            card.imageX ?? 0,
            card.imageY ?? 0,
            card.imageRadius ?? 2,
            deckId,
            learnUrl,
          ],
        );
      }
      return deckId;
    },
  });
}

function rowToContent(row: ImportedCardRow): DeckContentCard {
  return contentCard({
    name: row.name,
    suit: row.suit,
    rank: row.rank,
    keywords: row.keywords,
    upright: row.upright,
    reversed: row.reversed,
    sortOrder: row.sortOrder,
    imageScale: row.imageScale,
    imageScaleX: row.imageScaleX,
    imageX: row.imageX,
    imageY: row.imageY,
    imageRadius: row.imageRadius,
    learnUrl: row.learnUrl,
    art: artFromUrl(row.imageUrl),
  });
}

function incomingFrom(name: string, cards: readonly ImportedCardRow[]): IncomingDeck {
  return { name, cards: cards.map(rowToContent) };
}

async function readLibrary(sql: Sql, userId: string): Promise<ExistingDeck[]> {
  const decks = await sql.query<{ id: number; name: string; locked: boolean }>(
    `select id, name, locked from decks where user_id = $1 order by id asc`,
    [userId],
  );
  const cards = await sql.query<{
    deck_id: number;
    name: string;
    suit: string;
    rank: string;
    keywords: string;
    upright: string;
    reversed: string;
    image_url: string | null;
    sort_order: number;
    image_scale: number;
    image_scale_x: number | null;
    image_x: number;
    image_y: number;
    image_radius: number;
    learn_url: string | null;
  }>(
    `select deck_id, name, suit, rank, keywords, upright, reversed, image_url, sort_order, image_scale, image_scale_x, image_x, image_y, image_radius, learn_url
       from cards
      where deck_id in (select id from decks where user_id = $1)
      order by deck_id asc, sort_order asc, id asc`,
    [userId],
  );
  return decks.map((deck) => ({
    id: Number(deck.id),
    name: deck.name,
    locked: deck.locked === true,
    cards: cards
      .filter((card) => Number(card.deck_id) === Number(deck.id))
      .map((card) =>
        contentCard({
          name: card.name,
          suit: card.suit,
          rank: card.rank,
          keywords: card.keywords,
          upright: card.upright,
          reversed: card.reversed,
          sortOrder: Number(card.sort_order),
          imageScale: Number(card.image_scale),
          imageScaleX: card.image_scale_x == null ? null : Number(card.image_scale_x),
          imageX: Number(card.image_x),
          imageY: Number(card.image_y),
          imageRadius: Number(card.image_radius),
          learnUrl: card.learn_url,
          art: artFromUrl(card.image_url),
        }),
      ),
  }));
}
