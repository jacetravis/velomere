import assert from "node:assert/strict";
import test from "node:test";
import { readCardZip, writeDeckZip, type ZipLookFile } from "../cards/zip.ts";
import { accessChange, buildJournalContext, enforceJournalText, parseJournalAccess } from "./journal-context.ts";
import { prepareSpreadContext, type SpreadShareCard } from "./spread-context.ts";
import { noteMap, readNoteBase, reconcileSpreadNotes, writeNoteBase } from "../journal/spread-notes.ts";
import {
  proposeEdit,
  proposeRegen,
  settleReply,
  threadDirty,
  type ConversationTurn,
  type PendingOperation,
} from "./conversation.ts";

const off = { card: false, dream: false, ritual: false, solace: false };

function card(order: number, extra: Partial<SpreadShareCard> = {}): SpreadShareCard {
  return {
    order,
    position: `Position ${order}`,
    angle: 0,
    cardName: `Card ${order}`,
    upright: `Upright ${order}`,
    reversed: `Reversed ${order}`,
    ...extra,
  };
}

function operation(patch: Partial<PendingOperation> = {}): PendingOperation {
  return { id: 1, accountId: "account-a", conversationKey: "journal|Sitting", revision: 4, ...patch };
}

test("editing and regeneration commit only a valid reply for the same operation", () => {
  const original: ConversationTurn[] = [
    { id: "u1", role: "user", content: "first" },
    { id: "a1", role: "assistant", content: "answer" },
    { id: "u2", role: "user", content: "later" },
  ];
  const snapshot = structuredClone(original);
  const edited = proposeEdit(original, "u1", "first, revised");
  assert.deepEqual(edited?.map((turn) => turn.content), ["first, revised"]);
  const failed = settleReply({
    operation: operation(),
    live: operation(),
    proposed: edited,
    reply: "   ",
    original,
    id: "new",
  });
  assert.deepEqual(failed, { status: "unchanged", reason: "invalid" });
  assert.deepEqual(original, snapshot);

  const saved = settleReply({
    operation: operation(),
    live: operation(),
    proposed: edited,
    reply: "a better answer",
    original,
    id: "new",
  });
  assert.equal(saved.status, "commit");
  if (saved.status === "commit") {
    assert.deepEqual(saved.messages.map((turn) => turn.content), ["first, revised", "a better answer"]);
    assert.equal(saved.messages.at(-1)?.role, "assistant");
  }
  assert.deepEqual(original, snapshot);

  const regenerated = proposeRegen(original, "a1");
  assert.deepEqual(regenerated?.map((turn) => turn.id), ["u1"]);
  const again = settleReply({
    operation: operation(),
    live: operation(),
    proposed: regenerated,
    reply: "spoken again",
    original,
    id: "regen",
  });
  assert.equal(again.status, "commit");
  if (again.status === "commit") assert.equal(again.messages.at(-1)?.content, "spoken again");

  const cancelled = settleReply({
    operation: operation(),
    live: operation({ id: 2 }),
    proposed: edited,
    reply: "too late",
    original,
    id: "late",
  });
  assert.deepEqual(cancelled, { status: "unchanged", reason: "stale" });
  assert.deepEqual(
    settleReply({
      operation: operation(),
      live: operation({ accountId: "account-b" }),
      proposed: edited,
      reply: "wrong account",
      original,
      id: "other",
    }),
    { status: "unchanged", reason: "stale" },
  );
  assert.deepEqual(
    settleReply({
      operation: operation(),
      live: operation({ conversationKey: "other|Sitting" }),
      proposed: edited,
      reply: "wrong conversation",
      original,
      id: "other-thread",
    }),
    { status: "unchanged", reason: "stale" },
  );
  assert.equal(proposeEdit(original, "missing", "nope"), null);
  assert.deepEqual(original, snapshot);
});

test("an emptied saved conversation is still dirty and an unsaved blank page is not", () => {
  const saved = [{ role: "user", content: "kept" }];
  assert.equal(threadDirty([], saved), true);
  assert.equal(threadDirty([], []), false);
  assert.equal(threadDirty([], null), false);
  assert.equal(threadDirty([{ role: "user", content: "new" }], null), true);
  assert.equal(threadDirty(saved, saved), false);
  assert.equal(threadDirty([{ role: "user", content: "changed" }], saved), true);
});

