import { createServerFn } from "@tanstack/react-start";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { requireAiEnabled } from "@/lib/ai/api";
import { runConsented } from "@/lib/ai/dispatch";
import { authMiddleware } from "@/lib/auth/middleware";
import { isDeveloperEmail } from "@/lib/auth/developer";
import { getSql } from "@/lib/db";
import { artworkKeyOf, studyCardFromRecord } from "./adapt.ts";
import { collectionCoversCard, collectionFromJson, emptyCollection, evidenceForCard, forgetArtwork, formatCollection, mergeCollection, mergeEvidence, type CollectionContext } from "./collection.ts";
import { RESEARCH_PROMPT, VISION_PROMPT } from "./prompts.ts";
import { providerStop, providerStopMessage } from "./provider-stop.ts";
import { cleanStudyRecord, mergeStudyRecords, reconcileStudyRecord, type StoredRecord } from "./provenance.ts";
import { prepareAnalysisImages } from "./raster.ts";
import { parseStudyJson, collectRetrievalSources, responseText, studyAnswerKind } from "./retrieval.ts";
import { loadReferenceText } from "@/lib/reference/server";
import { matchingNotes, readStudyNote } from "./sidecar.ts";
import { FIELDS, validateResult, type Evidence, type Field } from "./study-core.ts";

type Mode = "vision" | "vision-and-web" | "declined";

function modeOf(value: unknown): Mode {
  if (value === "vision" || value === "vision-and-web" || value === "declined") return value;
  throw new Error("That study choice is not available.");
}

function deckIdOf(value: unknown) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Missing deck.");
  return id;
}

function cardIdOf(value: unknown) {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Missing card.");
  return id;
}

function jobIdOf(value: unknown) {
  const id = String(value ?? "");
  if (!/^[0-9a-f-]{16,80}$/i.test(id)) throw new Error("That study is no longer available.");
  return id;
}

function safeFailure(error: unknown) {
  const message = error instanceof Error ? error.message : "";
  if (
    message === "AI is turned off for this account." ||
    message === "Guest AI use for today is full. The table still works without it." ||
    message === "This deck is locked." ||
    message === "That deck is gone." ||
    message === "That card is no longer in the deck." ||
    message === "Solace can’t study pictures from here yet." ||
    message === "This study is no longer allowed." ||
    message === "This guest session cannot use AI."
  ) {
    return message;
  }
  return "Study could not continue.";
}

async function ownedDeck(deckId: number, userId: string, email: string | null) {
  const sql = await getSql();
  const rows = await sql.query<{ locked: boolean; user_id: string | null; name: string }>(
    `select locked, user_id, name from decks where id = $1`,
    [deckId],
  );
  const deck = rows[0];
  if (!deck || deck.user_id !== userId) throw new Error("That deck is gone.");
  if (deck.locked === true && !isDeveloperEmail(email)) throw new Error("This deck is locked.");
  return deck;
}

type StudyCandidate = { field: string; value: string; origin: string; sourceUrl?: string };
type StudyAnswer = {
  raw: { cardId: string; artworkKey: string; candidates: StudyCandidate[] };
  sources: Evidence[];
  limitation: string | null;
  provider: "none" | "xai-responses" | "xai-chat-vision";
  simulated: false;
  deckNote: string;
  stopped: boolean;
  failed?: boolean;
};

function plainCandidates(value: unknown): StudyCandidate[] {
  if (!Array.isArray(value)) return [];
  const candidates: StudyCandidate[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    if (typeof row.field !== "string" || typeof row.value !== "string" || typeof row.origin !== "string") continue;
    const sourceUrl = typeof row.sourceUrl === "string" ? row.sourceUrl : undefined;
    candidates.push({ field: row.field, value: row.value, origin: row.origin, ...(sourceUrl ? { sourceUrl } : {}) });
  }
  return candidates;
}

function emptyAnswer(cardId: string, artworkKey: string): StudyAnswer["raw"] {
  return { cardId, artworkKey, candidates: [] };
}

