import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";
import { createServer, type ViteDevServer } from "vite";
import { chromium, type Browser, type Page } from "playwright";
import {
  classifyDeckImport,
  createDeckImportGate,
  type DeckContentCard,
  type DeckImportWriter,
  type ExistingDeck,
} from "./deck-import-guard.ts";

const lantern: DeckContentCard = {
  name: "The Lantern",
  suit: "major",
  rank: "0",
  keywords: "light",
  upright: "A kept flame.",
  reversed: "A dropped flame.",
};

function owned(id: number, name: string, cards: DeckContentCard[] | null, locked = false): ExistingDeck {
  return { id, name, locked, cards: cards ? cards.map((card) => ({ ...card })) : null };
}

test("exact repeats use card content, not the deck name", () => {
  const same = classifyDeckImport([owned(4, "Other name", [lantern])], { name: "Lantern.zip copy", cards: [lantern] });
  assert.equal(same.kind, "exact");
  if (same.kind === "exact") assert.equal(same.keepBoth, "available");
  const titled = classifyDeckImport([owned(4, "Lantern", [lantern])], { name: "Lantern", cards: [{ ...lantern, upright: "Different flame." }] });
  assert.equal(titled.kind, "same-name-different");
  assert.equal(classifyDeckImport([owned(4, "Lantern", [lantern])], { name: "Lantern", cards: [{ ...lantern, name: "  " }] }).kind, "ambiguous");
  assert.equal(classifyDeckImport([owned(4, "Lantern", null)], { name: "Fresh", cards: [lantern] }).kind, "ambiguous");
  assert.equal(classifyDeckImport([owned(9, "Velomere", [lantern], true)], { name: "Velomere", cards: [lantern] }).kind, "exact");
  assert.equal(classifyDeckImport([], { name: "Velomere", cards: [lantern] }).kind, "ambiguous");
  assert.equal(classifyDeckImport([owned(4, "Lantern", [lantern])], { name: "Fresh", cards: [{ ...lantern, imageMark: "4:1" }] }).kind, "fresh");
  assert.equal(classifyDeckImport([owned(4, "Lantern", [{ ...lantern, imageMark: "4:1" }])], { name: "Other", cards: [{ ...lantern, imageMark: "4:1" }] }).kind, "exact");
});

