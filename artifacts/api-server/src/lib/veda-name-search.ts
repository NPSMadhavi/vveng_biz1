/** Ranking priority: exact > prefix > contains > fuzzy */
export type NameMatchType = "exact" | "prefix" | "contains" | "fuzzy" | "partial";

export interface RankedNameMatch<T> {
  row: T;
  score: number;
  matchType: NameMatchType;
}

const FILLER_PREFIX_RE =
  /^(?:(?:can\s+you|could\s+you|would\s+you|please|kindly|tell\s+me|check|see|find|look\s+up|search(?:\s+for)?|show(?:\s+me)?|view|open|display|get|give\s+me|pull\s+up|i\s+want\s+to\s+see|details?|info|information|profile|record|of|about|for|who\s+is|who's|where\s+is|is\s+there|do\s+we\s+have|is|are|the|a|an|any|employee|employees|staff|customer|customers|vendor|vendors|supplier|suppliers|named|called)\s+)+/i;

const FILLER_SUFFIX_RE =
  /(?:\s+(?:here|there|in\s+the\s+system|on\s+this\s+page|please|now|today|record|records|profile|details?|info|information|employee|employees|staff|customer|customers|vendor|vendors|supplier|suppliers))+$/i;

/** Strip conversational filler from a name lookup query so "Can you see the Madhavi?" -> "Madhavi". */
export function stripNameQueryFiller(raw: string): string {
  let s = String(raw || "")
    .replace(/['’]s\b/gi, "")
    .replace(/[?!.,;:'"]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  for (let i = 0; i < 3; i++) {
    const next = s.replace(FILLER_PREFIX_RE, "").replace(FILLER_SUFFIX_RE, "").trim();
    if (next === s) break;
    s = next;
  }
  return s;
}

/** Phonetic normalization for Indian & English name variants (Madhavi/Madhvi, Amirti/Amruta/Amiti, Sahu/Sahoo). */
export function phoneticKey(input: string): string {
  return String(input || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/ph/g, "f")
    .replace(/bh/g, "b")
    .replace(/dh/g, "d")
    .replace(/gh/g, "g")
    .replace(/kh/g, "k")
    .replace(/th/g, "t")
    .replace(/sh/g, "s")
    .replace(/oo/g, "u")
    .replace(/ee/g, "i")
    .replace(/aa/g, "a")
    .replace(/w/g, "v")
    .replace(/rt/g, "t")
    .replace(/ru/g, "ir")
    .replace(/([a-z])\1+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const dp = Array.from({ length: a.length + 1 }, (_, i) => i);
  for (let j = 1; j <= b.length; j++) {
    let prev = dp[0];
    dp[0] = j;
    for (let i = 1; i <= a.length; i++) {
      const tmp = dp[i];
      dp[i] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, dp[i], dp[i - 1]);
      prev = tmp;
    }
  }
  return dp[a.length];
}

function levSim(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  const maxLen = Math.max(a.length, b.length);
  return Math.max(0, 1 - levenshtein(a, b) / maxLen);
}

function scoreFieldAgainstQuery(queryNorm: string, queryTokens: string[], queryPhon: string, targetRaw: string): { score: number; matchType: NameMatchType } {
  const target = String(targetRaw || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!target || !queryNorm) return { score: 0, matchType: "fuzzy" };

  if (target === queryNorm) return { score: 1.0, matchType: "exact" };

  const targetTokens = target.split(" ").filter(Boolean);

  if (target.startsWith(queryNorm) || targetTokens.some((tt) => tt.startsWith(queryNorm))) {
    return { score: 0.96, matchType: "prefix" };
  }

  // Every query token appears as a substring or token in target (handles "Madhavi" -> "MADHAVI MLA", "Tanuja Amirti" -> "Amirti Tanuja")
  const allTokensPrefix = queryTokens.every((qt) => targetTokens.some((tt) => tt.startsWith(qt)));
  if (allTokensPrefix) {
    const exactTokenHits = queryTokens.filter((qt) => targetTokens.includes(qt)).length;
    const score = 0.90 + (exactTokenHits / Math.max(queryTokens.length, targetTokens.length)) * 0.08;
    return { score: Math.min(0.98, Number(score.toFixed(3))), matchType: "prefix" };
  }

  if (target.includes(queryNorm)) {
    return { score: 0.88, matchType: "contains" };
  }

  const allTokensSubstring = queryTokens.every((qt) => targetTokens.some((tt) => tt.includes(qt) || (qt.length >= 3 && tt.length >= 3 && qt.includes(tt))));
  if (allTokensSubstring) {
    const exactTokenHits = queryTokens.filter((qt) => targetTokens.includes(qt)).length;
    const score = 0.82 + (exactTokenHits / Math.max(queryTokens.length, targetTokens.length)) * 0.07;
    return { score: Math.min(0.89, Number(score.toFixed(3))), matchType: "contains" };
  }

  // Token-reordered / fuzzy / phonetic matching per token
  let tokenScoreSum = 0;
  const targetPhonTokens = targetTokens.map(phoneticKey);
  const queryPhonTokens = queryTokens.map(phoneticKey);

  for (let i = 0; i < queryTokens.length; i++) {
    const qt = queryTokens[i];
    const qpt = queryPhonTokens[i];
    let bestTok = 0;
    for (let j = 0; j < targetTokens.length; j++) {
      const s1 = levSim(qt, targetTokens[j]);
      const s2 = levSim(qpt, targetPhonTokens[j]) * 0.95;
      bestTok = Math.max(bestTok, s1, s2);
    }
    tokenScoreSum += bestTok;
  }

  const avgTokenScore = tokenScoreSum / queryTokens.length;
  const fullSim = Math.max(levSim(queryNorm, target), levSim(queryPhon, phoneticKey(target)) * 0.95);
  const finalScore = Number(Math.max(avgTokenScore, fullSim).toFixed(3));
  return { score: finalScore, matchType: "fuzzy" };
}

export function fuzzyRankRecords<T>(
  rawQuery: string,
  rows: T[],
  getFields: (row: T) => { name: string; extra?: (string | null | undefined)[] },
  limit = 5,
): {
  query: string;
  normalizedQuery: string;
  totalMatches: number;
  matches: RankedNameMatch<T>[];
} {
  const normalizedQuery = stripNameQueryFiller(rawQuery);
  const qNorm = normalizedQuery.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  const qTokens = qNorm.split(" ").filter(Boolean);
  const qPhon = phoneticKey(qNorm);

  if (!qNorm || qTokens.length === 0) {
    return { query: rawQuery, normalizedQuery, totalMatches: 0, matches: [] };
  }

  const scored: RankedNameMatch<T>[] = [];
  for (const row of rows) {
    const { name, extra = [] } = getFields(row);
    let best = scoreFieldAgainstQuery(qNorm, qTokens, qPhon, name);
    for (const ex of extra) {
      if (!ex) continue;
      const cand = scoreFieldAgainstQuery(qNorm, qTokens, qPhon, ex);
      // Slight preference for primary name over extra fields on tie
      if (cand.score * 0.98 > best.score) {
        best = { score: Number((cand.score * 0.98).toFixed(3)), matchType: cand.matchType };
      }
    }
    if (best.score >= 0.3) {
      scored.push({ row, score: best.score, matchType: best.matchType });
    }
  }

  const rank = (t: NameMatchType) =>
    t === "exact" ? 0 : t === "prefix" || t === "partial" ? 1 : t === "contains" ? 2 : 3;
  scored.sort((a, b) => rank(a.matchType) - rank(b.matchType) || b.score - a.score);
  // Prefer exact/prefix/contains over pure fuzzy when present
  const strongHits = scored.filter((m) => m.matchType !== "fuzzy");
  const finalPool = strongHits.length > 0 ? strongHits : scored.filter((m) => m.score >= 0.7);
  return {
    query: rawQuery,
    normalizedQuery,
    totalMatches: finalPool.length,
    matches: finalPool.slice(0, limit),
  };
}
