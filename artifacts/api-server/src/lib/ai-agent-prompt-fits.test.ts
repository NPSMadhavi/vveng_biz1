/** Every rule reaches the model: the engine's instructions fit within the clip. Run: npx tsx src/lib/ai-agent-prompt-fits.test.ts */
import assert from "node:assert/strict";
process.env.DATABASE_URL ||= "postgres://test:test@localhost:5432/test"; // imported modules need it; never connected
const { buildVedaGrounding } = await import("./ai-agent-system-prompt.ts");
const { readVedaTextConfig, vedaGatewayConfig } = await import("./ai-agent-config.ts");

const system = [buildVedaGrounding({ assistantName: "maya" }), readVedaTextConfig("engine-guidance.md")].join("\n\n");
const clip = vedaGatewayConfig().systemPromptClipChars;
// The last rules (short replies, "stop", the worked examples) were cut off when this grew past 16000.
assert.ok(system.length <= clip, `instructions ${system.length} chars, clipped at ${clip}: the last rules never reach the model`);
assert.ok(clip - system.length >= 2000, `under 2000 chars of room left (${clip - system.length}): raise systemPromptClipChars or shorten the guidance`);
console.log("ai-agent-prompt-fits: ok", { chars: system.length, clip });
