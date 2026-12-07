/**
 * Create Employee conversational acceptance matrix.
 * Tests intent classification + guided session state transitions without DOM.
 *
 * Run: node --import tsx artifacts/po-app/src/lib/__tests__/ai-agent-guided-employee-acceptance.test.ts
 */
import assert from "node:assert/strict";
import { classifyFormUtterance, type FormIntentContext } from "../ai-agent-form-intent.ts";

type Field = { key: string; label: string; required?: boolean; ask: string };

const FIELDS: Field[] = [
  { key: "employeeId", label: "Employee ID", required: true, ask: "What's the employee ID?" },
  { key: "name", label: "Name", required: true, ask: "What's the employee's full name?" },
  { key: "email", label: "Email", required: true, ask: "What's their email address?" },
  { key: "phone", label: "Phone", required: true, ask: "What's their phone number?" },
];

type Session = {
  index: number;
  filled: Record<string, unknown>;
  editHistory: Array<{ field: string; label: string; previousValue: unknown; newValue: unknown }>;
  lastFilledKey: string | null;
  lastQuestion: string | null;
  awaitingSave: boolean;
  cancelled: boolean;
  yielded: boolean;
  navigatedBack: boolean;
};

function ctx(session: Session): FormIntentContext {
  const active = FIELDS[session.index] || null;
  const last = session.lastFilledKey
    ? FIELDS.find((f) => f.key === session.lastFilledKey) || null
    : null;
  return {
    previousQuestion: session.lastQuestion,
    currentExpectedField: active ? { key: active.key, label: active.label } : null,
    lastFilledField: last ? { key: last.key, label: last.label } : null,
    fields: FIELDS.map((f) => ({ key: f.key, label: f.label })),
    hasPendingChanges: session.editHistory.length > 0,
  };
}

function nextMissing(session: Session): Field | null {
  for (let i = 0; i < FIELDS.length; i++) {
    const f = FIELDS[i];
    if (f.required && !String(session.filled[f.key] || "").trim()) {
      session.index = i;
      return f;
    }
  }
  return null;
}

