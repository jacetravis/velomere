import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";
import { createServer, type ViteDevServer } from "vite";
import { chromium, type Browser, type Page } from "playwright";
import { REVIEWED_SOURCE_EVIDENCE } from "./source-provenance.ts";
import {
  clearSourceFlag,
  readSourceFlag,
  saveSourceFlag,
  sourceFlagScopeKey,
  type FlagStore,
} from "./source-flag.ts";

const ACCOUNT = "dev-user";
const OTHER_ACCOUNT = "reader-22";
const GUEST = `guest_${"ab".repeat(16)}`;
const UP = { ownerId: ACCOUNT, deckId: "72", cardId: "7", role: "upright" as const, face: "up" as const };
const REVERSED = { ...UP, role: "reversed" as const };
const OTHER = { ...UP, cardId: "8" };

function memory(): FlagStore & { dump(): string } {
  const bag = new Map<string, string>();
  return {
    getItem: (key) => bag.get(key) ?? null,
    setItem: (key, value) => bag.set(key, value),
    removeItem: (key) => bag.delete(key),
    dump: () => [...bag.values()].join("\n"),
  };
}

test("a flag stays on one face-up account, deck, card, and role", () => {
  assert.equal(REVIEWED_SOURCE_EVIDENCE.length, 0);
  assert.equal(sourceFlagScopeKey({ ...UP, face: "down" }), null);
  assert.equal(sourceFlagScopeKey({ ...UP, ownerId: GUEST }), null);
  assert.notEqual(sourceFlagScopeKey({ ...UP, ownerId: ACCOUNT }), null);
  assert.equal(sourceFlagScopeKey({ ...UP, role: null }), null);
  assert.equal(sourceFlagScopeKey({ ...UP, deckId: "072" }) === sourceFlagScopeKey(UP), false);
  const store = memory();
  assert.equal(saveSourceFlag(UP, "wrong-card", store).saved, true);
  assert.equal(readSourceFlag(UP, store).status, "saved");
  assert.equal(readSourceFlag(REVERSED, store).status, "none");
  assert.equal(readSourceFlag(OTHER, store).status, "none");
  assert.equal(readSourceFlag({ ...UP, ownerId: OTHER_ACCOUNT }, store).status, "none");
  assert.equal(readSourceFlag({ ...UP, face: "down" }, store).status, "unavailable");
  assert.equal(store.dump().includes("http"), false);
  assert.equal(store.dump().includes("wrong-card"), true);
  assert.equal(clearSourceFlag(REVERSED, store).cleared, true);
  assert.equal(readSourceFlag(UP, store).status, "saved");
  assert.equal(clearSourceFlag(UP, store).cleared, true);
  assert.equal(readSourceFlag(UP, store).status, "none");
  const denied: FlagStore = {
    getItem: () => null,
    setItem: () => {
      throw new Error("denied");
    },
    removeItem: () => {
      throw new Error("denied");
    },
  };
  assert.equal(saveSourceFlag(UP, "other", denied).saved, false);
  assert.equal(readSourceFlag(UP, denied).status, "none");
  assert.equal(saveSourceFlag(UP, "https://example.invalid/not-a-reason", store).saved, false);
});

test("flag storage does not touch a journal, a card, or the network", () => {
  const source = readFileSync(new URL("./source-flag.ts", import.meta.url), "utf8");
  const view = readFileSync(new URL("../../components/card-detail-text.tsx", import.meta.url), "utf8");
  assert.equal(source.includes("fetch("), false);
  assert.equal(source.includes("useJournal"), false);
  assert.equal(source.includes("listCards"), false);
  assert.equal(source.includes("localStorage.clear"), false);
  assert.equal(source.includes(GUEST), false);
  assert.equal(view.includes("localStorage.clear"), false);
  assert.equal(existsSync(new URL("../../../public/source-flag.html", import.meta.url)), false);
  const table = readFileSync(new URL("../../components/reading-table.tsx", import.meta.url), "utf8");
  const spread = readFileSync(new URL("../../components/spread-table.tsx", import.meta.url), "utf8");
  const deck = readFileSync(new URL("../../components/deck-page.tsx", import.meta.url), "utf8");
  const reference = readFileSync(new URL("../../components/solace-reference.tsx", import.meta.url), "utf8");
  assert.equal(table.includes('face="up"'), true);
  assert.equal(table.includes('face={flipped ? "up" : "down"}'), true);
  assert.equal(spread.includes("face={card.face}"), true);
  assert.equal(deck.includes('face="up"'), true);
  assert.equal(reference.includes("face="), false);
});

