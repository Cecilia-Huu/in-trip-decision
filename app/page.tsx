import { localIdeas } from "./local-ideas";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { createMapLinks, localDecisionEngine, parseSteeringText, readCurrentClock, type Steering, type DecisionContext, type DecisionResult, type DecisionStep } from "./decision-engine";
import { Goose, GooseProcessing } from "./goose-state";
import { DecisionForm } from "./progressive-context";
import { Lens, type LensHandle, type LensState } from "./lens";
import { buildLensLocationContext } from "./lens-vision";
import { type Locale } from "./mock-data";
import { VoiceInput } from "./voice-input";

type AppTab = "decision" | "lens";
type DecisionScreen = "form" | "result";
type IconName = "arrow" | "check" | "compass" | "lens" | "lock" | "spark";
type MapProvider = "apple" | "google" | "amap";

const LANGUAGE_KEY = "in-trip-decision-locale";
const MAP_KEY = "in-trip-decision-map";
const MAP_LABELS: Record<MapProvider, string> = { apple: "Apple Maps", google: "Google Maps", amap: "高德地图" };

const copy = {
  zh: {
    appName: "Goose On", language: "切换语言", back: "返回", navLabel: "主导航",
    nav: [{ id: "decision" as const, label: "下一步" }, { id: "lens" as const, label: "识景 Beta" }],
    headline: "旅途决策", intro: "说说现在的情况。",
    changeLabel: "发生什么了？", changePlaceholder: "比如：博物馆关了。",
    changeChips: ["原计划去不了了", "临时多出时间", "现在有点累", "不想继续原计划"],
    placeLabel: "你现在大概在哪？", placePlaceholder: "例如：米兰大教堂",
    anchorLabel: "接下来有固定安排吗？", anchorOptional: "可选", anchorNone: "没有固定安排", anchorAdd: "添加固定安排", anchorRemove: "移除固定安排", anchorTime: "时间", anchorTimePlaceholder: "19:00", anchorPlace: "地点 / 安排名称", anchorPlacePlaceholder: "例如：Navigli 晚餐",
    stateLabel: "现在呢？", stateOptional: "可以不选",
    states: [{ id: "tired" as const, label: "有点累" }, { id: "lessWalking" as const, label: "不想走太远" }, { id: "explore" as const, label: "还想继续逛" }, { id: "spontaneous" as const, label: "想随性一点" }],
    submit: "决定下一步", continue: "继续", requiredChange: "先告诉我发生了什么。", requiredPlace: "还需要一个大概位置。", incompleteAnchor: "固定安排的时间和名称需要一起填写。", clarify: "还差一个信息",
    suggestion: "为你建议", now: "现在", timeBasis: "基于你当前的时间", why: "为什么这样安排？", steer: "想改一下？", adjustLoading: "我再帮你想想。",
    steerOptions: [{ id: "lessWalking" as const, label: "少走一点" }, { id: "explore" as const, label: "我还想逛" }, { id: "spontaneous" as const, label: "换个感觉" }],
    steerPlaceholder: "比如：我其实还想逛，但不想走太远……", steerSubmit: "重新调整", mapTitle: "在地图中打开", mapCopy: "选择一次，下次会直接打开：", mapClose: "关闭", changeMap: "换地图", edit: "修改刚才的信息",
    anchorEdit: "修改安排", anchorStart: "开始时间", anchorEnd: "结束时间（可选）", anchorWhat: "是什么？（可选）", anchorWhere: "在哪里？（可选）", anchorSave: "保存", anchorCancel: "取消", anchorInvalid: "请填写有效的开始时间。", anchorNoneLabel: "暂无固定安排",
    lensPill: "Lens Beta", lensHeadline: "眼前这个是什么？", lensIntro: "输入景点名称，让 Goose 用刚刚好的篇幅讲给你听。", lensGooseNote: "我来看看！",
    lensPhotoTitle: "拍照识别 · Beta", lensPhotoNote: "正在接入中，敬请期待 ✨", lensManualLabel: "或输入景点名称", lensPlaceholder: "例如：米兰大教堂", lensSubmit: "讲给我听",
    lensTryLabel: "试试这些", lensTryMore: "更多精彩景点，敬请期待",
    lensListen: "听 Goose 讲", lensPause: "暂停", lensResume: "继续", lensStop: "停止",
    lookingAt: "你正在看", oneThing: "先知道这一件事就够了", lookUp: "抬头找找 👀",
    modes: [{ id: "short" as const, label: "30 秒讲完" }, { id: "story" as const, label: "有意思的故事" }, { id: "detail" as const, label: "详细一点" }],
    another: "换一个景点", notFound: "这个地点目前还没有收录", notFoundCopy: "Beta 当前支持米兰大教堂、塞维利亚大教堂和圣家堂。",
    pageTitle: "Goose On · In-trip Decision", pageDescription: "旅行正在进行时，只决定接下来 1–3 小时怎么过。",
  },
  en: {
    appName: "Goose On", language: "Switch language", back: "Back", navLabel: "Main navigation",
    nav: [{ id: "decision" as const, label: "Next move" }, { id: "lens" as const, label: "Lens Beta" }],
    headline: "Trip decision", intro: "Tell me what is happening now.",
    changeLabel: "What changed?", changePlaceholder: "For example: The museum is closed.",
    changeChips: ["Original plan fell through", "Unexpected free time", "I feel tired", "I want a different plan"],
    placeLabel: "Roughly where are you?", placePlaceholder: "For example: Milan Cathedral",
    anchorLabel: "Any fixed plan next?", anchorOptional: "Optional", anchorNone: "No fixed plan", anchorAdd: "Add a fixed plan", anchorRemove: "Remove fixed plan", anchorTime: "Time", anchorTimePlaceholder: "19:00", anchorPlace: "Place / plan", anchorPlacePlaceholder: "For example: Dinner in Navigli",
    stateLabel: "How are you now?", stateOptional: "Optional",
    states: [{ id: "tired" as const, label: "A little tired" }, { id: "lessWalking" as const, label: "Less walking" }, { id: "explore" as const, label: "Still want to explore" }, { id: "spontaneous" as const, label: "Keep it spontaneous" }],
    submit: "Decide what’s next", continue: "Continue", requiredChange: "Tell me what changed first.", requiredPlace: "Add your rough location.", incompleteAnchor: "Add both the time and name of the fixed plan.", clarify: "One detail missing",
    suggestion: "For you", now: "Now", timeBasis: "Based on your current time", why: "Why this plan?", steer: "Want to adjust it?", adjustLoading: "Let me rethink that.",
    steerOptions: [{ id: "lessWalking" as const, label: "Less walking" }, { id: "explore" as const, label: "I want to explore" }, { id: "spontaneous" as const, label: "Change the feel" }],
    steerPlaceholder: "For example: I still want to explore, but not walk far…", steerSubmit: "Readjust", mapTitle: "Open in Maps", mapCopy: "Choose once; next time it opens directly:", mapClose: "Close", changeMap: "Change map", edit: "Edit context",
    anchorEdit: "Edit plan", anchorStart: "Starts at", anchorEnd: "Ends at (optional)", anchorWhat: "What is it? (optional)", anchorWhere: "Where? (optional)", anchorSave: "Save", anchorCancel: "Cancel", anchorInvalid: "Add a valid start time.", anchorNoneLabel: "No fixed plan",
    lensPill: "Lens Beta", lensHeadline: "What am I looking at?", lensIntro: "Tell me the landmark, and Goose will give you just enough to enjoy it.", lensGooseNote: "Let me take a look!",
    lensPhotoTitle: "Photo recognition · Beta", lensPhotoNote: "Coming soon ✨", lensManualLabel: "Or enter a landmark", lensPlaceholder: "e.g. Milan Cathedral", lensSubmit: "Tell me about it",
    lensTryLabel: "Try these", lensTryMore: "More landmarks coming soon",
    lensListen: "Listen to Goose", lensPause: "Pause", lensResume: "Resume", lensStop: "Stop",
    lookingAt: "You’re looking at", oneThing: "One thing worth knowing", lookUp: "Look up 👀",
    modes: [{ id: "short" as const, label: "30-sec overview" }, { id: "story" as const, label: "A good story" }, { id: "detail" as const, label: "More detail" }],
    another: "Try another place", notFound: "This place is not included yet", notFoundCopy: "The Beta currently supports Milan Cathedral, Seville Cathedral, and Sagrada Família.",
    pageTitle: "Goose On · In-trip Decision", pageDescription: "When travel changes, decide only how to spend the next one to three hours.",
  },
} as const;

