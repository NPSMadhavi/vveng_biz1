/**
 * Build a field value from other fields, the way you'd instruct a person:
 *   "take my full name and add 688@gmail.com for my mail" → premsai688@gmail.com
 *   "use her first name plus 12 at outlook dot com"        → priya12@outlook.com
 *   "first name dot last name at company dot sg"            → prem.sai@company.sg
 */

/** Spoken email bits → written ("688 at gmail dot com" → "688@gmail.com"). */
function writtenEmailBits(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/\s+(?:at\s+the\s+rate(?:\s+of)?|at)\s+/g, "@")
    .replace(/\s+(?:dot|period|point)\s+/g, ".")
    .replace(/\s*@\s*/g, "@")
    .replace(/\s*\.\s*(?=[a-z]{2,}\b)/g, ".");
}

function slug(s: string): string {
  return String(s || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

export type ComposeResult =
  | { ok: true; value: string; from: string }
  | { ok: false; needs: "name" };

/**
 * Returns the composed email when the utterance builds it from the employee's name,
 * `{ ok:false, needs:"name" }` when it does but no name is known yet, or null when it is not such an instruction.
 */
export function composeEmailFromName(text: string, values: Record<string, unknown>): ComposeResult | null {
  const raw = String(text || "").toLowerCase();
  const namePart = /\b(first\s+name|given\s+name)\b/.test(raw) ? "first"
    : /\b(last\s+name|surname|family\s+name)\b/.test(raw) ? "last"
      : /\b(?:full\s+name|(?:my|his|her|their|the|employee'?s?|same)\s+name|name)\b/.test(raw) ? "full"
        : null;
  if (!namePart) return null;
  if (!/\b(?:add|plus|append|followed\s+by|then|with|and|combine|join|use|take|make|put|attach)\b/.test(raw)) return null;

  const written = writtenEmailBits(raw);
  const m = written.match(/([a-z0-9._+-]*)@([a-z0-9-]+(?:\.[a-z0-9-]+)+)/);
  if (!m) return null;
  // Text before "@" counts only if it has a digit ("688") or was written against the "@" ("abc@").
  // Otherwise it is just a spoken word like "with", "name" or "add".
  let extraLocal = m[1].replace(/^[._-]+/, "");
  if (extraLocal && !/\d/.test(extraLocal) && !raw.includes(`${extraLocal}@`)) extraLocal = "";
  if (/^(?:with|and|add|plus|name|the|then|use|mail|email)$/.test(extraLocal)) extraLocal = "";
  const domain = m[2].replace(/\.+$/, "");

  const fullName = String(values.name ?? values.fullName ?? values.employeeName ?? "").trim();
  if (!fullName) return { ok: false, needs: "name" };
  const parts = fullName.split(/\s+/).filter(Boolean);
  const first = slug(parts[0] || "");
  const last = slug(parts[parts.length - 1] || "");

  let local: string;
  if (/\bfirst\s+name\s+(?:dot|\.)\s+(?:last\s+name|surname)\b/.test(raw)) local = `${first}.${last}`;
  else if (/\bfirst\s+name\s+(?:underscore|_)\s+(?:last\s+name|surname)\b/.test(raw)) local = `${first}_${last}`;
  else if (namePart === "first") local = first;
  else if (namePart === "last") local = last;
  else local = slug(fullName);
  if (!local) return { ok: false, needs: "name" };

  return { ok: true, value: `${local}${extraLocal}@${domain}`, from: namePart };
}
