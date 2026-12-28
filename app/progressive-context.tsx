import { useEffect, useRef, useState, type FormEvent } from "react";
import { extractContextFromText, type FixedAnchorStatus, type ParsedContext } from "./context-parser";
import type { Coordinates, CurrentState, DecisionContext } from "./decision-engine";
import { chooseClarification, type ValueQuestion } from "./decision-voi";
import type { Locale } from "./mock-data";
import { requestCoordinates, resolveDecisionLocation } from "./location";
import { readCurrentClock } from "./decision-engine";
import { GooseProcessing } from "./goose-state";
import { VoiceInput } from "./voice-input";

const words = {
  zh: { hero:"告诉我，现在怎么啦？", label:"发生什么了？", try:"试试这样说", placeholder:"比如：博物馆没开，我已经走得有点累了……", chips:["原计划去不了了","突然多出时间","今天不想赶了"], submit:"看看下一步 →", missing:"先说说发生了什么。", location:"现在从哪里开始？", locationHint:"大概位置就可以。", locate:"📍 使用当前位置", locating:"正在获取位置…", or:"或", locationLabel:"位置", place:"输入附近的地点、地标或地址……", failed:"没找到你的位置。", acquired:"✓ 已获取当前位置", acquiredHint:"位置已获取，你也可以补充一个附近地点。", continue:"继续 →", anchor:"接下来有必须赶到的安排吗？", anchorHint:"有的话，我会帮你把现在这段时间接得更顺。", none:"没有固定安排", add:"＋ 有安排", time:"开始时间", end:"结束时间（可选）", what:"是什么？（可选）", where:"在哪里？（可选）", whatPlaceholder:"例如：晚餐 / 火车 / 演出", wherePlaceholder:"例如：Navigli", invalid:"请填写有效的开始时间。", back:"修改刚才的情况" },
  en: { hero:"Tell me—what's going on?", label:"What happened?", try:"Try saying", placeholder:"For example: The museum is closed and I'm getting tired…", chips:["The plan fell through","Time opened up","No more rushing today"], submit:"See what's next →", missing:"Tell me what happened first.", location:"Where are you starting from?", locationHint:"A rough area is enough.", locate:"📍 Use current location", locating:"Getting your location…", or:"or", locationLabel:"Location", place:"Search or enter a place, landmark or address…", failed:"Couldn't find your location.", acquired:"✓ Current location detected", acquiredHint:"Location detected. You can also add a nearby place.", continue:"Continue →", anchor:"Any fixed plans coming up?", anchorHint:"If you do, I'll make sure your next move fits around them.", none:"No fixed plans", add:"+ Add a plan", time:"Starts at", end:"Ends at (optional)", what:"What is it? (optional)", where:"Where? (optional)", whatPlaceholder:"e.g. Dinner / Train / Show", wherePlaceholder:"e.g. Navigli", invalid:"Add a valid start time.", back:"Edit what you said" },
} as const;

type Stage = "input" | "location" | "anchor" | "preference" | "processing";
type GeoState = "idle" | "pending" | "success" | "error";

