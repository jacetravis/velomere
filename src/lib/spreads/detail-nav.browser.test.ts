import assert from "node:assert/strict";
import test from "node:test";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";

const APP = "http://127.0.0.1:8080";

function fixtureHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Card detail</title>
  <style>html, body { margin: 0; background: #14110e; }</style>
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
  <script type="module" src="/src/lib/spreads/detail-nav-mount.tsx"></script>
</body>
</html>`;
}

type ReadingState = {
  version: number | null;
  status: string | null;
  next: number | null;
  notes: Record<string, string>;
  cards: { order: number; face: string; location: string; angle: number; name: string }[];
};

async function boot(page: Page) {
  await page.route(`${APP}/__detail-nav.html`, (route) => route.fulfill({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: fixtureHtml(),
  }));
  await page.goto(`${APP}/__detail-nav.html`, { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForFunction(() => (window as unknown as { __detailReady?: boolean }).__detailReady === true, null, { timeout: 60000 });
}

async function openDetail(page: Page, revealed: number, order: number) {
  await page.evaluate(({ revealed, order }) => {
    (window as unknown as { __openDetail: (input: { revealed: number; order: number }) => void }).__openDetail({ revealed, order });
  }, { revealed, order });
  await page.waitForFunction((expected) => document.querySelector("[data-spread-detail-card]")?.getAttribute("data-spread-detail-card") === String(expected), order, { timeout: 10000 });
}

async function reading(page: Page) {
  return page.evaluate(() => (window as unknown as { __detailState: () => ReadingState }).__detailState());
}

async function orderOf(page: Page) {
  return Number(await page.locator("[data-spread-detail-card]").getAttribute("data-spread-detail-card"));
}

async function textPoint(page: Page) {
  const point = await page.evaluate(() => {
    const scroller = document.querySelector("[data-spread-detail-scroll]");
    if (!scroller) return null;
    const box = scroller.getBoundingClientRect();
    for (let y = box.bottom - 28; y > box.top + 20; y -= 10) {
      const x = box.left + box.width / 2;
      const el = document.elementFromPoint(x, y);
      if (!el?.closest("[data-spread-detail-card]")) continue;
      if (el.closest("textarea, input, button, a, [data-spread-detail-art]")) continue;
      return { x, y };
    }
    return null;
  });
  assert.ok(point, "No quiet point in the open card.");
  return point;
}

async function swipe(page: Page, dx: number, dy: number) {
  const point = await textPoint(page);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + dx, point.y + dy, { steps: 8 });
  await page.mouse.up();
}

async function touchSwipe(page: Page, dx: number, dy: number) {
  const point = await textPoint(page);
  const client = await page.context().newCDPSession(page);
  const start = { x: point.x, y: point.y, id: 1 };
  await client.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [start] });
  await client.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: point.x + dx / 2, y: point.y + dy / 2, id: 1 }],
  });
  await client.send("Input.dispatchTouchEvent", {
    type: "touchMove",
    touchPoints: [{ x: point.x + dx, y: point.y + dy, id: 1 }],
  });
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await client.detach();
}

test("revealed cards can be reviewed in pull order without moving the reading", { timeout: 180000 }, async () => {
  let browser: Browser | null = null;
  const errors: string[] = [];
  try {
    browser = await chromium.launch();
    const portrait = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const landscape = await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true });
    const desktop = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const reduced = await browser.newContext({ viewport: { width: 1280, height: 800 }, reducedMotion: "reduce" });
    try {
      await checkPortrait(portrait, errors);
      await checkLandscape(landscape, errors);
      await checkDesktop(desktop, errors);
      await checkReduced(reduced, errors);
    } finally {
      await portrait.close();
      await landscape.close();
      await desktop.close();
      await reduced.close();
    }
  } finally {
    await browser?.close();
  }
  assert.deepEqual(errors, []);
});

async function watch(context: BrowserContext, errors: string[], label: string) {
  const page = await context.newPage();
  page.on("pageerror", (err) => errors.push(`${label}: ${err.message}`));
  await boot(page);
  return page;
}

async function checkPortrait(context: BrowserContext, errors: string[]) {
  const page = await watch(context, errors, "portrait");
  for (const order of [1, 4, 7]) {
    await openDetail(page, 7, order);
    assert.equal(await page.locator("[data-spread-detail-place]").innerText(), `${order} of 7`);
    assert.equal(await page.locator("[data-spread-detail-card-name]").innerText(), `Oak Face ${order}`);
    assert.equal(await page.locator("[data-spread-detail-card]").getAttribute("data-spread-detail-motion"), "open");
    assert.equal(await page.locator("[data-spread-detail-current] img").getAttribute("alt"), `Oak Face ${order}`);
  }
  const before = await reading(page);
  await openDetail(page, 7, 1);
  for (let order = 1; order < 7; order += 1) {
    assert.equal(await orderOf(page), order);
    await swipe(page, -180, 0);
    await page.waitForFunction((expected) => document.querySelector("[data-spread-detail-card]")?.getAttribute("data-spread-detail-card") === String(expected), order + 1);
  }
  assert.equal(await orderOf(page), 7);
  assert.equal(await page.locator("[data-spread-detail-place]").innerText(), "7 of 7");
  assert.equal(await page.getByRole("button", { name: "Next card" }).isDisabled(), true);
  await swipe(page, -220, 4);
  assert.equal(await orderOf(page), 7);
  await swipe(page, 180, 0);
  await page.waitForFunction(() => document.querySelector("[data-spread-detail-card]")?.getAttribute("data-spread-detail-card") === "6");
  assert.equal(await page.locator("[data-spread-detail-group]").innerText(), "The future");
  await openDetail(page, 7, 2);
  assert.equal(await page.locator("[data-spread-detail-angle]").innerText(), "180°");
  assert.equal(await page.locator("[data-spread-detail-group]").innerText(), "The present");
  assert.equal(await page.locator("[data-spread-detail-side='prev']").innerText(), "1 · The present, with 2");
  assert.equal(await page.locator("[data-spread-detail-side='next']").innerText(), "3 · The past, with 4");
  const artBox = await page.locator("[data-spread-detail-current]").boundingBox();
  const prevArrow = await page.getByRole("button", { name: "Previous card" }).boundingBox();
  const nextArrow = await page.getByRole("button", { name: "Next card" }).boundingBox();
  assert.ok(artBox && prevArrow && nextArrow);
  assert.ok(prevArrow.x + prevArrow.width / 2 < artBox.x + 4);
  assert.ok(nextArrow.x + nextArrow.width / 2 > artBox.x + artBox.width - 4);
  assert.ok(prevArrow.y < artBox.y + artBox.height && prevArrow.y + prevArrow.height > artBox.y);
  assert.equal(await page.locator("[data-spread-detail-thumb='prev'] img").count(), 1);
  assert.equal(await page.locator("[data-spread-detail-thumb='next'] img").count(), 1);
  await swipe(page, -160, 0);
  await page.waitForFunction(() => document.querySelector("[data-spread-detail-angle]")?.textContent === "0°");
  assert.equal(await page.locator("[data-spread-detail-group]").innerText(), "The past");

  await openDetail(page, 7, 1);
  const point = await textPoint(page);
  const scrolled = await page.locator("[data-spread-detail-scroll]").evaluate((node) => node.scrollTop);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x, point.y + 70, { steps: 6 });
  await page.mouse.move(point.x - 150, point.y + 90, { steps: 6 });
  await page.mouse.up();
  assert.equal(await orderOf(page), 1);
  const down = await page.locator("[data-spread-detail-scroll]").evaluate((node) => node.scrollTop);
  assert.ok(down > scrolled + 24, `vertical swipe did not scroll (${scrolled} -> ${down})`);
  await swipe(page, -170, 0);
  await page.waitForFunction(() => document.querySelector("[data-spread-detail-card]")?.getAttribute("data-spread-detail-card") === "2");
  assert.equal(await page.locator("[data-spread-detail-scroll]").evaluate((node) => node.scrollTop), 0);

  await openDetail(page, 7, 1);
  const art = await page.locator("[data-spread-detail-art]").boundingBox();
  assert.ok(art);
  await page.mouse.move(art.x + art.width / 2, art.y + art.height / 2);
  await page.mouse.down();
  await page.mouse.move(art.x + art.width / 2 - 90, art.y + art.height / 2, { steps: 6 });
  await page.waitForTimeout(420);
  assert.equal(await page.locator("[data-art-zoom]").count(), 0);
  await page.mouse.up();
  await page.waitForFunction(() => document.querySelector("[data-spread-detail-card]")?.getAttribute("data-spread-detail-card") === "2");

  const zoomArt = await page.locator("[data-spread-detail-art]").boundingBox();
  assert.ok(zoomArt);
  await page.mouse.move(zoomArt.x + zoomArt.width / 2, zoomArt.y + zoomArt.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(420);
  await page.mouse.up();
  await page.waitForSelector("[data-art-zoom]");
  await page.keyboard.press("ArrowRight");
  assert.equal(await orderOf(page), 2);
  await page.locator("[data-art-zoom]").getByRole("button", { name: "Close" }).click();
  await page.waitForSelector("[data-art-zoom]", { state: "detached" });

  await openDetail(page, 7, 1);
  await touchSwipe(page, -160, 0);
  await page.waitForFunction(() => document.querySelector("[data-spread-detail-card]")?.getAttribute("data-spread-detail-card") === "2", null, { timeout: 5000 });

  await openDetail(page, 3, 3);
  assert.equal(await page.locator("[data-spread-detail-place]").innerText(), "3 of 3");
  assert.equal(await page.getByRole("button", { name: "Next card" }).isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "Previous card" }).isDisabled(), false);
  await swipe(page, -200, 0);
  assert.equal(await orderOf(page), 3);
  assert.equal(await page.locator("body").innerText().then((text) => text.includes("Oak Face 4")), false);
  assert.equal((await reading(page)).cards.filter((item) => item.face === "up").map((item) => item.order).join(","), "1,2,3");

  await openDetail(page, 7, 1);
  const kept = await reading(page);
  await page.locator("#spread-card-note-1").fill("kept with the first card");
  await page.keyboard.press("ArrowRight");
  assert.equal(await orderOf(page), 1);
  await page.getByRole("button", { name: "Next card" }).click();
  await page.waitForFunction(() => document.querySelector("[data-spread-detail-card]")?.getAttribute("data-spread-detail-card") === "2");
  assert.equal(await page.locator("#spread-card-note-2").inputValue(), "");
  await page.getByRole("button", { name: "Previous card" }).click();
  await page.waitForFunction(() => document.querySelector("#spread-card-note-1"));
  assert.equal(await page.locator("#spread-card-note-1").inputValue(), "kept with the first card");
  await page.getByRole("button", { name: "Close" }).click();
  await page.waitForSelector("[data-spread-detail-card]", { state: "detached" });
  await page.evaluate((order) => {
    (window as unknown as { __showDetail: (order: number) => void }).__showDetail(order);
  }, 1);
  await page.waitForSelector("#spread-card-note-1");
  assert.equal(await page.locator("#spread-card-note-1").inputValue(), "kept with the first card");
  const after = await reading(page);
  assert.equal(after.version, kept.version);
  assert.equal(after.status, kept.status);
  assert.equal(after.next, kept.next);
  assert.deepEqual(after.cards, kept.cards);
  assert.equal(after.notes["1"], "kept with the first card");
  await page.close();
}

async function checkLandscape(context: BrowserContext, errors: string[]) {
  const page = await watch(context, errors, "landscape");
  await openDetail(page, 7, 4);
  await swipe(page, -150, 0);
  await page.waitForFunction(() => document.querySelector("[data-spread-detail-card]")?.getAttribute("data-spread-detail-card") === "5");
  await swipe(page, 150, 0);
  await page.waitForFunction(() => document.querySelector("[data-spread-detail-card]")?.getAttribute("data-spread-detail-card") === "4");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1);
  assert.equal(overflow, true);
  await page.close();
}

async function checkDesktop(context: BrowserContext, errors: string[]) {
  const page = await watch(context, errors, "desktop");
  await openDetail(page, 7, 1);
  assert.equal(await page.getByRole("button", { name: "Previous card" }).isDisabled(), true);
  await page.keyboard.press("ArrowLeft");
  assert.equal(await orderOf(page), 1);
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.querySelector("[data-spread-detail-card]")?.getAttribute("data-spread-detail-card") === "2");
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.querySelector("[data-spread-detail-card]")?.getAttribute("data-spread-detail-card") === "3");
  assert.equal(await page.locator("[data-spread-detail-card]").getAttribute("data-spread-detail-motion"), "next");
  await page.keyboard.press("ArrowLeft");
  await page.waitForFunction(() => document.querySelector("[data-spread-detail-card]")?.getAttribute("data-spread-detail-motion") === "prev");
  assert.equal(await orderOf(page), 2);
  await page.close();
}

async function checkReduced(context: BrowserContext, errors: string[]) {
  const page = await watch(context, errors, "reduced");
  await openDetail(page, 7, 1);
  await page.keyboard.press("ArrowRight");
  await page.waitForFunction(() => document.querySelector("[data-spread-detail-card]")?.getAttribute("data-spread-detail-card") === "2");
  assert.equal(await page.locator("[data-spread-detail-card]").getAttribute("data-spread-detail-motion"), "reduce");
  const className = await page.locator("[data-spread-detail-card]").getAttribute("class");
  assert.equal(className?.includes("card-step") ?? false, false);
  await page.close();
}
