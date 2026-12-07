/**
 * Conversational form intent classification.
 * Active field is a HINT — never force every utterance into it.
 */

export type FormConvIntent =
  | "ANSWER_CURRENT_FIELD"
  | "CORRECT_PREVIOUS_ANSWER"
  | "UPDATE_SPECIFIC_FIELD"
  | "UNDO_CHANGE"
  | "CANCEL_OPERATION"
  | "NAVIGATE_BACK"
  | "NAVIGATE_FORWARD"
  | "OPEN_MODULE"
  | "CLOSE_FORM"
  | "CHANGE_TOPIC"
  | "ASK_QUESTION"
  | "CLARIFY_PREVIOUS_STATEMENT"
  | "CONFIRM_ACTION"
  | "REJECT_ACTION"
  | "SAVE_FORM"
  /** Not a field value: scroll, show the fields, upload a photo, or a request for Veda. */
  | "PAGE_REQUEST"
  | "UNKNOWN_OR_AMBIGUOUS";

export type FormPageAction = "scroll_down" | "scroll_up" | "scroll_top" | "scroll_bottom" | "show_fields" | "upload_photo" | "agent";

export type FormFieldRef = {
  key: string;
  label: string;
  aliases?: string[];
};

export type FormIntentContext = {
  previousQuestion?: string | null;
  currentExpectedField?: FormFieldRef | null;
  lastFilledField?: FormFieldRef | null;
  fields: FormFieldRef[];
  hasPendingChanges?: boolean;
};

export type FormIntentResult = {
  intent: FormConvIntent;
  confidence: number;
  targetFieldKey?: string;
  valueText?: string;
  /** True when the utterance is incomplete discourse and should not be validated as a field value. */
  awaitContinuation?: boolean;
  /** For PAGE_REQUEST: what the user wants done on the page. */
  pageAction?: FormPageAction;
  clarifyAsk?: string;
};

