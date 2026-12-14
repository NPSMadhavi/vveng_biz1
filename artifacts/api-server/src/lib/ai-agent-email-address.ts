/**
 * Recipient addresses the model passes to sendDocumentEmail, cleaned up the way a person would
 * read them: voice and typing slips ("isayipavankumar3 gmailx", "ravi at gmail dot com",
 * "ravi@gmail") become real addresses. Anything still not an address is left for the caller to
 * reject, so the user is asked again instead of an email going to a guessed address.
 */
const PROVIDERS = "gmail|yahoo|outlook|hotmail|icloud|live|proton|protonmail|zoho|rediffmail|netopsys";

export function normalizeEmailAddress(raw: unknown): string {
  let t = String(raw ?? "").trim().toLowerCase().replace(/^mailto:/, "");
  t = t.replace(/\s+(?:at\s+the\s+rate(?:\s+of)?|at)\s+/g, "@").replace(/\s*\b(?:dot|point)\b\s*/g, ".");
  // "name gmailx" / "name gmail com": the "@" was lost.
  const lost = t.match(new RegExp(`^([a-z0-9._%+-]+)\\s+(${PROVIDERS})(?:x|\\.?com)?$`));
  if (lost) return `${lost[1]}@${lost[2]}.com`;
  t = t.replace(/\s+/g, "");
  // "name@gmailx", "name@gmail", "name@gmailcom" → name@gmail.com.
  const provider = t.match(new RegExp(`^([^@]+)@(${PROVIDERS})(?:x|com)?$`));
  if (provider) return `${provider[1]}@${provider[2]}.com`;
  return t;
}

export function isEmailAddress(s: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
}
