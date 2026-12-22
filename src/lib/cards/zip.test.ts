import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { strToU8, zipSync } from "fflate";
import { EXAMPLE_DECK_ABOUT } from "./about.ts";
import { importDeckFile, parseCsv, readCardZip, readDeckArchive, readSpreadsheet, shownImportError, writeDeckZip } from "./zip.ts";

test("an svg saved with the wrong extension is still read as a picture", async () => {
  const svg = strToU8(`<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>`);
  const zipped = zipSync({
    "cards.csv": strToU8("name,suit,image\nThe Form,major,01-the-form.jpg\n"),
    "images/01-the-form.jpg": svg,
  });
  const cards = await readCardZip(zipped);
  assert.equal(cards[0]?.image?.type, "image/svg+xml");
  assert.ok(cards[0]?.image && cards[0].image.bytes.byteLength > 20);
});

test("parseCsv keeps quoted commas and quotes", () => {
  const rows = parseCsv(
    'name,keywords\n"Ace, of Hearings","listen, ""attend"""\n',
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.name, "Ace, of Hearings");
  assert.equal(rows[0]?.keywords, 'listen, "attend"');
});

test("zip with a spreadsheet matches pictures and updates duplicates", async () => {
  const csv = `name,suit,rank,keywords,upright,reversed,image
Ace of Hearings,hearings,Ace,"listen, attend","The ear opens.","Noise.",images/ace.jpg
Ace of Hearings,Hearings,Ace,later,,,ace.jpg
Two of Hearings,coins,Two,,,,missing.png
`;
  const zipped = zipSync({
    "deck/cards.csv": strToU8(csv),
    "deck/images/ace.jpg": new Uint8Array([1, 2, 3]),
    "__MACOSX/._cards.csv": strToU8("junk"),
  });
  const cards = await readCardZip(zipped);
  assert.equal(cards.length, 2);
  assert.equal(cards[0]?.name, "Ace of Hearings");
  assert.equal(cards[0]?.suit, "hearings");
  assert.equal(cards[0]?.keywords, "later");
  assert.equal(cards[0]?.image?.name, "ace.jpg");
  assert.equal(cards[1]?.suit, "pentacles");
  assert.equal(cards[1]?.image, null);
  assert.equal(cards[1]?.imageName, "missing.png");
});

test("zip of pictures becomes cards named from the files", async () => {
  const zipped = zipSync({
    "The Lantern.png": new Uint8Array([9]),
    "notes.txt": strToU8("ignore me"),
  });
  const cards = await readCardZip(zipped);
  assert.equal(cards.length, 1);
  assert.equal(cards[0]?.name, "The Lantern");
  assert.equal(cards[0]?.suit, "custom");
  assert.ok(cards[0]?.image);
});

