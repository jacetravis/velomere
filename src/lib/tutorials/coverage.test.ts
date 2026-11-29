import assert from "node:assert/strict";
import test from "node:test";
import { TUTORIALS, tutorialById } from "./catalog.ts";
import { TUTORIAL_ROUTES, tutorialForLocation } from "./match.ts";

test("every user-facing route has a guide, and technical routes do not", () => {
  for (const route of TUTORIAL_ROUTES) {
    assert.equal(tutorialForLocation(route.path, route.search ?? ""), route.id, route.path);
    if (route.id) {
      const tutorial = tutorialById(route.id);
      assert.ok(tutorial, route.id);
      assert.ok(tutorial.slides.length >= 3 && tutorial.slides.length <= 8, route.id);
      assert.ok(tutorial.slides.every((slide) => slide.title && slide.body && slide.demo), route.id);
    }
  }
});

test("page guides are distinct, and the welcome can be found again", () => {
  const ids = TUTORIALS.map((tutorial) => tutorial.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(tutorialById("decks")?.id, "decks");
  assert.notEqual(tutorialById("decks")?.title, tutorialById("deck")?.title);
  assert.notEqual(tutorialById("spreads")?.title, tutorialById("spread-editor")?.title);
  assert.equal(tutorialById("welcome")?.kind, "welcome");
  assert.equal(tutorialById("table")?.advancedId, "table-depth");
  assert.equal(tutorialById("table-depth")?.kind, "advanced");
  assert.equal(tutorialById("bench")?.kind, "advanced");
  const pageIds = new Set(TUTORIAL_ROUTES.map((route) => route.id).filter(Boolean));
  for (const tutorial of TUTORIALS.filter((item) => item.kind === "page")) {
    assert.ok(pageIds.has(tutorial.id), tutorial.id);
  }
});
