/** Voice language + TTS voice prefs (en / te / ta / bn). */
import { getAssistantIdentity, getAssistantName } from "@/lib/assistant-identity";

export type VedaSpeechLang = "en" | "te" | "ta" | "bn";

const VOICE_BY_LANG: Record<VedaSpeechLang, { stt: string; ttsLanguage: string; ttsVoice: string }> = {
  en: { stt: "en-SG", ttsLanguage: "en", ttsVoice: "en-US-female" },
  te: { stt: "te-IN", ttsLanguage: "te", ttsVoice: "te-IN-female" },
  ta: { stt: "ta-IN", ttsLanguage: "ta", ttsVoice: "ta-IN-female" },
  bn: { stt: "bn-IN", ttsLanguage: "bn", ttsVoice: "bn-IN-female" },
};

export function detectSpeechLang(navLang?: string, override?: string | null): VedaSpeechLang {
  const raw = String(override || navLang || "en").toLowerCase();
  if (raw.startsWith("te")) return "te";
  if (raw.startsWith("ta")) return "ta";
  if (raw.startsWith("bn") || raw.startsWith("be")) return "bn";
  return "en";
}

export function getSpeechVoicePrefs(navLang?: string, override?: string | null) {
  const lang = detectSpeechLang(navLang, override);
  const prefs = { lang, ...VOICE_BY_LANG[lang] };
  // "en-US-female" → "en-US-male" when the company chose a male voice (Settings → AI Assistant).
  prefs.ttsVoice = `${prefs.ttsVoice.replace(/-(?:fe)?male$/i, "")}-${speakingGender()}`;
  return prefs;
}

/** The company's chosen speaking voice: "male" or "female" (Default = female). */
export function speakingGender(): "male" | "female" {
  return getAssistantIdentity().speakingVoice === "male" ? "male" : "female";
}

/** Drop empty / duplicate finals within a short window. */
export function shouldAcceptTranscript(
  text: string,
  last: { text: string; at: number } | null,
  now = Date.now(),
  windowMs = 2000,
): boolean {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  if (!t || t.length < 1) return false;
  if (last && last.text.toLowerCase() === t.toLowerCase() && now - last.at < windowMs) return false;
  return true;
}

export type VoiceConvState =
  | "idle"
  | "greeting"
  | "listening"
  | "speech_detected"
  | "transcribing"
  | "processing"
  | "speaking"
  | "interrupted"
  | "error";

export function voiceStateLabel(state: VoiceConvState): string {
  switch (state) {
    case "greeting": return `${getAssistantName()} awake`;
    case "listening": return "Listening…";
    case "speech_detected": return "Hearing you…";
    case "transcribing": return "Transcribing…";
    case "processing": return "Thinking…";
    case "speaking": return "Speaking…";
    case "interrupted": return "Interrupted";
    case "error": return "Error";
    default: return "Idle";
  }
}
