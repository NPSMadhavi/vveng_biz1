export type VoiceAccessMode = "standard" | "personal" | "restricted";

export type AssistantIdentity = {
  agentName: string;
  /** What wakes the assistant, e.g. "Hey Veda". Empty means "Hey <agentName>". */
  wakeWord?: string;
  aliases: string[];
  speakingVoice: string;
  voiceAccessMode: VoiceAccessMode;
  continuousListening: boolean;
  allowInterruptions: boolean;
  /** How long the user may pause before their words are taken as finished (ms). Company setting. */
  endOfSpeechMs?: number;
  /** The server's agent engine is on (VEDA_BRAIN=engine): every message goes to it, no browser shortcuts. */
  agentBrain?: boolean;
};

const VEDA_ALIASES = [
  "veda", "veeda", "vida", "vita", "veta", "veja", "beda", "vetta", "weda", "weeder",
  "veeder", "vader", "vedaah", "vedaa", "vedas", "vedha", "veyda", "veida", "vada", "wada",
  // A soft, once-said "Veda" often comes back as these.
  "beeda", "bheda", "wayda",
];

/** Ordinary words a quiet "Veda" is heard as: a wake only when said on their own. */
const VEDA_BARE_ONLY_RE = /^(?:(?:hey|hi|hello|ok|okay)\s+)?(?:weather|whether|wait\s+a)(?:\s+(?:weather|whether))*$/i;

export const DEFAULT_ASSISTANT: AssistantIdentity = {
  agentName: "Veda",
  wakeWord: "",
  aliases: [],
  speakingVoice: "",
  voiceAccessMode: "standard",
  continuousListening: true,
  allowInterruptions: true,
  endOfSpeechMs: 1400,
  agentBrain: false,
};

/** True when the agent engine decides every turn: browser shortcuts must stand aside. */
export function agentBrainOn(): boolean {
  return Boolean(current.agentBrain);
}

let current: AssistantIdentity = { ...DEFAULT_ASSISTANT };

export function getAssistantIdentity(): AssistantIdentity {
  return current;
}

/**
 * The assistant's name for words said or written outside React (banners, wake words, errors): the
 * same name the header shows. Before the settings load that is the remembered name, never a stray
 * built-in "Veda" while the header already says "Shekar".
 */
export function getAssistantName(): string {
  if (identityLoaded) return current.agentName || DEFAULT_ASSISTANT.agentName;
  return rememberedAgentName() || current.agentName || DEFAULT_ASSISTANT.agentName;
}

// The company's chosen speaking voice, kept in the browser: after a page reload the first words
// (the wake greeting, a quick reply) are spoken in it before the settings have loaded again.
const SPEAKING_VOICE_KEY = "veda_speaking_voice";
const REMOVED_VOICES = new Set(["en-US-female-nicole"]);
let identityLoaded = false;

/** The speaking voice to use now: the loaded settings', or the one remembered from last time. */
export function currentSpeakingVoice(): string {
  const v = identityLoaded ? current.speakingVoice : (current.speakingVoice || rememberedSpeakingVoice());
  return REMOVED_VOICES.has(v) ? "" : v;
}

function rememberedSpeakingVoice(): string {
  try {
    return typeof localStorage !== "undefined" ? String(localStorage.getItem(SPEAKING_VOICE_KEY) || "").slice(0, 80) : "";
  } catch {
    return "";
  }
}

// The assistant's name, kept in the browser per user and company, so a page reload shows the
// chosen name ("Shekar", "Maya") at once instead of flashing the built-in "Veda" for a moment.
const AGENT_NAME_KEY = "veda_agent_name";
/** Shown while the settings load when no name is remembered yet (never the built-in "Veda"). */
export const LOADING_ASSISTANT_NAME = "Assistant";
let nameScope = "";

/** Who is signed in where: names are remembered per user and company. */
export function setAssistantScope(userId: unknown, companyId: unknown): void {
  nameScope = userId != null && userId !== "" && companyId != null && companyId !== "" ? `${userId}:${companyId}` : "";
}

/** The name saved for this user and company (or the last one used in this browser), "" if none. */
export function rememberedAgentName(scope: string = nameScope): string {
  try {
    if (typeof localStorage === "undefined") return "";
    const scoped = scope ? localStorage.getItem(`${AGENT_NAME_KEY}:${scope}`) : null;
    return sanitizeName(scoped || (scope ? "" : localStorage.getItem(AGENT_NAME_KEY)) || "");
  } catch {
    return "";
  }
}

