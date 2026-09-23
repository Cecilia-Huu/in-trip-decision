import { forwardRef, useEffect, useImperativeHandle, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Goose } from "./goose-state";
import { findLandmark, landmarks, type LandmarkId, type LandmarkNarrative, type Locale } from "./mock-data";
import {
  LensVisionError,
  candidateLocation,
  compressLensImage,
  matchVisionCandidate,
  normalizeLensWorkerUrl,
  requestLandmarkRecognition,
  validateLensImage,
  type LensVisionErrorCode,
  type VisionCandidate,
  type VisionRecognition,
} from "./lens-vision";
import { stripSpeechNoise, useLandmarkSpeech } from "./tts";

export type LensState = "idle" | "preview" | "recognizing" | "confirm" | "unrecognized" | "error" | "result" | "notFound";
export type LensHandle = { reset: () => void };

const lensCopy = {
  zh: {
    title: "眼前这个是什么？", intro: "拍一下，或者输入景点名称。", photo: "拍一下看看", privacy: "照片只用于本次识别。", or: "或", knowsName: "知道名字？", label: "景点名称", placeholder: "输入景点名称……", submit: "讲给我听", supported: "当前支持",
    previewTitle: "确认照片", previewAlt: "待识别的景点照片", changePhoto: "更换照片", removePhoto: "删除", usePhoto: "用这张照片", processing: "我看看这是哪里……", processingHint: "正在看图片里的明显特征", locationHint: "你已提供的位置只会作为辅助线索。",
    guess: "我觉得这是：", high: "比较确定", needsConfirm: "还需要你确认", yes: "对，就是这里", wrong: "不太对", alternatives: "也可能是：", none: "都不是，我自己输入", manualConfirm: "用这个名称", unknownTitle: "这张有点难认 😵‍💫", unknownCopy: "可以换张照片，或者直接告诉我景点名称。", retry: "重新拍一张",
    errorTitle: "这次没认出来", errorDefault: "识别暂时没有完成，可以再试一次，或者直接输入名称。", errorConfig: "识别服务还没有连接。现在仍然可以直接输入景点名称。", errorFile: "请选择一张可以正常打开的图片。", errorLarge: "这张照片太大了，请换一张再试。", errorNetwork: "网络没有连上识别服务，请稍后再试。", errorTimeout: "这次识别等得有点久，请重新试一次。", tryAgain: "重新试一次",
    notFound: "这个地点目前还没有讲解", notFoundCopy: "识别到的名称不在本地讲解库中。Beta 当前支持米兰大教堂、塞维利亚大教堂和圣家堂。", another: "换一个景点", lookingAt: "你正在看", oneThing: "先知道这一件事就够了", lookUp: "抬头找找 👀", lensListen: "听 Goose 讲", lensPause: "暂停", lensResume: "继续", lensStop: "停止",
    modes: [{ id: "short" as const, label: "30 秒讲完" }, { id: "story" as const, label: "讲个有意思的故事" }, { id: "detail" as const, label: "详细一点" }],
    examples: ["米兰大教堂", "塞维利亚大教堂", "圣家堂"],
  },
  en: {
    title: "What is this in front of you?", intro: "Take a photo, or enter the landmark name.", photo: "Take a photo", privacy: "The photo is used only for this recognition request.", or: "or", knowsName: "Know the name?", label: "Landmark name", placeholder: "Enter a landmark name…", submit: "Tell me about it", supported: "Currently supported",
    previewTitle: "Confirm photo", previewAlt: "Landmark photo ready for recognition", changePhoto: "Choose another", removePhoto: "Remove", usePhoto: "Use this photo", processing: "Let me see where this is…", processingHint: "Looking at the visible features in the image", locationHint: "Your existing location is supporting context only.",
    guess: "I think this is:", high: "Fairly sure", needsConfirm: "Please confirm", yes: "Yes, that’s it", wrong: "Not quite", alternatives: "It could also be:", none: "None of these — I’ll type it", manualConfirm: "Use this name", unknownTitle: "This one is hard to recognise 😵‍💫", unknownCopy: "Try another photo, or tell me the landmark name directly.", retry: "Take another photo",
    errorTitle: "I couldn’t finish that recognition", errorDefault: "Try once more, or enter the landmark name instead.", errorConfig: "The recognition service is not connected yet. You can still enter the landmark name.", errorFile: "Choose an image that your browser can open.", errorLarge: "That photo is too large. Please choose another one.", errorNetwork: "The recognition service could not be reached. Try again in a moment.", errorTimeout: "That recognition took too long. Please try again.", tryAgain: "Try again",
    notFound: "This place does not have a guide yet", notFoundCopy: "The recognised name is not in the local guide library. The Beta currently supports Milan Cathedral, Seville Cathedral, and Sagrada Família.", another: "Try another place", lookingAt: "You’re looking at", oneThing: "One thing worth knowing", lookUp: "Look up 👀", lensListen: "Listen to Goose", lensPause: "Pause", lensResume: "Resume", lensStop: "Stop",
    modes: [{ id: "short" as const, label: "30-second version" }, { id: "story" as const, label: "Tell me a story" }, { id: "detail" as const, label: "A little more detail" }],
    examples: ["Milan Cathedral", "Seville Cathedral", "Sagrada Família"],
  },
} as const;

