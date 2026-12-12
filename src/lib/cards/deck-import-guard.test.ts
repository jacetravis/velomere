import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";
import { createServer, type ViteDevServer } from "vite";
import { chromium, type Browser, type Page } from "playwright";
import {
  applyDeckImport,
  artFromBytes,
  artFromUrl,
  classifyDeckImport,
  createDeckImportGate,
  importFailureMessage,
  importFailureOf,
  IMPORT_REQUEST_BUDGET,
  splitImportCards,
  type DeckContentCard,
  type DeckImportWriter,
  type ExistingDeck,
} from "./deck-import-guard.ts";
import { reusablePictureUrl } from "./image.ts";

const lantern: DeckContentCard = {
  name: "The Lantern",
  suit: "major",
  rank: "0",
  keywords: "light",
  upright: "A kept flame.",
  reversed: "A dropped flame.",
  art: { state: "none" },
};

function owned(id: number, name: string, cards: DeckContentCard[] | null, locked = false): ExistingDeck {
  return { id, name, locked, cards: cards ? cards.map((card) => ({ ...card, art: card.art ?? { state: "none" } })) : null };
}

function transactionalLibrary(initial: ExistingDeck[], faults: { deny?: boolean; boom?: boolean } = {}) {
  let committed = structuredClone(initial);
  let nextId = 50;
  let tail: Promise<void> = Promise.resolve();
  const writer: DeckImportWriter = {
    commitAtomic(input) {
      const job = tail.then(async () => {
        const draft = structuredClone(committed);
        try {
          const result = await applyDeckImport({
            decision: input.decision,
            incoming: input.incoming,
            read: async () => draft,
            insert: async (name, cards) => {
              if (faults.deny) throw new Error("denied");
              const id = nextId;
              nextId += 1;
              draft.push({ id, name, locked: false, cards: cards.map((card) => ({ ...card })) });
              if (faults.boom) throw new Error("partial");
              return id;
            },
          });
          if (result.wrote) committed = draft;
          return result;
        } catch {
          return { wrote: false, partial: false, reason: "failed" as const, deckId: null, replay: false };
        }
      });
      tail = job.then(
        () => undefined,
        () => undefined,
      );
      return job;
    },
  };
  return { writer, snapshot: () => committed };
}

