/**
 * Fingerprint the files this app bundles, and name a Git commit only when
 * those exact bytes are that commit.
 *
 *   node scripts/build-id.mjs
 *   node scripts/build-id.mjs --rev <commit>
 *
 * Compare the printout with Settings → Build. This does not ask a remote.
 * If Git metadata is missing, or the working tree differs from HEAD, the
 * source revision is unavailable and the fingerprint still identifies the bytes.
 *
 * The display labels match src/lib/build-id.ts. Keep the two together.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { pathToFileURL } from "node:url";

export const BUILD_ID_MODULE_ID = "virtual:velomere-build-id";

const ROOT_FILES = new Set([
  "eslint.config.mjs",
  "package-lock.json",
  "package.json",
  "startup.sh",
  "tsconfig.json",
  "vite.config.ts",
]);

const ROOT_DIRS = new Set(["migrations", "public", "scripts", "server", "src", "velomere-crystal"]);

const SKIP_DIR = new Set(["node_modules", ".git", "dist", ".output", ".nitro", ".tanstack", ".vercel", "coverage"]);

const FINGERPRINT = /^[a-f0-9]{64}$/;
const REVISION = /^[0-9a-f]{40}$/;

export function buildIdPathIncluded(rel) {
  if (!rel || rel.startsWith("/") || rel.includes("\0") || rel.includes("\\")) return false;
  const parts = rel.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || SKIP_DIR.has(part))) return false;
  if (ROOT_FILES.has(rel)) return true;
  const top = parts[0];
  return ROOT_DIRS.has(top);
}

export function fingerprintBytes(entries) {
  const sorted = [...entries].sort((left, right) => (left.path < right.path ? -1 : left.path > right.path ? 1 : 0));
  const hash = createHash("sha256");
  let previous = null;
  for (const entry of sorted) {
    if (entry.path === previous) throw new Error(`Duplicate build id path: ${entry.path}`);
    previous = entry.path;
    hash.update(entry.mode ?? "100644");
    hash.update("\0");
    hash.update(entry.path);
    hash.update("\0");
    hash.update(entry.bytes);
    hash.update("\0");
  }
  return hash.digest("hex");
}

export function buildIdView(identity) {
  const fingerprint = typeof identity?.fingerprint === "string" && FINGERPRINT.test(identity.fingerprint) ? identity.fingerprint : null;
  const revision = typeof identity?.revision === "string" && REVISION.test(identity.revision) ? identity.revision : null;
  const fingerprintLabel = fingerprint ?? "unavailable";
  const revisionLabel = revision ?? "unavailable";
  return {
    fingerprintLabel,
    revisionLabel,
    copyText: `fingerprint: ${fingerprintLabel}\nsource revision: ${revisionLabel}`,
  };
}

export function renderBuildIdModule(identity) {
  return `export const buildIdentity = ${JSON.stringify({
    fingerprint: identity?.fingerprint ?? null,
    revision: identity?.revision ?? null,
  })};\n`;
}

function runGit(root, args, input) {
  const result = spawnSync("git", args, {
    cwd: root,
    input,
    maxBuffer: 512 * 1024 * 1024,
    windowsHide: true,
  });
  if (result.status !== 0) return null;
  return result.stdout ?? Buffer.alloc(0);
}

function normalizeSha(buffer) {
  const text = buffer?.toString("utf8").trim().toLowerCase() ?? "";
  return REVISION.test(text) ? text : null;
}

function workingEntries(root) {
  const entries = [];
  const walk = (dir) => {
    let listed;
    try {
      listed = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of listed) {
      if (SKIP_DIR.has(entry.name)) continue;
      const abs = join(dir, entry.name);
      const rel = relative(root, abs).split(sep).join("/");
      if (entry.isDirectory()) {
        if (dir === root && !ROOT_DIRS.has(entry.name)) continue;
        if (!buildIdPathIncluded(rel)) continue;
        walk(abs);
        continue;
      }
      if (!buildIdPathIncluded(rel)) continue;
      let info;
      try {
        info = lstatSync(abs);
      } catch {
        continue;
      }
      if (info.isSymbolicLink()) {
        entries.push({ path: rel, mode: "120000", bytes: Buffer.from(readlinkSync(abs), "utf8") });
        continue;
      }
      if (!info.isFile()) continue;
      const mode = (info.mode & 0o111) !== 0 ? "100755" : "100644";
      entries.push({ path: rel, mode, bytes: readFileSync(abs) });
    }
  };
  walk(root);
  return entries;
}

function revisionEntries(root, sha) {
  const listed = runGit(root, ["ls-tree", "-r", "-z", sha]);
  if (!listed) return null;
  const records = listed.toString("utf8").split("\0").filter(Boolean);
  const blobs = [];
  for (const record of records) {
    const tab = record.indexOf("\t");
    if (tab < 0) return null;
    const [mode, type, object] = record.slice(0, tab).split(" ");
    const path = record.slice(tab + 1);
    if (type !== "blob" || !buildIdPathIncluded(path)) continue;
    blobs.push({ path, mode, object });
  }
  if (!blobs.length) return [];
  const payload = runGit(root, ["cat-file", "--batch"], Buffer.from(blobs.map((item) => `${item.object}\n`).join("")));
  if (!payload) return null;
  const entries = [];
  let offset = 0;
  for (const blob of blobs) {
    const newline = payload.indexOf(0x0a, offset);
    if (newline < 0) return null;
    const header = payload.subarray(offset, newline).toString("utf8");
    const match = /^[0-9a-f]{40} blob (\d+)$/.exec(header);
    if (!match) return null;
    const size = Number(match[1]);
    const start = newline + 1;
    const end = start + size;
    if (end > payload.length) return null;
    entries.push({ path: blob.path, mode: blob.mode, bytes: payload.subarray(start, end) });
    offset = end + 1;
  }
  return entries;
}

export function resolveBuildIdentity(root, options = {}) {
  if (options.rev) {
    const sha = normalizeSha(runGit(root, ["rev-parse", "--verify", `${options.rev}^{commit}`]));
    const entries = sha ? revisionEntries(root, sha) : null;
    if (!sha || !entries) return { fingerprint: null, revision: null };
    return { fingerprint: fingerprintBytes(entries), revision: sha };
  }
  const fingerprint = fingerprintBytes(workingEntries(root));
  const head = normalizeSha(runGit(root, ["rev-parse", "HEAD"]));
  if (!head) return { fingerprint, revision: null };
  const committed = revisionEntries(root, head);
  if (!committed) return { fingerprint, revision: null };
  const committedFingerprint = fingerprintBytes(committed);
  return { fingerprint, revision: committedFingerprint === fingerprint ? head : null };
}

export function buildIdPlugin(root = process.cwd()) {
  const resolved = "\0virtual:velomere-build-id";
  let cached = null;
  return {
    name: "velomere-build-id",
    resolveId(id) {
      if (id === BUILD_ID_MODULE_ID) return resolved;
    },
    load(id) {
      if (id !== resolved) return null;
      cached ??= resolveBuildIdentity(root);
      return renderBuildIdModule(cached);
    },
  };
}

function printIdentity(root, rev) {
  const identity = resolveBuildIdentity(root, rev ? { rev } : {});
  process.stdout.write(`${buildIdView(identity).copyText}\n`);
  if (!identity.fingerprint) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const flag = process.argv.indexOf("--rev");
  const rev = flag >= 0 ? process.argv[flag + 1] : "";
  if (flag >= 0 && !rev) {
    process.stderr.write("Pass a commit after --rev.\n");
    process.exitCode = 1;
  } else {
    printIdentity(process.cwd(), rev);
  }
}
