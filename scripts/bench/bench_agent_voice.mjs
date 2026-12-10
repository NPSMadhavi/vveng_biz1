import { computeStats, getBenchConfig, writeBenchmarkReports } from "./bench_common.mjs";

export async function runVoiceBench(argv = process.argv.slice(2)) {
  const cfg = getBenchConfig(argv);
  if (!cfg.gw) throw new Error("VEDA_GATEWAY_URL must be set.");

  const phrases = [
    "Ready.",
    "You are now on the Payroll page for Madhu Infotech Solutions.",
    "Total income for this year is nineteen thousand five hundred fifty two dollars.",
    "Which customer would you like to open?",
    "Opened Employees.",
  ];

  // 1. TTS synthesis latency + capture a real WAV sample for STT fast-whisper testing
  const ttsOk = [];
  const ttsFail = [];
  let sampleAudio = null;
  for (let i = 0; i < cfg.iterations; i++) {
    const phrase = phrases[i % phrases.length];
    const t0 = performance.now();
    try {
      const r = await fetch(`${cfg.gw}/api/v1/tts/synthesize`, {
        method: "POST",
        headers: cfg.gatewayHeaders,
        body: JSON.stringify({ text: phrase, language: "en" }),
        signal: AbortSignal.timeout(Math.min(cfg.timeoutMs, 20000)),
      });
      const buf = Buffer.from(await r.arrayBuffer());
      const ms = performance.now() - t0;
      if (r.ok && buf.length > 0) {
        ttsOk.push({ ms, ttsRequests: 1 });
        if (!sampleAudio && i === 1) sampleAudio = buf;
      } else {
        ttsFail.push(`HTTP ${r.status}`);
      }
    } catch (e) {
      ttsFail.push(e?.name === "TimeoutError" ? "timeout" : String(e?.message || "err"));
    }
  }

  // 2. STT (fast-whisper) latency using synthesized audio sample
  const sttOk = [];
  const sttFail = [];
  if (sampleAudio) {
    const sttRuns = Math.min(cfg.iterations, 10);
    for (let i = 0; i < sttRuns; i++) {
      const form = new FormData();
      form.append("file", new Blob([sampleAudio], { type: "audio/wav" }), "sample.wav");
      if (cfg.sttEngine && cfg.sttEngine !== "unconfigured") {
        form.append("engine", cfg.sttEngine);
        form.append("model", cfg.sttEngine);
      }
      const headers = { ...cfg.gatewayHeaders };
      delete headers["Content-Type"];
      const t0 = performance.now();
      try {
        const r = await fetch(`${cfg.gw}/api/v1/stt/transcribe`, {
          method: "POST",
          headers,
          body: form,
          signal: AbortSignal.timeout(Math.min(cfg.timeoutMs, 20000)),
        });
        await r.text();
        const ms = performance.now() - t0;
        if (r.ok) sttOk.push({ ms });
        else sttFail.push(`HTTP ${r.status}`);
      } catch (e) {
        sttFail.push(e?.name === "TimeoutError" ? "timeout" : String(e?.message || "err"));
      }
    }
  }

  // 3. Text-to-audio turn start delay (first meaningful sentence + prefetched second chunk)
  const firstClipOk = [];
  const firstClipFail = [];
  const turnPairs = [
    ["Total income for this year is nineteen thousand five hundred fifty two dollars.", "Check the table below for the monthly breakdown."],
    ["I opened the Projects page for you.", "There is one active project currently listed."],
    ["Employer details updated.", "All required fields are now filled."],
  ];
  for (let i = 0; i < Math.min(cfg.iterations, 10); i++) {
    const [lead, tail] = turnPairs[i % turnPairs.length];
    const t0 = performance.now();
    try {
      const p1 = fetch(`${cfg.gw}/api/v1/tts/synthesize`, {
        method: "POST",
        headers: cfg.gatewayHeaders,
        body: JSON.stringify({ text: lead, language: "en" }),
        signal: AbortSignal.timeout(Math.min(cfg.timeoutMs, 20000)),
      });
      const p2 = fetch(`${cfg.gw}/api/v1/tts/synthesize`, {
        method: "POST",
        headers: cfg.gatewayHeaders,
        body: JSON.stringify({ text: tail, language: "en" }),
        signal: AbortSignal.timeout(Math.min(cfg.timeoutMs, 20000)),
      });
      const r1 = await p1;
      const b1 = Buffer.from(await r1.arrayBuffer());
      const firstAudioMs = performance.now() - t0;
      const r2 = await p2;
      await r2.arrayBuffer();
      if (r1.ok && b1.length > 0 && r2.ok) {
        firstClipOk.push({ ms: firstAudioMs, ttsRequests: 2 });
      } else {
        firstClipFail.push(`HTTP ${r1.status}/${r2.status}`);
      }
    } catch (e) {
      firstClipFail.push(e?.name === "TimeoutError" ? "timeout" : String(e?.message || "err"));
    }
  }

  const rows = [
    computeStats("voice_tts_synthesize", ttsOk, ttsFail),
    computeStats("voice_stt_transcribe", sttOk, sttFail),
    computeStats("voice_text_to_first_audio_prefetched", firstClipOk, firstClipFail),
  ];

  const paths = writeBenchmarkReports("agent-voice", cfg, {
    limitations: [
      "Measured gateway STT (fast-whisper) and TTS (synthesize) directly; browser WebAudio playback events are measured live in agent-panel diagnostics.",
    ],
  }, rows);
  console.log("Voice Benchmark written:", paths);
  return { rows, paths };
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}`) {
  runVoiceBench().catch((e) => { console.error(e); process.exit(1); });
}
