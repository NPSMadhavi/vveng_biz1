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

const cases = [
  { text: "Hi, I am listening.", voice: "en-US-female", language: "en" },
  { text: "You have SGD 120,045.00 outstanding.", voice: "en-US-female", language: "en" },
  { text: "Okay — email is test at gmail dot com.", voice: "en-US-female", language: "en" },
];

async function callOnce(payload, label) {
  const url = `${base}/api/v1/tts/synthesize`;
  console.log("\n===", label, "===");
  console.log("UPSTREAM_URL", url);
  console.log("PAYLOAD", JSON.stringify(payload));
  console.log(
    "HEADERS",
    JSON.stringify({
      "Content-Type": "application/json",
      "X-API-Key": `[redacted len=${key.length}]`,
      Authorization: "Bearer [redacted]",
    }),
  );
  const t0 = Date.now();
  try {
    const r = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(45_000),
    });
    const ct = r.headers.get("content-type") || "";
    const buf = Buffer.from(await r.arrayBuffer());
    console.log("STATUS", r.status);
    console.log("LATENCY_MS", Date.now() - t0);
    console.log("CONTENT_TYPE", ct);
    console.log("BYTES", buf.length);
    if (ct.includes("json") || (buf.length && buf[0] === 0x7b)) {
      console.log("BODY", buf.toString("utf8").slice(0, 1200));
    } else {
      console.log("AUDIO_HEAD_HEX", buf.slice(0, 16).toString("hex"));
      console.log("LOOKS_LIKE_WAV", buf.slice(0, 4).toString("ascii") === "RIFF");
    }
  } catch (e) {
    console.log("LATENCY_MS", Date.now() - t0);
    console.log("FETCH_ERROR", e?.name, e?.message);
  }
}

console.log("GATEWAY_BASE", base);
for (const [i, c] of cases.entries()) {
  await callOnce(c, `case${i + 1}`);
}

// health-ish probes
for (const p of ["/api/v1/models", "/api/v1/tts/synthesize"]) {
  if (p.endsWith("synthesize")) continue;
  const t0 = Date.now();
  try {
    const r = await fetch(`${base}${p}`, { headers: { "X-API-Key": key }, signal: AbortSignal.timeout(10_000) });
    const txt = await r.text();
    console.log("\nPROBE", p, "STATUS", r.status, "MS", Date.now() - t0, "BODY", txt.slice(0, 200));
  } catch (e) {
    console.log("\nPROBE", p, "FAIL", e.message, "MS", Date.now() - t0);
  }
}