function ManualLookup({ locale, query, setQuery, onLookup, compact = false }: { locale: Locale; query: string; setQuery: (value: string) => void; onLookup: (query: string) => void; compact?: boolean }) {
  const t = lensCopy[locale];
  const submit = (event: FormEvent) => { event.preventDefault(); if (query.trim()) onLookup(query); };
  return <form className={compact ? "lens-manual compact" : "lens-manual"} onSubmit={submit}><label><strong>{t.label}</strong><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t.placeholder} autoComplete="off" /></label><button className={compact ? "secondary-action" : "primary-action"} type="submit" disabled={!query.trim()}>{compact ? t.manualConfirm : t.submit}<span aria-hidden="true">→</span></button></form>;
}

function errorMessage(code: LensVisionErrorCode | null, locale: Locale) {
  const t = lensCopy[locale];
  if (code === "not-configured") return t.errorConfig;
  if (code === "not-image" || code === "decode-failed") return t.errorFile;
  if (code === "source-too-large" || code === "compressed-too-large") return t.errorLarge;
  if (code === "network") return t.errorNetwork;
  if (code === "timeout") return t.errorTimeout;
  return t.errorDefault;
}

function LensResult({ locale, landmarkId, narrative, onNarrative, onReset }: { locale: Locale; landmarkId: LandmarkId; narrative: LandmarkNarrative; onNarrative: (value: LandmarkNarrative) => void; onReset: () => void }) {
  const t = lensCopy[locale];
  const landmark = landmarks[landmarkId];
  const content = landmark.content[locale];
  const guide = content.narratives[narrative];
  const speech = useLandmarkSpeech();
  const stopSpeech = speech.stop;
  const [imageState, setImageState] = useState<"loading" | "ok" | "missing">("loading");
  const storyRef = useRef<HTMLElement>(null);
  const firstModeRun = useRef(true);

  useEffect(() => {
    if (firstModeRun.current) { firstModeRun.current = false; return; }
    stopSpeech();
    storyRef.current?.scrollIntoView?.({ block: "start" });
  }, [narrative, stopSpeech]);

  useEffect(() => { stopSpeech(); }, [locale, landmarkId, stopSpeech]);

  const speechText = [guide.title, ...guide.paragraphs, ...(guide.sections?.flatMap((section) => [section.title, section.body]) ?? []), t.lookUp, content.lookUp]
    .map(stripSpeechNoise).filter(Boolean).join("\n");

  return <section className="lens-result app-screen">
    <div className="lens-image">
      {imageState !== "missing" ? <img src={import.meta.env.BASE_URL + landmark.image} alt={content.imageAlt} onLoad={() => setImageState("ok")} onError={() => setImageState("missing")} style={imageState === "ok" ? undefined : { visibility: "hidden" }} /> : null}
      {imageState !== "ok" ? <div className="lens-image-slot" aria-hidden="true"><span>📷</span><small>{content.name}</small></div> : null}
    </div>
    <div className="lens-heading"><p className="eyebrow">{t.lookingAt}</p><h1>{content.name}</h1>{content.location ? <p>{content.location}</p> : null}</div>
    <article ref={storyRef} className="lens-story">
      <p className="eyebrow">{t.oneThing}</p><h2>{guide.title}</h2>
      {speech.supported ? <div className="lens-speech" role="group" aria-label={t.lensListen}>
        {speech.playback === "idle" ? <button type="button" onClick={() => speech.speak(speechText, locale === "zh" ? "zh-CN" : "en-US")}>🔊 {t.lensListen}</button> : null}
        {speech.playback === "playing" ? <button type="button" onClick={speech.pause}>⏸ {t.lensPause}</button> : null}
        {speech.playback === "paused" ? <button type="button" onClick={speech.resume}>▶ {t.lensResume}</button> : null}
        {speech.playback !== "idle" ? <button type="button" className="lens-speech-stop" onClick={speech.stop}>■ {t.lensStop}</button> : null}
      </div> : null}
      {guide.paragraphs.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
      {guide.sections?.map((section) => <section key={section.title}><strong>{section.title}</strong><p>{section.body}</p></section>)}
    </article>
    <aside className="look-up"><strong>{t.lookUp}</strong><p>{content.lookUp}</p></aside>
    <div className="lens-modes">{t.modes.map((mode) => <button type="button" key={mode.id} className={narrative === mode.id ? "selected" : ""} onClick={() => onNarrative(mode.id)}>{mode.label}</button>)}</div>
    <button className="text-action" type="button" onClick={onReset}>{t.another}</button>
  </section>;
}

export const Lens = forwardRef<LensHandle, { locale: Locale; locationContext?: string | null; onStateChange: (state: LensState) => void }>(function Lens({ locale, locationContext, onStateChange }, ref) {
  const t = lensCopy[locale];
  const [stage, setStage] = useState<LensState>("idle");
  const [query, setQuery] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [recognition, setRecognition] = useState<VisionRecognition | null>(null);
  const [candidate, setCandidate] = useState<VisionCandidate | null>(null);
  const [showAlternatives, setShowAlternatives] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [errorCode, setErrorCode] = useState<LensVisionErrorCode | null>(null);
  const [landmarkId, setLandmarkId] = useState<LandmarkId | null>(null);
  const [narrative, setNarrative] = useState<LandmarkNarrative>("short");
  const inputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runRef = useRef(0);

  const move = (next: LensState) => { setStage(next); onStateChange(next); };
  const replacePreview = (nextFile: File | null) => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    const nextUrl = nextFile ? URL.createObjectURL(nextFile) : null;
    previewRef.current = nextUrl;
    setPreviewUrl(nextUrl);
    setFile(nextFile);
  };
  const reset = () => {
    runRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    replacePreview(null);
    setRecognition(null); setCandidate(null); setShowAlternatives(false); setShowManual(false); setErrorCode(null); setLandmarkId(null); setNarrative("short"); setQuery("");
    if (inputRef.current) inputRef.current.value = "";
    move("idle");
  };
  useImperativeHandle(ref, () => ({ reset }));
  useEffect(() => () => {
    runRef.current += 1;
    abortRef.current?.abort();
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
  }, []);

  const lookup = (value: string) => {
    const match = findLandmark(value);
    setNarrative("short");
    setLandmarkId(match?.id ?? null);
    move(match ? "result" : "notFound");
  };
  const chooseFile = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    event.target.value = "";
    if (!selected) return;
    try {
      validateLensImage(selected);
      replacePreview(selected);
      setRecognition(null); setCandidate(null); setShowAlternatives(false); setShowManual(false); setErrorCode(null);
      move("preview");
    } catch (error) {
      replacePreview(null);
      setErrorCode(error instanceof LensVisionError ? error.code : "decode-failed");
      move("error");
    }
  };
  const recognize = async () => {
    if (!file) return;
    const run = ++runRef.current;
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 25_000);
    move("recognizing");
    try {
      const compressed = await compressLensImage(file);
      const endpoint = normalizeLensWorkerUrl(import.meta.env.VITE_LENS_WORKER_URL);
      const result = await requestLandmarkRecognition({ endpoint, image: compressed, optionalLocation: locationContext, signal: controller.signal });
      if (run !== runRef.current) return;
      setRecognition(result);
      setCandidate(result.primary);
      setShowAlternatives(false); setShowManual(false); setErrorCode(null);
      move(result.recognized && result.primary ? "confirm" : "unrecognized");
    } catch (error) {
      if (run !== runRef.current) return;
      setErrorCode(error instanceof LensVisionError ? error.code : "service");
      move("error");
    } finally {
      window.clearTimeout(timeout);
      if (abortRef.current === controller) abortRef.current = null;
    }
  };
  const confirmCandidate = () => {
    const matched = matchVisionCandidate(candidate);
    if (matched) {
      setLandmarkId(matched); setNarrative("short"); move("result");
      return;
    }
    setQuery(candidate?.localName || candidate?.name || "");
    move("notFound");
  };

  const picker = <input ref={inputRef} className="lens-file-input" type="file" accept="image/*" onChange={chooseFile} />;

  if (stage === "preview" && previewUrl) return <section className="lens-preview app-screen"><h1>{t.previewTitle}</h1><div className="lens-photo-frame"><img src={previewUrl} alt={t.previewAlt} /></div><div className="lens-photo-actions"><button type="button" onClick={() => inputRef.current?.click()}>{t.changePhoto}</button><button type="button" onClick={reset}>{t.removePhoto}</button></div>{picker}<p className="lens-privacy">{t.privacy}</p><button className="primary-action" type="button" onClick={recognize}>{t.usePhoto}<span aria-hidden="true">→</span></button></section>;

  if (stage === "recognizing") return <section className="lens-processing app-screen" role="status" aria-live="polite" aria-busy="true"><Goose thinking /><h1>{t.processing}</h1><p>{t.processingHint}</p>{locationContext ? <small>{t.locationHint}</small> : null}</section>;

  if (stage === "confirm" && candidate) {
    const location = candidateLocation(candidate);
    const primaryIsHighConfidence = recognition?.primary === candidate && recognition.primary.confidence === "high";
    return <section className="lens-confirm app-screen"><p className="eyebrow">LENS BETA</p><h1>{t.guess}</h1><div className="lens-candidate"><strong>{candidate.localName || candidate.name}</strong>{candidate.localName && candidate.name !== candidate.localName ? <span>{candidate.name}</span> : null}{location ? <small>{location}</small> : null}<b>{primaryIsHighConfidence ? t.high : t.needsConfirm}</b></div><button className="primary-action" type="button" onClick={confirmCandidate}>✓ {t.yes}</button><button className="secondary-action lens-wrong" type="button" onClick={() => setShowAlternatives(true)}>{t.wrong}</button>{showAlternatives ? <div className="lens-alternatives"><strong>{t.alternatives}</strong>{recognition?.alternatives.map((alternative) => <button type="button" key={`${alternative.name}-${alternative.localName ?? ""}`} onClick={() => { setCandidate(alternative); setShowAlternatives(false); }}>{alternative.localName || alternative.name}<small>{[alternative.city, alternative.country].filter(Boolean).join(", ")}</small></button>)}<button className="text-action" type="button" onClick={() => setShowManual(true)}>{t.none}</button>{showManual ? <ManualLookup locale={locale} query={query} setQuery={setQuery} onLookup={lookup} compact /> : null}</div> : null}</section>;
  }

  if (stage === "unrecognized" || stage === "error") return <section className="lens-recovery app-screen"><Goose /><h1>{stage === "unrecognized" ? t.unknownTitle : t.errorTitle}</h1><p>{stage === "unrecognized" ? t.unknownCopy : errorMessage(errorCode, locale)}</p>{picker}<button className="primary-action" type="button" onClick={() => inputRef.current?.click()}>{stage === "unrecognized" ? t.retry : t.tryAgain}</button><div className="lens-divider"><span>{t.or}</span></div><ManualLookup locale={locale} query={query} setQuery={setQuery} onLookup={lookup} /></section>;

  if (stage === "notFound") return <section className="lens-not-found app-screen"><Goose /><p className="eyebrow">LENS BETA</p><h1>{t.notFound}</h1><p>{t.notFoundCopy}</p><ManualLookup locale={locale} query={query} setQuery={setQuery} onLookup={lookup} /><button className="text-action" type="button" onClick={reset}>{t.another}</button></section>;

  if (stage === "result" && landmarkId) return <LensResult locale={locale} landmarkId={landmarkId} narrative={narrative} onNarrative={setNarrative} onReset={reset} />;

  return <section className="lens-home app-screen"><p className="eyebrow">LENS BETA</p><h1>{t.title}</h1><p className="lens-intro">{t.intro}</p>{picker}<button className="lens-camera-action" type="button" onClick={() => inputRef.current?.click()}><span aria-hidden="true">📷</span>{t.photo}</button><p className="lens-privacy">{t.privacy}</p><div className="lens-divider"><span>{t.or}</span></div><h2>{t.knowsName}</h2><ManualLookup locale={locale} query={query} setQuery={setQuery} onLookup={lookup} /><div className="supported-places"><small>{t.supported}</small>{t.examples.map((example) => <button type="button" key={example} onClick={() => lookup(example)}>{example}</button>)}</div></section>;
});