async function rasterForStudy(imageUrl: string | null): Promise<{ images: string[] } | { limitation: string }> {
  if (!imageUrl) return { limitation: "This card has no picture to study." };
  if (imageUrl.startsWith("data:")) {
    if (/^data:image\/svg/i.test(imageUrl) || imageUrl.includes("image/svg")) {
      return { limitation: "That picture format cannot be studied safely." };
    }
    const mime = /^data:image\/(png|jpeg|jpg|webp);/i.exec(imageUrl)?.[1]?.toLowerCase();
    if (!mime) return { limitation: "That picture format cannot be studied." };
    const encoded = imageUrl.slice(imageUrl.indexOf(",") + 1);
    let bytes: Buffer;
    try {
      bytes = Buffer.from(encoded, "base64");
    } catch {
      return { limitation: "That picture could not be read for study." };
    }
    if (bytes.subarray(0, 80).toString("utf8").toLowerCase().includes("<svg")) {
      return { limitation: "That picture format cannot be studied safely." };
    }
    return prepareAnalysisImages(bytes, mime === "png" ? "image/png" : mime === "webp" ? "image/webp" : "image/jpeg");
  }
  if (!imageUrl.startsWith("/cards/") || imageUrl.includes("..")) {
    return { limitation: "That picture is not available to study." };
  }
  const root = path.resolve(process.cwd(), "public");
  const full = path.resolve(root, `.${imageUrl}`);
  if (!full.startsWith(`${root}${path.sep}`)) return { limitation: "That picture is not available to study." };
  try {
    const bytes = await readFile(full);
    if (bytes.subarray(0, 80).toString("utf8").toLowerCase().includes("<svg")) {
      return { limitation: "That picture format cannot be studied safely." };
    }
    const mime = imageUrl.endsWith(".png") ? "image/png" : imageUrl.endsWith(".webp") ? "image/webp" : "image/jpeg";
    return prepareAnalysisImages(bytes, mime);
  } catch {
    return { limitation: "That picture could not be read for study." };
  }
}

function clip(value: string, max: number) {
  return value.replaceAll("\u0000", "").trim().slice(0, max);
}

async function askProvider(
  apiKey: string,
  userId: string,
  mode: "vision" | "vision-and-web",
  images: string[],
  prompt: string,
  allowWeb: boolean,
) {
  const wantWeb = allowWeb && mode === "vision-and-web";
  const image = images[0] ?? "";
  const input = [
    {
      role: "user",
      content: [
        ...images.map((imageUrl) => ({ type: "input_image", image_url: imageUrl })),
        { type: "input_text", text: prompt },
      ],
    },
  ];
  const post = (model: string, tools: boolean) =>
    runConsented(
      () => requireAiEnabled(userId),
      () => fetch("https://api.x.ai/v1/responses", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(40_000),
        body: JSON.stringify({
          model,
          store: false,
          temperature: 0.2,
          max_output_tokens: wantWeb ? 1400 : 700,
          input,
          ...(tools ? { tools: [{ type: "web_search" }] } : {}),
        }),
      }),
    );
  let response = await post("grok-4.5", wantWeb);
  if (response.status === 502 || response.status === 503) response = await post("grok-4.3", wantWeb);
  if (response.ok) {
    const body = await response.json();
    return {
      text: responseText(body),
      sources: wantWeb ? collectRetrievalSources(body) : [],
      provider: "xai-responses" as const,
      limitation: null as string | null,
      status: response.status,
    };
  }
  const failureText = await response.text().catch(() => "");
  const stop = providerStop(response.status, failureText);
  if (stop) {
    return {
      text: "",
      sources: [] as Evidence[],
      provider: "none" as const,
      limitation: providerStopMessage(stop),
      status: response.status,
    };
  }
  const vision = await runConsented(
    () => requireAiEnabled(userId),
    () => fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(40_000),
      body: JSON.stringify({
        model: "grok-4.5",
        temperature: 0.2,
        max_tokens: 700,
        response_format: { type: "json_object" },
        messages: [{
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: image } },
          ],
        }],
      }),
    }),
  );
  if (!vision.ok) {
    return {
      text: "",
      sources: [] as Evidence[],
      provider: "none" as const,
      limitation: wantWeb
        ? "The picture could not be studied, and online research was not available."
        : "The picture could not be studied. Nothing was invented in its place.",
      status: vision.status,
    };
  }
  const body = await vision.json();
  return {
    text: responseText(body),
    sources: [] as Evidence[],
    provider: "xai-chat-vision" as const,
    limitation: wantWeb ? "Online research was not available. These notes are from the picture only." : null,
    status: vision.status,
  };
}

