import { cleanLearnUrl } from "@/lib/links";
import { isDeveloperEmail } from "@/lib/auth/developer";
import { applyPhysicalCommit, type Queryable } from "@/lib/physical-deck/commit";
import { catalogMembership, membershipQuiescent, verify, type PhysicalState } from "@/lib/physical-deck/state";
import { DEVELOPER_ONLY_LIBRARY_SLUGS, libraryBySlug } from "./library";
import { normalizeSuit } from "./types";
import { cardKey, nextDrawOrder, planStandardCards, type CatalogCard, type CatalogDeck } from "./library-plan";

export type UpgradeStatus = "current" | "upgraded" | "deferred";

type DeckRow = {
  id: number;
  name: string;
  locked: boolean;
  catalog_slug: string | null;
  catalog_version: string | null;
};

type CardRow = {
  id: number;
  suit: string;
  rank: string;
};

function cleanCard(card: CatalogCard): CatalogCard {
  const name = card.name.trim();
  const upright = card.upright.trim();
  const reversed = card.reversed.trim();
  const keywords = card.keywords.trim();
  if (!name || name.length > 120) throw new Error(`The card name “${name.slice(0, 40)}” cannot be stored.`);
  if (keywords.length > 240) throw new Error(`${name} has keywords that are too long.`);
  if (upright.length > 8000 || reversed.length > 8000) throw new Error(`${name} has a meaning that is too long.`);
  if (!upright) throw new Error(`${name} is missing its upright meaning.`);
  const learnRaw = card.learnUrl?.trim() ?? "";
  const learnUrl = learnRaw ? cleanLearnUrl(learnRaw) : null;
  if (learnRaw && !learnUrl) throw new Error(`${name} has a learning link that cannot be kept.`);
  return {
    ...card,
    name,
    suit: normalizeSuit(card.suit).slice(0, 40),
    rank: card.rank.trim().slice(0, 40),
    keywords,
    upright,
    reversed,
    learnUrl,
  };
}

function parseState(value: PhysicalState | string): PhysicalState {
  return typeof value === "string" ? (JSON.parse(value) as PhysicalState) : value;
}

async function findOfficialDeck(sql: Queryable, userId: string, pack: CatalogDeck): Promise<DeckRow | null> {
  const names = [pack.name, ...pack.aliases].map((name) => name.toLowerCase());
  const rows = await sql.query<DeckRow>(
    `select id, name, locked, catalog_slug, catalog_version
       from decks
      where user_id = $1
        and (
          catalog_slug = $2
          or (locked is true and lower(name) = any($3::text[]))
        )
      order by (catalog_slug = $2) desc, id asc`,
    [userId, pack.slug, names],
  );
  return rows[0] ?? null;
}

async function ensureDeck(sql: Queryable, userId: string, pack: CatalogDeck): Promise<DeckRow> {
  const found = await findOfficialDeck(sql, userId, pack);
  if (found) return found;
  await sql.query(
    `insert into decks (name, locked, active, user_id, catalog_slug)
     values ($1, true, false, $2, $3)
     on conflict (user_id, catalog_slug) do nothing`,
    [pack.name, userId, pack.slug],
  );
  const created = await findOfficialDeck(sql, userId, pack);
  if (!created) throw new Error(`The ${pack.name} deck could not be prepared.`);
  return created;
}

async function writeCard(sql: Queryable, deckId: number, card: CatalogCard, id?: number) {
  const next = cleanCard(card);
  if (id != null) {
    await sql.query(
      `update cards
          set name = $2, suit = $3, rank = $4, keywords = $5, upright = $6, reversed = $7,
              image_url = $8, is_seed = true, sort_order = $9, image_scale = $10, image_scale_x = $11,
              image_x = $12, image_y = $13, image_radius = $14, learn_url = $15
        where id = $1 and deck_id = $16`,
      [
        id,
        next.name,
        next.suit,
        next.rank,
        next.keywords,
        next.upright,
        next.reversed,
        next.image,
        next.sortOrder,
        next.imageScale,
        next.imageScaleX,
        next.imageX,
        next.imageY,
        next.imageRadius,
        next.learnUrl,
        deckId,
      ],
    );
    return id;
  }
  const inserted = await sql.query<{ id: number }>(
    `insert into cards (
       name, suit, rank, keywords, upright, reversed, image_url, is_seed, sort_order,
       image_scale, image_scale_x, image_x, image_y, image_radius, learn_url, deck_id
     ) values ($1,$2,$3,$4,$5,$6,$7,true,$8,$9,$10,$11,$12,$13,$14,$15)
     returning id`,
    [
      next.name,
      next.suit,
      next.rank,
      next.keywords,
      next.upright,
      next.reversed,
      next.image,
      next.sortOrder,
      next.imageScale,
      next.imageScaleX,
      next.imageX,
      next.imageY,
      next.imageRadius,
      next.learnUrl,
      deckId,
    ],
  );
  const created = inserted[0]?.id;
  if (created == null) throw new Error(`${next.name} was not saved.`);
  return Number(created);
}

/**
 * Upgrade one official deck in place.
 * An open reading defers the whole change so drawn meanings and membership stay put.
 * The caller must run this inside a transaction.
 */
