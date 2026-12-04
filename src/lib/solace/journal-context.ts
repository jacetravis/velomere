export const JOURNAL_BUDGET = 80000;

const ACCESS_KEYS = ["card", "dream", "ritual", "solace"] as const;
type AccessKey = (typeof ACCESS_KEYS)[number];
type Access = Record<AccessKey, boolean>;

const HEADINGS: Record<AccessKey, string> = {
  card: "CARD JOURNAL",
  dream: "DREAM JOURNAL",
  ritual: "RITUAL JOURNAL",
  solace: "SOLACE JOURNAL",
};

export type JournalFocus = {
  text?: string;
  cardName?: string;
  readingId?: string;
  spreadName?: string;
};

type Packed = { id: string; title: string; when: string; body: string; score: number };

type Source = {
  readings?: Array<{
    id: string;
    pulledAt?: string;
    updatedAt?: string;
    deckName?: string;
    cardName?: string;
    orientation?: string;
    question?: string;
    notes?: string;
    meaningSnapshot?: string;
    spreadName?: string;
    spreadJournal?: string;
    cardJournals?: Record<string, string>;
  }>;
  dreams?: Array<{ id: string; dreamedOn?: string; dreamedTime?: string; title?: string; body?: string }>;
  rituals?: Array<{ id: string; heldOn?: string; heldTime?: string; title?: string; body?: string }>;
  conversations?: Array<{
    id: string;
    savedAt?: string;
    updatedAt?: string;
    turns?: Array<{ role: string; content: string }>;
  }>;
};

