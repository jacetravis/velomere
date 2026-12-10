import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { describe } from "node:test";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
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
    clear: () => {
      throw new Error("storage sweep is not allowed");
    },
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
    assert.equal(mount.includes("applyDrawSingle()"), true);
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
    assert.equal(mount.includes("localStorage.clear"), false);
    assert.equal(mount.includes("Show one card"), false);
    assert.equal(existsSync(new URL("../../../public/table-keys.html", import.meta.url)), false);
    assert.equal(forbiddenSweep(new URL("../../../src", import.meta.url).pathname), false);
    assert.equal(forbiddenSweep(new URL("../../../public", import.meta.url).pathname), false);
    assert.equal(forbiddenSweep(new URL("../../../server", import.meta.url).pathname), false);
  });

  test("a synthetic table exposes keyboard draw, return, cut, flip, and delivery", { timeout: 180000 }, async () => {
    const root = new URL("../../../", import.meta.url).pathname;
    const previewBefore = await portCode(8080);
    let server: ViteDevServer | null = null;
    let entry: Server | null = null;
    let browser: Browser | null = null;
    let appContext: BrowserContext | null = null;
    const errors: string[] = [];
    try {
      server = await createServer({
        root,
        configFile: new URL("../../../vite.config.ts", import.meta.url).pathname,
        server: { host: "127.0.0.1", port: 8099, strictPort: true, cors: true },
      });
      if (server.config.server.port !== 8099) {
        throw new Error(`refusing to listen on port ${server.config.server.port}`);
      }
      server.middlewares.stack.unshift({
        route: "",
        handle(req, res, next) {
          const path = req.url?.split("?")[0];
          if (path !== "/__table-keys-origin.html") return next();
          res.setHeader("content-type", "text/html; charset=utf-8");
          res.end("<!doctype html><title>origin</title>");
        },
      });
      await server.listen();
      const address = server.httpServer?.address();
      const bound = typeof address === "object" && address ? address.port : 0;
      if (bound !== 8099) throw new Error(`isolated vite bound ${bound}, not 8099`);
      entry = await listenEntry();
      browser = await chromium.launch({ headless: true });

      appContext = await browser.newContext();
      const appPage = await appContext.newPage();
      await appPage.goto("http://127.0.0.1:8099/__table-keys-origin.html", { waitUntil: "domcontentloaded" });
      await appPage.evaluate(() => localStorage.setItem("table-keys-sentinel", "app-origin-untouched"));

      const two = await openFixture(browser, "two", "two-untouched", errors);
      try {
        const tree = await two.page.locator("[data-fixture=two]").ariaSnapshot();
        assert.match(tree, /Cut the deck/);
        assert.match(tree, /Drag to cut/);
        assert.equal(/Ash|Birch/.test(tree), false);

        const before = await readPhysical(two.page);
        await two.page.locator(".deck-side").focus();
        await two.page.keyboard.press("Enter");
        await two.page.waitForFunction(() => (document.querySelector("[data-physical]")?.textContent ?? "").includes("|single|"));
        await two.page.waitForFunction(() => document.activeElement?.matches("[data-return-card]") === true);
        const drawn = await readPhysical(two.page);
        assert.equal(drawn.revision, before.revision + 1);
        assert.equal(drawn.mode, "single");

        await two.page.keyboard.press("Enter");
        await two.page.waitForFunction(() => (document.querySelector("[data-physical]")?.textContent ?? "").includes("|ready|"));
        await two.page.waitForFunction(() => document.activeElement?.classList.contains("deck-side") === true);
        const returned = await readPhysical(two.page);
        assert.equal(returned.revision, drawn.revision + 1);
        assert.equal(returned.pile[0], before.pile[0]);
        assert.deepEqual(returned.pile, before.pile);

        await two.page.locator("[data-cut-deck]").click();
        await two.page.waitForFunction((revision) => (document.querySelector("[data-physical]")?.textContent ?? "").startsWith(`${revision}|`), returned.revision + 1);
        const cutOnce = await readPhysical(two.page);
        assert.equal(cutOnce.revision, returned.revision + 1);
        assert.deepEqual(cutOnce.pile, [...returned.pile].reverse());

        await two.page.locator("[data-cut-deck]").focus();
        await two.page.keyboard.press("Enter");
        await two.page.waitForFunction((revision) => (document.querySelector("[data-physical]")?.textContent ?? "").startsWith(`${revision}|`), cutOnce.revision + 1);
        const cutTwice = await readPhysical(two.page);
        assert.equal(cutTwice.revision, cutOnce.revision + 1);
        assert.deepEqual(cutTwice.pile, returned.pile);

        await two.page.locator(".deck-side").dispatchEvent("pointerdown", { pointerId: 1, button: 0, buttons: 1, clientX: 30, clientY: 30 });
        await two.page.locator(".deck-side").dispatchEvent("pointercancel", { pointerId: 1 });
        await two.page.waitForTimeout(40);
        const cancelled = await readPhysical(two.page);
        assert.equal(cancelled.revision, cutTwice.revision);
        assert.deepEqual(cancelled.pile, cutTwice.pile);

        const names: Record<number, string> = { 101: "Ash", 118: "Birch" };
        const first = names[cancelled.pile[0]!]!;
        const second = names[cancelled.pile[1]!]!;
        await two.page.getByRole("button", { name: "Open the two-card spread" }).click();
        await two.page.waitForFunction(() => (document.querySelector("[data-physical]")?.textContent ?? "").includes("|down|"));
        const laid = await readPhysical(two.page);
        assert.equal(laid.face1, "down");
        assert.equal(laid.waiting, 1);
        assert.equal(laid.revision, cancelled.revision + 3);
        const laidTree = await two.page.locator("[data-fixture=two]").ariaSnapshot();
        assert.match(laidTree, /Flip first card/);
        assert.match(laidTree, /Reveal next card/);
        assert.equal(laidTree.includes(first), false);
        assert.equal(laidTree.includes(second), false);

        await two.page.getByRole("button", { name: "Flip first card" }).focus();
        await two.page.keyboard.press("Enter");
        await two.page.getByRole("button", { name: new RegExp(`^${first},`) }).waitFor();
        const flipped = await readPhysical(two.page);
        assert.equal(flipped.revision, laid.revision + 1);
        assert.equal(flipped.face1, "up");
        const upTree = await two.page.locator("[data-fixture=two]").ariaSnapshot();
        assert.match(upTree, new RegExp(first));
        assert.equal(upTree.includes(second), false);

        await two.page.locator("[data-spread-stack]").focus();
        await two.page.keyboard.press("Enter");
        await two.page.waitForFunction(() => document.activeElement?.getAttribute("data-spread-order") === "2");
        const dealt = await readPhysical(two.page);
        assert.equal(dealt.revision, flipped.revision + 1);
        assert.equal(dealt.waiting, 0);
        assert.equal(dealt.face2, "up");
        const doneTree = await two.page.locator("[data-fixture=two]").ariaSnapshot();
        assert.match(doneTree, new RegExp(second));
        assertKept(await storageReport(two.page), "two-untouched", 402);
      } finally {
        await two.context.close();
      }

      const one = await openFixture(browser, "one", "one-untouched", errors);
      try {
        await one.page.waitForFunction(() => document.querySelector("[data-fixture=one]") != null && (document.querySelector("[data-physical]")?.textContent ?? "").startsWith("0|ready|101|0|"));
        const single = await readPhysical(one.page);
        assert.equal(single.revision, 0);
        assert.equal(single.ops, 0);
        assert.deepEqual(single.pile, [101]);
        const oneTree = await one.page.locator("[data-fixture=one]").ariaSnapshot();
        assert.equal(/Cut the deck/.test(oneTree), false);
        assert.equal(/Drag to cut/.test(oneTree), false);
        assert.match(oneTree, /Tap the deck to flip the top card/);
        assertKept(await storageReport(one.page), "one-untouched", 401);
      } finally {
        await one.context.close();
      }

      assert.equal(await appPage.evaluate(() => localStorage.getItem("table-keys-sentinel")), "app-origin-untouched");
      const stray = await fetch("http://127.0.0.1:8101/wipe");
      assert.equal(stray.status, 404);
      assert.deepEqual(errors, []);
    } catch (err) {
      const detail = errors.length ? ` Page errors: ${errors.join(" | ")}` : "";
      throw new Error(`${err instanceof Error ? err.stack ?? err.message : String(err)}${detail}`);
    } finally {
      await appContext?.close();
      await browser?.close();
      await closeEntry(entry);
      await server?.close();
    }
    assert.equal(await portCode(8099), 0);
    assert.equal(await portCode(8101), 0);
    assert.equal(await portCode(8080), previewBefore);
  });

  test("the keyboard fixture is not in the production build", { timeout: 180000 }, async () => {
    const root = new URL("../../../", import.meta.url).pathname;
    const out = join(tmpdir(), `table-keys-build-${process.pid}`);
    const vercel = join(root, ".vercel");
    const hadVercel = existsSync(vercel);
    rmSync(out, { recursive: true, force: true });
    try {
      await viteBuild(root, out);
      const staticDir = join(vercel, "output");
      assert.equal(existsSync(staticDir), true, "production output was not written to .vercel/output");
      const files = walk(staticDir);
      if (existsSync(out)) files.push(...walk(out));
      assert.equal(files.some((file) => file.endsWith("table-keys.html")), false);
      for (const file of files) {
        if (!/\.(html|js|mjs|css|txt|json)$/.test(file)) continue;
        const text = readFileSync(file, "utf8");
        assert.equal(text.includes("localStorage.clear"), false, file);
        assert.equal(text.includes("table-keys.html"), false, file);
        assert.equal(text.includes("__table-keys-origin"), false, file);
      }
    } finally {
      rmSync(out, { recursive: true, force: true });
      if (!hadVercel) rmSync(vercel, { recursive: true, force: true });
    }
  });
});

