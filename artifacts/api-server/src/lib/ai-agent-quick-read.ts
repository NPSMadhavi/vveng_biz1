import type { ClientPage } from "./ai-agent-page-catalog.js";

type QuickRequest =
  | { name: "countRecords"; args: { entity: string } }
  | { name: "navigateTo"; args: { path: string }; label: string };

const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Only complete, unambiguous requests that can be answered by one existing
 * tool. No guessed paths, inferred filters, writes or conversational replies. */
export function quickRead(
  question: string,
  pages: ClientPage[],
  entities: Record<string, { label: string }>,
  context: {
    currentPath: string;
    editing: boolean;
    pending: boolean;
    controls?: string[];
  },
): QuickRequest | null {
  if (context.pending) return null;
  const text = normalize(question)
    .replace(/^please /, "")
    .replace(/[?!.]+$/, "")
    .trim();
  const count =
    /^(?:how many|count|number of) (.+?)(?: do we have| are there)?$/.exec(
      text,
    );
  if (count) {
    const hits = Object.entries(entities).filter(
      ([key, cfg]) =>
        normalize(cfg.label) === count[1] ||
        normalize(key.replaceAll("_", " ")) === count[1],
    );
    return hits.length === 1
      ? { name: "countRecords", args: { entity: hits[0][0] } }
      : null;
  }
  if (context.editing) return null;
  const open = /^(?:open|go to|navigate to) (?:the )?(.+)$/.exec(text);
  if (!open) return null;
  // Match only complete labels. Count collisions across all variants before
  // navigating, including controls on the current screen.
  const names = new Set([open[1], open[1].replace(/ page$/, "")]);
  for (const name of [...names]) {
    if (/\b[a-z]{3,}$/.test(name) && !name.endsWith("s")) {
      names.add(name + "s");
      if (/[^aeiou]y$/.test(name)) names.add(name.slice(0, -1) + "ies");
    }
  }
  if (context.controls?.some((c) => names.has(normalize(c)))) return null;
  const hits = pages.filter((p) => names.has(normalize(p.label)));
  if (hits.length !== 1 || hits[0].path === context.currentPath) return null;
  return {
    name: "navigateTo",
    args: { path: hits[0].path },
    label: hits[0].label,
  };
}

export function verifiedQuickAnswer(
  request: QuickRequest,
  result: any,
): string | null {
  if (
    !result ||
    result.denied ||
    result.error ||
    result.ok === false ||
    result.needsConfirmation
  )
    return null;
  if (request.name === "countRecords") {
    if (
      result.entity !== request.args.entity ||
      !Number.isSafeInteger(result.count) ||
      result.count < 0
    )
      return null;
    return typeof result.spoken === "string" && result.spoken.trim()
      ? result.spoken.trim()
      : null;
  }
  if (
    result.navigated &&
    result.acked &&
    !result.notOpened &&
    result.path === request.args.path &&
    result.screen?.path === request.args.path &&
    !result.screen.loading
  )
    return "Opened " + request.label + ".";
  return null;
}
