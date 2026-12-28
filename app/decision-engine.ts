import type { Locale } from "./mock-data";
import { buildDecisionContext, type DecisionModelContext } from "./decision-model.ts";
import { ANCHOR_THRESHOLDS, calculateConstraintMath, decisionHorizon, selectPrimaryStrategy, type ConstraintMath, type ScoreBreakdown, type StrategyId } from "./decision-rules.ts";
import { evaluateSequences, type ScoredSequence, type SequenceId } from "./decision-sequence.ts";

export type CurrentState = "tired" | "lessWalking" | "explore" | "spontaneous" | "endDay";
export type DecisionStrategy = StrategyId;
export type MapMode = "search" | "navigate";
export type Coordinates = { latitude: number; longitude: number };

export type DecisionContext = {
  change: string;
  currentPlace: string;
  coordinates?: Coordinates;
  noAnchorKnown?: boolean;
  timeConstraint?: string;
  currentTime: string;
  currentLocalTime?: string;
  lessWalking?: boolean;
  indoors?: boolean;
  nextAnchor: { time: string; endTime?: string; label?: string; place?: string; destination?: string } | null;
  currentState: CurrentState[];
  preferences: {
    travelMode?: "solo" | "withOthers";
    pace?: "slow" | "normal" | "active";
  };
};

export type DecisionStep = {
  label: string;
  title: string;
  detail: string;
  anchor?: boolean;
  category?: string;
  map?: { label: string; query: string; mode: MapMode; center?: Coordinates };
};

export type DecisionResult = {
  strategy: DecisionStrategy;
  title: string;
  summary: string;
  horizon: string;
  timeBudget: {
    label: string;
    detail: string;
    rawWindow: number | null;
    anchorBuffer: number;
    usableWindow: number | null;
  };
  steps: DecisionStep[];
  why: string;
  evidence: string[];
  currentLocalTime: string;
  revisit?: string;
  debug: {
    selected: StrategyId;
    daypart: DecisionModelContext["daypart"];
    minutesToAnchor: number | null;
    scores: Array<{ strategy: StrategyId; score: number; breakdown: ScoreBreakdown }>;
    vetoed: Partial<Record<StrategyId, string>>;
    sequence: { selected: SequenceId | null; scored: ScoredSequence[] };
    constraintMath: ConstraintMath;
    informationGainGuard: { passed: boolean; signals: string[] };
  };
};

export type DecisionEngine = (context: DecisionContext, locale: Locale, steering?: CurrentState | Steering) => DecisionResult;
export type Steering = { intent: CurrentState; lessWalking: boolean; indoors: boolean; text: string };

export function readCurrentClock(now = new Date()) {
  return { currentTime: now.toISOString(), currentLocalTime: [now.getHours(), now.getMinutes()].map(value => String(value).padStart(2, "0")).join(":") };
}

