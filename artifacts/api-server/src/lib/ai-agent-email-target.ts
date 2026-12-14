/**
 * "Send email" said on a document's own page means that document. sendDocumentEmail used to need
 * the model to name the type and number itself; on /invoices/12 it now takes them from the page.
 * Pages it cannot mail (sales orders, proformas…) and a missing recipient get a plain answer
 * instead of a guess.
 */

export type EmailDocType = "inv" | "qt" | "po" | "do" | "cn" | "dn";

const MAILABLE: Record<string, EmailDocType> = {
  invoices: "inv", quotations: "qt", "purchase-orders": "po", "delivery-orders": "do",
  "credit-notes": "cn", "debit-notes": "dn",
};

/** Document pages whose PDF sendDocumentEmail cannot send. */
const NOT_MAILABLE: Record<string, string> = {
  "sales-orders": "sales orders",
  "proforma-invoices": "proforma invoices",
  "purchase-quotations": "purchase quotations",
  "vendor-proforma-invoices": "vendor proforma invoices",
  "vendor-invoices": "vendor invoices",
};

/** The saved document the page shows: /invoices/12 or /invoices/12/edit. null on a list or a New form. */
export function emailDocFromPath(path: string): { docType: EmailDocType; id: number } | null {
  const m = String(path || "").split(/[?#]/)[0].match(/^\/([a-z-]+)\/(\d+)(?:\/edit)?\/?$/);
  if (!m || !MAILABLE[m[1]]) return null;
  return { docType: MAILABLE[m[1]], id: Number(m[2]) };
}

/** "sales orders" when the page is a document type the email tool cannot send, else "". */
export function unmailablePage(path: string): string {
  const first = String(path || "").split(/[?#]/)[0].split("/").filter(Boolean)[0] || "";
  return NOT_MAILABLE[first] || "";
}

export type EmailArgsCheck =
  | { ok: true; args: Record<string, unknown> }
  | { ok: false; error: string; note: string };

/**
 * Fill in the document from the page when the model named none, and stop early (with what to say)
 * when there is no document or no recipient. Recipients are never guessed.
 */
export function resolveEmailArgs(raw: Record<string, unknown>, currentPath: string): EmailArgsCheck {
  const args = { ...(raw || {}) };
  const named = Boolean(args.docType) && (Number(args.id) > 0 || String(args.docNumber || "").trim());
  if (!named) {
    const onPage = emailDocFromPath(currentPath);
    if (onPage && (!args.docType || args.docType === onPage.docType)) {
      args.docType = onPage.docType;
      args.id = onPage.id;
    } else {
      const other = unmailablePage(currentPath);
      return {
        ok: false,
        error: other
          ? `Email sending is not available for ${other}; it works for invoices, quotations, purchase orders, delivery orders, credit notes and debit notes.`
          : "Which document should I email? Open it or give its number (e.g. INV-0042).",
        note: other
          ? "Say this in one sentence. If the page has its own Send Email button (getScreenState actions), offer to use it."
          : "Ask the user which document, in one short question. Do not pick one yourself.",
      };
    }
  }
  const to = (Array.isArray(args.recipients) ? args.recipients : args.recipients ? [args.recipients] : [])
    .map((r) => String(r || "").trim()).filter(Boolean);
  if (!to.length) {
    return {
      ok: false,
      error: "Who should I send it to? I need an email address.",
      note: "Ask for the recipient's address in one short question. If the customer's or vendor's email shows on screen, offer it (\"Send it to x@y.com?\"). Never send to a guessed address.",
    };
  }
  return { ok: true, args };
}
