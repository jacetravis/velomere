export type SpreadNote =
  | { kind: "card"; order: string; position: string; cardName: string; angle: number; body: string }
  | { kind: "text"; body: string };

const SPREAD_HEAD = /^(\d+)\.\s+(.+?)\s+[—–‒―−-]\s+(.+?)\s+\((\d+)\s*[°º˚]\)\s*$/;

export function parseSpreadNotes(text: string): SpreadNote[] | null {
  const normalized = text.replace(/\\n/g, "\n").replace(/\r\n/g, "\n").trim();
  if (!normalized) return null;
  const notes: SpreadNote[] = [];
  let card: Extract<SpreadNote, { kind: "card" }> | null = null;
  const loose: string[] = [];
  const flushLoose = () => {
    const body = loose.join("\n").trim();
    loose.length = 0;
    if (!body) return;
    if (card) card.body = card.body ? `${card.body}\n\n${body}` : body;
    else notes.push({ kind: "text", body });
  };
  for (const line of normalized.split("\n")) {
    const match = SPREAD_HEAD.exec(line.trim());
    if (!match) {
      loose.push(line);
      continue;
    }
    flushLoose();
    if (card) notes.push(card);
    card = {
      kind: "card",
      order: match[1] ?? "",
      position: (match[2] ?? "").trim(),
      cardName: (match[3] ?? "").trim(),
      angle: Number(match[4]),
      body: "",
    };
  }
  flushLoose();
  if (card) notes.push(card);
  return notes.some((note) => note.kind === "card") ? notes : null;
}
