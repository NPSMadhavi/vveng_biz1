/**
 * Generic closed-choice resolver for select / radio / checkbox fields.
 * Only returns values from the field's real options — never invents new ones.
 * Aliases/homophones apply ONLY while a closed-choice field is the active question.
 */

/** Silence after speech ends (ms) — choice / yes-no / number fields. */
export const SILENCE_MS_CHOICE = 650;
/** Silence after speech ends (ms) — free text (names, addresses, emails). */
export const SILENCE_MS_FREE_TEXT = 1150;

/** Show all option buttons immediately when option count is at or below this. */
export const CHOICE_FIRST_ASK_BUTTON_MAX = 4;

/** Soft-confirm reject control (not a real form value). */
export const CHOICE_OTHER_VALUE = "__veda_other__";
export const CHOICE_OTHER_LABEL = "No, something else";

export type ChoiceOption = { value: string; label: string };

export type ChoiceCandidate = {
  option: ChoiceOption;
  score: number;
  via: "exact" | "alias" | "phonetic" | "fuzzy" | "ordinal";
};

export type ChoiceResolveResult = {
  option: ChoiceOption | null;
  confidence: number;
  candidates: ChoiceCandidate[];
  normalized: string;
  heard: string;
};

const NORM = (s: string) =>
  String(s || "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Global homophone / synonym seeds keyed by normalized option label (or value). */
const GLOBAL_ALIASES: Record<string, string[]> = {
  male: ["mail", "maile", "mayl", "meal", "man", "boy", "gentleman", "m", "guy", "he", "him"],
  female: ["femail", "feemale", "fee male", "fe male", "woman", "girl", "lady", "f", "she", "her"],
  yes: ["yeah", "yep", "yup", "ya", "affirmative", "correct", "sure", "ok", "okay", "y"],
  no: ["nope", "nah", "negative", "n", "cancel"],
  "full time": ["fulltime", "full-time", "full time", "ft", "permanent"],
  "part time": ["parttime", "part-time", "part time", "pt"],
  hourly: ["hour", "by the hour", "per hour", "hourly pay"],
  monthly: ["month", "by the month", "per month", "monthly pay", "salary"],
  contract: ["contractor", "contractual", "fixed term", "fixed-term"],
  singapore: ["singaporean", "sg", "citizen", "singapore citizen", "local"],
  singaporean: ["singapore", "sg", "citizen", "local"],
  pr: ["permanent resident", "p r", "permanent residency"],
  foreigner: [
    "foreign",
    "expat",
    "work pass",
    "s pass",
    "spass",
    "work permit",
    "employment pass",
    "ep",
    "wp",
    "non citizen",
  ],
  "s pass": ["spass", "s-pass", "s pass"],
  "work permit": ["wp", "workpermit", "work-permit"],
  "employment pass": ["ep", "employmentpass", "e pass"],
  sgd: ["singapore dollar", "singapore dollars", "s dollars", "sing dollar", "sg dollars"],
  usd: ["us dollar", "us dollars", "american dollar", "dollar", "dollars", "u s d"],
  myr: ["ringgit", "malaysian ringgit"],
  eur: ["euro", "euros"],
  gbp: ["pound", "pounds", "sterling", "british pound"],
  inr: ["rupee", "rupees", "indian rupee"],
  general: ["gen", "standard", "normal"],
  manpower: ["man power", "manpower supply", "labour", "labor", "mp"],
  "man power supply": ["manpower", "man power", "labour", "labor"],
  active: ["enabled", "current", "working"],
  inactive: ["disabled", "not active"],
  resigned: ["quit", "left"],
  "on hold": ["onhold", "paused", "hold"],
  terminated: ["fired", "ended"],
  "1 year": ["one year", "1 yr", "year one", "first year"],
  "2 years": ["two years", "2 yrs", "year two", "second year"],
  "3 years and above": ["three years", "3 years", "3 yrs", "three years and above", "3+ years"],
};

function labelAliases(opt: ChoiceOption): string[] {
  const label = NORM(opt.label);
  const value = NORM(opt.value);
  const fromLabel = GLOBAL_ALIASES[label] || [];
  const fromValue = GLOBAL_ALIASES[value] || [];
  // Also split camel/underscore value tokens as soft aliases
  const valueTokens = value.split(" ").filter((t) => t.length > 1);
  return Array.from(new Set([label, value, ...fromLabel, ...fromValue, ...valueTokens].map(NORM).filter(Boolean)));
}

/** Simple Soundex (American). */
export function soundex(raw: string): string {
  const s = NORM(raw).replace(/[^a-z]/g, "");
  if (!s) return "";
  const map: Record<string, string> = {
    b: "1", f: "1", p: "1", v: "1",
    c: "2", g: "2", j: "2", k: "2", q: "2", s: "2", x: "2", z: "2",
    d: "3", t: "3",
    l: "4",
    m: "5", n: "5",
    r: "6",
  };
  let out = s[0].toUpperCase();
  let prev = map[s[0]] || "";
  for (let i = 1; i < s.length && out.length < 4; i++) {
    const code = map[s[i]] || "";
    if (code && code !== prev) out += code;
    if (code) prev = code;
    else if ("aeiouyhw".includes(s[i])) prev = "";
  }
  return (out + "000").slice(0, 4);
}

/** Compact Double-Metaphone-ish primary key (good enough for short option labels). */
export function metaphoneKey(raw: string): string {
  let s = NORM(raw).replace(/[^a-z]/g, "");
  if (!s) return "";
  s = s
    .replace(/^kn|^gn|^pn|^ae|^wr/, (m) => m.slice(1))
    .replace(/mb$/, "m")
    .replace(/sch/g, "sk")
    .replace(/ph/g, "f")
    .replace(/wh/g, "w")
    .replace(/ck/g, "k")
    .replace(/x/g, "ks")
    .replace(/qu/g, "kw")
    .replace(/[aeiou]/g, (ch, i) => (i === 0 ? ch : ""))
    .replace(/([a-z])\1+/g, "$1");
  return s.slice(0, 8);
}

export function levenshtein(a: string, b: string): number {
  const s = NORM(a);
  const t = NORM(b);
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  const prev = new Array(t.length + 1);
  const cur = new Array(t.length + 1);
  for (let j = 0; j <= t.length; j++) prev[j] = j;
  for (let i = 1; i <= s.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= t.length; j++) {
      const cost = s[i - 1] === t[j - 1] ? 0 : 1;
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= t.length; j++) prev[j] = cur[j];
  }
  return prev[t.length];
}

