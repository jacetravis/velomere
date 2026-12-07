import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";
import { createServer, type ViteDevServer } from "vite";
import { chromium, type Browser } from "playwright";
import { claimIsVerified, classifyCardText, classifyUserNote, TRUSTED_SOURCE_EVIDENCE } from "./detail-provenance.ts";

const TRUSTED = [{ id: "trusted-synthetic-source-41", explicit: "verified-source" as const }];
const CLEAN = { evidenceId: "trusted-synthetic-source-41", explicit: "verified-source" };
const JOURNAL = "JOURNAL_PRIVATE_BODY";

test("a trusted record is the only verified source", () => {
  assert.equal(TRUSTED_SOURCE_EVIDENCE.length, 0);
  const shown = classifyCardText({ text: "Checked wording.", claim: CLEAN, trusted: TRUSTED });
  assert.equal(shown.label, "Verified source");
  assert.equal(shown.kind, "verified-source");
  assert.equal(shown.text, "Checked wording.");
  assert.equal(shown.generated, "");
  assert.equal(classifyCardText({ text: "Checked wording.", claim: CLEAN }).label, "Unverified");
});

test("a user note stays a note even when it looks like a source or a draft", () => {
  const note = classifyUserNote(`Source: https://example.invalid/waite\n\n[PERSONALIZED CONTEXT — The Dance]\n${JOURNAL}`);
  assert.equal(note.label, "User note");
  assert.equal(note.kind, "user-note");
  assert.equal(note.text.includes(JOURNAL), true);
  const asCard = classifyCardText({ text: note.text });
  assert.equal(asCard.label, "Unverified");
  assert.equal(asCard.kind, "unverified");
  assert.notEqual(asCard.label, "User note");
});

test("an explicit generated marker is generated text and does not replace the stored line", () => {
  const raw = "Stored line.\n\n[PERSONALIZED CONTEXT — The Dance]\nGenerated line. This is the source.";
  const shown = classifyCardText({ text: raw, claim: CLEAN, trusted: TRUSTED });
  assert.equal(shown.label, "Verified source");
  assert.equal(shown.text, "Stored line.");
  assert.equal(shown.generated, "Generated line. This is the source.");
  assert.equal(shown.affinity, "The Dance");
  assert.equal(raw.includes("Stored line."), true);
  assert.equal(shown.text.includes("Generated line"), false);
  assert.equal(shown.generated.includes("Verified source"), false);
});

test("titles, links, imports, legacy blanks, and model text stay unverified", () => {
  const wording = "Source: A. E. Waite, The Pictorial Key to the Tarot. https://example.invalid/waite";
  const cases = [
    undefined,
    null,
    {},
    { title: "The Pictorial Key" },
    { url: "https://example.invalid/waite" },
    { imported: true },
    { legacy: true },
    { aiText: true, evidenceId: TRUSTED[0].id, explicit: "verified-source" },
    { evidenceId: TRUSTED[0].id, explicit: "verified-source", url: "https://example.invalid/waite" },
    { evidenceId: TRUSTED[0].id, explicit: "verified-source", title: "The Pictorial Key" },
    { evidenceId: "not-a-record", explicit: "verified-source" },
    { evidenceId: TRUSTED[0].id, explicit: "recorded-link" },
  ];
  for (const claim of cases) {
    const shown = classifyCardText({ text: wording, claim, trusted: TRUSTED });
    assert.equal(shown.label, "Unverified", JSON.stringify(claim));
    assert.equal(shown.kind, "unverified");
    assert.equal(shown.text, wording);
    assert.equal(shown.generated, "");
    assert.equal(claimIsVerified(claim, TRUSTED), false);
  }
  assert.equal(classifyCardText({ text: "" }).label, "Unverified");
  assert.equal(classifyCardText({ text: "   ", claim: CLEAN, trusted: TRUSTED }).label, "Unverified");
  assert.equal(classifyCardText({ text: "   ", claim: CLEAN, trusted: TRUSTED }).text.trim(), "");
});

test("the classifier does not read a journal", () => {
  const source = readFileSync(new URL("./detail-provenance.ts", import.meta.url), "utf8");
  const view = readFileSync(new URL("../../components/card-detail-text.tsx", import.meta.url), "utf8");
  assert.equal(source.includes("journal"), false);
  assert.equal(view.includes("useJournal"), false);
  assert.equal(view.includes(JOURNAL), false);
  assert.equal(existsSync(new URL("../../../public/detail-provenance.html", import.meta.url)), false);
  const table = readFileSync(new URL("../../components/reading-table.tsx", import.meta.url), "utf8");
  assert.equal(table.includes('uppercase">Canonical'), false);
  assert.equal(table.includes("function splitMeaning"), true);
});

