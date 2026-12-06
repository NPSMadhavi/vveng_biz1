/**
 * Integration: mixed texts through gateway TTS (status codes + silence).
 * Usage: node scripts/probe-tts-acceptance.mjs
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, "../.env");
const env = Object.fromEntries(
  fs
    .readFileSync(envPath, "utf8")
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith("#") && l.includes("="))
    .map((l) => {
      const i = l.indexOf("=");
      let v = l.slice(i + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      return [l.slice(0, i).trim(), v];
    }),
);

const base = String(env.VEDA_GATEWAY_URL || "").replace(/\/$/, "");
const key = String(env.VEDA_API_KEY || "");
const headers = {
  "Content-Type": "application/json",
  "X-API-Key": key,
  Authorization: `Bearer ${key}`,
};

async function speak(text, language = "en", voice) {
  const payload = { text, language };
  if (voice) payload.voice = voice;
  const t0 = Date.now();
  const r = await fetch(`${base}/api/v1/tts/synthesize`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(45_000),
  });
  const buf = Buffer.from(await r.arrayBuffer());
  const isJson = (r.headers.get("content-type") || "").includes("json") || buf[0] === 0x7b;
  return {
    status: r.status,
    ms: Date.now() - t0,
    bytes: buf.length,
    okAudio: r.ok && buf.length > 100 && !isJson,
    body: isJson ? buf.toString("utf8").slice(0, 200) : null,
    engine: r.headers.get("x-tts-engine"),
  };
}

const cases = [
  { text: "Hello", expect: "audio" },
  { text: "Hello. .", expect: "audio" },
  { text: ".", expect: "4xx" },
  { text: "...", expect: "4xx" },
  { text: "١٢٣", expect: "audio_or_4xx" },
  { text: "Total ①②③ items", expect: "audio" },
  { text: "SGD 120,045.00", expect: "audio" },
  { text: "Ready", expect: "audio" },
  { text: "A".repeat(3000), expect: "audio" },
  { text: "नमस्ते", language: "hi", expect: "audio" },
  { text: "నమస్కారం", language: "te", expect: "audio" },
];

let pass = 0;
let fail = 0;
for (const c of cases) {
  const r = await speak(c.text, c.language || "en");
  let ok = false;
  if (c.expect === "audio") ok = r.okAudio && r.status === 200;
  else if (c.expect === "4xx") ok = r.status === 400 || r.status === 422;
  else if (c.expect === "audio_or_4xx") ok = r.okAudio || r.status === 400 || r.status === 422;
  // Never 500/503 from TTS for these
  if (r.status === 500 || r.status === 503) ok = false;
  console.log(ok ? "OK" : "FAIL", c.expect, r.status, `${r.ms}ms`, c.text.slice(0, 40), r.body || `${r.bytes}b`);
  if (ok) pass++;
  else fail++;
}

// 30 consecutive mixed successes (skip pure punctuation)
const phrases = [
  "Hi, I am listening.",
  "You have SGD 120,045.00 outstanding.",
  "Growth was 12.5 percent.",
  "Ready",
  "There are open purchase orders.",
  "Hello again.",
];
let streak = 0;
for (let i = 0; i < 30; i++) {
  const p = phrases[i % phrases.length];
  const r = await speak(p);
  const ok = r.status === 200 && r.okAudio;
  if (!ok) {
    console.log("STREAK_FAIL", i + 1, r.status, p);
    fail++;
    break;
  }
  streak++;
}
console.log("STREAK", streak, "/30");
console.log("SUMMARY", { pass, fail, streak });
process.exit(fail === 0 && streak === 30 ? 0 : 1);