export function levenshteinRatio(a: string, b: string): number {
  const s = NORM(a);
  const t = NORM(b);
  if (!s && !t) return 1;
  const dist = levenshtein(s, t);
  return 1 - dist / Math.max(s.length, t.length, 1);
}

const ORDINALS: Array<{ re: RegExp; index: number }> = [
  { re: /^(?:the\s+)?(?:first|1st|option\s*(?:one|1)|number\s*(?:one|1)|a)\b/i, index: 0 },
  { re: /^(?:the\s+)?(?:second|2nd|option\s*(?:two|2)|number\s*(?:two|2)|b)\b/i, index: 1 },
  { re: /^(?:the\s+)?(?:third|3rd|option\s*(?:three|3)|number\s*(?:three|3)|c)\b/i, index: 2 },
  { re: /^(?:the\s+)?(?:fourth|4th|option\s*(?:four|4)|number\s*(?:four|4)|d)\b/i, index: 3 },
  { re: /^(?:the\s+)?(?:fifth|5th|option\s*(?:five|5)|number\s*(?:five|5)|e)\b/i, index: 4 },
];

function stripFiller(raw: string): string {
  return NORM(raw)
    .replace(/^(?:it'?s|its|their|they'?re|the|a|an|please|um|uh|so)\s+/g, "")
    .replace(/\s+(?:please|thanks|thank you)$/g, "")
    .trim();
}

function bestAliasScore(heard: string, aliases: string[]): { score: number; via: ChoiceCandidate["via"] } {
  let best = 0;
  let via: ChoiceCandidate["via"] = "fuzzy";
  const h = NORM(heard);
  const hMeta = metaphoneKey(h);
  const hSound = soundex(h);
  for (const alias of aliases) {
    if (!alias) continue;
    if (alias === h) return { score: 1, via: "exact" };
    // Token overlap: "mail boy" → tokens include alias "mail" / "boy"
    const tokens = h.split(" ").filter(Boolean);
    if (tokens.includes(alias) && alias.length >= 1) {
      const score = alias.length <= 2 ? 0.9 : 0.96;
      if (score > best) {
        best = score;
        via = "alias";
      }
    }
    // Heard contains the alias as a whole word / substantial chunk ("mail boy" ⊃ "mail")
    if (alias.length >= 2 && (h.includes(` ${alias} `) || h.startsWith(`${alias} `) || h.endsWith(` ${alias}`) || h === alias)) {
      const score = 0.94;
      if (score > best) {
        best = score;
        via = "alias";
      }
    }
    // Alias contains heard only when heard is a real prefix/suffix of the alias (avoid female⊃mail)
    if (
      h.length >= 3
      && alias.length > h.length
      && (alias.startsWith(h) || alias.endsWith(h))
      && h.length / alias.length >= 0.7
    ) {
      const score = 0.88;
      if (score > best) {
        best = score;
        via = "alias";
      }
    }
    const ratio = levenshteinRatio(h, alias);
    if (ratio >= 0.78 && ratio > best) {
      best = ratio * 0.95;
      via = "fuzzy";
    }
    if (hMeta && hMeta === metaphoneKey(alias)) {
      const score = 0.84 + 0.1 * ratio;
      if (score > best) {
        best = score;
        via = "phonetic";
      }
    }
    if (hSound && hSound === soundex(alias)) {
      const score = 0.8 + 0.12 * ratio;
      if (score > best) {
        best = score;
        via = "phonetic";
      }
    }
  }
  return { score: best, via };
}

