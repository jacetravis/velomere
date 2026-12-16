/**
 * The solace-reply envelope is transport. It is never chat, speech, or a journal entry.
 * Recovery keeps a reply that was cut off, and refuses the packaging when it cannot.
 */

export const SOLACE_REPLY_SCHEMA = "solace-reply/1";

/** A nineteen-card reading with a synthesis fits. Short replies still stop when they are done. */
export const REPLY_CHAR_LIMIT = 16_000;

export const REPLY_GAP = "I didn't finish that. What I said stands, but it stopped before the reading was complete.";

export const REPLY_INTERRUPTED = "I lost that reply before it became something I can say. Ask me again, and I'll answer in my own words.";

export type UnwrappedReply = {
  text: string;
  envelope: boolean;
  /** The text field or the object ended before it was closed. */
  truncated: boolean;
  /** The conversational text string itself was closed, even if later metadata was cut. */
  textClosed: boolean;
  showReference: unknown;
  proposeReference: unknown;
  sourceIds: unknown;
};

const EMPTY: UnwrappedReply = {
  text: "",
  envelope: false,
  truncated: false,
  textClosed: true,
  showReference: undefined,
  proposeReference: undefined,
  sourceIds: undefined,
};

/** Ceiling, not a target. A short answer still ends when the model stops. */
export function replyTokenBudget(cards: number, json: boolean) {
  const count = Number.isFinite(cards) ? Math.max(0, Math.min(40, Math.floor(cards))) : 0;
  if (count === 0) return json ? 1600 : 1200;
  const base = json ? 1000 : 800;
  const perCard = json ? 240 : 200;
  const cap = json ? 6400 : 5200;
  return Math.min(cap, base + count * perCard);
}

