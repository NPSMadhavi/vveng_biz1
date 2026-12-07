import { queueVedaFormFill } from "@/hooks/useAiAgentFormFill";
import { getActiveVedaForm, focusVedaFieldInDom, type VedaFormFieldMeta } from "@/hooks/useAiAgentForm";
import { sanitizeGuidedAnswer } from "@/lib/ai-agent-optimistic-fill";
import {
  normalizeDateSpeech,
  normalizeEmailSpeech,
  normalizeIdSpeech,
  normalizeNameSpeech,
  normalizeNumberSpeech,
  normalizeSgPhoneSpeech,
} from "@/lib/ai-agent-normalizers";
import { classifyFormUtterance, type FormFieldRef } from "@/lib/ai-agent-form-intent";
import { spokenFieldConfirm, spokenGuidedTurn, softenAsk } from "@/lib/ai-agent-speak-style";
import { revealButton, scrollVedaPage } from "@/lib/ai-agent-page-scroll";
import { composeEmailFromName } from "@/lib/ai-agent-form-compose";
import {
  buildChoiceMissAsk,
  CHOICE_OTHER_LABEL,
  CHOICE_OTHER_VALUE,
  installVedaChoiceDebug,
  isClosedChoiceField,
  quickRepliesForFirstAsk,
  recordUnresolvedChoiceMiss,
  resolveChoice,
  SILENCE_MS_CHOICE,
  silenceMsForGuidedField,
  type ChoiceOption,
} from "@/lib/ai-agent-choice-resolve";

installVedaChoiceDebug();

export type GuidedEmployeeField = {
  key: string;
  label: string;
  ask: string;
  type: VedaFormFieldMeta["type"];
  required?: boolean;
  optional?: boolean;
  options?: { value: string; label: string }[];
  when?: (filled: Record<string, unknown>) => boolean;
};

export const EMPLOYEE_GUIDED_FIELDS: GuidedEmployeeField[] = [
  { key: "employeeId", label: "Employee ID", ask: "What employee ID should we use?", type: "text", required: true },
  { key: "name", label: "Name", ask: "What's their full name?", type: "text", required: true },
  { key: "email", label: "Email", ask: "What's their email?", type: "email", required: true },
  { key: "phone", label: "Phone", ask: "What's their Singapore phone number? Eight digits is fine.", type: "phone", required: true },
  {
    key: "gender",
    label: "Gender",
    ask: "And their gender — male or female?",
    type: "select",
    required: true,
    options: [
      { value: "Male", label: "Male" },
      { value: "Female", label: "Female" },
    ],
  },
  { key: "dateOfBirth", label: "Date of Birth", ask: "Do you have their date of birth, or should we skip that?", type: "date", optional: true },
  { key: "joinDate", label: "Joining Date", ask: "When do they join?", type: "date", required: true },
  { key: "department", label: "Department", ask: "Which department are they in?", type: "text", required: true },
  { key: "designation", label: "Designation", ask: "What's their designation or job title?", type: "text", required: true },
  {
    key: "employmentType",
    label: "Employment Type",
    ask: "Employment type — full time, part time, or hourly?",
    type: "select",
    optional: true,
    options: [
      { value: "full_time", label: "Full Time" },
      { value: "part_time", label: "Part Time" },
      { value: "hourly", label: "Hourly" },
    ],
  },
  {
    key: "workType",
    label: "Salary Type",
    ask: "Is pay monthly or hourly?",
    type: "select",
    optional: true,
    options: [
      { value: "monthly", label: "Monthly" },
      { value: "hourly", label: "Hourly" },
    ],
  },
  {
    key: "visaType",
    label: "Visa / Pass",
    ask: "Which pass — Work Permit, S Pass, or Employment Pass?",
    type: "select",
    optional: true,
    when: (filled) => filled.nationality === "Foreigner",
    options: [
      { value: "Work Permit", label: "Work Permit" },
      { value: "S Pass", label: "S Pass" },
      { value: "Employment Pass", label: "Employment Pass" },
    ],
  },
  {
    key: "perHourCharge",
    label: "Per Hour Charge",
    ask: "What's the hourly rate?",
    type: "number",
    required: true,
    when: (filled) => filled.workType === "hourly",
  },
  {
    key: "salary",
    label: "Monthly Salary",
    ask: "What's the monthly salary?",
    type: "number",
    required: true,
    when: (filled) => filled.workType !== "hourly",
  },
  {
    key: "nationality",
    label: "Nationality",
    ask: "Nationality — Singaporean, PR, or foreigner?",
    type: "select",
    required: true,
    options: [
      { value: "Singapore", label: "Singaporean" },
      { value: "PR", label: "PR" },
      { value: "Foreigner", label: "Foreigner" },
    ],
  },
  {
    key: "prStatus",
    label: "PR Status",
    ask: "How long have they been a PR — one, two, or three years and above?",
    type: "select",
    required: true,
    when: (filled) => filled.nationality === "PR",
    options: [
      { value: "1 Year", label: "1 Year" },
      { value: "2 Years", label: "2 Years" },
      { value: "3 Years and Above", label: "3 Years and Above" },
    ],
  },
  { key: "address", label: "Address", ask: "And their address?", type: "textarea", required: true },
];

export type GuidedUndoChip = {
  field: string;
  label: string;
  displayValue: string;
  previousValue: unknown;
};

export type GuidedFieldEdit = {
  field: string;
  label: string;
  previousValue: unknown;
  newValue: unknown;
  at: number;
};

export type GuidedQuickReply = ChoiceOption & { field?: string };

export type GuidedEmployeeSession = {
  index: number;
  filled: Record<string, unknown>;
  awaitingSave: boolean;
  pendingConfirmId?: string | null;
  /** Soft choice confirmation (Did you mean X?) */
  pendingChoiceConfirm?: { fieldKey: string; option: ChoiceOption } | null;
  /** Consecutive misses on the active closed-choice field. */
  choiceMissCount?: number;
  spellingField?: string | null;
  spellingBuffer?: string;
  skippedKeys: Set<string>;
  /** Field-level undo stack for conversational corrections. */
  editHistory: GuidedFieldEdit[];
  lastFilledKey?: string | null;
  lastQuestion?: string | null;
  /** Said once before the first question, e.g. "Employee ID is EMP1." (auto-generated by the form). */
  introNote?: string | null;
};

const RISKY_FIELDS = new Set(["employeeId", "salary", "perHourCharge", "dateOfBirth", "email"]);

function logFormDebug(payload: Record<string, unknown>) {
  try {
    if ((typeof window !== "undefined" && (window as any).__VEDA_DEBUG__) || localStorage.getItem("vedaDebug") === "1") {
      console.info("[VEDA-FORM-DEBUG]", payload);
    }
  } catch {}
}

function getFieldList(): GuidedEmployeeField[] {
  const reg = getActiveVedaForm();
  if (reg && reg.formId === "employee-form" && reg.fields.length > 0) {
    return reg.fields.map((f) => ({
      key: f.name,
      label: f.label,
      ask: f.ask || `What's the ${f.label.toLowerCase()}?`,
      type: f.type,
      required: f.required,
      optional: !f.required,
      options: f.options,
      when: f.when,
    }));
  }
  return EMPLOYEE_GUIDED_FIELDS;
}

function getMergedValues(session: GuidedEmployeeSession): Record<string, unknown> {
  const reg = getActiveVedaForm();
  if (reg && reg.formId === "employee-form") {
    return { ...session.filled, ...reg.getValues() };
  }
  return session.filled;
}

function isFieldFilled(val: unknown): boolean {
  if (val instanceof Date) return !Number.isNaN(val.getTime());
  if (typeof val === "number") return Number.isFinite(val);
  if (typeof val === "string") return val.trim().length > 0;
  return val != null;
}