/**
 * Resolve spoken/typed text to one of the field's options.
 * confidence: >=0.8 accept; 0.5–0.8 confirm; <0.5 no match.
 */
export function resolveChoice(raw: string, options: ChoiceOption[]): ChoiceResolveResult {
  const heard = String(raw || "").trim();
  const normalized = stripFiller(heard);
  if (!normalized || !options?.length) {
    return { option: null, confidence: 0, candidates: [], normalized, heard };
  }

  // Ordinals / letters against the option list order
  for (const ord of ORDINALS) {
    if (ord.re.test(normalized) && ord.index < options.length) {
      const option = options[ord.index];
      return {
        option,
        confidence: 0.92,
        candidates: [{ option, score: 0.92, via: "ordinal" }],
        normalized,
        heard,
      };
    }
  }

  const scored: ChoiceCandidate[] = options.map((option) => {
    const aliases = labelAliases(option);
    // Exact first
    if (aliases.includes(normalized) || NORM(option.label) === normalized || NORM(option.value) === normalized) {
      return { option, score: 1, via: "exact" as const };
    }
    const { score, via } = bestAliasScore(normalized, aliases);
    return { option, score, via };
  });

  scored.sort((a, b) => b.score - a.score);
  const top = scored[0];
  const second = scored[1];
  let confidence = top?.score || 0;

  // Ambiguous: two strong close scores → force confirm band (skip when top is exact/near-exact)
  if (
    top
    && second
    && top.score < 0.95
    && top.score >= 0.75
    && second.score >= 0.75
    && Math.abs(top.score - second.score) < 0.08
  ) {
    confidence = Math.min(confidence, 0.72);
  }

  if (confidence < 0.5) {
    return { option: null, confidence, candidates: scored.filter((c) => c.score > 0.2).slice(0, 4), normalized, heard };
  }

  return {
    option: top.option,
    confidence,
    candidates: scored.slice(0, 4),
    normalized,
    heard,
  };
}

/** Phrases to bias STT (labels + common aliases). */
export function choiceBiasPhrases(options: ChoiceOption[]): string[] {
  const out: string[] = [];
  for (const opt of options) {
    out.push(opt.label, opt.value);
    for (const a of labelAliases(opt).slice(0, 8)) out.push(a);
  }
  return Array.from(new Set(out.map((s) => String(s || "").trim()).filter((s) => s.length > 0)));
}

export type ChoiceMissKind = "hint" | "buttons" | "confirm";

export type ChoiceMissLogEntry = {
  at: number;
  fieldKey: string;
  fieldLabel: string;
  transcript: string;
  normalized: string;
  confidence: number;
};

const _unresolvedMisses: ChoiceMissLogEntry[] = [];
const MAX_MISS_LOG = 200;

/** Log every raw STT transcript that fails to resolve to an option. */
export function recordUnresolvedChoiceMiss(entry: Omit<ChoiceMissLogEntry, "at">): void {
  _unresolvedMisses.push({ ...entry, at: Date.now() });
  if (_unresolvedMisses.length > MAX_MISS_LOG) _unresolvedMisses.splice(0, _unresolvedMisses.length - MAX_MISS_LOG);
  try {
    if (
      (typeof window !== "undefined" && (window as any).__VEDA_DEBUG__)
      || (typeof localStorage !== "undefined" && localStorage.getItem("vedaDebug") === "1")
    ) {
      console.info("[VEDA-CHOICE-MISS]", entry);
    }
  } catch { /* */ }
}

export function getChoiceMisses(): ChoiceMissLogEntry[] {
  return _unresolvedMisses.slice();
}

export function clearChoiceMisses(): void {
  _unresolvedMisses.length = 0;
}

/** Console helper: __vedaDebugMisses() */
export function installVedaChoiceDebug(): void {
  if (typeof window === "undefined") return;
  (window as any).__vedaDebugMisses = () => getChoiceMisses();
  (window as any).__vedaClearChoiceMisses = () => clearChoiceMisses();
}

export function isClosedChoiceField(field: { type?: string; options?: ChoiceOption[] } | null | undefined): boolean {
  if (!field?.options?.length) return false;
  const t = String(field.type || "select");
  return t === "select" || t === "radio" || t === "checkbox";
}

