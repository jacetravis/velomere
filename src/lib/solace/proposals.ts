export type ProposalKind = "question" | "position" | "clarifier";

export type Proposal = {
  id: string;
  kind: ProposalKind;
  text: string;
  position?: string;
};

const KINDS = new Set<ProposalKind>(["question", "position", "clarifier"]);

/** Proposals are inert. Execution stays off until a legal engine path is proven. */
export const PROPOSAL_EXECUTION = false;

export function parseProposal(raw: unknown): Proposal | null {
  if (!raw || typeof raw !== "object") return null;
  const data = raw as Record<string, unknown>;
  if ("card" in data || "order" in data || "code" in data || "tool" in data || "desired" in data) return null;
  if (typeof data.id !== "string" || typeof data.text !== "string" || !KINDS.has(data.kind as ProposalKind)) return null;
  const text = data.text.trim().slice(0, 400);
  if (!text) return null;
  const position = typeof data.position === "string" ? data.position.trim().slice(0, 120) : undefined;
  return { id: data.id.slice(0, 80), kind: data.kind as ProposalKind, text, ...(position ? { position } : {}) };
}

export function commitProposal(): { executed: false; reason: "disabled" } {
  return { executed: false, reason: "disabled" };
}
