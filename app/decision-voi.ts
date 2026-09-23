import type { Locale } from "./mock-data.ts";
import type { DecisionContext, CurrentState } from "./decision-engine.ts";
import type { FixedAnchorStatus } from "./context-parser.ts";
import { buildDecisionContext } from "./decision-model.ts";
import { selectPrimaryStrategy } from "./decision-rules.ts";

export const MAX_PROGRESSIVE_QUESTIONS = 1;
export type ClarificationKind = "ANCHOR" | "LOCATION" | "ENERGY_INTENT";
export type ValueQuestion = {
  kind: "ENERGY_INTENT";
  prompt: string;
  hint: string;
  options: Array<{ label: string; state: CurrentState }>;
  scoreGap: number;
};

export function getHighValueQuestion(context: DecisionContext, locale: Locale): ValueQuestion | null {
  if (!context.noAnchorKnown || context.nextAnchor || context.currentState.length || context.lessWalking) return null;
  const model = buildDecisionContext(context);
  if (model.energy !== "UNKNOWN" || !["UNKNOWN", "NEUTRAL"].includes(model.continueIntent)) return null;
  const base = selectPrimaryStrategy(model).scored;
  if (base.length < 2) return null;
  const scoreGap = Math.abs(base[0].score - base[1].score);
  if (scoreGap > 1.5) return null;

  const rest = selectPrimaryStrategy(buildDecisionContext({ ...context, currentState: ["tired"] })).selected?.strategy;
  const explore = selectPrimaryStrategy(buildDecisionContext({ ...context, currentState: ["explore"] })).selected?.strategy;
  if (!rest || !explore || rest === explore) return null;
  return locale === "zh"
    ? { kind: "ENERGY_INTENT", prompt: "这段时间，你现在更需要哪一种？", hint: "这个答案会改变先休息还是继续探索。", options: [{ label: "想先歇一会儿", state: "tired" }, { label: "还想继续逛", state: "explore" }], scoreGap }
    : { kind: "ENERGY_INTENT", prompt: "What do you need more right now?", hint: "This changes whether the next move is recovery or exploration.", options: [{ label: "A short rest", state: "tired" }, { label: "Keep exploring", state: "explore" }], scoreGap };
}

export function chooseClarification(args: { context: DecisionContext; fixedAnchorStatus: FixedAnchorStatus; locale: Locale; questionsAsked: number }): { kind: ClarificationKind; valueQuestion?: ValueQuestion } | null {
  if (args.questionsAsked >= MAX_PROGRESSIVE_QUESTIONS) return null;
  if (args.fixedAnchorStatus === "UNKNOWN") return { kind: "ANCHOR" };
  if (!args.context.currentPlace && !args.context.coordinates) return { kind: "LOCATION" };
  const valueQuestion = getHighValueQuestion(args.context, args.locale);
  return valueQuestion ? { kind: "ENERGY_INTENT", valueQuestion } : null;
}
