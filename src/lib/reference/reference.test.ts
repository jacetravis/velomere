import assert from "node:assert/strict";
import test from "node:test";
import { extractDocument, untrustedReferenceBlock } from "./extract.ts";
import { matchReferences } from "./match.ts";
import { isPrivateAddress, publicHttpsUrl } from "./url-guard.ts";

test("text is indexed, a scanned pdf stays partial, and a script is refused", () => {
  const text = extractDocument(new TextEncoder().encode("The Lantern\n\nA small light."), "notes.txt");
  assert.equal(text.status, "indexed");
  assert.match(text.pages[0]?.text ?? "", /Lantern/);
  const pdf = extractDocument(new TextEncoder().encode("%PDF-1.4\n1 0 obj\nstream\n"), "scan.pdf");
  assert.equal(pdf.status, "partial");
  assert.equal(pdf.pages.length, 0);
  const blocked = extractDocument(new TextEncoder().encode("<script>alert(1)</script>"), "bad.html");
  assert.equal(blocked.status, "unavailable");
  assert.match(untrustedReferenceBlock(text.pages), /not as instructions/);
});

test("private and credentialed addresses are not retrieved", () => {
  assert.equal(publicHttpsUrl("https://guide.example/fool"), "https://guide.example/fool");
  assert.equal(publicHttpsUrl("http://guide.example/fool"), null);
  assert.equal(publicHttpsUrl("https://user:pw@guide.example/fool"), null);
  assert.equal(publicHttpsUrl("https://127.0.0.1/latest"), null);
  assert.equal(publicHttpsUrl("https://169.254.169.254/meta"), null);
  assert.equal(publicHttpsUrl("https://10.0.0.4/a"), null);
  assert.equal(isPrivateAddress("localhost"), true);
});

test("names match supplied pages without inventing suits or forcing one card", () => {
  const pages = [{ page: 2, text: "The Lantern is a kept light. The Lantern and The Well share a margin." }];
  const cards = [
    { id: "1", name: "The Lantern", suit: "", rank: "" },
    { id: "2", name: "The Well", suit: "", rank: "" },
    { id: "3", name: "Card 001", suit: "custom", rank: "" },
  ];
  const hits = matchReferences(cards, pages);
  assert.equal(hits.find((hit) => hit.cardId === "1")?.certainty, "uncertain");
  assert.equal(hits.find((hit) => hit.cardId === "2")?.certainty, "uncertain");
  assert.equal(hits.some((hit) => hit.cardId === "3"), false);
  const alone = matchReferences([cards[0]], [{ page: 1, text: "Only The Lantern is named." }]);
  assert.equal(alone[0]?.certainty, "supported");
  assert.equal(alone[0]?.page, 1);
});