function getInitialLocale(): Locale {
  try { return window.localStorage.getItem(LANGUAGE_KEY) === "en" ? "en" : "zh"; } catch { return "zh"; }
}

function getInitialPreferredMap(): MapProvider | null {
  try {
    const saved = window.localStorage.getItem(MAP_KEY);
    return saved === "apple" || saved === "google" || saved === "amap" ? saved : null;
  } catch { return null; }
}

function Icon({ name }: { name: IconName }) {
  const paths: Record<IconName, ReactNode> = {
    arrow: <><path d="M5 12h14" /><path d="m14 7 5 5-5 5" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    compass: <><circle cx="12" cy="12" r="9" /><path d="m15.5 8.5-2 5-5 2 2-5Z" /></>,
    lens: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m15.5 15.5 4 4" /></>,
    lock: <><rect width="16" height="12" x="4" y="10" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3" /></>,
    spark: <><path d="m12 3-1.7 4.3L6 9l4.3 1.7L12 15l1.7-4.3L18 9l-4.3-1.7Z" /><path d="m5 15-.8 2.2L2 18l2.2.8L5 21l.8-2.2L8 18l-2.2-.8Z" /></>,
  };
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

function Header({ locale, showBack, onBack, onLocale }: { locale: Locale; showBack: boolean; onBack: () => void; onLocale: (locale: Locale) => void }) {
  const t = copy[locale];
  return <header className="product-header">
    {showBack ? <button className="back-button" type="button" onClick={onBack} aria-label={t.back}>←</button> : <span className="header-spacer" />}
    <strong><img src={import.meta.env.BASE_URL + "assets/goose-logo.svg"} alt="" width="30" height="30" /><span>{t.appName}</span></strong>
    <div className="language-toggle" role="group" aria-label={t.language}><button type="button" className={locale === "zh" ? "active" : ""} onClick={() => onLocale("zh")} aria-pressed={locale === "zh"}>中</button><span>|</span><button type="button" className={locale === "en" ? "active" : ""} onClick={() => onLocale("en")} aria-pressed={locale === "en"}>EN</button></div>
  </header>;
}

function resultPresentation(result: DecisionResult, locale: Locale) {
  const zh = locale === "zh";
  const goose = result.strategy === "END_DAY"
    ? (zh ? "今天已经够啦，回去歇着吧。" : "That is enough for today. Time to rest.")
    : result.strategy === "MOVE_TO_ANCHOR" || result.strategy === "SHORT_WAIT"
      ? (zh ? "先把该赶上的安排赶上。" : "First, make the plan that matters.")
      : result.strategy === "LIGHT_EXPLORE"
        ? (zh ? "还想走走，那就别走太远。" : "If you want to keep going, keep it close.")
        : result.strategy === "INDOOR_LOW_COMMITMENT"
          ? (zh ? "换到室内，也能把这段接上。" : "Moving indoors can still connect this part of the day.")
          : result.strategy === "FOOD_DRINK_BREAK" && /夜间|深夜|night/i.test(result.evidence.join(" "))
            ? (zh ? "晚一点，就别把行程塞太满。" : "Late hours call for a lighter plan.")
            : (zh ? "先缓一缓，后面才走得舒服。" : "Pause first so the next part feels easier.");
  const order = result.debug.sequence.selected;
  return { title: result.title, summary: result.summary, goose: order ? (zh ? "时间留够了，按你的节奏来。" : "Take it at your own pace.") : goose };
}

function stepIcon(step: DecisionStep) {
  if (step.anchor) return "🔒";
  const value = `${step.category ?? ""} ${step.map?.query ?? ""}`;
  if (/咖啡|面包|café|bak|cafe/i.test(value)) return "☕";
  if (/室内|商场|indoor|mall/i.test(value)) return "🏬";
  if (/公园|街区|小店|park|street|shop/i.test(value)) return "🌳";
  return "•";
}


function DecisionView({ locale, context, result, onSteer, onEdit, onEditAnchor }: { locale: Locale; context: DecisionContext; result: DecisionResult; onSteer: (state: Steering) => void; onEdit: () => void; onEditAnchor: (anchor: NonNullable<DecisionContext["nextAnchor"]>) => void }) {
  const t = copy[locale];
  const [mapAction, setMapAction] = useState<NonNullable<DecisionStep["map"]> | null>(null);
  const [preferredMap, setPreferredMap] = useState<MapProvider | null>(getInitialPreferredMap);
  const [steerText, setSteerText] = useState("");
  const [pending, setPending] = useState<Steering | null>(null);
  const [steerError, setSteerError] = useState("");
  const [editingAnchor, setEditingAnchor] = useState(false);
  const [anchorError, setAnchorError] = useState("");
  const [editTime, setEditTime] = useState(context.nextAnchor?.time ?? "");
  const [editEnd, setEditEnd] = useState(context.nextAnchor?.endTime ?? "");
  const [editLabel, setEditLabel] = useState(context.nextAnchor?.label ?? "");
  const [editWhere, setEditWhere] = useState(context.nextAnchor?.place ?? "");
  const screen = useRef<HTMLElement>(null);
  const mapLinks = mapAction ? createMapLinks(mapAction.query, mapAction.mode, mapAction.center) : [];
  const [ideaIndex, setIdeaIndex] = useState(0);
  const idea = localIdeas(context,result,locale,ideaIndex);
  const simple = idea && !context.nextAnchor;
  const presentation = resultPresentation(result, locale);
  const order = result.debug.sequence.selected;
  const zh = locale === "zh";
  const destination = context.nextAnchor?.destination || context.nextAnchor?.place;
  const alternatives = [
    { title: zh ? "先坐一会儿" : "Sit here first", text: "先坐一会儿", intent: "tired" },
    { title: zh ? "就近逛逛" : "Explore here", text: "先在附近逛逛", intent: "explore" },
    { title: zh ? "先去下一站" : "Move first", text: "先去下一站", intent: order?.includes("REST") ? "tired" : "explore" },
  ] as const;
  const activeOrder = order === "REST_THEN_MOVE" ? 0 : order === "LIGHT_EXPLORE_THEN_MOVE" ? 1 : 2;
  const visibleEvidence = result.evidence.filter((item) => item !== context.currentPlace && item !== "已获取当前位置" && item !== "Current location received").slice(0, 3);
  if (context.currentState.length === 0 && visibleEvidence.length < 3) visibleEvidence.push(locale === "zh" ? "优先可随时结束 · 推测" : "Easy to end · inferred");
  const submitSteer = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseSteeringText(steerText);
    if (!parsed) { setSteerError(locale === "zh" ? "这句话暂时还没理解。可以说说想多逛、少走，或换成室内。" : "Try describing more exploring, less walking, or staying indoors."); return; }
    setSteerError(""); setPending(parsed);
  };
  const openMap = (action: NonNullable<DecisionStep["map"]>) => {
    if (!preferredMap) return setMapAction(action);
    const link = createMapLinks(action.query, action.mode, action.center).find((item) => item.id === preferredMap);
    if (!link) return setMapAction(action);
    if (link) window.open(link.href, "_blank", "noopener,noreferrer");
  };
  const rememberMap = (provider: MapProvider) => {
    setPreferredMap(provider);
    try { window.localStorage.setItem(MAP_KEY, provider); } catch { /* Preference persistence is optional. */ }
  };
  const openAnchorEdit = () => { const anchor = context.nextAnchor; if (!anchor) return; setEditTime(anchor.time); setEditEnd(anchor.endTime ?? ""); setEditLabel(anchor.label ?? ""); setEditWhere(anchor.place ?? ""); setAnchorError(""); setEditingAnchor(true); };
  const submitAnchorEdit = (event: FormEvent) => {
    event.preventDefault();
    const time = editTime.trim();
    const endTime = editEnd.trim();
    const validTime = /^([01]\d|2[0-3]):[0-5]\d$/;
    if (!validTime.test(time) || (endTime && !validTime.test(endTime))) { setAnchorError(t.anchorInvalid); return; }
    const label = editLabel.trim();
    const where = editWhere.trim();
    onEditAnchor({ time, endTime: endTime || undefined, label: label || undefined, place: where || undefined, destination: where || undefined });
    setEditingAnchor(false);
  };
  return <section ref={screen} className="decision-result app-screen" aria-live="polite" aria-busy={Boolean(pending)}>
    <div className="result-goose"><Goose resting /><p>{presentation.goose}</p></div>
    <section className="result-decision"><p>{t.suggestion}</p><div className="result-heading"><h1>{simple ? idea.title : presentation.title}</h1>{context.nextAnchor ? <span className="anchor-badge"><Icon name="lock" />{context.nextAnchor.time}</span> : null}</div><p className="result-summary">{simple ? idea.scope : presentation.summary}</p></section>
    {context.nextAnchor && !editingAnchor ? <div className="anchor-summary"><div className="anchor-summary-copy"><strong>{[context.nextAnchor.endTime ? `${context.nextAnchor.time}–${context.nextAnchor.endTime}` : context.nextAnchor.time, context.nextAnchor.label].filter(Boolean).join(" · ")}</strong>{context.nextAnchor.place ? <small>{context.nextAnchor.place}</small> : null}</div><button className="anchor-edit-trigger" type="button" onClick={openAnchorEdit}>{t.anchorEdit}</button></div> : null}
    {editingAnchor ? <form className="anchor-edit" onSubmit={submitAnchorEdit}><div className="anchor-fields"><label><span>{t.anchorStart} *</span><input type="time" required value={editTime} onChange={(event) => { setEditTime(event.target.value); setAnchorError(""); }} aria-label={t.anchorStart} /></label><label><span>{t.anchorEnd}</span><input type="time" value={editEnd} onChange={(event) => setEditEnd(event.target.value)} aria-label={t.anchorEnd} /></label><label><span>{t.anchorWhat}</span><input value={editLabel} onChange={(event) => setEditLabel(event.target.value)} /></label><label><span>{t.anchorWhere}</span><input value={editWhere} onChange={(event) => setEditWhere(event.target.value)} /></label></div><div className="anchor-edit-actions"><button className="primary-action" type="submit">{t.anchorSave}</button><button className="text-action" type="button" onClick={() => setEditingAnchor(false)}>{t.anchorCancel}</button></div>{anchorError ? <p className="form-error" role="alert">{anchorError}</p> : null}</form> : null}
    <p className="current-time"><span aria-hidden="true">◷</span><strong>{t.now} {result.currentLocalTime}</strong></p>
    {context.nextAnchor && <div className="time-budget" aria-label={result.timeBudget.label}><strong>{result.timeBudget.label}</strong><small>{result.timeBudget.detail}</small></div>}
    {order && destination && <div className="order-choice" role="group" aria-label={zh ? "调整先后顺序" : "Change order"}>
      {alternatives.map((option, i) => <button type="button" key={option.title} aria-pressed={activeOrder === i}
        onClick={() => { if (i !== activeOrder) onSteer({intent: option.intent, text: option.text, lessWalking: false, indoors: Boolean(context.indoors)}); }}>
        {option.title}
      </button>)}
    </div>}
    <div className="time-blocks">{result.steps.map((original, index) => { const match = idea && idea.pos===index; const step = match ? {...original,title:idea.title,detail:idea.detail,map:idea.map} : original; return <article key={`${result.strategy}-${index}`} className={step.anchor ? "time-block fixed-anchor" : "time-block"}><small>{simple ? (zh?"可以这样体验":"Try this") : step.label}</small>{!simple && <div className="time-block-title"><span aria-hidden="true">{stepIcon(step)}</span><strong>{step.title}</strong></div>}<p>{step.detail}</p>{match && <button type="button" className="swap-idea" onClick={()=>setIdeaIndex(i=>i+1)}>{zh?"↻ 换一个":"↻ Another idea"}</button>}{step.map ? <div className="step-map-row"><button className="step-map-action" type="button" onClick={() => openMap(step.map!)}><span aria-hidden="true">⌖</span>{step.map.label}<Icon name="arrow" /></button>{preferredMap ? <small className="map-preference">{MAP_LABELS[preferredMap]} · <button className="change-map-action" type="button" onClick={() => setMapAction(step.map!)}>{t.changeMap}</button></small> : null}</div> : null}</article>})}</div>{result.revisit ? <p className="revisit-note">{result.revisit}</p> : null}
    {!simple && <section className="why-section"><h2><span aria-hidden="true">💡</span>{t.why}</h2><p>{result.why}</p>{visibleEvidence.length ? <div className="evidence">{visibleEvidence.map((item) => <b key={item}>{item}</b>)}</div> : null}</section>}
    <section className="steer-section"><h2><span aria-hidden="true">✎</span>{t.steer}</h2><form className="steer-input" onSubmit={submitSteer}><VoiceInput compact locale={locale} value={steerText} onChange={(value) => { setSteerText(value); setSteerError(""); }} placeholder={t.steerPlaceholder} ariaLabel={t.steerPlaceholder} /><button className="steer-submit" type="submit" disabled={!steerText.trim()} aria-label={t.steerSubmit}><Icon name="arrow" /></button></form><div className="steer-actions">{t.steerOptions.map((option) => <button type="button" key={option.id} className={steerText === option.label ? "selected" : ""} onClick={() => { setSteerText(option.label); setSteerError(""); }}>{option.label}</button>)}</div>{steerError ? <p className="form-error" role="alert">{steerError}</p> : null}</section>
    <button className="text-action" type="button" onClick={onEdit}>{t.edit}</button>
    {pending ? <div className="adjust-processing"><GooseProcessing locale={locale} message={t.adjustLoading} onComplete={() => { onSteer(pending); setPending(null); screen.current?.scrollTo({top:0}); }} /></div> : null}
    {mapAction ? <div className="sheet-layer"><button className="sheet-backdrop" type="button" aria-label={t.mapClose} onClick={() => setMapAction(null)} /><section className="map-sheet" role="dialog" aria-modal="true" aria-labelledby="map-title"><div className="sheet-handle" /><h2 id="map-title">{t.mapTitle}</h2><p>{t.mapCopy}<strong>{mapAction.query}</strong></p><div className="map-links">{mapLinks.map((link) => <a key={link.id} href={link.href} target="_blank" rel="noreferrer" onClick={() => { rememberMap(link.id); setMapAction(null); }}><span>{link.label}</span><Icon name="arrow" /></a>)}</div><button className="text-action" type="button" onClick={() => setMapAction(null)}>{t.mapClose}</button></section></div> : null}
  </section>;
}

