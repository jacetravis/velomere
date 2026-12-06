/**
 * Ordinary-use consent and AI-off checks. Fixture only: this file does not
 * mount ReadingTable, SolaceSession, or SolaceReferenceLayer, and it does not
 * launch a browser. The mounted gates are read from the components that own
 * them. Provider work is a counter, never a network call.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runConsented } from "../ai/dispatch.ts";
import { dispatchAllowed, beginConsentSession, captureAiOp, onBoundaryHalt, replaceHeld, stageDisable, aiOpCurrent } from "../ai/boundary.ts";
import { fingerprint } from "../physical-deck/state.ts";
import { enforceJournalText } from "./journal-context.ts";
import {
  assignEvidence,
  describeJournalCitation,
  describeReferenceSource,
  evidencePrompt,
  journalEvidenceEntries,
} from "./reference-card.ts";
import { bindReferenceAccount, bindReferenceConversation, clearReference, offerReference, peekReference, resetReferenceSurface } from "./reference-surface.ts";

const CARD_NOTE = "CARD_NOTE_18_KEEP";
const DREAM_BODY = "DREAM_BODY_18_PRIVATE";
const RITUAL_BODY = "RITUAL_BODY_18_PRIVATE";

const memory = new Map<string, string>();
const storage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => {
    memory.set(key, value);
  },
  removeItem: (key: string) => {
    memory.delete(key);
  },
  clear: () => memory.clear(),
};
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
Object.defineProperty(globalThis, "window", {
  configurable: true,
  value: {
    localStorage: storage,
    addEventListener() {},
    removeEventListener() {},
    setTimeout,
    clearTimeout,
    dispatchEvent() {
      return true;
    },
  },
});
Object.defineProperty(globalThis, "document", {
  configurable: true,
  value: {
    addEventListener() {},
    removeEventListener() {},
    visibilityState: "visible",
  },
});

test("ordinary consent and AI off keep disallowed journal text out of the next payload", async () => {
  const order = [8, 1, 8];
  const before = fingerprint(order);
  const { journalAccess, journalAccountVerified, prepareJournalAccount, confirmJournalAccount, rememberJournalAccess } = await import("./speech.ts");
  const { journalForSolace } = await import("./thread.ts");
  const { useJournal } = await import("../journal/store.ts");
  const journal = useJournal.getState();
  const reading = journal.addReading({
    cardId: 7,
    cardName: "Dawn",
    suit: "wands",
    rank: "ace",
    notes: CARD_NOTE,
    deckId: 72,
    deckName: "Glass Test",
  });
  const dream = journal.addDream({ title: "Kept dream", body: DREAM_BODY, dreamedOn: "2026-12-05" });
  const ritual = journal.addRitual({ title: "Kept ritual", body: RITUAL_BODY, heldOn: "2026-12-05" });
  try {
    prepareJournalAccount(null);
    assert.equal(journalAccountVerified(), false);
    assert.equal(journalForSolace().includes(CARD_NOTE), false);
    assert.equal(journalForSolace().includes(DREAM_BODY), false);

    prepareJournalAccount("reader-18");
    confirmJournalAccount("reader-18");
    assert.deepEqual(journalAccess(), { card: false, dream: false, ritual: false, solace: false });
    assert.equal(journalForSolace().includes(CARD_NOTE), false);

    rememberJournalAccess({ card: true });
    const cardOnly = journalForSolace();
    assert.equal(cardOnly.includes(CARD_NOTE), true);
    assert.equal(cardOnly.includes(DREAM_BODY), false);
    assert.equal(cardOnly.includes(RITUAL_BODY), false);
    assert.equal(journalAccess().dream, false);
    assert.equal(journalAccess().ritual, false);
    assert.equal(journalAccess().solace, false);

    const shared = enforceJournalText(cardOnly, journalAccess());
    assert.equal(shared.includes(CARD_NOTE), true);
    assert.equal(shared.includes(DREAM_BODY), false);
    const stale = `${cardOnly}\n\nDREAM JOURNAL\n${DREAM_BODY}\n\nRITUAL JOURNAL\n${RITUAL_BODY}`;
    const filtered = enforceJournalText(stale, { card: true, dream: false, ritual: false, solace: false });
    assert.equal(filtered.includes(CARD_NOTE), true);
    assert.equal(filtered.includes(DREAM_BODY), false);
    assert.equal(filtered.includes(RITUAL_BODY), false);

    const cited = journalEvidenceEntries({
      entries: [
        { category: "card", entryId: reading.id, title: "Dawn", when: "2026-12-05", body: CARD_NOTE },
        { category: "dream", entryId: dream.id, title: "Kept dream", when: "2026-12-05", body: DREAM_BODY },
      ],
      access: journalAccess(),
      guest: false,
      accountVerified: true,
      presentIds: new Set([`card:${reading.id}`]),
    });
    const citation = evidencePrompt(assignEvidence([], cited));
    assert.match(citation, new RegExp(`card journal entry ${reading.id}`));
    assert.equal(citation.includes(CARD_NOTE), false);
    assert.equal(citation.includes(DREAM_BODY), false);
    assert.notEqual(shared.includes(CARD_NOTE), citation.includes(CARD_NOTE));

    const shown = describeJournalCitation({
      source: { category: "card", entryId: reading.id },
      access: journalAccess(),
      guest: false,
      accountVerified: true,
      live: { id: reading.id, title: "Dawn", when: "2026-12-05" },
    });
    assert.equal(shown.status, "exact");
    assert.match(shown.summary, new RegExp(`Card journal entry ${reading.id}`));
    assert.equal(shown.summary.includes(CARD_NOTE), false);
    const hidden = describeJournalCitation({
      source: { category: "dream", entryId: dream.id },
      access: journalAccess(),
      guest: false,
      accountVerified: true,
      live: { id: dream.id, title: "SECRET_DREAM_TITLE", when: "2026-12-05" },
    });
    assert.equal(hidden.status, "unavailable");
    assert.equal(hidden.summary.includes("SECRET_DREAM_TITLE"), false);
    assert.equal(hidden.summary.includes(DREAM_BODY), false);

    journal.deleteReading(reading.id);
    const afterDelete = enforceJournalText(journalForSolace(), journalAccess());
    assert.equal(afterDelete.includes(CARD_NOTE), false);
    assert.equal(afterDelete.includes(DREAM_BODY), false);

    rememberJournalAccess({ card: false });
    assert.equal(journalForSolace().includes(DREAM_BODY), false);
    assert.equal(enforceJournalText(`DREAM JOURNAL\n${DREAM_BODY}`, journalAccess()).includes(DREAM_BODY), false);

    prepareJournalAccount(null);
    assert.equal(journalForSolace().includes(DREAM_BODY), false);
    assert.equal(journalForSolace().includes(RITUAL_BODY), false);
    prepareJournalAccount("reader-18b");
    confirmJournalAccount("reader-18b");
    assert.equal(journalAccess().card, false);
    assert.equal(journalForSolace().includes(DREAM_BODY), false);

    const guestLabel = describeJournalCitation({
      source: { category: "dream", entryId: dream.id },
      access: { card: true, dream: true, ritual: true, solace: true },
      guest: true,
      accountVerified: true,
      live: { id: dream.id, title: "SECRET_DREAM_TITLE", when: "2026-12-05" },
    });
    assert.equal(guestLabel.summary.includes("SECRET_DREAM_TITLE"), false);

    resetReferenceSurface();
    bindReferenceAccount("reader-18");
    bindReferenceConversation("talk-18");
    assert.equal(offerReference({
      accountId: "reader-18",
      conversationId: "talk-18",
      replyKey: "reply-18",
      deckId: "72",
      cardId: "7",
      deckName: "Glass Test",
      cardName: "Dawn",
      grounding: "provided",
      sources: [{ kind: "journal", role: "cited", category: "dream", entryId: dream.id, title: "SECRET_DREAM_TITLE", when: "2026-12-05" }],
    }), "shown");
    bindReferenceAccount("reader-18b");
    assert.equal(peekReference().shown, null);
    bindReferenceAccount("reader-18");
    bindReferenceConversation("talk-18");
    offerReference({
      accountId: "reader-18",
      conversationId: "talk-18",
      replyKey: "reply-18b",
      deckId: "72",
      cardId: "7",
      deckName: "Glass Test",
      cardName: "Dawn",
      grounding: "provided",
      sources: [],
    });
    clearReference();
    assert.equal(peekReference().shown, null);

    const card = describeReferenceSource({
      status: "exact",
      match: { deckId: "72", cardId: "7", deckName: "Glass Test", cardName: "Dawn" },
      learnUrl: null,
    });
    assert.equal(card.deckId, "72");
    assert.equal(card.cardId, "7");
    assert.equal(card.summary.includes(CARD_NOTE), false);

    beginConsentSession("reader-18");
    replaceHeld({
      userId: "reader-18",
      status: "chosen",
      record: {
        userId: "reader-18",
        state: "enabled",
        revision: 2,
        setupVersion: 1,
        setupComplete: true,
        backupChoice: "skipped",
        updatedAt: "2026-12-05T00:00:00.000Z",
      },
      persist: "saved",
      error: "",
      deferred: false,
    });
    assert.equal(dispatchAllowed(false), true);
    const inflight = captureAiOp();
    let halted = false;
    const stop = onBoundaryHalt(() => {
      halted = true;
    });
    let calls = 0;
    const provider = async () => {
      calls += 1;
      return "sent";
    };
    await assert.rejects(() => runConsented(async () => ({ state: "disabled" }), provider), /turned off/);
    assert.equal(calls, 0);
    stageDisable({ state: "disabled", expectedRevision: 2 });
    assert.equal(halted, true);
    assert.equal(dispatchAllowed(false), false);
    assert.equal(aiOpCurrent(inflight), false);
    await assert.rejects(() => runConsented(async () => ({ state: "disabled" }), provider), /turned off/);
    assert.equal(calls, 0);
    stop();

    const session = readFileSync(new URL("../../components/solace-session.tsx", import.meta.url), "utf8");
    const send = session.slice(session.indexOf("const send = async"), session.indexOf("const replaceFrom"));
    assert.ok(send.indexOf("aiDispatchAllowed()") < send.indexOf("askSolaceSafe"));
    assert.match(session, /showLauncher = Boolean\(seated && user && ready && ai && !setup && !onSolace\)/);
    assert.match(session, /onAiStopped\(\(\) => \{[\s\S]*runtime\.invalidate\(\)/);
    const shell = readFileSync(new URL("../../components/app-shell.tsx", import.meta.url), "utf8");
    assert.match(shell, /ai \? NAV : NAV\.filter\(\(item\) => item\.to !== "\/solace"\)/);
    const setup = readFileSync(new URL("../../components/setup-flow.tsx", import.meta.url), "utf8");
    // Official setup has no guest session. The explicit off and on choices stay.
    assert.equal(setup.includes("isSandboxGuest"), false);
    assert.match(setup, /Keep AI off/);
    assert.match(setup, /Use AI features/);
    const reference = readFileSync(new URL("../../components/solace-reference.tsx", import.meta.url), "utf8");
    assert.match(reference, /if \(!ai \|\| !referenceCardsEnabled\(accountId\) \|\| !resonanceLookupEnabled\(accountId\)\) clearReference\(\)/);
    const table = readFileSync(new URL("../../components/reading-table.tsx", import.meta.url), "utf8");
    assert.equal(table.includes("askSolace"), false);
    assert.match(table, /clearFaceUpReading\(\);\s*clearReference\(\)/);
    const home = readFileSync(new URL("../../routes/index.tsx", import.meta.url), "utf8");
    assert.match(home, /<ReadingTable \/>/);
    const sync = readFileSync(new URL("../journal/sync.tsx", import.meta.url), "utf8");
    const syncBody = sync.slice(sync.indexOf("export function LibrarySync"));
    const prepared = syncBody.indexOf("prepareJournalAccount(userId)");
    const blanked = syncBody.indexOf("applyLibrary(blank)");
    const confirmed = syncBody.indexOf("confirmJournalAccount(userId)");
    assert.ok(prepared > 0 && prepared < blanked && blanked < confirmed);
    const server = readFileSync(new URL("./server.ts", import.meta.url), "utf8");
    const ask = server.slice(server.indexOf("export const askSolace"));
    assert.ok(ask.indexOf("requireAiEnabled") < ask.indexOf("accountJournal"));
    assert.ok(ask.indexOf("requireAiEnabled") < ask.indexOf("chat/completions"));
    assert.match(server, /return enforceJournalText\(offered, parseJournalAccess\(stored\)\)/);
    assert.equal(fingerprint(order), before);
  } finally {
    useJournal.getState().deleteReading(reading.id);
    useJournal.getState().deleteDream(dream.id);
    useJournal.getState().deleteRitual(ritual.id);
    prepareJournalAccount(null);
    resetReferenceSurface();
    beginConsentSession(null);
    await new Promise((resolve) => setTimeout(resolve, 400));
    delete (globalThis as { window?: unknown }).window;
    delete (globalThis as { document?: unknown }).document;
  }
});