export const beginStudy = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { deckId?: unknown; mode?: unknown; expectedAccount?: unknown };
    return {
      deckId: deckIdOf(raw.deckId),
      mode: modeOf(raw.mode),
      expectedAccount: typeof raw.expectedAccount === "string" ? raw.expectedAccount : "",
    };
  })
  .handler(async ({ data, context }) => {
    if (data.expectedAccount && data.expectedAccount !== context.userId) {
      throw new Error("This study is no longer allowed.");
    }
    await ownedDeck(data.deckId, context.userId, context.email);
    let revision = 0;
    if (data.mode !== "declined") {
      const consent = await requireAiEnabled(context.userId);
      revision = consent.revision;
    }
    const sql = await getSql();
    const jobId = crypto.randomUUID();
    const status = data.mode === "declined" ? "declined" : "queued";
    await sql.query(
      `insert into study_job (user_id, deck_id, job_id, mode, consent_revision, status, summary)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (user_id, deck_id) do update
         set job_id = excluded.job_id,
             mode = excluded.mode,
             consent_revision = excluded.consent_revision,
             status = excluded.status,
             summary = excluded.summary,
             updated_at = now()`,
      [context.userId, data.deckId, jobId, data.mode, revision, status, "{}"],
    );
    return { jobId, mode: data.mode, consentRevision: revision, status };
  });

