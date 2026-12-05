import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { chromium, type Page } from "playwright";
import { cut, drawWaiting, flipFirst, newState, stageFirst, type PhysicalState } from "../physical-deck/state.ts";

const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");

function staged() {
  let state = newState(1, "touch-proof", [11, 22, 33]);
  state = drawWaiting(state, "draw-1");
  state = stageFirst(state, "stage-1", 1);
  return state;
}

function pageHtml(focus: "table" | "chat" | "closed") {
  const dock = focus === "closed" ? "" : `
    <section class="solace-dock solace-dock--anchored" data-focus="${focus}" data-dim="false"
      style="position:fixed;top:60px;left:12px;width:366px;height:680px;z-index:36;display:flex;flex-direction:column">
      <div class="solace-dock__handle">Height</div>
      <div class="solace-dock__thread" style="flex:1">A faded conversation that must not take the table.</div>
      <form class="solace-dock__composer" style="height:64px"><button id="send" type="button" style="width:100%;height:64px">Send</button></form>
    </section>`;
  return `<!doctype html><html><head><style>${css}</style></head><body style="margin:0">
    <button id="card" type="button" style="position:fixed;left:40px;top:180px;width:140px;height:210px;z-index:1">Card</button>
    <button id="cut" type="button" style="position:fixed;left:200px;top:180px;width:120px;height:80px;z-index:1">Cut</button>
    <div id="tile" style="position:fixed;left:40px;top:420px;width:160px;height:80px;z-index:1;background:#ccc">Drag</div>
    ${dock}
    <script>
      window.__cardClicks = 0;
      window.__cutClicks = 0;
      window.__sends = 0;
      window.__drag = 0;
      document.getElementById("card").addEventListener("click", () => { window.__cardClicks += 1; void window.commitFlip(); });
      document.getElementById("cut").addEventListener("click", () => { window.__cutClicks += 1; void window.commitCut(); });
      document.getElementById("send")?.addEventListener("click", () => { window.__sends += 1; });
      const tile = document.getElementById("tile");
      tile.addEventListener("pointerdown", (event) => {
        tile.setPointerCapture(event.pointerId);
        window.__origin = event.clientX;
      });
      tile.addEventListener("pointermove", (event) => {
        if (!tile.hasPointerCapture(event.pointerId)) return;
        const dx = event.clientX - window.__origin;
        tile.style.transform = "translateX(" + dx + "px)";
        window.__drag = dx;
      });
    </script>
  </body></html>`;
}

async function bind(page: Page, flip: { current: PhysicalState }, pile: { current: PhysicalState }, attempts: { flips: number; cuts: number }) {
  await page.exposeFunction("commitFlip", () => {
    attempts.flips += 1;
    try {
      const next = flipFirst(flip.current, `flip-${attempts.flips}`);
      flip.current = next;
      return { ok: true, revision: next.revision, receipts: next.operations.filter((item) => item.kind === "flip_first").length };
    } catch {
      return { ok: false, revision: flip.current.revision, receipts: flip.current.operations.filter((item) => item.kind === "flip_first").length };
    }
  });
  await page.exposeFunction("commitCut", () => {
    attempts.cuts += 1;
    const next = cut(pile.current, `cut-${attempts.cuts}`, 1);
    pile.current = next;
    return { ok: true, receipts: next.operations.filter((item) => item.kind === "cut").length };
  });
}

