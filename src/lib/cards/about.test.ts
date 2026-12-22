import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { aboutSupportAction, cleanDeckAbout, EXAMPLE_DECK_ABOUT, isAboutEmpty, preferAbout } from "./about.ts";

test("creator notes keep safe links and drop the rest", () => {
  const cleaned = cleanDeckAbout({
    schema: "ttos-deck-about/1",
    creators: [
      { name: "Ada", role: "author", biography: "Wrote it." },
      { name: "Bea", role: "artist", portrait: "javascript:alert(1)" },
      { name: "", role: "contributor" },
    ],
    publisher: "House",
    deck: { title: "Lantern", description: "A summary.", descriptionOrigin: "researched", cardCount: 78 },
    links: [
      { kind: "website", url: "https://ada.example/deck" },
      { kind: "youtube", url: "javascript:alert(1)" },
      { kind: "instagram", url: "https://instagram.com/ada" },
    ],
    contacts: [
      { kind: "email", value: "ada@example.com" },
      { kind: "page", value: "https://ada.example/contact" },
      { kind: "email", value: "not an email" },
    ],
    purchaseLinks: [
      { rank: 4, url: "https://shop.example/retail" },
      { rank: 1, url: "https://ada.example/buy" },
      { rank: 2, url: "http://evil.test/phish" },
    ],
    sources: [{ url: "https://ada.example/about", verifiedOn: "2026-12-22" }, { url: "ftp://ada.example/x" }],
  });
  assert.ok(cleaned.about);
  assert.equal(cleaned.about?.creators.length, 2);
  assert.equal(cleaned.about?.creators[1]?.portrait, undefined);
  assert.equal(cleaned.about?.deck.descriptionOrigin, "researched");
  assert.deepEqual(cleaned.about?.links.map((item) => item.kind), ["website", "instagram"]);
  assert.equal(cleaned.about?.purchaseLinks[0]?.rank, 1);
  assert.equal(cleaned.about?.purchaseLinks[0]?.url, "https://ada.example/buy");
  assert.equal(cleaned.about?.contacts.length, 2);
  assert.equal(cleaned.about?.sources.length, 1);
  assert.ok(cleaned.dropped > 0);
  assert.equal(aboutSupportAction(cleaned.about)?.href, "https://ada.example/buy");
  assert.equal(aboutSupportAction(cleaned.about)?.label, "Purchase original deck");
});

test("a missing purchase falls back to the creator site, and a bad schema is refused", () => {
  const site = cleanDeckAbout({
    schema: "ttos-deck-about/1",
    links: [{ kind: "website", url: "https://ada.example" }],
  }).about;
  assert.equal(aboutSupportAction(site)?.label, "Creator website");
  assert.equal(cleanDeckAbout({ schema: "ttos-deck-about/9", creators: [{ name: "Ada", role: "author" }] }).about, null);
  assert.equal(cleanDeckAbout("nope").about, null);
  assert.equal(isAboutEmpty(cleanDeckAbout({ schema: "ttos-deck-about/1" }).about), true);
  assert.equal(isAboutEmpty(EXAMPLE_DECK_ABOUT), false);
  const local = cleanDeckAbout({ schema: "ttos-deck-about/1", publisher: "Kept" }).about;
  assert.equal(preferAbout(null, local)?.publisher, "Kept");
  assert.equal(preferAbout(EXAMPLE_DECK_ABOUT, local)?.publisher, "Example Press");
});

test("about storage cannot write a locked deck or someone else's row", () => {
  const server = readFileSync(new URL("./about-server.ts", import.meta.url), "utf8");
  const importer = readFileSync(new URL("./server.ts", import.meta.url), "utf8");
  assert.match(server, /user_id = \$3 and locked = false/);
  assert.match(server, /where id = \$1 and user_id = \$2/);
  assert.match(importer, /reason === "created"/);
  assert.match(importer, /user_id = \$3 and locked = false/);
  const page = readFileSync(new URL("../../components/deck-page.tsx", import.meta.url), "utf8");
  assert.match(page, /About Deck/);
  assert.match(page, /<AboutDeck/);
});
