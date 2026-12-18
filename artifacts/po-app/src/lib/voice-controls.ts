/**
 * Voice controls: the few things the browser handles itself, because they must work at once,
 * even while the assistant is talking or the server is slow. Everything else goes to the model.
 *
 *   stop       end the voice conversation ("bye", "that's all")
 *   pause      stop talking and listen ("wait", "be quiet")
 *   shutdown   turn the assistant off ("shut down", "stop listening")
 *   closePanel hide the chat panel ("close the panel")
 *   interrupt  words that cut in while she is speaking ("hold on", "excuse me", her name)
 *
 * A sentence counts only when it IS one of the phrases (after the assistant's name and
 * "please"/"okay" around it are set aside); "stop the invoice from being sent" goes to the model.
 * The phrase lists come from config/veda/agent-config.json ("voiceControls") via GET
 * /api/ai-assistant; these defaults apply until then.
 */
import { canonicalAssistantText } from "./assistant-identity";

export type VoiceControl = "stop" | "pause" | "shutdown" | "closePanel" | "interrupt";

export const DEFAULT_VOICE_CONTROLS: Record<VoiceControl, string[]> = {
  shutdown: [
    "shutdown", "shut down", "shut yourself down", "shutdown yourself", "shut down yourself",
    "turn yourself off", "go silent", "shutdown and go silent", "shut down and go silent", "stop listening",
  ],
  stop: [
    "stop", "stop veda", "stop it", "bye", "bye bye", "goodbye", "good bye", "exit", "that's all", "thats all",
    "end conversation", "end the conversation", "end chat", "end the chat",
  ],
  pause: [
    "stop talking", "stop speaking",
    "wait", "hold on", "pause", "quiet", "be quiet", "shut up",
  ],
  closePanel: [
    "close veda", "close the panel", "close panel", "close the chat", "close chat", "close the assistant", "close assistant",
    "hide veda", "hide the panel", "hide panel", "hide the chat", "hide chat", "hide the assistant", "hide assistant",
    "minimize veda", "minimize the panel", "minimize panel", "minimize the chat", "minimize chat",
  ],
  interrupt: [
    "wait", "hold on", "hang on", "one sec", "one second", "one moment", "excuse me", "sorry", "hey veda", "veda",
  ],
};

let lists: Record<VoiceControl, Set<string>> = toSets(DEFAULT_VOICE_CONTROLS);

/** Use the company's lists (from GET /api/ai-assistant). A missing or empty list keeps the default. */
export function setVoiceControls(next: Partial<Record<VoiceControl, unknown>> | null | undefined): void {
  const merged = { ...DEFAULT_VOICE_CONTROLS };
  for (const key of Object.keys(DEFAULT_VOICE_CONTROLS) as VoiceControl[]) {
    const v = next?.[key];
    if (Array.isArray(v) && v.length) merged[key] = v.map((p) => normalize(String(p))).filter(Boolean);
  }
  lists = toSets(merged);
  // Older servers sent these conversation controls in the shutdown list.
  for (const phrase of ["stop", "stop veda", "stop it"]) {
    lists.shutdown.delete(phrase);
    lists.stop.add(phrase);
  }
}

function toSets(src: Record<VoiceControl, string[]>): Record<VoiceControl, Set<string>> {
  const out = {} as Record<VoiceControl, Set<string>>;
  for (const key of Object.keys(src) as VoiceControl[]) out[key] = new Set(src[key].map(normalize));
  return out;
}

function normalize(text: string): string {
  return String(text || "").toLowerCase().replace(/[’]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
}

const LEADING = /^(?:hey|hi|ok|okay|please|kindly|veda|can you|could you|the agent should|the assistant should|agent should|assistant should|you should|the agent|the assistant|agent|assistant)\s+/;
const TRAILING = /\s+(?:now|please)$/;

/** The phrase without the polite or addressing words around it: "okay Veda, stop now" → "stop". */
function core(bare: string): string {
  let t = bare;
  for (let i = 0; i < 6 && LEADING.test(t); i++) t = t.replace(LEADING, "");
  for (let i = 0; i < 3 && TRAILING.test(t); i++) t = t.replace(TRAILING, "");
  return t;
}

/** Which voice control this sentence is, if it is exactly one of the phrases. */
export function matchVoiceControl(text: string, kinds: VoiceControl[] = ["shutdown", "stop", "pause", "closePanel"]): VoiceControl | null {
  const bare = normalize(canonicalAssistantText(String(text || "")));
  if (!bare) return null;
  const stripped = core(bare);
  for (const kind of kinds) {
    if (lists[kind].has(bare) || (stripped && lists[kind].has(stripped))) return kind;
  }
  return null;
}

/** Recorded so a control the browser handled is visible in the logs, not silent. */
export function logVoiceControl(control: VoiceControl, text: string): void {
  try {
    console.info("[VEDA-CONTROL]", control, String(text || "").slice(0, 80));
    let sessionId = "";
    try { sessionId = localStorage.getItem("veda_agent_session_id") || ""; } catch { /* ignore */ }
    const base = String(import.meta.env.BASE_URL || "/").replace(/\/$/, "");
    void fetch(`${base}/api/agent/ui-ack`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "voice_control", control, text: String(text || "").slice(0, 80), ok: true, sessionId }),
    }).catch(() => undefined);
  } catch {
    /* logging must never break a control */
  }
}
