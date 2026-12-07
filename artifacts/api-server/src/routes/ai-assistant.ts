import { Router } from "express";
import {
  deleteSpeaker,
  enrollSpeaker,
  getCompanyAssistant,
  listSpeakers,
  saveCompanyAssistant,
  verifySpeaker,
} from "../lib/ai-assistant.js";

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
  const config = await getCompanyAssistant(ids.companyId);
  const speakers = await listSpeakers(ids.companyId);
  res.json({ ...config, speakers });
});

router.put("/ai-assistant", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  if (!isAdmin(req)) {
    res.status(403).json({ error: "Only a company administrator can change the assistant." });
    return;
  }
  const body = req.body || {};
  const config = await saveCompanyAssistant(ids.companyId, ids.userId, {
    agentName: body.agentName,
    aliases: Array.isArray(body.aliases) ? body.aliases : String(body.aliases || "").split(",").map((item: string) => item.trim()).filter(Boolean),
    speakingVoice: body.speakingVoice,
    voiceAccessMode: body.voiceAccessMode,
    continuousListening: body.continuousListening !== false,
    allowInterruptions: body.allowInterruptions !== false,
  });
  res.json(config);
});

router.post("/ai-assistant/enroll", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  try {
    const result = await enrollSpeaker({
      companyId: ids.companyId,
      userId: ids.userId,
      displayName: String(req.body?.displayName || "Authorized Voice"),
      samples: req.body?.samples || [],
      consentRetainAudio: Boolean(req.body?.consentRetainAudio),
    });
    res.json(result);
  } catch (err: any) {
    res.status(err.status || 503).json({ error: err.message, code: err.code || "ENROLL_FAILED" });
  }
});

router.delete("/ai-assistant/speakers/:id", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  try {
    const removed = await deleteSpeaker(ids.companyId, ids.userId, Number(req.params.id), isAdmin(req));
    if (!removed) {
      res.status(404).json({ error: "Voice profile not found." });
      return;
    }
    res.json({ ok: true });
  } catch (err: any) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.post("/ai-assistant/verify", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  const result = await verifySpeaker({
    companyId: ids.companyId,
    userId: ids.userId,
    wavBase64: String(req.body?.wavBase64 || ""),
  });
  res.status(result.allow ? 200 : 403).json(result);
});

export default router;
