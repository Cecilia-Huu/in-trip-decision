import type { DecisionModelContext } from "./decision-model.ts";
import { calculateConstraintMath, type ConstraintMath, type StrategyId } from "./decision-rules.ts";

export type SequenceId = "REST_THEN_MOVE" | "MOVE_THEN_REST" | "LIGHT_EXPLORE_THEN_MOVE" | "MOVE_THEN_LIGHT_EXPLORE";
export type SequenceBreakdown = {
  movementBurden: number;
  anchorRisk: number;
  fragmentationCost: number;
  energyFit: number;
  reversibility: number;
};
export type ScoredSequence = { id: SequenceId; score: number; breakdown: SequenceBreakdown };

function scoreSequence(id: SequenceId, context: DecisionModelContext, math: ConstraintMath): ScoredSequence {
  const moveFirst = id.startsWith("MOVE_");
  const restSequence = id.includes("REST");
  const tight = (math.usableWindow ?? 0) < 60;
  const movementBurden = moveFirst && context.energy === "LOW" ? 1.5 : !moveFirst && context.energy === "LOW" ? 1.75 : 1;
  const anchorRisk = moveFirst ? 0.25 : tight ? 1.25 : 0.6;
  const fragmentationCost = moveFirst ? 0.25 : 1.25;
  const energyFit = restSequence
    ? context.energy === "LOW" ? (moveFirst ? 1.25 : 2) : 1
    : context.energy === "HIGH" || context.continueIntent === "EXPLORE" ? 2 : 1;
  const reversibility = moveFirst ? 2 : 1.75;
  const breakdown = { movementBurden, anchorRisk, fragmentationCost, energyFit, reversibility };
  const score = energyFit + reversibility * 2 - movementBurden - anchorRisk * 2 - fragmentationCost;
  return { id, score: Math.round(score * 100) / 100, breakdown };
}

export function evaluateSequences(strategy: StrategyId, context: DecisionModelContext) {
  const math = calculateConstraintMath(context);
  const hasDestination = Boolean(context.fixedAnchor.destination || context.fixedAnchor.place);
  // Sequence order only adds value when there is enough room for two real actions.
  // Shorter windows stay with the proven single-action + transition behavior.
  if (!context.fixedAnchor.exists || !hasDestination || math.rawWindow === null || math.rawWindow < 120 || math.rawWindow > 180 || (math.usableWindow ?? 0) < 60) return { selected: null, scored: [] as ScoredSequence[] };

  if (["END_DAY", "SHORT_WAIT", "MOVE_TO_ANCHOR"].includes(strategy)) return { selected: null, scored: [] as ScoredSequence[] };
  const request = context.steering?.text.trim() || context.original.change;
  const localRest = /先(?:在这[里儿]?|原地|就近)?(?:坐|歇|休息)|走不动了|(?:sit|rest) (?:here|first)/i.test(request)
    && !/(?:不想|不要|不用|别)先|不想坐|don't (?:sit|rest)/i.test(request);
  const localExplore = /先(?:在这[里儿]?|就近|在附近)(?:逛|转|走走)|explore here first/i.test(request);
  const wantsExplore = context.steering?.intent === "explore" || localExplore;
  const restLike = localRest || (!wantsExplore && (strategy === "REST_NEARBY" || strategy === "FOOD_DRINK_BREAK" || context.energy === "LOW"));
  const ids: SequenceId[] = restLike
    ? ["REST_THEN_MOVE", "MOVE_THEN_REST"]
    : ["LIGHT_EXPLORE_THEN_MOVE", "MOVE_THEN_LIGHT_EXPLORE"];
  const scored = ids.map(id => scoreSequence(id, context, math)).sort((a, b) => b.score - a.score);
  // An explicit order takes precedence over the generic transition preference.
  const preferred = localRest ? "REST_THEN_MOVE" : localExplore ? "LIGHT_EXPLORE_THEN_MOVE" : null;
  return { selected: scored.find(item => item.id === preferred) ?? scored[0] ?? null, scored };
}