export const studyCard = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as {
      deckId?: unknown;
      cardId?: unknown;
      jobId?: unknown;
      mode?: unknown;
      expectedAccount?: unknown;
      artworkKey?: unknown;
      deckNote?: unknown;
      useReferences?: unknown;
    };
    const mode = modeOf(raw.mode);
    if (mode === "declined") throw new Error("That study choice is not available.");
    return {
      deckId: deckIdOf(raw.deckId),
      cardId: cardIdOf(raw.cardId),
      jobId: jobIdOf(raw.jobId),
      mode,
      expectedAccount: typeof raw.expectedAccount === "string" ? raw.expectedAccount : "",
      artworkKey: String(raw.artworkKey ?? "").slice(0, 80),
      useReferences: raw.useReferences === true,
    };
  })
  .handler(async ({ data, context }) => {
    const quiet = (limitation: string | null, stopped: boolean, artworkKey = data.artworkKey): StudyAnswer => ({
      raw: emptyAnswer(String(data.cardId), artworkKey),
      sources: [] as Evidence[],
      limitation,
      provider: "none" as const,
      simulated: false as const,
      deckNote: "",
      stopped,
      failed: false,
    });
    try {
      if (data.expectedAccount && data.expectedAccount !== context.userId) return quiet("This study is no longer allowed.", true);
      const deck = await ownedDeck(data.deckId, context.userId, context.email);
      const consent = await requireAiEnabled(context.userId);
      const sql = await getSql();
      const jobs = await sql.query<{ job_id: string; mode: string; consent_revision: number; status: string }>(
        `select job_id, mode, consent_revision, status from study_job where user_id = $1 and deck_id = $2`,
        [context.userId, data.deckId],
      );
      const job = jobs[0];
      if (!job || job.job_id !== data.jobId || job.mode !== data.mode || job.status === "declined" || job.consent_revision !== consent.revision) {
        return quiet("This study is no longer allowed.", true);
      }
      const rows = await sql.query<{
        name: string;
        suit: string;
        rank: string;
        keywords: string;
        upright: string;
        reversed: string;
        learn_url: string | null;
        image_url: string | null;
      }>(
        `select name, suit, rank, keywords, upright, reversed, learn_url, image_url
           from cards where id = $1 and deck_id = $2`,
        [data.cardId, data.deckId],
      );
      const card = rows[0];
      if (!card) return quiet("That card is no longer in the deck.", false, data.artworkKey);
      const artworkKey = artworkKeyOf(card.image_url);
      if (!data.artworkKey || data.artworkKey !== artworkKey) {
        return quiet("The picture changed, so this result was not kept.", false, artworkKey);
      }
      const raster = await rasterForStudy(card.image_url);
      if ("limitation" in raster) return quiet(raster.limitation, false, artworkKey);
      const apiKey = process.env.XAI_API_KEY;
      if (!apiKey) return quiet("Solace can’t study pictures from here yet.", true, artworkKey);
      const researching = data.mode === "vision-and-web";
      const savedContext = researching ? await loadCollection(sql, context.userId, data.deckId) : emptyCollection();
      const covered = researching && collectionCoversCard(savedContext, { artworkKey, name: card.name });
      const { chargeGuestAiUse } = await import("@/lib/auth/guest-quota.server");
      await chargeGuestAiUse(context.userId, context.email);
      const supplied = data.useReferences ? await loadReferenceText(context.userId, data.deckId) : "";
      const known = [
        `Deck name: ${clip(deck.name, 80)}`,
        `Name: ${clip(card.name, 120)}`,
        `Suit: ${clip(card.suit, 80)}`,
        `Rank: ${clip(card.rank, 40)}`,
        `Keywords: ${clip(card.keywords, 240)}`,
        `Upright: ${clip(card.upright, 500)}`,
        `Reversed: ${clip(card.reversed, 500)}`,
        raster.images.length > 1 ? "A second picture is a closer crop of the top of the same card so printed text is easier to read. It is not a different card." : "",
        researching ? `Collection research already retrieved:\n${formatCollection(savedContext, { artworkKey, name: card.name })}` : "",
        covered ? "This card is already covered by that research. Do not search the web." : "",
        supplied,
      ].filter(Boolean).join("\n");
      const prompt = `${researching ? RESEARCH_PROMPT : VISION_PROMPT}\n\n${known}`;
      const answer = await askProvider(apiKey, context.userId, data.mode, raster.images, prompt, researching && !covered);
      if (studyAnswerKind({ stopped: Boolean(providerStop(answer.status)), provider: answer.provider, parsed: true }) === "pause") {
        return quiet(answer.limitation, true, artworkKey);
      }
      const parsed = parseStudyJson(answer.text);
      if (studyAnswerKind({ stopped: false, provider: answer.provider, parsed: parsed.parsed }) === "failed") {
        return {
          raw: emptyAnswer(String(data.cardId), artworkKey),
          sources: [] as Evidence[],
          limitation: answer.limitation ?? "The picture could not be studied. Nothing was invented in its place.",
          provider: answer.provider,
          simulated: false as const,
          deckNote: "",
          stopped: false,
          failed: true,
        };
      }
      const face = studyCardFromRecord({
        id: data.cardId,
        name: card.name,
        suit: card.suit,
        rank: card.rank,
        keywords: card.keywords,
        upright: card.upright,
        reversed: card.reversed,
        learnUrl: card.learn_url,
        imageUrl: card.image_url,
      });
      const evidence = researching ? mergeEvidence(evidenceForCard(savedContext, { artworkKey, name: card.name }), answer.sources, 16) : [];
      let candidates = plainCandidates(parsed.candidates);
      let sources: Evidence[] = [];
      try {
        const verified = validateResult(
          { cardId: String(data.cardId), artworkKey, candidates: parsed.candidates },
          face,
          evidence,
        );
        candidates = verified.candidates.map((item) => ({
          field: item.field,
          value: item.value,
          origin: item.origin,
          ...(item.sourceUrl ? { sourceUrl: item.sourceUrl } : {}),
        }));
        sources = verified.sources;
      } catch {
        return {
          raw: emptyAnswer(String(data.cardId), artworkKey),
          sources: [] as Evidence[],
          limitation: "That result did not match this card. Nothing was kept.",
          provider: answer.provider,
          simulated: false as const,
          deckNote: "",
          stopped: false,
          failed: true,
        };
      }
      if (researching && answer.provider !== "none") {
        const names = [
          card.name,
          ...candidates.filter((item) => item.field === "name").map((item) => item.value),
        ];
        const collection = mergeCollection(savedContext, parsed.collection, evidence, { artworkKey, names });
        await saveCollection(sql, context.userId, data.deckId, collection).catch(() => undefined);
      }
      const reused = covered ? "This card used research already saved for the deck." : null;
      return {
        raw: { cardId: String(data.cardId), artworkKey, candidates },
        sources,
        limitation: answer.limitation ?? reused,
        provider: answer.provider,
        simulated: false as const,
        deckNote: "",
        stopped: false,
        failed: false,
      };
    } catch (error) {
      console.error("[study]", safeFailure(error));
      const message = safeFailure(error);
      const stopped = message !== "Study could not continue.";
      return quiet(message, stopped);
    }
  });