function norm(s: string): string {
  return String(s || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s@.+_-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripTrailingPunct(s: string): string {
  return String(s || "").replace(/[.!?,;:]+$/g, "").trim();
}

/** Scroll / show-fields / photo requests spoken while a form is being filled. */
export function detectPageAction(n: string): FormPageAction | null {
  const s = String(n || "").toLowerCase();
  if (/\b(?:upload|add|attach|take|change)\s+(?:a\s+|the\s+|their\s+|his\s+|her\s+)?(?:photo(?:graph)?|picture|pic|image|selfie)\b/.test(s)
    || /^(?:photo(?:graph)?|picture|image)\s+upload\b/.test(s)) return "upload_photo";
  if (/\b(?:see|show|view|list|display)\s+(?:me\s+)?(?:all\s+)?(?:the\s+)?(?:remaining\s+|other\s+|missing\s+)?(?:inputs?|fields?|form|questions?)\b/.test(s)
    || /\bwhat\s+(?:fields?|inputs?)\s+(?:are\s+)?(?:left|remaining|missing|there)\b/.test(s)) return "show_fields";
  if (/\bscroll(?:\s+(?:the\s+)?(?:page|form|screen))?\s+(?:to\s+(?:the\s+)?)?top\b|\b(?:go|jump)\s+to\s+(?:the\s+)?top\b/.test(s)) return "scroll_top";
  if (/\bscroll(?:\s+(?:the\s+)?(?:page|form|screen))?\s+(?:to\s+(?:the\s+)?)?(?:bottom|end)\b|\b(?:go|jump)\s+to\s+(?:the\s+)?(?:bottom|end)\b/.test(s)) return "scroll_bottom";
  if (/\bscroll\b.*\bup\b|\bpage\s+up\b|^up$/.test(s)) return "scroll_up";
  if (/\bscroll\b|\bpage\s+down\b|^(?:go\s+)?down$/.test(s)) return "scroll_down";
  return null;
}

/** Incomplete clarification starters — not field answers. */
function isIncompleteClarifier(t: string): boolean {
  const s = stripTrailingPunct(t).toLowerCase();
  if (!s) return true;
  // Trailing discourse markers with little/no content after
  if (/^(?:i\s+mean|i\s+meant|actually|wait|hold\s+on|no\s+wait|sorry|uhm+|um+|uh+|hmm+|well|like)\s*$/i.test(s)) {
    return true;
  }
  // Filler / pointing words with no value ("this", "that one", "one second", "let me check")
  if (/^(?:this|that|it|these|those|this\s+one|that\s+one|so|okay\s+so|ok\s+so|and|er+|ah+|one\s+(?:sec|second|moment|minute)|just\s+a\s+(?:sec|second|moment)|let\s+me\s+(?:see|check|think|look))$/i.test(s)) {
    return true;
  }
  if (/^(?:i\s+mean|i\s+meant|actually|wait|no\s+wait)\s*[,…]?\s*$/i.test(s)) return true;
  // Starts with clarifier but almost empty remainder
  const m = s.match(/^(?:i\s+mean|i\s+meant|actually|wait|no\s+wait|sorry)[, ]+(.*)$/i);
  if (m && norm(m[1]).split(/\s+/).filter(Boolean).length < 1) return true;
  return false;
}

function matchFieldRef(spoken: string, fields: FormFieldRef[]): FormFieldRef | null {
  const n = norm(spoken);
  if (!n) return null;
  const scored: Array<{ f: FormFieldRef; score: number }> = [];
  for (const f of fields) {
    const label = norm(f.label);
    const key = norm(f.key.replace(/([A-Z])/g, " $1"));
    const aliases = (f.aliases || []).map(norm);
    let score = 0;
    if (n === label || n === key || aliases.includes(n)) score = 100;
    else if (label && (n.includes(label) || label.includes(n))) score = 80 - Math.abs(label.length - n.length);
    else if (key && (n.includes(key) || key.includes(n))) score = 70;
    else if (aliases.some((a) => a && (n.includes(a) || a.includes(n)))) score = 75;
    if (score > 0) scored.push({ f, score });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored[0]?.score >= 60 ? scored[0].f : null;
}

/** Prefer employee ID when user says "email id" / "e mail id" with a non-email value. */
function resolveUpdateTarget(
  spokenField: string,
  valueText: string | undefined,
  fields: FormFieldRef[],
): FormFieldRef | null {
  const n = norm(spokenField);
  const v = String(valueText || "").trim();
  const looksLikeEmail = /@|(?:\bat\b).{0,40}(?:\bdot\b)/i.test(v);
  if (/\b(?:e\s*mail|email|mail)\s*id\b/.test(n) || /^(?:e\s*mail|email)\s*id$/.test(n)) {
    if (!looksLikeEmail) {
      return fields.find((f) => f.key === "employeeId") || matchFieldRef("employee id", fields);
    }
  }
  if (/^(?:id|employee\s*id|emp\s*id|staff\s*id)$/.test(n)) {
    return fields.find((f) => f.key === "employeeId") || matchFieldRef("id", fields);
  }
  return matchFieldRef(spokenField, fields);
}

const DEFAULT_ALIASES: Record<string, string[]> = {
  employeeId: ["employee id", "emp id", "id", "staff id", "email id", "e mail id", "mail id"],
  name: ["employee name", "full name", "staff name"],
  email: ["email address", "mail", "e mail"],
  phone: ["phone number", "mobile", "mobile number", "contact number"],
  dateOfBirth: ["date of birth", "dob", "birth date"],
  joinDate: ["joining date", "join date", "start date"],
  department: ["dept"],
  designation: ["job title", "title", "role"],
  salary: ["monthly salary", "pay", "wage"],
  workType: ["salary type", "employment type"],
  perHourCharge: ["hourly rate", "per hour", "hour charge"],
  nationality: ["citizen", "citizenship"],
  prStatus: ["pr", "permanent resident status"],
  address: ["home address", "residential address"],
  gender: ["sex"],
};

function withAliases(fields: FormFieldRef[]): FormFieldRef[] {
  return fields.map((f) => ({
    ...f,
    aliases: [...(f.aliases || []), ...(DEFAULT_ALIASES[f.key] || [])],
  }));
}

const CMD_VERB_RE =
  /\b(?:(?:can|could)\s+you\s+|please\s+|ok(?:ay)?[, ]+|alright[, ]+)?(?:change|update|set|rename|edit|fix|put|make|undo|revert|cancel|discard|save|submit|go\s+back|navigate)\b/i;

/**
 * Drop STT echo of Veda's last line and keep the user's actual command.
 * User commands always win over the previous question / validation prompt.
 */
export function extractUserCommand(raw: string, previousQuestion?: string | null): string {
  let u = String(raw || "").replace(/\s+/g, " ").trim();
  if (!u) return u;

  // Prefer the clause that starts at a command verb (even mid-utterance after echo)
  const cmdAt = u.search(CMD_VERB_RE);
  // "don't save" must stay "don't save": never cut a negation off its verb.
  if (cmdAt > 0 && !/\b(?:don'?t|do\s+not|never|not)\s*$/i.test(u.slice(0, cmdAt))) {
    u = u.slice(cmdAt).trim();
  }

  const prev = String(previousQuestion || "").replace(/\s+/g, " ").trim();
  if (prev) {
    const uWords = norm(u).split(" ").filter(Boolean);
    const pWords = norm(prev).split(" ").filter(Boolean);
    let overlap = 0;
    while (
      overlap < Math.min(uWords.length, pWords.length)
      && (uWords[overlap] === pWords[overlap]
        || (uWords[overlap].length >= 4 && pWords[overlap].startsWith(uWords[overlap]))
        || (pWords[overlap].length >= 4 && uWords[overlap].startsWith(pWords[overlap])))
    ) {
      overlap += 1;
    }
    if (overlap >= 3 && overlap < uWords.length) {
      // Rebuild from original by skipping overlapped leading tokens
      const parts = u.split(/\s+/);
      u = parts.slice(overlap).join(" ").trim() || u;
    }
  }

  // Strip leftover validation echo crumbs
  u = u
    .replace(/^(?:(?:that\s+)?(?:e\s*)?mail\s+isn'?t\s+valid|isn'?t\s+valid|say\s+it\s+again)[,.\s]*/i, "")
    .replace(/^(?:like\s+name\s+at\s+gmail\s+dot\s+com)[,.\s]*/i, "")
    .trim();

  return u || String(raw || "").replace(/\s+/g, " ").trim();
}

function tryParseFieldUpdate(
  t: string,
  fields: FormFieldRef[],
): FormIntentResult | null {
  // Embedded or leading: (can you|please|ok)? change|rename|… <field> to|as <value>
  const upd = t.match(
    /(?:(?:can|could)\s+you\s+|please\s+|ok(?:ay)?[, ]+|alright[, ]+)?\b(?:change|update|set|rename|edit|fix|put|make)\s+(?:the\s+)?(.+?)\s+(?:to|as|=|:|→)\s+(.+?)$/i,
  );
  if (upd) {
    const valueText = stripTrailingPunct(upd[2].trim());
    const fieldHit = resolveUpdateTarget(upd[1], valueText, fields);
    if (fieldHit) {
      return {
        intent: "UPDATE_SPECIFIC_FIELD",
        confidence: 0.95,
        targetFieldKey: fieldHit.key,
        valueText,
      };
    }
    return {
      intent: "UNKNOWN_OR_AMBIGUOUS",
      confidence: 0.72,
      clarifyAsk: `Which field should I update — ${upd[1].trim()}?`,
      valueText,
    };
  }

  // Retarget without value: "change the email" / "can you edit the phone"
  const retarget = t.match(
    /(?:(?:can|could)\s+you\s+|please\s+)?\b(?:change|edit|update|fix|go\s+to|jump\s+to|rename)\s+(?:the\s+)?(.+)$/i,
  );
  if (retarget && !/\b(?:to|as|=)\b/i.test(retarget[1])) {
    const fieldHit = resolveUpdateTarget(retarget[1], undefined, fields);
    if (fieldHit) {
      return {
        intent: "UPDATE_SPECIFIC_FIELD",
        confidence: 0.86,
        targetFieldKey: fieldHit.key,
      };
    }
  }
  return null;
}

/**
 * Classify a form-context utterance.
 * Prefer USER COMMANDS (update / undo / nav) over answering the active field.
 */
/** "basic salary is 5000" answering Monthly Salary → "5000"; "the name is Acme" → "Acme". */
function stripFieldLeadIn(text: string, key: string, label: string): string {
  const m = text.match(/^(?:the\s+|my\s+|his\s+|her\s+)?((?:[a-z]+\s+){0,3}[a-z]+)\s+(?:is|are|was|=|:|should\s+be|will\s+be|as)\s+(.+)$/i);
  if (!m) return text;
  const fieldWords = new Set(`${key} ${label}`.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  const lead = m[1].toLowerCase().split(/\s+/);
  const nouns = /^(?:name|id|code|number|salary|amount|price|cost|date|email|phone|mobile|address|basic|monthly|annual|value|rate|budget|total|designation|department|nationality)$/;
  return lead.some((w) => fieldWords.has(w) || nouns.test(w)) ? m[2].trim() : text;
}

export function classifyFormUtterance(
  raw: string,
  ctx: FormIntentContext,
): FormIntentResult {
  const extracted = extractUserCommand(raw, ctx.previousQuestion);
  const text = String(extracted || "").replace(/\s+/g, " ").trim();
  const t = stripTrailingPunct(text);
  const n = norm(t);
  const fields = withAliases(ctx.fields || []);

  if (!n) {
    return { intent: "UNKNOWN_OR_AMBIGUOUS", confidence: 0.9, awaitContinuation: true, clarifyAsk: "Okay — go ahead, I'm listening." };
  }

  // Speech cut off mid-sentence ("Project name is Alpha. Code is") — never fill half an answer.
  {
    const words = n.split(/\s+/).filter(Boolean);
    if (words.length >= 2 && /^(?:is|are|was|were|and|or|the|to|of|with|as|for|be)$/i.test(words[words.length - 1])) {
      const tail = words.slice(-2).join(" ");
      return {
        intent: "CLARIFY_PREVIOUS_STATEMENT",
        confidence: 0.9,
        awaitContinuation: true,
        clarifyAsk: `You stopped at "${tail}". Please say that again in full.`,
      };
    }
  }

  // Incomplete clarifiers first — never validate as field values
  if (isIncompleteClarifier(t)) {
    return {
      intent: "CLARIFY_PREVIOUS_STATEMENT",
      confidence: 0.92,
      awaitContinuation: true,
      clarifyAsk: "Okay — go ahead, I'm listening.",
    };
  }

  // Page requests (scroll / show all fields / upload a photo) — never a field value.
  const pageAction = detectPageAction(n);
  if (pageAction) {
    return { intent: "PAGE_REQUEST", confidence: 0.9, pageAction };
  }

  // USER COMMANDS FIRST — never force them into the active field
  const updateHit = tryParseFieldUpdate(t, fields);
  if (updateHit) return updateHit;

  // Cancel / close form
  if (
    /^(?:cancel(?:\s+(?:it|this|the\s+form|form))?|discard(?:\s+(?:it|changes))?|never\s*mind|abort|stop\s+creating|close\s+(?:the\s+)?form)$/i.test(n)
    || /\b(?:cancel(?:\s+(?:it|this|the\s+form|form))?|discard(?:\s+(?:it|changes)?|never\s*mind))\b/i.test(n)
  ) {
    return { intent: "CANCEL_OPERATION", confidence: 0.95 };
  }
  if (/^(?:close(?:\s+(?:it|this|the\s+form))?)$/i.test(n) && !/\b(dialog|panel|veda)\b/i.test(n)) {
    return { intent: "CLOSE_FORM", confidence: 0.8 };
  }

  // Navigate
  if (/^(?:go\s+back|back|previous\s+page|return)$/i.test(n) || /\b(?:go\s+back|navigate\s+back)\b/i.test(n)) {
    return { intent: "NAVIGATE_BACK", confidence: 0.9 };
  }
  if (/\b(?:go\s+(?:to|forward)|open|take\s+me\s+to)\b/i.test(n) && /\b(?:invoice|customer|vendor|stock|asset|payroll|dashboard|module|page)\b/i.test(n)) {
    return { intent: "OPEN_MODULE", confidence: 0.85 };
  }
  if (/^(?:next|forward|continue)$/i.test(n)) {
    return { intent: "NAVIGATE_FORWARD", confidence: 0.7 };
  }

  // Undo / revert last change
  if (
    /^(?:undo(?:\s+(?:that|it|this|last|the\s+last(?:\s+change)?))?|revert(?:\s+(?:that|it|this))?|take\s+(?:that|it)\s+back|put\s+(?:it|that)\s+back|remove\s+that(?:\s+change)?|roll\s*back)$/i.test(n)
    || /\b(?:undo|revert)\b(?:\s+(?:that|it|this|last|the\s+last(?:\s+change)?))?$/i.test(n)
    || /\b(?:undo|revert)\b.+\b(?:change|that|last)\b/i.test(n)
  ) {
    return { intent: "UNDO_CHANGE", confidence: 0.93 };
  }

  // Confirm / reject / save
  if (/^(?:yes|yeah|yep|yup|ok|okay|sure|confirm|go\s+ahead|proceed|do\s+it)(?:\s+please)?$/i.test(n)) {
    return { intent: "CONFIRM_ACTION", confidence: 0.9 };
  }
  if (/^(?:no|nope|nah|not\s+yet|don'?t|don\s+t|do\s+not)(?:\s+(?:save|submit|confirm))?$/i.test(n)
    // "don't save" / "do not save it yet" must never save (norm turns "don't" into "don t").
    || /\b(?:don'?t|don\s+t|do\s+not|never|not\s+yet)\s+(?:save|submit)\b/i.test(n)) {
    return { intent: "REJECT_ACTION", confidence: 0.88 };
  }
  if (/^(?:(?:please\s+)?(?:save|submit)(?:\s+(?:it|this|now|the\s+form|form|employee))?|i'?m\s+done|finished)$/i.test(n)
    || /^(?:yes|yeah|yep|ok|okay|sure)[, ]+(?:you\s+can\s+)?(?:please\s+)?(?:save|submit)\b/i.test(n)
    || /(?:can|could)\s+you\s+(?:please\s+)?(?:save|submit)\b/i.test(n)
    // "yeah, create this project" / "add it" on an open create form = save it.
    || /^(?:(?:yes|yeah|yep|ok|okay|sure|great|perfect)[, ]+)?(?:please\s+)?(?:go\s+ahead\s+and\s+)?(?:create|add)\s+(?:it|this|that)(?:\s+[a-z]+){0,2}(?:\s+now)?$/i.test(n)
    || (!/\b(?:don'?t|do\s+not|not)\b/i.test(n) && /\byou\s+can\s+(?:please\s+)?(?:save|submit)\b/i.test(n))
    // Spoken "save" is often repeated or followed by a stray word: "save save", "save the phone",
    // "save the organization", "ok save it now". Up to three plain words, no values (digits, @).
    || /^(?:(?:ok|okay|now|please|yes|yeah|so|then)\s+)*(?:save|submit)(?:\s+(?:save|submit))*(?:\s+[a-z]+){0,3}$/i.test(n)) {
    return { intent: "SAVE_FORM", confidence: 0.92 };
  }

  // Topic change away from form
  if (/\b(?:instead|forget\s+(?:this|the\s+form|employee)|different\s+task|something\s+else)\b/i.test(n)
    && /\b(?:open|show|create|list|check|how\s+many)\b/i.test(n)) {
    return { intent: "CHANGE_TOPIC", confidence: 0.82 };
  }

  // Correction of previous answer: "no, I said X" / "I meant X" / "actually it's X"
  {
    const corr = t.match(
      /^(?:no[, ]+|nope[, ]+)?(?:i\s+(?:said|meant)|actually(?:\s+it'?s)?|correction[, ]*|make\s+that|change\s+that\s+to)\s+(.+)$/i,
    );
    if (corr && corr[1].trim().length >= 1) {
      const target = ctx.lastFilledField || ctx.currentExpectedField || null;
      return {
        intent: "CORRECT_PREVIOUS_ANSWER",
        confidence: 0.9,
        targetFieldKey: target?.key,
        valueText: corr[1].trim(),
      };
    }
  }

  // Named field assignment without verb: "email john@x.com" / "employee id 1"
  {
    const named = t.match(
      /^((?:employee\s*id|emp\s*id|employee\s*name|emp\s*name|full\s*name|email(?:\s*address)?|phone(?:\s*number)?|mobile|gender|date\s+of\s+birth|dob|joining\s+date|join\s+date|department|designation|salary(?:\s*type)?|nationality|pr\s+status|address|name|id))\s+(?:is\s+|as\s+|to\s+|=\s*)?(.+)$/i,
    );
    if (named) {
      const fieldHit = resolveUpdateTarget(named[1], named[2], fields);
      if (fieldHit) {
        return {
          intent: "UPDATE_SPECIFIC_FIELD",
          confidence: 0.88,
          targetFieldKey: fieldHit.key,
          valueText: named[2].trim(),
        };
      }
    }
  }

  // "keep it as it is" / "leave it" / "skip" — keep the current value, move on. Never a field value.
  if (/^(?:(?:no|ok(?:ay)?|just)[, ]+)?(?:keep|leave)\s+(?:it|that|this|the\s+\w+)(?:\s+(?:as\s+it\s+is|as\s+is|the\s+same|same|unchanged|like\s+that|blank|empty))?$/i.test(n)
    || /^(?:no\s+change|don'?t\s+change\s+(?:it|that)|skip(?:\s+(?:it|this|that))?|next(?:\s+(?:one|field|question))?|leave\s+it\s+blank)$/i.test(n)) {
    return { intent: "NAVIGATE_FORWARD", confidence: 0.86 };
  }

  // "<field label> is <value>" for any form ("asset name is Dell laptop", "purchase cost = 1200").
  for (const f of fields) {
    const names = [f.label, ...(f.aliases || [])].map((x) => norm(String(x || ""))).filter((x) => x.length >= 3);
    for (const name of names) {
      const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
      const m = t.match(new RegExp(`^(?:the\\s+)?${esc}\\s+(?:is|as|to|=|:)\\s+(.+)$`, "i"));
      if (m && m[1].trim()) {
        return { intent: "UPDATE_SPECIFIC_FIELD", confidence: 0.9, targetFieldKey: f.key, valueText: stripTrailingPunct(m[1].trim()) };
      }
    }
  }

  // Requests to Veda ("can you…", "I want…", "please open…") — hand to the assistant, keep the form.
  if (
    /^(?:hey\s+)?(?:veda[, ]+)?(?:can|could|would|will)\s+(?:you|u)\b/i.test(n)
    || /^(?:please\s+)?(?:i\s+(?:want|need|would\s+like|wanna)|let'?s|help\s+me|show\s+me|tell\s+me\s+about|search\s+for|look\s+up)\b/i.test(n)
    && !/\b(?:go\s+to|take\s+me|navigate|open)\b/i.test(n) // leaving the form is handled as OPEN_MODULE
  ) {
    return { intent: "PAGE_REQUEST", confidence: 0.82, pageAction: "agent" };
  }

  // Ask a question — AFTER commands so "can you rename…" is never treated as a question
  if (
    (/^(?:what|why|how|when|where|who|which|tell\s+me|explain)\b/i.test(n) || /\?$/.test(text))
    && !/\b(?:change|rename|update|set|fill|save|undo|cancel|edit|fix)\b/i.test(n)
  ) {
    return { intent: "ASK_QUESTION", confidence: 0.8 };
  }

  // Command verbs still present but not parsed → clarify, do NOT fill active field
  if (CMD_VERB_RE.test(t) || /\b(?:undo|rename|change|update|cancel|navigate|open|close|save|submit|clear|spell)\b/i.test(n)) {
    return {
      intent: "UNKNOWN_OR_AMBIGUOUS",
      confidence: 0.78,
      clarifyAsk: ctx.currentExpectedField
        ? `Sorry, I didn't quite catch that. Want to undo something, change another field, or answer ${ctx.currentExpectedField.label}?`
        : "Sorry, I didn't quite catch that. Want to undo, change a field, or keep going?",
    };
  }

  // "Create project" / "open employees" / "new invoice" is a request, never a field value.
  if (/^(?:create|open|new|go\s+to|goto|navigate\s+to|take\s+me\s+to)\s+(?:a\s+|an\s+|the\s+|new\s+)*[a-z]+(?:\s+[a-z]+){0,2}$/i.test(n)) {
    return { intent: "PAGE_REQUEST", confidence: 0.75, pageAction: "agent" };
  }

  // Only then treat as an answer to the current expected field
  if (ctx.currentExpectedField) {
    return {
      intent: "ANSWER_CURRENT_FIELD",
      confidence: 0.7,
      targetFieldKey: ctx.currentExpectedField.key,
      valueText: stripFieldLeadIn(t, ctx.currentExpectedField.key, ctx.currentExpectedField.label),
    };
  }

  return { intent: "UNKNOWN_OR_AMBIGUOUS", confidence: 0.55, clarifyAsk: "What would you like to change?" };
}
