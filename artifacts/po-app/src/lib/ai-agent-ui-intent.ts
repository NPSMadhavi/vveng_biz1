/**
 * UI/UX requests vs ERP operations.
 * Keep in sync with artifacts/api-server/src/lib/ai-agent-ui-intent.ts
 */

export function isUiDesignRequest(text: string): boolean {
  const t = String(text || "").split("\n")[0].trim().toLowerCase();
  if (!t) return false;
  if (/\b(?:dark\s*mode|light\s*mode|theme|typography|brand\s*colou?rs?|change\s+(?:the\s+)?(?:theme|colou?rs?))\b/.test(t)) return true;
  if (/\b(?:make|improve|redesign)\b/.test(t) && /\b(?:page|layout|dashboard|screen|ui|ux)\b/.test(t)) return true;
  if (/\b(?:add|put)\b/.test(t) && /\bsearch\s*(?:field|box)\b/.test(t)) return true;
  if (/\b(?:add|put)\b/.test(t) && /\b(?:column|chart|card|widget)\b/.test(t) && /\b(?:table|page|dashboard|layout)\b/.test(t)) return true;
  if (/\b(?:create|generate|design|build|make)\b/.test(t) && /\b(?:dashboard|layout|component|screen|mockup)\b/.test(t)) return true;
  if (/\b(?:create|generate|design|build)\b/.test(t) && /\bregistration\s+form\b/.test(t)) return true;
  if (/\b(?:responsive|mobile\s+layout)\b/.test(t) && /\b(?:make|layout|page|dashboard)\b/.test(t)) return true;
  if (/\bpreview\b/.test(t) && /\bbefore\s+applying\b/.test(t)) return true;
  return false;
}
