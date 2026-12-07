import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { describe } from "node:test";
import { chromium, type Page } from "playwright";
import { createServer, type ViteDevServer } from "vite";
import {
  applyCut,
  applyDeliver,
  applyDrawSingle,
  applyDrawWaiting,
  applyFlip,
  applyPutBack,
  applyStage,
  bootPhysical,
  physicalState,
  resetPhysicalForTests,
} from "./runtime.ts";
import { verify, type CardId } from "./state.ts";

const memory = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  configurable: true,
  value: {
    getItem: (key: string) => memory.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memory.set(key, value);
    },
    removeItem: (key: string) => {
      memory.delete(key);
    },
    clear: () => memory.clear(),
  },
});

const table = readFileSync(new URL("../../components/reading-table.tsx", import.meta.url), "utf8");
const spread = readFileSync(new URL("../../components/spread-table.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../../styles.css", import.meta.url), "utf8");
const store = readFileSync(new URL("../encounters/store.mjs", import.meta.url), "utf8");
const encounter = readFileSync(new URL("../../components/encounter-deck.tsx", import.meta.url), "utf8");
const mount = readFileSync(new URL("./table-keys-mount.tsx", import.meta.url), "utf8");

function key(owner: string, deckId: number) {
  return `solace-physical-v1:${owner}:${deckId}`;
}

function open(deckId: number, ids: CardId[]) {
  memory.delete(key("keys", deckId));
  resetPhysicalForTests();
  const opened = bootPhysical("keys", deckId, ids);
  assert.ok(opened);
  return opened;
}