test("commit skips an exact retry, keeps both only on a fresh id, and rolls a failed write back", async () => {
  const readings = [{ id: "reading-1", text: "kept" }];
  const original = owned(4, "Lantern", [lantern], true);
  let decks = [original];
  let nextId = 20;
  const calls: string[] = [];
  const writer = (): DeckImportWriter => ({
    list: async () => decks,
    create: async (name) => {
      calls.push(`create:${name}`);
      const id = nextId;
      nextId += 1;
      decks = [...decks, owned(id, name, [lantern])];
      return { id };
    },
    write: async (deckId, cards) => {
      calls.push(`write:${deckId}:${cards.length}`);
      if (deckId === 4) throw new Error("official deck");
    },
    remove: async (deckId) => {
      calls.push(`remove:${deckId}`);
      if (deckId === 4) throw new Error("official deck");
      decks = decks.filter((deck) => deck.id !== deckId);
    },
  });
  const gate = createDeckImportGate();
  const incoming = { name: "Lantern copy", cards: [lantern] };
  const [first, second] = await Promise.all([
    gate.commit({ attemptId: "same-click", decision: "import", incoming: { name: "Brand", cards: [{ ...lantern, upright: "New." }] }, writer: writer() }),
    gate.commit({ attemptId: "same-click", decision: "import", incoming: { name: "Brand", cards: [{ ...lantern, upright: "New." }] }, writer: writer() }),
  ]);
  assert.equal(first.wrote, true);
  assert.equal(second.wrote, true);
  assert.equal(second.replay || second.deckId === first.deckId, true);
  assert.equal(calls.filter((call) => call.startsWith("create:")).length, 1);
  const again = await gate.commit({ attemptId: "same-click", decision: "import", incoming: { name: "Brand", cards: [{ ...lantern, upright: "New." }] }, writer: writer() });
  assert.equal(again.replay, true);
  assert.equal(calls.filter((call) => call.startsWith("create:")).length, 1);

  const gate2 = createDeckImportGate();
  const queuedCard = { ...lantern, upright: "Queued." };
  let queued = [owned(4, "Lantern", [lantern])];
  let queuedId = 30;
  const queuedCreates: number[] = [];
  const queuedWriter: DeckImportWriter = {
    list: async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      return queued;
    },
    create: async (name) => {
      const id = queuedId;
      queuedId += 1;
      queuedCreates.push(id);
      queued = [...queued, owned(id, name, [queuedCard])];
      return { id };
    },
    write: async () => undefined,
    remove: async () => undefined,
  };
  const queuedIncoming = { name: "Queued", cards: [queuedCard] };
  const pair = await Promise.all([
    gate2.commit({ attemptId: "a", decision: "import", incoming: queuedIncoming, writer: queuedWriter }),
    gate2.commit({ attemptId: "b", decision: "import", incoming: queuedIncoming, writer: queuedWriter }),
  ]);
  assert.equal(queuedCreates.length, 1);
  assert.equal(pair.filter((item) => item.wrote).length, 1);
  assert.equal(pair.some((item) => item.reason === "exact"), true);

  const kept = await gate2.commit({ attemptId: "keep", decision: "keep-both", incoming, writer: queuedWriter });
  assert.equal(kept.wrote, true);
  assert.notEqual(kept.deckId, 4);
  assert.equal(queued.find((deck) => deck.id === 4)?.name, "Lantern");
  const blocked = await gate2.commit({ attemptId: "same-name", decision: "keep-both", incoming: { name: "Lantern", cards: [lantern] }, writer: queuedWriter });
  assert.equal(blocked.wrote, false);
  assert.equal(blocked.reason === "name-taken" || blocked.reason === "protected", true);
  const cancelled = await gate2.commit({ attemptId: "cancel", decision: "skip", incoming, writer: queuedWriter });
  assert.equal(cancelled.wrote, false);
  assert.equal(cancelled.reason, "skipped");

  const failing = createDeckImportGate();
  const removed: number[] = [];
  let library = [original];
  const failed = await failing.commit({
    attemptId: "fail",
    decision: "import",
    incoming: { name: "Other", cards: [{ ...lantern, upright: "Other." }] },
    writer: {
      list: async () => library,
      create: async (name) => {
        library = [...library, owned(8, name, [])];
        return { id: 8 };
      },
      write: async () => {
        throw new Error("stopped");
      },
      remove: async (deckId) => {
        removed.push(deckId);
        library = library.filter((deck) => deck.id !== deckId);
      },
    },
  });
  assert.equal(failed.wrote, false);
  assert.equal(failed.partial, false);
  assert.deepEqual(removed, [8]);
  assert.deepEqual(library.map((deck) => deck.id), [4]);
  const stuck = await failing.commit({
    attemptId: "stuck",
    decision: "import",
    incoming: { name: "Other", cards: [{ ...lantern, upright: "Other." }] },
    writer: {
      list: async () => [original],
      create: async () => ({ id: 8 }),
      write: async () => {
        throw new Error("stopped");
      },
      remove: async (deckId) => {
        if (deckId === 4) throw new Error("no");
        throw new Error("disk");
      },
    },
  });
  assert.equal(stuck.partial, true);
  assert.equal(stuck.wrote, false);
  assert.equal(readings[0]?.text, "kept");
  assert.equal(calls.some((call) => call.includes(":4")), false);
});

