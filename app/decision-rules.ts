import type { Daypart, DecisionModelContext, Energy, ContinueIntent } from "./decision-model.ts";

export type StrategyId = "REST_NEARBY" | "LIGHT_EXPLORE" | "MOVE_TO_ANCHOR" | "INDOOR_LOW_COMMITMENT" | "FOOD_DRINK_BREAK" | "END_DAY" | "SHORT_WAIT";
export type ScoreDimension = "TemporalFit" | "EnergyFit" | "AnchorFit" | "IntentFit" | "EffortFit" | "Reversibility";
export type ScoreBreakdown = Record<ScoreDimension, number>;
export type ScoredStrategy = { strategy: StrategyId; score: number; breakdown: ScoreBreakdown };
export type ConstraintMath = {
  rawWindow: number | null;
  anchorBuffer: number;
  usableWindow: number | null;
  decisionHorizon: number;
  bufferReasons: Array<"BASE_TRANSITION" | "KNOWN_DESTINATION" | "LOW_ENERGY" | "LOW_MOVEMENT">;
};

export const STRATEGY_POOL: StrategyId[] = [
  "REST_NEARBY",
  "LIGHT_EXPLORE",
  "MOVE_TO_ANCHOR",
  "INDOOR_LOW_COMMITMENT",
  "FOOD_DRINK_BREAK",
  "END_DAY",
  "SHORT_WAIT",
];

const temporalFit: Record<Daypart, Record<StrategyId, number>> = {
  MORNING: { REST_NEARBY: 1, LIGHT_EXPLORE: 2, MOVE_TO_ANCHOR: 1, INDOOR_LOW_COMMITMENT: 1, FOOD_DRINK_BREAK: 2, END_DAY: 0, SHORT_WAIT: 1 },
  DAY: { REST_NEARBY: 2, LIGHT_EXPLORE: 2, MOVE_TO_ANCHOR: 1, INDOOR_LOW_COMMITMENT: 2, FOOD_DRINK_BREAK: 2, END_DAY: 0, SHORT_WAIT: 1 },
  EVENING: { REST_NEARBY: 2, LIGHT_EXPLORE: 2, MOVE_TO_ANCHOR: 1, INDOOR_LOW_COMMITMENT: 2, FOOD_DRINK_BREAK: 2, END_DAY: 1, SHORT_WAIT: 1 },
  NIGHT: { REST_NEARBY: 1, LIGHT_EXPLORE: 1, MOVE_TO_ANCHOR: 1, INDOOR_LOW_COMMITMENT: 2, FOOD_DRINK_BREAK: 2, END_DAY: 2, SHORT_WAIT: 2 },
  LATE_NIGHT: { REST_NEARBY: 1, LIGHT_EXPLORE: 0, MOVE_TO_ANCHOR: 1, INDOOR_LOW_COMMITMENT: 1, FOOD_DRINK_BREAK: 1, END_DAY: 2, SHORT_WAIT: 1 },
};

const energyFit: Record<Energy, Record<StrategyId, number>> = {
  LOW: { REST_NEARBY: 2, LIGHT_EXPLORE: 1, MOVE_TO_ANCHOR: 1.5, INDOOR_LOW_COMMITMENT: 2, FOOD_DRINK_BREAK: 2, END_DAY: 2, SHORT_WAIT: 2 },
  MEDIUM: { REST_NEARBY: 1, LIGHT_EXPLORE: 2, MOVE_TO_ANCHOR: 2, INDOOR_LOW_COMMITMENT: 2, FOOD_DRINK_BREAK: 1, END_DAY: 1, SHORT_WAIT: 1 },
  HIGH: { REST_NEARBY: 0.5, LIGHT_EXPLORE: 2, MOVE_TO_ANCHOR: 2, INDOOR_LOW_COMMITMENT: 1, FOOD_DRINK_BREAK: 1, END_DAY: 0, SHORT_WAIT: 0.5 },
  UNKNOWN: { REST_NEARBY: 1.5, LIGHT_EXPLORE: 1.5, MOVE_TO_ANCHOR: 2, INDOOR_LOW_COMMITMENT: 1.5, FOOD_DRINK_BREAK: 1.5, END_DAY: 1, SHORT_WAIT: 2 },
};

