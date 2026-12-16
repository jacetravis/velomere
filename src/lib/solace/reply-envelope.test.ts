import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { settleModelReply } from "./reference-card.ts";
import {
  continueReply,
  generationWasCut,
  looksLikeReplyEnvelope,
  presentSolaceReply,
  REPLY_GAP,
  REPLY_INTERRUPTED,
  releaseSpeechText,
  replyTokenBudget,
  SOLACE_REPLY_SCHEMA,
  unwrapSolaceReply,
} from "./reply-envelope.ts";

const packet = { cards: [], journals: [] };

test("a finished envelope becomes the reply, not the packaging", () => {
  const raw = JSON.stringify({
    schema: SOLACE_REPLY_SCHEMA,
    text: "The Significator is the door.\n\nShe said \"stay.\"",
    showReference: { evidenceId: "c1" },
    sourceIds: ["c1"],
  });
  const settled = settleModelReply({ raw, packet });
  assert.equal(settled.text.includes(SOLACE_REPLY_SCHEMA), false);
  assert.equal(settled.text.includes("showReference"), false);
  assert.match(settled.text, /The Significator is the door/);
  assert.match(settled.text, /She said "stay."/);
  assert.equal(settled.incomplete, false);
  assert.equal(looksLikeReplyEnvelope(settled.text), false);
});

test("a cut-off envelope keeps the words and never the schema", () => {
  const raw = `{"schema":"${SOLACE_REPLY_SCHEMA}","text":"The Significator is the Labyrinth.\\n\\nShe said \\"stay.\\"\\n\\nThe \u2014 path. Position 1. The Fool.`;
  const settled = settleModelReply({ raw, packet });
  assert.equal(settled.text.includes(SOLACE_REPLY_SCHEMA), false);
  assert.equal(settled.text.includes("\\n"), false);
  assert.equal(settled.text.includes("showReference"), false);
  assert.match(settled.text, /The Significator is the Labyrinth/);
  assert.match(settled.text, /She said "stay."/);
  assert.match(settled.text, /The — path/);
  assert.equal(settled.incomplete, true);
  assert.equal(settled.reference, null);
  const shown = presentSolaceReply(raw);
  assert.equal(shown.text.includes(SOLACE_REPLY_SCHEMA), false);
  assert.match(shown.text, new RegExp(REPLY_GAP.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
});

test("malformed packaging does not become the message", () => {
  const raw = `{"schema":"${SOLACE_REPLY_SCHEMA}","showReference":`;
  const settled = settleModelReply({ raw, packet });
  assert.equal(settled.text.includes(SOLACE_REPLY_SCHEMA), false);
  assert.equal(settled.text.includes("{"), false);
  assert.equal(settled.text, "");
  const shown = presentSolaceReply(raw, { structured: true });
  assert.equal(shown.text, REPLY_INTERRUPTED);
  assert.equal(shown.text.includes("schema"), false);
});

test("ordinary prose, quotes, and markdown stay as written", () => {
  const prose = "A short reply.\n\n**The Fool** is a beginning, and she said \"go\".";
  assert.equal(presentSolaceReply(prose).text, prose);
  assert.equal(presentSolaceReply(prose).incomplete, false);
  assert.equal(unwrapSolaceReply(prose).envelope, false);
});

test("speech waits for a text field split across chunks and never speaks metadata", () => {
  const parts = [
    `{"schema":"${SOLACE_REPLY_SCHEMA}","text":"Hel`,
    "lo, \\\"friend\\\".",
    " The path is open.",
    '","showReference":{"evidenceId":"c1"}}',
  ];
  let buffer = "";
  let spoken = "";
  for (const part of parts) {
    buffer += part;
    const released = releaseSpeechText(buffer);
    assert.equal(released.speak.includes(SOLACE_REPLY_SCHEMA), false);
    assert.equal(released.speak.includes("showReference"), false);
    if (!released.speak) assert.equal(released.hold, buffer);
    else spoken = released.speak;
  }
  assert.match(spoken, /Hello, "friend"/);
  assert.match(spoken, /The path is open/);
  assert.equal(spoken.includes("c1"), false);
});

test("a fenced envelope is still unwrapped", () => {
  const raw = "```json\n" + JSON.stringify({ schema: SOLACE_REPLY_SCHEMA, text: "Only the sentence." }) + "\n```";
  const shown = presentSolaceReply(raw);
  assert.equal(shown.text, "Only the sentence.");
  assert.equal(shown.envelope, true);
});

test("spread budgets cover ten and nineteen cards without a blank cheque", () => {
  const ten = replyTokenBudget(10, true);
  const nineteen = replyTokenBudget(19, true);
  assert.ok(ten >= 3000);
  assert.ok(nineteen > ten);
  assert.ok(nineteen <= 6400);
  assert.ok(replyTokenBudget(0, true) > 700);
  assert.ok(replyTokenBudget(0, false) > 600);
  assert.equal(generationWasCut("A short yes.", true, replyTokenBudget(0, false)), false);
  assert.equal(generationWasCut(`{"schema":"${SOLACE_REPLY_SCHEMA}","text":"Cut`, true, 700), true);
});

test("continuation does not repeat the part already written", () => {
  const shared = "The door opens onto the next room of the reading.";
  const prior = `Position ten is the outcome. ${shared}`;
  assert.equal(continueReply(prior, `${shared} Then a synthesis.`), `${prior} Then a synthesis.`);
  assert.equal(continueReply(prior, prior), prior);
  assert.equal(continueReply(prior, REPLY_INTERRUPTED), prior);
});

test("the server no longer accepts a raw envelope as the reply", () => {
  const server = readFileSync(new URL("./server.ts", import.meta.url), "utf8");
  const ask = server.slice(server.indexOf("export const askSolace"));
  assert.equal(ask.includes("firstRead.text || text"), false);
  assert.equal(ask.includes('else if (text.includes("solace-reply/1")) text = ""'), false);
  assert.match(ask, /replyTokenBudget/);
  assert.match(ask, /readModelCompletion/);
  assert.match(ask, /presentSolaceReply/);
  assert.ok(ask.indexOf("requireAiEnabled") < ask.indexOf("accountJournal"));
  assert.ok(ask.indexOf("requireAiEnabled") < ask.indexOf("chat/completions"));
});
