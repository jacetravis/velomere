import assert from "node:assert/strict";
import test from "node:test";
import { parseTableLibrary } from "../table-backup.ts";
import { drawNext, flipFirst, revealNextFromStack, stageSpread, startSession, type DrawnCard, type SpreadDefinition } from "./engine.ts";
import {
  applyImportPlan,
  definitionFromPortable,
  exportDocument,
  parseSpreadFile,
  previewImport,
  spreadsEquivalent,
  toPortable,
} from "./portable.ts";
import { waitingStackOf } from "./stack.ts";

const box = new Map<string, string>();
let failWrites = false;
const storage = {
  getItem: (key: string) => box.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (failWrites) throw Object.assign(new Error("full"), { name: "QuotaExceededError" });
    box.set(key, value);
  },
  removeItem: (key: string) => box.delete(key),
};
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: storage });
Object.defineProperty(globalThis, "window", { configurable: true, value: globalThis });

function card(n: number): DrawnCard {
  return {
    deckId: 3,
    deckName: "Any deck",
    cardId: n,
    cardName: `Card ${n}`,
    upright: "Upright",
    reversed: "Reversed",
    imageUrl: null,
    keywords: "",
    suit: "wands",
    rank: String(n),
  };
}

test("Under the Oak spreads keep independent stacks and round-trip as editable copies", async () => {
  const { factorySpreads } = await import("./store.ts");
  const oak = factorySpreads().filter((spread) => spread.id.startsWith("under-the-oak-"));
  assert.equal(oak.length, 3);
  const stacks = oak.map((spread) => waitingStackOf(spread));
  assert.equal(new Set(stacks.map((stack) => `${stack.x},${stack.y}`)).size >= 2, true);
  const parsed = parseSpreadFile(JSON.stringify(exportDocument(oak)));
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;
  assert.equal(parsed.file.spreads.length, 3);
  const factoryIds = new Set(oak.map((spread) => spread.id));
  const plan = applyImportPlan({
    custom: [],
    factoryIds,
    file: parsed.file,
    choices: parsed.file.spreads.map((spread) => ({ id: spread.id, action: "keep" as const })),
  });
  assert.equal(plan.ok, true);
  if (!plan.ok) return;
  assert.equal(plan.spreads.length, 3);
  for (const original of oak) {
    const copy: SpreadDefinition | undefined = plan.spreads.find((spread) => spread.name === original.name);
    if (!copy) {
      assert.fail(original.name);
      return;
    }
    assert.equal(copy.categoryId, "my-spreads");
    assert.equal(factoryIds.has(copy.id), false);
    assert.equal(spreadsEquivalent(original, copy), true);
    assert.deepEqual(copy.groups, original.groups);
    assert.deepEqual(copy.source, original.source);
    assert.deepEqual(copy.waitingStack, waitingStackOf(original));
    assert.deepEqual(copy.positions.map((position) => [position.order, position.x, position.y, position.rotationDeg, position.name]), original.positions.map((position) => [position.order, position.x, position.y, position.rotationDeg, position.name]));
  }
  const replaced = applyImportPlan({
    custom: [],
    factoryIds,
    file: exportDocument([oak[0]!]),
    choices: [{ id: oak[0]!.id, action: "replace" }],
  });
  assert.equal(replaced.ok, false);
  if (replaced.ok) return;
  assert.match(replaced.error, /cannot be replaced/);
});

test("a bad spread file is refused as a whole, and a missing stack stays optional", () => {
  const good = {
    id: "my-hearth",
    name: "Hearth",
    description: "A small layout",
    openingQuestion: "What is here?",
    positions: [
      {
        id: "p1",
        order: 1,
        name: "Center",
        question: "What remains?",
        meaningApplication: "Use the card's own meaning.",
        x: 0.5,
        y: 0.5,
        rotationDeg: 0,
        zIndex: 1,
        angleNotes: { "0": "", "90": "", "180": "", "270": "" },
      },
    ],
  };
  const file = { format: "solace-spreads", version: 1, spreads: [good] };
  const legacy = parseSpreadFile(JSON.stringify(file));
  assert.equal(legacy.ok, true);
  if (!legacy.ok) return;
  assert.equal(legacy.file.spreads[0]?.waitingStack, undefined);
  assert.equal(definitionFromPortable(legacy.file.spreads[0]!, "my-hearth").waitingStack, undefined);
  const broken = {
    ...file,
    spreads: [good, { ...good, id: "my-other", name: "Other", positions: [{ ...good.positions[0], rotationDeg: 45 }] }],
  };
  const refused = parseSpreadFile(JSON.stringify(broken));
  assert.equal(refused.ok, false);
  if (refused.ok) return;
  assert.match(refused.error, /rotation/);
  assert.equal(parseSpreadFile("{").ok, false);
  assert.equal(parseSpreadFile(JSON.stringify({ ...file, version: 2 })).ok, false);
  assert.equal(parseSpreadFile(JSON.stringify({ ...file, format: "other" })).ok, false);
  assert.equal(parseSpreadFile(JSON.stringify({ ...file, spreads: [good, { ...good, name: "Again" }] })).ok, false);
  const gapped = { ...good, positions: [{ ...good.positions[0], order: 2 }] };
  assert.equal(parseSpreadFile(JSON.stringify({ ...file, spreads: [gapped] })).ok, false);
});

