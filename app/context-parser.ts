import type { Locale } from "./mock-data";
import type { CurrentState } from "./decision-engine";

export type FixedAnchorStatus = "UNKNOWN" | "NONE" | "KNOWN";

export type ParsedContext = {
  currentPlace?: string;
  nextAnchor?: { time: string; endTime?: string; label?: string; place?: string; destination?: string };
  currentState?: CurrentState;
  /** Three-state: UNKNOWN = not yet determined; NONE = user explicitly said no plans; KNOWN = anchor found in text. */
  fixedAnchorStatus: FixedAnchorStatus;
  /** @deprecated Derived from fixedAnchorStatus === "NONE". Use fixedAnchorStatus directly. */
  noAnchor: boolean;
  lessWalking?: boolean;
  indoors?: boolean;
  restAtHotel?: boolean;
  timeConstraint?: string;
};

// A deliberately bounded parser, not a claim of general language understanding.
export function extractContextFromText(text: string, locale: Locale): ParsedContext {
  const zh = locale === "zh";
  const clauses = text.trim().split(/[，。！？,!?;；\n]/).map(s => s.trim()).filter(Boolean);
  const explicitNone = /没有(?:固定|后面|接下来|其他|后续|必须赶到)?(?:的)?安排|没有预约|无固定安排|no (?:fixed )?plans?|nothing (?:planned|booked)/i.test(text);
  let currentState: CurrentState | undefined;
  if (/(好累|很累|有点累|累了|疲惫|腿.*走断|困了|睡懒觉|想睡|睡一觉|补觉|tired|exhausted|worn out|sleep in|nap)/i.test(text)) currentState = "tired";
  else if (/(不想.*(?:走|坐车)|少走|走不动|不想赶|less walking|not walk far|no more rushing)/i.test(text)) currentState = "lessWalking";
  else if (/(还想.*逛|继续逛|继续探索|回酒店.*(?:亏|可惜)|still want to explore|keep exploring)/i.test(text)) currentState = "explore";
  else if (/(随性|随便走走|spontaneous|play it by ear)/i.test(text)) currentState = "spontaneous";

  const numerals: Record<string, number> = { 一:1, 二:2, 两:2, 三:3, 四:4, 五:5, 六:6, 七:7, 八:8, 九:9, 十:10, 十一:11, 十二:12 };
  const timeOf = (clause: string) => {
    const digital = clause.match(/\b([01]?\d|2[0-3])[:：]([0-5]\d)\b/);
    if (digital) return `${digital[1].padStart(2,"0")}:${digital[2]}`;
    const hour = clause.match(/(早上|上午|下午|晚上|晚间|中午)?\s*(十二|十一|十|[一二两三四五六七八九]|1[0-2]|[1-9])\s*(?:点|\s*(am|pm)\b)/i);
    if (!hour) return undefined;
    // "六点" doesn't establish AM/PM. Keep the user's wording instead of inventing 06:00.
    if (!hour[1] && !hour[3] && !/晚餐|晚饭/.test(clause)) return hour[0].trim();
    let value = numerals[hour[2]] ?? Number(hour[2]);
    if ((/下午|晚上|晚间|pm/i.test(hour[0]) || /晚餐|晚饭/.test(clause)) && value < 12) value += 12;
    if (/am/i.test(hour[0]) && value === 12) value = 0;
    return `${String(value).padStart(2,"0")}:${/点半/.test(clause) ? "30" : "00"}`;
  };
  const anchorClause = clauses.find(c => timeOf(c) && /晚餐|吃饭|晚饭|用餐|演出|表演|音乐会|歌剧|火车|车次|预约|预订|入住|dinner|show|concert|opera|train|booking|reservation|check-?in/i.test(c));
  let nextAnchor: ParsedContext["nextAnchor"];
  if (anchorClause && !explicitNone) {
    const time = timeOf(anchorClause)!;
    const range = anchorClause.match(/([01]?\d|2[0-3])[:：]([0-5]\d)\s*(?:-|–|~|到|至)\s*([01]?\d|2[0-3])[:：]([0-5]\d)/);
    const endTime = range ? `${range[3].padStart(2, "0")}:${range[4]}` : undefined;
    const label = /晚餐|吃饭|晚饭|用餐|dinner/i.test(anchorClause) ? (zh ? "晚餐" : "Dinner")
      : /火车|车次|train/i.test(anchorClause) ? (zh ? "火车" : "Train")
      : /演出|表演|音乐会|歌剧|show|concert|opera/i.test(anchorClause) ? (zh ? "演出" : "Show")
      : /入住|check-?in/i.test(anchorClause) ? (zh ? "入住" : "Check-in")
      : /预约|预订|booking|reservation/i.test(anchorClause) ? (zh ? "预约" : "Booking")
      : undefined;
    const destination = /navigli/i.test(anchorClause) ? "Navigli"
      : anchorClause.match(/在\s*(.+?)\s*(?:有|吃|看|赶|坐|用餐)/)?.[1]?.trim()
      ?? anchorClause.match(/(?:dinner|show|train|concert|booking|check-?in)\s+(?:at|in|from)\s+(.+)$/i)?.[1]?.trim();
    nextAnchor = { time, endTime, label, place: destination, destination };
  }
  // Only location-bearing clauses are considered. A future dinner venue isn't the current place.
  const placeClause = clauses.find(c => c !== anchorClause && /(?:我(?:现在|就)?(?:正)?在|当前位置|I'm (?:at|near|in)|I am (?:at|near|in)|^在|^near |^at )/i.test(c));
  let currentPlace = placeClause?.match(/(?:我(?:现在|就)?(?:正)?在|当前位置[：:]?|I'm (?:at|near|in)|I am (?:at|near|in)|^在|^near |^at )\s*(.+)/i)?.[1]?.replace(/(?:\s*(?:有点累|好累|累了|而且|但是|并且| and (?:feel|I'm|I am))).*$/i, "").trim();
  if (!currentPlace) {
    const place = clauses.filter(c => c !== anchorClause).join(" ").match(/米兰大教堂(?:附近(?:的酒店)?)?|塞维利亚大教堂(?:附近)?|圣家堂(?:附近)?|milan cathedral|duomo di milano|seville cathedral|sagrada fam[ií]lia/i);
    currentPlace = place?.[0];
  }
  const nowClause = clauses.find(c => /(?:现在|now)/i.test(c) && timeOf(c));
  const lessWalking = /(少走|不想走|不要走|别走|不走远|不想.*坐车|less walk|not.*walk far|stay close)/i.test(text);
  const indoors = /(下雨|室内|raining|indoors)/i.test(text) && !/(没有下雨|没下雨|not raining)/i.test(text);
  if (/(还想.*(?:逛|玩)|继续逛|want to explore)/i.test(text) && !/(不想.*(?:逛|玩))/.test(text)) currentState = "explore";
  const restAtHotel = /酒店|hotel/i.test(currentPlace ?? "") && /(睡懒觉|睡一(?:觉|会)|补觉|想睡|sleep|nap)/i.test(text);

  // Derive fixedAnchorStatus:
  // KNOWN  = anchor found in text (nextAnchor set)
  // NONE   = user explicitly said no plans
  // UNKNOWN = no information either way
  const fixedAnchorStatus: FixedAnchorStatus = nextAnchor ? "KNOWN" : explicitNone ? "NONE" : "UNKNOWN";
  const noAnchor = fixedAnchorStatus === "NONE";

  return { currentPlace, currentState, nextAnchor, fixedAnchorStatus, noAnchor, lessWalking, indoors, restAtHotel, timeConstraint: nowClause ? timeOf(nowClause) : undefined };
}

export function needsAnchorQuestion(parsed: ParsedContext): boolean {
  // Ask whenever we don't yet know the anchor status and the situation isn't trivially self-contained.
  // KNOWN = anchor already in text, no need to ask.
  // NONE  = user already said no plans, no need to ask.
  // UNKNOWN = ask once, regardless of changeType.
  // Exceptions: restAtHotel (time window irrelevant) or the situation itself is just a hotel rest.
  if (parsed.nextAnchor) return false;             // KNOWN
  if (parsed.fixedAnchorStatus === "NONE") return false; // explicit "no plans"
  if (parsed.restAtHotel) return false;            // sleeping at hotel — time window irrelevant
  return true; // UNKNOWN — always ask once
}