function BottomNav({ locale, active, onChange }: { locale: Locale; active: AppTab; onChange: (tab: AppTab) => void }) {
  const t = copy[locale];
  return <nav className="bottom-navigation" aria-label={t.navLabel}>{t.nav.map((item) => <button type="button" key={item.id} className={active === item.id ? "active" : ""} aria-current={active === item.id ? "page" : undefined} onClick={() => onChange(item.id)}>{item.id === "decision" ? <Icon name="compass" /> : <Icon name="lens" />}<b>{item.label}</b></button>)}</nav>;
}

export default function Home() {
  const [locale, setLocale] = useState<Locale>(getInitialLocale);
  const [activeTab, setActiveTab] = useState<AppTab>("decision");
  const [decisionScreen, setDecisionScreen] = useState<DecisionScreen>("form");
  const [demo, setDemo] = useState(false);
  const [context, setContext] = useState<DecisionContext | null>(null);
  const [steering, setSteering] = useState<Steering | null>(null);
  const [lensState, setLensState] = useState<LensState>("idle");
  const lensRef = useRef<LensHandle>(null);
  const t = copy[locale];

  useEffect(() => {
    document.documentElement.lang = locale === "zh" ? "zh-CN" : "en";
    document.title = t.pageTitle;
    document.querySelector<HTMLMetaElement>('meta[name="description"]')?.setAttribute("content", t.pageDescription);
    try { window.localStorage.setItem(LANGUAGE_KEY, locale); } catch { /* Persistence is optional. */ }
  }, [locale, t.pageDescription, t.pageTitle]);

  const result = context ? localDecisionEngine(context, locale, steering ?? undefined) : null;
  const decide = (nextContext: DecisionContext) => { setDemo(false); setContext(nextContext); setSteering(null); setDecisionScreen("result"); };
  const steer = (state: Steering) => {
    if (!context) return;
    const intent = state.intent === "spontaneous" && !state.indoors && result?.strategy === "INDOOR_LOW_COMMITMENT" ? "explore" : state.intent;
    setContext({ ...context, ...(demo ? {} : readCurrentClock()) });
    setSteering({ ...state, intent });
  };
  const editAnchor = (next: NonNullable<DecisionContext["nextAnchor"]>) => { if (!context) return; setContext({ ...context, ...(demo ? {} : readCurrentClock()), nextAnchor: next }); };
  const showBack = activeTab === "decision" ? decisionScreen === "result" : lensState !== "idle";
  const back = () => activeTab === "decision" ? setDecisionScreen("form") : lensRef.current?.reset();
  const changeTab = (tab: AppTab) => { if (activeTab === "lens" && tab !== "lens") lensRef.current?.reset(); setActiveTab(tab); };

  const tryDemo = () => {
    setDemo(true);
    setSteering(null);
    setContext({ change: "博物馆关了，我有点累", currentPlace: "Duomo di Milano", ...readCurrentClock(), currentLocalTime: "16:40",
      nextAnchor: {time: "19:00", label: locale === "zh" ? "晚餐" : "Dinner", place: "Navigli", destination: "Navigli"},
      currentState: ["tired"], preferences: {} });
    setDecisionScreen("result");
  };
  return <main className="app-shell"><Header locale={locale} showBack={showBack} onBack={back} onLocale={setLocale} />
    {import.meta.env.VITE_DEMO === "true" && activeTab === "decision" && (decisionScreen === "form" ?
      <button className="demo-link" onClick={tryDemo}>{locale === "zh" ? "试试米兰示例 · 16:40 闭馆，19:00 约了晚餐 →" : "Try Milan · Closed at 16:40, dinner at 19:00 →"}</button> :
      demo && <button className="demo-link" onClick={() => { setContext(null); setDemo(false); setDecisionScreen("form"); }}>{locale === "zh" ? "米兰示例 · 模拟时间 16:40　退出示例 ×" : "Milan demo · 16:40 simulated · Exit ×"}</button>)}
    {activeTab === "decision" && decisionScreen === "form" ? <DecisionForm locale={locale} initialContext={context} onDecide={decide} /> : null}{activeTab === "decision" && decisionScreen === "result" && context && result ? <DecisionView key={JSON.stringify([context,steering])} locale={locale} context={context} result={result} onSteer={steer} onEdit={() => setDecisionScreen("form")} onEditAnchor={editAnchor} /> : null}{activeTab === "lens" ? <Lens ref={lensRef} locale={locale} locationContext={buildLensLocationContext(context?.currentPlace, context?.coordinates)} onStateChange={setLensState} /> : null}<BottomNav locale={locale} active={activeTab} onChange={changeTab} /></main>;
}
