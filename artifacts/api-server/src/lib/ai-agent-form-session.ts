/**
 * Conversational form session — scoped per company/user/session.
 * Drives ask-one-field-at-a-time collection against EXISTING BizOne forms
 * (never generates new UI).
 */
import { classifyFormUtterance } from "./ai-agent-form-intent.js";
export type FormFieldSnapshot = {
  name: string;
  label: string;
  type: string;
  required?: boolean;
  options?: string[];
  value?: string | null;
  disabled?: boolean;
};

export type FormSaveStatus = "idle" | "ready" | "saving" | "saved" | "cancelled" | "error";

export type FormSession = {
  companyId: number | string;
  userId: number | string;
  sessionId: string;
  module: string;
  formId: string;
  path: string;
  recordId: string | number | null;
  mode: "create" | "edit" | "view" | "unknown";
  fields: FormFieldSnapshot[];
  collected: Record<string, string>;
  missingRequired: string[];
  currentField: string | null;
  validationErrors: Record<string, string>;
  pendingConfirmation: boolean;
  saveStatus: FormSaveStatus;
  updatedAt: number;
};

export type ClientFormSnapshot = {
  path?: string;
  formId?: string;
  module?: string;
  recordId?: string | number | null;
  mode?: FormSession["mode"];
  isDirty?: boolean;
  fields?: FormFieldSnapshot[];
  values?: Record<string, unknown>;
  errors?: Record<string, string>;
};

const SESSION_TTL_MS = 2 * 60 * 60 * 1000;
const store = new Map<string, FormSession>();

function keyOf(companyId: number | string, userId: number | string, sessionId: string): string {
  return `${companyId}:${userId}:${sessionId || "anon"}`;
}

function moduleFromPath(path: string): string {
  const p = String(path || "").split("?")[0].toLowerCase();
  if (/\/employees?\b/.test(p)) return "employees";
  if (/\/assets?\b/.test(p)) return "assets";
  if (/\/licenses?\b/.test(p)) return "licenses";
  if (/\/stock\b/.test(p)) return "stock_items";
  if (/\/customers?\b/.test(p)) return "customers";
  if (/\/vendors?\b/.test(p)) return "vendors";
  if (/\/invoices?\b/.test(p)) return "invoices";
  if (/\/quotations?\b/.test(p)) return "quotations";
  if (/\/purchase-orders?\b/.test(p)) return "purchase_orders";
  if (/\/sales-orders?\b/.test(p)) return "sales_orders";
  if (/\/delivery-orders?\b/.test(p)) return "delivery_orders";
  if (/\/projects?\b/.test(p)) return "projects";
  if (/\/payroll\b/.test(p)) return "payroll";
  return "unknown";
}

function modeFromPath(path: string): FormSession["mode"] {
  const p = String(path || "").toLowerCase();
  if (/[?&]vedaNew=1\b/.test(p) || /\/new(?:\/|$|\?)/.test(p)) return "create";
  if (/\/edit(?:\/|$|\?)/.test(p) || /\/\d+(?:\/edit)?(?:\/|$|\?)/.test(p)) return "edit";
  if (/\/view(?:\/|$|\?)/.test(p)) return "view";
  return "unknown";
}

function recordIdFromPath(path: string): string | number | null {
  const m = String(path || "").match(/\/(\d+)(?:\/(?:edit|view))?\/?(?:\?|$)/);
  return m ? Number(m[1]) : null;
}

function isFilled(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "boolean") return true;
  if (typeof value === "number") return Number.isFinite(value);
  return String(value).trim().length > 0;
}

function fieldLooksRequired(f: FormFieldSnapshot): boolean {
  if (f.required === true) return true;
  if (f.required === false) return false;
  // Heuristic when DOM does not expose required: common create essentials
  return /\b(name|type|category|sku|item\s*code|customer|vendor|email|quantity|qty|amount)\b/i.test(
    `${f.name} ${f.label}`,
  );
}

function computeMissing(fields: FormFieldSnapshot[], collected: Record<string, string>): string[] {
  const missing: string[] = [];
  for (const f of fields) {
    if (f.disabled) continue;
    if (!fieldLooksRequired(f)) continue;
    const v = collected[f.name] ?? f.value;
    if (!isFilled(v)) missing.push(f.name);
  }
  return missing;
}

function pruneExpired(): void {
  const now = Date.now();
  for (const [k, s] of store) {
    if (now - s.updatedAt > SESSION_TTL_MS) store.delete(k);
  }
}

export function getFormSession(
  companyId: number | string,
  userId: number | string,
  sessionId: string,
): FormSession | null {
  pruneExpired();
  const s = store.get(keyOf(companyId, userId, sessionId));
  if (!s) return null;
  if (Date.now() - s.updatedAt > SESSION_TTL_MS) {
    store.delete(keyOf(companyId, userId, sessionId));
    return null;
  }
  return s;
}

export function clearFormSession(
  companyId: number | string,
  userId: number | string,
  sessionId: string,
): void {
  store.delete(keyOf(companyId, userId, sessionId));
}

