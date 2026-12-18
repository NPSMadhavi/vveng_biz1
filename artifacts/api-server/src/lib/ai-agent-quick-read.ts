import type { ClientPage } from "./ai-agent-page-catalog.js";

type QuickRequest =
  | { name: "queryMetric"; args: { metric: string; period: string } }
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
    .replace(/^(?:can|could|would) you (?:please )?/, "")
    .replace(/^tell me /, "")
    .replace(/[?!.]+$/, "")
    .replace(/,? please$/, "")
    .trim();
  // A complete question with one period and one card. Leave comparisons,
  // filters, explanations and multi-step instructions to the planner.
  const total = /^(?:(?:what is|what's|show me|show|calculate|give me|how much is) )?(?:(?:our|the) )?(?:total )?(income|expenses|net profit|profit)(?: (?:of|for|in|during))? (this year|this financial year|this fiscal year|this month|last month|this quarter)$/.exec(text);
  if (total) {
    const metric = total[1].endsWith("profit") ? "profit_loss" : "total_" + total[1];
    const period = / (financial|fiscal) year$/.test(total[2]) ? "this_fy" : total[2].replace(" ", "_");
    return { name: "queryMetric", args: { metric, period } };
  }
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
  const open = /^(?:open|go to|navigate to|take me to) (?:the )?(.+)$/.exec(text);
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
  let hits = pages.filter((p) => names.has(normalize(p.label)));
  if (!hits.length) {
    hits = pages.filter(p => {
      const section = normalize(p.group || "");
      return names.has(section) && normalize(p.label).startsWith(section + " ");
    });
  }
  if (hits.length !== 1) return null;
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
  if (request.name === "queryMetric") {
    if (result.metric !== request.args.metric || !Number.isFinite(result.value) ||
        !/^[A-Z]{3}$/.test(result.currency) || !result.label ||
        ![result.from, result.to].every(d => /^\d{4}-\d{2}-\d{2}$/.test(d)) || result.from > result.to) return null;
    const money = new Intl.NumberFormat("en-SG", { style: "currency", currency: result.currency,
      currencyDisplay: "code" }).format(result.value);
    const label = result.label[0].toUpperCase() + result.label.slice(1);
    return label + " from " + result.from + " to " + result.to + " is " + money + ".";
  }
  if (result.alreadyThere && result.path === request.args.path) return "You're already on " + request.label + ".";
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
