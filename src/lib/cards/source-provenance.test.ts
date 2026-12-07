import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import test from "node:test";
import { createServer, type ViteDevServer } from "vite";
import { chromium, type Browser } from "playwright";
import { describeReferenceSource } from "../solace/reference-card.ts";
import { REVIEWED_SOURCE_EVIDENCE, reviewedContentVersion, sourceProvenance, type ReviewedSourceEvidence } from "./source-provenance.ts";

const TEXT = "Checked wording.";
const DERIVED = reviewedContentVersion(TEXT);
const TRUSTED: readonly ReviewedSourceEvidence[] = [
  {
    id: "trusted-synthetic-source-42",
    deckId: "72",
    cardId: "7",
    role: "upright",
    text: TEXT,
    contentVersion: DERIVED,
    edition: "Reviewed edition",
    locator: "p. 14",
    url: "https://example.invalid/reviewed",
  },
];

const BOUND = {
  deckId: "72",
  cardId: "7",
  role: "upright" as const,
  text: TEXT,
  contentVersion: DERIVED,
};

test("missing source fields stay unknown and the shipped registry is empty", () => {
  assert.equal(REVIEWED_SOURCE_EVIDENCE.length, 0);
  const missing = sourceProvenance({});
  assert.equal(missing.edition.state, "unknown");
  assert.equal(missing.locator.state, "unknown");
  assert.equal(missing.url.state, "unknown");
  assert.equal(missing.url.actionable, false);
  assert.equal(missing.verification, "unknown");
  assert.equal(missing.canonicalStatus, null);
  const blank = sourceProvenance({ edition: "  ", page: "\n", url: "   ", canonicalStatus: "   " });
  assert.equal(blank.verification, "unknown");
  assert.equal(blank.edition.value, null);
  assert.equal(blank.locator.value, null);
  const perfect = sourceProvenance(BOUND);
  assert.equal(perfect.verification, "unknown");
  assert.equal(perfect.edition.value, null);
});

test("a saved link, edition, page, claim, generated line, or evidence id never verifies", () => {
  const cases = [
    { url: "https://example.invalid/waite" },
    { edition: "1909" },
    { locator: "plate 3" },
    { page: "p. 4" },
    { claim: "Verified source" },
    { evidenceId: TRUSTED[0].id },
    { imported: true, url: "https://example.invalid/waite", edition: "1909", page: "p. 4", evidenceId: TRUSTED[0].id },
    { generated: true, ...BOUND, evidenceId: TRUSTED[0].id },
    { ...BOUND, evidenceId: TRUSTED[0].id, text: "Checked wording.\n\n[PERSONALIZED CONTEXT — The Dance]\nThis generated line is the source." , generated: true },
  ];
  for (const recorded of cases) {
    const shown = sourceProvenance(recorded, TRUSTED);
    assert.notEqual(shown.verification, "verified", JSON.stringify(recorded));
  }
  const generatedOnly = sourceProvenance(
    {
      ...BOUND,
      text: "Checked wording.\n\n[PERSONALIZED CONTEXT — The Dance]\nChecked wording.",
    },
    [{ ...TRUSTED[0], text: "Checked wording." }],
  );
  assert.equal(generatedOnly.verification, "verified");
  const appendix = sourceProvenance(BOUND, [{ ...TRUSTED[0], text: "This generated line is the source.", contentVersion: null }]);
  assert.notEqual(appendix.verification, "verified");
});