function clip(value: string | undefined) {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

export function parseJournalAccess(value: unknown): Access {
  const next: Access = { card: false, dream: false, ritual: false, solace: false };
  if (typeof value === "boolean") {
    for (const key of ACCESS_KEYS) next[key] = value;
    return next;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return next;
  const raw = value as Record<string, unknown>;
  for (const key of ACCESS_KEYS) {
    if (typeof raw[key] === "boolean") next[key] = raw[key];
  }
  return next;
}

export function accessChange(current: Access, incoming: unknown): { next: Access; enable: AccessKey[] } {
  if (typeof incoming === "boolean") {
    if (!incoming) return { next: { card: false, dream: false, ritual: false, solace: false }, enable: [] };
    return { next: current, enable: ACCESS_KEYS.filter((key) => !current[key]) };
  }
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return { next: current, enable: [] };
  const raw = incoming as Record<string, unknown>;
  const next = { ...current };
  const enable: AccessKey[] = [];
  for (const key of ACCESS_KEYS) {
    if (typeof raw[key] !== "boolean") continue;
    if (raw[key] && !current[key]) enable.push(key);
    else next[key] = raw[key];
  }
  return { next, enable };
}

function mentioned(focus: JournalFocus | undefined, title: string) {
  const text = (focus?.text ?? "").toLowerCase();
  const name = title.trim().toLowerCase();
  return Boolean(name.length > 2 && text.includes(name));
}

function overlap(focus: JournalFocus | undefined, haystack: string) {
  const words = new Set((focus?.text ?? "").toLowerCase().split(/\W+/).filter((word) => word.length > 4));
  let count = 0;
  const hay = haystack.toLowerCase();
  for (const word of words) if (hay.includes(word)) count += 1;
  return Math.min(count, 8) * 40;
}

function recency(when: string) {
  const time = Date.parse(when);
  if (!Number.isFinite(time)) return 0;
  const ageDays = Math.max(0, (Date.now() - time) / 86_400_000);
  return Math.max(0, 500 - Math.floor(ageDays));
}

function rank(entry: { id: string; title: string; body: string }, focus: JournalFocus | undefined, when: string) {
  let score = recency(when);
  const hay = `${entry.title}\n${entry.body}`;
  if (focus?.readingId && entry.id === focus.readingId) score += 5000;
  if (focus?.cardName && hay.toLowerCase().includes(focus.cardName.toLowerCase())) score += 2500;
  if (focus?.spreadName && hay.toLowerCase().includes(focus.spreadName.toLowerCase())) score += 2000;
  if (mentioned(focus, entry.title)) score += 1500;
  score += overlap(focus, hay);
  return score;
}

function cardBlock(reading: NonNullable<Source["readings"]>[number]) {
  const notes = Object.entries(reading.cardJournals ?? {})
    .map(([order, note]) => ({ order, note: note.trim() }))
    .filter((item) => item.note)
    .sort((a, b) => Number(a.order) - Number(b.order))
    .map((item) => `Position ${item.order}: ${item.note}`);
  return [
    reading.pulledAt || reading.updatedAt || "",
    reading.deckName ? `Deck: ${reading.deckName}` : "",
    reading.cardName ? `Card: ${reading.cardName}` : "",
    reading.orientation ? `Orientation: ${reading.orientation}` : "",
    reading.spreadName ? `Spread: ${reading.spreadName}` : "",
    reading.question?.trim() ? `Question: ${reading.question.trim()}` : "",
    reading.meaningSnapshot?.trim() ? `Meaning kept with the entry: ${reading.meaningSnapshot.trim()}` : "",
    reading.notes?.trim() ? `Reader notes: ${reading.notes.trim()}` : "",
    reading.spreadJournal?.trim() ? `Spread reflection: ${reading.spreadJournal.trim()}` : "",
    notes.length ? `Card reflections:\n${notes.join("\n")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

function entriesFor(key: AccessKey, source: Source, focus: JournalFocus | undefined): Packed[] {
  if (key === "card") {
    return (source.readings ?? [])
      .map((reading) => {
        const body = cardBlock(reading);
        const title = reading.cardName || reading.spreadName || "A reading";
        const when = reading.pulledAt || reading.updatedAt || "";
        const entry = { id: reading.id, title, body };
        return { ...entry, when, score: rank(entry, focus, when) };
      })
      .filter((entry) => entry.body.trim());
  }
  if (key === "dream") {
    return (source.dreams ?? [])
      .map((dream) => {
        const title = dream.title?.trim() || "A dream";
        const body = [dream.dreamedOn, dream.dreamedTime, title, dream.body?.trim()].filter(Boolean).join("\n");
        const when = dream.dreamedOn || "";
        const entry = { id: dream.id, title, body };
        return { ...entry, when, score: rank(entry, focus, when) };
      })
      .filter((entry) => entry.body.trim());
  }
  if (key === "ritual") {
    return (source.rituals ?? [])
      .map((ritual) => {
        const title = ritual.title?.trim() || "A ritual";
        const body = [ritual.heldOn, ritual.heldTime, title, ritual.body?.trim()].filter(Boolean).join("\n");
        const when = ritual.heldOn || "";
        const entry = { id: ritual.id, title, body };
        return { ...entry, when, score: rank(entry, focus, when) };
      })
      .filter((entry) => entry.body.trim());
  }
  return (source.conversations ?? [])
    .map((conversation) => {
      const turns = (conversation.turns ?? [])
        .map((turn) => {
          const content = turn.content.trim();
          if (!content || (turn.role !== "user" && turn.role !== "assistant")) return "";
          return `${turn.role === "assistant" ? "Solace" : "You"}: ${content}`;
        })
        .filter(Boolean)
        .join("\n");
      const title = "Saved conversation";
      const when = conversation.updatedAt || conversation.savedAt || "";
      const body = turns ? `Saved ${when}\n${turns}` : "";
      const entry = { id: conversation.id, title, body };
      return { ...entry, when, score: rank(entry, focus, when) };
    })
    .filter((entry) => entry.body.trim());
}

function formatCategory(key: AccessKey, kept: Packed[], omitted: number) {
  const rows = kept.map((entry) => entry.body).join("\n\n");
  const notice =
    omitted > 0
      ? `\n\nOmitted from ${HEADINGS[key]}: ${omitted} ${omitted === 1 ? "entry" : "entries"}. They still exist and were not included here.`
      : "";
  return `${HEADINGS[key]}\n${rows}${notice}`;
}

export type JournalManifestItem = {
  category: AccessKey;
  entryId: string;
  title: string;
  when: string;
  body: string;
};

export function packJournalContext(input: {
  access: Access;
  source: Source;
  focus?: JournalFocus;
  budget?: number;
}): { text: string; manifest: JournalManifestItem[] } {
  const budget = input.budget ?? JOURNAL_BUDGET;
  const groups = ACCESS_KEYS.filter((key) => input.access[key])
    .map((key) => ({
      key,
      entries: entriesFor(key, input.source, input.focus).sort(
        (a, b) => b.score - a.score || b.when.localeCompare(a.when) || a.id.localeCompare(b.id),
      ),
    }))
    .filter((group) => group.entries.length > 0);
  if (!groups.length || budget < 40) return { text: "", manifest: [] };
  const kept = new Map<AccessKey, Packed[]>();
  const skipped = new Map<AccessKey, Packed[]>();
  for (const group of groups) {
    kept.set(group.key, []);
    skipped.set(group.key, [...group.entries]);
  }
  const render = () =>
    groups
      .map((group) => formatCategory(group.key, kept.get(group.key) ?? [], (skipped.get(group.key) ?? []).length))
      .join("\n\n");
  const tryKeep = (key: AccessKey, entry: Packed) => {
    const chosen = kept.get(key) ?? [];
    const waiting = skipped.get(key) ?? [];
    kept.set(key, [...chosen, entry]);
    skipped.set(key, waiting.filter((item) => item.id !== entry.id));
    if (render().length <= budget) return true;
    kept.set(key, chosen);
    skipped.set(key, waiting);
    return false;
  };
  const share = Math.floor(budget / groups.length);
  for (const group of groups) {
    let local = HEADINGS[group.key].length + 96;
    const waiting = [...(skipped.get(group.key) ?? [])];
    for (const entry of waiting) {
      if (local + entry.body.length + 2 > share) continue;
      if (tryKeep(group.key, entry)) local += entry.body.length + 2;
    }
  }
  const pool = groups
    .flatMap((group) => (skipped.get(group.key) ?? []).map((entry) => ({ key: group.key, entry })))
    .sort((a, b) => b.entry.score - a.entry.score || b.entry.when.localeCompare(a.entry.when) || a.key.localeCompare(b.key));
  for (const item of pool) tryKeep(item.key, item.entry);
  const full = render();
  const notice = "\n\n(Some journal text was omitted. Those entries still exist.)";
  const text = full.length <= budget ? full : `${full.slice(0, Math.max(0, budget - notice.length)).trimEnd()}${notice}`.slice(0, budget);
  const manifest: JournalManifestItem[] = [];
  for (const group of groups) {
    for (const entry of kept.get(group.key) ?? []) {
      const probe = entry.body.replace(/\s+/g, " ").trim().slice(0, 48);
      if (probe.length >= 4 && text.replace(/\s+/g, " ").includes(probe)) {
        manifest.push({ category: group.key, entryId: entry.id, title: entry.title, when: entry.when, body: entry.body });
      }
    }
  }
  return { text, manifest };
}

export function buildJournalContext(input: {
  access: Access;
  source: Source;
  focus?: JournalFocus;
  budget?: number;
}): string {
  return packJournalContext(input).text;
}

function textOf(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function listOf(value: unknown) {
  return Array.isArray(value) ? value.slice(0, 400) : [];
}

/** Records stored for this account. Client-supplied ids are not accepted here. */
export function sourceFromLibrary(value: unknown): Source {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const readings = listOf(raw.readings).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const reading = item as Record<string, unknown>;
    const id = textOf(reading.id, 80);
    if (!id) return [];
    return [{
      id,
      pulledAt: textOf(reading.pulledAt, 40),
      updatedAt: textOf(reading.updatedAt, 40),
      deckName: textOf(reading.deckName, 80),
      cardName: textOf(reading.cardName, 160),
      orientation: textOf(reading.orientation, 20),
      question: textOf(reading.question, 500),
      notes: textOf(reading.notes, 2000),
      meaningSnapshot: textOf(reading.meaningSnapshot, 2000),
      spreadName: textOf(reading.spreadName, 120),
      spreadJournal: textOf(reading.spreadJournal, 2000),
    }];
  });
  const dreams = listOf(raw.dreams).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const dream = item as Record<string, unknown>;
    const id = textOf(dream.id, 80);
    if (!id) return [];
    return [{ id, dreamedOn: textOf(dream.dreamedOn, 40), dreamedTime: textOf(dream.dreamedTime, 20), title: textOf(dream.title, 120), body: textOf(dream.body, 4000) }];
  });
  const rituals = listOf(raw.rituals).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const ritual = item as Record<string, unknown>;
    const id = textOf(ritual.id, 80);
    if (!id) return [];
    return [{ id, heldOn: textOf(ritual.heldOn, 40), heldTime: textOf(ritual.heldTime, 20), title: textOf(ritual.title, 120), body: textOf(ritual.body, 4000) }];
  });
  const conversations = listOf(raw.conversations).flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const conversation = item as Record<string, unknown>;
    const id = textOf(conversation.id, 80);
    if (!id) return [];
    const turns = Array.isArray(conversation.turns) ? conversation.turns.slice(0, 40).flatMap((turn) => {
      if (!turn || typeof turn !== "object") return [];
      const row = turn as Record<string, unknown>;
      const role = row.role === "assistant" ? "assistant" : row.role === "user" ? "user" : "";
      const content = textOf(row.content, 2000);
      if (!role || !content) return [];
      return [{ role, content }];
    }) : [];
    return [{ id, savedAt: textOf(conversation.savedAt, 40), updatedAt: textOf(conversation.updatedAt, 40), turns }];
  });
  return { readings, dreams, rituals, conversations };
}


export function enforceJournalText(text: string, access: Access): string {
  if (!text.trim()) return "";
  const chunks = text.split(/\n\n(?=CARD JOURNAL|DREAM JOURNAL|RITUAL JOURNAL|SOLACE JOURNAL)\n?/);
  const allowed = new Set(ACCESS_KEYS.filter((key) => access[key]).map((key) => HEADINGS[key]));
  const kept = chunks.filter((chunk) => {
    const heading = chunk.trim().split("\n")[0]?.trim();
    return heading ? allowed.has(heading) : false;
  });
  return kept.join("\n\n").slice(0, JOURNAL_BUDGET);
}
