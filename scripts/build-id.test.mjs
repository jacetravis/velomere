import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  buildIdPathIncluded,
  buildIdView,
  fingerprintBytes,
  renderBuildIdModule,
  resolveBuildIdentity,
} from "./build-id.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));

function git(dir, args) {
  return execFileSync("git", ["-c", "user.name=Build Id", "-c", "user.email=build-id@example.com", "-c", "commit.gpgsign=false", ...args], {
    cwd: dir,
    stdio: ["ignore", "pipe", "pipe"],
  }).toString("utf8").trim();
}

test("different source bytes get different fingerprints, and order does not", () => {
  const first = fingerprintBytes([
    { path: "src/a.ts", mode: "100644", bytes: Buffer.from("one") },
    { path: "src/b.ts", mode: "100644", bytes: Buffer.from("two") },
  ]);
  const reversed = fingerprintBytes([
    { path: "src/b.ts", mode: "100644", bytes: Buffer.from("two") },
    { path: "src/a.ts", mode: "100644", bytes: Buffer.from("one") },
  ]);
  const changed = fingerprintBytes([
    { path: "src/a.ts", mode: "100644", bytes: Buffer.from("one") },
    { path: "src/b.ts", mode: "100644", bytes: Buffer.from("three") },
  ]);
  assert.equal(first, reversed);
  assert.notEqual(first, changed);
  assert.match(first, /^[a-f0-9]{64}$/);
});

test("a missing or malformed revision is unavailable and is not replaced with a sample", () => {
  const missing = buildIdView({ fingerprint: "a".repeat(64), revision: null });
  assert.equal(missing.revisionLabel, "unavailable");
  assert.match(missing.copyText, /^fingerprint: a{64}\nsource revision: unavailable$/);
  const bogus = buildIdView({ fingerprint: "latest", revision: "main" });
  assert.equal(bogus.fingerprintLabel, "unavailable");
  assert.equal(bogus.revisionLabel, "unavailable");
  assert.equal(bogus.copyText.includes("0000000"), false);
  const moduleText = renderBuildIdModule({ fingerprint: "b".repeat(64), revision: null });
  assert.match(moduleText, /"revision":null/);
  assert.equal(moduleText.includes("6d5377e"), false);
});

test("the settings label matches the script label", () => {
  const sample = { fingerprint: "c".repeat(64), revision: "d".repeat(40) };
  const result = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", `
    import { buildIdView } from "./src/lib/build-id.ts";
    process.stdout.write(JSON.stringify(buildIdView(${JSON.stringify(sample)})));
  `], { cwd: root, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), buildIdView(sample));
});

test("paths outside the bundled source are not part of the fingerprint", () => {
  assert.equal(buildIdPathIncluded("src/lib/build-id.ts"), true);
  assert.equal(buildIdPathIncluded(".git/config"), false);
  assert.equal(buildIdPathIncluded("node_modules/react/index.js"), false);
  assert.equal(buildIdPathIncluded(".ssh/id_ed25519"), false);
  assert.equal(buildIdPathIncluded("../secrets.env"), false);
});

test("without Git, the fingerprint stands and the revision stays unavailable", () => {
  const dir = mkdtempSync(join(tmpdir(), "velomere-build-id-"));
  try {
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src", "app.ts"), "export const name = \"table\";\n");
    const identity = resolveBuildIdentity(dir);
    assert.match(identity.fingerprint, /^[a-f0-9]{64}$/);
    assert.equal(identity.revision, null);
    assert.equal(buildIdView(identity).revisionLabel, "unavailable");
    const again = resolveBuildIdentity(dir);
    assert.equal(again.fingerprint, identity.fingerprint);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("two local commits map to two fingerprints, and a dirty tree does not claim HEAD", () => {
  const dir = mkdtempSync(join(tmpdir(), "velomere-build-id-git-"));
  try {
    git(dir, ["init"]);
    mkdirSync(join(dir, "src"));
    writeFileSync(join(dir, "src", "app.ts"), "export const name = \"first\";\n");
    git(dir, ["add", "src/app.ts"]);
    git(dir, ["commit", "-m", "first"]);
    const first = git(dir, ["rev-parse", "HEAD"]);
    const firstId = resolveBuildIdentity(dir);
    assert.equal(firstId.revision, first);
    assert.equal(resolveBuildIdentity(dir, { rev: first }).fingerprint, firstId.fingerprint);

    writeFileSync(join(dir, "src", "app.ts"), "export const name = \"second\";\n");
    const dirty = resolveBuildIdentity(dir);
    assert.equal(dirty.revision, null);
    assert.notEqual(dirty.fingerprint, firstId.fingerprint);

    git(dir, ["add", "src/app.ts"]);
    git(dir, ["commit", "-m", "second"]);
    const second = git(dir, ["rev-parse", "HEAD"]);
    const secondId = resolveBuildIdentity(dir);
    assert.equal(secondId.revision, second);
    assert.notEqual(secondId.fingerprint, firstId.fingerprint);
    assert.equal(resolveBuildIdentity(dir, { rev: second }).fingerprint, secondId.fingerprint);
    assert.equal(resolveBuildIdentity(dir, { rev: "not-a-commit" }).fingerprint, null);
    assert.equal(resolveBuildIdentity(dir, { rev: "not-a-commit" }).revision, null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the speech commit and its parent are different bundled revisions", { timeout: 120_000 }, () => {
  const parent = "6d5377e78db6e702e08b42229bc6a80c01db4fd5";
  const speech = "73c814a37d7b42a09b7204fcad80c208e38b1bb9";
  const parentId = resolveBuildIdentity(root, { rev: parent });
  const speechId = resolveBuildIdentity(root, { rev: speech });
  assert.equal(parentId.revision, parent);
  assert.equal(speechId.revision, speech);
  assert.match(parentId.fingerprint, /^[a-f0-9]{64}$/);
  assert.notEqual(parentId.fingerprint, speechId.fingerprint);
  const source = readFileSync(fileURLToPath(new URL("./build-id.mjs", import.meta.url)), "utf8");
  assert.equal(source.includes("ls-remote"), false);
  assert.equal(source.includes(parent), false);
  assert.equal(source.includes(speech), false);
});
