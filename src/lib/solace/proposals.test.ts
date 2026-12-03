import assert from "node:assert/strict";
import test from "node:test";
import { commitProposal, parseProposal, PROPOSAL_EXECUTION } from "./proposals.ts";

test("a proposal cannot name a card or move the deck", () => {
  assert.equal(PROPOSAL_EXECUTION, false);
  assert.equal(parseProposal({ id: "p1", kind: "clarifier", text: "Draw one clarifier?", card: "The Star" }), null);
  assert.equal(parseProposal({ id: "p1", kind: "clarifier", text: "Draw one clarifier?", order: [1, 2] }), null);
  assert.equal(parseProposal({ id: "p1", kind: "code", text: "run" }), null);
  const proposal = parseProposal({ id: "p1", kind: "clarifier", text: "Would you like one clarifier for the second position?", position: "2" });
  assert.equal(proposal?.kind, "clarifier");
  assert.equal(commitProposal().executed, false);
  assert.equal(commitProposal().reason, "disabled");
});
