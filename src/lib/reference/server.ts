import { createServerFn } from "@tanstack/react-start";
import { lookup } from "node:dns/promises";
import { isDeveloperEmail } from "@/lib/auth/developer";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { extractDocument, untrustedReferenceBlock, type ExtractedPage } from "./extract.ts";
import { isPrivateAddress, publicHttpsUrl } from "./url-guard.ts";

type StoredReference = {
  id: string;
  deckId: number;
  kind: "document" | "url" | "note";
  name: string;
  status: "indexed" | "partial" | "unavailable";
  pages: ExtractedPage[];
  url: string;
  note: string;
};

function kindOf(value: unknown): "note" | "document" | null {
  if (value === "note" || value === "document") return value;
  return null;
}

function deckIdOf(value: unknown) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Missing deck.");
  return id;
}

function cleanPages(value: unknown): ExtractedPage[] {
  if (!Array.isArray(value)) return [];
  const pages: ExtractedPage[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const page = Number((item as { page?: unknown }).page);
    const text = typeof (item as { text?: unknown }).text === "string" ? (item as { text: string }).text.replace(/\s+/g, " ").trim().slice(0, 4000) : "";
    if (!Number.isInteger(page) || page < 1 || page > 80 || !text) continue;
    pages.push({ page, text });
    if (pages.length >= 80) break;
  }
  return pages;
}

function readBody(raw: string): Pick<StoredReference, "pages" | "url" | "note"> {
  try {
    const parsed = JSON.parse(raw) as { pages?: unknown; url?: unknown; note?: unknown };
    return {
      pages: cleanPages(parsed.pages),
      url: publicHttpsUrl(typeof parsed.url === "string" ? parsed.url : "") ?? "",
      note: typeof parsed.note === "string" ? parsed.note.replace(/\s+/g, " ").trim().slice(0, 2000) : "",
    };
  } catch {
    return { pages: [], url: "", note: "" };
  }
}

async function ownedDeck(deckId: number, userId: string, email: string | null) {
  const sql = await getSql();
  const rows = await sql.query<{ locked: boolean; user_id: string | null }>(
    `select locked, user_id from decks where id = $1`,
    [deckId],
  );
  const deck = rows[0];
  if (!deck || deck.user_id !== userId) throw new Error("That deck is not available.");
  if (deck.locked === true && !isDeveloperEmail(email)) throw new Error("This deck is locked.");
}

export const listReferences = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown) => ({ deckId: deckIdOf((input as { deckId?: unknown } | null)?.deckId) }))
  .handler(async ({ data, context }): Promise<StoredReference[]> => {
    await ownedDeck(data.deckId, context.userId, context.email);
    const sql = await getSql();
    try {
      const rows = await sql.query<{ reference_id: string; kind: string; name: string; status: string; body: string }>(
        `select reference_id, kind, name, status, body from deck_reference
          where user_id = $1 and deck_id = $2
          order by updated_at asc`,
        [context.userId, data.deckId],
      );
      return rows.map((row) => {
        const body = readBody(row.body);
        const kind = row.kind === "url" || row.kind === "note" ? row.kind : "document";
        const status = row.status === "indexed" || row.status === "partial" ? row.status : "unavailable";
        return { id: row.reference_id, deckId: data.deckId, kind, name: row.name, status, ...body };
      });
    } catch {
      return [];
    }
  });

async function writeReference(userId: string, deckId: number, reference: StoredReference) {
  const sql = await getSql();
  const body = JSON.stringify({ pages: reference.pages, url: reference.url, note: reference.note }).slice(0, 80_000);
  await sql.query(
    `insert into deck_reference (user_id, deck_id, reference_id, kind, name, status, body)
     values ($1, $2, $3, $4, $5, $6, $7)
     on conflict (user_id, reference_id) do update
       set deck_id = excluded.deck_id,
           kind = excluded.kind,
           name = excluded.name,
           status = excluded.status,
           body = excluded.body,
           updated_at = now()`,
    [userId, deckId, reference.id, reference.kind, reference.name, reference.status, body],
  );
}

