import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { cleanDeckAbout, isAboutEmpty, type DeckAbout } from "@/lib/cards/about";

function deckIdOf(input: unknown): number {
  const raw = (input ?? {}) as { deckId?: unknown };
  const deckId = Number(raw.deckId);
  if (!Number.isInteger(deckId) || deckId <= 0) throw new Error("Choose a deck.");
  return deckId;
}

export const readDeckAbout = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown) => ({ deckId: deckIdOf(input) }))
  .handler(async ({ data, context }): Promise<DeckAbout | null> => {
    const sql = await getSql();
    const rows = await sql.query<{ about: unknown }>(
      `select about from decks where id = $1 and user_id = $2`,
      [data.deckId, context.userId],
    );
    if (!rows.length) return null;
    return cleanDeckAbout(rows[0]?.about).about;
  });

export const saveDeckAbout = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { deckId?: unknown; about?: unknown };
    const cleaned = cleanDeckAbout(raw.about);
    if (!cleaned.about) throw new Error("That About Deck note could not be saved.");
    return { deckId: deckIdOf(raw), about: cleaned.about };
  })
  .handler(async ({ data, context }) => {
    const sql = await getSql();
    const stored = isAboutEmpty(data.about) ? null : JSON.stringify(data.about);
    const rows = await sql.query<{ id: number }>(
      `update decks set about = $1::jsonb where id = $2 and user_id = $3 and locked = false returning id`,
      [stored, data.deckId, context.userId],
    );
    if (!rows.length) throw new Error("This deck is locked, or it is not on this table.");
    return { ok: true as const };
  });
