import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, test } from "node:test";
import { chromium } from "playwright";
import {
  applyDeliver,
  applyDrawWaiting,
  applyFlip,
  applyStage,
  bootPhysical,
  physicalReading,
  physicalSpread,
  physicalState,
  resetPhysicalForTests,
  setPhysicalReading,
  setPhysicalTransportForTests,
  settlePhysicalForTests,
} from "../physical-deck/runtime.ts";
import type { SpreadSnapshot } from "../physical-deck/spread-record.ts";
import { captureLiveReading, clearFaceUpReading, peekFaceUp, publishFaceUpReading } from "./reading-surface.ts";
import { describeReferenceSource, type AcceptedReference } from "./reference-card.ts";
import {
  bindReferenceAccount,
  bindReferenceConversation,
  clearReference,
  closeReferenceDetail,
  dismissReference,
  offerReference,
  openReferenceDetail,
  peekReference,
  resetReferenceSurface,
} from "./reference-surface.ts";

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

const OWNER = "reader-ref-16";
const DECK = 160;
const PHYSICAL_KEY = `solace-physical-v1:${OWNER}:${DECK}`;
const CONSENT = { terms: true as const, rights: true as const, at: "2026-12-05T12:00:00.000Z" };

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function installWindow() {
  const target = globalThis as typeof globalThis & { window?: unknown; document?: unknown };
  target.window = {
    localStorage: storage,
    addEventListener() {},
    removeEventListener() {},
    setTimeout,
    clearTimeout,
    dispatchEvent() {
      return true;
    },
  };
  target.document = {
    addEventListener() {},
    removeEventListener() {},
    visibilityState: "visible",
  };
}

function removeWindow() {
  const target = globalThis as typeof globalThis & { window?: unknown; document?: unknown };
  delete target.window;
  delete target.document;
}

function spreadSnapshot(): SpreadSnapshot {
  const notes = { "0": "Upright.", "90": "Sideways.", "180": "Reversed.", "270": "Sideways." };
  return {
    id: "std-past-present-future",
    name: "Past, Present, Future",
    description: "Synthetic partial reading.",
    openingQuestion: "What is already in motion?",
    revision: 3,
    positions: [
      { id: "past", order: 1, name: "Past", question: "What came before?", meaningApplication: "Use the card.", x: 0.2, y: 0.5, rotationDeg: 0, zIndex: 1, angleNotes: notes },
      { id: "present", order: 2, name: "Present", question: "What is here?", meaningApplication: "Use the card.", x: 0.5, y: 0.5, rotationDeg: 180, zIndex: 2, angleNotes: notes },
      { id: "future", order: 3, name: "Future", question: "What is forming?", meaningApplication: "Use the card.", x: 0.8, y: 0.5, rotationDeg: 90, zIndex: 3, angleNotes: notes },
    ],
  };
}

function physicalRecord() {
  const state = physicalState();
  assert.ok(state);
  return {
    deckId: state.deckId,
    sessionId: state.sessionId,
    revision: state.revision,
    mode: state.mode,
    drawPile: [...state.drawPile],
    waitingStack: [...state.waitingStack],
    slippedCard: state.slippedCard,
    drawHistory: [...state.drawHistory],
    orientations: { ...state.orientations },
    table: Object.fromEntries(Object.entries(state.table).map(([key, card]) => [key, { ...card }])),
    operationIds: state.operations.map((item) => item.id),
    reading: physicalReading(),
    spread: physicalSpread(),
    disk: storage.getItem(PHYSICAL_KEY),
  };
}

function offer(replyKey: string): AcceptedReference & { accountId: string; conversationId: string; replyKey: string } {
  return {
    accountId: OWNER,
    conversationId: "talk-16",
    replyKey,
    deckId: "72",
    cardId: "7",
    deckName: "Glass Test",
    cardName: "Dawn",
    grounding: "provided",
    sources: [{ kind: "card", role: "provided", deckId: "72", cardId: "7", deckName: "Glass Test", cardName: "Dawn" }],
  };
}

