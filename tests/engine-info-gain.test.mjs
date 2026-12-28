import test from "node:test";
import assert from "node:assert/strict";
import { extractContextFromText } from "../app/context-parser.ts";
import { localDecisionEngine } from "../app/decision-engine.ts";
import { buildDecisionContext } from "../app/decision-model.ts";
import { calculateConstraintMath } from "../app/decision-rules.ts";
import { chooseClarification, getHighValueQuestion, MAX_PROGRESSIVE_QUESTIONS } from "../app/decision-voi.ts";

const context = (currentLocalTime, change, options = {}) => ({
  change,
  currentPlace: options.currentPlace ?? "米兰大教堂附近",
  currentTime: "2026-09-13T00:00:00.000Z",
  currentLocalTime,
  nextAnchor: options.anchor ?? null,
  noAnchorKnown: options.noAnchorKnown ?? !options.anchor,
  currentState: options.currentState ?? [],
  lessWalking: options.lessWalking ?? false,
  preferences: {},
});

const dinner = { time: "19:00", label: "晚餐", place: "Navigli", destination: "Navigli" };

test("CASE A: constraint math compares REST→MOVE with MOVE→REST and picks the lower-fragmentation order", () => {
  const result = localDecisionEngine(context("16:40", "博物馆关了，我有点累", { anchor: dinner, currentState: ["tired"] }), "zh");
  assert.deepEqual(result.debug.constraintMath, {
    rawWindow: 140,
    anchorBuffer: 35,
    usableWindow: 105,
    decisionHorizon: 100,
    bufferReasons: ["BASE_TRANSITION", "KNOWN_DESTINATION", "LOW_ENERGY"],
  });
  assert.match(result.timeBudget.label, /105 分钟/);
  assert.deepEqual(result.debug.sequence.scored.map(item => item.id), ["MOVE_THEN_REST", "REST_THEN_MOVE"]);
  assert.equal(result.debug.sequence.selected, "MOVE_THEN_REST");
  assert.ok(result.debug.sequence.scored[0].breakdown.fragmentationCost < result.debug.sequence.scored[1].breakdown.fragmentationCost);
  assert.match(result.steps[0].title, /Navigli/);
  assert.match(result.steps[1].title, /咖啡馆|面包店/);
  assert.match(result.why, /重新移动一次|移动成本/);
});

test("CASE B: high-energy extra time becomes a bounded exploration, not generic wandering", () => {
  const result = localDecisionEngine(context("16:00", "突然多出时间，我很有精神", { noAnchorKnown: true }), "zh");
  assert.equal(result.strategy, "LIGHT_EXPLORE");
  assert.equal(result.debug.constraintMath.decisionHorizon, 100);
  assert.match(result.timeBudget.label, /100 分钟/);
  assert.match(result.steps[0].label, /16:00–17:00/);
  assert.match(result.steps[0].title, /街区|公园|小店/);
  assert.match(result.why, /最多 60 分钟|可随时结束/);
});

test("CASE C: a 25-minute anchor window is consumed by the heuristic buffer", () => {
  const result = localDecisionEngine(context("18:35", "晚餐前不知道做什么", { anchor: dinner }), "zh");
  assert.ok(["MOVE_TO_ANCHOR", "SHORT_WAIT"].includes(result.strategy));
  assert.equal(result.debug.constraintMath.rawWindow, 25);
  assert.equal(result.debug.constraintMath.anchorBuffer, 25);
  assert.equal(result.debug.constraintMath.usableWindow, 0);
  assert.match(result.timeBudget.label, /不适合再插入活动/);
  assert.match(result.why, /窗口|迟到风险/);
  assert.equal(result.steps.filter(step => !step.anchor).length, 1);
});

test("CASE D: late low-energy time uses one low-commitment step and weighs benefit against effort", () => {
  const result = localDecisionEngine(context("22:42", "突然多出时间，我有点累", { noAnchorKnown: true, currentState: ["tired"] }), "zh");
  assert.ok(["FOOD_DRINK_BREAK", "END_DAY"].includes(result.strategy));
  assert.equal(result.debug.constraintMath.decisionHorizon, 45);
  assert.equal(result.steps.filter(step => !step.anchor).length, 1);
  assert.doesNotMatch(result.steps[0].category ?? "", /公园/);
  assert.match(result.why, /收益低于行动成本/);
  assert.equal(result.debug.informationGainGuard.passed, true);
});

test("CASE E: extra time with UNKNOWN anchor asks the anchor question first", () => {
  const parsed = extractContextFromText("突然多出时间", "zh");
  const input = context("16:00", "突然多出时间", { currentPlace: "", noAnchorKnown: false });
  assert.equal(parsed.fixedAnchorStatus, "UNKNOWN");
  assert.deepEqual(chooseClarification({ context: input, fixedAnchorStatus: parsed.fixedAnchorStatus, locale: "zh", questionsAsked: 0 }), { kind: "ANCHOR" });
});

