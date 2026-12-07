import { getAssistantIdentity } from "@/lib/assistant-identity";
import { captureVerifyClip, recentWavBase64 } from "@/lib/voice-sample";

let inflight: Promise<boolean> | null = null;

/** Blocks spoken commands for the wrong speaker. Login and permissions still apply. */
export function assertSpeakerForVoice(): Promise<boolean> {
  const identity = getAssistantIdentity();
  if (identity.voiceAccessMode === "standard") return Promise.resolve(true);
  if (inflight) return inflight;
  inflight = (async () => {
    const wavBase64 = recentWavBase64() || await captureVerifyClip();
    if (!wavBase64) return false;
    try {
      const res = await fetch("/api/ai-assistant/verify", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ wavBase64 }),
      });
      return res.ok;
    } catch {
      return false;
    }
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}
