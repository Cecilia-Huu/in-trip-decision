import type { DecisionContext, DecisionResult } from "./decision-engine.ts";
import type { Locale } from "./mock-data.ts";

type Idea = [string,string,string,string,string];
const milan: Idea[] = [
  ["布雷拉街区","Brera","从 Via Brera 开始，只逛一条街的画廊橱窗，看到喜欢的再进去。","Start at Via Brera and browse gallery windows along one street.","Via Brera, Milano"],
  ["纳维利运河","Navigli","从 Darsena 沿运河走到第一座桥，想停就停，不用走完全程。","Start at Darsena and follow the canal to the first bridge.","Darsena, Milano"],
  ["埃马努埃莱二世长廊","Galleria Vittorio Emanuele II","走到玻璃穹顶下，抬头看看拱顶，再找找脚下的公牛马赛克。","Look up at the glass dome, then find the bull mosaic underfoot.","Galleria Vittorio Emanuele II, Milano"],
];
const wander: Idea[] = [
  ["逛一家独立书店","Browse a bookshop","翻翻当地摄影集，挑一张最像今天的明信片。","Browse local photo books and pick a postcard that feels like today.","independent bookshop"],
  ["找一座当地市场","Visit a market","挑一个没见过的摊位，尝一点当地小吃。","Pick an unfamiliar stall and try a local snack.","food market"],
  ["沿水边走到第一座桥","Walk to the first bridge","先在地图看看有没有步道。走到第一座桥就折返。","Check for a waterfront path first, then turn back at the first bridge.","waterfront promenade"]
];
const inside: Idea[] = [wander[0],["逛一段有顶长廊","Explore a covered arcade","看橱窗和建筑细节，不用为逛完一整座商场赶路。","Look at the shopfronts and architecture in one arcade.","covered shopping arcade"],["找一个小型展厅","Try a small gallery","只看一个展厅，先查是否开放、是否要预约。","Visit one room. Check opening hours and admission first.","art gallery"]];
const rest: Idea[] = [
  ["找个靠窗的座位","Find a window seat","挑一家能坐下的甜品店，歇脚也能看街景。","Watch street life from a seated dessert shop.","dessert shop seating"],
  ["到图书馆歇脚","Take a library break","先确认访客能否入内，找个座位翻翻当地杂志。","Check visitor access and sit down with a local magazine.","public library"],
  ["找一处室内休息区","Find indoor seating","看看商场有没有公共座椅，不必为了坐下再点一杯。","Check for public benches in a shopping centre.","shopping centre seating"]
];
const food: Idea[] = [["尝一份当地小吃","Try a local snack","选能堂食的小店，先看是否还接单。","Check that the kitchen is still serving.","local restaurant open now"],["找家热汤面馆","Stop for noodles","想坐下来吃点热的，可以先查堂食和打烊时间。","Check dine-in hours before heading out.","noodle restaurant open now"]];
const eveningWalk: Idea[] = [
 ["看一段亮灯的街景","See the city lights","先查亮灯的广场，选一条熟悉、方便返回的路线。","Check the route back before choosing a lit square.","public square"],
 ["听一会儿现场音乐","Listen to live music","先查今晚有没有演出，以及是否需要门票。","Check tonight’s programme and ticket requirements.","live music open now"]
];
const night: Idea[] = [food[0],["看看附近酒店的休息厅","Look for a hotel lounge","先确认对外开放和最低消费，太远就别绕路。","Check public access and minimum spend first.","hotel lounge open now"]];
export function localIdeas(ctx:DecisionContext,r:DecisionResult,locale:Locale,index:number) {
  const pos = r.steps.findIndex(s=>!s.anchor && s.map?.mode==="search");
  if(pos<0 || r.strategy==="END_DAY" || r.strategy==="SHORT_WAIT" || r.strategy==="MOVE_TO_ANCHOR") return null;
  const step = r.steps[pos], map = step.map!;
  const afterMove = pos>0 && r.steps[pos-1].map?.mode==="navigate";
  const place = (afterMove ? r.steps[pos-1].map?.query : ctx.currentPlace)?.trim() || "";
  const city = /^(米兰市?|milano?|意大利米兰)$/i.test(place) && !ctx.coordinates && !ctx.nextAnchor;
  const late = ["NIGHT","LATE_NIGHT"].includes(r.debug.daypart);
  const explore = r.debug.sequence.selected?.includes("EXPLORE") ?? (r.strategy==="LIGHT_EXPLORE");
  const sheltered = ctx.indoors || /indoor places/.test(map.query) || /雨|太热|太冷|rain/i.test(ctx.change);
  const limit = ctx.lessWalking || ctx.currentState.includes("lessWalking") || /少走|不想走|不走远/.test(ctx.change);
  if (/^parks(?: near |$)/.test(map.query)) return null;
  const regional = city && explore && !late && !limit && !sheltered;
  const list = regional ? milan : late ? explore && !sheltered && !limit ? eveningWalk : r.strategy==="FOOD_DRINK_BREAK" ? food : night : explore ? sheltered || limit ? inside : wander : r.strategy==="FOOD_DRINK_BREAK" && !r.debug.sequence.selected ? food : rest;
  const [cn,en,detail,desc,key] = list[index%list.length];
  const zh=locale==="zh";
  const title=zh?cn:en;
  const scope=regional ? (zh?"米兰 · 城市灵感，距离请看地图":"Milan · City idea, check distance") : (place || (zh?"未提供位置 · 仅供参考":"Location not set"));
  const query=key+(!regional && !map.center && place ? " near "+place : "");
  return {pos,scope,title,detail:zh?detail:desc,map:{...map,query,label:zh?"在地图中查看":"View in Maps"}};
}