function rememberAgentName(name: string): void {
  try {
    if (typeof localStorage === "undefined" || !name) return;
    localStorage.setItem(AGENT_NAME_KEY, name);
    if (nameScope) localStorage.setItem(`${AGENT_NAME_KEY}:${nameScope}`, name);
  } catch { /* private mode */ }
}

/** Has the company's assistant setting arrived from the server yet? */
export function assistantIdentityLoaded(): boolean {
  return identityLoaded;
}

/**
 * The identity to start with before the settings load: the remembered name (so wake words and the
 * header use it at once), else the defaults. For display, agentName is "" when nothing is
 * remembered: the header then shows the neutral LOADING_ASSISTANT_NAME, never "Veda".
 */
export function startupIdentity(scope: string = nameScope): AssistantIdentity {
  const remembered = rememberedAgentName(scope);
  if (remembered) {
    current = { ...current, agentName: remembered, aliases: sanitizeAliases(current.aliases, remembered) };
  }
  return { ...DEFAULT_ASSISTANT, agentName: remembered };
}

/** The name to show now: the loaded one, the remembered one, or a neutral word while loading. */
export function displayAssistantName(contextName?: string): string {
  if (identityLoaded) return current.agentName || DEFAULT_ASSISTANT.agentName;
  return sanitizeName(contextName) || rememberedAgentName() || LOADING_ASSISTANT_NAME;
}

export function setAssistantIdentity(next: Partial<AssistantIdentity> | null | undefined): AssistantIdentity {
  // The built-in defaults (before the company's settings load) are not a choice: keep the memory.
  const fromServer = Boolean(next) && next !== DEFAULT_ASSISTANT;
  // An update without a name (a voices-only answer) keeps the name already chosen.
  const name = sanitizeName(next?.agentName)
    || (fromServer && identityLoaded ? current.agentName : "")
    || DEFAULT_ASSISTANT.agentName;
  current = {
    agentName: name,
    wakeWord: sanitizeName(next?.wakeWord).slice(0, 60),
    aliases: sanitizeAliases(next?.aliases, name),
    speakingVoice: String(next?.speakingVoice || "").slice(0, 80),
    voiceAccessMode: normalizeMode(next?.voiceAccessMode),
    continuousListening: next?.continuousListening !== false,
    allowInterruptions: next?.allowInterruptions !== false,
    endOfSpeechMs: normalizeEndOfSpeechMs(next?.endOfSpeechMs, current?.endOfSpeechMs),
    agentBrain: typeof next?.agentBrain === "boolean" ? next.agentBrain : Boolean(current.agentBrain),
  };
  identityLoaded = fromServer;
  if (fromServer) rememberAgentName(current.agentName);
  if (fromServer && typeof next?.speakingVoice === "string") {
    try { localStorage.setItem(SPEAKING_VOICE_KEY, current.speakingVoice); } catch { /* private mode */ }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("ai-assistant-config", { detail: current }));
  }
  return current;
}

function normalizeEndOfSpeechMs(value: unknown, fallback?: unknown): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    const f = Number(fallback);
    return Number.isFinite(f) && f > 0 ? normalizeEndOfSpeechMs(f) : DEFAULT_ASSISTANT.endOfSpeechMs!;
  }
  return Math.round(Math.min(4000, Math.max(600, n)));
}