const intentFit: Record<ContinueIntent, Record<StrategyId, number>> = {
  REST: { REST_NEARBY: 2, LIGHT_EXPLORE: 0, MOVE_TO_ANCHOR: 1, INDOOR_LOW_COMMITMENT: 1, FOOD_DRINK_BREAK: 2, END_DAY: 2, SHORT_WAIT: 1 },
  EXPLORE: { REST_NEARBY: 0.5, LIGHT_EXPLORE: 2, MOVE_TO_ANCHOR: 1, INDOOR_LOW_COMMITMENT: 1.5, FOOD_DRINK_BREAK: 1, END_DAY: 0, SHORT_WAIT: 0.5 },
  NEUTRAL: { REST_NEARBY: 1.5, LIGHT_EXPLORE: 1.5, MOVE_TO_ANCHOR: 1.5, INDOOR_LOW_COMMITMENT: 1.5, FOOD_DRINK_BREAK: 1.5, END_DAY: 1.5, SHORT_WAIT: 2 },
  UNKNOWN: { REST_NEARBY: 1.5, LIGHT_EXPLORE: 1.5, MOVE_TO_ANCHOR: 1.5, INDOOR_LOW_COMMITMENT: 1.5, FOOD_DRINK_BREAK: 1.5, END_DAY: 1.5, SHORT_WAIT: 2 },
};

// MVP heuristic thresholds for how a fixed anchor constrains the current decision window.
// imminent: only move/wait; near: low-commitment only; window: normal window, drift toward anchor late.
export const ANCHOR_THRESHOLDS = { imminent: 30, near: 60, window: 180 } as const;
export const ANCHOR_BUFFER = { base: 20, knownDestination: 10, lowEnergy: 5, lowMovement: 5, max: 45 } as const;

const daypartHorizon = (context: DecisionModelContext) => context.daypart === "MORNING" || context.daypart === "DAY" ? 100 : context.daypart === "EVENING" ? 75 : context.daypart === "NIGHT" ? 45 : 30;

export function calculateConstraintMath(context: DecisionModelContext): ConstraintMath {
  const rawWindow = context.minutesToAnchor === null ? null : Math.max(0, context.minutesToAnchor);
  if (rawWindow === null) return { rawWindow, anchorBuffer: 0, usableWindow: null, decisionHorizon: daypartHorizon(context), bufferReasons: [] };
  if (rawWindow <= ANCHOR_THRESHOLDS.imminent) return { rawWindow, anchorBuffer: rawWindow, usableWindow: 0, decisionHorizon: 0, bufferReasons: ["BASE_TRANSITION"] };

  // With no route API, this is deliberately a coarse planning reserve, not an ETA.
  // Within an hour we keep the historical 20-minute transition reserve so short rests remain possible.
  const bufferReasons: ConstraintMath["bufferReasons"] = ["BASE_TRANSITION"];
  let anchorBuffer: number = ANCHOR_BUFFER.base;
  if (rawWindow > ANCHOR_THRESHOLDS.near) {
    const hasDestination = Boolean(context.fixedAnchor.destination || context.fixedAnchor.place);
    if (hasDestination) { anchorBuffer += ANCHOR_BUFFER.knownDestination; bufferReasons.push("KNOWN_DESTINATION"); }
    if (context.energy === "LOW") { anchorBuffer += ANCHOR_BUFFER.lowEnergy; bufferReasons.push("LOW_ENERGY"); }
    if (context.movementTolerance === "LOW") { anchorBuffer += ANCHOR_BUFFER.lowMovement; bufferReasons.push("LOW_MOVEMENT"); }
  }
  anchorBuffer = Math.min(rawWindow, ANCHOR_BUFFER.max, anchorBuffer);
  const usableWindow = Math.max(0, rawWindow - anchorBuffer);
  return { rawWindow, anchorBuffer, usableWindow, decisionHorizon: Math.min(daypartHorizon(context), usableWindow), bufferReasons };
}

