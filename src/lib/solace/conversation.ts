export type ConversationTurn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  name?: string;
};

export type PendingOperation = {
  id: number;
  accountId: string | null;
  conversationKey: string;
  revision: number;
};

export function conversationKey(journalId: string | null | undefined, title: string | null | undefined) {
  return `${journalId ?? ""}|${title ?? ""}`;
}

export function validReply(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const text = value.trim();
  return text.length > 0 && text.length <= 20000;
}

export function proposeEdit(messages: ConversationTurn[], id: string, text: string): ConversationTurn[] | null {
  const nextText = text.trim();
  if (!nextText) return null;
  const index = messages.findIndex((item) => item.id === id);
  const target = messages[index];
  if (!target || target.role !== "user") return null;
  return messages.slice(0, index + 1).map((item, itemIndex) => (itemIndex === index ? { ...item, content: nextText } : item));
}

export function proposeRegen(messages: ConversationTurn[], id: string): ConversationTurn[] | null {
  const index = messages.findIndex((item) => item.id === id);
  const target = messages[index];
  if (!target || target.role !== "assistant") return null;
  const prior = messages.slice(0, index);
  const last = prior[prior.length - 1];
  if (!last || last.role !== "user") return null;
  return prior;
}

export function commitReply(proposed: ConversationTurn[], reply: string, id: string): ConversationTurn[] {
  return [...proposed, { id, role: "assistant", content: reply.trim(), name: "Solace" }];
}

export function acceptReply(operation: PendingOperation, live: PendingOperation): boolean {
  return (
    operation.id === live.id &&
    operation.accountId === live.accountId &&
    operation.conversationKey === live.conversationKey &&
    operation.revision === live.revision
  );
}

export function settleReply(input: {
  operation: PendingOperation;
  live: PendingOperation;
  proposed: ConversationTurn[] | null;
  reply: unknown;
  original: ConversationTurn[];
  id: string;
}):
  | { status: "commit"; messages: ConversationTurn[] }
  | { status: "unchanged"; reason: "stale" | "invalid" | "empty" } {
  if (!input.proposed) return { status: "unchanged", reason: "empty" };
  if (!acceptReply(input.operation, input.live)) return { status: "unchanged", reason: "stale" };
  if (!validReply(input.reply)) return { status: "unchanged", reason: "invalid" };
  return { status: "commit", messages: commitReply(input.proposed, input.reply, input.id) };
}

export function threadDirty(
  live: { role: string; content: string }[],
  saved: { role: string; content: string }[] | null,
): boolean {
  const turns = live.filter((turn) => (turn.role === "user" || turn.role === "assistant") && turn.content.trim());
  if (!saved) return turns.length > 0;
  if (turns.length === 0) return saved.length > 0;
  if (saved.length !== turns.length) return true;
  return saved.some((turn, index) => turn.role !== turns[index]?.role || turn.content !== turns[index]?.content);
}
