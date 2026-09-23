import { useCallback, useEffect, useRef, useState } from "react";

export type SpeechPlaybackState = "idle" | "playing" | "paused";

const SPEECH_NOISE_PATTERN = /\p{Extended_Pictographic}|[\u2190-\u21FF\u2300-\u27BF\u2B00-\u2BFF]|\uFE0F|\u200D/gu;

export function stripSpeechNoise(value: string) {
  return value.replace(SPEECH_NOISE_PATTERN, "").replace(/[ \t]+/g, " ").trim();
}

function pickVoice(voices: SpeechSynthesisVoice[], targetLang: string) {
  const target = targetLang.toLowerCase();
  const prefix = target.split("-")[0];
  return voices.find((voice) => voice.lang.toLowerCase() === target)
    ?? voices.find((voice) => voice.lang.toLowerCase().startsWith(prefix + "-"))
    ?? voices.find((voice) => voice.lang.toLowerCase().startsWith(prefix))
    ?? null;
}

// Browser Text-to-Speech for the landmark narrative. No external API, no backend.
export function useLandmarkSpeech() {
  const supported = typeof window !== "undefined" && "speechSynthesis" in window;
  const [playback, setPlayback] = useState<SpeechPlaybackState>("idle");
  const voicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    const loadVoices = () => { voicesRef.current = synth.getVoices(); };
    loadVoices();
    synth.addEventListener?.("voiceschanged", loadVoices);
    return () => {
      synth.removeEventListener?.("voiceschanged", loadVoices);
      utteranceRef.current = null;
      synth.cancel();
    };
  }, [supported]);

  const stop = useCallback(() => {
    if (!supported) return;
    utteranceRef.current = null;
    window.speechSynthesis.cancel();
    setPlayback("idle");
  }, [supported]);

  const pause = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.pause();
    setPlayback("paused");
  }, [supported]);

  const resume = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.resume();
    setPlayback("playing");
  }, [supported]);

  const speak = useCallback((text: string, lang: string) => {
    if (!supported) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    utterance.rate = 0.97;
    utterance.pitch = 1;
    const voice = pickVoice(voicesRef.current, lang);
    if (voice) utterance.voice = voice;
    utterance.onend = () => { if (utteranceRef.current === utterance) setPlayback("idle"); };
    utterance.onerror = () => { if (utteranceRef.current === utterance) setPlayback("idle"); };
    utteranceRef.current = utterance;
    setPlayback("playing");
    synth.speak(utterance);
  }, [supported]);

  return { supported, playback, speak, pause, resume, stop };
}
