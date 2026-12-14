import { Router } from "express";
import { logAudit } from "../lib/audit.js";
import { getCompanyAssistant, saveCompanyAssistant, ASSISTANT_DEFAULTS, isRemovedSpeakingVoice } from "../lib/ai-assistant.js";
import { vedaBrainEnabled } from "../lib/ai-agent-brain.js";
import { getVedaRuntimeConfig } from "../lib/ai-agent-config.js";
import { getCachedAvailableVoices } from "../lib/ai-agent-gateway.js";

const router = Router();

function sessionIds(req: any, res: any): { companyId: number; userId: number } | null {
  const companyId = Number(req.session?.companyId || 0);
  const userId = Number(req.session?.userId || 0);
  if (!userId) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  if (!companyId) {
    res.status(400).json({ error: "Active company context required" });
    return null;
  }
  return { companyId, userId };
}

function isAdmin(req: any): boolean {
  const role = String(req.session?.userRole || "").toLowerCase();
  return Boolean(req.session?.isAdmin || role === "admin" || role === "administrator");
}

router.get("/ai-assistant", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  let config;
  try {
    config = await getCompanyAssistant(ids.companyId);
  } catch (err: any) {
    console.error("[ai-assistant] settings unavailable:", err?.message || err);
    res.json({ ...ASSISTANT_DEFAULTS, settingsUnavailable: true, agentBrain: vedaBrainEnabled(), voiceControls: getVedaRuntimeConfig().voiceControls ?? null });
    return;
  }
  // agentBrain: the agent engine decides every turn, so the browser must send each message to it
  // instead of answering from its own shortcuts.
  // The voices the assistant can speak in, straight from the TTS service (nothing listed here).
  const speakingVoices = getCachedAvailableVoices().filter((v) => !isRemovedSpeakingVoice(v.voiceId)).map((v) => ({
    voiceId: v.voiceId, languageCode: v.languageCode, gender: v.gender, displayName: v.displayName, engine: v.engine,
  }));
  res.json({ ...config, speakingVoices, agentBrain: vedaBrainEnabled(), voiceControls: getVedaRuntimeConfig().voiceControls ?? null });
});

router.put("/ai-assistant", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  if (!isAdmin(req)) {
    res.status(403).json({ error: "Only a company administrator can change the assistant." });
    return;
  }
  const body = req.body || {};
  const config = await saveCompanyAssistant(ids.companyId, {
    agentName: body.agentName,
    wakeWord: typeof body.wakeWord === "string" ? body.wakeWord : undefined,
    aliases: Array.isArray(body.aliases) ? body.aliases : String(body.aliases || "").split(",").map((item: string) => item.trim()).filter(Boolean),
    speakingVoice: body.speakingVoice,
    voiceAccessMode: "standard", // no voice lock
    continuousListening: body.continuousListening !== false,
    allowInterruptions: body.allowInterruptions !== false,
    endOfSpeechMs: body.endOfSpeechMs,
  });
  logAudit({ req, action: "update", entityType: "ai_assistant", entityId: ids.companyId, entityLabel: config.agentName });
  res.json(config);
});

/**
 * Voice Match (3-sample voice recording and speaker verification) was removed. Browsers still
 * running an older build may call this: it always allows, so no voice command is ever blocked.
 */
router.post("/ai-assistant/verify", (req: any, res): void => {
  if (!sessionIds(req, res)) return;
  res.json({ allow: true, code: "VOICE_MATCH_OFF", status: "Voice check off", verified: false });
});

export default router;