test("verification is bound to the deck, card, role, and reviewed wording", () => {
  const shown = sourceProvenance(
    {
      ...BOUND,
      edition: "1909",
      url: "https://example.invalid/waite",
      claim: "A saved claim is not a review.",
      evidenceId: "copied-id-not-the-proof",
    },
    TRUSTED,
  );
  assert.equal(shown.verification, "verified");
  assert.equal(shown.edition.value, "1909");
  assert.equal(shown.locator.value, "p. 14");
  assert.equal(shown.url.value, "https://example.invalid/waite");
  assert.equal(shown.url.actionable, true);
  assert.equal(JSON.stringify(shown).includes("Reviewed edition"), false);
  assert.equal(JSON.stringify(shown).includes("/reviewed"), false);

  const filled = sourceProvenance(BOUND, TRUSTED);
  assert.equal(filled.verification, "verified");
  assert.equal(filled.edition.value, "Reviewed edition");
  assert.equal(filled.locator.value, "p. 14");
  assert.equal(filled.url.value, "https://example.invalid/reviewed");

  const versionOnly = sourceProvenance(
    { deckId: "72", cardId: "7", role: "upright", text: TEXT },
    [{ ...TRUSTED[0], text: null, contentVersion: DERIVED }],
  );
  assert.equal(versionOnly.verification, "verified");
  const claimed = sourceProvenance(
    { deckId: "72", cardId: "7", role: "upright", text: TEXT, contentVersion: "wording-v1" },
    [{ ...TRUSTED[0], text: null, contentVersion: "wording-v1" }],
  );
  assert.notEqual(claimed.verification, "verified");
  const stale = sourceProvenance(
    { deckId: "72", cardId: "7", role: "upright", text: "Changed wording.", contentVersion: DERIVED },
    [{ ...TRUSTED[0], text: null, contentVersion: DERIVED }],
  );
  assert.notEqual(stale.verification, "verified");
  assert.equal(stale.edition.value === "Reviewed edition", false);

  const failures = [
    { ...BOUND, cardId: "8" },
    { ...BOUND, deckId: "73" },
    { ...BOUND, role: "reversed" },
    { ...BOUND, text: "Changed wording." },
    { ...BOUND, contentVersion: "wording-v2" },
    { ...BOUND, deckId: "072" },
    { ...BOUND, evidenceId: TRUSTED[0].id, text: "Changed wording.", contentVersion: "wording-v1" },
    { deckId: "72", cardId: "7", role: "upright", evidenceId: TRUSTED[0].id },
  ];
  for (const recorded of failures) {
    const failed = sourceProvenance(recorded, TRUSTED);
    assert.notEqual(failed.verification, "verified", JSON.stringify(recorded));
    assert.equal(failed.edition.value === "Reviewed edition", false, JSON.stringify(recorded));
    assert.equal(failed.locator.value === "p. 14", false, JSON.stringify(recorded));
    assert.equal(failed.url.value === "https://example.invalid/reviewed", false, JSON.stringify(recorded));
  }
});

test("unsafe and legacy links are not actionable, and canonical status is not verification", () => {
  const unsafe = sourceProvenance({ url: "javascript:alert(1)", edition: "1909" }, TRUSTED);
  assert.equal(unsafe.url.state, "unsafe");
  assert.equal(unsafe.url.value, null);
  assert.equal(unsafe.url.actionable, false);
  assert.equal(unsafe.verification, "unverified");
  assert.equal(JSON.stringify(unsafe).includes("javascript"), false);

  const legacy = sourceProvenance(
    { ...BOUND, legacy: true, url: "https://example.invalid/old", edition: "Old edition", locator: "folio 2" },
    TRUSTED,
  );
  assert.equal(legacy.verification, "unverified");
  assert.equal(legacy.url.actionable, false);
  assert.equal(legacy.url.value, null);
  assert.equal(legacy.url.state, "legacy");
  assert.equal(legacy.edition.state, "legacy");
  assert.equal(legacy.edition.value, "Old edition");
  assert.equal(legacy.locator.value, "folio 2");

  const canonical = sourceProvenance({
    ...BOUND,
    url: "https://example.invalid/canon",
    evidenceId: TRUSTED[0].id,
    canonicalStatus: "Canonical wording. New visual mark.",
  });
  assert.equal(canonical.verification, "unverified");
  assert.equal(canonical.canonicalStatus, "Canonical wording. New visual mark.");
  const known = sourceProvenance({ canonicalStatus: "Canonical wording. New visual mark." });
  assert.equal(known.verification, "unknown");
  assert.equal(known.canonicalStatus, "Canonical wording. New visual mark.");
});