function anchorFit(strategy: StrategyId, context: DecisionModelContext) {
  const gap = context.minutesToAnchor;
  if (gap === null) return strategy === "MOVE_TO_ANCHOR" ? 0 : 1;
  if (gap <= 0) return strategy === "MOVE_TO_ANCHOR" || strategy === "SHORT_WAIT" ? 2 : 0;
  if (gap <= ANCHOR_THRESHOLDS.imminent) return strategy === "MOVE_TO_ANCHOR" || strategy === "SHORT_WAIT" ? 2 : 0;
  if (gap <= ANCHOR_THRESHOLDS.near) return ["REST_NEARBY", "FOOD_DRINK_BREAK", "MOVE_TO_ANCHOR", "SHORT_WAIT"].includes(strategy) ? 2 : strategy === "INDOOR_LOW_COMMITMENT" ? 1 : 0;
  return strategy === "MOVE_TO_ANCHOR" ? 1 : strategy === "END_DAY" ? 0 : 2;
}

function effortFit(strategy: StrategyId, context: DecisionModelContext) {
  if (context.movementTolerance === "LOW") return strategy === "MOVE_TO_ANCHOR" ? 1 : strategy === "LIGHT_EXPLORE" ? 2 : 2;
  return ({ REST_NEARBY: 1.5, LIGHT_EXPLORE: 2, MOVE_TO_ANCHOR: 2, INDOOR_LOW_COMMITMENT: 1.5, FOOD_DRINK_BREAK: 1.5, END_DAY: 1, SHORT_WAIT: 2 } satisfies Record<StrategyId, number>)[strategy];
}

export function applyVetoRules(context: DecisionModelContext) {
  const vetoed = new Map<StrategyId, string>();
  const gap = context.minutesToAnchor;
  const explicitExplore = context.continueIntent === "EXPLORE" || Boolean(context.explicitPreference && /逛|玩|公园|夜生活|夜景|explore|keep going|park|nightlife/i.test(context.explicitPreference));
  const anchorDestination = context.fixedAnchor.destination ?? context.fixedAnchor.place ?? "";
  const hasAnchorDestination = Boolean(anchorDestination) && !/^(晚餐|晚饭|火车|车次|演出|预约|dinner|train|show|reservation)$/i.test(anchorDestination.trim());
  for (const strategy of STRATEGY_POOL) {
    if (!context.fixedAnchor.exists && strategy === "MOVE_TO_ANCHOR") vetoed.set(strategy, "no fixed anchor");
    if (context.fixedAnchor.exists && strategy === "MOVE_TO_ANCHOR" && !hasAnchorDestination) vetoed.set(strategy, "anchor destination unknown");
    if ((!context.fixedAnchor.exists || (gap !== null && gap > ANCHOR_THRESHOLDS.near)) && strategy === "SHORT_WAIT") vetoed.set(strategy, "no imminent anchor to wait for");
    if (context.fixedAnchor.exists && gap !== null && gap <= 0 && strategy !== "SHORT_WAIT") vetoed.set(strategy, "anchor time has passed");
    else if (context.fixedAnchor.exists && gap !== null && gap <= ANCHOR_THRESHOLDS.imminent && strategy !== "MOVE_TO_ANCHOR" && strategy !== "SHORT_WAIT") vetoed.set(strategy, "anchor within 30 minutes");
    else if (context.fixedAnchor.exists && gap !== null && gap <= ANCHOR_THRESHOLDS.near && ["LIGHT_EXPLORE", "END_DAY"].includes(strategy)) vetoed.set(strategy, "anchor within 60 minutes");
    if (context.daypart === "LATE_NIGHT" && strategy === "LIGHT_EXPLORE" && !explicitExplore) vetoed.set(strategy, "late night without explicit explore intent");
    if (context.environmentConstraint === "RAIN" && strategy === "LIGHT_EXPLORE" && !context.explicitPreference) vetoed.set(strategy, "explicit rain constraint");
    if (context.needs.primary === "END_DAY" && strategy !== "END_DAY") vetoed.set(strategy, "explicit end-day intent");
  }
  return { candidates: STRATEGY_POOL.filter(strategy => !vetoed.has(strategy)), vetoed };
}

