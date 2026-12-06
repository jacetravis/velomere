/**
 * Opt-in browser fixture for the reference projection hit test.
 *
 * Not part of `npm test`. A clean install without a downloaded browser can
 * still run the default suite, including the real reference and physical-handler
 * checks in reference-reading.test.ts.
 *
 * Run:
 *   npm run test:reference-browser
 *
 * This fixture does not mount the live React component. It loads static HTML
 * (a pointer-events-none overlay and a pointer-events-auto thumb) and calls the
 * real reference handlers through page.exposeFunction. It does not mount
 * SolaceReferenceLayer, QueryClient, the router, listCards, or auth.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  applyDeliver,
  applyDrawWaiting,
  applyFlip,
  applyStage,
  bootPhysical,
  physicalState,
  resetPhysicalForTests,
} from "../physical-deck/runtime.ts";
import { describeReferenceSource, type AcceptedReference } from "./reference-card.ts";
import {
  bindReferenceAccount,
  bindReferenceConversation,
  closeReferenceDetail,
  dismissReference,
  offerReference,
  openReferenceDetail,
  peekReference,
  resetReferenceSurface,
} from "./reference-surface.ts";

const BROWSER = process.env.REFERENCE_BROWSER === "1";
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

function removeWindow() {
  const target = globalThis as typeof globalThis & { window?: unknown; document?: unknown };
  delete target.window;
  delete target.document;
}

function offer(replyKey: string): AcceptedReference & { accountId: string; conversationId: string; replyKey: string } {
  return {
    accountId: "reader-ref-16",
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

describe("reference projection click fixture", { concurrency: 1 }, () => {
  test(
    "a click on the reference projection does not draw, and a click past it still delivers",
    { skip: BROWSER ? false : "opt-in only: npm run test:reference-browser" },
    async () => {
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
      const { chromium } = await import("playwright");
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
    },
  );
});
