export type VoiceAccessMode = "standard" | "personal" | "restricted";

export type AssistantIdentity = {
  agentName: string;
  aliases: string[];
  speakingVoice: string;
  voiceAccessMode: VoiceAccessMode;
  continuousListening: boolean;
  allowInterruptions: boolean;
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
  aliases: [],
  speakingVoice: "",
  voiceAccessMode: "standard",
  continuousListening: true,
  allowInterruptions: true,
};

let current: AssistantIdentity = { ...DEFAULT_ASSISTANT };

export function getAssistantIdentity(): AssistantIdentity {
  return current;
}

export function getAssistantName(): string {
  return current.agentName || "Veda";
}

export function setAssistantIdentity(next: Partial<AssistantIdentity> | null | undefined): AssistantIdentity {
  const name = sanitizeName(next?.agentName) || "Veda";
  current = {
    agentName: name,
    aliases: sanitizeAliases(next?.aliases, name),
    speakingVoice: String(next?.speakingVoice || "").slice(0, 80),
    voiceAccessMode: normalizeMode(next?.voiceAccessMode),
    continuousListening: next?.continuousListening !== false,
    allowInterruptions: next?.allowInterruptions !== false,
  };
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("ai-assistant-config", { detail: current }));
  }
  return current;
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

function normalizeMode(value: unknown): VoiceAccessMode {
  return value === "personal" || value === "restricted" ? value : "standard";
}

function escapeRe(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function expandTerm(term: string): string[] {
  const spaced = term.toLowerCase().replace(/[-_]/g, " ").replace(/\s+/g, " ").trim();
  const tight = spaced.replace(/\s+/g, "");
  return [...new Set([spaced, tight])].filter((item) => item.length >= 2);
}

export function wakeTerms(identity: AssistantIdentity = current): string[] {
  const name = identity.agentName.toLowerCase();
  const terms = new Set<string>(expandTerm(name));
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

/** Wake word anywhere in the sentence. Remainder is the command. */
export function matchAssistantWake(raw: string, identity: AssistantIdentity = current): { hit: boolean; followOn?: string } {
  const t = String(raw || "").toLowerCase().replace(/[-_]/g, " ").replace(/[^\w\s']/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return { hit: false };
  if (identity.agentName.toLowerCase() === "veda" && VEDA_BARE_ONLY_RE.test(t)) return { hit: true };
  const re = wakePattern(identity);
  if (!re.test(t)) return { hit: false };
  re.lastIndex = 0;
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
  if (!text || identity.agentName.trim().toLowerCase() === "veda") return text;
  const terms = [identity.agentName, ...identity.aliases]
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
