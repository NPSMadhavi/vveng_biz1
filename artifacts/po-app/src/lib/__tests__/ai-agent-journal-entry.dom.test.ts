/**
 * End to end in a simulated browser (jsdom): the real New Journal Entry page with its real
 * "Select account…" pickers (Popover + searchable Command list), driven by the same code the
 * assistant uses: scan the form, fill it (open → read → search → scroll → pick → verify), save.
 * Plus a long list that only shows more options as it scrolls, and a picker with no match.
 *
 * Needs jsdom (not a project dependency). Run from artifacts/po-app:
 *   VEDA_JSDOM=<folder with node_modules/jsdom> npx tsx src/lib/__tests__/veda-journal-entry.dom.test.ts
 */
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import path from "node:path";

let JSDOM: any;
try {
  const base = process.env.VEDA_JSDOM ? path.join(process.env.VEDA_JSDOM, "x.js") : import.meta.url;
  ({ JSDOM } = createRequire(base)("jsdom"));
} catch {
  console.log("veda-journal-entry dom test: skipped (set VEDA_JSDOM to a folder with jsdom installed)");
  process.exit(0);
}

const dom = new JSDOM("<!doctype html><html><body><main id='app'></main></body></html>", {
  url: "http://localhost/accounting/journal-entries/new",
  pretendToBeVisual: true,
});
const w = dom.window as any;
for (const key of Object.getOwnPropertyNames(w)) {
  if (!(key in globalThis)) { try { (globalThis as any)[key] = w[key]; } catch { /* read-only */ } }
}
for (const key of ["window", "document", "navigator", "Element", "HTMLElement", "Node", "NodeFilter", "Event", "KeyboardEvent",
  "MouseEvent", "PointerEvent", "FocusEvent", "CustomEvent", "MutationObserver", "getComputedStyle", "HTMLInputElement",
  "HTMLTextAreaElement", "HTMLSelectElement", "HTMLButtonElement", "DocumentFragment", "requestAnimationFrame", "cancelAnimationFrame"]) {
  try { Object.defineProperty(globalThis, key, { value: w[key] ?? (globalThis as any)[key], configurable: true, writable: true }); } catch { /* ignore */ }
}
for (const fn of ["addEventListener", "removeEventListener", "dispatchEvent"]) (globalThis as any)[fn] = w[fn].bind(w);
(globalThis as any).CSS = w.CSS = { escape: (s: string) => String(s).replace(/[^a-zA-Z0-9_-]/g, (c) => `\${c}`), supports: () => false };
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = false;
// No layout in jsdom: give elements a size so they count as visible, and stub what Radix/cmdk call.
w.HTMLElement.prototype.getBoundingClientRect = function () {
  return { x: 0, y: 0, top: 0, left: 0, bottom: 20, right: 200, width: 200, height: 20, toJSON() {} };
};
w.HTMLElement.prototype.scrollIntoView = function () {};
w.HTMLElement.prototype.hasPointerCapture = () => false;
w.HTMLElement.prototype.releasePointerCapture = () => {};
class RO { observe() {} unobserve() {} disconnect() {} }
(globalThis as any).ResizeObserver = w.ResizeObserver = RO;
w.matchMedia = (globalThis as any).matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });

// The server: the chart of accounts, and the journal entry being posted.
const ACCOUNTS = [
  { id: 1, code: "1000", name: "Bank", type: "asset", subType: "bank", isActive: true },
  { id: 2, code: "1100", name: "Cash", type: "asset", subType: "cash", isActive: true },
  { id: 3, code: "4000", name: "Sales", type: "revenue", subType: "sales", isActive: true },
  { id: 4, code: "6100", name: "Bank Charges", type: "expense", subType: "fees", isActive: true },
];
const posted: any[] = [];
(globalThis as any).fetch = w.fetch = async (url: string, init?: any) => {
  const body = init?.body ? JSON.parse(init.body) : null;
  if (String(url).includes("/api/journal-entries") && init?.method === "POST") {
    posted.push(body);
    return new Response(JSON.stringify({ id: 42 }), { status: 201, headers: { "Content-Type": "application/json" } });
  }
  if (String(url).includes("/api/accounts")) return new Response(JSON.stringify(ACCOUNTS), { status: 200 });
  return new Response("{}", { status: 404 });
};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until<T>(fn: () => T, what: string, ms = 4000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(25);
  }
}