test("journal context respects permission, budget, recency, and card positions", () => {
  assert.equal(buildJournalContext({ access: off, source: { dreams: [{ id: "d", title: "Night", body: "secret" }] } }), "");
  const dream = buildJournalContext({
    access: { ...off, dream: true },
    source: {
      dreams: [{ id: "d", dreamedOn: "2026-11-01", title: "Night", body: "the harbor" }],
      readings: [{ id: "r", cardName: "Tower", notes: "private card" }],
    },
  });
  assert.match(dream, /DREAM JOURNAL/);
  assert.match(dream, /the harbor/);
  assert.doesNotMatch(dream, /CARD JOURNAL|private card/);

  const ritual = buildJournalContext({
    access: { ...off, ritual: true },
    source: { rituals: [{ id: "r", heldOn: "2026-11-02", title: "Lamp", body: "oil and quiet" }] },
  });
  assert.match(ritual, /RITUAL JOURNAL/);
  assert.doesNotMatch(ritual, /DREAM JOURNAL/);

  const talk = buildJournalContext({
    access: { ...off, solace: true },
    source: { conversations: [{ id: "c", savedAt: "2026-11-03", turns: [{ role: "user", content: "hello solace" }, { role: "assistant", content: "I am here" }] }] },
  });
  assert.match(talk, /You: hello solace/);
  assert.match(talk, /Solace: I am here/);

  const source = {
    readings: [
      {
        id: "old",
        cardName: "Old Card",
        pulledAt: "2020-01-01",
        notes: "older reflection",
        meaningSnapshot: "Meaning kept",
        spreadJournal: "Spread reflection",
        cardJournals: { "6": "near the future", "1": "the situation" },
      },
    ],
    dreams: [{ id: "recent", dreamedOn: "2026-11-20", title: "Recent dream", body: "new water" }],
    rituals: [],
    conversations: [],
  };
  const before = JSON.stringify(source);
  const balanced = buildJournalContext({
    access: { card: true, dream: true, ritual: true, solace: true },
    source,
    focus: { text: "tell me about Recent dream", cardName: "Old Card" },
    budget: 80000,
  });
  assert.equal(JSON.stringify(source), before);
  assert.match(balanced, /CARD JOURNAL/);
  assert.match(balanced, /DREAM JOURNAL/);
  assert.match(balanced, /Meaning kept with the entry/);
  assert.match(balanced, /Reader notes: older reflection/);
  assert.match(balanced, /Spread reflection: Spread reflection/);
  assert.match(balanced, /Position 1: the situation/);
  assert.match(balanced, /Position 6: near the future/);
  assert.doesNotMatch(balanced, /RITUAL JOURNAL|SOLACE JOURNAL/);
  assert.ok(balanced.length <= 80000);

  const recentOnly = buildJournalContext({
    access: { ...off, dream: true },
    budget: 260,
    source: {
      dreams: [
        { id: "old", dreamedOn: "2010-01-01", title: "Old", body: "A".repeat(120) },
        { id: "new", dreamedOn: "2026-11-01", title: "New", body: "B".repeat(120) },
      ],
    },
  });
  assert.match(recentOnly, /New/);
  assert.match(recentOnly, /Omitted from DREAM JOURNAL: 1 entry/);
  assert.doesNotMatch(recentOnly, /A{20}/);

  const huge = "C".repeat(5000);
  const shared = buildJournalContext({
    access: { ...off, card: true, dream: true },
    budget: 4000,
    source: {
      readings: [{ id: "big", cardName: "Huge", pulledAt: "2026-11-01", notes: huge }],
      dreams: [{ id: "small", dreamedOn: "2026-11-02", title: "Small", body: "a short dream" }],
    },
  });
  assert.match(shared, /a short dream/);
  assert.match(shared, /Omitted from CARD JOURNAL/);
  assert.ok(shared.length <= 4000);
  const enforced = enforceJournalText(`${shared}\n\nSOLACE JOURNAL\nsecret talk`, { ...off, dream: true });
  assert.equal(enforced.includes("secret talk"), false);
  assert.equal(enforced.includes("Huge") || enforced.includes("CARD JOURNAL"), false);
  assert.match(enforced, /a short dream/);
  assert.deepEqual(parseJournalAccess(undefined), off);
  assert.deepEqual(parseJournalAccess(true), { card: true, dream: true, ritual: true, solace: true });
  assert.deepEqual(parseJournalAccess({ dream: true, extra: true }), { ...off, dream: true });
  assert.deepEqual(accessChange(off, true), { next: off, enable: ["card", "dream", "ritual", "solace"] });
  assert.deepEqual(accessChange({ ...off, card: true }, false), { next: off, enable: [] });
  assert.deepEqual(accessChange(off, { card: true, dream: false }), { next: off, enable: ["card"] });
  assert.deepEqual(accessChange({ ...off, card: true, dream: true }, { dream: false }), {
    next: { ...off, card: true },
    enable: [],
  });
  assert.deepEqual(accessChange({ ...off, card: true }, null), { next: { ...off, card: true }, enable: [] });
});

