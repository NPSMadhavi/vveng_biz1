export type VoiceAccessMode = "standard" | "personal" | "restricted";

export type AssistantIdentity = {
  agentName: string;
  aliases: string[];
  speakingVoice: string;
  voiceAccessMode: VoiceAccessMode;
  continuousListening: boolean;
  allowInterruptions: boolean;
};

const DEFAULT_PHONETIC_VARIANTS: Record<string, string[]> = {
  "ai agent": [
    "ai agent", "a i agent", "eye agent", "hi agent", "hey agent",
    "the ai agent", "agent", "assistant", "the assistant", "ai assistant",
  ],
  maya: ["maya", "maia", "mya", "miya", "mayah", "miah"],
  veda: [
    "veda", "veeda", "vida", "vita", "veta", "veja", "beda", "vetta", "weda",
    "weeder", "veeder", "vader", "vedaah", "vedaa", "vedas", "vedha", "veyda",
    "veida", "vada", "wada", "beeda", "bheda", "wayda",
  ],
};

/** Generate configurable + common phonetic/STT variants for any assistant name. */
export function phoneticVariantsForName(rawName: string): string[] {
  const norm = rawName.toLowerCase().replace(/[-_]/g, " ").replace(/\s+/g, " ").trim();
  if (!norm) return [];
  const out = new Set<string>(expandTerm(norm));
  const preset = DEFAULT_PHONETIC_VARIANTS[norm];
  if (preset) {
    for (const p of preset) {
      for (const e of expandTerm(p)) out.add(e);
    }
  }
  // Systematic single-step STT confusion substitutions for single-word names
  const words = norm.split(/\s+/);
  if (words.length === 1 && norm.length >= 3) {
    const subs: Array<[RegExp, string]> = [
      [/ee/g, "i"],
      [/i/g, "ee"],
      [/y/g, "i"],
      [/ph/g, "f"],
      [/th/g, "t"],
      [/dh/g, "d"],
      [/v/g, "w"],
      [/^w/, "v"],
      [/aa/g, "a"],
      [/([a-z])\1+/g, "$1"],
    ];
    for (const [pat, rep] of subs) {
      const candidate = norm.replace(pat, rep);
      if (candidate.length >= 2) out.add(candidate);
    }
  }
  return [...out];
}

export const DEFAULT_ASSISTANT: AssistantIdentity = {
  agentName: "AI Agent",
  aliases: ["ai agent", "agent", "assistant"],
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
  return current.agentName || "AI Agent";
}

export function setAssistantIdentity(next: Partial<AssistantIdentity> | null | undefined): AssistantIdentity {
  const name = sanitizeName(next?.agentName) || "AI Agent";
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
  const name = (identity.agentName || "AI Agent").toLowerCase();
  const terms = new Set<string>(phoneticVariantsForName(name));
  for (const alias of identity.aliases || []) {
    for (const term of phoneticVariantsForName(alias)) terms.add(term);
  }
  if (name === "ai agent" || name === "the ai agent") {
    for (const t of DEFAULT_PHONETIC_VARIANTS["ai agent"]) terms.add(t);
  }
  return [...terms].filter((item) => item.length >= 2);
}

function wakePattern(identity: AssistantIdentity = current): RegExp {
  const terms = wakeTerms(identity).map(escapeRe).sort((a, b) => b.length - a.length);
  const body = terms.join("|");
  return new RegExp(`\\b(?:(?:hey|hi|hello|ok|okay|yo|oye|the)\\s+)*(?:${body})\\b`, "i");
}

/** Wake word anywhere in the sentence. Remainder is the command. */
export function matchAssistantWake(raw: string, identity: AssistantIdentity = current): { hit: boolean; followOn?: string } {
  const t = String(raw || "").toLowerCase().replace(/[-_]/g, " ").replace(/[^\w\s']/g, " ").replace(/\s+/g, " ").trim();
  if (!t) return { hit: false };
  const re = wakePattern(identity);
  if (!re.test(t)) return { hit: false };
  re.lastIndex = 0;
  let follow = t.replace(wakePattern(identity), " ").replace(/\s+/g, " ").trim();
  follow = follow.replace(/^(?:hey|hi|hello|ok|okay|please|um|uh|yo|oye|to|ask|tell)\s+/i, "").trim();
  const names = wakeTerms(identity).map(escapeRe).sort((a, b) => b.length - a.length).join("|");
  if (names) {
    follow = follow.replace(new RegExp(`^(?:(?:the)\\s+)?(?:${names})\\s+`, "i"), "").trim();
  }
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