function cleanRecord(value: unknown): StoredRecord {
  const cleaned = cleanStudyRecord(value);
  if (!cleaned) throw new Error("That study note could not be kept.");
  const body = JSON.stringify(cleaned);
  if (body.length > 40_000) throw new Error("That study note could not be kept.");
  return cleaned;
}

async function loadCollection(sql: Awaited<ReturnType<typeof getSql>>, userId: string, deckId: number): Promise<CollectionContext> {
  try {
    const rows = await sql.query<{ context: string }>(
      `select context from study_collection where user_id = $1 and deck_id = $2`,
      [userId, deckId],
    );
    return collectionFromJson(rows[0]?.context);
  } catch {
    return emptyCollection();
  }
}

async function saveCollection(sql: Awaited<ReturnType<typeof getSql>>, userId: string, deckId: number, context: CollectionContext) {
  const body = JSON.stringify(context);
  await sql.query(
    `insert into study_collection (user_id, deck_id, context)
     values ($1, $2, $3)
     on conflict (user_id, deck_id) do update
       set context = excluded.context,
           updated_at = now()`,
    [userId, deckId, body],
  );
}

export async function reconcileOwnedStudy(
  userId: string,
  deckId: number,
  card: { id: number; name: string; suit: string; rank: string; keywords: string; upright: string; reversed: string; learn_url: string | null; image_url: string | null },
) {
  const sql = await getSql();
  const rows = await sql.query<{ record: string }>(
    `select record from card_study where user_id = $1 and card_id = $2`,
    [userId, card.id],
  );
  const current = rows[0] ? (() => {
    try {
      return cleanStudyRecord(JSON.parse(rows[0].record));
    } catch {
      return null;
    }
  })() : null;
  const artworkKey = artworkKeyOf(card.image_url);
  if (current) {
    const next = reconcileStudyRecord(current, {
      artworkKey,
      values: {
        name: card.name,
        suit: card.suit,
        rank: card.rank,
        keywords: card.keywords,
        upright: card.upright,
        reversed: card.reversed,
        learnUrl: card.learn_url ?? "",
      },
    });
    await sql.query(
      `update card_study set artwork_key = $3, record = $4, updated_at = now()
        where user_id = $1 and card_id = $2`,
      [userId, card.id, next.artworkKey, JSON.stringify(next)],
    );
  }
  if (current && current.artworkKey !== artworkKey) {
    const collection = await loadCollection(sql, userId, deckId);
    const forgotten = forgetArtwork(collection, current.artworkKey);
    if (forgotten.cards.length !== collection.cards.length) await saveCollection(sql, userId, deckId, forgotten);
  }
}