export function sanitizeName(value: unknown): string {
  const name = String(value || "").replace(/[^\p{L}\p{N} '\-]/gu, "").replace(/\s+/g, " ").trim();
  return name.slice(0, 40);
}

function sanitizeAliases(value: unknown, name: string): string[] {
  const list = Array.isArray(value) ? value : String(value || "").split(",");
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const alias = sanitizeName(item).toLowerCase();
    if (!alias || alias === name.toLowerCase() || seen.has(alias)) continue;
    seen.add(alias);
    out.push(alias);
    if (out.length >= 12) break;
  }
  return out;
}

/** The voice lock was removed: any voice may give spoken commands, whatever was saved before. */
function normalizeMode(_value: unknown): VoiceAccessMode {
  return "standard";
}

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function expandTerm(term: string): string[] {
  const spaced = term.toLowerCase().replace(/[-_]/g, " ").replace(/\s+/g, " ").trim();
  const tight = spaced.replace(/\s+/g, "");
  return [...new Set([spaced, tight])].filter((item) => item.length >= 2);
}

/** The wake word shown in settings: the saved one, or "Hey <name>". */
/**
 * The wake word after the assistant is renamed in Settings. A wake word that is just the name
 * ("maya") or "Hey <name>" follows the new name in the same form ("nova", "Hey nova"); one the
 * admin chose themselves ("Computer") stays as it is.
 */
export function followWakeWord(prevName: string, prevWakeWord: string, nextName: string): string {
  const wake = String(prevWakeWord || "").trim();
  const old = String(prevName || "").trim().toLowerCase();
  const next = String(nextName || "").trim();
  if (!wake) return next; // emptied with the name a moment ago: it follows the name as typed
  const m = /^((?:hey|hi|hello|ok|okay)\s+)?(.*)$/i.exec(wake);
  const greeting = m?.[1] || "";
  const core = (m?.[2] || "").trim().toLowerCase();
  if (core !== old) return prevWakeWord;
  if (!next) return ""; // the name was cleared: the wake word empties with it (placeholder shows the default)
  return `${greeting}${next}`;
}

export function displayWakeWord(identity: AssistantIdentity = current): string {
  return (identity.wakeWord || "").trim() || `Hey ${identity.agentName || DEFAULT_ASSISTANT.agentName}`;
}

/** "Hey Jarvis" → "jarvis": the greeting part is optional when speaking. */
function wakeWordCore(wakeWord: string | undefined): string {
  return String(wakeWord || "").toLowerCase().replace(/^(?:(?:hey|hi|hello|ok|okay|yo|oye)\s+)+/, "").trim();
}

export function wakeTerms(identity: AssistantIdentity = current): string[] {
  const name = identity.agentName.toLowerCase();
  const terms = new Set<string>(expandTerm(name));
  const core = wakeWordCore(identity.wakeWord);
  if (core) for (const term of expandTerm(core)) terms.add(term);
  for (const alias of identity.aliases) {
    for (const term of expandTerm(alias)) terms.add(term);
  }
  if (name === "veda") {
    for (const alias of VEDA_ALIASES) terms.add(alias);
    terms.add("agent");
    terms.add("assistant");
  }
  return [...terms];
}

function wakePattern(identity: AssistantIdentity = current): RegExp {
  const terms = wakeTerms(identity).map(escapeRe).sort((a, b) => b.length - a.length);
  const body = terms.join("|");
  return new RegExp(`\\b(?:hey|hi|hello|ok|okay|yo|oye)?\\s*(?:${body})\\b`, "i");
}

/**
 * Rough sound of a word, so recognition spellings of one name compare equal:
 * "maya" / "maaya" / "maia" / "mayya" → "maia"; "nova" / "noeva" stay close.
 */
export function soundKey(word: string): string {
  return String(word || "")
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/ph/g, "f")
    .replace(/w/g, "v")
    .replace(/y/g, "i")
    .replace(/(?<=[^aeiou])h|h$/g, "")
    .replace(/(.)\1+/g, "$1");
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = keep;
    }
  }
  return row[b.length];
}

function consonants(key: string): string {
  return key.replace(/[aeiou]/g, "");
}

/** Words that may come right before her name when she is being spoken to. */
const ADDRESS_LEAD = /^(?:hey|hi|hello|ok|okay|yo|oye|please|um|uh|said|so|and|then|now|well|right)$/;

const GREETING_WORD =/^(?:hey|hi|hello|ok|okay|yo|oye|please|um|uh)$/;

/**
 * Speech recognition spells a custom name many ways ("maya" → "mayaa", "maia", "maa ya"). At the
 * very start of what was said (after "hey"/"ok"), accept a word — or two words run together —
 * that sounds like the name or wake word. Only at the start, so a sentence that merely contains
 * a similar word does not wake her. Returns how many words were the name, or 0.
 */
function fuzzyWakeAtStart(words: string[], identity: AssistantIdentity): { at: number; len: number } | null {
  const targets = [identity.agentName, wakeWordCore(identity.wakeWord), ...identity.aliases]
    .map((t) => soundKey(t.replace(/\s+/g, "")))
    .filter((k) => k.length >= 3);
  if (!targets.length) return null;
  let at = 0;
  while (at < words.length && at < 2 && GREETING_WORD.test(words[at])) at++;
  for (const len of [1, 2]) {
    if (at + len > words.length) continue;
    const heard = soundKey(words.slice(at, at + len).join(""));
    if (heard.length < 3) continue;
    for (const target of targets) {
      if (heard === target) return { at, len };
      // One word may differ from a longer name by one vowel ("veeda", "nuva") — same consonants,
      // not shorter ("may" is not "maya", "mary" is not "maya").
      if (len === 1 && target.length >= 4 && heard.length >= target.length
        && consonants(heard) === consonants(target) && editDistance(heard, target) <= 1) return { at, len };
      // A longer name heard with its vowels swapped ("shekar" → "shaker", "seeker"): same consonants
      // in the same places, same length. Not for short names, where that is too loose.
      if (len === 1 && heard.length === target.length && consonants(target).length >= 3
        && consonants(heard) === consonants(target)
        && [...heard].every((c, i) => c === target[i] || (/[aeiou]/.test(c) && /[aeiou]/.test(target[i])))) return { at, len };
    }
  }
  return null;
}

