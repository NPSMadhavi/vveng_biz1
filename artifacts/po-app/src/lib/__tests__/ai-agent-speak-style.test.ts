import assert from "node:assert/strict";
import {
  humanizeForSpeech,
  spokenFieldConfirm,
  spokenGuidedTurn,
} from "../ai-agent-speak-style.ts";

{
  const r = humanizeForSpeech("Name: Rahul. Got it. What's their email address?");
  assert.match(r, /okay/i);
  assert.match(r, /rahul/i);
  assert.ok(!/^Name:/i.test(r));
  assert.ok(!/\bGot it\b/i.test(r));
}

{
  const r = spokenFieldConfirm("Email", "rahul@acme.com");
  assert.equal(r, "Okay — email is rahul@acme.com.");
}

{
  const r = spokenGuidedTurn("Okay — name is Rahul.", "What's their email?");
  assert.match(r, /Rahul/i);
  assert.match(r, /email/i);
  assert.match(r, /^Okay/i);
}

{
  const r = spokenGuidedTurn("Okay — phone is 91234567.", null, { readyToSave: true });
  assert.match(r, /shall I save/i);
  assert.ok(!/All required fields are filled/i.test(r));
}

{
  const r = humanizeForSpeech("You still need: Email, Phone. What's their email?");
  assert.match(r, /still missing/i);
}

console.log("ai-agent-speak-style tests passed");