/** Merge a client form/DOM snapshot into the durable conversational session. */
export function syncFormSessionFromClient(input: {
  companyId: number | string;
  userId: number | string;
  sessionId: string;
  snapshot: ClientFormSnapshot | null | undefined;
  currentPath?: string;
}): FormSession | null {
  pruneExpired();
  const path = String(input.snapshot?.path || input.currentPath || "").trim();
  const fields = Array.isArray(input.snapshot?.fields) ? input.snapshot!.fields! : [];
  if (!path && fields.length === 0) {
    // Keep existing session if path briefly unknown
    return getFormSession(input.companyId, input.userId, input.sessionId);
  }

  const key = keyOf(input.companyId, input.userId, input.sessionId);
  const prev = store.get(key);
  const formId = String(input.snapshot?.formId || prev?.formId || path || "form");
  const module = String(input.snapshot?.module || moduleFromPath(path) || prev?.module || "unknown");
  const mode = input.snapshot?.mode || modeFromPath(path);
  const recordId =
    input.snapshot?.recordId !== undefined
      ? input.snapshot.recordId
      : recordIdFromPath(path);

  // Drop previous session if the user switched to a different form/module
  if (prev && (prev.path.split("?")[0] !== path.split("?")[0] || prev.formId !== formId)) {
    // Soft reset collected when navigating to a different form
  }

  const collected: Record<string, string> = { ...(prev && prev.formId === formId ? prev.collected : {}) };
  const values = input.snapshot?.values || {};
  for (const f of fields) {
    const raw = values[f.name] !== undefined ? values[f.name] : f.value;
    if (isFilled(raw)) collected[f.name] = String(raw).trim();
  }

  const missingRequired = computeMissing(fields, collected);
  const currentField =
    missingRequired[0]
    || (prev && prev.formId === formId ? prev.currentField : null)
    || null;

  const session: FormSession = {
    companyId: input.companyId,
    userId: input.userId,
    sessionId: input.sessionId,
    module,
    formId,
    path: path || prev?.path || "",
    recordId: recordId ?? null,
    mode,
    fields,
    collected,
    missingRequired,
    currentField,
    validationErrors: { ...(input.snapshot?.errors || {}) },
    pendingConfirmation: Boolean(prev?.pendingConfirmation && prev.formId === formId),
    saveStatus: prev && prev.formId === formId ? prev.saveStatus : "idle",
    updatedAt: Date.now(),
  };

  if (fields.length === 0 && (!path || mode === "unknown")) {
    // No open form — clear stale session
    if (prev && !/\/(new|edit)\b/i.test(prev.path) && !/[?&]vedaNew=1/.test(prev.path)) {
      store.delete(key);
      return null;
    }
  }

  store.set(key, session);
  return session;
}

export function setFormFieldValue(
  session: FormSession,
  fieldName: string,
  value: string,
): FormSession {
  const collected = { ...session.collected, [fieldName]: value };
  const missingRequired = computeMissing(session.fields, collected);
  const next: FormSession = {
    ...session,
    collected,
    missingRequired,
    currentField: missingRequired[0] || null,
    validationErrors: { ...session.validationErrors },
    updatedAt: Date.now(),
  };
  delete next.validationErrors[fieldName];
  if (missingRequired.length === 0 && Object.keys(next.validationErrors).length === 0) {
    next.saveStatus = next.saveStatus === "saved" ? "saved" : "ready";
  }
  store.set(keyOf(session.companyId, session.userId, session.sessionId), next);
  return next;
}

export function markFormPendingConfirmation(session: FormSession, pending = true): FormSession {
  const next = { ...session, pendingConfirmation: pending, updatedAt: Date.now() };
  store.set(keyOf(session.companyId, session.userId, session.sessionId), next);
  return next;
}

export function markFormSaveStatus(session: FormSession, saveStatus: FormSaveStatus): FormSession {
  const next = {
    ...session,
    saveStatus,
    pendingConfirmation: saveStatus === "saved" ? false : session.pendingConfirmation,
    updatedAt: Date.now(),
  };
  store.set(keyOf(session.companyId, session.userId, session.sessionId), next);
  return next;
}

