/** Drawer header: bigger click areas, tooltip = aria-label, toggles say their state; footer text-slate-500. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /<div className="flex items-center gap-1\.5">\s*\{wakeSupported && \(/);
assert.match(panel, /title=\{voiceToggleLabel\}\s*aria-label=\{voiceToggleLabel\}\s*aria-pressed=\{handsFree\}/);
assert.match(panel, /title="New chat"\s*aria-label="New chat"/);
assert.match(panel, /title=\{dockToggleLabel\}\s*aria-label=\{dockToggleLabel\}\s*aria-pressed=\{isDocked\}/);
assert.match(panel, /title=\{`Close \$\{assistantName\}`\}\s*aria-label=\{`Close \$\{assistantName\}`\}/);
assert.match(panel, /const voiceToggleLabel = wakeError[\s\S]*?handsFree[\s\S]*?Click to turn off[\s\S]*?Click to turn on/);
assert.match(panel, /const dockToggleLabel = isDocked \? "Docked to the side\. Click to float" : "Floating\. Click to dock to the side";/);
assert.match(panel, /<p className="text-\[10px\] text-slate-500 text-center mt-1\.5">\s*\{assistantName\} can make mistakes\./);
// No standby bubble: the loop stands by silently; the composer shows the wake hint.
assert.ok(!/Standing by\. Say/.test(panel), "no Standing by line in the chat");
assert.match(panel, /\{handsFree \? `Say "\$\{assistantName\}" or type` : "Press Enter to send"\}/);
// The chat shows her replies only: steps, "Opening dashboard" and "Opened Dashboard" are for
// developers (localStorage vedaDebug = 1).
assert.match(panel, /\{vedaDebugOn\(\) && msg\.toolCalls && msg\.toolCalls\.length > 0 && \(msg\.complete \|\| !thinking \? \(/);
assert.match(panel, /\{vedaDebugOn\(\) && msg\.navigated && \(/);
assert.match(panel, /\{stepDone && vedaDebugOn\(\) \? \(/);
// "Listen" is a small read-aloud icon shown on hover or keyboard focus, not a text row under every reply.
assert.match(panel, /title="Read aloud"\s*aria-label="Read this reply aloud"/);
assert.match(panel, /"group flex gap-2\.5"/);
assert.ok(!/<Volume2 className="h-3 w-3" \/>\s*Listen/.test(panel));
const guidance = readFileSync(new URL("../../../../api-server/config/veda/engine-guidance.md", import.meta.url), "utf8");
assert.match(guidance, /Do not add a stock follow-up \("What would you like to do next\?"/);
console.log("veda-panel-header: ok");
