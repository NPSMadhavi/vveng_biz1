/**
 * "Shall I send INV13, QT13, PO30 and DO10 to a@b.com?" → "yes". The yes approves every item the
 * question named. The items are kept as a list (not only as the question's wording), so the turn
 * can see which are done and finish the rest one after another instead of asking again after
 * the first one went out.
 */

export type PendingBatch = {
  /** What the question asked to do with them. */
  verb: "send" | "save" | "other";
  /** Document numbers in the order asked, as written ("INV13", "PO-30"). */
  items: string[];
  /** E-mail addresses in the question. */
  recipients: string[];
  question: string;
  at: number;
};

const DOC_RE = /\b(?:INV|QT|PO|DO|CN|DN|SO|PI|GRN)[-\s]?\d+\b/gi;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi;
export const PENDING_BATCH_TTL_MS = 10 * 60_000;

/** INV13, "inv 13", "INV-13" → "INV13" (for comparing; what is shown keeps the user's form). */
export function docKey(raw: unknown): string {
  return String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/** The items a confirmation question names, or null when it names no document. */
export function pendingBatchFromQuestion(question: string, now = Date.now()): PendingBatch | null {
  const q = String(question || "");
  const seen = new Set<string>();
  const items: string[] = [];
  for (const m of q.matchAll(DOC_RE)) {
    const key = docKey(m[0]);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(m[0].replace(/\s+/g, ""));
  }
  if (!items.length) return null;
  const recipients = [...new Set((q.match(EMAIL_RE) || []).map((e) => e.toLowerCase()))];
  const verb = /\b(?:send|e-?mail|mail)\b/i.test(q) ? "send" : /\b(?:save|submit|post|create)\b/i.test(q) ? "save" : "other";
  return { verb, items, recipients, question: q.slice(0, 500), at: now };
}

/** A tool call of this turn, as the route records it. */
export type BatchCall = { name: string; args?: any; result?: any; ok: boolean };

/** Which of the batch's items a successful tool call of this turn acted on. */
export function itemsDone(batch: PendingBatch, calls: BatchCall[]): string[] {
  const keys = new Set<string>();
  for (const c of calls) {
    if (!c.ok) continue;
    for (const v of [c.args?.docNumber, c.args?.number, c.result?.docNumber, c.result?.number, c.result?.documentNumber]) {
      const k = docKey(v);
      if (k) keys.add(k);
    }
  }
  return batch.items.filter((i) => keys.has(docKey(i)));
}

export function itemsLeft(batch: PendingBatch, calls: BatchCall[]): string[] {
  const done = new Set(itemsDone(batch, calls).map(docKey));
  return batch.items.filter((i) => !done.has(docKey(i)));
}

/** Still fresh enough to be what the yes answers. */
export function batchStillPending(batch: PendingBatch | null | undefined, now = Date.now()): batch is PendingBatch {
  return Boolean(batch && batch.items?.length && now - Number(batch.at || 0) <= PENDING_BATCH_TTL_MS);
}

/** Sent back to the model when items the user approved are still not done this turn. */
export function finishBatchMessage(batch: PendingBatch, left: string[]): string {
  const to = batch.recipients.length ? ` to ${batch.recipients.join(", ")}` : "";
  const how = batch.verb === "send"
    ? `Call sendDocumentEmail once for each of ${left.join(", ")}${to}, one after another`
    : `Do it for each of ${left.join(", ")}, one after another`;
  return `yes\n\n(The user already said yes to: "${batch.question.slice(0, 300)}". Still not done: ${left.join(", ")}. ${how}. Do not ask again; then say in one sentence what was done.)`;
}