/** Apply utterance using conversational intent — never force meta speech into currentField. */
export function applyUtteranceToFormSession(
  session: FormSession | null,
  utterance: string,
): { session: FormSession | null; updatedField?: string; value?: string; handled: boolean; message?: string } {
  if (!session || !session.fields.length) return { session, handled: false };
  const text = String(utterance || "").replace(/\s+/g, " ").trim();
  if (!text) return { session, handled: false };

  const current = session.fields.find((f) => f.name === session.currentField) || null;
  const intent = classifyFormUtterance(text, {
    currentExpectedField: current ? { key: current.name, label: current.label } : null,
    fields: session.fields.map((f) => ({ key: f.name, label: f.label })),
    hasPendingChanges: Object.keys(session.collected).length > 0,
  });

  if (intent.intent === "CLARIFY_PREVIOUS_STATEMENT" || intent.awaitContinuation) {
    return { session, handled: true, message: intent.clarifyAsk || "Okay — go ahead, I'm listening." };
  }
  if (intent.intent === "CANCEL_OPERATION" || intent.intent === "CLOSE_FORM") {
    const next = markFormSaveStatus(session, "cancelled");
    clearFormSession(session.companyId, session.userId, session.sessionId);
    return { session: next, handled: true, message: "Cancelled." };
  }
  if (intent.intent === "CONFIRM_ACTION" || intent.intent === "REJECT_ACTION" || intent.intent === "SAVE_FORM") {
    return { session, handled: false };
  }
  // "keep it as it is" / "skip" — leave this field, ask the next missing one.
  if (intent.intent === "NAVIGATE_FORWARD") {
    const order = session.fields.map((f) => f.name);
    const at = Math.max(0, order.indexOf(session.currentField || ""));
    const nextName = [...order.slice(at + 1), ...order.slice(0, at)]
      .find((nm) => session.missingRequired.includes(nm) && nm !== session.currentField) || null;
    const next = { ...session, currentField: nextName, updatedAt: Date.now() };
    store.set(keyOf(session.companyId, session.userId, session.sessionId), next);
    const ask = nextName ? nextFormQuestion(next) : "That's everything required. Shall I save?";
    return { session: next, handled: true, message: `Okay, leaving it as it is. ${ask || ""}`.trim() };
  }
  // The low-confidence fallback ("What would you like to change?") is only a guess: let the model answer
  // instead (e.g. "Create project" right after the New Project form opened).
  if (intent.intent === "UNKNOWN_OR_AMBIGUOUS" && intent.clarifyAsk && intent.confidence >= 0.65) {
    return { session, handled: true, message: intent.clarifyAsk };
  }
  if (
    (intent.intent === "UPDATE_SPECIFIC_FIELD" || intent.intent === "CORRECT_PREVIOUS_ANSWER")
    && intent.targetFieldKey
    && intent.valueText
  ) {
    const next = setFormFieldValue(session, intent.targetFieldKey, intent.valueText);
    return { session: next, updatedField: intent.targetFieldKey, value: intent.valueText, handled: true };
  }
  if (intent.intent === "UPDATE_SPECIFIC_FIELD" && intent.targetFieldKey && !intent.valueText) {
    const next = { ...session, currentField: intent.targetFieldKey, updatedAt: Date.now() };
    store.set(keyOf(session.companyId, session.userId, session.sessionId), next);
    return { session: next, handled: true, message: nextFormQuestion(next) || undefined };
  }

  // Only answer current field when classifier says so
  if (intent.intent === "ANSWER_CURRENT_FIELD" && session.currentField && intent.valueText) {
    const next = setFormFieldValue(session, session.currentField, intent.valueText);
    return { session: next, updatedField: session.currentField, value: intent.valueText, handled: true };
  }

  return { session, handled: false };
}

export function nextFormQuestion(session: FormSession | null): string | null {
  if (!session || !session.fields.length) return null;
  if (session.saveStatus === "cancelled") return null;
  if (session.pendingConfirmation || session.saveStatus === "ready") {
    return "Shall I save this?";
  }
  const name = session.currentField || session.missingRequired[0];
  if (!name) return null;
  const field = session.fields.find((f) => f.name === name);
  const label = field?.label || name;
  if (field?.options?.length) {
    return `What should I set for ${label}? Options include ${field.options.slice(0, 6).join(", ")}.`;
  }
  return `What is the ${label}?`;
}

export function formatFormSessionForPrompt(session: FormSession | null): string {
  if (!session || !session.fields.length) return "";
  const filled = Object.entries(session.collected)
    .filter(([, v]) => isFilled(v))
    .slice(0, 20)
    .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
    .join(", ");
  const missing = session.missingRequired.slice(0, 12).join(", ");
  const errs = Object.entries(session.validationErrors)
    .slice(0, 8)
    .map(([k, v]) => `${k}:${v}`)
    .join("; ");
  return [
    "",
    "## Active form session (existing BizOne form — do not generate UI)",
    `- Module: ${session.module} | Form: ${session.formId} | Mode: ${session.mode} | Path: ${session.path}`,
    session.recordId != null ? `- Record ID: ${session.recordId}` : "- Record ID: (new)",
    `- Fields: ${session.fields.slice(0, 30).map((f) => `${f.name}${f.required || fieldLooksRequired(f) ? "*" : ""}(${f.type})`).join(", ")}`,
    filled ? `- Collected: ${filled}` : "- Collected: (none yet)",
    missing ? `- Missing required: ${missing}` : "- Missing required: none",
    errs ? `- Validation errors: ${errs}` : "",
    `- Current field: ${session.currentField || "none"} | Save status: ${session.saveStatus} | Pending confirm: ${session.pendingConfirmation}`,
    "- Ask ONE missing field at a time. On correction, update only that field via fillCurrentForm.",
    "- Confirm before submitCurrentForm. Verify after save. Never invent field names not in this list.",
  ].filter(Boolean).join("\n");
}