test("exact repeats use ordered card content and known art, not the deck name", () => {
  const same = classifyDeckImport([owned(4, "Other name", [lantern])], { name: "Lantern copy", cards: [lantern] });
  assert.equal(same.kind, "exact");
  if (same.kind === "exact") assert.equal(same.keepBoth, "available");
  const titled = classifyDeckImport([owned(4, "Lantern", [lantern])], { name: "Lantern", cards: [{ ...lantern, upright: "Different flame." }] });
  assert.equal(titled.kind, "same-name-different");
  assert.equal(classifyDeckImport([owned(4, "Lantern", [lantern])], { name: "Lantern", cards: [{ ...lantern, name: "  " }] }).kind, "ambiguous");
  assert.equal(classifyDeckImport([owned(4, "Lantern", null)], { name: "Fresh", cards: [lantern] }).kind, "fresh");
  assert.equal(classifyDeckImport([owned(4, "Lantern", null)], { name: "Lantern", cards: [lantern] }).kind, "ambiguous");
  assert.equal(classifyDeckImport([owned(4, "Lantern", null), owned(5, "Kept", [lantern])], { name: "Brand", cards: [{ ...lantern, upright: "New." }] }).kind, "fresh");
  const long = "x".repeat(5000);
  assert.equal(classifyDeckImport([owned(4, "Other", [{ ...lantern, upright: "x".repeat(4000) }])], { name: "Copy", cards: [{ ...lantern, upright: long }] }).kind, "exact");
  assert.equal(importFailureOf(Object.assign(new Error("select secret from cards"), { code: "23505" })), "constraint");
  assert.equal(importFailureOf(new Error("That picture is too large.")), "request-size");
  assert.equal(importFailureOf(new Error("Unauthorized")), "auth");
  assert.equal(importFailureMessage("request-size").includes("select"), false);
  assert.equal(importFailureMessage("sync").includes("Nothing was changed"), false);
  assert.equal(classifyDeckImport([owned(9, "Velomere", [lantern], true)], { name: "Velomere", cards: [lantern] }).kind, "exact");
  assert.equal(classifyDeckImport([], { name: "Velomere", cards: [lantern] }).kind, "ambiguous");
  const bytes = { state: "bytes" as const, mark: "4:ab" };
  const path = { state: "unknown" as const };
  assert.equal(classifyDeckImport([owned(4, "Lantern", [{ ...lantern, art: path }])], { name: "Other", cards: [{ ...lantern, art: path }] }).kind, "ambiguous");
  assert.equal(classifyDeckImport([owned(4, "Lantern", [{ ...lantern, art: bytes }])], { name: "Fresh", cards: [{ ...lantern, art: { state: "bytes", mark: "4:cd" } }] }).kind, "fresh");
  assert.equal(classifyDeckImport([owned(4, "Lantern", [{ ...lantern, art: bytes }])], { name: "Other", cards: [{ ...lantern, art: bytes }] }).kind, "exact");
  assert.equal(classifyDeckImport([owned(4, "Lantern", [lantern, { ...lantern, name: "The Gate" }])], { name: "Other", cards: [{ ...lantern, name: "The Gate" }, lantern] }).kind, "fresh");
  const odd = classifyDeckImport([owned(4, "A\u001fB", [lantern])], { name: "Other", cards: [{ ...lantern, name: "A", suit: "B" }] });
  assert.notEqual(odd.kind, "exact");
});

