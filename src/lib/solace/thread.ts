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

export function journalForSolace() {
  if (!journalAccess()) return "";
  const state = useJournal.getState();
  const lines: string[] = [];
  for (const reading of [...(state.readings ?? [])].reverse().slice(0, 40)) {
    lines.push(
      [
        "Draw",
        reading.pulledAt || reading.updatedAt,
        reading.deckName,
        reading.cardName,
        reading.orientation,
        clip(reading.question, 180),
        clip(reading.notes, 360),
        clip(reading.spreadName, 80),
        clip(reading.spreadJournal, 240),
      ]
        .filter(Boolean)
        .join(" — "),
    );
  }
  for (const dream of [...(state.dreams ?? [])].reverse().slice(0, 40)) {
    lines.push(["Dream", dream.dreamedOn, dream.dreamedTime, dream.title, clip(dream.body, 500)].filter(Boolean).join(" — "));
  }
  for (const ritual of [...(state.rituals ?? [])].reverse().slice(0, 40)) {
    lines.push(["Ritual", ritual.heldOn, ritual.heldTime, ritual.title, clip(ritual.body, 500)].filter(Boolean).join(" — "));
  }
  for (const conversation of [...(state.conversations ?? [])].reverse().slice(0, 20)) {
    const turns = conversation.turns
      .slice(-6)
      .map((turn) => `${turn.role === "assistant" ? "Solace" : "You"}: ${clip(turn.content, 220)}`)
      .join(" ");
    if (turns) lines.push(`Chat ${conversation.updatedAt || conversation.savedAt} — ${turns}`);
  }
  return lines.join("\n").slice(0, 14000);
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