export async function forgetCardStudy(userId: string, cardId: number) {
  const sql = await getSql();
  await sql.query(`delete from card_study where user_id = $1 and card_id = $2`, [userId, cardId]);
}

export const saveCardStudy = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { deckId?: unknown; cardId?: unknown; record?: unknown };
    return { deckId: deckIdOf(raw.deckId), cardId: cardIdOf(raw.cardId), record: cleanRecord(raw.record) };
  })
  .handler(async ({ data, context }) => {
    await ownedDeck(data.deckId, context.userId, context.email);
    const sql = await getSql();
    const home = await sql.query<{ id: number }>(
      `select id from cards where id = $1 and deck_id = $2`,
      [data.cardId, data.deckId],
    );
    if (!home[0]) throw new Error("That card is no longer in the deck.");
    const existing = await sql.query<{ record: string }>(
      `select record from card_study where user_id = $1 and card_id = $2`,
      [context.userId, data.cardId],
    );
    let previous: StoredRecord | null = null;
    if (existing[0]) {
      try {
        previous = cleanStudyRecord(JSON.parse(existing[0].record));
      } catch {
        previous = null;
      }
    }
    const merged = mergeStudyRecords(previous, data.record);
    const body = JSON.stringify(merged);
    if (body.length > 40_000) throw new Error("That study note could not be kept.");
    await sql.query(
      `insert into card_study (user_id, deck_id, card_id, artwork_key, record)
       values ($1, $2, $3, $4, $5)
       on conflict (user_id, card_id) do update
         set deck_id = excluded.deck_id,
             artwork_key = excluded.artwork_key,
             record = excluded.record,
             updated_at = now()`,
      [context.userId, data.deckId, data.cardId, merged.artworkKey, body],
    );
    return { ok: true as const };
  });

export const rememberPlaceholders = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { deckId?: unknown; cards?: unknown };
    if (!Array.isArray(raw.cards) || raw.cards.length > 200) throw new Error("Those cards could not be noted.");
    const cards = raw.cards.map((item) => {
      const row = (item ?? {}) as { artworkKey?: unknown; placeholderFields?: unknown };
      const artworkKey = String(row.artworkKey ?? "").slice(0, 80);
      const placeholderFields = Array.isArray(row.placeholderFields)
        ? row.placeholderFields.filter((field): field is Field => FIELDS.includes(field as Field))
        : [];
      return { artworkKey, placeholderFields };
    }).filter((item) => item.artworkKey && item.placeholderFields.length);
    return { deckId: deckIdOf(raw.deckId), cards };
  })
  .handler(async ({ data, context }) => {
    await ownedDeck(data.deckId, context.userId, context.email);
    const sql = await getSql();
    const rows = await sql.query<{ id: number; image_url: string | null }>(
      `select id, image_url from cards where deck_id = $1 order by sort_order asc, id asc`,
      [data.deckId],
    );
    const byKey = new Map<string, number[]>();
    for (const row of rows) {
      const key = artworkKeyOf(row.image_url);
      const list = byKey.get(key) ?? [];
      list.push(row.id);
      byKey.set(key, list);
    }
    let noted = 0;
    for (const item of data.cards) {
      const ids = byKey.get(item.artworkKey) ?? [];
      if (ids.length !== 1) continue;
      const body = JSON.stringify({ artworkKey: item.artworkKey, placeholderFields: item.placeholderFields, fields: {}, manual: [] });
      await sql.query(
        `insert into card_study (user_id, deck_id, card_id, artwork_key, record)
         values ($1, $2, $3, $4, $5)
         on conflict (user_id, card_id) do update
           set record = excluded.record,
               artwork_key = excluded.artwork_key,
               updated_at = now()
         where card_study.record like '%"fields":{}%'`,
        [context.userId, data.deckId, ids[0], item.artworkKey, body],
      );
      noted += 1;
    }
    return { noted };
  });

