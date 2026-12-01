import { cleanConversationTurns, useJournal, type ConversationTurn, type Reading } from "@/lib/journal/store";
import { cleanOrigin, sameOrigin, type CardOrigin, type ConversationOrigin } from "@/lib/solace/origin";
import { requestFlipSave } from "@/lib/solace/flip-prompt";
import { journalAccess } from "@/lib/solace/speech";
import { useSolace, type SolaceTurn } from "@/lib/solace/store";

export function threadNeedsSave(messages: SolaceTurn[], journalId: string | null): boolean {
  const turns = cleanConversationTurns(messages);
  if (turns.length === 0) return false;
  if (!journalId) return true;
  const saved = (useJournal.getState().conversations ?? []).find((conversation) => conversation.id === journalId);
  if (!saved) return true;
  return !sameTurns(saved.turns, turns);
}

function clip(value: string | undefined, max: number) {
  return (value ?? "").replace(/\s+/g, " ").trim().slice(0, max);
}

function block(title: string, rows: string[]) {
  return `${title}\n${rows.length ? rows.join("\n") : "(nothing saved yet)"}`;
}

export function journalForSolace() {
  const access = journalAccess();
  if (!access.card && !access.dream && !access.ritual && !access.solace) return "";
  const state = useJournal.getState();
  const parts: string[] = [];
  if (access.card) {
    const rows = [...(state.readings ?? [])].reverse().map((reading) => {
      const journals = Object.values(reading.cardJournals ?? {})
        .map((note) => clip(note, 400))
        .filter(Boolean)
        .join(" ");
      return [
        reading.pulledAt || reading.updatedAt,
        reading.deckName,
        reading.cardName,
        reading.orientation,
        clip(reading.question, 300) && `question: ${clip(reading.question, 300)}`,
        clip(reading.notes, 800) && `notes: ${clip(reading.notes, 800)}`,
        clip(reading.spreadName, 80) && `spread: ${clip(reading.spreadName, 80)}`,
        clip(reading.spreadJournal, 800) && `spread notes: ${clip(reading.spreadJournal, 800)}`,
        journals && `card notes: ${journals}`,
      ]
        .filter(Boolean)
        .join(" — ");
    });
    parts.push(block("CARD JOURNAL", rows));
  }
  if (access.dream) {
    const rows = [...(state.dreams ?? [])].reverse().map((dream) =>
      [dream.dreamedOn, dream.dreamedTime, dream.title, clip(dream.body, 2000)].filter(Boolean).join(" — "),
    );
    parts.push(block("DREAM JOURNAL", rows));
  }
  if (access.ritual) {
    const rows = [...(state.rituals ?? [])].reverse().map((ritual) =>
      [ritual.heldOn, ritual.heldTime, ritual.title, clip(ritual.body, 2000)].filter(Boolean).join(" — "),
    );
    parts.push(block("RITUAL JOURNAL", rows));
  }
  if (access.solace) {
    const rows = [...(state.conversations ?? [])].reverse().map((conversation) => {
      const turns = conversation.turns
        .map((turn) => `${turn.role === "assistant" ? "Solace" : "You"}: ${clip(turn.content, 2000)}`)
        .join("\n");
      return turns ? `Saved ${conversation.updatedAt || conversation.savedAt}\n${turns}` : "";
    }).filter(Boolean);
    parts.push(block("SOLACE JOURNAL", rows));
  }
  const text = parts.join("\n\n");
  if (text.length <= 80000) return text;
  return `${text.slice(0, 80000)}\n(older entries omitted)`;
}

export function keepCurrentThread(origin?: ConversationOrigin | null): "saved" | "updated" | "empty" {
  const { messages, journalId, setJournalId, shared } = useSolace.getState();
  const turns = cleanConversationTurns(messages);
  if (turns.length === 0) return "empty";
  const kept = cleanOrigin(origin === undefined ? shared?.source : origin);
  const vowAt = useSolace.getState().vowAt || undefined;
  const journal = useJournal.getState();
  if (journalId && journal.updateConversation(journalId, turns, kept, vowAt)) return "updated";
  const saved = journal.addConversation(turns, kept, vowAt);
  if (!saved) return "empty";
  setJournalId(saved.id);
  return "saved";
}

export async function saveCurrentThread(): Promise<"saved" | "updated" | "empty" | "cancelled"> {
  const state = useSolace.getState();
  const turns = cleanConversationTurns(state.messages);
  if (turns.length === 0) return "empty";
  let origin = state.shared?.source ?? null;
  if (origin?.kind === "card" && origin.from === "flip") {
    const match = flipReading(origin);
    if (match) {
      if (origin.readingId !== match.id) origin = { ...origin, readingId: match.id };
    } else {
      const choice = await requestFlipSave();
      if (!choice) return "cancelled";
      if (choice === "both") {
        const reading = useJournal.getState().addReading({
          cardId: origin.cardId,
          cardName: origin.cardName,
          suit: origin.suit,
          rank: origin.rank,
          orientation: origin.orientation,
          keywords: origin.keywords,
          meaningSnapshot: origin.meaning,
          notes: "",
          question: origin.question,
          pulledAt: origin.pulledAt || undefined,
          deckId: origin.deckId,
          deckName: origin.deckName,
          manual: false,
        });
        origin = { ...origin, readingId: reading.id };
      }
    }
    const live = useSolace.getState().shared?.source;
    const liveId = live?.kind === "card" ? live.readingId : null;
    if (origin.readingId !== liveId && sameOrigin(live, origin)) useSolace.getState().setSource(origin);
  }
  return keepCurrentThread(origin);
}

function flipReading(origin: CardOrigin): Reading | undefined {
  const readings = useJournal.getState().readings ?? [];
  if (origin.readingId) {
    const byId = readings.find((reading) => reading.id === origin.readingId);
    if (byId) return byId;
  }
  if (!origin.pulledAt) return undefined;
  return readings.find(
    (reading) =>
      !reading.manual &&
      reading.pulledAt === origin.pulledAt &&
      reading.cardId === origin.cardId &&
      (reading.deckId ?? null) === (origin.deckId ?? null),
  );
}

function sameTurns(saved: ConversationTurn[], next: ConversationTurn[]) {
  if (saved.length !== next.length) return false;
  return saved.every((turn, index) => turn.role === next[index]?.role && turn.content === next[index]?.content);
}