test("keyboard save and clear stay on one subject, and denied storage is not success", { timeout: 180000 }, async () => {
  const root = new URL("../../../", import.meta.url).pathname;
  const previewBefore = await portCode(8080);
  let server: ViteDevServer | null = null;
  let browser: Browser | null = null;
  const errors: string[] = [];
  const requests: string[] = [];
  try {
    server = await createServer({
      root,
      configFile: new URL("../../../vite.config.ts", import.meta.url).pathname,
      server: { host: "127.0.0.1", port: 8096, strictPort: true, cors: true },
    });
    if (server.config.server.port !== 8096) throw new Error(`refusing to listen on port ${server.config.server.port}`);
    server.middlewares.stack.unshift({
      route: "",
      handle(req, res, next) {
        const path = req.url?.split("?")[0];
        if (path !== "/__source-flag.html") return next();
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.setHeader("cache-control", "no-store");
        res.end(fixtureHtml());
      },
    });
    await server.listen();
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext();
    const page = await context.newPage({ viewport: { width: 360, height: 900 } });
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("request", (req) => requests.push(req.url()));
    await openFixture(page);
    await chooseReason(page);
    await page.locator("[data-case=up]").getByText("Saved on this device. Wrong card, edition, or page").waitFor({ timeout: 5000 });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("[data-flag-fixture=synthetic]");
    assert.match(await page.locator("[data-case=up]").innerText(), /Saved on this device\. Wrong card, edition, or page/);
    for (const name of ["reversed", "other", "guest", "down", "missing"]) {
      const text = await page.locator(`[data-case=${name}]`).innerText();
      assert.equal(text.includes("Saved on this device"), false, name);
    }
    assert.equal(await page.locator("[data-case=down] button").count(), 0);
    assert.match(await page.locator("[data-case=missing]").innerText(), /Not saved on this device/);
    const stored = await page.evaluate((owner) => localStorage.getItem(`solace-source-flag:v1:${owner}`), ACCOUNT);
    assert.match(stored ?? "", /wrong-card/);
    assert.equal((stored ?? "").includes("http"), false);
    assert.equal((stored ?? "").includes("guest_"), false);
    const other = await browser.newContext();
    const isolated = await other.newPage();
    isolated.on("pageerror", (err) => errors.push(err.message));
    isolated.on("request", (req) => requests.push(req.url()));
    await openFixture(isolated);
    assert.equal((await isolated.locator("[data-case=up]").innerText()).includes("Saved on this device"), false);
    await other.close();
    const deniedContext = await browser.newContext();
    await deniedContext.addInitScript(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (String(key).startsWith("solace-source-flag:")) throw new Error("denied");
        return set.call(this, key, value);
      };
    });
    const denied = await deniedContext.newPage();
    denied.on("pageerror", (err) => errors.push(err.message));
    denied.on("request", (req) => requests.push(req.url()));
    await openFixture(denied);
    await chooseReason(denied);
    await denied.locator("[data-case=up]").getByText("Not saved on this device.").waitFor({ timeout: 5000 });
    const deniedText = await denied.locator("[data-case=up]").innerText();
    assert.match(deniedText, /Not saved on this device/);
    assert.equal(deniedText.includes("Saved on this device"), false);
    assert.equal(await denied.evaluate((owner) => localStorage.getItem(`solace-source-flag:v1:${owner}`), ACCOUNT), null);
    await deniedContext.close();
    await page.locator("[data-case=up]").getByRole("button", { name: "Clear source issue" }).focus();
    await page.keyboard.press("Enter");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("[data-case=up] button");
    assert.equal((await page.locator("[data-case=up]").innerText()).includes("Saved on this device"), false);
    assert.equal(await page.evaluate((owner) => localStorage.getItem(`solace-source-flag:v1:${owner}`), ACCOUNT), null);
    assert.equal(requests.every((url) => url.startsWith("http://127.0.0.1:8096/")), true);
    assert.equal(errors.length, 0, errors.join(" | "));
  } finally {
    await browser?.close();
    await server?.close();
  }
  assert.equal(await portCode(8096), 0);
  assert.equal(await portCode(8080), previewBefore);
});

test("the source-flag fixture is not in the production build", { timeout: 180000 }, async () => {
  const root = new URL("../../../", import.meta.url).pathname;
  const out = join(tmpdir(), `source-flag-build-${process.pid}`);
  const vercel = join(root, ".vercel");
  const hadVercel = existsSync(vercel);
  rmSync(out, { recursive: true, force: true });
  try {
    await viteBuild(root, out);
    const staticDir = join(vercel, "output");
    assert.equal(existsSync(staticDir), true);
    const files = walk(staticDir);
    if (existsSync(out)) files.push(...walk(out));
    assert.equal(files.some((file) => file.includes("source-flag-mount")), false);
    assert.equal(files.some((file) => file.endsWith("source-flag.html")), false);
    for (const file of files) {
      if (!/\.(html|js|mjs|css|txt|json)$/.test(file)) continue;
      const text = readFileSync(file, "utf8");
      assert.equal(text.includes("__source-flag"), false, file);
      assert.equal(text.includes(GUEST), false, file);
      assert.equal(text.includes(OTHER_ACCOUNT), false, file);
      assert.equal(text.includes("localStorage.clear"), false, file);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    if (!hadVercel) rmSync(vercel, { recursive: true, force: true });
  }
});

async function openFixture(page: Page) {
  await page.goto("http://127.0.0.1:8096/__source-flag.html", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForSelector("[data-flag-fixture=synthetic]", { timeout: 20000 });
}

async function chooseReason(page: Page) {
  const flag = page.locator("[data-case=up]");
  await flag.getByRole("button", { name: "Flag a source issue" }).focus();
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.activeElement instanceof HTMLInputElement && document.activeElement.type === "radio");
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Save on this device");
  await page.keyboard.press("Enter");
}

function fixtureHtml() {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Source flag</title>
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
  <script type="module" src="/scripts/source-flag-mount.tsx"></script>
</body>
</html>`;
  assert.equal(html.includes("localStorage.clear"), false);
  return html;
}

function portCode(port: number) {
  return fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(2000) })
    .then((res) => res.status)
    .catch(() => 0);
}

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...walk(path));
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