test("an exported deck zip round-trips cards and settings", async () => {
  const picture = new Uint8Array([1, 2, 3, 4]);
  const back = new Uint8Array([5, 6, 7]);
  const zipped = writeDeckZip(
    [
      {
        name: "The Fool",
        suit: "major",
        rank: "0",
        keywords: "begin",
        upright: "A step.",
        reversed: "A pause.",
        sortOrder: 3,
        imageScale: 120,
        imageX: -4,
        imageY: 6,
        imageRadius: 8,
        learnUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
        imageName: "01-the-fool.jpg",
        image: picture,
      },
    ],
    {
      edge: 82,
      edgeColor: 0,
      edgeSat: 71,
      edgeLight: 64,
      cardThickness: 75,
      cardRadius: 5,
      cardWidth: 55,
      cardLength: 55,
      cardLocked: true,
      cardTemplate: "tarot",
      backX: 1,
      backY: 2,
      backScale: 90,
      backRotate: 3,
      cardBackName: "card-back.jpg",
      cardBack: back,
      stockBackName: "stock-back.jpg",
      stockBack: new Uint8Array([4, 4, 4]),
      stockBackPath: null,
      customSuits: ["stars"],
      tableImageName: "table.jpg",
      tableImage: new Uint8Array([9, 9]),
      tableX: 4,
      tableY: -6,
      tableScale: 120,
      tableRotate: 8,
      tableColor: 20,
      tableSat: 80,
      tableLight: 90,
      tableContrast: 110,
      tableVignette: 30,
      deckScale: 120,
      tablePrefs: {
        spreadId: "std-one-card",
        deckScale: 110,
        hand: "left",
        includeReversals: false,
        shuffleStyle: "hindu",
        cutStyle: "quick",
      },
    },
  );
  const archive = await readDeckArchive(zipped);
  assert.equal(archive.cards.length, 1);
  assert.equal(archive.cards[0]?.name, "The Fool");
  assert.equal(archive.cards[0]?.sortOrder, 3);
  assert.equal(archive.cards[0]?.imageScale, 120);
  assert.equal(archive.cards[0]?.imageX, -4);
  assert.equal(archive.cards[0]?.imageY, 6);
  assert.equal(archive.cards[0]?.imageRadius, 8);
  assert.equal(archive.cards[0]?.learnUrl, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  assert.equal(archive.cards[0]?.image?.name, "01-the-fool.jpg");
  assert.equal(archive.settings?.cardThickness, 75);
  assert.equal(archive.settings?.edge, 82);
  assert.equal(archive.settings?.cardBack?.name, "card-back.jpg");
  assert.equal(archive.settings?.stockBack?.name, "stock-back.jpg");
  assert.equal(archive.settings?.stockBackPath, null);
  assert.equal(archive.settings?.backScale, 90);
  assert.deepEqual(archive.settings?.customSuits, ["stars"]);
  assert.equal(archive.settings?.tableScale, 120);
  assert.equal(archive.settings?.tableVignette, 30);
  assert.equal(archive.settings?.deckScale, 120);
  assert.equal(archive.settings?.tablePrefs?.hand, "left");
  assert.equal(archive.settings?.tablePrefs?.deckScale, 110);
  assert.equal(archive.settings?.tablePrefs?.shuffleStyle, "hindu");
  assert.equal(archive.settings?.tablePrefs?.includeReversals, false);
  assert.equal(archive.settings?.tableImage?.name, "table.jpg");
  assert.equal(archive.about, null);
});

test("about.json survives export and a broken note does not block the cards", async () => {
  const cards = "name,suit,rank,keywords,upright,reversed,image,sort_order\nThe Fool,major,0,,,,,\n";
  const look = {
    edge: 100,
    edgeColor: 0,
    edgeSat: 0,
    edgeLight: 26,
    cardThickness: 75,
    cardRadius: 5,
    cardWidth: 55,
    cardLength: 55,
    cardLocked: true,
    cardTemplate: "tarot" as const,
    backX: 0,
    backY: 0,
    backScale: 100,
    backRotate: 0,
    cardBackName: null,
    cardBack: null,
    stockBackName: null,
    stockBack: null,
    stockBackPath: null,
    customSuits: [],
    tableImageName: null,
    tableImage: null,
    tableX: 0,
    tableY: 0,
    tableScale: 100,
    tableRotate: 0,
    tableColor: 0,
    tableSat: 100,
    tableLight: 100,
    tableContrast: 100,
    tableVignette: 18,
    deckScale: 100,
  };
  const zipped = writeDeckZip(
    [{ name: "The Fool", suit: "major", rank: "0", keywords: "", upright: "", reversed: "", sortOrder: 0, imageScale: 100, imageX: 0, imageY: 0, imageRadius: 2, imageName: null, image: null }],
    look,
    undefined,
    false,
    EXAMPLE_DECK_ABOUT,
  );
  const round = await importDeckFile(zipped);
  assert.equal(round.about?.creators[0]?.name, "Example Author");
  assert.equal(round.about?.purchaseLinks[0]?.url, "https://example.com/shop");
  assert.equal(round.cards[0]?.name, "The Fool");
  const broken = zipSync({
    "cards.csv": strToU8(cards),
    "about.json": strToU8("{"),
  });
  const imported = await importDeckFile(broken);
  assert.equal(imported.cards.length, 1);
  assert.equal(imported.about, null);
  assert.match(imported.warnings.join(" "), /about\.json/);
  const old = zipSync({ "cards.csv": strToU8(cards) });
  assert.equal((await importDeckFile(old)).about, null);
  const hostile = zipSync({
    "cards.csv": strToU8(cards),
    "about.json": strToU8(JSON.stringify({ schema: "ttos-deck-about/1", links: [{ kind: "website", url: "javascript:alert(1)" }], purchaseLinks: [{ rank: 1, url: "https://shop.example/deck" }] })),
  });
  const safe = await importDeckFile(hostile);
  assert.equal(safe.about?.links.length, 0);
  assert.equal(safe.about?.purchaseLinks[0]?.url, "https://shop.example/deck");
});

test("deck settings without luminous fall back to the darker default, and an explicit value is kept", async () => {
  const cards = "name,suit,rank,keywords,upright,reversed,image,sort_order\nThe Fool,major,0,,,,,\n";
  const missing = zipSync({
    "cards.csv": strToU8(cards),
    "deck.json": strToU8(JSON.stringify({ edge: 100, edgeColor: 0, edgeSat: 0 })),
  });
  const kept = zipSync({
    "cards.csv": strToU8(cards),
    "deck.json": strToU8(JSON.stringify({ edge: 100, edgeColor: 0, edgeSat: 0, edgeLight: 100 })),
  });
  assert.equal((await readDeckArchive(missing)).settings?.edgeLight, 26);
  assert.equal((await readDeckArchive(kept)).settings?.edgeLight, 100);
  assert.equal((await readDeckArchive(missing)).cards[0]?.imageScale, 100);
  assert.equal((await readDeckArchive(missing)).cards[0]?.imageRadius, 2);
  assert.equal((await readDeckArchive(missing)).settings?.tableScale, 100);
  assert.equal((await readDeckArchive(missing)).settings?.deckScale, 100);
  assert.equal((await readDeckArchive(missing)).settings?.tablePrefs, null);
  assert.equal((await readDeckArchive(missing)).settings?.tableImage, null);
});

test("a non-zip is rejected", async () => {
  await assert.rejects(readCardZip(strToU8("hello")), /not a zip archive/);
});

test("a bad spreadsheet says what to fix, and a corrected one imports", () => {
  assert.throws(() => readSpreadsheet(""), /spreadsheet is empty/);
  assert.throws(() => readSpreadsheet("suit,rank\nmajor,1\n"), /no name column/);
  assert.throws(() => readSpreadsheet("name\n"), /no card rows/);
  assert.throws(() => readSpreadsheet("name,suit\n,major\n"), /missing a name/);
  assert.throws(() => readSpreadsheet("name;suit\nLantern;major\n"), /semicolons/);
  assert.throws(() => readSpreadsheet('[{"name":"Lantern"}]'), /JSON/);
  assert.throws(() => readSpreadsheet("<html><body>no</body></html>"), /not a card spreadsheet/);
  const secret = "secret-token-value";
  assert.throws(() => readSpreadsheet(`keywords\n${secret}\n`), (error: Error) => {
    assert.match(error.message, /no name column/);
    assert.equal(error.message.includes(secret), false);
    return true;
  });
  const fixed = readSpreadsheet("name,suit,keywords\nLantern,major,hearth\n,major,\n");
  assert.equal(fixed.cards.length, 1);
  assert.equal(fixed.cards[0]?.name, "Lantern");
  assert.equal(fixed.cards[0]?.suit, "major");
  assert.match(fixed.warnings.join(" "), /Row 3/);
  assert.equal(fixed.warnings.join(" ").includes(secret), false);
});

test("zip import explains the file and does not change what a restore would read", async () => {
  const missingName = zipSync({
    "cards.csv": strToU8("suit,rank\nmajor,1\n"),
    "Lantern.png": new Uint8Array([1]),
  });
  assert.equal((await readDeckArchive(missingName)).cards.length, 0);
  await assert.rejects(importDeckFile(missingName), /cards\.csv has no name column/);

  const unnamed = zipSync({ "cards.csv": strToU8("name,suit\nLantern,major\n,major\n") });
  assert.equal((await readCardZip(unnamed)).length, 1);
  const withNote = await importDeckFile(unnamed);
  assert.equal(withNote.cards[0]?.name, "Lantern");
  assert.match(withNote.warnings.join(" "), /Row 3/);

  const brokenSettings = zipSync({
    "cards.csv": strToU8("name,suit\nLantern,major\n"),
    "deck.json": strToU8("{"),
  });
  const imported = await importDeckFile(brokenSettings);
  assert.equal(imported.cards[0]?.name, "Lantern");
  assert.equal(imported.settings, null);
  assert.match(imported.warnings.join(" "), /deck\.json/);
  assert.equal((await readDeckArchive(brokenSettings)).settings, null);

  const pictures = zipSync({ "The Lantern.png": new Uint8Array([9]) });
  assert.equal((await importDeckFile(pictures)).cards[0]?.name, "The Lantern");
  await assert.rejects(importDeckFile(zipSync({ "notes.txt": strToU8("hello") })), /no cards/);
  await assert.rejects(importDeckFile(zipSync({ "cards.json": strToU8("{") })), /not valid JSON/);
  await assert.rejects(importDeckFile(strToU8("not a zip")), /not a zip archive/);

  const guest = zipSync({
    "manifest.json": strToU8(JSON.stringify({ kind: "solace-guest-library", version: 1 })),
    "library.json": strToU8(JSON.stringify({ readings: [{ note: "private-record" }] })),
  });
  assert.equal((await readDeckArchive(guest)).cards.length, 0);
  await assert.rejects(importDeckFile(guest), (error: Error) => {
    assert.match(error.message, /guest library/);
    assert.equal(error.message.includes("private-record"), false);
    return true;
  });
  await assert.rejects(
    importDeckFile(zipSync({ "manifest.json": strToU8(JSON.stringify({ kind: "solace-archive", purpose: "settings" })) })),
    /settings backup/,
  );
  await assert.rejects(
    importDeckFile(zipSync({ "manifest.json": strToU8(JSON.stringify({ kind: "solace-archive", purpose: "journal" })) })),
    /journal snapshot/,
  );
  await assert.rejects(
    importDeckFile(zipSync({ "manifest.json": strToU8(JSON.stringify({ kind: "solace-archive", version: 1, decks: [] })) })),
    /table backup/,
  );

  const corrected = zipSync({ "cards.csv": strToU8("name,suit\nLantern,major\n") });
  const again = await importDeckFile(corrected);
  assert.equal(again.cards.length, 1);
  assert.equal(again.warnings.length, 0);
  assert.equal(shownImportError(new Error("read /workspace/src/secret token"), "That file was not imported. Nothing was changed. Try again."), "That file was not imported. Nothing was changed. Try again.");
});

test("deck import checks the file before it can write a deck or a reading", () => {
  const zip = readFileSync(new URL("./zip.ts", import.meta.url), "utf8");
  assert.equal(zip.includes("createDeck"), false);
  assert.equal(zip.includes("solace-physical"), false);
  assert.equal(zip.includes("localStorage"), false);
  const index = readFileSync(new URL("../../components/deck-index.tsx", import.meta.url), "utf8");
  const upload = index.slice(index.indexOf("const uploadZip"), index.indexOf("const remove"));
  assert.ok(upload.indexOf("importDeckFile") < upload.indexOf("importNewDeck"));
  assert.ok(upload.indexOf("if (!consent) return") < upload.indexOf("importNewDeck"));
  assert.equal(upload.includes("createDeck"), false);
  assert.equal(upload.includes("importCards"), false);
  assert.equal(upload.includes("deleteDeck"), false);
  const page = readFileSync(new URL("../../components/deck-page.tsx", import.meta.url), "utf8");
  const onFile = page.slice(page.indexOf("const onFile"), page.indexOf("return (", page.indexOf("const onFile")));
  assert.ok(onFile.indexOf("readSpreadsheet") < onFile.indexOf("onStage"));
  assert.ok(onFile.indexOf("importDeckFile") < onFile.lastIndexOf("onStage"));
  assert.ok(onFile.indexOf("readSpreadsheet") < onFile.indexOf("requestUploadConsent"));
});