describe("a Solace reference does not draw or change a reading", { concurrency: 1 }, () => {
test("reference handlers do not import a draw, a consent write, or the physical deck", () => {
  const ui = readFileSync(new URL("../../components/solace-reference.tsx", import.meta.url), "utf8");
  assert.equal(ui.includes("openReferenceDetail()"), true);
  assert.equal(ui.includes("closeReferenceDetail()"), true);
  assert.equal(ui.includes("dismissReference()"), true);
  assert.equal(ui.includes("describeReferenceSource"), true);
  assert.equal(ui.includes('className="pointer-events-none fixed z-20'), true);
  assert.equal(ui.includes('className="pointer-events-auto w-[7.5rem]"'), true);
  assert.equal(ui.includes("physical-deck"), false);
  for (const name of ["applyDraw", "applyFlip", "applyDeliver", "applyStage", "publishFaceUpReading", "setPhysicalReading", "addReading", "setCardConsent", "setDeckConsent"]) {
    assert.equal(ui.includes(name), false, name);
  }
});

test("opening, closing, dismissing, and reopening a reference leaves the partial reading persisted", async () => {
  removeWindow();
  resetPhysicalForTests();
  resetReferenceSurface();
  clearFaceUpReading();
  const opened = bootPhysical(OWNER, DECK, [101, 102, 103, 104, 105, 106]);
  assert.ok(opened);
  applyDrawWaiting();
  applyDrawWaiting();
  applyDrawWaiting();
  applyStage();
  const revealed = applyFlip();
  assert.equal(revealed.mode, "revealing");
  assert.equal(revealed.table["spread:1"]?.face, "up");
  assert.equal(revealed.waitingStack.length, 2);
  assert.equal(revealed.drawPile.length, 3);
  const spread = spreadSnapshot();
  setPhysicalReading({ spreadId: spread.id, sessionId: revealed.sessionId }, spread);
  await settlePhysicalForTests();
  const laid = physicalState();
  assert.ok(laid);
  assert.equal(physicalReading()?.sessionId, laid.sessionId);
  assert.equal(physicalSpread()?.revision, 3);
  assert.equal(physicalSpread()?.positions[1]?.rotationDeg, 180);
  assert.equal(physicalSpread()?.positions[2]?.rotationDeg, 90);

  installWindow();
  storage.setItem(`solace-reading-context:${OWNER}`, "on");
  const { useJournal } = await import("../journal/store.ts");
  const { useSpreads } = await import("../spreads/store.ts");
  useSpreads.getState().setActive("std-past-present-future");
  useSpreads.getState().begin();
  const drawn = (name: string, cardId: number, angleNote: string) => ({
    deckId: DECK,
    deckName: "Synthetic partial",
    cardId,
    cardName: name,
    upright: angleNote,
    reversed: "Reversed text stays put.",
    imageUrl: null,
    keywords: name,
    suit: "wands",
    rank: "ace",
  });
  useSpreads.getState().draw("draw-1", drawn("Past", 101, "Already laid."));
  useSpreads.getState().draw("draw-2", drawn("Present", 102, "Still waiting."));
  useSpreads.getState().draw("draw-3", drawn("Future", 103, "Still waiting."));
  useSpreads.getState().stage("stage-1");
  useSpreads.getState().flip("flip-1");
  const session = useSpreads.getState().session;
  assert.ok(session);
  assert.equal(session.status, "revealing");
  assert.equal(session.assignments.filter((item) => item.location === "waiting_stack").length, 2);
  assert.equal(session.assignments.find((item) => item.positionOrder === 1)?.face, "up");
  const journal = useJournal.getState();
  const saved = journal.addReading({
    cardId: 101,
    cardName: "Past",
    suit: "wands",
    rank: "ace",
    orientation: "upright",
    keywords: "past",
    meaningSnapshot: "Already laid.",
    notes: "Partial spread. Do not redraw.",
    question: "What is already in motion?",
    deckId: DECK,
    deckName: "Synthetic partial",
    spreadSessionId: session.id,
    spreadName: session.spread.name,
    consent: CONSENT,
  });
  journal.setDeckOrder([DECK]);
  journal.setActiveDeckId(DECK);
  journal.setDeckConsent(DECK, CONSENT);
  journal.setCardConsent(DECK, "Past", CONSENT);
  await wait(400);

  const faceId = laid.table["spread:1"]?.cardId;
  assert.ok(faceId);
  publishFaceUpReading({
    spread: "Past, Present, Future",
    question: "What is already in motion?",
    readingId: `partial-${laid.sessionId}`,
    faces: [{
      position: "Past",
      cardKey: `${DECK}:${faceId}`,
      deckKey: String(DECK),
      deckName: "Synthetic partial",
      name: "Past",
      orientation: laid.orientations[String(faceId)] === 180 ? "reversed" : "upright",
      revealSequence: 1,
      visible: true,
      committed: true,
    }],
  });
  const projected = captureLiveReading(OWNER, laid.sessionId, "talk-16", 1);
  assert.ok(projected);
  assert.equal(projected.snapshot.revealed.length, 1);
  assert.equal(JSON.stringify(projected).includes("72:7"), false);
  assert.equal(JSON.stringify(projected).includes("Dawn"), false);

  const beforePhysical = physicalRecord();
  const beforeSession = JSON.stringify(useSpreads.getState().session);
  const beforeJournal = JSON.stringify({
    readings: useJournal.getState().readings,
    deckOrder: useJournal.getState().deckOrder,
    activeDeckId: useJournal.getState().activeDeckId,
    deckConsents: useJournal.getState().deckConsents,
    cardConsents: useJournal.getState().cardConsents,
  });
  const beforeDisk = {
    physical: storage.getItem(PHYSICAL_KEY),
    journal: storage.getItem("lumen-journal"),
    spreads: storage.getItem("solace-spreads"),
    readingFlag: storage.getItem(`solace-reading-context:${OWNER}`),
  };
  const beforeFaces = JSON.stringify(peekFaceUp());
  assert.ok(beforeDisk.physical);
  assert.ok(beforeDisk.journal?.includes(saved.id));
  assert.ok(beforeDisk.spreads?.includes(session.id));
  assert.equal(beforePhysical.drawPile.includes(7), false);

  let commits = 0;
  setPhysicalTransportForTests(async (input) => {
    commits += 1;
    return { status: "saved", revision: input.snapshot.revision };
  });

  bindReferenceAccount(OWNER);
  bindReferenceConversation("talk-16");
  assert.equal(offerReference(offer("reply-1")), "shown");
  const shown = describeReferenceSource({
    status: "exact",
    match: { deckId: "72", cardId: "7", deckName: "Glass Test", cardName: "Dawn" },
    learnUrl: null,
  });
  assert.equal(shown.deckId, "72");
  assert.equal(shown.cardId, "7");
  assert.equal(shown.verification, "unverified");
  assert.equal(shown.edition, null);
  assert.equal(shown.page, null);
  assert.match(shown.summary, /Deck 72/);
  assert.match(shown.summary, /card 7/);
  assert.equal(shown.summary.includes("101"), false);
  const ambiguous = describeReferenceSource({
    status: "ambiguous",
    matches: [
      { deckId: "72", cardId: "7", deckName: "Glass Test", cardName: "Dawn" },
      { deckId: "73", cardId: "7", deckName: "Copper Test", cardName: "Dawn" },
    ],
    learnUrl: "https://example.invalid/should-not-attach",
  });
  assert.equal(ambiguous.deckId, null);
  assert.equal(ambiguous.link, null);
  assert.match(ambiguous.summary, /None was chosen/);
  openReferenceDetail();
  assert.equal(peekReference().detail, true);
  closeReferenceDetail();
  assert.equal(peekReference().detail, false);
  assert.equal(peekReference().shown?.cardId, "7");
  openReferenceDetail();
  closeReferenceDetail();
  dismissReference();
  assert.equal(peekReference().shown, null);
  assert.equal(offerReference(offer("reply-1")), "rejected");
  assert.equal(offerReference(offer("reply-2")), "shown");
  openReferenceDetail();
  closeReferenceDetail();
  clearReference();
  await wait(400);

  assert.equal(commits, 0);
  assert.deepEqual(physicalRecord(), beforePhysical);
  assert.equal(JSON.stringify(useSpreads.getState().session), beforeSession);
  assert.equal(JSON.stringify({
    readings: useJournal.getState().readings,
    deckOrder: useJournal.getState().deckOrder,
    activeDeckId: useJournal.getState().activeDeckId,
    deckConsents: useJournal.getState().deckConsents,
    cardConsents: useJournal.getState().cardConsents,
  }), beforeJournal);
  assert.equal(storage.getItem(PHYSICAL_KEY), beforeDisk.physical);
  assert.equal(storage.getItem("lumen-journal"), beforeDisk.journal);
  assert.equal(storage.getItem("solace-spreads"), beforeDisk.spreads);
  assert.equal(storage.getItem(`solace-reading-context:${OWNER}`), beforeDisk.readingFlag);
  assert.equal(JSON.stringify(peekFaceUp()), beforeFaces);
  assert.equal(JSON.stringify(captureLiveReading(OWNER, laid.sessionId, "talk-16", 1)), JSON.stringify(projected));

  const delivered = applyDeliver();
  await settlePhysicalForTests();
  assert.equal(commits > 0, true);
  assert.equal(delivered.sessionId, laid.sessionId);
  assert.equal(delivered.revision, beforePhysical.revision + 1);
  assert.equal(delivered.waitingStack.length, 1);
  assert.equal(delivered.table["spread:2"]?.face, "up");
  assert.equal(delivered.drawPile.join(","), beforePhysical.drawPile.join(","));
  const nextSession = useSpreads.getState().deliver("deliver-1");
  assert.equal(nextSession.version, session.version + 1);
  assert.equal(nextSession.assignments.find((item) => item.positionOrder === 2)?.face, "up");
  assert.equal(nextSession.id, session.id);
  assert.equal(useJournal.getState().readings[0]?.id, saved.id);
  assert.deepEqual(useJournal.getState().cardConsents[`${DECK}:Past`], CONSENT);
  setPhysicalTransportForTests(null);
  removeWindow();
  resetPhysicalForTests();
  resetReferenceSurface();
  clearFaceUpReading();
});

test("a click on the reference projection does not draw, and a click past it still delivers", async () => {
  removeWindow();
  resetPhysicalForTests();
  resetReferenceSurface();
  const opened = bootPhysical("reader-ref-16b", 161, [201, 202, 203, 204]);
  assert.ok(opened);
  applyDrawWaiting();
  applyDrawWaiting();
  applyStage();
  applyFlip();
  const before = physicalRecordOf(161);
  assert.equal(before.waitingStack.length, 1);
  bindReferenceAccount("reader-ref-16b");
  bindReferenceConversation("talk-16b");
  const browser = await chromium.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await page.exposeFunction("referenceOpen", () => {
      openReferenceDetail();
      const label = describeReferenceSource({
        status: "exact",
        match: { deckId: "72", cardId: "7", deckName: "Glass Test", cardName: "Dawn" },
        learnUrl: "https://www.learntarot.com/maj00.htm",
      });
      return { detail: peekReference().detail, summary: label.summary, link: label.link, revision: physicalState()?.revision ?? -1 };
    });
    await page.exposeFunction("referenceClose", () => {
      closeReferenceDetail();
      return { detail: peekReference().detail, shown: peekReference().shown?.cardId ?? "", revision: physicalState()?.revision ?? -1 };
    });
    await page.exposeFunction("referenceDismiss", () => {
      dismissReference();
      return { shown: peekReference().shown?.cardId ?? "", revision: physicalState()?.revision ?? -1 };
    });
    await page.exposeFunction("referenceReoffer", () => offerReference(offer("reply-click")));
    await page.exposeFunction("tableDeliver", () => {
      const next = applyDeliver();
      return { revision: next.revision, waiting: next.waitingStack.length, face: next.table["spread:2"]?.face ?? "" };
    });
    await page.setContent(`<!doctype html><html><body style="margin:0">
      <button id="under" type="button" style="position:fixed;left:240px;top:70px;width:140px;height:230px;z-index:1">Deliver</button>
      <div class="pointer-events-none" style="position:fixed;left:240px;top:70px;width:140px;height:230px;z-index:20;pointer-events:none">
        <div class="pointer-events-auto" style="pointer-events:auto;width:72px;margin-left:auto">
          <button id="ref-open" type="button" style="display:block;width:72px;height:108px">Solace reference, Dawn, deck 72 Glass Test, card 7. Not drawn. Open the card.</button>
          <button id="ref-dismiss" type="button">Dismiss reference</button>
        </div>
      </div>
      <div id="detail" hidden>
        <p id="source"></p>
        <button id="ref-close" type="button">Close</button>
      </div>
      <script>
        window.__under = 0;
        document.getElementById("ref-open").addEventListener("click", async (event) => {
          event.stopPropagation();
          const result = await window.referenceOpen();
          document.getElementById("source").textContent = result.summary + (result.link ? " Recorded link." : "");
          document.getElementById("detail").hidden = false;
        });
        document.getElementById("ref-close").addEventListener("click", async (event) => {
          event.stopPropagation();
          await window.referenceClose();
          document.getElementById("detail").hidden = true;
        });
        document.getElementById("ref-dismiss").addEventListener("click", async (event) => {
          event.stopPropagation();
          await window.referenceDismiss();
        });
        document.getElementById("under").addEventListener("click", async () => {
          await window.tableDeliver();
          window.__under += 1;
        });
      </script>
    </body></html>`);
    assert.equal(offerReference({ ...offer("reply-click"), accountId: "reader-ref-16b", conversationId: "talk-16b" }), "shown");
    const hit = await page.evaluate(() => {
      const open = document.getElementById("ref-open")?.getBoundingClientRect();
      const through = document.elementFromPoint(250, 200);
      const button = document.elementFromPoint((open?.x ?? 0) + 8, (open?.y ?? 0) + 8);
      return { through: through?.id ?? "", button: button?.id ?? "" };
    });
    assert.equal(hit.button, "ref-open");
    assert.equal(hit.through, "under");
    await page.locator("#ref-open").click();
    assert.equal(peekReference().detail, true);
    assert.match(await page.locator("#source").innerText(), /Deck 72/);
    assert.match(await page.locator("#source").innerText(), /card 7/);
    assert.match(await page.locator("#source").innerText(), /Recorded link/);
    assert.equal(await page.locator("#source").innerText().then((text) => text.includes("example.invalid")), false);
    await page.locator("#ref-close").click();
    assert.equal(peekReference().detail, false);
    assert.equal(peekReference().shown?.cardId, "7");
    await page.locator("#ref-open").click();
    await page.locator("#ref-close").click();
    await page.locator("#ref-dismiss").click();
    assert.equal(peekReference().shown, null);
    assert.equal(await page.evaluate(() => (window as unknown as { __under: number }).__under), 0);
    assert.deepEqual(physicalRecordOf(161), before);
    await page.mouse.click(250, 200);
    await page.waitForFunction(() => (window as unknown as { __under: number }).__under === 1);
    const after = physicalState();
    assert.ok(after);
    assert.equal(after.revision, before.revision + 1);
    assert.equal(after.waitingStack.length, 0);
    assert.equal(after.table["spread:2"]?.face, "up");
    assert.equal(after.sessionId, before.sessionId);
    assert.equal(await page.evaluate(() => (window as unknown as { __under: number }).__under), 1);
    await page.close();
  } finally {
    await browser.close();
    removeWindow();
    resetPhysicalForTests();
    resetReferenceSurface();
  }
});
});

function physicalRecordOf(deckId: number) {
  const state = physicalState();
  assert.ok(state);
  assert.equal(state.deckId, deckId);
  return {
    sessionId: state.sessionId,
    revision: state.revision,
    mode: state.mode,
    drawPile: [...state.drawPile],
    waitingStack: [...state.waitingStack],
    table: Object.fromEntries(Object.entries(state.table).map(([key, card]) => [key, { cardId: card.cardId, face: card.face }])),
    orientations: { ...state.orientations },
  };
}