export function parseSteeringText(text: string): Steering | null {
  const lessWalking = /(少走|不想走|不要走|别走|不走远|不想.*坐车|不要跨区|less walk|not.*walk far|stay close)/i.test(text);
  const explore = /(想.*(?:逛|玩|继续)|继续.*(?:逛|看|玩)|探索|夜生活|夜景|explore|keep going|nightlife)/i.test(text) && !/(不想.*(?:逛|玩)|don't want to explore)/i.test(text);
  const indoors = /(下雨|室内|太热|太冷|rain|indoors|too hot|too cold)/i.test(text);
  const endDay = /(回酒店|回住处|想睡|今天就这样|不想继续|go back to (?:the )?(?:hotel|stay)|want to sleep|call it a day)/i.test(text);
  const rest = /(先坐|先歇|走不动|累|休息|想坐|想歇|tired|rest|sit down|worn out)/i.test(text);
  const different = /(换个感觉|换一种|随性|随便走走|不想赶|different|change the feel|spontaneous)/i.test(text);
  const intent: CurrentState | null = endDay ? "endDay" : explore ? "explore" : rest || lessWalking ? "lessWalking" : indoors || different ? "spontaneous" : null;
  return intent ? { intent, lessWalking, indoors, text: text.trim() } : null;
}

type Category = {
  id: string;
  label: string;
  action: string;
  detail: string;
  query?: string;
  cta?: string;
};

const anchorRangeOf = (anchor: NonNullable<DecisionContext["nextAnchor"]>) => anchor.endTime ? `${anchor.time}–${anchor.endTime}` : anchor.time;
const anchorLabelOf = (anchor: NonNullable<DecisionContext["nextAnchor"]>) => anchor.label ?? (anchor.destination ? "" : anchor.place ?? "");
const anchorLocationOf = (anchor: NonNullable<DecisionContext["nextAnchor"]>) => (anchor.label ? anchor.place ?? anchor.destination ?? "" : cleanDestination(anchor));

const cleanDestination = (anchor: NonNullable<DecisionContext["nextAnchor"]>) => (anchor.destination || anchor.place || "")
  .replace(/(已预订|预订|预约|晚餐|晚饭|\s*·\s*)/g, " ")
  .replace(/\b(dinner|reservation|reserved|in)\b/gi, " ")
  .replace(/\s+/g, " ")
  .trim();

function formatClock(total: number, locale: Locale) {
  const nextDay = total >= 1440;
  const time = `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
  return nextDay ? (locale === "zh" ? `次日 ${time}` : `Tomorrow ${time}`) : time;
}

export function selectPlaceCategory(strategy: StrategyId, context: DecisionModelContext, locale: Locale): Category {
  const zh = locale === "zh";
  const t = (cn: string, en: string) => zh ? cn : en;
  const explicitPark = Boolean(context.explicitPreference && /公园|park/i.test(context.explicitPreference));
  if (strategy === "REST_NEARBY" && ["NIGHT", "LATE_NIGHT"].includes(context.daypart)) return {
    id: "food_open_now",
    label: t("夜间休息", "Evening break"),
    action: t("先看看附近还有哪些营业中的餐厅可以坐下", "Check nearby restaurants still open for seating"),
    detail: t("出发前确认营业时间和堂食情况。", "Check hours and dine-in availability before leaving."),
    query: "restaurants open now",
    cta: t("查附近仍营业的餐厅", "Search for open restaurants"),
  };
  if (strategy === "REST_NEARBY") return {
    id: "cafe_bakery",
    label: t("咖啡馆 / 面包店 / 安静室内空间", "Café / bakery / quiet indoor space"),
    action: t("找一家能坐下的咖啡馆、面包店或安静室内空间", "Find a café, bakery, or quiet indoor place with seating"),
    detail: t("先恢复体力，不需要现在决定之后整晚。", "Recover first; you do not need to decide the rest of the evening yet."),
    query: "cafes and bakeries",
    cta: t("在地图里找附近能坐的地方", "Find somewhere to sit in Maps"),
  };
  if (strategy === "FOOD_DRINK_BREAK") {
    const late = context.daypart === "NIGHT" || context.daypart === "LATE_NIGHT";
    return {
      id: late ? "food_open_now" : "food_drink",
      label: t("简餐 / 甜点 / 咖啡", "Casual food / dessert / coffee"),
      action: late ? t("找一个现在仍可进入的室内吃喝选择", "Find an indoor food or drink option that is open now") : t("找个地方简单吃喝、补充体力", "Stop for a casual bite or drink"),
      detail: t("让地图筛选当前营业的选择；这里不预设具体店。", "Let Maps filter what is currently open; no specific venue is assumed here."),
      query: late ? "food open now" : "casual food cafes",
      cta: late ? t("在地图里找仍营业的吃喝选择", "Find food or drink open now in Maps") : t("在地图里找附近的简餐或咖啡", "Find casual food or coffee in Maps"),
    };
  }
  if (strategy === "LIGHT_EXPLORE") {
    if (context.environmentConstraint === "RAIN" || context.environmentConstraint === "HEAT" || context.environmentConstraint === "COLD") return selectPlaceCategory("INDOOR_LOW_COMMITMENT", context, locale);
    if (explicitPark) return {
      id: "park",
      label: t("附近公园", "Nearby park"),
      action: t("按你的意愿，就近看看公园", "Follow your preference and look for a nearby park"),
      detail: t("只提供地点方向；请在地图里确认开放情况和实际环境。", "This is only a place direction; check access and conditions in Maps."),
      query: "parks",
      cta: t("在地图里看看附近公园", "Find nearby parks in Maps"),
    };
    const night = context.daypart === "NIGHT" || context.daypart === "LATE_NIGHT";
    return {
      id: night ? "night_area" : "nearby_explore",
      label: night ? t("附近街区 / 小店区域", "Nearby streets / small-shop area") : t("附近街区 / 公园 / 小店区域", "Nearby streets / park / small-shop area"),
      action: night ? t("只在附近找一段随时能结束的小探索", "Keep to a nearby, easy-to-end exploration") : t("在附近街区、公园或小店区域轻逛", "Explore nearby streets, a park, or a small-shop area"),
      detail: t("保持低承诺，不跨区，也不增加大型景点。", "Keep it low-commitment, stay local, and skip another major sight."),
      query: night ? "things to do open now" : "parks and shopping streets",
      cta: t("在地图里看看附近可逛的地方", "See nearby places to explore in Maps"),
    };
  }
  if (strategy === "INDOOR_LOW_COMMITMENT") return {
    id: "indoor_low_commitment",
    label: t("室内公共空间 / 商场 / 咖啡馆", "Indoor public space / mall / café"),
    action: t("找一个不用预约、随时能离开的室内空间", "Find an indoor place that needs no booking and is easy to leave"),
    detail: t("把环境影响和行动成本降下来。", "Reduce exposure to the conditions and keep effort low."),
    query: "indoor places open now",
    cta: t("在地图里找附近室内空间", "Find nearby indoor places in Maps"),
  };
  if (strategy === "END_DAY") return {
    id: "return_to_stay",
    label: t("住处 / 酒店", "Accommodation / hotel"),
    action: t("结束今天的活动，回住处休息", "End today’s activities and return to your stay"),
    detail: t("如果已经在住处，就直接休息；不再硬塞第二个安排。", "If you are already there, rest; do not force in a second activity."),
  };
  if (strategy === "SHORT_WAIT") return {
    id: "short_wait",
    label: t("短暂停留", "Short wait"),
    action: t("留在附近短暂等待", "Wait nearby for a short while"),
    detail: t("不再加入新活动，先确认固定安排和路线。", "Add no activity; confirm the fixed plan and route."),
  };
  const anchor = context.original.nextAnchor;
  const destination = anchor ? cleanDestination(anchor) : "";
  return {
    id: "anchor_area",
    label: t("固定安排所在区域", "Fixed-plan area"),
    action: destination ? t(`开始前往 ${destination}`, `Start toward ${destination}`) : t("先核对固定安排的地址和路线", "Check the fixed plan’s address and route"),
    detail: t("地图负责具体路线和时间；这里不估算 ETA。", "Maps handles the route and timing; no ETA is estimated here."),
    query: destination || undefined,
    cta: destination ? t(`导航到 ${destination}`, `Navigate to ${destination}`) : undefined,
  };
}

function mapAction(category: Category, context: DecisionModelContext): DecisionStep["map"] {
  if (!category.query || !category.cta) return undefined;
  if (category.id === "anchor_area") {
    const query = /^navigli$/i.test(category.query) ? "Navigli, Milan" : category.query;
    return { label: category.cta, query, mode: "navigate" };
  }
  const place = context.location.label;
  return {
    label: category.cta,
    query: category.query + (context.location.lat !== undefined || !place ? "" : ` near ${place}`),
    mode: "search",
    center: context.location.lat !== undefined && context.location.lng !== undefined ? { latitude: context.location.lat, longitude: context.location.lng } : undefined,
  };
}

function resultCopy(strategy: StrategyId, context: DecisionModelContext, locale: Locale, sequence: SequenceId | null) {
  const zh = locale === "zh";
  const t = (cn: string, en: string) => zh ? cn : en;
  const nearAnchor = context.minutesToAnchor !== null && context.minutesToAnchor <= 60;
  if (sequence === "MOVE_THEN_REST") return { title: t("先去下一站附近，再坐下休息。", "Move near the next stop first, then sit down and rest."), summary: t("早点到附近，坐下来就不用惦记着赶路了。", "Remove the later move first, then use the remaining window to recover.") };
  if (sequence === "REST_THEN_MOVE") return { title: t("先短暂休息，再去下一站。", "Rest briefly, then head to the next stop."), summary: t("就近找个座位，出发前先查一下路线。", "Cap the rest and preserve the transition buffer for the move.") };
  if (sequence === "MOVE_THEN_LIGHT_EXPLORE") return { title: t("先去下一站附近，再轻逛。", "Move near the next stop first, then explore lightly."), summary: t("到了再看还有多久，沿附近的街道走一小段。", "Lower anchor risk first, then use the remainder for an easy-to-end exploration.") };
  if (sequence === "LIGHT_EXPLORE_THEN_MOVE") return { title: t("先轻逛一小段，再去下一站。", "Explore briefly, then move to the next stop."), summary: t("留在附近走走，出发前看一眼路况。", "Use only part of the usable window and stop when the transition reserve begins.") };
  if (strategy === "MOVE_TO_ANCHOR") return { title: t("不再加活动，现在去固定安排。", "Add nothing else; head to the fixed plan now."), summary: t("先在地图里确认路线，把剩余时间留给移动。", "Check the route in Maps and leave the remaining time for the move.") };
  if (strategy === "SHORT_WAIT") return { title: t("不再塞新活动，就近等一会儿。", "Add no activity; wait nearby."), summary: t("先核对时间和路线，避免为了填空档增加风险。", "Confirm the time and route instead of filling the gap.") };
  if (strategy === "END_DAY") return { title: t("今天就到这里，回住处休息。", "Call it a day and return to your stay."), summary: t("不再硬塞第二个安排，明天再继续。", "Do not force in another activity; continue tomorrow.") };
  if (strategy === "FOOD_DRINK_BREAK" && (context.daypart === "NIGHT" || context.daypart === "LATE_NIGHT")) return { title: t("今晚不用再补行程了。", "You do not need to add another plan tonight."), summary: t("想再待一会儿，就只留一个附近、随时能结束的选择。", "If you want to stay out, keep just one nearby option that is easy to end.") };
  if (strategy === "REST_NEARBY") return { title: nearAnchor ? t("先短暂坐一会儿，再去下一站。", "Sit briefly, then head to the next stop.") : t("先恢复体力，再决定要不要继续。", "Recover first, then decide whether to continue."), summary: t("今天不再补大型景点，先降低体力和移动负担。", "Skip another major sight and reduce effort and movement first.") };
  if (strategy === "LIGHT_EXPLORE") return {
    title: context.movementTolerance === "LOW"
      ? t("不跨区，就在附近轻轻逛。", "Stay local and explore lightly.")
      : context.energy === "LOW"
        ? t("保留一点探索，但把范围留在附近。", "Keep some exploration, but keep it nearby.")
        : t("趁状态还好，就近轻逛一段。", "Use the energy you have for a light nearby exploration."),
    summary: t("只选低承诺、随时可以结束的体验。", "Choose only a low-commitment experience that is easy to end."),
  };
  return { title: t("先转到室内，保留随时结束的余量。", "Move indoors and keep an easy exit."), summary: t("不增加预约，也不为了补景点跨区移动。", "Add no booking and do not cross town to replace a sight.") };
}

function buildTimeBudget(context: DecisionModelContext, math: ConstraintMath, locale: Locale): DecisionResult["timeBudget"] {
  const zh = locale === "zh";
  const t = (cn: string, en: string) => zh ? cn : en;
  if (math.rawWindow !== null) {
    const usable = math.usableWindow ?? 0;
    return {
      label: usable > 0 ? t(`可自由安排约 ${usable} 分钟`, `Actually free to plan: about ${usable} min`) : t("现在不适合再插入活动", "There is no usable activity window now"),
      detail: t(`距 ${context.fixedAnchor.time} 约 ${math.rawWindow} 分钟 · 建议预留约 ${math.anchorBuffer} 分钟用于移动和余量（不是地图预计时间）`, `About ${math.rawWindow} min until ${context.fixedAnchor.time} · suggest keeping about ${math.anchorBuffer} min for movement and margin (not a Maps ETA)`),
      rawWindow: math.rawWindow,
      anchorBuffer: math.anchorBuffer,
      usableWindow: math.usableWindow,
    };
  }
  return {
    label: t(`本轮只安排约 ${math.decisionHorizon} 分钟`, `Plan only about ${math.decisionHorizon} min this round`),
    detail: t("没有固定安排，用短窗口和低承诺避免把接下来排满。", "With no fixed anchor, a short low-commitment window avoids overplanning."),
    rawWindow: null,
    anchorBuffer: 0,
    usableWindow: null,
  };
}

function buildTradeoffReason(strategy: StrategyId, context: DecisionModelContext, locale: Locale, math: ConstraintMath, sequence: SequenceId | null) {
  const zh = locale === "zh";
  const t = (cn: string, en: string) => zh ? cn : en;
  const gap = context.minutesToAnchor;
  if (sequence === "MOVE_THEN_REST") return t(`如果先在原地休息，之后还要重新移动一次。先过去，休息时就不用再为 ${context.fixedAnchor.time} 的安排赶路。`, `Resting here would leave another move for later. Move first so you can relax near your ${context.fixedAnchor.time} plan.`);
  if (sequence === "REST_THEN_MOVE") return t(`先休息更符合你现在的体力，但会把移动留到后面；因此休息只占用可用窗口的一部分，预留的 ${math.anchorBuffer} 分钟不动。`, `Resting first fits your energy, but leaves movement for later; keep the rest within part of the usable window and protect the ${math.anchorBuffer}-minute transition reserve.`);
  if (sequence === "MOVE_THEN_LIGHT_EXPLORE") return t(`先去固定安排附近，会少一次临近时间点的切换；到达后再轻逛，既保留体验，也能随时结束。`, `Moving near the anchor first removes a late transition; exploring there keeps the experience while remaining easy to stop.`);
  if (sequence === "LIGHT_EXPLORE_THEN_MOVE") return t(`先轻逛能利用当前区域，但会增加一次按时收尾的要求；所以只使用可用窗口的一部分，并把 ${math.anchorBuffer} 分钟完整留给移动。`, `Exploring first uses the current area but requires a timely stop; use only part of the usable window and protect the full ${math.anchorBuffer}-minute transition reserve.`);
  if (gap !== null && gap <= 0) return t(`设备时间已经超过 ${context.fixedAnchor.time}；这次不再插入活动，先核对日期、时区和安排是否仍有效。`, `Your device clock is past ${context.fixedAnchor.time}; add nothing and check the date, timezone, and whether the plan is still valid.`);
  if (gap !== null && gap <= 30) return t(`距离 ${context.fixedAnchor.time} 只剩约 ${gap} 分钟，建议把这段时间全部预留给移动和余量；这不是地图预计时间。此时新增活动的收益低于迟到风险，所以只移动或短暂等待。`, `Only about ${gap} minutes remain before ${context.fixedAnchor.time}; keep that window for movement and margin. This is not a Maps ETA. Another activity adds less value than the anchor risk, so only move or wait briefly.`);
  if (gap !== null && gap <= ANCHOR_THRESHOLDS.near) return t(`距离 ${context.fixedAnchor.time} 只剩约 ${gap} 分钟${context.energy === "LOW" ? "，而且你已经有点累" : ""}；因此不再补景点，只留一个短暂停留并尽快转向固定安排。`, `About ${gap} minutes remain before ${context.fixedAnchor.time}${context.energy === "LOW" ? ", and your energy is low" : ""}; skip another sight, keep any pause short, and transition to the fixed plan.`);
  if (context.daypart === "LATE_NIGHT" && strategy === "END_DAY") return t("现在已经很晚，而且你没有必须赶到的安排；继续增加活动的收益不高，所以这次直接结束今天。", "It is very late and there is no fixed plan to reach; another activity adds little value, so end the day here.");
  if (context.daypart === "NIGHT" && context.energy === "LOW" && strategy === "FOOD_DRINK_BREAK") return t(`现在已经比较晚，而且体力偏低；再增加长时间活动的收益低于行动成本，所以只把未来 ${math.decisionHorizon} 分钟留给一个附近、随时能结束的室内选择。`, `It is late and your energy is low; the benefit of another long activity is lower than its effort, so keep the next ${math.decisionHorizon} minutes to one nearby indoor option that is easy to end.`);
  if (context.continueIntent === "EXPLORE" && context.energy === "LOW") return t(`你还想继续，但体力已经偏低${context.movementTolerance === "LOW" ? "，也不想走远" : ""}；因此保留探索感，同时放弃跨区和大型景点。`, `You want to continue, but your energy is low${context.movementTolerance === "LOW" ? " and you do not want to go far" : ""}; keep some exploration while dropping cross-town movement and major sights.`);
  if ((context.daypart === "NIGHT" || context.daypart === "LATE_NIGHT") && context.continueIntent === "EXPLORE") return t("现在虽然已是夜间，但你明确还想继续；因此不强行结束今天，只把选择收缩为附近、低承诺且随时能结束的活动。", "Although it is night, you explicitly want to continue; do not force an end, but narrow the choice to something nearby, low-commitment, and easy to stop.");
  if (gap !== null && gap > ANCHOR_THRESHOLDS.near && gap <= ANCHOR_THRESHOLDS.window && context.energy === "LOW") return t(`你当前体力偏低，之后还有 ${context.fixedAnchor.time} 的固定安排；与其补一个高投入景点，不如先恢复体力，并把移动留给下一站。`, `Your energy is low and you have a fixed plan at ${context.fixedAnchor.time}; instead of adding a demanding sight, recover first and reserve the move for the next stop.`);
  if (context.environmentConstraint !== "UNKNOWN" && context.environmentConstraint !== "NONE") return t("你明确提到了环境不适，所以户外和长时间移动被排除；这次优先选择无需预约、随时能离开的室内安排。", "You explicitly mentioned uncomfortable conditions, so outdoor and long-movement options were removed; use an indoor, no-booking option that is easy to leave.");
  if (context.movementTolerance === "LOW" && strategy === "LIGHT_EXPLORE") return t("你还想继续体验，但不想走太远；因此活动范围只留在当前区域，并放弃跨区和大型景点。", "You still want an experience but do not want to walk far; stay in the current area and drop cross-town movement and major sights.");
  if (context.energy === "HIGH" && strategy === "LIGHT_EXPLORE") return t(`你还有精力，也没有固定安排；把本轮 ${math.decisionHorizon} 分钟中的最多 60 分钟用于可随时结束的探索，比提前结束或投入大型景点更匹配。`, `You have energy and no fixed anchor; using at most 60 of this ${math.decisionHorizon}-minute horizon for an easy-to-end exploration fits better than stopping now or committing to a major sight.`);
  if (context.energy === "LOW") return t(`你当前体力偏低；与其用 ${math.decisionHorizon} 分钟重新补一个高投入景点，不如先降低行动成本，并保留随时结束的余地。`, `Your energy is low; rather than spend the ${math.decisionHorizon}-minute horizon on another demanding sight, reduce effort and keep an easy exit.`);
  return t(`当前体力和偏好仍不明确，所以把本轮限制在 ${math.decisionHorizon} 分钟，并优先选择低承诺、可随时结束的安排。`, `Energy and intent remain unclear, so cap this decision at ${math.decisionHorizon} minutes and prefer something low-commitment and easy to end.`);
}

function informationGainGuard(strategy: StrategyId, context: DecisionModelContext, math: ConstraintMath, sequence: SequenceId | null) {
  const signals: string[] = [];
  if (math.rawWindow !== null) signals.push("TIME_BUDGET", "ANCHOR");
  else if (math.decisionHorizon > 0) signals.push("TIME_HORIZON");
  if (sequence) signals.push("SEQUENCE", "FRAGMENTATION");
  if (context.movementTolerance === "LOW" || sequence?.startsWith("MOVE_")) signals.push("MOVEMENT");
  if (["LIGHT_EXPLORE", "INDOOR_LOW_COMMITMENT", "FOOD_DRINK_BREAK", "REST_NEARBY"].includes(strategy)) signals.push("COMMITMENT");
  if (context.energy !== "UNKNOWN" || context.continueIntent !== "UNKNOWN") signals.push("USER_STATE");
  return { passed: signals.length >= 2, signals: [...new Set(signals)] };
}

function buildEvidence(context: DecisionModelContext, locale: Locale) {
  const zh = locale === "zh";
  const evidence: string[] = [];
  if (context.daypart === "NIGHT") evidence.push(zh ? `${context.currentLocalTime} · 夜间` : `${context.currentLocalTime} · night`);
  if (context.daypart === "LATE_NIGHT") evidence.push(zh ? `${context.currentLocalTime} · 深夜` : `${context.currentLocalTime} · late night`);
  if (context.energy === "LOW") evidence.push(zh ? "体力偏低" : "Low energy");
  else if (context.energy === "HIGH") evidence.push(zh ? "还有精力" : "Energy available");
  if (context.continueIntent === "EXPLORE") evidence.push(zh ? "明确还想继续" : "Explicit intent to continue");
  if (context.movementTolerance === "LOW") evidence.push(zh ? "不想走太远" : "Stay close");
  if (context.fixedAnchor.exists) evidence.push(`${context.fixedAnchor.time} ${context.fixedAnchor.label}`);
  else if (context.original.noAnchorKnown) evidence.push(zh ? "没有固定安排" : "No fixed plan");
  return evidence.slice(0, 3);
}

function buildSteps(strategy: StrategyId, context: DecisionModelContext, locale: Locale, sequence: SequenceId | null, math: ConstraintMath): { steps: DecisionStep[]; revisit?: string } {
  const zh = locale === "zh";
  const t = (cn: string, en: string) => zh ? cn : en;
  const now = context.minuteOfDay;
  const gap = context.minutesToAnchor;
  const horizon = decisionHorizon(context);
  const category = selectPlaceCategory(strategy, context, locale);
  const steps: DecisionStep[] = [];
  const primaryMap = mapAction(category, context);
  const anchor = context.original.nextAnchor;
  const anchorCategory = anchor ? selectPlaceCategory("MOVE_TO_ANCHOR", context, locale) : null;
  const anchorStep = anchor ? { label: t("固定安排", "Fixed plan"), title: [anchorRangeOf(anchor), anchorLabelOf(anchor)].filter(Boolean).join(" · "), detail: gap !== null && gap <= 0 ? t("时间待核对 · 不自动改到明天", "Time needs checking · not moved to tomorrow") : anchorLocationOf(anchor) || t("原安排保留", "Original plan kept"), anchor: true } satisfies DecisionStep : null;
  let activeEnd = now;

  if (sequence && anchorCategory) {
    const moveMap = mapAction(anchorCategory, context);
    const activityStrategy = sequence.includes("REST") ? "REST_NEARBY" : "LIGHT_EXPLORE";
    const activityCategory = selectPlaceCategory(activityStrategy, context, locale);
    const activityDuration = activityStrategy === "REST_NEARBY" ? 40 : Math.min(60, math.decisionHorizon);
    const moveFirst = sequence.startsWith("MOVE_");
    if (moveFirst) {
      const nearby = activityCategory.query && moveMap ? {
        mode: "search" as const,
        query: activityCategory.query + " near " + moveMap.query,
        label: t("在 " + moveMap.query + " 附近找" + (activityStrategy === "REST_NEARBY" ? "座位" : "可逛的地方"), "Search near " + moveMap.query),
      } : undefined;
      steps.push({ label: t("现在开始", "Start now"), title: anchorCategory.action, detail: anchorCategory.detail, category: anchorCategory.label, ...(moveMap ? { map: moveMap } : {}) });
      steps.push({ label: t(`到达后 · 最多约 ${activityDuration} 分钟`, `After arrival · up to about ${activityDuration} min`), title: activityCategory.action, detail: t("活动留在固定安排所在区域，随时可以结束。", "Keep the activity in the anchor area so it can end at any time."), category: activityCategory.label, map: nearby });
    } else {
      const activityMap = mapAction(activityCategory, context);
      activeEnd = now + activityDuration;
      const cutoff = formatClock(now + (math.usableWindow ?? 0), locale);
      steps.push({ label: `${formatClock(now, locale)}–${formatClock(activeEnd, locale)}`, title: activityCategory.action, detail: activityCategory.detail, category: activityCategory.label, ...(activityMap ? { map: activityMap } : {}) });
      steps.push({ label: t(`${formatClock(activeEnd, locale)} 后`, `After ${formatClock(activeEnd, locale)}`), title: anchorCategory.action, detail: t(`建议 ${cutoff} 前出发，预留约 ${math.anchorBuffer} 分钟。实际路程请看地图。`, `Aim to leave by ${cutoff}, allowing ${math.anchorBuffer} minutes (not a Maps ETA).`), category: anchorCategory.label, ...(moveMap ? { map: moveMap } : {}) });
    }
  } else if (strategy === "END_DAY") {
    steps.push({ label: t(`${formatClock(now, locale)} 起`, `From ${formatClock(now, locale)}`), title: category.action, detail: category.detail, category: category.label });
  } else if (strategy === "MOVE_TO_ANCHOR" || strategy === "SHORT_WAIT") {
    steps.push({ label: t(`${formatClock(now, locale)} 起`, `From ${formatClock(now, locale)}`), title: category.action, detail: category.detail, category: category.label, ...(primaryMap ? { map: primaryMap } : {}) });
  } else if (gap !== null && gap > ANCHOR_THRESHOLDS.imminent && gap <= ANCHOR_THRESHOLDS.near) {
    const pause = Math.min(30, math.decisionHorizon);
    activeEnd = now + pause;
    steps.push({ label: `${formatClock(now, locale)}–${formatClock(now + pause, locale)}`, title: category.action, detail: category.detail, category: category.label, ...(primaryMap ? { map: primaryMap } : {}) });
    if (anchorCategory) {
      const nextMap = mapAction(anchorCategory, context);
      steps.push({ label: t(`${formatClock(now + pause, locale)} 后`, `After ${formatClock(now + pause, locale)}`), title: anchorCategory.action, detail: anchorCategory.detail, category: anchorCategory.label, ...(nextMap ? { map: nextMap } : {}) });
    }
  } else {
    const duration = strategy === "REST_NEARBY" ? Math.min(40, horizon) : strategy === "FOOD_DRINK_BREAK" ? Math.min(context.daypart === "NIGHT" ? 38 : 45, horizon) : Math.min(context.energy === "LOW" ? 45 : 60, horizon);
    activeEnd = now + duration;
    steps.push({ label: `${formatClock(now, locale)}–${formatClock(now + duration, locale)}`, title: category.action, detail: category.detail, category: category.label, ...(primaryMap ? { map: primaryMap } : {}) });
    if (anchor && gap !== null && gap > ANCHOR_THRESHOLDS.near && gap <= ANCHOR_THRESHOLDS.window && anchorCategory) {
      const nextMap = mapAction(anchorCategory, context);
      steps.push({ label: t(`${formatClock(now + duration, locale)} 后`, `After ${formatClock(now + duration, locale)}`), title: anchorCategory.action, detail: anchorCategory.detail, category: anchorCategory.label, ...(nextMap ? { map: nextMap } : {}) });
    }
  }
  if (anchorStep) steps.push(anchorStep);
  const revisit = !anchor && strategy !== "END_DAY" ? (context.daypart === "NIGHT" || context.daypart === "LATE_NIGHT" ? t(`${formatClock(activeEnd, locale)} 后，根据状态决定直接结束今天。`, `After ${formatClock(activeEnd, locale)}, decide whether to end the day.`) : t(`${formatClock(activeEnd, locale)} 后，再按当时状态决定下一段。`, `After ${formatClock(activeEnd, locale)}, decide the next part based on how you feel.`)) : undefined;
  return { steps, revisit };
}

export const localDecisionEngine: DecisionEngine = (context, locale, steering) => {
  const model = buildDecisionContext(context, steering);
  const selection = selectPrimaryStrategy(model);
  const strategy = selection.selected?.strategy ?? "SHORT_WAIT";
  const constraintMath = calculateConstraintMath(model);
  const sequenceSelection = evaluateSequences(strategy, model);
  const sequence = sequenceSelection.selected?.id ?? null;
  const copy = resultCopy(strategy, model, locale, sequence);
  const plan = buildSteps(strategy, model, locale, sequence, constraintMath);
  const timeBudget = buildTimeBudget(model, constraintMath, locale);
  const guard = informationGainGuard(strategy, model, constraintMath, sequence);
  const why = guard.passed
    ? buildTradeoffReason(strategy, model, locale, constraintMath, sequence)
    : locale === "zh"
      ? `当前信息不足以支持高投入安排，所以只处理未来 ${constraintMath.decisionHorizon} 分钟，并保留随时结束的余地。`
      : `There is not enough context for a high-commitment plan, so cover only the next ${constraintMath.decisionHorizon} minutes and keep an easy exit.`;
  return {
    strategy,
    title: copy.title,
    summary: copy.summary,
    currentLocalTime: model.currentLocalTime,
    horizon: locale === "zh" ? `本次只处理约 ${decisionHorizon(model)} 分钟` : `This decision covers about ${decisionHorizon(model)} minutes`,
    timeBudget,
    steps: plan.steps,
    why,
    evidence: buildEvidence(model, locale),
    revisit: plan.revisit,
    debug: {
      selected: strategy,
      daypart: model.daypart,
      minutesToAnchor: model.minutesToAnchor,
      scores: selection.scored.map(item => ({ ...item, score: Math.round(item.score * 100) / 100 })),
      vetoed: selection.vetoed,
      sequence: { selected: sequence, scored: sequenceSelection.scored },
      constraintMath,
      informationGainGuard: guard,
    },
  };
};

export function createMapLinks(query: string, mode: MapMode = "search", center?: Coordinates) {
  const encoded = encodeURIComponent(query);
  if (center && mode === "search") {
    const coordinate = `${center.latitude},${center.longitude}`;
    return [
      { id: "apple", label: "Apple Maps", href: `https://maps.apple.com/?q=${encoded}&sll=${encodeURIComponent(coordinate)}` },
      { id: "google", label: "Google Maps", href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${query} near ${coordinate}`)}` },
    ] as const;
  }
  if (mode === "navigate") {
    return [
      { id: "apple", label: "Apple Maps", href: `https://maps.apple.com/?daddr=${encoded}` },
      { id: "google", label: "Google Maps", href: `https://www.google.com/maps/dir/?api=1&destination=${encoded}` },
      { id: "amap", label: "高德地图", href: `https://uri.amap.com/search?keyword=${encoded}&callnative=1` },
    ] as const;
  }
  return [
    { id: "apple", label: "Apple Maps", href: `https://maps.apple.com/?q=${encoded}` },
    { id: "google", label: "Google Maps", href: `https://www.google.com/maps/search/?api=1&query=${encoded}` },
    { id: "amap", label: "高德地图", href: `https://uri.amap.com/search?keyword=${encoded}&callnative=1` },
  ] as const;
}