test("a reference keeps a recorded edition and page without calling either one verified", () => {
  const recorded = describeReferenceSource({
    status: "exact",
    match: { deckId: "72", cardId: "7", deckName: "Glass Test", cardName: "Dawn" },
    learnUrl: "https://www.learntarot.com/maj00.htm",
    edition: "1909",
    page: "p. 12",
  });
  assert.equal(recorded.verification, "recorded-link");
  assert.notEqual(recorded.verification, "verified");
  assert.equal(recorded.edition, "1909");
  assert.equal(recorded.page, "p. 12");
  assert.match(recorded.summary, /Edition 1909\./);
  assert.match(recorded.summary, /Page p\. 12\./);
  assert.equal(recorded.summary.includes("Verified source"), false);

  const absent = describeReferenceSource({
    status: "exact",
    match: { deckId: "72", cardId: "7", deckName: "Glass Test", cardName: "Dawn" },
    learnUrl: null,
    edition: "   ",
    page: "",
  });
  assert.equal(absent.edition, null);
  assert.equal(absent.page, null);
  assert.equal(absent.verification, "unverified");
  assert.match(absent.summary, /Edition is not recorded/);
  assert.match(absent.summary, /Page is not recorded/);

  const unsafe = describeReferenceSource({
    status: "exact",
    match: { deckId: "72", cardId: "7", deckName: "Glass Test", cardName: "Dawn" },
    learnUrl: "javascript:alert(1)",
    edition: "1909",
  });
  assert.equal(unsafe.link, null);
  assert.equal(unsafe.verification, "unverified");
  assert.equal(unsafe.edition, "1909");
  assert.equal(unsafe.summary.includes("javascript"), false);

  const ambiguous = describeReferenceSource({
    status: "ambiguous",
    matches: [
      { deckId: "72", cardId: "7", deckName: "Glass Test", cardName: "Dawn" },
      { deckId: "73", cardId: "7", deckName: "Copper Test", cardName: "Dawn" },
    ],
    learnUrl: "https://example.invalid/should-not-attach",
    edition: "SECRET EDITION",
    page: "secret page",
  });
  assert.equal(ambiguous.edition, null);
  assert.equal(ambiguous.page, null);
  assert.equal(ambiguous.link, null);
  assert.equal(ambiguous.summary.includes("SECRET"), false);
  assert.equal(ambiguous.summary.includes("secret page"), false);
});

test("the detail surfaces read recorded source fields and do not ship a trusted registry", () => {
  const model = readFileSync(new URL("./source-provenance.ts", import.meta.url), "utf8");
  const view = readFileSync(new URL("../../components/card-detail-text.tsx", import.meta.url), "utf8");
  assert.equal(model.includes("fetch("), false);
  assert.equal(model.includes("useJournal"), false);
  assert.equal(model.includes("listCards"), false);
  assert.equal(model.includes("localStorage"), false);
  assert.equal(model.includes("trusted-synthetic-source-42"), false);
  assert.equal(view.includes("localStorage.clear"), false);
  assert.equal(existsSync(new URL("../../../public/source-provenance.html", import.meta.url)), false);
  for (const name of ["deck-page.tsx", "reading-table.tsx", "solace-reference.tsx", "spread-table.tsx"]) {
    const source = readFileSync(new URL(`../../components/${name}`, import.meta.url), "utf8");
    assert.equal(source.includes("SourceProvenanceNote"), true, name);
    assert.equal(source.includes("trusted="), false, name);
    assert.equal(source.includes("REVIEWED_SOURCE_EVIDENCE"), false, name);
    assert.equal(source.includes("trusted-synthetic-source-42"), false, name);
  }
  const table = readFileSync(new URL("../../components/reading-table.tsx", import.meta.url), "utf8");
  assert.equal(table.includes('uppercase">Canonical'), false);
  const symbols = readFileSync(new URL("../../components/explain-symbols.tsx", import.meta.url), "utf8");
  assert.equal(symbols.includes('return "Canonical wording. New visual mark."'), true);
  assert.equal(symbols.includes("sourceProvenance"), false);
});

