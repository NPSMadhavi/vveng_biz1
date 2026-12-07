/**
 * Closed-choice resolver acceptance tests.
 * Run: node --import tsx artifacts/po-app/src/lib/__tests__/ai-agent-choice-resolve.test.ts
 */
import assert from "node:assert/strict";
import {
  buildChoiceMissAsk,
  CHOICE_FIRST_ASK_BUTTON_MAX,
  CHOICE_OTHER_LABEL,
  CHOICE_OTHER_VALUE,
  clearChoiceMisses,
  getChoiceMisses,
  quickRepliesForFirstAsk,
  recordUnresolvedChoiceMiss,
  resolveChoice,
  SILENCE_MS_CHOICE,
  SILENCE_MS_FREE_TEXT,
  silenceMsForGuidedField,
  type ChoiceOption,
} from "../ai-agent-choice-resolve.ts";
import {
  createGuidedEmployeeSession,
  EMPLOYEE_GUIDED_FIELDS,
  guidedSilenceMs,
  quickRepliesForCurrentAsk,
  undoGuidedChoice,
} from "../ai-agent-guided-employee.ts";

const GENDER: ChoiceOption[] = [
  { value: "Male", label: "Male" },
  { value: "Female", label: "Female" },
];

const YES_NO: ChoiceOption[] = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

const EMPLOYMENT: ChoiceOption[] = [
  { value: "full_time", label: "Full Time" },
  { value: "part_time", label: "Part Time" },
  { value: "hourly", label: "Hourly" },
];

const CITIZENSHIP: ChoiceOption[] = [
  { value: "Singapore", label: "Singaporean" },
  { value: "PR", label: "PR" },
  { value: "Foreigner", label: "Foreigner" },
];

const CURRENCY: ChoiceOption[] = [
  { value: "SGD", label: "SGD" },
  { value: "USD", label: "USD" },
];

const LONG_LIST: ChoiceOption[] = Array.from({ length: 8 }, (_, i) => ({
  value: `opt_${i + 1}`,
  label: `Option ${i + 1}`,
}));

function expectMale(raw: string) {
  const r = resolveChoice(raw, GENDER);
  assert.equal(r.option?.value, "Male", `expected Male for "${raw}" got ${r.option?.value} conf=${r.confidence}`);
  assert.ok(r.confidence >= 0.8, `Male conf for "${raw}" was ${r.confidence}`);
}

function expectFemale(raw: string) {
  const r = resolveChoice(raw, GENDER);
  assert.equal(r.option?.value, "Female", `expected Female for "${raw}" got ${r.option?.value} conf=${r.confidence}`);
  assert.ok(r.confidence >= 0.8, `Female conf for "${raw}" was ${r.confidence}`);
}

for (const u of ["Mail", "mail boy", "maile", "male", "m", "boy", "man", "first one", "option one", "a"]) {
  expectMale(u);
}
for (const u of ["femail", "fee male", "female", "woman", "girl", "f", "second one", "option two", "b"]) {
  expectFemale(u);
}

{
  const r = resolveChoice("hello there", GENDER);
  assert.equal(r.option, null);
  assert.ok(r.confidence < 0.5);
}

{
  const asks: string[] = [];
  let prev: string | null = null;
  for (let miss = 1; miss <= 3; miss++) {
    const m = buildChoiceMissAsk({
      fieldLabel: "Gender",
      options: GENDER,
      heard: "mail",
      missCount: miss,
      previousAsk: prev,
      softOption: miss === 1 ? GENDER[0] : null,
    });
    asks.push(m.ask);
    prev = m.ask;
    if (miss === 1) {
      assert.equal(m.kind, "confirm");
      assert.equal(m.quickReplies.length, 2, "soft-confirm shows two buttons");
      assert.equal(m.quickReplies[0].value, GENDER[0].value);
      assert.equal(m.quickReplies[1].value, CHOICE_OTHER_VALUE);
      assert.equal(m.quickReplies[1].label, CHOICE_OTHER_LABEL);
    }
    if (miss >= 2) assert.ok(m.quickReplies.length === 2);
  }
  assert.notEqual(asks[0], asks[1], "messages must differ across retries");
  assert.notEqual(asks[1], asks[2], "2nd and 3rd miss must differ");
}

{
  const y = resolveChoice("yeah", YES_NO);
  assert.equal(y.option?.value, "yes");
  assert.ok(y.confidence >= 0.8);
  const n = resolveChoice("nope", YES_NO);
  assert.equal(n.option?.value, "no");
}

{
  const ft = resolveChoice("fulltime", EMPLOYMENT);
  assert.equal(ft.option?.value, "full_time");
  const pt = resolveChoice("part-time", EMPLOYMENT);
  assert.equal(pt.option?.value, "part_time");
}

{
  const sg = resolveChoice("Singaporean", CITIZENSHIP);
  assert.equal(sg.option?.value, "Singapore");
  const pr = resolveChoice("permanent resident", CITIZENSHIP);
  assert.equal(pr.option?.value, "PR");
  const fr = resolveChoice("S pass", CITIZENSHIP);
  assert.equal(fr.option?.value, "Foreigner");
  const wp = resolveChoice("work permit", CITIZENSHIP);
  assert.equal(wp.option?.value, "Foreigner");
}

{
  const sgd = resolveChoice("singapore dollars", CURRENCY);
  assert.equal(sgd.option?.value, "SGD");
  const usd = resolveChoice("us dollar", CURRENCY);
  assert.equal(usd.option?.value, "USD");
}