/** Mirrors applyGuidedEmployeeAnswer intent routing (no DOM). */
function apply(session: Session, utterance: string): { ok: boolean; nextAsk: string; intent: string; field?: string; value?: string } {
  const intent = classifyFormUtterance(utterance, ctx(session));
  const active = FIELDS[session.index] || null;

  if (intent.intent === "CLARIFY_PREVIOUS_STATEMENT" || intent.awaitContinuation) {
    const ask = intent.clarifyAsk || "Okay — what did you mean?";
    session.lastQuestion = ask;
    return { ok: true, nextAsk: ask, intent: intent.intent };
  }
  if (intent.intent === "UNKNOWN_OR_AMBIGUOUS" && intent.clarifyAsk) {
    session.lastQuestion = intent.clarifyAsk;
    return { ok: true, nextAsk: intent.clarifyAsk, intent: intent.intent };
  }
  if (intent.intent === "UNDO_CHANGE") {
    const last = session.editHistory.pop();
    if (!last) {
      const ask = active ? `There's nothing to undo yet. ${active.ask}` : "There's nothing to undo yet.";
      session.lastQuestion = ask;
      return { ok: true, nextAsk: ask, intent: intent.intent };
    }
    session.filled[last.field] = last.previousValue ?? "";
    const next = nextMissing(session) || active;
    const ask = next ? `Undid ${last.label}. ${next.ask}` : `Undid ${last.label}.`;
    session.lastQuestion = ask;
    return { ok: true, nextAsk: ask, intent: intent.intent, field: last.field, value: String(last.previousValue ?? "") };
  }
  if (intent.intent === "CANCEL_OPERATION" || intent.intent === "CLOSE_FORM") {
    session.cancelled = true;
    return { ok: true, nextAsk: "CANCEL_FORM", intent: intent.intent };
  }
  if (intent.intent === "NAVIGATE_BACK") {
    session.navigatedBack = true;
    return { ok: true, nextAsk: "NAVIGATE_BACK", intent: intent.intent };
  }
  if (intent.intent === "OPEN_MODULE" || intent.intent === "CHANGE_TOPIC") {
    session.yielded = true;
    return { ok: true, nextAsk: "YIELD_TO_ORCHESTRATOR", intent: intent.intent };
  }
  if (intent.intent === "ASK_QUESTION") {
    const about = intent.targetFieldKey || active?.key;
    const field = about ? FIELDS.find((f) => f.key === about) : active;
    const ask = field
      ? `${field.label} is ${field.required ? "required" : "optional"} on this employee form. ${field.ask}`
      : "Ask me to change a field or continue.";
    session.lastQuestion = ask;
    return { ok: true, nextAsk: ask, intent: intent.intent, field: field?.key };
  }
  if (intent.intent === "CONFIRM_ACTION" && !session.awaitingSave) {
    const ask = active ? `Alright — ${active.ask}` : "Alright — what should we do next?";
    session.lastQuestion = ask;
    return { ok: true, nextAsk: ask, intent: intent.intent };
  }
  if (intent.intent === "UPDATE_SPECIFIC_FIELD" || intent.intent === "CORRECT_PREVIOUS_ANSWER") {
    const key = intent.targetFieldKey || session.lastFilledKey || active?.key;
    const target = key ? FIELDS.find((f) => f.key === key) : null;
    if (!target) {
      return { ok: true, nextAsk: intent.clarifyAsk || "Which field?", intent: intent.intent };
    }
    if (!intent.valueText) {
      session.index = FIELDS.findIndex((f) => f.key === target.key);
      session.lastQuestion = target.ask;
      return { ok: true, nextAsk: target.ask, intent: intent.intent, field: target.key };
    }
    // Field-level validation only for the field being changed
    if (target.key === "email" && !/@|at\s+\w+|dot/i.test(intent.valueText)) {
      session.lastQuestion = "That doesn't look like an email.";
      return { ok: false, nextAsk: session.lastQuestion, intent: intent.intent, field: target.key };
    }
    const prev = session.filled[target.key];
    session.editHistory.push({ field: target.key, label: target.label, previousValue: prev, newValue: intent.valueText });
    session.filled[target.key] = intent.valueText;
    session.lastFilledKey = target.key;
    const next = nextMissing(session);
    const confirm = `${target.label}: ${intent.valueText}. Got it.`;
    if (!next) {
      session.awaitingSave = true;
      const ask = `${confirm} All required fields are filled. Do you want me to save?`;
      session.lastQuestion = ask;
      return { ok: true, nextAsk: ask, intent: intent.intent, field: target.key, value: intent.valueText };
    }
    const ask = `${confirm} ${next.ask}`;
    session.lastQuestion = ask;
    return { ok: true, nextAsk: ask, intent: intent.intent, field: target.key, value: intent.valueText };
  }
  if (intent.intent === "SAVE_FORM") {
    const missing = FIELDS.filter((f) => f.required && !String(session.filled[f.key] || "").trim());
    if (missing.length) {
      session.index = FIELDS.findIndex((f) => f.key === missing[0].key);
      const ask = `Still need ${missing.map((m) => m.label).join(", ")}. ${missing[0].ask}`;
      session.lastQuestion = ask;
      return { ok: false, nextAsk: ask, intent: intent.intent };
    }
    session.awaitingSave = true;
    return { ok: true, nextAsk: "Saving.", intent: intent.intent };
  }

  // ANSWER_CURRENT_FIELD — only then fill active
  if (intent.intent !== "ANSWER_CURRENT_FIELD" && intent.intent !== "UNKNOWN_OR_AMBIGUOUS") {
    const ask = intent.clarifyAsk || active?.ask || "What next?";
    session.lastQuestion = ask;
    return { ok: true, nextAsk: ask, intent: intent.intent };
  }
  if (!active) {
    session.awaitingSave = true;
    return { ok: true, nextAsk: "Ready to save?", intent: intent.intent };
  }
  const value = intent.valueText || utterance;
  if (active.key === "email" && !/@|at\s+\w+|dot/i.test(value)) {
    // Must NOT fire when intent was meta — already guarded above
    session.lastQuestion = "That doesn't look like a valid email. What's their email address?";
    return { ok: false, nextAsk: session.lastQuestion, intent: intent.intent, field: active.key };
  }
  const prev = session.filled[active.key];
  session.editHistory.push({ field: active.key, label: active.label, previousValue: prev, newValue: value });
  session.filled[active.key] = value;
  session.lastFilledKey = active.key;
  const next = nextMissing(session);
  const confirm = `${active.label}: ${value}. Got it.`;
  if (!next) {
    session.awaitingSave = true;
    const ask = `${confirm} Shall I save?`;
    session.lastQuestion = ask;
    return { ok: true, nextAsk: ask, intent: intent.intent, field: active.key, value };
  }
  const ask = `${confirm} ${next.ask}`;
  session.lastQuestion = ask;
  return { ok: true, nextAsk: ask, intent: intent.intent, field: active.key, value };
}