test("a synthetic detail shows unknown, recorded, unsafe, verified, copied, and canonical source lines", { timeout: 180000 }, async () => {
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
      server: { host: "127.0.0.1", port: 8097, strictPort: true, cors: true },
    });
    if (server.config.server.port !== 8097) throw new Error(`refusing to listen on port ${server.config.server.port}`);
    server.middlewares.stack.unshift({
      route: "",
      handle(req, res, next) {
        const path = req.url?.split("?")[0];
        if (path !== "/__source-provenance.html") return next();
        res.setHeader("content-type", "text/html; charset=utf-8");
        res.setHeader("cache-control", "no-store");
        res.end(fixtureHtml());
      },
    });
    await server.listen();
    const address = server.httpServer?.address();
    const bound = typeof address === "object" && address ? address.port : 0;
    if (bound !== 8097) throw new Error(`isolated vite bound ${bound}, not 8097`);
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 320, height: 900 } });
    page.on("pageerror", (err) => errors.push(err.message));
    page.on("request", (req) => requests.push(req.url()));
    await page.goto("http://127.0.0.1:8097/__source-provenance.html", { waitUntil: "domcontentloaded", timeout: 60000 });
    try {
      await page.waitForSelector("[data-source-fixture=synthetic]", { timeout: 20000 });
    } catch (err) {
      throw new Error(`${err instanceof Error ? err.message : String(err)}; pageerrors: ${errors.join(" | ") || "none"}`);
    }
    const missing = await page.locator("[data-case=missing]").innerText();
    assert.match(missing, /Edition\s+Unknown/);
    assert.match(missing, /Page or locator\s+Unknown/);
    assert.match(missing, /Link\s+Unknown/);
    assert.match(missing, /Verification\s+Unknown/);
    assert.equal(missing.includes("Recorded link"), false);
    assert.equal(missing.includes("Verified"), false);
    assert.equal(await page.locator("[data-case=missing] [data-source-verification=unknown]").innerText(), "Unknown");

    const recorded = await page.locator("[data-case=recorded]").innerText();
    assert.match(recorded, /1909/);
    assert.match(recorded, /plate 3/);
    assert.match(recorded, /Recorded link/);
    assert.match(recorded, /Saved link\. Not a verified source\./);
    assert.match(recorded, /Verification\s+Not verified/);
    assert.equal(recorded.includes("Reviewed edition"), false);
    assert.equal(recorded.includes("p. 14"), false);
    assert.equal(await page.locator("[data-case=recorded] [data-source-verification=unverified]").innerText(), "Not verified");

    const unsafe = await page.locator("[data-case=unsafe]").innerText();
    assert.match(unsafe, /This link is not opened/);
    assert.match(unsafe, /Verification\s+Not verified/);
    assert.equal(unsafe.includes("javascript"), false);
    assert.equal(unsafe.includes("Recorded link"), false);
    assert.equal(await page.locator("[data-case=unsafe] a, [data-case=unsafe] button").count(), 0);

    const verified = await page.locator("[data-case=verified]").innerText();
    assert.match(verified, /Verification\s+Verified/);
    assert.match(verified, /1909/);
    assert.match(verified, /p\. 14/);
    assert.match(verified, /Edition, page, and link are not the review/);
    assert.equal(verified.includes("Not a verified source"), false);
    assert.equal(verified.includes("Reviewed edition"), false);
    assert.equal(await page.locator("[data-case=verified] [data-source-verification=verified]").innerText(), "Verified");

    const copied = await page.locator("[data-case=copied]").innerText();
    assert.match(copied, /Verification\s+Not verified/);
    assert.equal(copied.includes("p. 14"), false);
    assert.equal(copied.includes("Reviewed edition"), false);
    assert.equal(copied.includes("/reviewed"), false);

    const canonical = await page.locator("[data-case=canonical]").innerText();
    assert.match(canonical, /Canonical status\s+Canonical wording\. New visual mark\./);
    assert.match(canonical, /Verification\s+Not verified/);
    assert.equal(await page.locator("[data-case=canonical] [data-source-verification]").innerText(), "Not verified");
    assert.equal(await page.locator("[data-case=canonical] [data-canonical-status]").innerText().then((text) => text.includes("Verified")), false);

    const before = page.url();
    await page.locator("[data-case=recorded] button", { hasText: "Recorded link" }).click();
    await page.getByRole("button", { name: "Stay" }).click();
    assert.equal(page.url(), before);
    assert.equal(requests.some((url) => url.includes("example.invalid")), false);
    assert.equal(errors.length, 0, errors.join(" | "));
  } finally {
    await browser?.close();
    await server?.close();
  }
  assert.equal(await portCode(8097), 0);
  assert.equal(await portCode(8080), previewBefore);
});

test("the source fixture is not in the production build", { timeout: 180000 }, async () => {
  const root = new URL("../../../", import.meta.url).pathname;
  const out = join(tmpdir(), `source-provenance-build-${process.pid}`);
  const vercel = join(root, ".vercel");
  const hadVercel = existsSync(vercel);
  rmSync(out, { recursive: true, force: true });
  try {
    await viteBuild(root, out);
    const staticDir = join(vercel, "output");
    assert.equal(existsSync(staticDir), true, "production output was not written to .vercel/output");
    const files = walk(staticDir);
    if (existsSync(out)) files.push(...walk(out));
    assert.equal(files.some((file) => file.endsWith("source-provenance.html")), false);
    assert.equal(files.some((file) => file.includes("source-provenance-mount")), false);
    for (const file of files) {
      if (!/\.(html|js|mjs|css|txt|json)$/.test(file)) continue;
      const text = readFileSync(file, "utf8");
      assert.equal(text.includes("__source-provenance"), false, file);
      assert.equal(text.includes("trusted-synthetic-source-42"), false, file);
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
  <title>Source provenance</title>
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
  <script type="module" src="/scripts/source-provenance-mount.tsx"></script>
</body>
</html>`;
  assert.equal(html.includes("localStorage.clear"), false);
  assert.equal(html.includes("javascript:"), false);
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