test("CASE F: with anchor NONE and unknown energy, one high-value question separates recovery from exploration", () => {
  const input = context("16:00", "现在不知道干嘛", { noAnchorKnown: true });
  const valueQuestion = getHighValueQuestion(input, "zh");
  assert.ok(valueQuestion);
  assert.equal(valueQuestion.options.length, 2);
  assert.ok(valueQuestion.scoreGap <= 1.5);
  assert.deepEqual(chooseClarification({ context: input, fixedAnchorStatus: "NONE", locale: "zh", questionsAsked: 0 })?.kind, "ENERGY_INTENT");
  const baseWinner = localDecisionEngine(input, "zh").strategy;
  const tiredWinner = localDecisionEngine({ ...input, currentState: ["tired"] }, "zh").strategy;
  assert.notEqual(baseWinner, tiredWinner);
});

test("CASE G: progressive clarification has a hard one-question budget", () => {
  const parsed = extractContextFromText("现在不知道干嘛", "zh");
  const input = context("16:00", "现在不知道干嘛", { currentPlace: "", noAnchorKnown: false });
  assert.equal(MAX_PROGRESSIVE_QUESTIONS, 1);
  assert.equal(chooseClarification({ context: input, fixedAnchorStatus: parsed.fixedAnchorStatus, locale: "zh", questionsAsked: 0 })?.kind, "ANCHOR");
  assert.equal(chooseClarification({ context: input, fixedAnchorStatus: parsed.fixedAnchorStatus, locale: "zh", questionsAsked: 1 }), null);
});

test("constraint math stays inspectable independently of UI rendering", () => {
  const model = buildDecisionContext(context("16:40", "我有点累", { anchor: dinner, currentState: ["tired"] }));
  assert.deepEqual(calculateConstraintMath(model), {
    rawWindow: 140,
    anchorBuffer: 35,
    usableWindow: 105,
    decisionHorizon: 100,
    bufferReasons: ["BASE_TRANSITION", "KNOWN_DESTINATION", "LOW_ENERGY"],
  });
});

test("Rest here first keeps GPS local and shows the suggested departure cutoff", () => {
  const coordinates = { latitude: 45.46, longitude: 9.19 };
  const input = { ...context("16:40", "走不动了，想先坐一会", { anchor: dinner, currentState: ["tired"] }), coordinates };
  const result = localDecisionEngine(input, "zh");
  assert.equal(result.debug.sequence.selected, "REST_THEN_MOVE");
  assert.deepEqual(result.steps[0].map.center, coordinates);
  assert.match(result.steps[1].detail, /18:20/);
  assert.equal(result.steps[1].map.mode, "navigate");
});

test("After moving, search near dinner without reusing the departure coordinates", () => {
  const result = localDecisionEngine({ ...context("16:40", "有点累", { anchor: dinner, currentState: ["tired"] }), coordinates: { latitude: 45.46, longitude: 9.19 } }, "zh");
  assert.equal(result.steps[0].map.mode, "navigate");
  assert.match(result.steps[1].map.query, /near Navigli/);
  assert.equal(result.steps[1].map.center, undefined);
});

test("A local walk before dinner stays local", () => {
  const result = localDecisionEngine(context("16:40", "想先在附近逛逛", { anchor: dinner, currentState: ["explore"] }), "zh");
  assert.equal(result.debug.sequence.selected, "LIGHT_EXPLORE_THEN_MOVE");
  assert.match(result.steps[0].map.query, /米兰大教堂/);
});

test("A tight connection overrides a request to sit first", () => {
  const result = localDecisionEngine(context("18:35", "想先坐一会", { anchor: dinner }), "zh");
  assert.equal(result.debug.sequence.selected, null);
  assert.equal(result.timeBudget.usableWindow, 0);
});

test("A 31 minute gap never spends the reserved 20 minutes on rest", () => {
  const result = localDecisionEngine(context("18:29", "累了", { anchor: dinner, currentState: ["tired"] }), "zh");
  assert.equal(result.timeBudget.usableWindow, 11);
  if (result.steps.length > 2) assert.match(result.steps[0].label, /18:40/);
});

test("Switching a dinner plan preserves the appointment and changes map targets", () => {
  const input = context("16:40", "博物馆关了，我有点累", { anchor: dinner, currentState: ["tired"] });
  for (const [intent,text,expected] of [["tired","先坐一会儿","REST_THEN_MOVE"],["explore","先在附近逛逛","LIGHT_EXPLORE_THEN_MOVE"],["explore","先去下一站","MOVE_THEN_LIGHT_EXPLORE"]]) {
    const result = localDecisionEngine(input, "zh", {intent, text, lessWalking:false, indoors:false});
    assert.equal(result.debug.sequence.selected, expected);
    assert.match(result.steps.at(-1).title, /19:00/);
    assert.match(result.steps[0].map.query, expected.startsWith("MOVE") ? /Navigli/ : /米兰大教堂/);
  }
});
