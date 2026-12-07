import assert from "node:assert/strict";
import test from "node:test";
import { compileEncounterPair, openCanon } from "../velomere-crystal/engine/encounter-v17.mjs";
import { compileScene } from "../velomere-crystal/engine/dialogic.mjs";
import { renderLivingSvg } from "../velomere-crystal/engine/living-field.mjs";
import { compileScene as compileRootline, loadSources as loadRootline, renderCard as renderRootline } from "../velomere-crystal/engine/rootline.mjs";

// Canonical pair from encounter-v17: The Vectari is drawn first and stays the
// host on the left. Witness of Sigils is drawn second and stays the guest on
// the right. A reversed card uses the engine token "shadow" (the reversed
// passage). Upright/upright geometry is the published pair hash.
const DATE = "2026-11-14";
const UPRIGHT_HASH = "8e30afba23fa9d72b0e1bf1fadbb24f2a44d48f24a49ca58e627fff4a747c252";

const CASES = [
  ["upright/upright", "upright", "upright", []],
  ["reversed first", "shadow", "upright", ["host"]],
  ["reversed second", "upright", "shadow", ["guest"]],
  ["both reversed", "shadow", "shadow", ["host", "guest"]],
];

function find(sources, name) {
  const card = sources.canon.find((row) => row.name === name);
  assert.ok(card, name);
  return card;
}

function passage(card, orientation) {
  return orientation === "shadow" ? card.reversed : card.upright;
}

function attr(svg, id, name) {
  const tag = svg.match(new RegExp(`<(?:path|g) id="${id}"[^>]*>`));
  assert.ok(tag, id);
  const found = tag[0].match(new RegExp(`${name}="([^"]*)"`));
  assert.ok(found, `${id} ${name}`);
  return found[1];
}

