import { safeSourceUrl, type Evidence } from "./study-core.ts";

/** URLs from provider tool records only. A URL written in the model's answer is not a source. */
export function collectRetrievalSources(body: unknown): Evidence[] {
  if (!body || typeof body !== "object") return [];
  const output = (body as { output?: unknown }).output;
  if (!Array.isArray(output)) return [];
  const found: Evidence[] = [];
  for (const item of output) {
    if (!item || typeof item !== "object") continue;
    const record = item as Record<string, unknown>;
    const type = String(record.type ?? "");
    if (/web_search/i.test(type)) harvest(record, found);
    const content = record.content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (!part || typeof part !== "object") continue;
      const annotations = (part as { annotations?: unknown }).annotations;
      if (Array.isArray(annotations)) harvest(annotations, found);
    }
  }
  const seen = new Set<string>();
  return found.filter((item) => {
    if (seen.has(item.url)) return false;
    seen.add(item.url);
    return true;
  }).slice(0, 8);
}

function harvest(node: unknown, found: Evidence[], depth = 0) {
  if (depth > 6 || !node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const item of node) harvest(item, found, depth + 1);
    return;
  }
  const record = node as Record<string, unknown>;
  const url = safeSourceUrl(record.url ?? record.uri ?? record.source);
  if (url) {
    const title = typeof record.title === "string" && record.title.trim()
      ? record.title.trim().slice(0, 200)
      : hostTitle(url);
    const scope = record.scope === "exact-deck" ? "exact-deck" : "general";
    found.push({ url, title, scope });
  }
  for (const [key, value] of Object.entries(record)) {
    if (key === "text" || key === "output_text" || key === "arguments" || key === "query") continue;
    if (typeof value === "string") continue;
    harvest(value, found, depth + 1);
  }
}

function hostTitle(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "").slice(0, 200);
  } catch {
    return "Source";
  }
}

export function responseText(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const record = body as Record<string, unknown>;
  if (typeof record.output_text === "string") return record.output_text;
  const choices = record.choices;
  if (Array.isArray(choices)) {
    const content = (choices[0] as { message?: { content?: unknown } } | undefined)?.message?.content;
    if (typeof content === "string") return content;
  }
  const output = record.output;
  if (!Array.isArray(output)) return "";
  const parts: string[] = [];
  for (const item of output) {
    if (!item || typeof item !== "object") continue;
    const content = (item as { content?: unknown }).content;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (!part || typeof part !== "object") continue;
      const type = String((part as { type?: unknown }).type ?? "");
      const text = (part as { text?: unknown }).text;
      if (typeof text === "string" && (type === "output_text" || type === "text")) parts.push(text);
    }
  }
  return parts.join("\n");
}

export function parseStudyJson(text: string): { candidates: unknown[]; deckNote: string; collection: unknown; parsed: boolean } {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return { candidates: [], deckNote: "", collection: null, parsed: false };
  try {
    const parsed = JSON.parse(text.slice(start, end + 1)) as { candidates?: unknown; deckNote?: unknown; collection?: unknown };
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { candidates: [], deckNote: "", collection: null, parsed: false };
    }
    return {
      candidates: Array.isArray(parsed.candidates) ? parsed.candidates.slice(0, 30) : [],
      deckNote: typeof parsed.deckNote === "string" ? parsed.deckNote.replace(/\s+/g, " ").trim().slice(0, 240) : "",
      collection: parsed.collection && typeof parsed.collection === "object" ? parsed.collection : null,
      parsed: true,
    };
  } catch {
    return { candidates: [], deckNote: "", collection: null, parsed: false };
  }
}

/** A hard stop pauses the job. A transport or unreadable answer is a retryable failure, not an empty identification. */
export function studyAnswerKind(input: { stopped: boolean; provider: string; parsed: boolean }): "pause" | "failed" | "ready" {
  if (input.stopped) return "pause";
  if (input.provider === "none" || !input.parsed) return "failed";
  return "ready";
}