test("spread context stays inside the budget and names anything left out", () => {
  const one = prepareSpreadContext({ title: "Daily", name: "Daily", revision: 2, reason: "morning", cards: [card(1, { readerNote: "I noticed this" })] });
  assert.match(one.detail, /Revision: 2/);
  assert.match(one.detail, /Your note: I noticed this/);
  assert.equal(one.payload.length <= 32000, true);
  assert.equal(one.payload, `Daily\n${one.detail}`);

  const three = prepareSpreadContext({
    title: "Past",
    name: "Past Present Future",
    cards: [card(1), card(2, { angle: 180, reversed: "" }), card(3, { angle: 270, upright: "SIDE TEXT", reversed: "NOT THIS" })],
  });
  assert.match(three.detail, /1\. /);
  assert.match(three.detail, /2\. /);
  assert.match(three.detail, /3\. /);
  assert.match(three.detail, /no separate reversed meaning/);
  assert.match(three.detail, /sideways 270°/);
  assert.match(three.detail, /Meaning: SIDE TEXT/);
  assert.doesNotMatch(three.detail, /Meaning: NOT THIS/);

  const celtic = Array.from({ length: 10 }, (_, index) =>
    card(index + 1, {
      upright: `Thoth meaning ${index} ${"word ".repeat(700)}`,
      reversed: `Shadow ${"dark ".repeat(200)}`,
      readerNote: `reflection ${index + 1}`,
      keywords: "change",
    }),
  );
  const cross = prepareSpreadContext({
    title: "Celtic Cross",
    name: "Celtic Cross",
    description: "A ten card reading",
    reflection: "The whole sitting",
    cards: celtic,
    limit: 32000,
  });
  assert.ok(cross.payload.length <= 32000);
  assert.equal(cross.payload, `Celtic Cross\n${cross.detail}`);
  assert.match(cross.detail, /Spread reflection: The whole sitting/);
  assert.deepEqual(cross.omittedPositions, []);
  for (const item of celtic) assert.match(cross.detail, new RegExp(`Your note: reflection ${item.order}`));

  const custom = Array.from({ length: 30 }, (_, index) => card(index + 1, { readerNote: "note ".repeat(40), upright: "meaning ".repeat(80) }));
  const large = prepareSpreadContext({ title: "Custom", name: "Custom", cards: custom, limit: 1800 });
  assert.ok(large.payload.length <= 1800);
  assert.ok(large.omittedPositions.length > 0);
  assert.match(large.detail, /Not included: positions/);
  for (const item of custom) {
    const present = large.detail.includes(`${item.order}. `) || large.omittedPositions.includes(item.order);
    assert.equal(present, true);
  }

  const linked = prepareSpreadContext({
    title: "Linked",
    name: "Linked",
    limit: 700,
    cards: [card(1, { upright: `${"a".repeat(400)} https://example.com/lesson ${"b".repeat(400)}`, reversed: "other" })],
  });
  assert.ok(linked.payload.length <= 700);
  assert.equal(linked.detail.includes("https://example.com/lesson"), false);
});