export function DecisionForm({ locale, initialContext, onDecide }: { locale: Locale; initialContext: DecisionContext | null; onDecide: (context: DecisionContext) => void }) {
  const t = words[locale];
  const [change, setChange] = useState(initialContext?.change ?? "");
  const [stage, setStage] = useState<Stage>("input");
  const [parsed, setParsed] = useState<ParsedContext>({ fixedAnchorStatus: "UNKNOWN", noAnchor: false });
  const [place, setPlace] = useState("");
  const [coordinates, setCoordinates] = useState<Coordinates>();
  const [geoError,setGeoError] = useState(0);
  const [geoState, setGeoState] = useState<GeoState>("idle");
  const [addAnchor, setAddAnchor] = useState(false);
  const [anchorTime, setAnchorTime] = useState("");
  const [anchorEnd, setAnchorEnd] = useState("");
  const [anchorLabel, setAnchorLabel] = useState("");
  const [anchorWhere, setAnchorWhere] = useState("");
  const [error, setError] = useState("");
  const [ready, setReady] = useState<DecisionContext | null>(null);
  const [valueQuestion, setValueQuestion] = useState<ValueQuestion | null>(null);
  const requestId = useRef(0);
  const questionsAsked = useRef(0);
  const question = useRef<HTMLHeadingElement>(null);
  // Track when user hits "back" so the next submit is treated as fresh (no carry-over from initialContext).
  const didBack = useRef(false);
  useEffect(() => () => { requestId.current += 1; }, []);
  useEffect(() => { if (stage !== "input") question.current?.focus(); }, [stage]);

  const makeContext = (data: ParsedContext, location: string, coords?: Coordinates, stateOverride?: CurrentState): DecisionContext => {
    const resolvedLocation = resolveDecisionLocation(location, coords);
    return { change:change.trim(), ...resolvedLocation, ...readCurrentClock(), lessWalking:data.lessWalking, indoors:data.indoors, timeConstraint:data.timeConstraint, nextAnchor:data.nextAnchor ?? null, noAnchorKnown:data.noAnchor, currentState:stateOverride ? [stateOverride] : data.currentState ? [data.currentState] : [], preferences:initialContext?.preferences ?? {} };
  };
  const finish = (data: ParsedContext, location: string, coords?: Coordinates, stateOverride?: CurrentState) => {
    setReady(makeContext(data, location, coords, stateOverride));
    setStage("processing");
  };
  const advance = (data: ParsedContext, location: string, coords?: Coordinates) => {
    setError("");
    const context = makeContext(data, location, coords);
    const next = chooseClarification({ context, fixedAnchorStatus:data.fixedAnchorStatus, locale, questionsAsked:questionsAsked.current });
    if (next) {
      questionsAsked.current += 1;
      if (next.kind === "ENERGY_INTENT" && next.valueQuestion) { setValueQuestion(next.valueQuestion); setStage("preference"); return; }
      setStage(next.kind === "ANCHOR" ? "anchor" : "location");
      return;
    }
    finish(data, location, coords);
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (stage === "input") {
      if (!change.trim()) { setError(t.missing); return; }
      questionsAsked.current = 0;
      const data = extractContextFromText(change, locale);
      setAddAnchor(false); setAnchorTime(""); setAnchorEnd(""); setAnchorLabel(""); setAnchorWhere("");
      // Carry manually supplied context only when the sentence itself is unchanged AND the user
      // has NOT navigated back (didBack means a full re-parse is required).
      const same = !didBack.current && initialContext?.change === change.trim();
      didBack.current = false; // reset the flag after consuming it
      const location = data.currentPlace || (same ? initialContext!.currentPlace : "");
      const coords = !data.currentPlace && same ? initialContext!.coordinates : undefined;
      // Carry previous anchor only if same sentence AND it was a KNOWN anchor (not a NONE answer).
      // Do NOT carry a NONE answer: that would block the anchor question for a fresh sentence.
      if (same && !data.nextAnchor && initialContext!.nextAnchor) {
        data.nextAnchor = initialContext!.nextAnchor;
        data.fixedAnchorStatus = "KNOWN" as FixedAnchorStatus;
      }
      // Carry noAnchorKnown (NONE) only if same sentence.
      if (same && initialContext!.noAnchorKnown && data.fixedAnchorStatus === "UNKNOWN") {
        data.noAnchor = true;
        data.fixedAnchorStatus = "NONE" as FixedAnchorStatus;
      }
      setParsed(data); setPlace(location); setCoordinates(coords); setGeoState(coords ? "success" : "idle");
      if (!location && !coords && data.fixedAnchorStatus === "UNKNOWN" && !data.restAtHotel) {
        setStage("location");
        return;
      }
      advance(data, location, coords);
    } else if (stage === "location") {
      if (!place.trim() && !coordinates) return;
      advance(parsed, place.trim(), coordinates);
    } else if (stage === "anchor" && addAnchor) {
      const time = anchorTime.trim();
      const endTime = anchorEnd.trim();
      const validTime = /^([01]\d|2[0-3]):[0-5]\d$/;
      if (!validTime.test(time) || (endTime && !validTime.test(endTime))) { setError(t.invalid); return; }
      const label = anchorLabel.trim();
      const where = anchorWhere.trim();
      const data: ParsedContext = { ...parsed, fixedAnchorStatus: "KNOWN", noAnchor: false, nextAnchor: { time, endTime: endTime || undefined, label: label || undefined, place: where || undefined, destination: where || undefined } };
      finish(data, place, coordinates);
    }
  };
  const locate = () => {
    const id = ++requestId.current;
    setCoordinates(undefined); setGeoState("pending");
    Promise.resolve().then(() => requestCoordinates(navigator.geolocation)).then(position => {
      if (id !== requestId.current) return;
      setPlace(""); setCoordinates(position);
      setGeoState("success");
    }).catch(err => { if(id !== requestId.current) return; setGeoError(err?.code ?? 0); setGeoState("error"); });
  };
  if (stage === "processing" && ready) return <GooseProcessing locale={locale} onComplete={() => onDecide(ready)} />;

  return <form className={`decision-form progressive-form app-screen${stage === "input" ? " home-screen" : ""}`} onSubmit={submit} noValidate>
    {stage === "input" ? <><section className="home-hero"><img className="walking-goose" src={import.meta.env.BASE_URL + "assets/goose-walking.svg"} alt="" width="210" height="140" /><p>{t.hero}</p></section><fieldset className="form-section"><legend>{t.label}</legend><VoiceInput locale={locale} value={change} onChange={setChange} placeholder={t.placeholder} ariaLabel={t.label} /><small className="example-label">{t.try}</small><div className="chip-row">{t.chips.map(chip => <button type="button" key={chip} className={change === chip ? "selected" : ""} onClick={() => setChange(chip)}>{chip}</button>)}</div></fieldset><button className="primary-action" type="submit">{t.submit}</button></> : <>
      <p className="input-recap">{change}</p>
      <section className="context-question" aria-labelledby="context-question">
        <h2 id="context-question" ref={question} tabIndex={-1}>{stage === "location" ? t.location : stage === "preference" ? valueQuestion?.prompt : t.anchor}</h2>
        {stage === "anchor" ? <p>{t.anchorHint}</p> : null}
        {stage === "preference" && valueQuestion ? <p>{valueQuestion.hint}</p> : null}
        {stage === "location" ? <>
          <div className={`location-goose${geoState === "error" ? " is-confused" : ""}`} aria-hidden="true"><img src={import.meta.env.BASE_URL + `assets/${geoState === "error" ? "goose-confused" : "goose-location"}.svg`} alt="" width="148" height="116" /></div>
          <button className="primary-action location-use-current" type="button" disabled={geoState === "pending"} onClick={locate}>{geoState === "pending" ? t.locating : t.locate}</button>
          {geoState === "success" ? <div className="location-status is-success" role="status"><strong>{t.acquired}</strong><small>{coordinates && `${coordinates.latitude.toFixed(4)}, ${coordinates.longitude.toFixed(4)} · `}{locale==="zh"?"位置不对？在下方输入地标即可替换。":"Type a landmark below to override."}</small></div> : null}
          {geoState === "error" ? <div className="location-status is-error" role="status"><strong>{locale==="zh" ? geoError===1 ? "定位权限受限。请检查浏览器与系统权限，或直接输入地标。" : geoError===3 ? "定位超时，可重试或输入附近地标。" : geoError===2 ? "设备暂时无法确定位置，请输入街区或地标。" : "当前浏览器无法定位，请直接输入地点。" : geoError===1 ? "Location blocked. Check permissions or type a landmark." : geoError===3 ? "Location timed out. Retry or type a landmark." : t.failed}</strong></div> : null}
          <div className="location-divider" aria-hidden="true"><span>{t.or}</span></div>
          <label className="manual-location"><span>{t.locationLabel}</span><span className="location-input"><b aria-hidden="true">⌖</b><input autoComplete="off" value={place} onChange={e => {requestId.current++; setCoordinates(undefined); setGeoState("idle"); setPlace(e.target.value)}} placeholder={t.place} /></span><small>{t.locationHint}</small></label>
          <button className="primary-action location-continue" type="submit" disabled={!place.trim() && !coordinates}>{t.continue}</button>
          <button type="button" className="text-action" onClick={() => {
            requestId.current++; setCoordinates(undefined); setPlace("");
            if(parsed.fixedAnchorStatus==="UNKNOWN"){ questionsAsked.current=1; setStage("anchor"); }
            else finish(parsed,"",undefined);
          }}>{locale==="zh"?"暂不提供位置":"Skip location"}</button>
        </> : stage === "preference" && valueQuestion ? <div className="voi-options">{valueQuestion.options.map(option => <button className="secondary-action" type="button" key={option.state} onClick={() => finish(parsed, place, coordinates, option.state)}>{option.label}</button>)}</div> : <><button className="secondary-action" type="button" onClick={() => advance({ ...parsed, fixedAnchorStatus: "NONE" as FixedAnchorStatus, noAnchor:true }, place, coordinates)}>{t.none}</button>{!addAnchor ? <button className="text-action" type="button" onClick={() => setAddAnchor(true)}>{t.add}</button> : <><div className="anchor-fields anchor-form"><label><span>{t.time} *</span><input type="time" required value={anchorTime} onChange={e => setAnchorTime(e.target.value)} aria-label={t.time} /></label><label><span>{t.end}</span><input type="time" value={anchorEnd} onChange={e => setAnchorEnd(e.target.value)} aria-label={t.end} /></label><label><span>{t.what}</span><input value={anchorLabel} onChange={e => setAnchorLabel(e.target.value)} placeholder={t.whatPlaceholder} /></label><label><span>{t.where}</span><input value={anchorWhere} onChange={e => setAnchorWhere(e.target.value)} placeholder={t.wherePlaceholder} /></label></div><button className="primary-action" type="submit">{t.continue}</button></>}</>}
      </section><button className="text-action edit-sentence" type="button" onClick={() => { requestId.current += 1; didBack.current = true; setStage("input"); setError(""); }}>{t.back}</button>
    </>}
    {error ? <p className="form-error" role="alert">{error}</p> : null}
  </form>;
}
