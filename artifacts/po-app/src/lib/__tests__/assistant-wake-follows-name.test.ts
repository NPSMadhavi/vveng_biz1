/** Settings: typing the AI Agent Name writes the wake word along with it (when it is the name). */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { followWakeWord } from "../assistant-identity.ts";

/** Type into the name field the way a person does: clear it, then one letter at a time. */
function typeName(startName: string, startWake: string, text: string): { name: string; wake: string } {
  let name = startName, wake = startWake;
  for (let i = name.length; i > 0; i--) { const next = name.slice(0, i - 1); wake = followWakeWord(name, wake, next); name = next; }
  for (const ch of text) { const next = name + ch; wake = followWakeWord(name, wake, next); name = next; }
  return { name, wake };
}

// The screenshot: wake word "maya", name cleared and retyped → the wake word is written the same.
assert.equal(followWakeWord("maya", "maya", ""), "");
assert.deepEqual(typeName("maya", "maya", "nova"), { name: "nova", wake: "nova" });
// "Hey maya" keeps its greeting.
assert.equal(followWakeWord("maya", "Hey maya", "nova"), "Hey nova");
assert.equal(followWakeWord("Maya", "hey MAYA", "Nova"), "hey Nova");
// Editing the name in place (no clearing) follows too.
assert.equal(followWakeWord("may", "may", "maya"), "maya");
// A wake word the admin chose themselves stays.
assert.equal(followWakeWord("maya", "Computer", "nova"), "Computer");
assert.deepEqual(typeName("maya", "Hey Jarvis", "nova"), { name: "nova", wake: "Hey Jarvis" });

const page = readFileSync(new URL("../../pages/settings/ai-assistant-settings.tsx", import.meta.url), "utf8");
assert.match(page, /wakeWord: followWakeWord\(f\.agentName, f\.wakeWord, agentName\)/);
console.log("assistant-wake-follows-name: ok");