export function scoreStrategy(strategy: StrategyId, context: DecisionModelContext): ScoredStrategy {
  const anchorWeight = context.minutesToAnchor !== null && context.minutesToAnchor <= ANCHOR_THRESHOLDS.near ? 2 : 1;
  const explicitIntent = context.continueIntent !== "UNKNOWN" || Boolean(context.explicitPreference);
  const intentWeight = explicitIntent ? 2 : 1;
  const energyWeight = context.energy === "LOW" ? 1.5 : 1;
  const effortWeight = context.movementTolerance === "LOW" ? 1.5 : 1;
  const breakdown: ScoreBreakdown = {
    TemporalFit: temporalFit[context.daypart][strategy],
    EnergyFit: energyFit[context.energy][strategy] * energyWeight,
    AnchorFit: anchorFit(strategy, context) * anchorWeight,
    IntentFit: intentFit[context.continueIntent][strategy] * intentWeight,
    EffortFit: effortFit(strategy, context) * effortWeight,
    Reversibility: 2,
  };
  let score = Object.values(breakdown).reduce((total, value) => total + value, 0);
  if (context.needs.primary === "RECOVER" && ["REST_NEARBY", "FOOD_DRINK_BREAK", "INDOOR_LOW_COMMITMENT"].includes(strategy)) score += 0.5;
  if (context.needs.primary === "EXPLORE" && strategy === "LIGHT_EXPLORE") score += 0.75;
  if (context.continueIntent === "EXPLORE" && strategy === "LIGHT_EXPLORE") score += 1;
  if (context.needs.primary === "FILL_GAP" && context.energy === "HIGH" && strategy === "LIGHT_EXPLORE") score += 0.75;
  if (context.needs.primary === "FILL_GAP" && context.daypart === "MORNING" && context.energy === "UNKNOWN" && strategy === "FOOD_DRINK_BREAK") score += 0.75;
  if (context.needs.primary === "SHELTER" && strategy === "INDOOR_LOW_COMMITMENT") score += 1;
  if ((context.steering?.intent === "spontaneous" || /换个感觉|换一种|change the feel|spontaneous/i.test(context.explicitPreference ?? "")) && strategy === "INDOOR_LOW_COMMITMENT") score += 1.5;
  if (context.daypart === "LATE_NIGHT" && strategy === "END_DAY") score += 1.5;
  if (context.daypart === "NIGHT" && context.energy === "LOW" && context.continueIntent !== "EXPLORE" && strategy === "FOOD_DRINK_BREAK") score += 0.75;
  if (context.fixedAnchor.exists && context.minutesToAnchor !== null && context.minutesToAnchor <= ANCHOR_THRESHOLDS.imminent && strategy === "MOVE_TO_ANCHOR") score += context.fixedAnchor.destination ? 1 : 0;
  return { strategy, score, breakdown };
}

export function selectPrimaryStrategy(context: DecisionModelContext) {
  const { candidates, vetoed } = applyVetoRules(context);
  const scored = candidates.map(strategy => scoreStrategy(strategy, context)).sort((a, b) => b.score - a.score || STRATEGY_POOL.indexOf(a.strategy) - STRATEGY_POOL.indexOf(b.strategy));
  return { selected: scored[0], scored, vetoed: Object.fromEntries(vetoed) as Partial<Record<StrategyId, string>> };
}

export function decisionHorizon(context: DecisionModelContext) {
  return calculateConstraintMath(context).decisionHorizon;
}
