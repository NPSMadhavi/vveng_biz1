/**
 * UI/UX requests vs ERP operations.
 * Keep in sync with artifacts/po-app/src/lib/ai-agent-ui-intent.ts
 */

export function isUiThemeRequest(text: string): boolean {
  const t = String(text || "").split("\n")[0].trim().toLowerCase();
  if (!t) return false;
  return /\b(?:dark\s*mode|light\s*mode|theme|typography|brand\s*colou?rs?|change\s+(?:the\s+)?(?:theme|colou?rs?))\b/.test(t);
}

/** Frontend generation or layout changes. ERP record creates stay false. */
export function isUiDesignRequest(text: string): boolean {
  const t = String(text || "").split("\n")[0].trim().toLowerCase();
  if (!t) return false;
  if (isUiThemeRequest(t)) return true;
  if (/\b(?:make|improve|redesign)\b/.test(t) && /\b(?:page|layout|dashboard|screen|ui|ux)\b/.test(t)) return true;
  if (/\b(?:add|put)\b/.test(t) && /\bsearch\s*(?:field|box)\b/.test(t)) return true;
  if (/\b(?:add|put)\b/.test(t) && /\b(?:column|chart|card|widget)\b/.test(t) && /\b(?:table|page|dashboard|layout)\b/.test(t)) return true;
  if (/\b(?:create|generate|design|build|make)\b/.test(t) && /\b(?:dashboard|layout|component|screen|mockup)\b/.test(t)) return true;
  if (/\b(?:create|generate|design|build)\b/.test(t) && /\bregistration\s+form\b/.test(t)) return true;
  if (/\b(?:responsive|mobile\s+layout)\b/.test(t) && /\b(?:make|layout|page|dashboard)\b/.test(t)) return true;
  if (/\bpreview\b/.test(t) && /\bbefore\s+applying\b/.test(t)) return true;
  return false;
}

/** Short confirmation to write the sandbox preview. Not "apply payment". */
export function isUiPreviewApply(text: string): boolean {
  const t = String(text || "").split("\n")[0].trim().toLowerCase().replace(/[.!?]+$/g, "").replace(/\s+/g, " ");
  return /^(?:(?:yes|yeah|ok|okay)[, ]+)?(?:please\s+)?(?:apply(?:\s+(?:it|the\s+preview))?|show(?:\s+me)?\s+the\s+preview|open\s+the\s+preview|generate\s+the\s+preview)$/.test(t)
    && !/\b(?:to\s+(?:the\s+)?(?:app|application|production|codebase)|into\s+(?:the\s+)?(?:app|pages?))\b/.test(t);
}

/** Explicit approval to copy preview draft into a real allowlisted page file. */
export function isUiApplyToApp(text: string): boolean {
  const t = String(text || "").split("\n")[0].trim().toLowerCase().replace(/[.!?]+$/g, "").replace(/\s+/g, " ");
  return /^(?:(?:yes|yeah|ok|okay)[, ]+)?(?:please\s+)?(?:apply\s+(?:it\s+)?(?:to\s+)?(?:the\s+)?(?:app|application|code|codebase|pages?)|promote\s+(?:the\s+)?preview|save\s+(?:the\s+)?preview\s+to\s+(?:the\s+)?app)$/.test(t);
}

export type UiDraftKind = "dashboard" | "form" | "search" | "layout";

export function uiDraftKind(text: string): UiDraftKind {
  const t = String(text || "").split("\n")[0].toLowerCase();
  if (/\bsearch\s*(?:field|box)\b/.test(t)) return "search";
  if (/\bregistration\s+form\b/.test(t) || (/\bform\b/.test(t) && !/\bdashboard\b/.test(t))) return "form";
  if (/\bdashboard\b/.test(t)) return "dashboard";
  return "layout";
}

export function uiDraftTitle(text: string): string {
  const raw = String(text || "").split("\n")[0].replace(/\s+/g, " ").trim();
  const stripped = raw
    .replace(/^(?:(?:hey|hi)\s+)?(?:veda\s+)?(?:please\s+|can\s+you\s+|could\s+you\s+)?/i, "")
    .replace(/^(?:create|generate|design|build|make|add|improve|redesign)\s+/i, "")
    .replace(/^(?:a|an|the|modern|new)\s+/i, "")
    .replace(/[.!?]+$/g, "")
    .trim();
  const title = stripped || "Preview";
  return title.slice(0, 80);
}

export function proposeUiDesign(text: string): { spoken: string; store: boolean } {
  if (isUiThemeRequest(text)) {
    return {
      store: false,
      spoken: "I won't change theme or brand colors. Ask for a layout change, like a dashboard, a form, or a search field, and I'll draft a preview.",
    };
  }
  return {
    store: true,
    spoken: "I can draft a preview using the existing cards, tables, and form fields. Theme and brand colors stay as they are, and the live pages won't change. Say apply to open the preview.",
  };
}