export function looksLikeReplyEnvelope(raw: string) {
  const head = raw.slice(0, 1500);
  if (head.includes(SOLACE_REPLY_SCHEMA)) return true;
  if (!/^\s*[`{]/.test(raw)) return false;
  return /"text"\s*:/.test(head) && /"(?:schema|showReference|sourceIds|proposeReference)"\s*:/.test(head);
}

export function readModelCompletion(body: unknown): { text: string; cut: boolean } {
  if (!body || typeof body !== "object") return { text: "", cut: false };
  const choice = (body as { choices?: unknown }).choices;
  const first = Array.isArray(choice) ? choice[0] : null;
  if (!first || typeof first !== "object") return { text: "", cut: false };
  const message = (first as { message?: { content?: unknown } }).message;
  const content = message?.content;
  const text = typeof content === "string" ? content.trim() : "";
  return { text, cut: (first as { finish_reason?: unknown }).finish_reason === "length" };
}

/** A length stop on a short ordinary sentence is not treated as a broken reading. */
export function generationWasCut(text: string, cut: boolean, budgetTokens: number) {
  if (!cut) return false;
  if (looksLikeReplyEnvelope(text) || text.trim().startsWith("{")) return true;
  const floor = Math.min(Math.max(budgetTokens, 1) * 3, 1800);
  return text.length >= floor;
}

function decodeJsonString(source: string, quoteAt: number): { value: string; next: number; closed: boolean } | null {
  if (source[quoteAt] !== '"') return null;
  let value = "";
  let i = quoteAt + 1;
  while (i < source.length) {
    const ch = source[i] ?? "";
    if (ch === '"') return { value, next: i + 1, closed: true };
    if (ch === "\\") {
      const esc = source[i + 1];
      if (esc == null) return { value, next: source.length, closed: false };
      if (esc === "n") value += "\n";
      else if (esc === "r") value += "\r";
      else if (esc === "t") value += "\t";
      else if (esc === "b") value += "\b";
      else if (esc === "f") value += "\f";
      else if (esc === "u") {
        const hex = source.slice(i + 2, i + 6);
        if (!/^[0-9a-fA-F]{4}$/.test(hex)) return { value, next: source.length, closed: false };
        value += String.fromCharCode(Number.parseInt(hex, 16));
        i += 6;
        continue;
      } else value += esc;
      i += 2;
      continue;
    }
    value += ch;
    i += 1;
  }
  return { value, next: source.length, closed: false };
}

function findField(source: string, name: string): { raw: string; closed: boolean } | null {
  const marker = new RegExp(`"${name}"\\s*:\\s*`, "g");
  const match = marker.exec(source);
  if (!match) return null;
  const at = match.index + match[0].length;
  const open = source[at];
  if (open === '"') {
    const decoded = decodeJsonString(source, at);
    if (!decoded) return null;
    return { raw: decoded.value, closed: decoded.closed };
  }
  if (open !== "{" && open !== "[") return null;
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = at; i < source.length; i += 1) {
    const ch = source[i] ?? "";
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === open) depth += 1;
    else if (ch === close) {
      depth -= 1;
      if (depth === 0) return { raw: source.slice(at, i + 1), closed: true };
    }
  }
  return { raw: source.slice(at), closed: false };
}

function parseClosed(field: { raw: string; closed: boolean } | null) {
  if (!field?.closed) return undefined;
  try {
    return JSON.parse(field.raw) as unknown;
  } catch {
    return undefined;
  }
}

function stripFence(raw: string) {
  const trimmed = raw.trim();
  const fence = /^```(?:solace-reply|json)?\s*([\s\S]*?)```$/i.exec(trimmed);
  return (fence ? fence[1] : trimmed).trim();
}

export function unwrapSolaceReply(raw: string): UnwrappedReply {
  const trimmed = raw.trim();
  if (!trimmed) return { ...EMPTY };
  const body = stripFence(trimmed);
  const recognized = looksLikeReplyEnvelope(body) || looksLikeReplyEnvelope(trimmed);
  try {
    const value = JSON.parse(body) as unknown;
    if (value && typeof value === "object" && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      const structured = record.schema === SOLACE_REPLY_SCHEMA || "showReference" in record || "proposeReference" in record || "sourceIds" in record;
      if (!structured && !recognized) return { ...EMPTY, text: trimmed.slice(0, REPLY_CHAR_LIMIT) };
      const text = typeof record.text === "string" ? record.text.trim() : "";
      return {
        text: text.slice(0, REPLY_CHAR_LIMIT),
        envelope: true,
        truncated: false,
        textClosed: true,
        showReference: record.showReference,
        proposeReference: record.proposeReference,
        sourceIds: record.sourceIds,
      };
    }
  } catch {
    /* A cut-off envelope is recovered below. Ordinary prose falls through. */
  }
  if (!recognized) return { ...EMPTY, text: trimmed.slice(0, REPLY_CHAR_LIMIT) };
  const textField = findField(body, "text");
  return {
    text: (textField?.raw ?? "").trim().slice(0, REPLY_CHAR_LIMIT),
    envelope: true,
    truncated: !textField?.closed || !body.endsWith("}"),
    textClosed: Boolean(textField?.closed),
    showReference: parseClosed(findField(body, "showReference")),
    proposeReference: parseClosed(findField(body, "proposeReference")),
    sourceIds: parseClosed(findField(body, "sourceIds")),
  };
}

function withoutSchema(text: string) {
  if (!text.includes(SOLACE_REPLY_SCHEMA) && !/"showReference"\s*:/.test(text) && !/"proposeReference"\s*:/.test(text)) return text;
  if (looksLikeReplyEnvelope(text)) return "";
  return text.replaceAll(SOLACE_REPLY_SCHEMA, "").replace(/[ \t]+\n/g, "\n").trim();
}

export function presentSolaceReply(raw: string, options?: { admitGap?: boolean; structured?: boolean }): { text: string; incomplete: boolean; envelope: boolean } {
  const unwrapped = unwrapSolaceReply(raw);
  if (!unwrapped.envelope) {
    if (options?.structured && raw.trim().startsWith("{")) return { text: REPLY_INTERRUPTED, incomplete: true, envelope: true };
    return { text: raw.trim().slice(0, REPLY_CHAR_LIMIT), incomplete: false, envelope: false };
  }
  let text = withoutSchema(unwrapped.text.trim());
  if (text && looksLikeReplyEnvelope(text)) text = withoutSchema(unwrapSolaceReply(text).text.trim());
  text = text.slice(0, REPLY_CHAR_LIMIT);
  if (!text || text.includes(SOLACE_REPLY_SCHEMA) || looksLikeReplyEnvelope(text)) {
    return { text: REPLY_INTERRUPTED, incomplete: true, envelope: true };
  }
  const incomplete = unwrapped.truncated || !unwrapped.textClosed;
  if (incomplete && options?.admitGap !== false && !text.includes(REPLY_GAP)) text = `${text}\n\n${REPLY_GAP}`;
  return { text, incomplete, envelope: true };
}

/** Incremental speech waits until the text field is closed. Metadata is never spoken. */
export function releaseSpeechText(buffer: string): { speak: string; hold: string } {
  if (!buffer.trim()) return { speak: "", hold: "" };
  if (!looksLikeReplyEnvelope(buffer) && !buffer.trimStart().startsWith("{") && !buffer.trimStart().startsWith("```")) {
    return { speak: buffer, hold: "" };
  }
  const unwrapped = unwrapSolaceReply(buffer);
  if (!unwrapped.envelope || !unwrapped.textClosed || !unwrapped.text) return { speak: "", hold: buffer };
  const presented = presentSolaceReply(buffer, { admitGap: false });
  if (!presented.text || presented.text === REPLY_INTERRUPTED || presented.text.includes(SOLACE_REPLY_SCHEMA)) return { speak: "", hold: buffer };
  return { speak: presented.text, hold: "" };
}

export function continueReply(prior: string, addition: string) {
  const base = prior.trim();
  const next = addition.trim();
  if (!next || next === REPLY_INTERRUPTED) return base;
  if (!base) return next.slice(0, REPLY_CHAR_LIMIT);
  if (base.endsWith(next)) return base.slice(0, REPLY_CHAR_LIMIT);
  const cap = Math.min(base.length, next.length, 400);
  for (let size = cap; size >= 24; size -= 1) {
    if (base.slice(-size) === next.slice(0, size)) return `${base}${next.slice(size)}`.trim().slice(0, REPLY_CHAR_LIMIT);
  }
  return `${base}\n\n${next}`.trim().slice(0, REPLY_CHAR_LIMIT);
}
