/**
 * Call vedaSpeak the same way /api/agent/speak does, with logging of upstream status.
 * Loads .env into process.env.
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envPath = path.resolve(__dirname, "../.env");
for (const l of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
  if (!l || l.startsWith("#") || !l.includes("=")) continue;
  const i = l.indexOf("=");
  let v = l.slice(i + 1).trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  const k = l.slice(0, i).trim();
  if (!process.env[k]) process.env[k] = v;
}

const base = process.env.VEDA_GATEWAY_URL.replace(/\/$/, "");
const key = process.env.VEDA_API_KEY;
const headers = {
  "Content-Type": "application/json",
  "X-API-Key": key,
  Authorization: `Bearer ${key}`,
};

async function simulateBizOneSpeak(text, voice = "en-US-female", language = "en", timeoutMs = 8000) {
  const clean = String(text).replace(/\*\*/g, "").replace(/\*/g, "").replace(/#{1,6}\s/g, "")
    .replace(/`/g, "").replace(/•\s*/g, "").trim().slice(0, 4096);
  const payload = { text: clean.slice(0, 500), voice, language };
  console.log("\nBIZONE_NORMALIZED_PAYLOAD", JSON.stringify(payload));
  console.log("TIMEOUT_MS", timeoutMs);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const t0 = Date.now();
  try {
    const res = await fetch(`${base}/api/v1/tts/synthesize`, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const ct = res.headers.get("content-type") || "";
    const buf = Buffer.from(await res.arrayBuffer());
    console.log("UPSTREAM_STATUS", res.status);
    console.log("LATENCY_MS", Date.now() - t0);
    console.log("CONTENT_TYPE", ct);
    console.log("BYTES", buf.length);
    if (!res.ok) {
      console.log("UPSTREAM_BODY", buf.toString("utf8").slice(0, 1000));
      // Mimic current vedaSpeak error path
      console.log("WOULD_THROW_PUBLIC_ERROR then BizOne returns HTTP 500");
      return { ok: false, status: res.status };
    }
    if (!buf.length) {
      console.log("EMPTY_AUDIO");
      return { ok: false, status: 200, empty: true };
    }
    console.log("OK WAV", buf.slice(0, 4).toString("ascii") === "RIFF");
    return { ok: true, bytes: buf.length };
  } catch (e) {
    console.log("LATENCY_MS", Date.now() - t0);
    console.log("ERROR_NAME", e.name);
    console.log("ERROR_MSG", e.message);
    if (e.name === "AbortError") console.log("NOTE: BizOne maps abort/timeout to HTTP 500 today");
    return { ok: false, error: e.message };
  } finally {
    clearTimeout(timer);
  }
}

// Burst: 5 quick requests to surface 503 / contention
for (let i = 1; i <= 5; i++) {
  console.log(`\n######## burst ${i} ########`);
  await simulateBizOneSpeak(i === 1 ? "Hi, I'm here." : `Test phrase number ${i}.`);
}

// Long text
console.log("\n######## long ########");
await simulateBizOneSpeak("A".repeat(600));

// Local /api/agent/speak without cookie
console.log("\n######## local /api/agent/speak unauthenticated ########");
try {
  const r = await fetch("http://127.0.0.1:8080/api/agent/speak", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "Hi", voice: "en-US-female", language: "en" }),
  });
  const t = await r.text();
  console.log("LOCAL_STATUS", r.status, "BODY", t.slice(0, 300));
} catch (e) {
  console.log("LOCAL_FETCH_FAIL", e.message);
}
