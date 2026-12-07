#!/usr/bin/env node
/**
 * Ensure public/cards/catalog exists and is web-sized for the build.
 * Local machines already have the optimized catalog.
 * On the Vercel/Grok publish build it is excluded from the upload
 * (to stay under the 100MB source limit) and is fetched from GitHub,
 * then re-encoded to the web size used locally.
 */
import { existsSync, mkdirSync, rmSync, statSync, readdirSync } from "node:fs";
import { execSync } from "node:child_process";
import { join, extname } from "node:path";
import sharp from "sharp";

const catalogDir = join(process.cwd(), "public/cards/catalog");
const marker = join(catalogDir, "rider-waite-smith/back.jpg");

function isPresentAndOptimized() {
  if (!existsSync(marker)) return false;
  try {
    const size = statSync(marker).size;
    return size > 5000 && size < 200000; // local optimized files are ~60-100KB
  } catch {
    return false;
  }
}

if (isPresentAndOptimized()) {
  console.log("[ensure-catalog] optimized catalog already present, skipping");
  process.exit(0);
}

console.log("[ensure-catalog] fetching catalog from GitHub…");

const tmp = "/tmp/velomere-catalog-fetch";
rmSync(tmp, { recursive: true, force: true });
mkdirSync(tmp, { recursive: true });

try {
  execSync(
    `curl -fsSL https://github.com/jacetravis/velomere/archive/refs/heads/main.tar.gz | tar -xz -C ${tmp} --strip-components=1`,
    { stdio: "inherit", timeout: 300000 }
  );

  const src = join(tmp, "public/cards/catalog");
  if (!existsSync(src)) throw new Error("catalog not found in archive");

  mkdirSync(join(process.cwd(), "public/cards"), { recursive: true });
  rmSync(catalogDir, { recursive: true, force: true });
  execSync(`cp -a ${src} ${catalogDir}`, { stdio: "inherit" });

  console.log("[ensure-catalog] optimizing catalog images…");
  const files = [];
  function walk(dir) {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, name.name);
      if (name.isDirectory()) walk(p);
      else if (/\.(jpe?g|png)$/i.test(name.name)) files.push(p);
    }
  }
  walk(catalogDir);

  let done = 0;
  for (const file of files) {
    const orig = statSync(file).size;
    const ext = extname(file).toLowerCase();
    let buf;
    if (ext === ".png") {
      buf = await sharp(file).png({ quality: 80, compressionLevel: 9 }).toBuffer();
    } else {
      buf = await sharp(file).jpeg({ quality: 75, mozjpeg: true }).toBuffer();
    }
    if (buf.length < orig) {
      await sharp(buf).toFile(file); // overwrite
    }
    done++;
    if (done % 100 === 0) console.log(`[ensure-catalog] optimized ${done}/${files.length}`);
  }
  console.log(`[ensure-catalog] finished optimizing ${files.length} images`);
} catch (err) {
  console.error("[ensure-catalog] failed:", err.message);
  process.exit(1);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