function formatReadbackValue(val: unknown): string {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const dd = String(val.getDate()).padStart(2, "0");
    const mm = String(val.getMonth() + 1).padStart(2, "0");
    return `${dd}/${mm}/${val.getFullYear()}`;
  }
  return String(val ?? "");
}

export function createGuidedEmployeeSession(): GuidedEmployeeSession {
  const now = new Date();
  const todayDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const defaults: Record<string, unknown> = {
    joinDate: todayDate,
    status: "active",
  };
  const reg = getActiveVedaForm();
  if (reg && reg.formId === "employee-form") {
    void reg.setValue("joinDate", todayDate);
    void reg.setValue("status", "active");
  } else {
    queueVedaFormFill(defaults);
  }
  return {
    index: 0,
    filled: { ...defaults },
    awaitingSave: false,
    pendingConfirmId: null,
    pendingChoiceConfirm: null,
    choiceMissCount: 0,
    spellingField: null,
    spellingBuffer: "",
    skippedKeys: new Set<string>(),
    editHistory: [],
    lastFilledKey: null,
    lastQuestion: null,
  };
}

/**
 * Wait briefly for the employee form to mount and fill its auto-generated Employee ID, then skip
 * asking for it (a human would just read it out). The user can still say "change employee id to …".
 */
export async function prepareGuidedEmployeeSession(session: GuidedEmployeeSession, maxWaitMs = 1500): Promise<void> {
  const until = Date.now() + maxWaitMs;
  for (;;) {
    const reg = getActiveVedaForm();
    const id = reg && reg.formId === "employee-form" ? String(reg.getValues()?.employeeId ?? "").trim() : "";
    if (id) {
      session.skippedKeys.add("employeeId");
      session.introNote = `Employee ID is ${id}.`;
      return;
    }
    if (Date.now() >= until) return;
    await new Promise((r) => setTimeout(r, 100));
  }
}

function rememberAsk(session: GuidedEmployeeSession, ask: string): string {
  session.lastQuestion = ask;
  return ask;
}

function choiceUndoChip(
  field: GuidedEmployeeField,
  displayValue: string,
  previousValue: unknown,
): GuidedUndoChip {
  return {
    field: field.key,
    label: field.label,
    displayValue,
    previousValue,
  };
}

function fieldQuickReplies(field: GuidedEmployeeField | null | undefined): GuidedQuickReply[] | undefined {
  if (!field || !isClosedChoiceField(field)) return undefined;
  const opts = quickRepliesForFirstAsk(field.options);
  if (!opts.length) return undefined;
  return opts.map((o) => ({ ...o, field: field.key }));
}

function saveQuickReplies(): GuidedQuickReply[] {
  return [
    { value: "yes", label: "Yes" },
    { value: "no", label: "No" },
  ];
}

/** Undo an accepted choice: clear field, re-ask same question, log. */
export async function undoGuidedChoice(
  session: GuidedEmployeeSession,
  chip: GuidedUndoChip,
): Promise<{ nextAsk: string; quickReplies?: GuidedQuickReply[] }> {
  const fields = getFieldList();
  const field = fields.find((f) => f.key === chip.field);
  if (!field) {
    return { nextAsk: currentEmployeeQuestion(session) };
  }
  // Clear the accepted value (do not leave a prior choice filled).
  await applyFieldValue(session, field, "");
  // Drop the clear's own history entry so stacks stay clean
  session.editHistory = (session.editHistory || []).slice(0, -1);
  // Also drop the original acceptance entry if it is still the newest for this field
  const hist = session.editHistory || [];
  if (hist.length && hist[hist.length - 1].field === field.key) {
    session.editHistory = hist.slice(0, -1);
  }
  delete session.filled[field.key];
  session.awaitingSave = false;
  const idx = fields.findIndex((f) => f.key === field.key);
  if (idx >= 0) session.index = idx;
  session.choiceMissCount = 0;
  session.pendingChoiceConfirm = null;
  focusVedaFieldInDom(field.key);
  logFormDebug({
    action: "choice_undo",
    field: field.key,
    clearedDisplay: chip.displayValue,
    previousValue: chip.previousValue ?? "",
  });
  const ask = softenAsk(field.ask);
  return {
    nextAsk: rememberAsk(session, ask),
    quickReplies: fieldQuickReplies(field),
  };
}

export function guidedSilenceMs(session: GuidedEmployeeSession | null): number {
  if (!session) return silenceMsForGuidedField(null);
  // Yes/no save confirm and soft choice confirm use the short timer.
  if (session.awaitingSave || session.pendingChoiceConfirm) return SILENCE_MS_CHOICE;
  return silenceMsForGuidedField(currentEmployeeField(session));
}

export function quickRepliesForCurrentAsk(session: GuidedEmployeeSession | null): GuidedQuickReply[] | undefined {
  if (!session) return undefined;
  if (session.awaitingSave) return saveQuickReplies();
  if (session.pendingChoiceConfirm) {
    const opt = session.pendingChoiceConfirm.option;
    return [
      { ...opt, field: session.pendingChoiceConfirm.fieldKey },
      { value: CHOICE_OTHER_VALUE, label: CHOICE_OTHER_LABEL, field: session.pendingChoiceConfirm.fieldKey },
    ];
  }
  return fieldQuickReplies(currentEmployeeField(session));
}

function fieldRefsFromList(fields: GuidedEmployeeField[]): FormFieldRef[] {
  return fields.map((f) => ({ key: f.key, label: f.label }));
}

function pushEditHistory(
  session: GuidedEmployeeSession,
  field: GuidedEmployeeField,
  previousValue: unknown,
  newValue: unknown,
) {
  session.editHistory = [
    ...(session.editHistory || []),
    { field: field.key, label: field.label, previousValue, newValue, at: Date.now() },
  ].slice(-40);
  session.lastFilledKey = field.key;
}

export function currentEmployeeField(session: GuidedEmployeeSession): GuidedEmployeeField | null {
  if (session.awaitingSave) return null;
  const fields = getFieldList();
  const vals = getMergedValues(session);
  while (session.index < fields.length) {
    const field = fields[session.index];
    if (field.when && !field.when(vals)) {
      session.index += 1;
      continue;
    }
    if (session.skippedKeys.has(field.key) || (field.key === "joinDate" && isFieldFilled(vals.joinDate))) {
      // Skip already-defaulted joinDate unless explicitly targeted
      session.index += 1;
      continue;
    }
    return field;
  }
  return null;
}

export function currentEmployeeQuestion(session: GuidedEmployeeSession): string {
  if (session.awaitingSave) return "That covers the required fields — shall I save?";
  const f = currentEmployeeField(session);
  if (f) {
    focusVedaFieldInDom(f.key);
    if (session.introNote) {
      const note = session.introNote;
      session.introNote = null;
      return `${note} ${f.ask}`;
    }
    return f.ask;
  }
  return "That covers the required fields — shall I save?";
}

