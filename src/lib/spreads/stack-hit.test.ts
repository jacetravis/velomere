import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

const table = readFileSync(new URL("../../components/reading-table.tsx", import.meta.url), "utf8");
const spread = readFileSync(new URL("../../components/spread-table.tsx", import.meta.url), "utf8");

test("a laid spread keeps the deck slot from taking the waiting stack's touches", () => {
  const slot = table.slice(table.indexOf("export function DeckRest"), table.indexOf("export function ReadingTable"));
  assert.match(slot, /laid && "pointer-events-none"/);
  assert.match(slot, /inert=\{laid \|\| undefined\}/);
  assert.match(slot, /data-deck-rest=\{laid \? "quiet" : "live"\}/);
  assert.equal(table.includes("<DeckRest laid={spreadLaid}>"), true);
  assert.equal(spread.includes("z-[46]"), false);
  assert.equal(spread.includes("absolute top-2 right-2"), false);
  assert.match(table, /<TableDrawer/);
  assert.match(spread, /className={`spread-key absolute z-40 /);
});

const APP = "http://127.0.0.1:8080";
const GRID = [0.18, 0.5, 0.82];
const VIEWPORTS = [
  { name: "portrait", width: 390, height: 844 },
  { name: "landscape", width: 844, height: 390 },
  { name: "narrow", width: 360, height: 740 },
];

type HitPoint = { x: number; y: number; ok: boolean; names: string[] };
type HitReport = {
  points: HitPoint[];
  quiet: HitPoint[];
  rest: { w: number; h: number; events: string; inert: boolean } | null;
  slab: { w: number; h: number } | null;
  remaining: number;
};

function describeMiss(points: HitPoint[]) {
  return points.filter((point) => !point.ok).map((point) => `${point.x},${point.y} -> ${point.names.join(" > ")}`).join("\n");
}

function fixtureHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Stack hit</title>
  <style>html, body { margin: 0; background: #111; }</style>
  <script type="module">
    import RefreshRuntime from "/@react-refresh";
    RefreshRuntime.injectIntoGlobalHook(window);
    window.$RefreshReg$ = () => {};
    window.$RefreshSig$ = () => (type) => type;
    window.__vite_plugin_react_preamble_installed__ = true;
  </script>
</head>
<body>
  <div id="root"></div>
  <script type="module" src="/src/lib/spreads/stack-hit-mount.tsx"></script>
</body>
</html>`;
}

function readHits(page: Page) {
  return page.evaluate(() => {
    const label = (el: Element) => {
      if (el.hasAttribute("data-spread-stack")) return "stack";
      if (el.hasAttribute("data-stack-face")) return "stack-face";
      if (el.hasAttribute("data-deck-rest")) return `deck-rest:${el.getAttribute("data-deck-rest")}`;
      if (el.hasAttribute("data-spread-order")) return `card:${el.getAttribute("data-spread-order")}`;
      if (el.classList.contains("spread-face-label")) return "label";
      const cls = typeof el.className === "string" ? el.className : "";
      return `${el.tagName.toLowerCase()}${cls ? `.${cls.split(/\s+/).slice(0, 3).join(".")}` : ""}`;
    };
    const sample = (x: number, y: number, owns: (top: Element | null) => boolean) => {
      const list = document.elementsFromPoint(x, y);
      const top = list[0] ?? null;
      return {
        x: Math.round(x),
        y: Math.round(y),
        ok: owns(top),
        names: list.slice(0, 8).map(label),
      };
    };
    const face = document.querySelector("[data-stack-face]");
    const rest = document.querySelector("[data-deck-rest]");
    const slab = document.querySelector("[data-slab]");
    const faceBox = face?.getBoundingClientRect();
    const restBox = rest?.getBoundingClientRect();
    const slabBox = slab?.getBoundingClientRect();
    const visible = faceBox && slabBox
      ? {
          left: Math.max(faceBox.left, slabBox.left),
          right: Math.min(faceBox.right, slabBox.right),
          top: Math.max(faceBox.top, slabBox.top),
          bottom: Math.min(faceBox.bottom, slabBox.bottom),
        }
      : null;
    const points = !visible || visible.right - visible.left < 8 || visible.bottom - visible.top < 8
      ? [sample(faceBox?.left ?? 0, faceBox?.top ?? 0, () => false)]
      : [
          [(visible.left + visible.right) / 2, (visible.top + visible.bottom) / 2],
          [visible.left + 3, visible.top + 3],
          [visible.right - 3, visible.top + 3],
          [visible.left + 3, visible.bottom - 3],
          [visible.right - 3, visible.bottom - 3],
        ].map(([x, y]) => sample(x!, y!, (top) => !!top?.closest("[data-spread-stack]")));
    const quiet = !restBox
      ? []
      : [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => sample(
          restBox.left + ((col + 0.5) / 3) * restBox.width,
          restBox.top + ((row + 0.5) / 3) * restBox.height,
          (top) => !top?.closest("[data-deck-rest]"),
        )));
    const node = document.querySelector("[data-spread-stack]");
    return {
      points,
      quiet,
      rest: rest && restBox
        ? { w: restBox.width, h: restBox.height, events: getComputedStyle(rest).pointerEvents, inert: (rest as HTMLElement).inert }
        : null,
      slab: slabBox ? { w: slabBox.width, h: slabBox.height } : null,
      remaining: Number(node?.getAttribute("data-remaining") ?? "0"),
    };
  });
}

function assertClear(report: HitReport, where: string) {
  assert.ok(report.rest && report.slab, `${where} did not mount the table`);
  assert.equal(report.rest.events, "none", where);
  assert.equal(report.rest.inert, true, where);
  assert.ok(report.rest.h > 80, `${where} deck slot lost its padding (${report.rest.h}px)`);
  assert.ok(
    report.rest.h < report.slab.h * 0.55,
    `${where} deck slot covers the table (${report.rest.h}px of ${report.slab.h}px)`,
  );
  assert.equal(describeMiss(report.points), "", `${where} waiting stack\n${describeMiss(report.points)}`);
  assert.equal(describeMiss(report.quiet), "", `${where} empty deck slot\n${describeMiss(report.quiet)}`);
}

async function dragStack(page: Page, fx: number, fy: number) {
  const face = await page.locator("[data-stack-face]").boundingBox();
  const slab = await page.locator("[data-slab]").boundingBox();
  assert.ok(face && slab, "The waiting stack is not on the table.");
  const fromX = face.x + face.width / 2;
  const fromY = face.y + face.height / 2;
  const toX = slab.x + slab.width * fx;
  const toY = slab.y + slab.height * fy;
  await page.mouse.move(fromX, fromY);
  await page.mouse.down();
  if (Math.hypot(toX - fromX, toY - fromY) < 24) await page.mouse.move(fromX + 28, fromY, { steps: 3 });
  await page.mouse.move(toX, toY, { steps: 6 });
  await page.mouse.up();
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
}

async function cancelPress(page: Page) {
  const before = Number(await page.locator("[data-spread-stack]").getAttribute("data-remaining"));
  const face = await page.locator("[data-stack-face]").boundingBox();
  assert.ok(face);
  const x = face.x + face.width / 2;
  const y = face.y + face.height / 2;
  await page.evaluate(() => {
    const host = window as unknown as { __pid: number | null };
    host.__pid = null;
    document.addEventListener("pointerdown", (event) => {
      (window as unknown as { __pid: number }).__pid = event.pointerId;
    }, { capture: true, once: true });
  });
  await page.mouse.move(x, y);
  await page.mouse.down();
  const cancelled = await page.evaluate(() => {
    const host = window as unknown as { __pid: number | null };
    const node = document.querySelector("[data-spread-stack]");
    if (!node || host.__pid == null) return false;
    node.dispatchEvent(new PointerEvent("pointercancel", {
      bubbles: true,
      cancelable: true,
      pointerId: host.__pid,
      clientX: 0,
      clientY: 0,
    }));
    return true;
  });
  assert.equal(cancelled, true, "The press never reached the waiting stack.");
  await page.mouse.up();
  await page.waitForTimeout(40);
  assert.equal(Number(await page.locator("[data-spread-stack]").getAttribute("data-remaining")), before);
}

async function deliverAll(page: Page, cards: number, touchFirst: boolean) {
  let touch = touchFirst;
  for (let guard = 0; guard < cards + 2; guard += 1) {
    const stack = page.locator("[data-spread-stack]");
    if ((await stack.count()) === 0) break;
    const before = Number(await stack.getAttribute("data-remaining"));
    const face = await page.locator("[data-stack-face]").boundingBox();
    assert.ok(face, "The waiting stack disappeared before the last card.");
    const x = face.x + face.width / 2;
    const y = face.y + face.height / 2;
    const hit = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest("[data-spread-stack]"), { x, y });
    assert.equal(hit, true, "A delivery tap was not on the waiting stack.");
    if (touch) {
      await page.touchscreen.tap(x, y);
      touch = false;
    } else {
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.up();
    }
    await page.waitForFunction((prev) => {
      const node = document.querySelector("[data-spread-stack]");
      if (!node) return prev === 1;
      return Number(node.getAttribute("data-remaining")) === prev - 1;
    }, before, { timeout: 3000 });
    await page.waitForTimeout(320);
  }
  assert.equal(await page.locator("[data-spread-stack]").count(), 0);
  assert.equal(await page.locator("[data-slab]").getAttribute("data-reading"), "complete");
  assert.equal(await page.locator("[data-spread-order]").count(), cards);
}

test("the waiting stack stays tappable across the table", { timeout: 600000 }, async () => {
  let browser: Browser | null = null;
  const errors: string[] = [];
  try {
    browser = await chromium.launch();
    let first = true;
    for (const viewport of VIEWPORTS) {
      let context: BrowserContext | null = null;
      try {
        context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          isMobile: true,
          hasTouch: true,
          reducedMotion: "reduce",
        });
        const page = await context.newPage();
        page.on("pageerror", (err) => errors.push(`${viewport.name}: ${err.message}`));
        await page.route(`${APP}/__stack-hit.html`, (route) => route.fulfill({
          status: 200,
          contentType: "text/html; charset=utf-8",
          body: fixtureHtml(),
        }));
        await page.goto(`${APP}/__stack-hit.html`, { waitUntil: "domcontentloaded", timeout: 60000 });
        await page.waitForFunction(() => (window as unknown as { __hitSpreads?: unknown[] }).__hitSpreads?.length, null, { timeout: 60000 });
        const spreads = await page.evaluate(() => (window as unknown as { __hitSpreads: { id: string; name: string; cards: number }[] }).__hitSpreads);
        const laid = spreads.filter((item) => item.cards > 1);
        assert.equal(spreads.some((item) => item.id === "std-one-card" && item.cards === 1), true);
        assert.equal(laid.length, spreads.length - 1);
        assert.ok(laid.length >= 10);
        for (const item of laid) {
          for (const guides of [false, true]) {
            const where = `${viewport.name} ${item.name} overlay ${guides ? "on" : "off"}`;
            await page.evaluate(({ id, guides: on }) => (window as unknown as { __openCase: (id: string, guides: boolean) => Promise<void> }).__openCase(id, on), {
              id: item.id,
              guides,
            });
            await page.waitForFunction(({ id, guides: on }) => {
              const slab = document.querySelector("[data-slab]");
              const face = document.querySelector("[data-stack-face]");
              if (!slab || !face) return false;
              const box = face.getBoundingClientRect();
              return slab.getAttribute("data-spread") === id
                && slab.getAttribute("data-guides") === (on ? "on" : "off")
                && box.width > 20
                && box.height > 20;
            }, { id: item.id, guides }, { timeout: 15000 });
            assert.equal(await page.locator(".spread-face-label").count() > 0, guides, where);
            const before = Number(await page.locator("[data-spread-stack]").getAttribute("data-remaining"));
            assert.equal(before, item.cards - 1, where);
            assertClear(await readHits(page), where);
            if (first) await cancelPress(page);
            const places = new Set<string>();
            places.add(await page.locator("[data-spread-stack]").evaluate((el) => `${(el as HTMLElement).style.left}|${(el as HTMLElement).style.top}`));
            for (const fy of GRID) {
              for (const fx of GRID) {
                await dragStack(page, fx, fy);
                const report = await readHits(page);
                assert.equal(report.remaining, before, `${where} drag delivered a card`);
                assertClear(report, `${where} at ${fx},${fy}`);
                places.add(await page.locator("[data-spread-stack]").evaluate((el) => `${(el as HTMLElement).style.left}|${(el as HTMLElement).style.top}`));
              }
            }
            assert.ok(places.size >= 4, `${where} did not move the stack (${[...places].join(" ; ")})`);
            await deliverAll(page, item.cards, first);
            first = false;
            assert.deepEqual(errors, []);
          }
        }
      } finally {
        await context?.close();
      }
    }
  } finally {
    await browser?.close();
  }
});
