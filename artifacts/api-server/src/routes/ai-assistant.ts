import { Router } from "express";
import {
  deleteSpeaker,
  deleteVoice,
  listVoices,
  loadVoiceSample,
  loadVoiceSamples,
  saveVoiceSamples,
  enrollSpeaker,
  getCompanyAssistant,
  listSpeakers,
  saveCompanyAssistant,
  speakerEngineReady,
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
  const [speakers, voices, voiceEngineReady] = await Promise.all([
    listSpeakers(ids.companyId),
    listVoices(ids.companyId),
    speakerEngineReady(),
  ]);
  res.json({ ...config, speakers, voices, voiceEngineReady });
});

router.put("/ai-assistant", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  if (!isAdmin(req)) {
    res.status(403).json({ error: "Only a company administrator can change the assistant." });
    return;
  }
  const body = req.body || {};
  // Voice-locked modes need a working voice check and an enrolled voice, or nobody could use voice.
  const mode = body.voiceAccessMode;
  if (mode === "personal" || mode === "restricted") {
    if (!(await speakerEngineReady())) {
      res.status(409).json({ error: "Voice recognition is not running on the server, so voice access must stay Standard for now.", code: "SPEAKER_SERVICE_UNAVAILABLE" });
      return;
    }
    const speakers = await listSpeakers(ids.companyId);
    const mine = speakers.some((row) => row.userId === ids.userId);
    if (mode === "personal" ? !mine : speakers.length === 0) {
      res.status(409).json({ error: mode === "personal" ? "Record your voice samples first." : "Record at least one voice first.", code: "NO_ENROLLED_VOICE" });
      return;
    }
  }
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
      samples: Array.isArray(req.body?.samples) && req.body.samples.length
        ? req.body.samples
        : await loadVoiceSamples(ids.companyId, ids.userId),
      consentRetainAudio: Boolean(req.body?.consentRetainAudio),
    });
    res.json(result);
  } catch (err: any) {
    res.status(err.status || 503).json({ error: err.message, code: err.code || "ENROLL_FAILED" });
  }
});

/**
 * Save the signed-in user's three voice samples in the database (encrypted). When the voice
 * check is running they are also learnt at once; otherwise they wait and are learnt later
 * (POST /ai-assistant/enroll with no samples uses the stored ones).
 */
router.post("/ai-assistant/samples", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  const displayName = String(req.body?.displayName || "Authorized Voice");
  try {
    const stored = await saveVoiceSamples({ companyId: ids.companyId, userId: ids.userId, displayName, samples: req.body?.samples || [] });
    let enrolled = false;
    let message = "Voice samples saved.";
    if (await speakerEngineReady()) {
      try {
        await enrollSpeaker({ companyId: ids.companyId, userId: ids.userId, displayName, samples: req.body.samples });
        enrolled = true;
        message = "Voice samples saved and your voice is now recognised.";
      } catch (err: any) {
        message = `Voice samples saved, but the voice check could not learn them: ${err.message}`;
      }
    } else {
      message = "Voice samples saved. Voice recognition is not running on the server yet, so they will be used once it is.";
    }
    res.json({ ok: true, ...stored, enrolled, message });
  } catch (err: any) {
    res.status(err.status || 500).json({ error: err.message || "Voice samples could not be saved." });
  }
});

/** Play back one of your own stored samples (1–3). */
router.get("/ai-assistant/samples/:no", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  const no = Number(req.params.no);
  if (!(no >= 1 && no <= 3)) {
    res.status(400).json({ error: "Sample number must be 1, 2 or 3." });
    return;
  }
  const wav = await loadVoiceSample(ids.companyId, ids.userId, no);
  if (!wav) {
    res.status(404).json({ error: "No stored sample." });
    return;
  }
  res.json({ wavBase64: wav });
});

/** Remove a user's stored samples and learnt voice. */
router.delete("/ai-assistant/voices/:userId", async (req, res): Promise<void> => {
  const ids = sessionIds(req, res);
  if (!ids) return;
  try {
    const removed = await deleteVoice(ids.companyId, ids.userId, Number(req.params.userId), isAdmin(req));
    if (!removed) {
      res.status(404).json({ error: "No voice stored for that user." });
      return;
    }
    res.json({ ok: true });
  } catch (err: any) {
    res.status(err.status || 500).json({ error: err.message });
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