describe("keyboard table controls", { concurrency: 1 }, () => {
  test("two cards draw, return, and cut once per revision", () => {
    const opened = open(402, [101, 118]);
    assert.equal(opened.revision, 1);
    assert.equal(opened.operations.length, 1);
    assert.equal(opened.mode, "ready");
    const order = [...opened.drawPile];
    const drawn = applyDrawSingle(0);
    assert.equal(drawn.revision, opened.revision + 1);
    assert.equal(drawn.mode, "single");
    assert.equal(drawn.table.single?.cardId, order[0]);
    assert.equal(drawn.orientations[String(order[0])], 0);
    const returned = applyPutBack();
    assert.equal(returned.revision, drawn.revision + 1);
    assert.equal(returned.mode, "ready");
    assert.deepEqual(returned.drawPile, order);
    const cutOnce = applyCut(returned.drawPile, 0.5);
    assert.notEqual(cutOnce, returned);
    assert.equal(cutOnce.revision, returned.revision + 1);
    assert.deepEqual(cutOnce.drawPile, [...order].reverse());
    assert.equal(cutOnce.operations.at(-1)?.kind, "cut");
    const cutTwice = applyCut(cutOnce.drawPile, 0.5);
    assert.equal(cutTwice.revision, cutOnce.revision + 1);
    assert.deepEqual(cutTwice.drawPile, order);
    assert.equal(cutTwice.operations.at(-1)?.kind, "cut");
    assert.notEqual(cutTwice.operations.at(-1)?.id, cutOnce.operations.at(-1)?.id);
    verify(cutTwice);
  });

  test("a two-card spread commits one revision for stage, flip, and delivery", () => {
    const opened = open(402, [101, 118]);
    const order = [...opened.drawPile];
    applyDrawWaiting();
    applyDrawWaiting();
    const staged = applyStage();
    assert.equal(staged.revision, opened.revision + 3);
    assert.equal(staged.mode, "revealing");
    assert.equal(staged.table["spread:1"]?.face, "down");
    assert.equal(staged.table["spread:1"]?.cardId, order[0]);
    assert.deepEqual(staged.waitingStack, [order[1]]);
    const flipped = applyFlip();
    assert.equal(flipped.revision, staged.revision + 1);
    assert.equal(flipped.table["spread:1"]?.face, "up");
    const dealt = applyDeliver();
    assert.equal(dealt.revision, flipped.revision + 1);
    assert.equal(dealt.mode, "complete");
    assert.equal(dealt.waitingStack.length, 0);
    assert.equal(dealt.table["spread:2"]?.cardId, order[1]);
    assert.equal(dealt.table["spread:2"]?.face, "up");
    const placed = Object.values(dealt.table).map((item) => item.cardId);
    assert.deepEqual([...dealt.drawPile, ...dealt.waitingStack, ...placed].sort((a, b) => a - b), [101, 118]);
    verify(dealt);
    assert.throws(() => applyDeliver(), /First not revealed/);
    assert.equal(physicalState()?.revision, dealt.revision);
  });

  test("one card hides a cut instead of recording one", () => {
    const opened = open(401, [101]);
    assert.equal(opened.revision, 0);
    assert.equal(opened.operations.length, 0);
    const same = applyCut(opened.drawPile, 0.5);
    assert.equal(same, opened);
    assert.equal(physicalState(), opened);
    assert.equal(same.revision, 0);
    assert.deepEqual(same.drawPile, [101]);
  });

  test("the table reuses draw, return, cut, and delivery without naming a face-down card", () => {
    const deck = table.slice(table.indexOf("export function DeckStack"), table.indexOf("export function DrawnFace"));
    const face = table.slice(table.indexOf("export function DrawnFace"), table.indexOf("function splitMeaning"));
    const lay = spread.slice(spread.indexOf("export function SpreadLay"), spread.indexOf("export function SpreadReadingBar"));
    const label = deck.slice(deck.indexOf("aria-label={count >= 2"), deck.indexOf("disabled={busy}"));
    assert.match(label, /Tap the deck to flip the top card\. Drag to cut\./);
    assert.equal(label.split(":")[1]?.includes("Drag to cut"), false);
    assert.equal(table.includes("onTap={draw}"), true);
    assert.equal(table.includes("onCut={cut}"), true);
    assert.equal(table.includes('data-cut-deck="true"'), true);
    assert.match(table, /Cut the deck/);
    assert.match(table, /onClick=\{\(\) => onCut\(0\.5\)\}/);
    assert.match(table, /if \(count < 2 \|\| concealed\) return null/);
    assert.match(face, /data-return-card=""/);
    assert.match(face, /Return this card to the deck/);
    assert.match(face, /if \(event\.detail !== 0\) return/);
    assert.match(deck, /if \(event\.detail !== 0\) return/);
    assert.match(table, /\$\{drawn\.card\.name\}, \$\{facing\}\./);
    assert.equal(face.includes("drawn.card.name"), false);
    assert.match(lay, /data-spread-order=\{slot\.position\.order\}/);
    assert.match(lay, /data-spread-stack=""/);
    assert.match(lay, /Flip first card/);
    assert.match(lay, /if \(event\.detail !== 0\) return;\s*placeNext\(event\.currentTarget\)/);
    assert.match(lay, /applyDeliver\(\)/);
    assert.equal(lay.includes("motionReduced()"), true);
    assert.equal(encounter.includes("DeckCutButton"), false);
    assert.equal(mount.includes("<ReadingTable"), false);
    assert.equal(mount.includes("applyDrawSingle(0)"), true);
    assert.equal(mount.includes("applyCut"), true);
    assert.equal(css.includes(".deck-side:focus-visible"), true);
    assert.equal(css.includes(".card-return:focus-visible"), true);
    assert.equal(css.includes(".spread-key:focus-visible"), true);
    const saveStart = spread.indexOf("async function commitSpreadToJournal");
    const save = spread.slice(saveStart, spread.indexOf("function alignSpread"));
    assert.equal(save.includes("item.cardName"), true);
    assert.equal(save.includes('face === "up"'), false);
    const participant = store.slice(store.indexOf("function participantFrom"), store.indexOf("export async function commitPair"));
    assert.match(participant, /orientation: "upright"/);
  });

  test("a synthetic table exposes keyboard draw, return, cut, flip, and delivery", { timeout: 180000 }, async () => {
    const root = new URL("../../../", import.meta.url).pathname;
    const previewBefore = await portCode(8080);
    let server: ViteDevServer | null = null;
    let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null;
    const errors: string[] = [];
    try {
      server = await createServer({
        root,
        configFile: new URL("../../../vite.config.ts", import.meta.url).pathname,
        server: { host: "127.0.0.1", port: 8099, strictPort: true },
      });
      if (server.config.server.port !== 8099) {
        throw new Error(`refusing to listen on port ${server.config.server.port}`);
      }
      await server.listen();
      const address = server.httpServer?.address();
      const bound = typeof address === "object" && address ? address.port : 0;
      if (bound !== 8099) throw new Error(`isolated vite bound ${bound}, not 8099`);
      browser = await chromium.launch({ headless: true });
      const context = await browser.newContext({ reducedMotion: "reduce" });
      const page = await context.newPage();
      page.on("pageerror", (err) => errors.push(err.message));
      await page.goto("http://127.0.0.1:8099/table-keys.html", { waitUntil: "domcontentloaded", timeout: 60000 });
      await page.waitForFunction(() => /^\d+\|/.test(document.querySelector("[data-physical]")?.textContent ?? ""), null, { timeout: 60000 });
      assert.deepEqual(errors, []);

      const tree = await page.locator("[data-fixture=two]").ariaSnapshot();
      assert.match(tree, /Cut the deck/);
      assert.match(tree, /Drag to cut/);
      assert.equal(/Ash|Birch/.test(tree), false);

      const before = await readPhysical(page);
      await page.locator(".deck-side").focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => (document.querySelector("[data-physical]")?.textContent ?? "").includes("|single|"));
      await page.waitForFunction(() => document.activeElement?.matches("[data-return-card]") === true);
      const drawn = await readPhysical(page);
      assert.equal(drawn.revision, before.revision + 1);
      assert.equal(drawn.mode, "single");

      await page.keyboard.press("Enter");
      await page.waitForFunction(() => (document.querySelector("[data-physical]")?.textContent ?? "").includes("|ready|"));
      await page.waitForFunction(() => document.activeElement?.classList.contains("deck-side") === true);
      const returned = await readPhysical(page);
      assert.equal(returned.revision, drawn.revision + 1);
      assert.equal(returned.pile[0], before.pile[0]);
      assert.deepEqual(returned.pile, before.pile);

      await page.locator("[data-cut-deck]").click();
      await page.waitForFunction((revision) => (document.querySelector("[data-physical]")?.textContent ?? "").startsWith(`${revision}|`), returned.revision + 1);
      const cutOnce = await readPhysical(page);
      assert.equal(cutOnce.revision, returned.revision + 1);
      assert.deepEqual(cutOnce.pile, [...returned.pile].reverse());

      await page.locator("[data-cut-deck]").focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction((revision) => (document.querySelector("[data-physical]")?.textContent ?? "").startsWith(`${revision}|`), cutOnce.revision + 1);
      const cutTwice = await readPhysical(page);
      assert.equal(cutTwice.revision, cutOnce.revision + 1);
      assert.deepEqual(cutTwice.pile, returned.pile);

      await page.locator(".deck-side").dispatchEvent("pointerdown", { pointerId: 1, button: 0, buttons: 1, clientX: 30, clientY: 30 });
      await page.locator(".deck-side").dispatchEvent("pointercancel", { pointerId: 1 });
      await page.waitForTimeout(40);
      const cancelled = await readPhysical(page);
      assert.equal(cancelled.revision, cutTwice.revision);
      assert.deepEqual(cancelled.pile, cutTwice.pile);

      const names: Record<number, string> = { 101: "Ash", 118: "Birch" };
      const first = names[cancelled.pile[0]!]!;
      const second = names[cancelled.pile[1]!]!;
      await page.getByRole("button", { name: "Open the two-card spread" }).click();
      await page.waitForFunction(() => (document.querySelector("[data-physical]")?.textContent ?? "").includes("|down|"));
      const laid = await readPhysical(page);
      assert.equal(laid.face1, "down");
      assert.equal(laid.waiting, 1);
      assert.equal(laid.revision, cancelled.revision + 3);
      const laidTree = await page.locator("[data-fixture=two]").ariaSnapshot();
      assert.match(laidTree, /Flip first card/);
      assert.match(laidTree, /Reveal next card/);
      assert.equal(laidTree.includes(first), false);
      assert.equal(laidTree.includes(second), false);

      await page.getByRole("button", { name: "Flip first card" }).focus();
      await page.keyboard.press("Enter");
      await page.getByRole("button", { name: new RegExp(`^${first},`) }).waitFor();
      const flipped = await readPhysical(page);
      assert.equal(flipped.revision, laid.revision + 1);
      assert.equal(flipped.face1, "up");
      const upTree = await page.locator("[data-fixture=two]").ariaSnapshot();
      assert.match(upTree, new RegExp(first));
      assert.equal(upTree.includes(second), false);

      await page.locator("[data-spread-stack]").focus();
      await page.keyboard.press("Enter");
      await page.waitForFunction(() => document.activeElement?.getAttribute("data-spread-order") === "2");
      const dealt = await readPhysical(page);
      assert.equal(dealt.revision, flipped.revision + 1);
      assert.equal(dealt.waiting, 0);
      assert.equal(dealt.face2, "up");
      const doneTree = await page.locator("[data-fixture=two]").ariaSnapshot();
      assert.match(doneTree, new RegExp(second));
      assert.deepEqual(errors, []);

      await page.getByRole("button", { name: "Show one card" }).click();
      await page.waitForFunction(() => document.querySelector("[data-fixture=one]") != null && (document.querySelector("[data-physical]")?.textContent ?? "").startsWith("0|ready|101|0|"));
      const one = await readPhysical(page);
      assert.equal(one.revision, 0);
      assert.equal(one.ops, 0);
      assert.deepEqual(one.pile, [101]);
      const oneTree = await page.locator("[data-fixture=one]").ariaSnapshot();
      assert.equal(/Cut the deck/.test(oneTree), false);
      assert.equal(/Drag to cut/.test(oneTree), false);
      assert.match(oneTree, /Tap the deck to flip the top card/);
      assert.deepEqual(errors, []);
    } catch (err) {
      const detail = errors.length ? ` Page errors: ${errors.join(" | ")}` : "";
      throw new Error(`${err instanceof Error ? err.stack ?? err.message : String(err)}${detail}`);
    } finally {
      await browser?.close();
      await server?.close();
    }
    assert.equal(await portCode(8099), 0);
    assert.equal(await portCode(8080), previewBefore);
  });
});

async function readPhysical(page: Page) {
  const text = (await page.locator("[data-physical]").innerText()).trim();
  const [revision, mode, pile, ops, face1, face2, waiting] = text.split("|");
  if (revision == null || mode == null || pile == null || ops == null || face1 == null || face2 == null || waiting == null) {
    throw new Error(`physical status: ${text}`);
  }
  return {
    revision: Number(revision),
    mode,
    pile: pile ? pile.split(",").map(Number) : [],
    ops: Number(ops),
    face1,
    face2,
    waiting: Number(waiting),
  };
}

async function portCode(port: number) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1500) });
    return response.status;
  } catch {
    return 0;
  }
}
