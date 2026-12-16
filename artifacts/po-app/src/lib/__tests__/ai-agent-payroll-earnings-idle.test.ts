/**
 * Create Payroll: "how many add earnings are there?" is read from the live form, and no stray
 * "Anything else I can help with?" while her question is open.
 * Run: npx tsx src/lib/__tests__/veda-payroll-earnings-idle.test.ts
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// ── A small stand-in DOM (enough for the section and menu readers) ──
type Attrs = Record<string, string>;
class El {
  parent: El | null = null;
  children: El[] = [];
  value?: string;
  constructor(public tagName: string, public attrs: Attrs = {}, public ownText = "", public shown = true) {}
  add(...kids: El[]) { for (const k of kids) { k.parent = this; this.children.push(k); } return this; }
  get dataset() {
    const d: Record<string, string> = {};
    for (const [k, v] of Object.entries(this.attrs)) if (k.startsWith("data-")) d[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
    return d;
  }
  getAttribute(k: string) { return k in this.attrs ? this.attrs[k] : null; }
  get textContent(): string { return [this.ownText, ...this.children.map((c) => c.textContent)].join(" "); }
  getBoundingClientRect() { return { width: this.shown ? 100 : 0, height: this.shown ? 20 : 0 }; }
  matches(sel: string): boolean {
    return sel.split(",").map((s) => s.trim()).some((one) => {
      const m = one.match(/^([a-z]*)((?:\[[^\]]+\])*)$/i);
      if (!m) return false;
      if (m[1] && m[1].toUpperCase() !== this.tagName) return false;
      return [...m[2].matchAll(/\[([^\]=]+)(?:=['"]?([^'"\]]*)['"]?)?\]/g)].every(([, k, v]) => k in this.attrs && (v === undefined || this.attrs[k] === v));
    });
  }
  closest(sel: string): El | null { let e: El | null = this; while (e) { if (e.matches(sel)) return e; e = e.parent; } return null; }
  querySelectorAll(sel: string): El[] { const out: El[] = []; const walk = (e: El) => { for (const c of e.children) { if (c.matches(sel)) out.push(c); walk(c); } }; walk(this); return out; }
  querySelector(sel: string): El | null { return this.querySelectorAll(sel)[0] || null; }
}
const body = new El("BODY");
(globalThis as any).document = {
  querySelectorAll: (s: string) => body.querySelectorAll(s),
  querySelector: (s: string) => body.querySelector(s),
  getElementById: (id: string) => body.querySelectorAll("[id]").find((e) => e.attrs.id === id) || null,
};
(globalThis as any).window = { location: { pathname: "/payroll/create", search: "" }, fetch: undefined };

const earningItem = (label: string, value: string) => {
  const input = new El("INPUT"); input.value = value;
  return new El("DIV", { "data-veda-item": label }).add(new El("LABEL", {}, label), input);
};

const { summarizeSection, visibleSections, openMenu } = await import("../ai-agent-screen-report.ts");

// Create Payroll after "Add earnings" added two payheads to the four built-in ones.
const earnings = new El("DIV", { "data-veda-section": "Earnings" }).add(
  earningItem("Transport Allowance", "150"),
  earningItem("Meal Allowance", ""),
  earningItem("Phone Allowance", ""),
  earningItem("Other Allowances", ""),
  earningItem("Shift Allowance", "200"),
  earningItem("Night Bonus", ""),
);
const deductions = new El("DIV", { "data-veda-section": "Deductions" }).add(earningItem("Medical", ""), earningItem("Advance", "50"));
body.add(new El("MAIN").add(earnings, deductions));

const sections = visibleSections();
const earn = sections.find((s) => s.name === "Earnings")!;
assert.equal(earn.count, 6, "every earning on the form, including the ones just added");
assert.deepEqual(earn.items.map((i) => i.label), ["Transport Allowance", "Meal Allowance", "Phone Allowance", "Other Allowances", "Shift Allowance", "Night Bonus"]);
assert.equal(earn.items[4].value, "200", "the amount typed into an added row");
assert.equal(earn.items[1].value, "", "blank stays blank");
assert.equal(sections.find((s) => s.name === "Deductions")!.count, 2);

// One more added: the next read counts it (live DOM, not what was loaded).
earnings.add(earningItem("Laundry", "30"));
assert.equal(visibleSections().find((s) => s.name === "Earnings")!.count, 7);
// A hidden row (removed from view) is not counted.
earnings.children[earnings.children.length - 1].shown = false;
assert.equal(visibleSections().find((s) => s.name === "Earnings")!.count, 6);

// "Open add earnings": the dropdown and what it offers.
assert.equal(openMenu(), null, "no menu open yet");
const trigger = new El("BUTTON", { id: "add-earn" }, "Add earnings");
const menu = new El("DIV", { role: "menu", "aria-labelledby": "add-earn" }).add(
  new El("DIV", { role: "menuitem" }, "Create new payhead"),
  new El("SPAN", { "data-veda-menu-item": "" }, "Transport Allowance"),
  new El("SPAN", { "data-veda-menu-item": "" }, "Shift Allowance"),
);
body.add(trigger, menu);
assert.deepEqual(openMenu(), { title: "Add earnings", items: ["Create new payhead", "Transport Allowance", "Shift Allowance"] });

// The assistant panel's own content is never read as the page.
body.add(new El("DIV", { "data-veda-panel": "" }).add(new El("DIV", { "data-veda-section": "Chat" }).add(earningItem("x", "1"))));
assert.equal(visibleSections().some((s) => s.name === "Chat"), false);

assert.deepEqual(summarizeSection(" Earnings ", [{ label: "  ", value: "1" }, { label: "Meal", value: " 12 " }]), { name: "Earnings", count: 1, items: [{ label: "Meal", value: "12" }] });

// The payroll form marks its sections; each request and screen report carries them.
const form = readFileSync(new URL("../../operations-8june/components/forms/PayrollConfigForm.tsx", import.meta.url), "utf8");
assert.match(form, /data-veda-section="Earnings"/);
assert.match(form, /data-veda-item=\{item\.label\}>\s*\{fieldBody\}/);
assert.match(form, /data-veda-section="Deductions"/);
assert.match(form, /data-veda-menu-item>\{item\.label\}/);
const panel = readFileSync(new URL("../../components/agent-panel.tsx", import.meta.url), "utf8");
assert.match(panel, /pageSections: typeof document !== "undefined" \? visibleSections\(\) : \[\]/);
assert.match(panel, /openMenu: typeof document !== "undefined" \? openMenu\(\) : null/);

// ── No stray "Anything else I can help with?" while her question or a form is open ──
const { awaitsAnswer, idleCheckIn, PATIENT_ROUNDS, DONE_ROUNDS } = await import("../ai-agent-idle-checkin.ts");
const asked = '"Add earnings" section added. Which employee should we use?';
assert.equal(awaitsAnswer(asked), true);
assert.equal(awaitsAnswer("Opened Create Payroll. Please choose the employee"), true);
assert.equal(awaitsAnswer("Saved the payroll for Tan Wei Ming."), false);
assert.equal(awaitsAnswer(""), false);

// The screenshot: right after her question, 10 s of quiet → keep listening, no check-in.
assert.equal(idleCheckIn({ lastAssistant: asked, formOpen: true, prompted: false, quietRounds: 0 }), "keep_listening");
assert.equal(idleCheckIn({ lastAssistant: asked, formOpen: false, prompted: false, quietRounds: 1 }), "keep_listening");
// Still nothing after the patient rounds: stand by quietly, still no "Anything else".
assert.equal(idleCheckIn({ lastAssistant: asked, formOpen: true, prompted: false, quietRounds: PATIENT_ROUNDS }), "standby");
// A form still open after a step (no question): no check-in either.
assert.equal(idleCheckIn({ lastAssistant: "Filled in the basic salary.", formOpen: true, prompted: false, quietRounds: 0 }), "keep_listening");
// Task finished: quiet rounds for about a minute, then stand by. Never a spoken check-in.
assert.equal(idleCheckIn({ lastAssistant: "Saved the payroll.", formOpen: false, quietRounds: 0 }), "keep_listening");
assert.equal(idleCheckIn({ lastAssistant: "Saved the payroll.", formOpen: false, quietRounds: DONE_ROUNDS - 1 }), "keep_listening");
assert.equal(idleCheckIn({ lastAssistant: "Saved the payroll.", formOpen: false, quietRounds: DONE_ROUNDS }), "standby");

assert.match(panel, /const idle = idleCheckIn\(\{ lastAssistant: lastReply, formOpen: formOpenNow, quietRounds \}\);/);
assert.match(panel, /if \(idle === "keep_listening"\) \{\s*quietRounds\+\+;\s*continue;/);
// No "Anything else I can help with?" bubble anywhere in the panel.
assert.ok(!panel.includes("Anything else I can help with"), "the panel never adds the check-in bubble");

console.log("veda-payroll-earnings-idle: ok");