test("the import guard does not replace, merge, or touch readings", () => {
  const source = readFileSync(new URL("./deck-import-guard.ts", import.meta.url), "utf8");
  const page = readFileSync(new URL("../../components/deck-page.tsx", import.meta.url), "utf8");
  const index = readFileSync(new URL("../../components/deck-index.tsx", import.meta.url), "utf8");
  assert.equal(source.includes("useJournal"), false);
  assert.equal(source.includes("importReadings"), false);
  assert.equal(source.includes("readings"), false);
  assert.equal(page.includes("Overwrite current content"), true);
  assert.equal(page.includes("Leave\n                this off to add the rows alongside the cards you have."), true);
  const upload = index.slice(index.indexOf("const uploadZip"), index.indexOf("const remove ="));
  assert.ok(upload.indexOf("importDeckFile") < upload.indexOf("createDeck"));
  assert.equal(upload.includes("classifyDeckImport"), true);
  assert.equal(upload.includes("importReadings"), false);
  assert.equal(existsSync(new URL("../../../public/deck-import.html", import.meta.url)), false);
});

test("keyboard skip and keep both are explicit, and replace is absent", { timeout: 120000 }, async () => {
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
      server: { host: "127.0.0.1", port: 8095, strictPort: true, cors: true },
    });
    if (server.config.server.port !== 8095) throw new Error(`refusing to listen on port ${server.config.server.port}`);
    server.middlewares.stack.unshift({
      route: "",
      handle(req, res, next) {
        const path = req.url?.split("?")[0];
        if (path !== "/__deck-import.html") return next();
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.setHeader("cache-control", "no-store");
        res.end(fixtureHtml());
      },
    });
    await server.listen();
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("request", (req) => requests.push(req.url()));
    await page.goto("http://127.0.0.1:8095/__deck-import.html", { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.waitForSelector("[data-import-fixture=synthetic]");
    const exact = page.locator("[data-case=exact]");
    await exact.getByRole("button", { name: "Skip" }).focus();
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Cancel");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Keep both");
    await page.keyboard.press("Enter");
    await exact.getByRole("button", { name: "Skip" }).focus();
    await page.keyboard.press("Enter");
    assert.match(await page.locator("[data-log]").innerText(), /keep\s+skip/);
    const different = await page.locator("[data-case=different]").innerText();
    assert.match(different, /not the same/);
    assert.equal(different.includes("Keep both"), false);
    assert.match(await page.locator("[data-case=ambiguous]").innerText(), /Nothing was changed/);
    assert.equal(await page.locator("[data-case=ambiguous]").getByRole("button", { name: "Keep both" }).count(), 0);
    assert.equal(await page.getByRole("button", { name: /Replace|Overwrite/ }).count(), 0);
    assert.equal(requests.every((url) => url.startsWith("http://127.0.0.1:8095/")), true);
    assert.equal(errors.length, 0, errors.join(" | "));
  } finally {
    await browser?.close();
    await server?.close();
  }
  assert.equal(await portCode(8095), 0);
  assert.equal(await portCode(8080), previewBefore);
});

test("the deck-import fixture is not in the production build", { timeout: 180000 }, async () => {
  const root = new URL("../../../", import.meta.url).pathname;
  const out = join(tmpdir(), `deck-import-build-${process.pid}`);
  const vercel = join(root, ".vercel");
  const hadVercel = existsSync(vercel);
  rmSync(out, { recursive: true, force: true });
  try {
    await viteBuild(root, out);
    const files = existsSync(join(vercel, "output")) ? walk(join(vercel, "output")) : [];
    if (existsSync(out)) files.push(...walk(out));
    assert.equal(files.some((file) => file.includes("deck-import-mount")), false);
    for (const file of files) {
      if (!/\.(html|js|mjs|css|txt|json)$/.test(file)) continue;
      const text = readFileSync(file, "utf8");
      assert.equal(text.includes("__deck-import"), false, file);
      assert.equal(text.includes("data-import-fixture"), false, file);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    if (!hadVercel) rmSync(vercel, { recursive: true, force: true });
  }
});

function fixtureHtml() {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Deck import</title>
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
  <script type="module" src="/scripts/deck-import-mount.tsx"></script>
</body>
</html>`;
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