test("a denied or partial write leaves the original deck untouched", async () => {
  const readings = [{ id: "reading-1", text: "kept" }];
  const original = owned(4, "Lantern", [lantern], true);
  const store = transactionalLibrary([original]);
  const gate = createDeckImportGate();
  const fresh = { name: "Brand", cards: [{ ...lantern, upright: "New." }] };
  const [first, second] = await Promise.all([
    gate.commit({ attemptId: "same-click", decision: "import", incoming: fresh, writer: store.writer }),
    gate.commit({ attemptId: "same-click", decision: "import", incoming: fresh, writer: store.writer }),
  ]);
  assert.equal(first.wrote, true);
  assert.equal(second.deckId, first.deckId);
  assert.equal(store.snapshot().filter((deck) => deck.name === "Brand").length, 1);
  const replay = await gate.commit({ attemptId: "same-click", decision: "import", incoming: fresh, writer: store.writer });
  assert.equal(replay.replay, true);
  assert.equal(store.snapshot().filter((deck) => deck.name === "Brand").length, 1);

  const queued = transactionalLibrary([owned(4, "Lantern", [lantern])]);
  const queuedCard = { ...lantern, upright: "Queued." };
  const left = createDeckImportGate();
  const right = createDeckImportGate();
  const incoming = { name: "Queued", cards: [queuedCard] };
  const pair = await Promise.all([
    left.commit({ attemptId: "a", decision: "import", incoming, writer: queued.writer }),
    right.commit({ attemptId: "b", decision: "import", incoming, writer: queued.writer }),
  ]);
  assert.equal(pair.filter((item) => item.wrote).length, 1);
  assert.equal(pair.some((item) => !item.wrote), true);
  assert.equal(queued.snapshot().filter((deck) => deck.id === 4).length, 1);

  const kept = await left.commit({ attemptId: "keep", decision: "keep-both", incoming: { name: "Lantern copy", cards: [lantern] }, writer: queued.writer });
  assert.equal(kept.wrote, true);
  assert.notEqual(kept.deckId, 4);
  assert.equal(queued.snapshot().find((deck) => deck.id === 4)?.name, "Lantern");
  assert.equal(queued.snapshot().find((deck) => deck.id === 4)?.cards?.[0]?.upright, "A kept flame.");
  const blocked = await left.commit({ attemptId: "same-name", decision: "keep-both", incoming: { name: "Lantern", cards: [lantern] }, writer: queued.writer });
  assert.equal(blocked.wrote, false);
  assert.equal(blocked.reason === "name-taken" || blocked.reason === "protected", true);
  const cancelled = await left.commit({ attemptId: "cancel", decision: "skip", incoming: { name: "Lantern copy", cards: [lantern] }, writer: queued.writer });
  assert.equal(cancelled.wrote, false);
  assert.equal(cancelled.reason, "skipped");

  const failing = transactionalLibrary([original], { deny: true });
  const failed = await createDeckImportGate().commit({
    attemptId: "fail",
    decision: "import",
    incoming: { name: "Other", cards: [{ ...lantern, upright: "Other." }] },
    writer: failing.writer,
  });
  assert.equal(failed.wrote, false);
  assert.equal(failed.partial, false);
  assert.deepEqual(failing.snapshot().map((deck) => ({ id: deck.id, name: deck.name, upright: deck.cards?.[0]?.upright })), [
    { id: 4, name: "Lantern", upright: "A kept flame." },
  ]);
  const retry = await createDeckImportGate().commit({
    attemptId: "fail-retry",
    decision: "import",
    incoming: { name: "Other", cards: [{ ...lantern, upright: "Other." }] },
    writer: transactionalLibrary([original], { boom: true }).writer,
  });
  assert.equal(retry.wrote, false);
  assert.equal(retry.partial, false);
  assert.equal(readings[0]?.text, "kept");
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
  assert.ok(upload.indexOf("importDeckFile") < upload.indexOf("importNewDeck"));
  assert.equal(upload.includes("createDeck"), false);
  assert.equal(upload.includes("deleteDeck"), false);
  assert.equal(upload.includes("classifyDeckImport"), true);
  assert.equal(upload.includes("importReadings"), false);
  assert.equal(existsSync(new URL("../../../public/deck-import.html", import.meta.url)), false);
  const server = readFileSync(new URL("./server.ts", import.meta.url), "utf8");
  assert.match(server, /console\.error\("\[deck-import\]", failure\)/);
  assert.equal(server.includes("[deck-import]\", message"), false);
  assert.match(index, /compare: true/);
  assert.match(index, /The deck was saved/);
  assert.match(index, /stageDeckImport/);
  assert.match(index, /splitImportCards/);
});

test("a large deck is split under the request budget", () => {
  const cards = Array.from({ length: 78 }, (_, index) => ({
    name: `Card ${index}`,
    imageUrl: "a".repeat(180_000),
  }));
  const batches = splitImportCards(cards);
  assert.ok(batches.length > 1);
  assert.equal(batches.flat().length, 78);
  assert.equal(batches[0]?.[0]?.name, "Card 0");
  assert.equal(batches.at(-1)?.at(-1)?.name, "Card 77");
  for (const batch of batches) assert.ok(JSON.stringify(batch).length <= IMPORT_REQUEST_BUDGET);
  assert.equal(IMPORT_REQUEST_BUDGET <= 1_000_000, true);
});

test("a picture that already fits is kept byte for byte", () => {
  const png = Uint8Array.from(Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  ));
  const url = reusablePictureUrl(png, "image/png", 1, 1, 640);
  assert.ok(url);
  assert.equal(artFromUrl(url)?.state, "bytes");
  if (artFromUrl(url)?.state === "bytes") assert.equal(artFromUrl(url)?.mark, artFromBytes(png).state === "bytes" ? artFromBytes(png).mark : "");
  assert.equal(reusablePictureUrl(png, "image/png", 900, 900, 640), null);
  assert.equal(reusablePictureUrl(png, "image/svg+xml", 1, 1, 640), null);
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
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Retry");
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
