/**
 * Dropdown options read from React when Radix renders no hidden <select> (a Select outside a <form>,
 * as on the Projects pages). Run: npx tsx src/lib/__tests__/veda-listbox-options.test.ts
 */
import assert from "node:assert/strict";
import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { listboxOptionsFromReact, selectReactOption } from "../../hooks/useAiAgentFormFill.ts";

const h = React.createElement;
const Item = SelectPrimitive.Item; // shadcn's SelectItem keeps this displayName ("SelectItem")
const CURRENCIES = ["SGD", "USD"];

// The trigger's fiber chain: trigger → SelectTrigger → Select root (holds onValueChange + children).
function fakeTrigger(children: unknown, onValueChange: (v: string) => void = () => {}): HTMLElement {
  const root = { memoizedProps: { onValueChange, value: "active", children }, return: null };
  const mid = { memoizedProps: { className: "mt-1" }, return: root };
  return { "__reactFiber$abc": { memoizedProps: {}, return: mid } } as unknown as HTMLElement;
}

const status = fakeTrigger([
  h("button", { key: "t" }),
  h("div", { key: "c" },
    h(Item, { value: "active" }, "Active"),
    h(Item, { value: "on-hold" }, "On Hold"),
    h(Item, { value: "completed" }, "Completed")),
]);
assert.deepEqual(listboxOptionsFromReact(status), ["Active", "On Hold", "Completed"]);

// Items from .map() and nested markup.
const currency = fakeTrigger(h("div", null,
  h(Item, { value: "none" }, h("span", null, "No project / Unassigned")),
  CURRENCIES.map((c) => h(Item, { key: c, value: c }, c))));
assert.deepEqual(listboxOptionsFromReact(currency), ["No project / Unassigned", "SGD", "USD"]);

// Not a Select (no onValueChange above it): nothing, never a throw.
assert.deepEqual(listboxOptionsFromReact({} as HTMLElement), []);
// A searchable account picker (Popover + Command, as on the journal entry lines): the root holds
// onOpenChange, the items sit deep inside groups built with .map(), and say "code name".
function fakePopoverTrigger(children: unknown): HTMLElement {
  const root = { memoizedProps: { open: false, onOpenChange() {}, children }, return: null };
  return { "__reactFiber$abc": { memoizedProps: {}, return: { memoizedProps: {}, return: root } } } as unknown as HTMLElement;
}
const ACCOUNTS = [
  { type: "Assets", accs: [{ code: "1000", name: "Bank" }, { code: "1100", name: "Cash" }] },
  { type: "Income", accs: [{ code: "4000", name: "Sales" }] },
];
const picker = fakePopoverTrigger([
  h("button", { key: "trigger" }, "Select account…"),
  h("div", { key: "content" },
    h("div", null, [
      h("input", { key: "search", placeholder: "Search accounts…" }),
      h("div", { key: "list" }, [
        h("div", { key: "empty" }, "No account found."),
        ACCOUNTS.map(({ type, accs }) => h("div", { key: type, heading: type },
          accs.map((a) => h("div", { key: a.code, value: `${a.code} ${a.name}` },
            h("span", null, a.code), h("span", null, a.name), false)))),
      ]),
    ])),
]);
assert.deepEqual(listboxOptionsFromReact(picker), ["1000 Bank (Assets)", "1100 Cash (Assets)", "4000 Sales (Income)"]);

console.log("veda listbox options: ok");

const changes: string[] = [];
const choices = fakeTrigger([
  h(Item, { value: "active" }, "Active"),
  h(Item, { value: "yearly" }, "Every Year"),
  h(Item, { value: "1" }, "Vendor"),
  h(Item, { value: "2" }, "Vendor"),
], value => changes.push(value));
assert.equal(selectReactOption(choices, "Active"), true);
assert.equal(selectReactOption(choices, "Every Year"), true);
assert.equal(selectReactOption(choices, "Vendor"), false);
assert.equal(selectReactOption(choices, "unknown"), false);
assert.deepEqual(changes, ["active", "yearly"]);