test("a synthetic detail labels source, note, generated text, and the uncertain cases", { timeout: 180000 }, async () => {
  const root = new URL("../../../", import.meta.url).pathname;
  const previewBefore = await portCode(8080);
  let server: ViteDevServer | null = null;
  let browser: Browser | null = null;
  const errors: string[] = [];
  try {
    server = await createServer({
      root,
      configFile: new URL("../../../vite.config.ts", import.meta.url).pathname,
      server: { host: "127.0.0.1", port: 8098, strictPort: true, cors: true },
    });
    if (server.config.server.port !== 8098) throw new Error(`refusing to listen on port ${server.config.server.port}`);
    server.middlewares.stack.unshift({
      route: "",
      handle(req, res, next) {
        const path = req.url?.split("?")[0];
        if (path !== "/__detail-provenance.html") return next();
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.setHeader("cache-control", "no-store");
        res.end(fixtureHtml());
      },
    });
    await server.listen();
    const address = server.httpServer?.address();
    const bound = typeof address === "object" && address ? address.port : 0;
    if (bound !== 8098) throw new Error(`isolated vite bound ${bound}, not 8098`);
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 320, height: 640 } });
    page.on("pageerror", (err) => errors.push(err.message));
    await page.goto("http://127.0.0.1:8098/__detail-provenance.html", { waitUntil: "domcontentloaded", timeout: 60000 });
    try {
      await page.waitForSelector("[data-detail-fixture=synthetic]", { timeout: 20000 });
    } catch (err) {
      throw new Error(`${err instanceof Error ? err.message : String(err)}; pageerrors: ${errors.join(" | ") || "none"}`);
    }
    const tree = await page.locator("main").ariaSnapshot();
    assert.match(tree, /Verified source/);
    assert.match(tree, /Unverified/);
    assert.match(tree, /Generated text/);
    assert.match(tree, /User note/);
    assert.equal(tree.includes(JOURNAL), false);
    const verified = await page.locator("[data-case=verified]").innerText();
    assert.match(verified, /Verified source/);
    assert.match(verified, /Checked wording\./);
    assert.equal(verified.includes("Generated text"), false);
    const ambiguous = await page.locator("[data-case=ambiguous]").innerText();
    assert.match(ambiguous, /Unverified/);
    assert.match(ambiguous, /Provenance is not recorded/);
    assert.equal(ambiguous.includes("Verified source"), false);
    const generated = await page.locator("[data-case=generated]").innerText();
    assert.match(generated, /Unverified/);
    assert.match(generated, /Stored line\./);
    assert.match(generated, /Generated text/);
    assert.match(generated, /Generated line\. This is the source\./);
    assert.match(generated, /Generated text is not a source/);
    assert.match(generated, /The card text above is unchanged/);
    assert.equal(generated.includes("Verified source"), false);
    assert.equal(generated.includes("[PERSONALIZED"), false);
    const missing = await page.locator("[data-case=missing]").innerText();
    assert.match(missing, /Unverified/);
    assert.match(missing, /No text is recorded/);
    assert.equal(missing.includes("User note"), false);
    assert.equal(missing.includes("Generated text"), false);
    for (const label of ["Verified source", "Unverified", "Generated text", "User note"]) {
      const box = await page.getByText(label, { exact: true }).first().boundingBox();
      assert.ok(box && box.width > 0 && box.x >= 0 && box.x + box.width <= 320, label);
    }
    const note = page.getByLabel("User note");
    await note.focus();
    assert.equal(await note.inputValue(), "A note kept on the card.");
    await page.keyboard.press("Control+a");
    await page.keyboard.type("x");
    assert.equal(await note.inputValue(), "x");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => document.activeElement?.id), "detail-note");
    assert.equal(errors.length, 0, errors.join(" | "));
    const stray = await page.evaluate(() => document.body.innerText.includes("JOURNAL_PRIVATE_BODY"));
    assert.equal(stray, false);
  } finally {
    await browser?.close();
    await server?.close();
  }
  assert.equal(await portCode(8098), 0);
  assert.equal(await portCode(8080), previewBefore);
});

test("the detail fixture is not in the production build", { timeout: 180000 }, async () => {
  const root = new URL("../../../", import.meta.url).pathname;
  const out = join(tmpdir(), `detail-provenance-build-${process.pid}`);
  const vercel = join(root, ".vercel");
  const hadVercel = existsSync(vercel);
  rmSync(out, { recursive: true, force: true });
  try {
    await viteBuild(root, out);
    const staticDir = join(vercel, "output");
    assert.equal(existsSync(staticDir), true, "production output was not written to .vercel/output");
    const files = walk(staticDir);
    if (existsSync(out)) files.push(...walk(out));
    assert.equal(files.some((file) => file.endsWith("detail-provenance.html")), false);
    assert.equal(files.some((file) => file.includes("detail-provenance-mount")), false);
    for (const file of files) {
      if (!/\.(html|js|mjs|css|txt|json)$/.test(file)) continue;
      const text = readFileSync(file, "utf8");
      assert.equal(text.includes("__detail-provenance"), false, file);
      assert.equal(text.includes("trusted-synthetic-source-41"), false, file);
      assert.equal(text.includes("localStorage.clear"), false, file);
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
    if (!hadVercel) rmSync(vercel, { recursive: true, force: true });
  }
});

function fixtureHtml() {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Detail provenance</title>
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
  <script type="module" src="/scripts/detail-provenance-mount.tsx"></script>
</body>
</html>`;
  assert.equal(html.includes("localStorage.clear"), false);
  assert.equal(html.includes(JOURNAL), false);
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
