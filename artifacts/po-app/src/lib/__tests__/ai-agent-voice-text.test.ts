import assert from "node:assert/strict";
import { fixCommonSlips, isDanglingFragment, writeSpokenEmails } from "../ai-agent-voice-text.ts";

// E-mail said aloud or spelled out → written.
const cases: Array<[string, string]> = [
  ["send it to premsai688 at gmail dot com", "send it to premsai688@gmail.com"],
  ["export to premsai 688 at gmail dot com", "export to premsai688@gmail.com"],
  ["p r e m s a i 6 8 8 at gmail dot com", "premsai688@gmail.com"],
  ["email is prem dot sai at netopsys dot in", "email is prem.sai@netopsys.in"],
  ["mail it to premsai688 at the rate gmail dot com", "mail it to premsai688@gmail.com"],
  ["send to premsai688 at gmail", "send to premsai688@gmail.com"],
  ["premsai688 @ gmail . com", "premsai688@gmail.com"],
  ["contact is info at acme dot com dot sg", "contact is info@acme.com.sg"],
];
for (const [said, want] of cases) assert.equal(writeSpokenEmails(said), want, said);

// Not an address: left alone.
for (const keep of [
  "meet at 5 pm", "look at the invoice", "open the invoice at the top", "premsai688@gmail.com",
  "we are at the office", "stock at warehouse one",
]) assert.equal(writeSpokenEmails(keep), keep, keep);

// A request cut off before its object waits for the rest.
for (const cut of ["Open the.", "open the", "go to", "Create a", "show me", "take me to", "search for", "open"]) {
  assert.equal(isDanglingFragment(cut), true, cut);
}
for (const whole of ["open payroll", "open the payroll page", "hello", "yes", "save it", "go back", "open that", "Prem Sai"]) {
  assert.equal(isDanglingFragment(whole), false, whole);
}

// Right after Import opened the computer's file window, "open" / "select it" is about that window.
import { clearFilePicker, isFilePickerFollowUp, noteFilePickerOpened } from "../ai-agent-voice-text.ts";
const opened = 9_000_000;
assert.equal(isFilePickerFollowUp("open", opened), false, "no window yet");
noteFilePickerOpened(opened);
for (const said of ["Open.", "open it", "select it", "Select the CSV", "okay open", "choose the file", "pick it please", "upload it"]) {
  assert.equal(isFilePickerFollowUp(said, opened + 10_000), true, said);
}
for (const said of ["open payroll", "open the", "select vendor 4", "go to invoices"]) {
  assert.equal(isFilePickerFollowUp(said, opened + 10_000), false, said);
}
assert.equal(isFilePickerFollowUp("open", opened + 3 * 60_000), false, "window is old");
clearFilePicker();
assert.equal(isFilePickerFollowUp("open", opened + 1_000), false, "cleared");

// Any file input click arms it (the user's own "Upload Statement" click too); choosing a file or
// cancelling the window disarms it.
import { installFilePickerWatch } from "../ai-agent-voice-text.ts";
{
  const listeners: Record<string, ((e: Event) => void)[]> = {};
  const fakeDoc = {
    addEventListener: (t: string, f: (e: Event) => void) => { (listeners[t] ||= []).push(f); },
    removeEventListener: (t: string, f: (e: Event) => void) => { listeners[t] = (listeners[t] || []).filter((x) => x !== f); },
  } as unknown as Document;
  const fire = (type: string, target: unknown) => (listeners[type] || []).forEach((f) => f({ target } as unknown as Event));
  const told: boolean[] = [];
  clearFilePicker();
  const off = installFilePickerWatch(fakeDoc, (open) => told.push(open));
  fire("click", { tagName: "BUTTON", type: "button" });
  assert.equal(isFilePickerFollowUp("open"), false, "a plain button does not arm it");
  fire("click", { tagName: "INPUT", type: "file" });
  assert.equal(isFilePickerFollowUp("open"), true, "Upload Statement's file input arms it");
  fire("change", { tagName: "INPUT", type: "file" });
  assert.equal(isFilePickerFollowUp("open"), false, "file chosen: disarmed");
  fire("click", { tagName: "INPUT", type: "file" });
  fire("cancel", { tagName: "INPUT", type: "file" });
  assert.equal(isFilePickerFollowUp("open"), false, "window cancelled: disarmed");
  assert.deepEqual(told, [true, false, true, false]);
  off();
  fire("click", { tagName: "INPUT", type: "file" });
  assert.equal(isFilePickerFollowUp("open"), false, "uninstalled");
}
// Slips from the Credit Notes case: "sned cn2 to isayipavankumar3 gmailx".
assert.equal(writeSpokenEmails(fixCommonSlips("sned cn2 to isayipavankumar3 gmailx")), "send cn2 to isayipavankumar3@gmail.com");
assert.equal(writeSpokenEmails("email ravi12 gmail dot com the invoice"), "email ravi12@gmail.com the invoice");
assert.equal(writeSpokenEmails("send it to ravi@gmailx"), "send it to ravi@gmail.com");
assert.equal(writeSpokenEmails("send it to ravi@gmail"), "send it to ravi@gmail.com");
assert.equal(writeSpokenEmails("send it to ravi@gmail.com"), "send it to ravi@gmail.com");
// Not addresses: left alone.
assert.equal(writeSpokenEmails("go to gmail"), "go to gmail");
assert.equal(writeSpokenEmails("send it to my gmail"), "send it to my gmail");
assert.equal(fixCommonSlips("Sned the emial now"), "Send the email now");
assert.equal(fixCommonSlips("snedding is not a word we fix"), "snedding is not a word we fix");
console.log("veda-voice-text tests passed");