function fresh(): Session {
  return {
    index: 0,
    filled: {},
    editHistory: [],
    lastFilledKey: null,
    lastQuestion: FIELDS[0].ask,
    awaitingSave: false,
    cancelled: false,
    yielded: false,
    navigatedBack: false,
  };
}

const results: Array<{ id: number; name: string; status: "PASS" | "FAIL"; detail?: string }> = [];

function case_(id: number, name: string, fn: () => void) {
  try {
    fn();
    results.push({ id, name, status: "PASS" });
  } catch (e: any) {
    results.push({ id, name, status: "FAIL", detail: e?.message || String(e) });
  }
}

// ── Screenshot regression: name asked → undo / i mean / rename loop ─────────
case_(1, "Undo while employee name requested", () => {
  const s = fresh();
  s.index = 1; // name
  s.filled.employeeId = "E001";
  s.lastFilledKey = "employeeId";
  s.lastQuestion = FIELDS[1].ask;
  const r = apply(s, "Undo");
  assert.equal(r.intent, "UNDO_CHANGE");
  assert.ok(!/valid email/i.test(r.nextAsk));
  assert.ok(/undo|Name|employee/i.test(r.nextAsk));
  // Must NOT treat Undo as the name value
  assert.notEqual(s.filled.name, "Undo");
  assert.notEqual(s.filled.name, "undo");
});