export const loadStudy = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .validator((input: unknown) => ({ deckId: deckIdOf((input as { deckId?: unknown })?.deckId) }))
  .handler(async ({ data, context }) => {
    const sql = await getSql();
    const owned = await sql.query<{ id: number }>(
      `select id from decks where id = $1 and user_id = $2`,
      [data.deckId, context.userId],
    );
    if (!owned[0]) return { job: null, notes: [] as { cardId: number; record: string }[] };
    const jobs = await sql.query<{ job_id: string; mode: string; status: string; summary: string }>(
      `select job_id, mode, status, summary from study_job where user_id = $1 and deck_id = $2`,
      [context.userId, data.deckId],
    );
    const notes = await sql.query<{ card_id: number; record: string }>(
      `select card_id, record from card_study where user_id = $1 and deck_id = $2`,
      [context.userId, data.deckId],
    );
    const job = jobs[0];
    return {
      job: job ? { jobId: job.job_id, mode: job.mode, status: job.status, summary: job.summary.slice(0, 4000) } : null,
      notes: notes.map((row) => ({ cardId: row.card_id, record: row.record })),
    };
  });

export const markStudy = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { deckId?: unknown; jobId?: unknown; status?: unknown; summary?: unknown };
    const status = raw.status === "running" || raw.status === "paused" || raw.status === "done" || raw.status === "interrupted" ? raw.status : null;
    if (!status) throw new Error("That study is no longer available.");
    const summary = String(raw.summary ?? "{}").slice(0, 4000);
    return { deckId: deckIdOf(raw.deckId), jobId: jobIdOf(raw.jobId), status, summary };
  })
  .handler(async ({ data, context }) => {
    const sql = await getSql();
    await sql.query(
      `update study_job set status = $4, summary = $5, updated_at = now()
        where user_id = $1 and deck_id = $2 and job_id = $3`,
      [context.userId, data.deckId, data.jobId, data.status, data.summary],
    );
    return { ok: true as const };
  });

export const attachStudyNotes = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((input: unknown) => {
    const raw = (input ?? {}) as { deckId?: unknown; note?: unknown };
    const note = typeof raw.note === "string" ? raw.note.slice(0, 200_000) : "";
    return { deckId: deckIdOf(raw.deckId), note };
  })
  .handler(async ({ data, context }) => {
    const parsed = readStudyNote(data.note);
    if (!parsed) return { attached: 0 };
    await ownedDeck(data.deckId, context.userId, context.email);
    const sql = await getSql();
    const rows = await sql.query<{
      id: number;
      name: string;
      suit: string;
      rank: string;
      keywords: string;
      upright: string;
      reversed: string;
      learn_url: string | null;
      image_url: string | null;
    }>(
      `select id, name, suit, rank, keywords, upright, reversed, learn_url, image_url
         from cards where deck_id = $1 order by sort_order asc, id asc`,
      [data.deckId],
    );
    const matched = matchingNotes(parsed, rows.map((row) => ({
      id: String(row.id),
      artworkKey: artworkKeyOf(row.image_url),
      values: {
        name: row.name,
        suit: row.suit,
        rank: row.rank,
        keywords: row.keywords,
        upright: row.upright,
        reversed: row.reversed,
        learnUrl: row.learn_url ?? "",
      },
    })));
    for (const item of matched) {
      const body = JSON.stringify({
        artworkKey: item.artworkKey,
        placeholderFields: [],
        fields: item.fields,
        sources: item.sources,
        manual: [],
        canonical: false,
      });
      await sql.query(
        `insert into card_study (user_id, deck_id, card_id, artwork_key, record)
         values ($1, $2, $3, $4, $5)
         on conflict (user_id, card_id) do nothing`,
        [context.userId, data.deckId, Number(item.id), item.artworkKey, body],
      );
    }
    return { attached: matched.length };
  });