export const saveReference = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { deckId?: unknown; kind?: unknown; name?: unknown; text?: unknown; bytes?: unknown };
    const kind = kindOf(raw.kind);
    if (!kind) throw new Error("That reference could not be kept.");
    const name = typeof raw.name === "string" ? raw.name.replace(/\s+/g, " ").trim().slice(0, 120) : "";
    const text = typeof raw.text === "string" ? raw.text.slice(0, 200_000) : "";
    return { deckId: deckIdOf(raw.deckId), kind, name: name || (kind === "note" ? "Note" : "Document"), text };
  })
  .handler(async ({ data, context }) => {
    await ownedDeck(data.deckId, context.userId, context.email);
    const extracted = data.kind === "note"
      ? extractDocument(new TextEncoder().encode(data.text), "note.txt")
      : extractDocument(new TextEncoder().encode(data.text), data.name);
    const id = `ref-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const reference: StoredReference = {
      id,
      deckId: data.deckId,
      kind: data.kind,
      name: data.name,
      status: extracted.status,
      pages: extracted.pages,
      url: "",
      note: extracted.note,
    };
    await writeReference(context.userId, data.deckId, reference);
    return reference;
  });

export const removeReference = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { deckId?: unknown; referenceId?: unknown };
    const referenceId = typeof raw.referenceId === "string" ? raw.referenceId.slice(0, 80) : "";
    if (!referenceId) throw new Error("That reference is already gone.");
    return { deckId: deckIdOf(raw.deckId), referenceId };
  })
  .handler(async ({ data, context }) => {
    await ownedDeck(data.deckId, context.userId, context.email);
    const sql = await getSql();
    await sql.query(
      `delete from deck_reference where user_id = $1 and deck_id = $2 and reference_id = $3`,
      [context.userId, data.deckId, data.referenceId],
    );
    return { ok: true as const };
  });

async function fetchPublic(url: string, hops = 0): Promise<{ url: string; text: string } | { error: string }> {
  const allowed = publicHttpsUrl(url);
  if (!allowed) return { error: "That address cannot be read." };
  const host = new URL(allowed).hostname;
  try {
    const looked = await lookup(host);
    if (isPrivateAddress(looked.address)) return { error: "That address cannot be read." };
  } catch {
    return { error: "That address could not be reached." };
  }
  let response: Response;
  try {
    response = await fetch(allowed, {
      method: "GET",
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
      headers: { Accept: "text/html, text/plain" },
    });
  } catch {
    return { error: "That page could not be reached." };
  }
  if (response.status >= 300 && response.status < 400) {
    if (hops >= 2) return { error: "That page redirected too many times." };
    const next = response.headers.get("location");
    if (!next) return { error: "That page could not be reached." };
    const resolved = new URL(next, allowed).toString();
    return fetchPublic(resolved, hops + 1);
  }
  if (!response.ok) return { error: "That page could not be read." };
  const type = response.headers.get("content-type") ?? "";
  if (!/text\/html|text\/plain/i.test(type)) return { error: "That page is not text." };
  const raw = await response.text();
  const text = raw.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ");
  const clipped = text.replace(/\s+/g, " ").trim().slice(0, 12_000);
  if (!clipped) return { error: "That page had no text to keep." };
  return { url: allowed, text: clipped };
}

export const saveReferenceUrl = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { deckId?: unknown; url?: unknown };
    const url = publicHttpsUrl(typeof raw.url === "string" ? raw.url : "");
    if (!url) throw new Error("Use a public https address.");
    return { deckId: deckIdOf(raw.deckId), url };
  })
  .handler(async ({ data, context }) => {
    await ownedDeck(data.deckId, context.userId, context.email);
    const read = await fetchPublic(data.url);
    const id = `ref-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    if ("error" in read) {
      const reference: StoredReference = {
        id,
        deckId: data.deckId,
        kind: "url",
        name: new URL(data.url).hostname,
        status: "unavailable",
        pages: [],
        url: data.url,
        note: read.error,
      };
      await writeReference(context.userId, data.deckId, reference);
      return reference;
    }
    const extracted = extractDocument(new TextEncoder().encode(read.text), "page.txt");
    const reference: StoredReference = {
      id,
      deckId: data.deckId,
      kind: "url",
      name: new URL(read.url).hostname,
      status: extracted.status,
      pages: extracted.pages,
      url: read.url,
      note: extracted.note,
    };
    await writeReference(context.userId, data.deckId, reference);
    return reference;
  });

export function referencePrompt(references: readonly StoredReference[]) {
  const blocks = references
    .map((reference) => untrustedReferenceBlock(reference.pages))
    .filter(Boolean);
  return blocks.slice(0, 4).join("\n\n");
}

export async function loadReferenceText(userId: string, deckId: number) {
  const sql = await getSql();
  try {
    const rows = await sql.query<{ kind: string; name: string; status: string; body: string; reference_id: string }>(
      `select reference_id, kind, name, status, body from deck_reference where user_id = $1 and deck_id = $2 order by updated_at asc`,
      [userId, deckId],
    );
    const references: StoredReference[] = rows.map((row) => {
      const body = readBody(row.body);
      const kind = row.kind === "url" || row.kind === "note" ? row.kind : "document";
      const status = row.status === "indexed" || row.status === "partial" ? row.status : "unavailable";
      return { id: row.reference_id, deckId, kind, name: row.name, status, ...body };
    });
    return referencePrompt(references);
  } catch {
    return "";
  }
}