const GUEST = `guest_${"ab".repeat(16)}`;
const SENTINEL = "table-keys-sentinel";

function fixtureHtml() {
  const own401 = `solace-physical-v1:${GUEST}:401`;
  const own402 = `solace-physical-v1:${GUEST}:402`;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Table keys</title>
  <script>
    (function () {
      var local = window.localStorage;
      var session = window.sessionStorage;
      var own = ${JSON.stringify({ [own401]: true, [own402]: true })};
      var proto = Storage.prototype;
      var getItem = proto.getItem;
      var setItem = proto.setItem;
      var removeItem = proto.removeItem;
      var attempts = 0;
      function ownKey(storage, key) {
        return (storage === local || storage === session) && Object.prototype.hasOwnProperty.call(own, String(key));
      }
      proto.getItem = function (key) {
        if (this !== local && this !== session) return getItem.call(this, key);
        return ownKey(this, key) ? getItem.call(this, key) : null;
      };
      proto.setItem = function (key, value) {
        if (this !== local && this !== session) return setItem.call(this, key, value);
        if (ownKey(this, key)) setItem.call(this, key, value);
      };
      proto.removeItem = function (key) {
        if (this !== local && this !== session) return removeItem.call(this, key);
        if (ownKey(this, key)) removeItem.call(this, key);
      };
      proto.clear = function () {
        if (this === local || this === session) attempts += 1;
      };
      window.__tableKeysRead = function (key) { return getItem.call(local, key); };
      window.__tableKeysKeys = function () {
        var keys = [];
        for (var i = 0; i < local.length; i += 1) keys.push(proto.key.call(local, i));
        return keys;
      };
      window.__tableKeysClears = function () { return attempts; };
    })();
  </script>
  <script type="module">
    import RefreshRuntime from "http://127.0.0.1:8099/@react-refresh";
    RefreshRuntime.injectIntoGlobalHook(window);
    window.$RefreshReg$ = () => {};
    window.$RefreshSig$ = () => (type) => type;
    window.__vite_plugin_react_preamble_installed__ = true;
  </script>
</head>
<body>
  <div id="root"></div>
  <script type="module" src="http://127.0.0.1:8099/src/lib/physical-deck/table-keys-mount.tsx"></script>
</body>
</html>`;
}

function listenEntry() {
  const html = fixtureHtml();
  assert.equal(html.includes("localStorage.clear"), false);
  assert.equal(html.includes("sessionStorage.clear"), false);
  const server = createHttpServer((req, res) => {
    const path = req.url?.split("?")[0];
    if (path !== "/table-keys.html") {
      res.statusCode = 404;
      res.end("not found");
      return;
    }
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.setHeader("cache-control", "no-store");
    res.end(html);
  });
  return new Promise<Server>((resolve, reject) => {
    server.once("error", reject);
    server.listen(8101, "127.0.0.1", () => resolve(server));
  });
}

function closeEntry(server: Server | null) {
  if (!server) return Promise.resolve();
  return new Promise<void>((resolve) => server.close(() => resolve()));
}

async function openFixture(browser: Browser, fixture: "one" | "two", sentinel: string, errors: string[]) {
  const context = await browser.newContext({ reducedMotion: "reduce" });
  await context.addInitScript((value) => {
    localStorage.setItem("table-keys-sentinel", value);
  }, sentinel);
  const page = await context.newPage();
  page.on("pageerror", (err) => errors.push(`${fixture}: ${err.message}`));
  await page.goto(`http://127.0.0.1:8101/table-keys.html?fixture=${fixture}&assets=http://127.0.0.1:8099`, {
    waitUntil: "domcontentloaded",
    timeout: 60000,
  });
  await page.waitForFunction(() => /^\d+\|/.test(document.querySelector("[data-physical]")?.textContent ?? ""), null, { timeout: 60000 });
  return { context, page };
}

