/**
 * A create tool ("createVendor") while that record's New form is open on screen: the call would add a
 * second, separate record. Chat of 2026-12-11: on the New Vendor form, "fill some dummy data in the
 * vendor list" ran createVendor and also filled and saved the form (two vendors). The form on screen
 * is the one to fill and save.
 *
 * No list of forms: the tool's own name is compared with the open form's address
 * (createPurchaseOrder <-> /purchase-orders/new, createCustomer <-> /customers?vedaNew=1).
 */
export type OpenFormOnScreen = { label: string; path: string };

const words = (s: string) =>
  String(s || "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((w) => w.replace(/(?:ies)$/, "y").replace(/(?:ses|xes)$/, (m) => m.slice(0, -2)).replace(/s$/, ""));

export function createBlockedByOpenForm(toolName: string, openFormPath: unknown): OpenFormOnScreen | null {
  const m = /^create([A-Z]\w*)$/.exec(String(toolName || ""));
  const path = String(openFormPath || "");
  if (!m || !path) return null;
  const bare = path.split("?")[0].replace(/\/new$/, "").replace(/\/+$/, "");
  const record = words(m[1]).join(" ");
  const page = words(bare.split("/").pop() || "").join(" ");
  // The caller passes only a real form on screen; its page is the record's ("stock" for createStockItem).
  if (!record || !page || (record !== page && !record.startsWith(`${page} `))) return null;
  return { label: m[1].replace(/([a-z0-9])([A-Z])/g, "$1 $2"), path };
}

export function createBlockedMessage(form: OpenFormOnScreen, toolName: string): string {
  return `Not run: the ${form.label} form is open on screen, and ${toolName} would add a second, separate record. ` +
    "Put the values in the open form with fillCurrentForm and save it with submitCurrentForm. " +
    "If the user did not ask to create anything this turn, create nothing.";
}