function isSkipAnswer(answer: string): boolean {
  const a = answer.trim().replace(/[.!]+$/, "");
  return /^(skip|next|pass|later|n\/a|na)$/i.test(a)
    || /^(?:(?:no|ok(?:ay)?|just)[, ]+)?(?:keep|leave)\s+(?:it|that|this)(?:\s+(?:as\s+it\s+is|as\s+is|the\s+same|same|unchanged|like\s+that|blank|empty))?$/i.test(a)
    || /^(?:no\s+change|don'?t\s+change\s+(?:it|that)|skip\s+(?:it|this|that)|leave\s+it\s+blank)$/i.test(a);
}

function isKeepAsIsAnswer(answer: string): boolean {
  return /^(?:keep(?:\s+it)?(?:\s+as\s+(?:it\s+is|is))?|leave(?:\s+it)?(?:\s+as\s+(?:it\s+is|is))?|as\s+it\s+is|same(?:\s+one)?|keep\s+(?:the\s+)?(?:current|existing|default)(?:\s+\w+)?|use\s+(?:the\s+)?default|auto(?:\s*generate)?|default)[.!]?$/i.test(
    answer.trim(),
  );
}

export function isAffirmativeOrSave(text: string): boolean {
  const t = String(text || "").toLowerCase().replace(/[.!?]+$/g, "").trim();
  if (!t) return false;
  if (/^(yes|yeah|yep|yup|ok|okay|sure|save|submit|confirm|done|go ahead|proceed|do it)[.!]?$/i.test(t)) return true;
  if (/^(yes|sure|ok|okay)\s+(?:please|save|submit|confirm|do it|go ahead|proceed)$/i.test(t)) return true;
  if (/^(?:please\s+)?(?:save|submit|confirm)(?:\s+(?:it|this|now|as draft|employee|the form|form))?$/i.test(t)) return true;
  if (/\b(?:save|submit)\b/i.test(t)) return true;
  return false;
}

function findFieldBySpokenName(spoken: string, fields: GuidedEmployeeField[]): GuidedEmployeeField | undefined {
  const norm = spoken.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const aliases: Record<string, string> = {
    id: "employeeId",
    "employee id": "employeeId",
    "emp id": "employeeId",
    name: "name",
    "full name": "name",
    email: "email",
    "email address": "email",
    phone: "phone",
    mobile: "phone",
    "phone number": "phone",
    gender: "gender",
    dob: "dateOfBirth",
    "date of birth": "dateOfBirth",
    "birth date": "dateOfBirth",
    "joining date": "joinDate",
    "join date": "joinDate",
    department: "department",
    designation: "designation",
    "employment type": "employmentType",
    "salary type": "workType",
    "work type": "workType",
    "per hour charge": "perHourCharge",
    "hourly rate": "perHourCharge",
    salary: "salary",
    "monthly salary": "salary",
    "monthly pay": "salary",
    "basic salary": "salary",
    "basic pay": "salary",
    basic: "salary",
    "mobile number": "phone",
    "contact number": "phone",
    birthday: "dateOfBirth",
    nationality: "nationality",
    "pr status": "prStatus",
    address: "address",
  };
  if (aliases[norm]) {
    return fields.find((f) => f.key === aliases[norm]);
  }
  return fields.find(
    (f) => f.label.toLowerCase() === norm || f.key.toLowerCase() === norm || f.label.toLowerCase().includes(norm),
  );
}

function normalizeValueForField(
  field: GuidedEmployeeField,
  rawAnswer: string,
): {
  ok: boolean;
  value?: unknown;
  display?: string;
  reason?: string;
  extra?: Record<string, unknown>;
  noisyId?: boolean;
  needsConfirm?: boolean;
  confidence?: number;
  choiceCandidates?: Array<{ value: string; label: string; score: number; via: string }>;
  heard?: string;
} {
  const answer = rawAnswer.trim();
  if (!answer) return { ok: false, reason: field.ask };

  if (field.key === "employeeId") {
    const idRes = normalizeIdSpeech(answer);
    if (idRes.noisy) {
      return {
        ok: false,
        noisyId: true,
        value: idRes.value,
        reason: `Did you say '${idRes.value}'? Please spell it or say it again.`,
      };
    }
    return { ok: true, value: idRes.value, display: idRes.value };
  }

  if (field.key === "name") {
    const name = normalizeNameSpeech(answer);
    if (name.length < 2 || !/[a-zA-Z]{2,}/.test(name)) {
      return { ok: false, reason: "Please say the employee's full name." };
    }
    return { ok: true, value: name, display: name };
  }

  if (field.type === "email") {
    const res = normalizeEmailSpeech(answer);
    if (!res.valid || !res.value) {
      return { ok: false, reason: res.reason || "That email isn't valid. Say it again, like name at gmail dot com." };
    }
    return { ok: true, value: res.value, display: res.value };
  }

  if (field.type === "phone") {
    const res = normalizeSgPhoneSpeech(answer);
    if (!res.valid || !res.value) {
      return { ok: false, reason: res.reason };
    }
    return { ok: true, value: res.value, display: res.value };
  }

  if (field.type === "date") {
    const res = normalizeDateSpeech(answer, true);
    if (!res.value) {
      return { ok: false, reason: res.reason };
    }
    return { ok: true, value: res.value, display: res.display || formatReadbackValue(res.value) };
  }

  if (field.type === "number") {
    const res = normalizeNumberSpeech(answer);
    if (!res.valid || !res.value) {
      return { ok: false, reason: `Please say a valid number for ${field.label.toLowerCase()}.` };
    }
    const extra: Record<string, unknown> = {};
    if (field.key === "salary" && res.numeric !== null) {
      extra.annualSalary = (res.numeric * 12).toFixed(2);
    }
    return { ok: true, value: res.value, display: res.value, extra };
  }

  if ((field.type === "select" || field.type === "radio" || field.type === "checkbox") && field.options) {
    const resolved = resolveChoice(answer, field.options);
    logFormDebug({
      transcript: rawAnswer,
      normalized: resolved.normalized,
      candidates: resolved.candidates.map((c) => ({
        label: c.option.label,
        value: c.option.value,
        score: Number(c.score.toFixed(3)),
        via: c.via,
      })),
      chosen: resolved.option?.label || null,
      confidence: Number(resolved.confidence.toFixed(3)),
      field: field.key,
    });
    if (resolved.option && resolved.confidence >= 0.8) {
      return {
        ok: true,
        value: resolved.option.value,
        display: resolved.option.label,
        confidence: resolved.confidence,
        choiceCandidates: resolved.candidates.map((c) => ({
          value: c.option.value,
          label: c.option.label,
          score: c.score,
          via: c.via,
        })),
        heard: rawAnswer,
      };
    }
    if (resolved.option && resolved.confidence >= 0.5) {
      return {
        ok: false,
        needsConfirm: true,
        value: resolved.option.value,
        display: resolved.option.label,
        confidence: resolved.confidence,
        heard: rawAnswer,
        choiceCandidates: resolved.candidates.map((c) => ({
          value: c.option.value,
          label: c.option.label,
          score: c.score,
          via: c.via,
        })),
        reason: `Did you mean ${resolved.option.label}?`,
      };
    }
    return {
      ok: false,
      heard: rawAnswer,
      confidence: resolved.confidence,
      choiceCandidates: resolved.candidates.map((c) => ({
        value: c.option.value,
        label: c.option.label,
        score: c.score,
        via: c.via,
      })),
      reason: `Please choose one of: ${field.options.map((o) => o.label).join(", ")}.`,
    };
  }

  return { ok: true, value: answer, display: answer };
}

async function applyFieldValue(
  session: GuidedEmployeeSession,
  field: GuidedEmployeeField,
  value: unknown,
  extra?: Record<string, unknown>,
): Promise<{ ok: boolean; error?: string; previousValue: unknown }> {
  const reg = getActiveVedaForm();
  const prevVals = getMergedValues(session);
  const previousValue = prevVals[field.key];

  if (reg && reg.formId === "employee-form") {
    const res = await reg.setValue(field.key, value);
    if (extra) {
      for (const [k, v] of Object.entries(extra)) {
        await reg.setValue(k, v);
      }
    }
    Object.assign(session.filled, { [field.key]: value, ...(extra || {}) });
    if (res.ok) pushEditHistory(session, field, previousValue, value);
    return { ok: res.ok, error: res.error, previousValue };
  }

  const patch: Record<string, unknown> = { [field.key]: value, ...(extra || {}) };
  queueVedaFormFill(patch);
  Object.assign(session.filled, patch);
  pushEditHistory(session, field, previousValue, value);
  return { ok: true, previousValue };
}

function getMissingRequiredFields(session: GuidedEmployeeSession): GuidedEmployeeField[] {
  const fields = getFieldList();
  const vals = getMergedValues(session);
  return fields.filter((f) => {
    if (!f.required) return false;
    if (f.when && !f.when(vals)) return false;
    return !isFieldFilled(vals[f.key]);
  });
}

function advanceToNextMissing(session: GuidedEmployeeSession): GuidedEmployeeField | null {
  const fields = getFieldList();
  const vals = getMergedValues(session);
  for (let i = 0; i < fields.length; i += 1) {
    const f = fields[i];
    if (f.when && !f.when(vals)) continue;
    if (session.skippedKeys.has(f.key)) continue;
    if (f.required && !isFieldFilled(vals[f.key])) {
      session.index = i;
      focusVedaFieldInDom(f.key);
      return f;
    }
  }
  return null;
}

function parseMultiFieldUtterance(
  raw: string,
  fields: GuidedEmployeeField[],
): { field: GuidedEmployeeField; valueText: string }[] {
  const segments = raw
    .split(/[,;]+|\band\s+(?=(?:employee\s*id|name|email|phone|gender|date\s+of\s+birth|dob|joining\s+date|department|designation|basic|salary|nationality|address)\b)/i)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length <= 1) {
    // Also support single named utterance like "email praveen at gmail dot com" or "gender male"
    const singleMatch = raw.trim().match(
      /^(employee\s*id|emp\s*id|name|full\s*name|email(?:\s*address)?|phone(?:\s*number)?|mobile(?:\s+number)?|contact\s+number|gender|date\s+of\s+birth|dob|birthday|joining\s+date|join\s+date|department|designation|employment\s+type|salary\s+type|per\s+hour\s+charge|basic\s+(?:salary|pay)|monthly\s+(?:salary|pay)|basic|salary|nationality|pr\s+status|address)\s+(?:is\s+|to\s+)?(.+)$/i,
    );
    if (singleMatch) {
      const f = findFieldBySpokenName(singleMatch[1], fields);
      if (f) return [{ field: f, valueText: singleMatch[2].trim() }];
    }
    return [];
  }

  const hits: { field: GuidedEmployeeField; valueText: string }[] = [];
  for (const seg of segments) {
    const m = seg.match(
      /^(employee\s*id|emp\s*id|name|full\s*name|email(?:\s*address)?|phone(?:\s*number)?|mobile(?:\s+number)?|contact\s+number|gender|date\s+of\s+birth|dob|birthday|joining\s+date|join\s+date|department|designation|employment\s+type|salary\s+type|per\s+hour\s+charge|basic\s+(?:salary|pay)|monthly\s+(?:salary|pay)|basic|salary|nationality|pr\s+status|address)\s+(?:is\s+|to\s+)?(.+)$/i,
    );
    if (!m) continue;
    const f = findFieldBySpokenName(m[1], fields);
    if (f) hits.push({ field: f, valueText: m[2].trim() });
  }
  return hits;
}