export async function upgradeStandardDeck(
  sql: Queryable,
  userId: string,
  pack: CatalogDeck,
  version: string,
): Promise<UpgradeStatus> {
  const deck = await ensureDeck(sql, userId, pack);
  const locked = await sql.query<DeckRow>(
    `select id, name, locked, catalog_slug, catalog_version
       from decks where id = $1 and user_id = $2
       for update`,
    [deck.id, userId],
  );
  const row = locked[0];
  if (!row) throw new Error(`The ${pack.name} deck disappeared.`);
  if (row.catalog_version === version) {
    if (row.catalog_slug !== pack.slug || row.locked !== true) {
      await sql.query(
        `update decks set catalog_slug = $2, locked = true where id = $1 and user_id = $3`,
        [row.id, pack.slug, userId],
      );
    }
    return "current";
  }

  const sessions = await sql.query<{ session_id: string; snapshot_json: PhysicalState | string }>(
    `select session_id, snapshot_json
       from physical_deck_sessions
      where user_id = $1 and deck_id = $2 and active = true
      for update`,
    [userId, row.id],
  );
  let physical: PhysicalState | null = null;
  if (sessions[0]) {
    try {
      physical = parseState(sessions[0].snapshot_json);
      verify(physical);
    } catch {
      return "deferred";
    }
    if (!membershipQuiescent(physical)) return "deferred";
  }

  const installed = await sql.query<CardRow>(
    `select id, suit, rank from cards where deck_id = $1 order by id asc`,
    [row.id],
  );
  const plan = planStandardCards(
    pack.slug,
    installed.map((card) => ({ id: Number(card.id), suit: card.suit, rank: card.rank })),
    pack.cards,
  );
  const idByKey = new Map<string, number>();
  for (const update of plan.updates) {
    await writeCard(sql, row.id, update.card, update.id);
    idByKey.set(cardKey(update.card.suit, update.card.rank), update.id);
  }
  const addedIds: number[] = [];
  for (const card of plan.inserts) {
    const id = await writeCard(sql, row.id, card);
    addedIds.push(id);
    idByKey.set(cardKey(card.suit, card.rank), id);
  }
  const keptIds = new Set<number>(plan.updates.map((update) => update.id));
  for (const id of addedIds) keptIds.add(id);

  if (physical) {
    const desired = nextDrawOrder(physical.drawPile, keptIds, addedIds);
    const same =
      desired.length === physical.drawPile.length && desired.every((id, index) => id === physical!.drawPile[index]);
    if (!same) {
      const next = catalogMembership(physical, `catalog-${pack.slug}-${version}`, desired);
      const operation = next.operations.at(-1);
      if (!operation) throw new Error("The catalog change was not recorded.");
      const saved = await applyPhysicalCommit(sql, userId, {
        deckId: row.id,
        sessionId: physical.sessionId,
        expectedRevision: physical.revision,
        snapshot: next,
        operation,
      });
      if (saved.status !== "saved") throw new Error(saved.reason);
    }
  }

  if (plan.retireIds.length) {
    await sql.query(`delete from cards where deck_id = $1 and id = any($2::int[])`, [row.id, plan.retireIds]);
  }

  await sql.query(
    `update decks
        set name = $2, locked = true, catalog_slug = $3, catalog_version = $4
      where id = $1 and user_id = $5`,
    [row.id, pack.name, pack.slug, version, userId],
  );
  return "upgraded";
}

/**
 * Remove one official deck this account is not allowed to keep.
 * A private unlocked deck of the same name is left alone.
 * The caller must run this inside a transaction when other library work shares it.
 */
export async function removeWithheldLibraryDeck(
  sql: Queryable,
  userId: string,
  slug: string,
  names: string[],
): Promise<void> {
  const lowered = [...new Set(names.map((name) => name.trim().toLowerCase()).filter(Boolean))];
  const decks = await sql.query<{ id: number }>(
    `select id from decks
      where user_id = $1
        and (
          catalog_slug = $2
          or (
            locked is true
            and catalog_slug is null
            and lower(name) = any($3::text[])
            and exists (select 1 from cards c where c.deck_id = decks.id and c.is_seed is true)
          )
        )`,
    [userId, slug, lowered.length ? lowered : [""]],
  );
  const ids = decks.map((row) => Number(row.id)).filter((id) => Number.isInteger(id) && id > 0);
  if (!ids.length) return;
  const sessions = await sql.query<{ session_id: string }>(
    `select session_id from physical_deck_sessions where user_id = $1 and deck_id = any($2::int[])`,
    [userId, ids],
  );
  const sessionIds = sessions.map((row) => row.session_id).filter((id) => typeof id === "string" && id.length > 0);
  if (sessionIds.length) {
    await sql.query(
      `delete from physical_deck_operations where user_id = $1 and session_id = any($2::text[])`,
      [userId, sessionIds],
    );
    await sql.query(
      `delete from physical_deck_sessions where user_id = $1 and session_id = any($2::text[])`,
      [userId, sessionIds],
    );
  }
  await sql.query(`delete from cards where deck_id = any($1::int[])`, [ids]);
  await sql.query(`delete from decks where user_id = $1 and id = any($2::int[])`, [userId, ids]);
}

/** Drop developer-only standard decks for every other account. */
export async function withholdDeveloperDecks(
  sql: Queryable,
  userId: string,
  email: string | null | undefined,
): Promise<void> {
  if (isDeveloperEmail(email)) return;
  for (const slug of DEVELOPER_ONLY_LIBRARY_SLUGS) {
    const spec = libraryBySlug(slug);
    if (!spec) continue;
    await removeWithheldLibraryDeck(sql, userId, spec.slug, [spec.name, ...spec.aliases]);
  }
}