async function storageReport(page: Page) {
  return page.evaluate(() => ({
    sentinel: window.__tableKeysRead(window.__tableKeysSentinelName || "table-keys-sentinel"),
    keys: window.__tableKeysKeys(),
    clears: window.__tableKeysClears(),
  }));
}

function assertKept(report: { sentinel: string | null; keys: Array<string | null>; clears: number }, sentinel: string, deckId: number) {
  assert.equal(report.clears, 0);
  assert.equal(report.sentinel, sentinel);
  const allowed = new Set([SENTINEL, `solace-physical-v1:${GUEST}:${deckId}`]);
  for (const key of report.keys) assert.equal(allowed.has(String(key)), true, `unexpected key ${key}`);
  assert.equal(report.keys.includes(SENTINEL), true);
}

function forbiddenSweep(dir: string) {
  if (!existsSync(dir)) return false;
  const skip = new Set(["table-keys.test.ts", "node_modules"]);
  for (const name of readdirSync(dir)) {
    if (skip.has(name) || /\.test\.(ts|tsx|js|mjs)$/.test(name)) continue;
    const path = join(dir, name);
    const info = statSync(path);
    if (info.isDirectory()) {
      if (forbiddenSweep(path)) return true;
      continue;
    }
    if (!/\.(html|tsx|ts|js|mjs|css)$/.test(name)) continue;
    if (readFileSync(path, "utf8").includes("localStorage.clear")) return true;
  }
  return false;
}

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const info = statSync(path);
    if (info.isDirectory()) found.push(...walk(path));
    else found.push(path);
  }
  return found;
}

function viteBuild(root: string, outDir: string) {
  const env = { ...process.env };
  try {
    const raw = JSON.parse(readFileSync(join(root, ".grok/app-env.json"), "utf8")) as Record<string, unknown>;
    for (const [key, value] of Object.entries(raw)) {
      if (key.startsWith("VITE_") && typeof value === "string" && env[key] == null) env[key] = value;
    }
  } catch {
    // A missing workspace env file leaves Vite's own defaults.
  }
  return new Promise<void>((resolve, reject) => {
    const child = spawn("npx", ["vite", "build", "--outDir", outDir, "--emptyOutDir"], {
      cwd: root,
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let log = "";
    child.stdout?.on("data", (chunk) => {
      log += chunk;
    });
    child.stderr?.on("data", (chunk) => {
      log += chunk;
    });
    child.on("error", reject);
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`vite build exited ${code}\n${log.slice(-4000)}`));
    });
  });
}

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
