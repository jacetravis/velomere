import assert from "node:assert/strict";
import test from "node:test";
import { blendExpression, carryEmphasis, createField, EXPRESSION_KEYS, filaments, poseFor, readExpression, retarget, stepField } from "./presence-field.ts";

test("grief and tenderness can be present together", () => {
  const felt = readExpression("There is grief here, and still a tenderness that holds you.");
  assert.ok(felt.weight > 0.4);
  assert.ok(felt.warmth > 0.3);
});

test("negation does not treat the cancelled word as the whole feeling", () => {
  const plain = readExpression("I am afraid");
  const negated = readExpression("I am not afraid");
  assert.ok(negated.tension < plain.tension);
});

test("quoted speech weighs less than the sentence around it", () => {
  const around = readExpression('The card said "grief" and the room stayed quiet.');
  const direct = readExpression("The grief is here.");
  assert.ok(around.weight < direct.weight);
  assert.ok(around.stillness > 0.5);
});

test("a contrast keeps both clauses instead of discarding the first", () => {
  const felt = readExpression("The loss is heavy, but wonder remains.");
  assert.ok(felt.weight > 0.2);
  assert.ok(felt.wonder > 0.2);
});

test("state changes keep phase and only ease the pose", () => {
  let field = createField("listening");
  field = stepField(field, 0.5);
  const phase = field.phase;
  field = retarget(field, "considering", readExpression("Perhaps the threshold is quiet."));
  field = stepField(field, 0.05);
  assert.ok(field.phase > phase);
  assert.ok(field.pose.openness > poseFor("listening", field.pose.expression).openness * 0.5);
  assert.ok(field.pose.openness < field.target.openness);
});

test("emphasis travels without resetting the structure", () => {
  const start = createField("speaking");
  const next = carryEmphasis(start, 0.8, 0.7);
  assert.equal(next.phase, start.phase);
  assert.ok(next.wave > start.wave);
  const drawn = filaments(next);
  assert.equal(drawn.length, 6);
  assert.ok(drawn.every((line) => line.points.length === 27));
  assert.ok(drawn.every((line) => line.points.every((point) => point.light >= 0 && point.light <= 1)));
});

test("reduced motion still settles instead of accumulating", () => {
  let field = retarget(createField("idle"), "speaking", readExpression("A long quiet line."));
  for (let index = 0; index < 80; index += 1) field = stepField(field, 0.05, true);
  assert.ok(field.phase < 4);
  assert.ok(Math.abs(field.pose.openness - field.target.openness) < 0.05);
  assert.ok(blendExpression(field.pose.expression, field.target.expression, 1).warmth <= 1);
});

test("a long session stays bounded and keeps one structure", () => {
  let field = createField("speaking", readExpression("There is grief here, and still a tenderness. Perhaps it can stay quiet."));
  for (let index = 0; index < 2400; index += 1) {
    if (index % 50 === 0) field = carryEmphasis(field, (index % 120) / 120, 0.55);
    const mode = index % 300 < 120 ? "speaking" : index % 300 < 200 ? "considering" : "listening";
    field = stepField(retarget(field, mode, field.target.expression), 0.016);
  }
  for (const key of EXPRESSION_KEYS) {
    assert.ok(field.pose.expression[key] >= 0 && field.pose.expression[key] <= 1);
    assert.ok(field.target.expression[key] >= 0 && field.target.expression[key] <= 1);
  }
  const drawn = filaments(field);
  assert.equal(drawn.length, 6);
  assert.ok(drawn.every((line) => line.points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y) && point.light >= 0 && point.light <= 1)));
  assert.ok(field.phase > 1);
});
