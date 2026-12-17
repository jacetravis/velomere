import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { unzipSync } from "fflate";
import { importDeckFile } from "./zip.ts";

const zip = new Uint8Array(readFileSync(new URL("./fixtures/ttos-chromatic-calibration-v2.zip", import.meta.url)));

function pngSize(bytes: Uint8Array) {
  assert.equal(String.fromCharCode(...bytes.subarray(1, 4)), "PNG");
  const type = String.fromCharCode(...bytes.subarray(12, 16));
  assert.equal(type, "IHDR");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

test("chromatic calibration v2 imports without rewriting the packaged art", async () => {
  const opened = await importDeckFile(zip);
  assert.deepEqual(opened.warnings, []);
  assert.equal(opened.cards.length, 38);
  assert.deepEqual(opened.cards.map((card) => card.sortOrder), Array.from({ length: 38 }, (_, index) => index + 1));
  assert.equal(opened.cards.some((card) => !card.image), false);
  assert.equal(opened.cards.some((card) => !card.learnUrl.startsWith("https://")), false);
  assert.deepEqual(opened.cards.slice(0, 3).map((card) => [card.name, card.suit]), [
    ["Upper Panel Color Reference", "reference"],
    ["Black", "grayscale"],
    ["Charcoal", "grayscale"],
  ]);
  assert.equal(opened.cards[25]?.name, "Pure Red");
  assert.equal(opened.cards[37]?.name, "Lavender Gray");
  const settings = opened.settings;
  assert.ok(settings);
  assert.equal(settings.edge, 100);
  assert.equal(settings.edgeColor, 0);
  assert.equal(settings.edgeSat, 0);
  assert.equal(settings.edgeLight, 50);
  assert.equal(settings.cardThickness, 75);
  assert.equal(settings.cardRadius, 0);
  assert.equal(settings.cardWidth, 74);
  assert.equal(settings.cardLength, 74);
  assert.equal(settings.cardLocked, true);
  assert.equal(settings.cardTemplate, "long-oracle");
  assert.equal(settings.cardBack?.name, "card-back.png");
  for (const suit of ["reference", "grayscale", "classic color", "vivid color", "chromatic neutrals"]) {
    assert.equal(settings.customSuits.includes(suit), true, suit);
  }
  const files = unzipSync(zip);
  const images = Object.entries(files).filter(([name]) => name.startsWith("images/") && name.endsWith(".png"));
  assert.equal(images.length, 38);
  for (const [name, bytes] of images) {
    const size = pngSize(bytes);
    assert.deepEqual(size, { width: 1200, height: 1800 }, name);
    assert.equal(Buffer.from(bytes).includes(Buffer.from("iCCP")), true, name);
  }
  const back = pngSize(files["back/card-back.png"]);
  assert.deepEqual(back, { width: 1200, height: 1800 });
  const catalog = readFileSync(new URL("./library-cards.json", import.meta.url), "utf8");
  assert.match(catalog, /"slug":"ttos-chromatic-calibration"/);
  assert.equal(catalog.includes("chromatic-calibration-v2"), false);
});
