/**
 * Export with "Ask where to save each file": the computer's Save As window takes the focus, Chrome's
 * speech recogniser stops ("not-allowed"), and the assistant turned off as soon as the user clicked
 * Save. Now blur → error → focus keeps the session and resumes listening; a real permission block
 * (page focused) and a user's own stop still stay off.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// ── Minimal browser ─────────────────────────────────────────────────────────────────────────
let focused = true;
let visibility: "visible" | "hidden" = "visible";
const started: FakeRecognition[] = [];

class FakeRecognition {
  continuous = false; interimResults = false; lang = ""; maxAlternatives = 1;
  onresult: ((e: any) => void) | null = null;
  onerror: ((e: any) => void) | null = null;
  onend: (() => void) | null = null;
  onstart: (() => void) | null = null;
  running = false;
  start() { this.running = true; started.push(this); }
  stop() { this.running = false; }
  abort() { this.running = false; }
}

const win = new EventTarget() as any;
win.webkitSpeechRecognition = FakeRecognition;
win.SpeechRecognition = FakeRecognition;
win.setTimeout = setTimeout; win.clearTimeout = clearTimeout;
win.setInterval = setInterval; win.clearInterval = clearInterval;
win.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
win.speechSynthesis = { speaking: false, paused: false, cancel() {}, getVoices: () => [], speak() {}, resume() {} };
const doc = new EventTarget() as any;
Object.defineProperty(doc, "visibilityState", { get: () => visibility });
doc.hasFocus = () => focused;
(globalThis as any).window = win;
(globalThis as any).document = doc;
(globalThis as any).localStorage = win.localStorage;

const rt = await import("../ai-agent-voice-runtime.ts");
const errors: string[] = [];
rt.configureVoiceRuntime({ onError: (code: string) => errors.push(code) } as any);
const detach = rt.attachVoiceVisibilityHandlers();
const tick = (ms = 150) => new Promise((r) => setTimeout(r, ms));
const current = () => started[started.length - 1];

// In a conversation, listening.
rt.startVoiceRuntime({ session: true });
await tick();
assert.equal(started.length, 1, "listening at the start");

// The Save As window opens: the page loses focus and the recogniser stops with not-allowed.
focused = false;
win.dispatchEvent(new Event("blur"));
current().onerror?.({ error: "not-allowed" });
current().onend?.();
await tick(300);
assert.deepEqual(errors, [], "no 'microphone blocked' while the Save window has focus");
assert.equal(started.length, 1, "no restart attempts while away");
assert.equal(rt.getMicPhase(), "LISTENING", "the conversation is still on");

// User clicks Save: focus comes back, listening resumes by itself.
focused = true;
win.dispatchEvent(new Event("focus"));
await tick();
assert.equal(started.length, 2, "listening resumed after the Save window closed");
assert.ok(current().running);

// Same through visibilitychange (the dialog hid the tab).
visibility = "hidden"; focused = false;
current().onend?.();
await tick();
visibility = "visible"; focused = true;
doc.dispatchEvent(new Event("visibilitychange"));
await tick();
assert.equal(started.length, 3, "resumed when the page became visible again");

// A real block on a focused page is still reported, and focus does not force it back on.
current().onerror?.({ error: "not-allowed" });
assert.deepEqual(errors, ["not-allowed"]);
win.dispatchEvent(new Event("focus"));
await tick();
assert.equal(started.length, 3, "a blocked mic is not restarted on focus");

// The user's own stop stays stopped across blur / focus.
rt.startVoiceRuntime({ session: true });
await tick();
const before = started.length;
rt.stopVoiceRuntime();
focused = false; win.dispatchEvent(new Event("blur"));
focused = true; win.dispatchEvent(new Event("focus"));
await tick();
assert.equal(started.length, before, "stopped by the user: focus does not restart it");

// The panel's silence clock waits while the Save window has focus.
const { idleClockPaused, AWAY_PAUSE_MAX_MS, micErrorAction } = await import("../ai-agent-focus-resume.ts");
assert.equal(idleClockPaused(false, 30_000), true);
assert.equal(idleClockPaused(false, AWAY_PAUSE_MAX_MS + 1), false);
assert.equal(idleClockPaused(true, 0), false);
assert.equal(micErrorAction("not-allowed", false), "resume_on_focus");
assert.equal(micErrorAction("not-allowed", true), "blocked");
assert.equal(micErrorAction("no-speech", false), "retry");
const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /if \(idleClockPaused\(here, awaySince \? Date\.now\(\) - awaySince : 0\)\) \{\s*activeAt = Date\.now\(\);/);

// The mic-button listener waits for the page instead of spinning or giving up.
const { waitForPageReturn } = await import("../ai-agent-focus-resume.ts");
focused = false;
let back: boolean | null = null;
void waitForPageReturn().then((v) => { back = v; });
await tick(50);
assert.equal(back, null, "still away: keeps waiting");
focused = true; win.dispatchEvent(new Event("focus"));
await tick(50);
assert.equal(back, true, "resolves when the page has focus again");
const gone = new AbortController();
focused = false;
const abortedWait = waitForPageReturn(gone.signal);
gone.abort();
assert.equal(await abortedWait, false, "an aborted wait ends without restarting");
focused = true;
assert.match(panel, /if \(!pageActive\(document\)\) \{\s*\/\/ A Save As window has the focus: wait for the page, then keep listening \(not a block\)\.\s*void waitForPageReturn\(signal\)/);

// A browser recognition cycle ending during a request must not prevent Stop.
const heard: string[] = [];
rt.configureVoiceRuntime({ onUtterance: (text: string) => heard.push(text), isTurnBusy: () => true } as any);
rt.enterListening(true);
rt.enterThinking();
const busyRecognition = current();
busyRecognition.onend?.();
await tick();
assert.notEqual(current(), busyRecognition);
const finalResult = (transcript: string) => Object.assign([{ transcript }], { isFinal: true });
current().onresult?.({ resultIndex: 0, results: [finalResult("open orders"), finalResult("stop")] });
assert.deepEqual(heard, ["stop"]);
await tick(350);
assert.deepEqual(heard, ["stop"]);
detach();
rt.stopVoiceRuntime();
console.log("veda-save-dialog-resume: ok");
process.exit(0);