test("spread notes merge independent edits and stop a stale note from winning", () => {
  const base = { "1": "shared", "2": "shared two" };
  const journalOnly = reconcileSpreadNotes(base, base, { "1": "shared", "2": "journal wrote this" });
  assert.equal(journalOnly.kind, "write");
  if (journalOnly.kind === "write") assert.equal(journalOnly.notes["2"], "journal wrote this");

  const tableDelete = reconcileSpreadNotes(base, { "1": "shared" }, base);
  assert.equal(tableDelete.kind, "write");
  if (tableDelete.kind === "write") assert.equal(tableDelete.notes["2"], undefined);

  const both = reconcileSpreadNotes(base, { "1": "table changed", "2": "shared two" }, { "1": "journal changed", "2": "journal two" });
  assert.equal(both.kind, "conflict");
  if (both.kind === "conflict") {
    assert.deepEqual(both.conflicts.map((item) => item.order), ["1"]);
    assert.equal(both.notes["2"], "journal two");
  }

  const firstSeen = reconcileSpreadNotes(null, { "1": "table" }, { "1": "journal", "3": "same" });
  assert.equal(firstSeen.kind, "conflict");
  assert.equal(reconcileSpreadNotes(null, { "1": "same" }, { "1": "same" }).kind, "same");

  const memory = new Map<string, string>();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => memory.set(key, value),
        removeItem: (key: string) => memory.delete(key),
      },
    },
  });
  assert.equal(readNoteBase("session"), null);
  writeNoteBase("session", { "4": " kept " });
  assert.deepEqual(readNoteBase("session"), { "4": "kept" });
  assert.deepEqual(noteMap({ "4": "  ", "5": "yes" }), { "5": "yes" });
});

test("journal access stays off until the signed-in account is confirmed", async () => {
  const memory = new Map<string, string>();
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => memory.get(key) ?? null,
        setItem: (key: string, value: string) => memory.set(key, value),
        removeItem: (key: string) => memory.delete(key),
      },
    },
  });
  memory.set("lumen-library-claimed", "account-a");
  memory.set("solace-journal-access", "on");
  const speech = await import("./speech.ts");
  speech.prepareJournalAccount(null);
  assert.equal(speech.journalAccountVerified(), false);
  assert.deepEqual(speech.journalAccess(), off);

  speech.prepareJournalAccount("account-b");
  speech.confirmJournalAccount("account-a");
  assert.equal(speech.journalAccountVerified(), false);
  assert.deepEqual(speech.journalAccess(), off);

  speech.prepareJournalAccount("account-a");
  speech.confirmJournalAccount("account-a");
  assert.equal(speech.journalAccountVerified(), true);
  assert.equal(speech.journalAccess().card, true);

  speech.prepareJournalAccount("account-b");
  speech.confirmJournalAccount("account-b");
  assert.deepEqual(speech.journalAccess(), off);
  const offered = speech.applyAccessWithoutIncrease({ card: true, dream: true, ritual: false, solace: false });
  assert.deepEqual(offered, ["card", "dream"]);
  assert.deepEqual(speech.journalAccess(), off);
  speech.rememberJournalAccess({ card: true });
  assert.equal(speech.journalAccess().card, true);
  assert.equal(speech.journalAccess().dream, false);

  speech.prepareJournalAccount(null);
  assert.deepEqual(speech.journalAccess(), off);
});

test("a timestamped learning link survives a deck zip round trip", async () => {
  const learnUrl = "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLabcdefghi&index=3&t=90#notes";
  const look: ZipLookFile = {
    edge: 0,
    edgeColor: 0,
    edgeSat: 0,
    edgeLight: 26,
    cardThickness: 75,
    cardRadius: 5,
    cardWidth: 55,
    cardLength: 55,
    cardLocked: true,
    cardTemplate: "tarot",
    backX: 0,
    backY: 0,
    backScale: 100,
    backRotate: 0,
    cardBackName: null,
    cardBack: null,
    stockBackName: null,
    stockBack: null,
    stockBackPath: null,
    customSuits: [],
    tableImageName: null,
    tableImage: null,
    tableX: 0,
    tableY: 0,
    tableScale: 100,
    tableRotate: 0,
    tableColor: 0,
    tableSat: 100,
    tableLight: 100,
    tableContrast: 100,
    tableVignette: 18,
    deckScale: 100,
  };
  const zipped = writeDeckZip(
    [
      {
        name: "Tower",
        suit: "major",
        rank: "16",
        keywords: "change",
        upright: "See https://example.com/tower for the lesson.",
        reversed: "",
        sortOrder: 16,
        imageScale: 100,
        imageX: 0,
        imageY: 0,
        imageRadius: 2,
        learnUrl,
        imageName: null,
        image: null,
      },
    ],
    look,
  );
  const cards = await readCardZip(zipped);
  assert.equal(cards[0]?.learnUrl, learnUrl);
  assert.match(cards[0]?.upright ?? "", /https:\/\/example.com\/tower/);
});