/** Wake word anywhere in the sentence. Remainder is the command. */
export function matchAssistantWake(raw: string, identity: AssistantIdentity = current): { hit: boolean; followOn?: string } {
  const t = String(raw || "").toLowerCase().replace(/[-_]/g, " ").replace(/[^\w\s']/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return { hit: false };
  if (identity.agentName.toLowerCase() === "veda" && VEDA_BARE_ONLY_RE.test(t)) return { hit: true };
  const re = wakePattern(identity);
  if (!re.test(t)) {
    const words = t.split(" ");
    const fuzzy = fuzzyWakeAtStart(words, identity);
    if (!fuzzy) return { hit: false };
    const follow = words.slice(fuzzy.at + fuzzy.len).join(" ").replace(/^(?:please|um|uh)\s+/, "").trim();
    return { hit: true, followOn: follow.length > 1 ? follow : undefined };
  }
  // Her name inside a request ("open shekar traders", "open agent list") is data, not her being
  // addressed: keep the whole sentence as the command. Addressed means at the start, after a
  // filler ("i said veda open …"), or at the end ("close veda").
  const m = wakePattern(identity).exec(t)!;
  const before = t.slice(0, m.index).trim();
  const after = t.slice(m.index + m[0].length).trim();
  if (before && after) {
    if (!ADDRESS_LEAD.test(before.split(" ").pop() || "")) return { hit: true, followOn: t };
    // "i said veda open projects": what came before her name was not the command.
    return { hit: true, followOn: after.replace(/^(?:please|um|uh)\s+/, "").trim() || undefined };
  }
  let follow = t.replace(wakePattern(identity), " ").replace(/\s+/g, " ").trim();
  follow = follow.replace(/^(hey|hi|hello|ok|okay|please|um|uh|yo|oye)\s+/i, "").trim();
  const names = wakeTerms(identity).join("|");
  follow = follow.replace(new RegExp(`^(?:${names})\\s+`, "i"), "").trim();
  return { hit: true, followOn: follow.length > 1 ? follow : undefined };
}

/**
 * For command matching only: the company's assistant name and its aliases become "veda", the
 * word every built-in voice/command pattern listens for ("close Nova", "Nova stop",
 * "Nova, open invoices"). What the user sees and hears keeps the real name.
 */
export function canonicalAssistantText(raw: string, identity: AssistantIdentity = current): string {
  const text = String(raw || "");
  const core = wakeWordCore(identity.wakeWord);
  if (!text || (identity.agentName.trim().toLowerCase() === "veda" && (!core || core === "veda"))) return text;
  const terms = [identity.agentName, ...identity.aliases, core]
    .map((t) => t.trim())
    .filter((t) => t.length >= 2)
    .sort((a, b) => b.length - a.length)
    .map((t) => escapeRe(t).replace(/[-_\s]+/g, "[-_\\s]*"));
  if (!terms.length) return text;
  const name = `(?:${terms.join("|")})(?![\\p{L}\\p{N}])`;
  // Only where the user is addressing her: at the start ("Nova, open invoices", "hey Nova",
  // "Nova Nova") and right after stop/close ("close Nova", "stop Nova"). Inside a sentence the
  // name is data — "open customer Nova Tech" must keep "Nova".
  const lead = new RegExp(`^(\\s*(?:(?:hey|hi|hello|ok|okay|yo|oye|please)[,\\s]+)*)${name}`, "iu");
  let out = text;
  for (let i = 0; i < 3 && lead.test(out); i++) {
    out = out.replace(lead, "$1veda");
    // "Nova Nova …": also swap a repeat right after the first
    const again = new RegExp(`^(\\s*(?:(?:hey|hi|hello|ok|okay|yo|oye|please)[,\\s]+)*(?:veda[,.!?\\s]+)+)${name}`, "iu");
    if (!again.test(out)) break;
    out = out.replace(again, "$1veda");
  }
  return out.replace(new RegExp(`(\\b(?:stop|close|hide|minimi[sz]e)\\s+)${name}`, "giu"), "$1veda");
}

export function isAssistantWake(raw: string, identity: AssistantIdentity = current): boolean {
  return matchAssistantWake(raw, identity).hit;
}

export function stripAssistantWake(raw: string, identity: AssistantIdentity = current): string {
  return matchAssistantWake(raw, identity).followOn || "";
}