/** Adaptive silence for guided listen. */
export function silenceMsForGuidedField(
  field: { type?: string; options?: ChoiceOption[] } | null | undefined,
): number {
  if (!field) return SILENCE_MS_FREE_TEXT;
  if (isClosedChoiceField(field)) return SILENCE_MS_CHOICE;
  if (field.type === "number") return SILENCE_MS_CHOICE;
  return SILENCE_MS_FREE_TEXT;
}

/** Buttons at first ask: all options when <= CHOICE_FIRST_ASK_BUTTON_MAX. */
export function quickRepliesForFirstAsk(options: ChoiceOption[] | undefined | null): ChoiceOption[] {
  if (!options?.length) return [];
  if (options.length <= CHOICE_FIRST_ASK_BUTTON_MAX) return options.map((o) => ({ ...o }));
  return [];
}

export function buildChoiceMissAsk(opts: {
  fieldLabel: string;
  options: ChoiceOption[];
  heard: string;
  missCount: number;
  softOption?: ChoiceOption | null;
  /** Ranked candidates from resolveChoice (for long lists on miss). */
  topCandidates?: ChoiceOption[] | null;
  previousAsk?: string | null;
}): { ask: string; kind: ChoiceMissKind; quickReplies: ChoiceOption[] } {
  const labels = opts.options.map((o) => o.label);
  const list = labels.join(" or ");
  const heard = opts.heard.trim() || "that";
  const soft = opts.softOption;
  const shortList = opts.options.length <= CHOICE_FIRST_ASK_BUTTON_MAX;

  let ask: string;
  let kind: ChoiceMissKind;
  let quickReplies: ChoiceOption[];

  if (soft) {
    ask = `I heard "${heard}". Did you mean ${soft.label}?`;
    kind = "confirm";
    quickReplies = [
      { ...soft },
      { value: CHOICE_OTHER_VALUE, label: CHOICE_OTHER_LABEL },
    ];
  } else if (opts.missCount <= 1) {
    ask = `I heard "${heard}". Do you mean ${list}?`;
    kind = "hint";
    if (shortList) {
      quickReplies = opts.options.map((o) => ({ ...o }));
    } else {
      const tops = (opts.topCandidates || []).slice(0, 3);
      quickReplies = tops.length ? tops : opts.options.slice(0, 3);
      ask = `I heard "${heard}". Closest matches: ${quickReplies.map((o) => o.label).join(", ")}. Or say skip.`;
      kind = "buttons";
    }
  } else {
    if (shortList) {
      quickReplies = opts.options.map((o) => ({ ...o }));
      ask = `You can also tap one — ${list}. Or say skip or change field.`;
    } else {
      const tops = (opts.topCandidates || []).slice(0, 3);
      quickReplies = tops.length ? tops : opts.options.slice(0, 3);
      ask = `You can also tap one of: ${quickReplies.map((o) => o.label).join(", ")}. Or say skip or change field.`;
    }
    kind = "buttons";
  }

  // Never repeat the identical message twice in a row
  if (opts.previousAsk && NORM(opts.previousAsk) === NORM(ask)) {
    if (kind === "hint" || kind === "confirm") {
      ask = shortList
        ? `Please pick ${list}. You can also say skip.`
        : `Still need ${opts.fieldLabel.toLowerCase()} — tap a suggestion, or say skip.`;
      kind = "buttons";
      if (!quickReplies.length) {
        quickReplies = shortList
          ? opts.options.map((o) => ({ ...o }))
          : (opts.topCandidates || opts.options).slice(0, 3);
      }
    } else {
      ask = `Still need ${opts.fieldLabel.toLowerCase()}: tap a choice, or say skip.`;
    }
  }

  return { ask, kind, quickReplies };
}

/** Apply optional SpeechRecognition grammar / phrase bias. No-op when unsupported. */
export function applySpeechChoiceBias(recognition: any, options: ChoiceOption[] | undefined | null): void {
  if (!recognition || !options?.length) return;
  const phrases = choiceBiasPhrases(options);
  try {
    // Chromium experimental SpeechRecognitionPhrase / phrases
    if (Array.isArray((recognition as any).phrases) || "phrases" in recognition) {
      (recognition as any).phrases = phrases.map((p) => ({ phrase: p, boost: 5 }));
    }
  } catch { /* optional */ }

  try {
    const SGL =
      (typeof window !== "undefined" && ((window as any).SpeechGrammarList || (window as any).webkitSpeechGrammarList)) ||
      null;
    if (!SGL) return;
    const list = new SGL();
    const body = phrases
      .map((p) => p.replace(/[^a-zA-Z0-9 ]/g, " ").trim())
      .filter(Boolean)
      .slice(0, 40)
      .join(" | ");
    if (!body) return;
    const grammar = `#JSGF V1.0; grammar veda_choices; public <choice> = ${body} ;`;
    if (typeof list.addFromString === "function") list.addFromString(grammar, 1);
    recognition.grammars = list;
  } catch { /* optional — do not depend on biasing */ }
}
