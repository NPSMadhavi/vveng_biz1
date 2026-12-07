import { Router, type IRouter } from "express";
import { HealthCheckResponse } from "@workspace/api-zod";
import { isTtsCircuitOpen, isVedaGatewayConfigured, probeTtsEngines } from "../lib/ai-agent-gateway.js";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json({
    ...data,
    tts: {
      configured: isVedaGatewayConfigured(),
      circuitOpen: isTtsCircuitOpen(),
    },
  });
});

/** TTS engine readiness per language/engine (soft probe; may be slow on cold start). */
router.get("/health/tts", async (_req, res) => {
  if (!isVedaGatewayConfigured()) {
    res.status(503).json({
      ok: false,
      configured: false,
      circuitOpen: false,
      engines: {},
      message: "VEDA_GATEWAY_URL not configured",
    });
    return;
  }
  try {
    const probe = await probeTtsEngines();
    const piperOk = Boolean(probe.engines.piper?.ok);
    res.status(probe.ok ? 200 : 503).json({
      ok: probe.ok,
      configured: true,
      circuitOpen: probe.circuitOpen,
      engines: probe.engines,
      voicesAvailable: probe.voicesAvailable,
      languages: {
        en: Boolean(probe.engines.kokoro?.ok || piperOk),
        hi: Boolean(probe.engines.indic_parler?.ok || piperOk),
        te: Boolean(probe.engines.indic_parler?.ok || piperOk),
        ta: Boolean(probe.engines.indic_parler?.ok || piperOk),
        bn: Boolean(probe.engines.indic_parler?.ok || piperOk),
        zh: Boolean(probe.engines.kokoro?.ok || piperOk),
      },
    });
  } catch (e: any) {
    res.status(503).json({
      ok: false,
      configured: true,
      circuitOpen: isTtsCircuitOpen(),
      message: e?.message || "tts probe failed",
    });
  }
});

export default router;