async function tap(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  assert.ok(box, selector);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

async function settled(check: () => boolean) {
  for (let i = 0; i < 40; i += 1) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(check(), true);
}

test("a real touch on a card under the faded transcript commits one flip and leaves the composer alone", async () => {
  assert.match(css, /\.solace-dock\[data-focus="table"\]\s*\{[^}]*pointer-events:\s*none/);
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const flip = { current: staged() };
    const pile = { current: newState(1, "cut-proof", [11, 22, 33]) };
    const attempts = { flips: 0, cuts: 0 };
    const before = flip.current.revision;
    await bind(page, flip, pile, attempts);
    await page.setContent(pageHtml("table"));
    await tap(page, "#card");
    await settled(() => attempts.flips === 1);
    assert.equal(flip.current.revision, before + 1);
    assert.equal(flip.current.table["spread:1"]?.face, "up");
    assert.equal(flip.current.operations.filter((item) => item.kind === "flip_first").length, 1);
    assert.equal(flip.current.drawPile.includes(22), true);
    await page.waitForTimeout(400);
    await tap(page, "#card");
    await settled(() => attempts.flips === 2);
    assert.equal(flip.current.operations.filter((item) => item.kind === "flip_first").length, 1);
    await tap(page, "#send");
    await page.waitForTimeout(50);
    assert.equal(await page.evaluate(() => (window as unknown as { __sends: number }).__sends), 1);
    assert.equal(attempts.flips, 2);
    const tile = await page.locator("#tile").boundingBox();
    assert.ok(tile);
    const client = await context.newCDPSession(page);
    const startX = tile.x + 20;
    const startY = tile.y + tile.height / 2;
    await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: startX, y: startY, id: 1 }] });
    await client.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: startX + 70, y: startY, id: 1 }] });
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const drag = await page.evaluate(() => (window as unknown as { __drag: number }).__drag);
    assert.ok(drag > 20, `drag delta ${drag}`);
    await tap(page, "#cut");
    await settled(() => attempts.cuts === 1);
    assert.equal(pile.current.operations.filter((item) => item.kind === "cut").length, 1);
    await context.close();

    const closed = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } });
    const plain = await closed.newPage();
    const baseline = { current: staged() };
    const baselinePile = { current: newState(1, "closed-cut", [11, 22, 33]) };
    const baselineAttempts = { flips: 0, cuts: 0 };
    await bind(plain, baseline, baselinePile, baselineAttempts);
    await plain.setContent(pageHtml("closed"));
    await tap(plain, "#card");
    await settled(() => baselineAttempts.flips === 1);
    assert.equal(baseline.current.operations.filter((item) => item.kind === "flip_first").length, 1);
    await closed.close();

    const chatting = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } });
    const chat = await chatting.newPage();
    const blocked = { current: staged() };
    const blockedPile = { current: newState(1, "chat-cut", [11, 22, 33]) };
    const blockedAttempts = { flips: 0, cuts: 0 };
    await bind(chat, blocked, blockedPile, blockedAttempts);
    await chat.setContent(pageHtml("chat"));
    await tap(chat, "#card");
    await chat.waitForTimeout(80);
    assert.equal(blockedAttempts.flips, 0);
    assert.equal(blocked.current.table["spread:1"]?.face, "down");
    await chatting.close();
  } finally {
    await browser.close();
  }
});

test("the decorative composer shell does not block a card, and Send still owns its tap", async () => {
  assert.match(css, /\.solace-dock\.solace-dock--anchored > \.solace-dock__composer \{\s*pointer-events:\s*none/);
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 844 } });
    const page = await context.newPage();
    const flip = { current: staged() };
    const pile = { current: newState(1, "shell", [11, 22, 33]) };
    const attempts = { flips: 0, cuts: 0 };
    await bind(page, flip, pile, attempts);
    await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body style="margin:0">
      <button id="card" type="button" style="position:fixed;left:30px;top:180px;width:220px;height:120px;z-index:1">Card</button>
      <section class="solace-dock solace-dock--anchored" data-focus="table" data-bar="obsidian" data-edge="right"
        style="position:fixed;left:0;top:160px;width:390px;height:160px;z-index:36;display:flex;flex-direction:column">
        <form class="solace-dock__composer" style="height:120px">
          <button id="send" type="button" style="width:64px;height:40px;margin-left:300px">Send</button>
        </form>
      </section>
      <script>
        window.__sends = 0;
        document.getElementById("card").addEventListener("click", () => { window.__cardClicks = (window.__cardClicks || 0) + 1; void window.commitFlip(); });
        document.getElementById("send").addEventListener("click", () => { window.__sends += 1; });
      </script>
    </body></html>`);
    const shell = await page.evaluate(() => {
      const card = document.getElementById("card").getBoundingClientRect();
      const x = card.x + 40;
      const y = card.y + 40;
      const top = document.elementFromPoint(x, y);
      return { x, y, id: top?.id || null };
    });
    assert.equal(shell.id, "card");
    await page.touchscreen.tap(shell.x, shell.y);
    await settled(() => attempts.flips === 1);
    assert.equal(flip.current.operations.filter((item) => item.kind === "flip_first").length, 1);
    await tap(page, "#send");
    assert.equal(await page.evaluate(() => window.__sends), 1);
    assert.equal(attempts.flips, 1);
    await context.close();
  } finally {
    await browser.close();
  }
});
