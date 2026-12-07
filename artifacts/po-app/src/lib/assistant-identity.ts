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
];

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
  const re = wakePattern(identity);
  if (!re.test(t)) return { hit: false };
  re.lastIndex = 0;
  let follow = t.replace(wakePattern(identity), " ").replace(/\s+/g, " ").trim();
  follow = follow.replace(/^(hey|hi|hello|ok|okay|please|um|uh|yo|oye)\s+/i, "").trim();
  const names = wakeTerms(identity).join("|");
  follow = follow.replace(new RegExp(`^(?:${names})\\s+`, "i"), "").trim();
  return { hit: true, followOn: follow.length > 1 ? follow : undefined };
}

export function isAssistantWake(raw: string, identity: AssistantIdentity = current): boolean {
  return matchAssistantWake(raw, identity).hit;
}

export function stripAssistantWake(raw: string, identity: AssistantIdentity = current): string {
  return matchAssistantWake(raw, identity).followOn || "";
}