case_(2, "I mean… incomplete clarifier (no email validation)", () => {
  const s = fresh();
  s.index = 2;
  s.filled = { employeeId: "E001", name: "Praveen" };
  s.lastFilledKey = "name";
  s.lastQuestion = FIELDS[2].ask;
  const r = apply(s, "i mean");
  assert.equal(r.intent, "CLARIFY_PREVIOUS_STATEMENT");
  assert.match(r.nextAsk, /mean|listening|Go ahead/i);
  assert.ok(!/valid email|doesn't look like/i.test(r.nextAsk));
  assert.equal(s.filled.email, undefined);
});

case_(3, "Change employee name while email pending", () => {
  const s = fresh();
  s.index = 2;
  s.filled = { employeeId: "E001", name: "Praveen" };
  s.lastFilledKey = "name";
  const r = apply(s, "Change the employee name to Rahul");
  assert.equal(r.intent, "UPDATE_SPECIFIC_FIELD");
  assert.equal(r.field, "name");
  assert.equal(s.filled.name, "Rahul");
  assert.match(r.nextAsk, /email/i);
  assert.ok(!/valid email/i.test(r.nextAsk));
});

case_(4, "Rename employee ID while email pending", () => {
  const s = fresh();
  s.index = 2;
  s.filled = { employeeId: "E001", name: "Praveen" };
  const r = apply(s, "Rename the employee ID to 1");
  assert.equal(r.intent, "UPDATE_SPECIFIC_FIELD");
  assert.equal(r.field, "employeeId");
  assert.equal(s.filled.employeeId, "1");
  assert.ok(!/valid email/i.test(r.nextAsk));
});

case_(5, "Correct email address", () => {
  const s = fresh();
  s.index = 2;
  s.filled = { employeeId: "E001", name: "Rahul", email: "old@x.com" };
  s.lastFilledKey = "email";
  // After filling email, advance would move on — force email as last filled for correction
  const r = apply(s, "No, I said rahul at gmail dot com");
  assert.equal(r.intent, "CORRECT_PREVIOUS_ANSWER");
  assert.equal(r.field, "email");
  assert.match(String(s.filled.email), /rahul|gmail/i);
});

case_(6, "Change phone while email pending", () => {
  const s = fresh();
  s.index = 2;
  s.filled = { employeeId: "E001", name: "Rahul" };
  const r = apply(s, "Change the phone number to 9876543210");
  assert.equal(r.intent, "UPDATE_SPECIFIC_FIELD");
  assert.equal(r.field, "phone");
  assert.equal(s.filled.phone, "9876543210");
  assert.ok(!s.filled.email);
  assert.match(r.nextAsk, /email/i);
});

case_(7, "Ask to explain a field", () => {
  const s = fresh();
  s.index = 2;
  s.filled = { employeeId: "E001", name: "Rahul" };
  const r = apply(s, "What is the email field for?");
  assert.equal(r.intent, "ASK_QUESTION");
  assert.ok(!/valid email/i.test(r.nextAsk));
  assert.match(r.nextAsk, /email|required|optional/i);
});

case_(8, "Navigate back", () => {
  const s = fresh();
  s.index = 2;
  const r = apply(s, "go back");
  assert.equal(r.intent, "NAVIGATE_BACK");
  assert.equal(r.nextAsk, "NAVIGATE_BACK");
  assert.equal(s.navigatedBack, true);
});

case_(9, "Cancel the form", () => {
  const s = fresh();
  const r = apply(s, "cancel");
  assert.equal(r.intent, "CANCEL_OPERATION");
  assert.equal(r.nextAsk, "CANCEL_FORM");
  assert.equal(s.cancelled, true);
});

case_(10, "Resume incomplete form (continue answering after clarify)", () => {
  const s = fresh();
  s.index = 2;
  s.filled = { employeeId: "E001", name: "Rahul" };
  apply(s, "i mean");
  const r = apply(s, "rahul at company dot com");
  assert.equal(r.intent, "ANSWER_CURRENT_FIELD");
  assert.equal(r.field, "email");
  assert.match(String(s.filled.email), /rahul|company/i);
});

case_(11, "Save with missing required fields", () => {
  const s = fresh();
  s.filled = { employeeId: "E001", name: "Rahul" };
  s.index = 2;
  const r = apply(s, "Save it");
  assert.equal(r.intent, "SAVE_FORM");
  assert.equal(r.ok, false);
  assert.match(r.nextAsk, /Email|Phone|Still need/i);
});

case_(12, "Multiple field values in one sentence (named update)", () => {
  const s = fresh();
  s.index = 1;
  s.filled = { employeeId: "E001" };
  // Classifier path: named assignment for email while on name — should update email not name
  const r = apply(s, "email john at acme.com");
  assert.equal(r.intent, "UPDATE_SPECIFIC_FIELD");
  assert.equal(r.field, "email");
  assert.match(String(s.filled.email), /john|acme/i);
  assert.notEqual(s.filled.name, "email john at acme.com");
});

case_(13, "Change previously supplied field", () => {
  const s = fresh();
  s.index = 3;
  s.filled = { employeeId: "E001", name: "Rahul", email: "r@x.com" };
  s.lastFilledKey = "email";
  const r = apply(s, "Change the name to Rohan");
  assert.equal(r.field, "name");
  assert.equal(s.filled.name, "Rohan");
  assert.equal(s.filled.email, "r@x.com");
});

case_(14, "Bare rename is not an email answer (interrupt meta)", () => {
  const s = fresh();
  s.index = 2;
  s.filled = { employeeId: "E001", name: "Praveen" };
  const r = apply(s, "rename");
  assert.notEqual(r.intent, "ANSWER_CURRENT_FIELD");
  assert.ok(!/valid email/i.test(r.nextAsk));
  assert.equal(s.filled.email, undefined);
});

case_(15, "Change topic yields to orchestrator", () => {
  const s = fresh();
  s.index = 2;
  const r = apply(s, "Forget this employee and open the invoice module instead");
  assert.ok(r.intent === "CHANGE_TOPIC" || r.intent === "OPEN_MODULE" || r.nextAsk === "YIELD_TO_ORCHESTRATOR");
  // If classifier missed CHANGE_TOPIC due to phrasing, still must not fill email
  assert.notEqual(s.filled.email, "Forget this employee and open the invoice module instead");
});

// Screenshot full sequence
case_(16, "Screenshot sequence: undo → i mean → rename ID → rename", () => {
  const s = fresh();
  s.index = 1;
  s.filled = { employeeId: "EMP-1" };
  s.lastFilledKey = "employeeId";

  let r = apply(s, "undo");
  assert.equal(r.intent, "UNDO_CHANGE");
  assert.notEqual(s.filled.name, "undo");

  s.index = 2;
  s.filled = { employeeId: "EMP-1", name: "Praveen" };
  r = apply(s, "i mean");
  assert.equal(r.intent, "CLARIFY_PREVIOUS_STATEMENT");
  assert.ok(!/valid email/i.test(r.nextAsk));

  r = apply(s, "Rename the employee ID to 1");
  assert.equal(r.intent, "UPDATE_SPECIFIC_FIELD");
  assert.equal(s.filled.employeeId, "1");
  assert.ok(!/valid email/i.test(r.nextAsk));

  r = apply(s, "rename");
  assert.notEqual(r.intent, "ANSWER_CURRENT_FIELD");
  assert.ok(!/valid email/i.test(r.nextAsk));
});

case_(17, "Echoed email error + rename email id to 1 (user command wins)", () => {
  const s = fresh();
  s.index = 2;
  s.filled = { employeeId: "EMP-1", name: "Praveen" };
  s.lastQuestion = "That email isn't valid. Say it again, like name at gmail dot com.";
  const r = apply(s, "e mail isn t valid can you rename the e mail id to 1");
  assert.equal(r.intent, "UPDATE_SPECIFIC_FIELD");
  assert.equal(r.field, "employeeId");
  assert.equal(s.filled.employeeId, "1");
  assert.ok(!/isn't valid|valid email/i.test(r.nextAsk));
});

case_(18, "Bare ok while asking name is not a name value", () => {
  const s = fresh();
  s.index = 1;
  s.filled = { employeeId: "130" };
  s.lastQuestion = FIELDS[1].ask;
  const r = apply(s, "ok");
  assert.equal(r.intent, "CONFIRM_ACTION");
  assert.notEqual(s.filled.name, "ok");
  assert.ok(/listening|name|go ahead|Alright/i.test(r.nextAsk));
});

const passed = results.filter((r) => r.status === "PASS").length;
const failed = results.filter((r) => r.status === "FAIL");
console.log("\n=== Create Employee conversational acceptance ===");
for (const r of results) {
  console.log(`${r.status.padEnd(4)} ${String(r.id).padStart(2)}. ${r.name}${r.detail ? " — " + r.detail : ""}`);
}
console.log(`\nSummary: ${passed}/${results.length} PASS, ${failed.length} FAIL`);
if (failed.length) {
  process.exitCode = 1;
}