test("skip, keep, and replace do not touch a built-in or an untouched shelf", async () => {
  const { factorySpreads, useSpreads } = await import("./store.ts");
  const oak = factorySpreads().find((spread) => spread.id === "under-the-oak-method");
  assert.ok(oak);
  const file = exportDocument([oak]);
  const existing = definitionFromPortable(toPortable(oak), "my-oak");
  const shelf = [existing];
  const skipped = applyImportPlan({
    custom: shelf,
    factoryIds: new Set([oak.id]),
    file,
    choices: [{ id: oak.id, action: "skip" }],
  });
  assert.equal(skipped.ok, true);
  if (!skipped.ok) return;
  assert.equal(skipped.spreads[0], existing);
  const kept = applyImportPlan({
    custom: shelf,
    factoryIds: new Set([oak.id]),
    file,
    choices: [{ id: oak.id, action: "keep" }],
  });
  assert.equal(kept.ok, true);
  if (!kept.ok) return;
  assert.equal(kept.spreads.length, 2);
  assert.notEqual(kept.spreads[1]?.id, oak.id);
  assert.equal(shelf.length, 1);
  const same = previewImport(exportDocument([existing]), { custom: [existing], factory: [] });
  assert.equal(same[0]?.existing, "identical");
  const changed = { ...existing, name: "Oak, revised" };
  const different = previewImport(exportDocument([changed]), { custom: [existing], factory: [] });
  assert.equal(different[0]?.existing, "different");
  const replaced = applyImportPlan({
    custom: [existing],
    factoryIds: new Set(factorySpreads().map((spread) => spread.id)),
    file: exportDocument([changed]),
    choices: [{ id: existing.id, action: "replace" }],
  });
  assert.equal(replaced.ok, true);
  if (!replaced.ok) return;
  assert.equal(replaced.spreads[0]?.name, "Oak, revised");
  assert.equal(existing.name, oak.name);

  useSpreads.setState({ custom: [existing], customOrder: [existing.id], overlays: {} });
  failWrites = true;
  const failed = useSpreads.getState().importCustom([changed]);
  assert.equal(failed.status, "failed");
  assert.equal(useSpreads.getState().custom[0]?.name, existing.name);
  failWrites = false;
  const saved = useSpreads.getState().importCustom(replaced.spreads);
  assert.equal(saved.status, "saved");
  assert.equal(useSpreads.getState().custom.find((spread) => spread.id === existing.id)?.name, "Oak, revised");
  assert.deepEqual(useSpreads.getState().custom.find((spread) => spread.id === existing.id)?.groups, oak.groups);
});

test("delivery still hands the next waiting card, and a repeated request does not deal another", () => {
  const spread = definitionFromPortable({
    id: "my-three",
    name: "Three",
    description: "",
    openingQuestion: "",
    waitingStack: { x: 0.2, y: 0.8 },
    positions: [1, 2, 3].map((order) => ({
      id: `p${order}`,
      order,
      name: `Place ${order}`,
      question: "",
      meaningApplication: "",
      x: order * 0.2,
      y: 0.4,
      rotationDeg: 0 as const,
      zIndex: order,
      angleNotes: { "0": "", "90": "", "180": "", "270": "" },
    })),
  }, "my-three");
  let session = startSession(spread);
  session = drawNext(session, "d1", card(11));
  session = drawNext(session, "d2", card(22));
  session = drawNext(session, "d3", card(33));
  session = stageSpread(session, "stage");
  session = flipFirst(session, session.version, "flip");
  const version = session.version;
  session = revealNextFromStack(session, 2, version, "next");
  const again = revealNextFromStack(session, 2, version, "next");
  assert.equal(again, session);
  assert.equal(session.assignments.find((item) => item.positionOrder === 2)?.cardId, 22);
  assert.equal(session.assignments.find((item) => item.positionOrder === 3)?.location, "waiting_stack");
  session = revealNextFromStack(session, 3, session.version, "last");
  assert.equal(session.status, "complete");
  assert.deepEqual(session.assignments.map((item) => item.cardId), [11, 22, 33]);
});

test("a table backup keeps a spread's stack, source, and groups", () => {
  const parsed = parseTableLibrary({
    spreads: {
      custom: [
        {
          id: "my-oak",
          name: "Oak copy",
          description: "Kept",
          openingQuestion: "What is asked?",
          revision: 1,
          tile: "/spreads/one-card.svg",
          waitingStack: { x: 0.5, y: 0.92 },
          source: { title: "Under the Oak Tarot", printedPage: 9 },
          groups: [{ cards: [6, 7], meaning: "How to overcome the situation" }],
          positions: [
            {
              id: "p",
              name: "Way",
              question: "How?",
              meaningApplication: "Together.",
              x: 0.14,
              y: 0.44,
              rotationDeg: 0,
              zIndex: 1,
              angleNotes: { "0": "", "90": "", "180": "", "270": "" },
            },
          ],
        },
      ],
    },
  });
  const saved = parsed.spreads?.custom[0];
  assert.deepEqual(saved?.waitingStack, { x: 0.5, y: 0.92 });
  assert.equal(saved?.source?.printedPage, 9);
  assert.equal(saved?.groups?.[0]?.meaning, "How to overcome the situation");
});