async function main() {
  const React = await import("react");
  (globalThis as any).React = React; // the test runner compiles JSX to React.createElement
  const { createRoot } = await import("react-dom/client");
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { default: JournalEntryNew } = await import("../../pages/accounting/journal-entry-new.tsx");
  const fill = await import("../../hooks/useAiAgentFormFill.ts");
  const { queueVedaFormAction } = await import("../../hooks/useAiAgentFormActions.ts");

  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  createRoot(document.getElementById("app")!).render(
    React.createElement(QueryClientProvider, { client: qc }, React.createElement(JournalEntryNew)),
  );
  await until(() => document.querySelectorAll('button[role="combobox"]').length === 2, "the two account pickers");

  // 1. What the assistant sees: each line's picker by column and line, with the accounts it offers.
  await sleep(150); // accounts loaded
  const fields = fill.scanVisibleFormFields();
  const byLabel = Object.fromEntries(fields.map((f) => [f.label, f]));
  console.log("fields the assistant sees:", fields.map((f) => f.label).join(" | "));
  for (const l of ["Account (line 1)", "Account (line 2)", "Debit (SGD) (line 1)", "Credit (SGD) (line 2)"]) {
    assert.ok(byLabel[l], `field "${l}" is visible to the assistant`);
  }
  assert.deepEqual(byLabel["Account (line 1)"].options, ["1000 Bank (Assets)", "1100 Cash (Assets)", "4000 Sales (Revenue)", "6100 Bank Charges (Expenses)"]);
  console.log("options of Account (line 1):", byLabel["Account (line 1)"].options?.join(", "));

  // 2. Fill it the way fillCurrentForm does: "Bank" must be 1000 Bank, not 6100 Bank Charges.
  const startedAt = Date.now();
  fill.queueVedaFormFill({
    "Description": "Sample service income",
    "Account (line 1)": "Bank",
    "Debit (SGD) (line 1)": "500",
    "Account (line 2)": "4000 Sales (Revenue)", // the option as listed to the assistant, with its group
    "Credit (SGD) (line 2)": "500",
  });
  await fill.waitForVedaFormFill();
  await sleep(100);
  const problems = fill.recentFillProblems(startedAt);
  assert.deepEqual(problems, [], `no fill problems: ${JSON.stringify(problems)}`);
  const pickers = Array.from(document.querySelectorAll<HTMLElement>('button[role="combobox"]')).map((b) => b.textContent?.replace(/\s+/g, " ").trim());
  console.log("pickers now show:", pickers.join(" | "));
  assert.match(pickers[0] || "", /1000\s*Bank$/);
  assert.match(pickers[1] || "", /4000\s*Sales$/);

  // 3. Save the way submitCurrentForm does: the page's button is "Post Journal Entry".
  const pressed = await queueVedaFormAction("save");
  assert.equal(pressed, true, "the Post Journal Entry button was pressed");
  await until(() => posted.length, "the journal entry POST");
  console.log("posted to /api/journal-entries:", JSON.stringify(posted[0]));
  assert.equal(posted[0].description, "Sample service income");
  assert.deepEqual(posted[0].lines.map((l: any) => [l.accountId, l.debit, l.credit]), [[1, 500, 0], [3, 0, 500]]);

  // 4. A long list that only adds rows as it scrolls: open, read, scroll, pick, verify.
  const long = buildLazyPicker(60);
  document.getElementById("app")!.appendChild(long.wrap);
  const t0 = Date.now();
  fill.queueVedaFormFill({ "Supplier": "Vendor 47" });
  await fill.waitForVedaFormFill();
  assert.deepEqual(fill.recentFillProblems(t0), [], "found by scrolling");
  assert.equal(long.trigger.textContent, "Vendor 47");
  console.log(`long list: picked "${long.trigger.textContent}" after scrolling (rows built: ${long.built()})`);

  // 5. No such option: an honest report of what was tried and what exists, nothing chosen.
  long.trigger.textContent = "Select supplier…";
  const t1 = Date.now();
  fill.queueVedaFormFill({ "Supplier": "Nonexistent Pte Ltd" });
  await fill.waitForVedaFormFill();
  const [miss] = fill.recentFillProblems(t1);
  console.log("when nothing matches:", JSON.stringify({ reason: miss?.reason, tried: miss?.tried, options: miss?.options?.length }));
  assert.equal(miss?.reason, "no_option");
  assert.ok(miss?.tried?.some((t) => t.startsWith("scrolled to the end")), "scrolling was tried");
  assert.ok((miss?.options?.length || 0) >= 50, "the options seen are reported");

  console.log("veda-journal-entry dom test passed");
  process.exit(0);
}

/** A picker (outside the journal page) whose list builds 10 more rows each time it is scrolled. */
function buildLazyPicker(total: number) {
  const wrap = document.createElement("div");
  wrap.setAttribute("data-veda-form", "true"); // the journal page has moved on to the saved entry by now
  wrap.innerHTML = `<label for="sup">Supplier</label><button id="sup" type="button" role="combobox" aria-expanded="false" aria-controls="sup-list">Select supplier…</button>`;
  const trigger = wrap.querySelector("button") as HTMLElement;
  let list: HTMLElement | null = null;
  let built = 0;
  const addRows = (n: number) => {
    for (let i = 0; i < n && built < total; i++) {
      built++;
      const o = document.createElement("div");
      o.setAttribute("role", "option");
      o.textContent = `Vendor ${built}`;
      o.addEventListener("click", () => { trigger.textContent = o.textContent; close(); });
      list!.appendChild(o);
    }
  };
  const close = () => { list?.remove(); list = null; trigger.setAttribute("aria-expanded", "false"); };
  trigger.addEventListener("click", () => {
    if (list) return close();
    list = document.createElement("div");
    list.id = "sup-list";
    list.setAttribute("role", "listbox");
    built = 0;
    let top = 0;
    Object.defineProperty(list, "clientHeight", { get: () => 200 });
    Object.defineProperty(list, "scrollHeight", { get: () => total * 20 }); // full height, as long lists report
    Object.defineProperty(list, "scrollTop", {
      get: () => top,
      set: (v: number) => { top = Math.max(0, Math.min(v, total * 20 - 200)); },
    });
    list.addEventListener("scroll", () => addRows(10));
    addRows(10);
    document.body.appendChild(list);
    trigger.setAttribute("aria-expanded", "true");
  });
  document.addEventListener("keydown", (e: any) => { if (e.key === "Escape") close(); });
  return { wrap, trigger, built: () => built };
}

main().catch((e) => { console.error(e); process.exit(1); });