/**
 * Validate the active employee form before completing a save command/confirmation.
 */
async function tryCompleteGuidedEmployeeSave(
  session: GuidedEmployeeSession,
): Promise<{ ok: boolean; nextAsk: string; done?: boolean }> {
  const fields = getFieldList();
  const reg = getActiveVedaForm();
  if (reg && reg.formId === "employee-form") {
    const valid = await reg.trigger();
    if (!valid) {
      const errs = reg.getErrors();
      const firstKey = Object.keys(errs)[0];
      const firstMsg = firstKey ? errs[firstKey] : "Some required fields need attention.";
      if (firstKey) {
        const idx = fields.findIndex((f) => f.key === firstKey);
        if (idx >= 0) session.index = idx;
        focusVedaFieldInDom(firstKey);
      }
      session.awaitingSave = false;
      return { ok: false, nextAsk: `I can't save just yet — ${firstMsg}` };
    }
  }
  return { ok: true, nextAsk: "Alright, saving the employee now.", done: true };
}

/**
 * Apply the user's spoken answer to the guided employee form.
 * Runs normalizers, calls react-hook-form setValue + trigger, handles commands & confirmations.
 */
export async function applyGuidedEmployeeAnswer(
  session: GuidedEmployeeSession,
  rawAnswer: string,
  opts?: { confidence?: number; fromQuickReply?: boolean },
): Promise<{
  ok: boolean;
  nextAsk: string;
  filled?: Record<string, unknown>;
  done?: boolean;
  undoChip?: GuidedUndoChip;
  quickReplies?: GuidedQuickReply[];
}> {
  let answer = sanitizeGuidedAnswer(rawAnswer);
  if (!answer) return { ok: false, nextAsk: currentEmployeeQuestion(session) };

  const fields = getFieldList();
  const activeField = currentEmployeeField(session);

  // "Take my full name and add 688@gmail.com for my mail" → build the email from the name.
  if (!opts?.fromQuickReply && (activeField?.key === "email" || /\b(?:e-?mail|mail)\b/i.test(answer))) {
    const composed = composeEmailFromName(answer, getMergedValues(session));
    if (composed && !composed.ok) {
      return { ok: false, nextAsk: rememberAsk(session, "I need the employee's name first. What's their full name?") };
    }
    if (composed && composed.ok) {
      // Hand it to the normal update path (validation, confirm, next question).
      answer = `email is ${composed.value}`;
    }
  }
  if (!session.editHistory) session.editHistory = [];
  if (session.choiceMissCount == null) session.choiceMissCount = 0;

  // Quick-reply tap uses the same setValue path as voice (via normalize + apply below).
  if (opts?.fromQuickReply) {
    // Soft-confirm reject control
    if (answer === CHOICE_OTHER_VALUE || /^no,\s*something\s+else$/i.test(answer)) {
      session.pendingChoiceConfirm = null;
      session.choiceMissCount = Math.max(2, (session.choiceMissCount || 0) + 1);
      if (activeField?.options) {
        const miss = buildChoiceMissAsk({
          fieldLabel: activeField.label,
          options: activeField.options,
          heard: "something else",
          missCount: session.choiceMissCount,
          previousAsk: session.lastQuestion,
        });
        return {
          ok: false,
          nextAsk: rememberAsk(session, miss.ask),
          quickReplies: miss.quickReplies.map((o) => ({ ...o, field: activeField.key })),
        };
      }
    }
    if (activeField?.options) {
      const hit = activeField.options.find(
        (o) => o.value === answer || o.label.toLowerCase() === answer.toLowerCase(),
      );
      if (hit) {
        const setRes = await applyFieldValue(session, activeField, hit.value);
        session.choiceMissCount = 0;
        session.pendingChoiceConfirm = null;
        const next = advanceToNextMissing(session);
        const confirm = spokenFieldConfirm(activeField.label, hit.label);
        const undoChip = choiceUndoChip(activeField, hit.label, setRes.previousValue);
        if (!next) {
          session.awaitingSave = true;
          return {
            ok: true,
            nextAsk: rememberAsk(session, spokenGuidedTurn(confirm, null, { readyToSave: true })),
            filled: { [activeField.key]: hit.value },
            undoChip,
            quickReplies: saveQuickReplies(),
          };
        }
        return {
          ok: true,
          nextAsk: rememberAsk(session, spokenGuidedTurn(confirm, next.ask)),
          filled: { [activeField.key]: hit.value },
          undoChip,
          quickReplies: fieldQuickReplies(next),
        };
      }
    }
  }

  // Pending soft choice confirmation ("Did you mean Male?")
  if (session.pendingChoiceConfirm) {
    const pending = session.pendingChoiceConfirm;
    const target = fields.find((f) => f.key === pending.fieldKey) || activeField;
    if (
      answer === CHOICE_OTHER_VALUE
      || /^no,\s*something\s+else$/i.test(answer)
      || /^(?:no|nope|nah|n|wrong)[.!]?$/i.test(answer)
    ) {
      session.pendingChoiceConfirm = null;
      session.choiceMissCount = Math.max(2, (session.choiceMissCount || 0) + 1);
      if (target?.options) {
        const miss = buildChoiceMissAsk({
          fieldLabel: target.label,
          options: target.options,
          heard: pending.option.label,
          missCount: session.choiceMissCount,
          previousAsk: session.lastQuestion,
        });
        return {
          ok: false,
          nextAsk: rememberAsk(session, miss.ask),
          quickReplies: miss.quickReplies.map((o) => ({ ...o, field: target.key })),
        };
      }
    }
    if (/^(?:yes|yeah|yep|yup|correct|right|sure|ok|okay|y)[.!]?$/i.test(answer)) {
      session.pendingChoiceConfirm = null;
      session.choiceMissCount = 0;
      if (target) {
        const setRes = await applyFieldValue(session, target, pending.option.value);
        const next = advanceToNextMissing(session);
        const confirm = spokenFieldConfirm(target.label, pending.option.label);
        const undoChip = choiceUndoChip(target, pending.option.label, setRes.previousValue);
        if (!next) {
          session.awaitingSave = true;
          return {
            ok: true,
            nextAsk: rememberAsk(session, spokenGuidedTurn(confirm, null, { readyToSave: true })),
            filled: { [target.key]: pending.option.value },
            undoChip,
            quickReplies: saveQuickReplies(),
          };
        }
        return {
          ok: true,
          nextAsk: rememberAsk(session, spokenGuidedTurn(confirm, next.ask)),
          filled: { [target.key]: pending.option.value },
          undoChip,
          quickReplies: fieldQuickReplies(next),
        };
      }
    }
    // Another attempt at the value while confirming — resolve against options
    if (target?.options) {
      const again = resolveChoice(answer, target.options);
      if (again.option && again.confidence >= 0.8) {
        session.pendingChoiceConfirm = null;
        session.choiceMissCount = 0;
        const setRes = await applyFieldValue(session, target, again.option.value);
        const next = advanceToNextMissing(session);
        const confirm = spokenFieldConfirm(target.label, again.option.label);
        const undoChip = choiceUndoChip(target, again.option.label, setRes.previousValue);
        if (!next) {
          session.awaitingSave = true;
          return {
            ok: true,
            nextAsk: rememberAsk(session, spokenGuidedTurn(confirm, null, { readyToSave: true })),
            filled: { [target.key]: again.option.value },
            undoChip,
            quickReplies: saveQuickReplies(),
          };
        }
        return {
          ok: true,
          nextAsk: rememberAsk(session, spokenGuidedTurn(confirm, next.ask)),
          filled: { [target.key]: again.option.value },
          undoChip,
          quickReplies: fieldQuickReplies(next),
        };
      }
    }
  }

  // Conversational intent FIRST — active field is a hint, not a lock.
  const intent = classifyFormUtterance(answer, {
    previousQuestion: session.lastQuestion || activeField?.ask || null,
    currentExpectedField: activeField ? { key: activeField.key, label: activeField.label } : null,
    lastFilledField: session.lastFilledKey
      ? (() => {
        const f = fields.find((x) => x.key === session.lastFilledKey);
        return f ? { key: f.key, label: f.label } : null;
      })()
      : null,
    fields: fieldRefsFromList(fields),
    hasPendingChanges: (session.editHistory?.length || 0) > 0,
  });
  logFormDebug({
    transcript: rawAnswer,
    intent: intent.intent,
    confidence: intent.confidence,
    targetField: intent.targetFieldKey,
    activeField: activeField?.key,
  });

  if (intent.intent === "CLARIFY_PREVIOUS_STATEMENT" || intent.awaitContinuation) {
    const ask = intent.clarifyAsk || "Okay — go ahead, I'm listening.";
    session.lastQuestion = ask;
    return { ok: true, nextAsk: ask };
  }

  if (intent.intent === "UNKNOWN_OR_AMBIGUOUS" && intent.clarifyAsk && intent.confidence >= 0.65) {
    session.lastQuestion = intent.clarifyAsk;
    return { ok: true, nextAsk: intent.clarifyAsk };
  }

  if (intent.intent === "UNDO_CHANGE") {
    const last = (session.editHistory || []).pop();
    if (!last) {
      const ask = activeField
        ? `There's nothing to undo yet. ${activeField.ask}`
        : "There's nothing to undo yet.";
      session.lastQuestion = ask;
      return { ok: true, nextAsk: ask };
    }
    const target = fields.find((f) => f.key === last.field);
    // Accepted closed-choice: clear, re-ask same question, log.
    if (target && isClosedChoiceField(target)) {
      const undone = await undoGuidedChoice(session, {
        field: last.field,
        label: last.label,
        displayValue: formatReadbackValue(last.newValue),
        previousValue: last.previousValue,
      });
      return {
        ok: true,
        nextAsk: undone.nextAsk,
        filled: { [last.field]: "" },
        quickReplies: undone.quickReplies,
      };
    }
    if (target) {
      await applyFieldValue(session, target, last.previousValue ?? "");
      // applyFieldValue pushes a new history entry — drop that so undo isn't doubled
      session.editHistory = (session.editHistory || []).slice(0, -1);
      session.lastFilledKey = last.field;
      const idx = fields.findIndex((f) => f.key === last.field);
      if (idx >= 0) session.index = idx;
      focusVedaFieldInDom(last.field);
    }
    const next = advanceToNextMissing(session) || currentEmployeeField(session);
    const ask = next
      ? `Okay, I undid ${last.label.toLowerCase()}. ${softenAsk(next.ask)}`
      : `Okay, I undid ${last.label.toLowerCase()}. That covers the required fields — shall I save?`;
    session.lastQuestion = ask;
    return {
      ok: true,
      nextAsk: ask,
      filled: { [last.field]: last.previousValue ?? "" },
      quickReplies: fieldQuickReplies(next),
    };
  }

  if (intent.intent === "CANCEL_OPERATION" || intent.intent === "CLOSE_FORM") {
    return { ok: true, nextAsk: "CANCEL_FORM", done: false };
  }
  if (intent.intent === "NAVIGATE_BACK") {
    return { ok: true, nextAsk: "NAVIGATE_BACK", done: false };
  }
  if (intent.intent === "OPEN_MODULE" || intent.intent === "CHANGE_TOPIC") {
    // Let the ambient LLM / router handle — signal exit from guided lock
    return { ok: true, nextAsk: "YIELD_TO_ORCHESTRATOR", done: false };
  }
  if (intent.intent === "PAGE_REQUEST") {
    // The user asked for something on the page — do it, then continue where we were.
    const reask = activeField ? softenAsk(activeField.ask) : "What should we fill next?";
    const action = intent.pageAction || "agent";
    if (action === "agent") {
      // A request for Veda herself ("can you…", "I want…"): the assistant answers; the form stays open.
      return { ok: true, nextAsk: "ASIDE_TO_AGENT", done: false };
    }
    if (action === "upload_photo") {
      const found = revealButton(/upload\s+photo/i);
      const ask = found
        ? `To add the photo, tap "Upload Photograph" at the top and choose the picture. Your browser only lets you pick files yourself. Meanwhile, ${reask}`
        : `This form doesn't have a photo upload I can see. ${reask}`;
      return { ok: true, nextAsk: rememberAsk(session, ask) };
    }
    if (action === "show_fields") {
      scrollVedaPage("down");
      const missing = getMissingRequiredFields(session).map((f) => f.label);
      const ask = missing.length
        ? `I've scrolled down so you can see the form. Still needed: ${missing.join(", ")}. ${reask}`
        : `I've scrolled down. All required fields are filled — shall I save?`;
      return { ok: true, nextAsk: rememberAsk(session, ask) };
    }
    scrollVedaPage(action === "scroll_up" ? "up" : action === "scroll_top" ? "top" : action === "scroll_bottom" ? "bottom" : "down");
    const where = action === "scroll_top" ? "to the top" : action === "scroll_bottom" ? "to the bottom" : action === "scroll_up" ? "up" : "down";
    return { ok: true, nextAsk: rememberAsk(session, `Scrolled ${where}. ${reask}`) };
  }

  if (intent.intent === "ASK_QUESTION") {
    const about = intent.targetFieldKey
      || (activeField ? activeField.key : null);
    const field = about ? fields.find((f) => f.key === about) : activeField;
    const ask = field
      ? `${field.label} is ${field.required ? "required" : "optional"} on this employee form. ${field.ask}`
      : "Ask me to change a field, undo the last change, or continue with the next value.";
    session.lastQuestion = ask;
    return { ok: true, nextAsk: ask };
  }

  // Bare ok/yes while filling — acknowledge only; never treat as a field value
  // (pendingChoiceConfirm is handled earlier)
  if (intent.intent === "CONFIRM_ACTION" && !session.awaitingSave && !session.pendingChoiceConfirm) {
    const ask = activeField
      ? `Alright — ${softenAsk(activeField.ask)}`
      : "Alright — what should we do next?";
    // Avoid robotic re-ask spam if they just heard the same question
    if (session.lastQuestion && softenAsk(activeField?.ask || "") === softenAsk(session.lastQuestion)) {
      return { ok: true, nextAsk: rememberAsk(session, "I'm listening — go ahead.") };
    }
    return { ok: true, nextAsk: rememberAsk(session, ask) };
  }
  if (intent.intent === "REJECT_ACTION" && !session.awaitingSave && !session.pendingChoiceConfirm) {
    return {
      ok: true,
      nextAsk: rememberAsk(session, "No problem. Tell me what to change, or continue with the next value."),
    };
  }

  if (intent.intent === "UPDATE_SPECIFIC_FIELD" || intent.intent === "CORRECT_PREVIOUS_ANSWER") {
    const key = intent.targetFieldKey || session.lastFilledKey || activeField?.key;
    const target = key ? fields.find((f) => f.key === key) : null;
    if (!target) {
      const ask = intent.clarifyAsk || "Which field should I update?";
      session.lastQuestion = ask;
      return { ok: true, nextAsk: ask };
    }
    // Retarget without a value — ask that field
    if (!intent.valueText) {
      const idx = fields.findIndex((f) => f.key === target.key);
      if (idx >= 0) session.index = idx;
      focusVedaFieldInDom(target.key);
      session.choiceMissCount = 0;
      session.pendingChoiceConfirm = null;
      const current = getMergedValues(session)[target.key];
      const ask = isFieldFilled(current)
        ? `Sure. Right now the ${target.label.toLowerCase()} is ${formatReadbackValue(current)}. What should it be?`
        : softenAsk(target.ask);
      return {
        ok: true,
        nextAsk: rememberAsk(session, ask),
        quickReplies: fieldQuickReplies(target),
      };
    }
    const normRes = normalizeValueForField(target, intent.valueText);
    if (!normRes.ok) {
      // Validation only for the field being changed — do not re-read unrelated errors
      session.index = fields.findIndex((f) => f.key === target.key);
      focusVedaFieldInDom(target.key);
      if (isClosedChoiceField(target) && target.options) {
        session.choiceMissCount = (session.choiceMissCount || 0) + 1;
        if (normRes.needsConfirm && normRes.value != null) {
          session.pendingChoiceConfirm = {
            fieldKey: target.key,
            option: { value: String(normRes.value), label: String(normRes.display || normRes.value) },
          };
        } else {
          recordUnresolvedChoiceMiss({
            fieldKey: target.key,
            fieldLabel: target.label,
            transcript: intent.valueText,
            normalized: String(normRes.heard || intent.valueText),
            confidence: Number(normRes.confidence || 0),
          });
        }
        const topCandidates = (normRes.choiceCandidates || [])
          .filter((c) => c.score > 0.2)
          .slice(0, 3)
          .map((c) => ({ value: c.value, label: c.label }));
        const miss = buildChoiceMissAsk({
          fieldLabel: target.label,
          options: target.options,
          heard: String(normRes.heard || intent.valueText),
          missCount: session.choiceMissCount,
          softOption: normRes.needsConfirm
            ? { value: String(normRes.value), label: String(normRes.display || normRes.value) }
            : null,
          topCandidates,
          previousAsk: session.lastQuestion,
        });
        return {
          ok: false,
          nextAsk: rememberAsk(session, miss.ask),
          quickReplies: miss.quickReplies.map((o) => ({ ...o, field: target.key })),
        };
      }
      const ask = normRes.reason || target.ask;
      session.lastQuestion = ask;
      return { ok: false, nextAsk: ask };
    }
    const setRes = await applyFieldValue(session, target, normRes.value, normRes.extra);
    if (!setRes.ok && setRes.error) {
      const ask = `${setRes.error} ${target.ask}`;
      session.lastQuestion = ask;
      return { ok: false, nextAsk: ask };
    }
    const next = advanceToNextMissing(session);
    const confirm = spokenFieldConfirm(target.label, String(normRes.display || normRes.value));
    const undoChip: GuidedUndoChip | undefined =
      RISKY_FIELDS.has(target.key) || isClosedChoiceField(target)
        ? {
          field: target.key,
          label: target.label,
          displayValue: String(normRes.display || normRes.value),
          previousValue: setRes.previousValue,
        }
        : undefined;
    if (!next) {
      session.awaitingSave = true;
      const ask = spokenGuidedTurn(confirm, null, { readyToSave: true });
      session.lastQuestion = ask;
      return {
        ok: true,
        nextAsk: ask,
        filled: { [target.key]: normRes.value, ...(normRes.extra || {}) },
        undoChip,
        quickReplies: saveQuickReplies(),
      };
    }
    const ask = spokenGuidedTurn(confirm, next.ask);
    session.lastQuestion = ask;
    return {
      ok: true,
      nextAsk: ask,
      filled: { [target.key]: normRes.value, ...(normRes.extra || {}) },
      undoChip,
      quickReplies: fieldQuickReplies(next),
    };
  }

  if (intent.intent === "SAVE_FORM") {
    const missing = getMissingRequiredFields(session);
    if (missing.length > 0) {
      const next = advanceToNextMissing(session);
      const ask = `We're still missing ${missing.map((m) => m.label.toLowerCase()).join(", ")}. ${next ? softenAsk(next.ask) : ""}`.trim();
      session.lastQuestion = ask;
      return { ok: false, nextAsk: ask };
    }
    return tryCompleteGuidedEmployeeSave(session);
  }

  // Confidence gate for sensitive fields (ID / email / phone) — only when answering current field
  if (
    intent.intent === "ANSWER_CURRENT_FIELD"
    && opts?.confidence !== undefined &&
    opts.confidence > 0 &&
    opts.confidence < 0.55 &&
    activeField &&
    (activeField.key === "employeeId" || activeField.type === "email" || activeField.type === "phone")
  ) {
    const msg = `I didn't catch that clearly. Please repeat the ${activeField.label.toLowerCase()}.`;
    logFormDebug({ transcript: rawAnswer, activeField: activeField.key, confidence: opts.confidence, action: "low_confidence_reask" });
    return { ok: false, nextAsk: msg };
  }

  // Meta intents that should not fall through to active-field fill
  if (
    intent.intent !== "ANSWER_CURRENT_FIELD"
    && intent.intent !== "NAVIGATE_FORWARD"
    && intent.intent !== "UNKNOWN_OR_AMBIGUOUS"
  ) {
    const ask = intent.clarifyAsk || currentEmployeeQuestion(session);
    session.lastQuestion = ask;
    return { ok: true, nextAsk: ask };
  }

  // Spelling mode: "spell it" -> collect characters until "done"
  if (session.spellingField) {
    const targetField = fields.find((f) => f.key === session.spellingField) || activeField;
    if (/^(?:done|finished|that'?s it|stop spelling)[.!]?$/i.test(answer)) {
      const spelled = (session.spellingBuffer || "").trim();
      session.spellingField = null;
      session.spellingBuffer = "";
      if (!spelled || !targetField) {
        return { ok: false, nextAsk: targetField ? targetField.ask : currentEmployeeQuestion(session) };
      }
      const normRes = normalizeValueForField(targetField, spelled);
      if (!normRes.ok && !normRes.noisyId) {
        return { ok: false, nextAsk: normRes.reason || targetField.ask };
      }
      const finalVal = normRes.value ?? spelled;
      const setRes = await applyFieldValue(session, targetField, finalVal, normRes.extra);
      if (!setRes.ok && setRes.error) {
        return { ok: false, nextAsk: `${setRes.error} ${targetField.ask}` };
      }
      const next = advanceToNextMissing(session);
      const confirm = spokenFieldConfirm(targetField.label, String(finalVal));
      if (!next) {
        session.awaitingSave = true;
        return { ok: true, nextAsk: spokenGuidedTurn(confirm, null, { readyToSave: true }) };
      }
      return { ok: true, nextAsk: spokenGuidedTurn(confirm, next.ask) };
    }
    const idNorm = normalizeIdSpeech(answer);
    session.spellingBuffer = `${session.spellingBuffer || ""}${idNorm.value}`;
    return { ok: true, nextAsk: `Got ${session.spellingBuffer}. Keep going, or say done.` };
  }

  if (/^(?:spell\s+it|let\s+me\s+spell\s+it|i'?ll\s+spell\s+it)[.!]?$/i.test(answer)) {
    if (activeField) {
      session.spellingField = activeField.key;
      session.spellingBuffer = "";
      return { ok: true, nextAsk: `Okay, spell ${activeField.label.toLowerCase()} letter by letter, then say done.` };
    }
  }

  // Pending noisy-ID confirmation
  if (session.pendingConfirmId) {
    const pendingVal = session.pendingConfirmId;
    session.pendingConfirmId = null;
    if (/^(?:yes|yeah|yep|confirm|correct|that'?s right)[.!]?$/i.test(answer)) {
      const idField = fields.find((f) => f.key === "employeeId");
      if (idField) {
        await applyFieldValue(session, idField, pendingVal);
        const next = advanceToNextMissing(session);
        const confirm = spokenFieldConfirm("Employee ID", String(pendingVal));
        const msg = next
          ? spokenGuidedTurn(confirm, next.ask)
          : spokenGuidedTurn(confirm, null, { readyToSave: true });
        if (!next) session.awaitingSave = true;
        return { ok: true, nextAsk: msg };
      }
    }
  }

  // Save confirmation state
  if (session.awaitingSave) {
    if (isAffirmativeOrSave(answer)) {
      return tryCompleteGuidedEmployeeSave(session);
    }
    if (/^(?:no|nope|not yet|wait|don'?t save|keep editing)[.!]?$/i.test(answer)) {
      session.awaitingSave = false;
      return { ok: true, nextAsk: "No problem. Tell me what to change, or say save when you're ready." };
    }
  }

  // "what's left"
  if (/^(?:what'?s\s+left|what\s+is\s+left|missing\s+fields|remaining\s+fields)[.?!]?$/i.test(answer)) {
    const missing = getMissingRequiredFields(session);
    const reg = getActiveVedaForm();
    const errs = reg ? reg.getErrors() : {};
    const errList = Object.entries(errs).map(([k, m]) => `${k}: ${m}`);
    if (missing.length === 0 && errList.length === 0) {
      session.awaitingSave = true;
      return { ok: true, nextAsk: "That covers the required fields — shall I save?" };
    }
    const parts: string[] = [];
    if (missing.length > 0) parts.push(`We're still missing ${missing.map((m) => m.label.toLowerCase()).join(", ")}.`);
    if (errList.length > 0) parts.push(`A few fields need a quick fix: ${errList.join("; ")}.`);
    return { ok: true, nextAsk: parts.join(" ") };
  }

  // "read it back"
  if (/^(?:read\s+it\s+back|read\s+back|summary|review)[.?!]?$/i.test(answer)) {
    const vals = getMergedValues(session);
    const filledItems = fields
      .filter((f) => isFieldFilled(vals[f.key]))
      .map((f) => `${f.label}: ${formatReadbackValue(vals[f.key])}`);
    const summary = filledItems.length > 0 ? filledItems.join(". ") : "No fields are filled yet.";
    return { ok: true, nextAsk: summary };
  }

  // "previous"
  if (/^(?:previous|prev|previous\s+field)[.!]?$/i.test(answer)) {
    session.index = Math.max(0, session.index - 1);
    const prevField = fields[session.index];
    if (prevField) {
      focusVedaFieldInDom(prevField.key);
      return { ok: true, nextAsk: prevField.ask };
    }
  }

  // "clear <field>"
  const clearMatch = answer.match(/^clear\s+(.+)$/i);
  if (clearMatch) {
    const target = findFieldBySpokenName(clearMatch[1], fields);
    if (target) {
      await applyFieldValue(session, target, target.type === "date" ? null : "");
      session.index = fields.findIndex((f) => f.key === target.key);
      focusVedaFieldInDom(target.key);
      return { ok: true, nextAsk: `Cleared ${target.label}. ${target.ask}` };
    }
  }

  // "change <field>"
  const changeMatch = answer.match(/^(?:change|edit|update|fix)\s+(.+)$/i);
  if (changeMatch) {
    const target = findFieldBySpokenName(changeMatch[1], fields);
    if (target) {
      session.index = fields.findIndex((f) => f.key === target.key);
      focusVedaFieldInDom(target.key);
      return { ok: true, nextAsk: target.ask };
    }
  }

  // "I'm done" / explicit "save"
  if (/^(?:i'?m\s+done|done|finished)[.!]?$/i.test(answer) || (isAffirmativeOrSave(answer) && /\b(?:save|submit)\b/i.test(answer))) {
    const missing = getMissingRequiredFields(session);
    if (missing.length > 0) {
      const next = advanceToNextMissing(session);
      return {
        ok: false,
        nextAsk: `We're still missing ${missing.map((m) => m.label.toLowerCase()).join(", ")}. ${next ? softenAsk(next.ask) : ""}`,
      };
    }
    if (/\b(?:save|submit)\b/i.test(answer)) {
      session.awaitingSave = true;
      return { ok: true, nextAsk: "That covers the required fields — shall I save?" };
    }
    session.awaitingSave = true;
    return { ok: true, nextAsk: "That covers the required fields — shall I save?" };
  }

  // Free-form multi-field or named-field utterance
  const namedHits = parseMultiFieldUtterance(answer, fields);
  if (namedHits.length > 0) {
    const confirmations: string[] = [];
    const errors: string[] = [];
    const patch: Record<string, unknown> = {};
    let lastChip: GuidedUndoChip | undefined;

    for (const hit of namedHits) {
      const normRes = normalizeValueForField(hit.field, hit.valueText);
      logFormDebug({
        transcript: rawAnswer,
        activeField: hit.field.key,
        normalized: normRes.value,
        valid: normRes.ok,
      });
      if (!normRes.ok) {
        if (normRes.noisyId && normRes.value) session.pendingConfirmId = String(normRes.value);
        errors.push(normRes.reason || hit.field.ask);
        continue;
      }
      const setRes = await applyFieldValue(session, hit.field, normRes.value, normRes.extra);
      if (!setRes.ok && setRes.error) {
        errors.push(`${setRes.error}`);
        continue;
      }
      patch[hit.field.key] = normRes.value;
      if (normRes.extra) Object.assign(patch, normRes.extra);
      confirmations.push(`${hit.field.label.toLowerCase()} ${normRes.display || normRes.value}`);
      if (RISKY_FIELDS.has(hit.field.key)) {
        lastChip = {
          field: hit.field.key,
          label: hit.field.label,
          displayValue: String(normRes.display || normRes.value),
          previousValue: setRes.previousValue,
        };
      }
    }

    if (errors.length > 0) {
      const prefix = confirmations.length > 0 ? `${confirmations.join(" ")} ` : "";
      return { ok: confirmations.length > 0, nextAsk: `${prefix}${errors[0]}`, filled: patch, undoChip: lastChip };
    }

    const next = advanceToNextMissing(session);
    const confirmText = confirmations.length === 1
      ? `Okay — ${confirmations[0]}.`
      : `Okay — ${confirmations.join("; ")}.`;
    if (!next) {
      session.awaitingSave = true;
      return {
        ok: true,
        nextAsk: spokenGuidedTurn(confirmText, null, { readyToSave: true }),
        filled: patch,
        undoChip: lastChip,
      };
    }
    return { ok: true, nextAsk: spokenGuidedTurn(confirmText, next.ask), filled: patch, undoChip: lastChip };
  }

  // Single active field flow
  if (!activeField) {
    session.awaitingSave = true;
    return { ok: true, nextAsk: "That covers the required fields — shall I save?" };
  }

  if (isKeepAsIsAnswer(answer)) {
    const existing = getMergedValues(session)[activeField.key];
    if (isFieldFilled(existing) || activeField.key === "employeeId" || !activeField.required) {
      session.skippedKeys.add(activeField.key);
      session.index += 1;
      const next = advanceToNextMissing(session) || currentEmployeeField(session);
      const keepText = isFieldFilled(existing)
        ? `Okay — keeping ${activeField.label.toLowerCase()} as ${formatReadbackValue(existing)}.`
        : `Okay — keeping ${activeField.label.toLowerCase()} as is.`;
      if (!next) {
        session.awaitingSave = true;
        return { ok: true, nextAsk: `${keepText} That covers the required fields — shall I save?` };
      }
      return { ok: true, nextAsk: `${keepText} ${next.ask}` };
    }
    return { ok: false, nextAsk: `${activeField.label} doesn't have a value yet — ${softenAsk(activeField.ask)}` };
  }

  if (isSkipAnswer(answer)) {
    if (activeField.required) {
      return { ok: false, nextAsk: `${activeField.label} is required — ${softenAsk(activeField.ask)}` };
    }
    session.skippedKeys.add(activeField.key);
    session.index += 1;
    const next = advanceToNextMissing(session) || currentEmployeeField(session);
    if (!next) {
      session.awaitingSave = true;
      return { ok: true, nextAsk: "That covers the required fields — shall I save?" };
    }
    return { ok: true, nextAsk: softenAsk(next.ask) };
  }

  // Guard: only fill active field when intent says ANSWER_CURRENT_FIELD (or soft unknown)
  if (intent.intent !== "ANSWER_CURRENT_FIELD" && intent.intent !== "UNKNOWN_OR_AMBIGUOUS" && intent.intent !== "NAVIGATE_FORWARD") {
    const ask = intent.clarifyAsk || activeField.ask;
    session.lastQuestion = ask;
    return { ok: true, nextAsk: ask };
  }

  const normRes = normalizeValueForField(activeField, answer);
  logFormDebug({
    transcript: rawAnswer,
    activeField: activeField.key,
    normalized: normRes.value,
    valid: normRes.ok,
    confidence: normRes.confidence,
    candidates: normRes.choiceCandidates,
    retryCount: session.choiceMissCount,
  });

  if (!normRes.ok) {
    if (normRes.noisyId && normRes.value) {
      session.pendingConfirmId = String(normRes.value);
    }
    if (isClosedChoiceField(activeField)) {
      session.choiceMissCount = (session.choiceMissCount || 0) + 1;
      if (normRes.needsConfirm && normRes.value != null) {
        session.pendingChoiceConfirm = {
          fieldKey: activeField.key,
          option: { value: String(normRes.value), label: String(normRes.display || normRes.value) },
        };
      } else {
        recordUnresolvedChoiceMiss({
          fieldKey: activeField.key,
          fieldLabel: activeField.label,
          transcript: rawAnswer,
          normalized: String(normRes.heard || answer),
          confidence: Number(normRes.confidence || 0),
        });
      }
      const topCandidates = (normRes.choiceCandidates || [])
        .filter((c) => c.score > 0.2)
        .slice(0, 3)
        .map((c) => ({ value: c.value, label: c.label }));
      const miss = buildChoiceMissAsk({
        fieldLabel: activeField.label,
        options: activeField.options!,
        heard: String(normRes.heard || answer),
        missCount: session.choiceMissCount,
        softOption: normRes.needsConfirm
          ? { value: String(normRes.value), label: String(normRes.display || normRes.value) }
          : null,
        topCandidates,
        previousAsk: session.lastQuestion,
      });
      logFormDebug({
        transcript: rawAnswer,
        activeField: activeField.key,
        action: "choice_miss",
        retryCount: session.choiceMissCount,
        ask: miss.ask,
        kind: miss.kind,
      });
      return {
        ok: false,
        nextAsk: rememberAsk(session, miss.ask),
        quickReplies: miss.quickReplies.map((o) => ({ ...o, field: activeField.key })),
      };
    }
    // Generic field miss — vary the message so we never repeat identically
    const base = normRes.reason || activeField.ask;
    const ask = session.lastQuestion && session.lastQuestion === base
      ? `Let's try ${activeField.label.toLowerCase()} again — ${softenAsk(activeField.ask)}`
      : base;
    return { ok: false, nextAsk: rememberAsk(session, ask) };
  }

  const setRes = await applyFieldValue(session, activeField, normRes.value, normRes.extra);
  logFormDebug({
    transcript: rawAnswer,
    activeField: activeField.key,
    normalized: normRes.value,
    setValueOk: setRes.ok,
    validationError: setRes.error || null,
    confidence: normRes.confidence,
    retryCount: session.choiceMissCount,
  });

  if (!setRes.ok && setRes.error) {
    return { ok: false, nextAsk: rememberAsk(session, `${setRes.error} ${activeField.ask}`) };
  }

  session.choiceMissCount = 0;
  session.pendingChoiceConfirm = null;

  const patch: Record<string, unknown> = { [activeField.key]: normRes.value, ...(normRes.extra || {}) };
  const isChoice = Boolean(activeField.options);
  const undoChip: GuidedUndoChip | undefined =
    RISKY_FIELDS.has(activeField.key) || isChoice
      ? choiceUndoChip(activeField, String(normRes.display || normRes.value), setRes.previousValue)
      : undefined;

  session.index += 1;
  const next = advanceToNextMissing(session) || currentEmployeeField(session);
  const confirm = spokenFieldConfirm(activeField.label, String(normRes.display || normRes.value));

  if (!next) {
    session.awaitingSave = true;
    const ask = spokenGuidedTurn(confirm, null, { readyToSave: true });
    return {
      ok: true,
      nextAsk: rememberAsk(session, ask),
      filled: patch,
      undoChip,
      quickReplies: saveQuickReplies(),
    };
  }
  const ask = spokenGuidedTurn(confirm, next.ask);
  return {
    ok: true,
    nextAsk: rememberAsk(session, ask),
    filled: patch,
    undoChip,
    quickReplies: fieldQuickReplies(next),
  };
}

/** Options for STT bias on the current guided field (aliases only while choice is active). */
export function currentGuidedChoiceOptions(session: GuidedEmployeeSession | null): ChoiceOption[] | null {
  if (!session) return null;
  const field = currentEmployeeField(session);
  if (!isClosedChoiceField(field)) return null;
  return field!.options || null;
}