// Never invent values outside the option list
{
  const r = resolveChoice("nonbinary", GENDER);
  assert.equal(r.option, null);
}

// Buttons at first ask for <= 4 options
{
  assert.equal(CHOICE_FIRST_ASK_BUTTON_MAX, 4);
  const genderBtns = quickRepliesForFirstAsk(GENDER);
  assert.equal(genderBtns.length, 2);
  assert.deepEqual(genderBtns.map((o) => o.label), ["Male", "Female"]);

  const empBtns = quickRepliesForFirstAsk(EMPLOYMENT);
  assert.equal(empBtns.length, 3);

  const longBtns = quickRepliesForFirstAsk(LONG_LIST);
  assert.equal(longBtns.length, 0, "long lists stay voice-first at first ask");
}

// Soft-confirm two buttons (suggested + No, something else)
{
  const soft = buildChoiceMissAsk({
    fieldLabel: "Gender",
    options: GENDER,
    heard: "meal",
    missCount: 1,
    softOption: { value: "Male", label: "Male" },
  });
  assert.equal(soft.kind, "confirm");
  assert.equal(soft.quickReplies.length, 2);
  assert.equal(soft.quickReplies[0].label, "Male");
  assert.equal(soft.quickReplies[1].label, CHOICE_OTHER_LABEL);
}

// Long-list miss surfaces top 3 candidates as buttons
{
  const miss = buildChoiceMissAsk({
    fieldLabel: "Department",
    options: LONG_LIST,
    heard: "option two",
    missCount: 1,
    topCandidates: LONG_LIST.slice(1, 4),
  });
  assert.equal(miss.kind, "buttons");
  assert.equal(miss.quickReplies.length, 3);
  assert.deepEqual(miss.quickReplies.map((o) => o.label), ["Option 2", "Option 3", "Option 4"]);
}

// Adaptive silence timer
{
  assert.equal(SILENCE_MS_CHOICE, 1000);
  assert.equal(SILENCE_MS_FREE_TEXT, 1900);
  assert.equal(
    silenceMsForGuidedField({ type: "select", options: GENDER }),
    SILENCE_MS_CHOICE,
    "choice fields use short silence",
  );
  assert.equal(
    silenceMsForGuidedField({ type: "number" }),
    SILENCE_MS_CHOICE,
    "number fields use short silence",
  );
  assert.equal(
    silenceMsForGuidedField({ type: "text" }),
    SILENCE_MS_FREE_TEXT,
    "free text uses long silence",
  );
  assert.equal(
    silenceMsForGuidedField({ type: "email" }),
    SILENCE_MS_FREE_TEXT,
  );
}

// Unresolved STT miss log + __vedaDebugMisses surface
{
  clearChoiceMisses();
  recordUnresolvedChoiceMiss({
    fieldKey: "gender",
    fieldLabel: "Gender",
    transcript: "mayo",
    normalized: "mayo",
    confidence: 0.12,
  });
  const misses = getChoiceMisses();
  assert.equal(misses.length, 1);
  assert.equal(misses[0].transcript, "mayo");
  assert.equal(misses[0].fieldKey, "gender");
}

// Guided: first-ask buttons when active field has <=4 options; undo re-asks
{
  // Minimal browser stubs for form-fill side effects
  (globalThis as any).window = {
    dispatchEvent() {},
    setTimeout,
    localStorage: { getItem: () => null },
  };

  const session = createGuidedEmployeeSession();
  const genderIdx = EMPLOYEE_GUIDED_FIELDS.findIndex((f) => f.key === "gender");
  assert.ok(genderIdx >= 0);
  session.index = genderIdx;
  // Pretend prior required fields are filled so gender is active
  session.filled.employeeId = "E1";
  session.filled.name = "Ada";
  session.filled.email = "ada@example.com";
  session.filled.phone = "91234567";

  const firstAskBtns = quickRepliesForCurrentAsk(session);
  assert.ok(firstAskBtns);
  assert.equal(firstAskBtns!.length, 2, "gender shows buttons at first ask");
  assert.deepEqual(firstAskBtns!.map((b) => b.label), ["Male", "Female"]);
  assert.equal(guidedSilenceMs(session), SILENCE_MS_CHOICE);

  // Name field uses free-text silence (aliases must not apply off-field)
  session.index = EMPLOYEE_GUIDED_FIELDS.findIndex((f) => f.key === "name");
  assert.equal(guidedSilenceMs(session), SILENCE_MS_FREE_TEXT);
  assert.equal(quickRepliesForCurrentAsk(session), undefined);

  // Accept gender then undo → clear, re-ask same question, buttons again
  session.index = genderIdx;
  session.filled.gender = "Male";
  session.editHistory = [{
    field: "gender",
    label: "Gender",
    previousValue: "",
    newValue: "Male",
    at: Date.now(),
  }];
  const undone = await undoGuidedChoice(session, {
    field: "gender",
    label: "Gender",
    displayValue: "Male",
    previousValue: "",
  });
  assert.match(undone.nextAsk, /gender/i);
  assert.equal(session.filled.gender, undefined);
  assert.ok(undone.quickReplies);
  assert.equal(undone.quickReplies!.length, 2);
  assert.equal(guidedSilenceMs(session), SILENCE_MS_CHOICE);
}

console.log("ai-agent-choice-resolve.test.ts: ALL PASS");
