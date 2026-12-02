import assert from "node:assert/strict";
import test from "node:test";
import { acceptSpokenMark, announceSpokenMark, splitSpeech, type SpokenMark } from "./speech-marks.ts";

const mark = (patch: Partial<SpokenMark>): SpokenMark => ({
  seq: 1,
  source: "boundary",
  kind: "word",
  word: "here",
  sentence: "here",
  charIndex: 0,
  ...patch,
});

test("speech is split on a sentence instead of dropping the ending", () => {
  const line = `${"A quiet sentence. ".repeat(200)}The last word remains.`;
  const parts = splitSpeech(line, 3000);
  assert.ok(parts.length > 1);
  assert.equal(parts.join(" ").includes("The last word remains."), true);
  assert.ok(parts.every((part) => part.length <= 3000));
});

test("a real boundary replaces the estimate at that position and keeps a later repeat", () => {
  const estimated = acceptSpokenMark([], mark({ seq: 1, source: "estimate", word: "here", charIndex: 0 }));
  const replaced = acceptSpokenMark(estimated, mark({ seq: 2, source: "boundary", word: "here", charIndex: 0 }));
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0]?.source, "boundary");
  const again = acceptSpokenMark(replaced, mark({ seq: 3, source: "boundary", word: "here", charIndex: 12 }));
  assert.deepEqual(again.map((item) => item.charIndex), [0, 12]);
});

test("estimates stop once a real boundary has been heard", () => {
  const heard = acceptSpokenMark([], mark({ seq: 1, source: "boundary", charIndex: 0 }));
  const next = acceptSpokenMark(heard, mark({ seq: 2, source: "estimate", charIndex: 8 }));
  assert.equal(next.length, 1);
});

test("a boundary that confirms an estimate is recorded once and not announced twice", () => {
  const estimated = acceptSpokenMark([], mark({ seq: 1, source: "estimate", word: "quiet", charIndex: 4, kind: "word" }));
  assert.equal(announceSpokenMark([], estimated[0]!), true);
  assert.equal(announceSpokenMark(estimated, mark({ seq: 2, source: "boundary", word: "quiet", charIndex: 4, kind: "word" })), false);
  const replaced = acceptSpokenMark(estimated, mark({ seq: 2, source: "boundary", word: "quiet", charIndex: 4, kind: "word" }));
  assert.equal(replaced.length, 1);
  assert.equal(replaced[0]?.source, "boundary");
  assert.equal(announceSpokenMark(replaced, mark({ seq: 3, source: "boundary", word: "quiet", charIndex: 20, kind: "word" })), true);
});