test("rootline position roles stay with the draw when either card is reversed", async () => {
  const sources = await openCanon();
  const rootSources = await loadRootline();
  const host = find(sources, "The Vectari");
  const guest = find(sources, "Witness of Sigils");
  const rootHost = find(rootSources, "The Vectari");
  const rootGuest = find(rootSources, "Witness of Sigils");
  assert.equal(host.index, rootHost.index);
  assert.equal(guest.index, rootGuest.index);
  assert.ok(host.index < guest.index);

  for (const [label, hostOrientation, guestOrientation, reversedRoles] of CASES) {
    const scene = compileScene(sources, host.index, guest.index + 1, DATE, { hostOrientation, guestOrientation });
    assert.equal(scene.host.name, "The Vectari", label);
    assert.equal(scene.guest.name, "Witness of Sigils", label);
    assert.equal(scene.hostOrientation, hostOrientation, label);
    assert.equal(scene.guestOrientation, guestOrientation, label);
    assert.ok(scene.hostLine[0].x < scene.guestLine[0].x, label);
    assert.equal(scene.hostLine.every((point) => point.role === "host"), true, label);
    assert.equal(scene.guestLine.every((point) => point.role === "guest"), true, label);
    assert.deepEqual(scene.dialogue.map((row) => row.participants), [["The Vectari", "Witness of Sigils"]], label);
    assert.deepEqual(scene.recursion.constituents, ["The Vectari", "Witness of Sigils"], label);
    assert.deepEqual(
      scene.landmarks.filter((mark) => mark.key === "depth-reveal").map((mark) => mark.participant),
      reversedRoles,
      label,
    );

    const hostTerms = scene.strands.filter((strand) => !strand.id.startsWith("guest"));
    const guestTerms = scene.strands.filter((strand) => strand.id.startsWith("guest"));
    assert.ok(hostTerms.length > 0 && guestTerms.length > 0, label);
    for (const strand of hostTerms) {
      assert.equal(passage(host, hostOrientation).toLowerCase().includes(strand.term.toLowerCase()), true, `${label} host ${strand.term}`);
      assert.equal(strand.id.startsWith("guest"), false, label);
    }
    for (const strand of guestTerms) {
      assert.equal(passage(guest, guestOrientation).toLowerCase().includes(strand.term.toLowerCase()), true, `${label} guest ${strand.term}`);
    }
    for (const mark of scene.landmarks) {
      if (!mark.quote) continue;
      const owner = mark.participant === "guest" ? guest : host;
      const facing = mark.participant === "guest" ? guestOrientation : hostOrientation;
      assert.equal(passage(owner, facing).includes(mark.quote), true, `${label} ${mark.quote}`);
    }
    const named = JSON.stringify({
      dialogue: scene.dialogue,
      landmarks: scene.landmarks,
      recursion: scene.recursion.constituents,
    });
    assert.equal(named.includes("The Null"), false, label);
    assert.equal(named.includes("The Shuffle"), false, label);

    const svg = renderLivingSvg(scene);
    assert.equal(attr(svg, "host-root", "data-card"), "The Vectari", label);
    assert.equal(attr(svg, "guest-root", "data-card"), "Witness of Sigils", label);
    assert.equal(attr(svg, "host-root", "data-orientation"), hostOrientation, label);
    assert.equal(attr(svg, "guest-root", "data-orientation"), guestOrientation, label);
    assert.equal(svg.includes("The Null"), false, label);

    const pair = await compileEncounterPair(
      { kind: "canonical_draw", canonicalIndex: host.index, orientation: hostOrientation },
      { kind: "canonical_draw", canonicalIndex: guest.index, orientation: guestOrientation },
      DATE,
    );
    assert.deepEqual(pair.parents, ["The Vectari", "Witness of Sigils"], label);
    assert.equal(pair.outcome, "unresolved", label);
    assert.equal(pair.geometry.joins.length, 0, label);
    assert.deepEqual(pair.geometry.roots.map((root) => [root.id, root.name, root.points[0].role]), [
      ["host", "The Vectari", "host"],
      ["guest", "Witness of Sigils", "guest"],
    ], label);
    assert.ok(pair.geometry.roots[0].points[0].x < pair.geometry.roots[1].points[0].x, label);
    assert.deepEqual(
      pair.geometry.landmarks.filter((mark) => mark.key === "depth-reveal").map((mark) => mark.participant),
      reversedRoles,
      label,
    );
    if (label === "upright/upright") assert.equal(pair.geometry.hash, UPRIGHT_HASH);

    const drawn = await renderRootline(rootSources, rootHost.index, DATE, rootGuest.index + 1, {
      raster: false,
      hostOrientation,
      guestOrientation,
    });
    assert.deepEqual(drawn.trace.roles, [], label);
    assert.equal(drawn.trace.host_card, "The Vectari", label);
    assert.equal(drawn.trace.guest_card, "Witness of Sigils", label);
    assert.equal(drawn.trace.host_orientation, hostOrientation, label);
    assert.equal(drawn.trace.guest_orientation, guestOrientation, label);
    assert.deepEqual(drawn.trace.root_paths, ["root-a", "root-b"], label);
    assert.equal(attr(drawn.svg, "root-a", "data-card"), "The Vectari", label);
    assert.equal(attr(drawn.svg, "root-b", "data-card"), "Witness of Sigils", label);
    assert.equal(drawn.svg.includes('data-role="question"'), false, label);
    assert.equal(drawn.svg.includes('data-role="axiom"'), false, label);
    assert.equal(drawn.svg.includes('data-role="doubt"'), false, label);
    assert.equal(drawn.trace.lexical_evidence.note.includes("assign a question or axiom"), true, label);
    const rootScene = compileRootline(rootSources, rootHost.index, rootGuest.index + 1, DATE, { hostOrientation, guestOrientation });
    assert.ok(rootScene.hostPoints[0][0] < rootScene.guestPoints[0][0], label);
    const hostLex = new Set(rootSources.terms(rootHost.index, hostOrientation).map((row) => row.term));
    const guestLex = new Set(rootSources.terms(rootGuest.index, guestOrientation).map((row) => row.term));
    for (const strand of rootScene.strands) {
      if (strand.parent === "root-a") assert.equal(hostLex.has(strand.term), true, `${label} ${strand.term}`);
      else if (strand.parent === "root-b") assert.equal(guestLex.has(strand.term), true, `${label} ${strand.term}`);
      else assert.fail(`${label} strand parent ${strand.parent}`);
    }
    assert.equal(drawn.svg.includes("The Null"), false, label);
  }
});

test("an unrevealed second card is not named on the rootline", async () => {
  const sources = await openCanon();
  const host = find(sources, "The Vectari");
  const scene = compileScene(sources, host.index, 0, DATE, { hostOrientation: "shadow" });
  assert.equal(scene.guest, null);
  assert.deepEqual(scene.dialogue[0].participants, ["The Vectari"]);
  assert.equal(scene.landmarks.some((mark) => mark.participant === "guest"), false);
  assert.equal(scene.landmarks.some((mark) => mark.key === "depth-reveal"), false);
  const svg = renderLivingSvg(scene);
  assert.equal(svg.includes("Witness of Sigils"), false);
  assert.equal(svg.includes("guest-root"), false);
  assert.equal(attr(svg, "host-root", "data-card"), "The Vectari");
  assert.equal(attr(svg, "host-root", "data-orientation"), "shadow");

  const rootSources = await loadRootline();
  const rootHost = find(rootSources, "The Vectari");
  const drawn = await renderRootline(rootSources, rootHost.index, DATE, 0, { raster: false, hostOrientation: "shadow" });
  assert.equal(drawn.trace.guest_card, null);
  assert.deepEqual(drawn.trace.roles, []);
  assert.deepEqual(drawn.trace.root_paths, ["root-a"]);
  assert.equal(drawn.svg.includes("Witness of Sigils"), false);
  assert.equal(drawn.svg.includes("root-b"), false);
});
