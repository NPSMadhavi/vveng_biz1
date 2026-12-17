import { writeFileSync } from "node:fs";
import assert from "node:assert/strict";
import { dom, w } from "./agent-dom-environment.ts";

dom.reconfigure({ url: "http://localhost/licenses/42/edit" });
const asset = { id: 7, type: "Laptop", category: "Equipment", tag: "FA7", status: "available", serial: "SN7", location: "Office", cost: "100" };
const saved: any[] = [];
(globalThis as any).fetch = w.fetch = async (url: string, init?: any) => {
  if (String(url).endsWith("/api/licenses") && init?.method === "POST") {
    saved.push(JSON.parse(init.body));
    return Response.json({ id: 43 });
  }
  if (String(url).endsWith("/api/licenses/42") && init?.body) {
    saved.push(JSON.parse(init.body));
    return Response.json({ id: 42 });
  }
  if (String(url).endsWith("/api/assets/7")) {
    if (init?.method === "PUT") saved.push(JSON.parse(init.body));
    return Response.json(asset);
  }
  return Response.json([]);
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
  const { default: LicenseForm } = await import("../../operations-8june/components/forms/LicenseForm.tsx");
  const { AuthProvider } = await import("../../contexts/auth-context.tsx");
  const root = createRoot(document.getElementById("app")!);
  const client = new QueryClient({ defaultOptions: { queries: { queryFn: async () => [], retry: false } } });
  root.render(React.createElement(QueryClientProvider, { client },
    React.createElement(AuthProvider, { children: React.createElement(LicenseForm, { isOpen: true, hideShell: true, onClose() {},
      license: { id: 42, name: "Example", type: "other", status: "active", renewalCycle: "monthly", licenseKey: "test-key" } as any }) })));
  const form = await until(() => document.querySelector("form"), "license form");
  await sleep(200);
  window.dispatchEvent(new CustomEvent("veda:fill-form", { detail: { status: "Revoked", renewalCycle: "One-time" } }));
  await sleep(350);
  form.requestSubmit();
  await until(() => saved.length, "license update");
  assert.equal(saved[0].status, "revoked");
  assert.equal(saved[0].renewalCycle, "none");
  dom.reconfigure({ url: "http://localhost/licenses/new" });
  root.render(React.createElement(QueryClientProvider, { client },
    React.createElement(AuthProvider, { children: React.createElement(LicenseForm, {
      key: "new", isOpen: true, hideShell: true, onClose() {},
    }) })));
  await until(() => !form.isConnected, "new form");
  await sleep(200);
  window.dispatchEvent(new CustomEvent("veda:fill-form", { detail: {
    name: "Example subscription", type: "Other", status: "Active", renewalCycle: "Yearly", seats: 2, cost: 150,
  } }));
  await sleep(350);
  document.querySelector("form")!.requestSubmit();
  await until(() => saved.length === 2, "license create");
  assert.equal(saved[1].seats, 2);
  assert.equal(saved[1].cost, "150");
  assert.equal(saved[1].renewalCycle, "yearly");
  assert.equal(saved[1].type, "other");
  dom.reconfigure({ url: "http://localhost/assets/register/7/edit" });
  const { default: AssetForm } = await import("../../operations-8june/components/forms/AssetForm.tsx");
  root.render(React.createElement(QueryClientProvider, { client },
    React.createElement(AuthProvider, { children: React.createElement(AssetForm, {
      assetId: 7, initialAsset: asset as any, formId: "asset-form", hideFooter: true,
    }) })));
  const edit = await until(() => document.querySelector<HTMLFormElement>("#asset-form"), "asset form");
  await sleep(250);
  window.dispatchEvent(new CustomEvent("veda:fill-form", { detail: { location: "Warehouse", purchaseCost: 2200 } }));
  await sleep(350);
  edit.requestSubmit();
  await until(() => saved.length === 3, "asset update");
  assert.equal(saved[2].location, "Warehouse");
  assert.equal(String(saved[2].cost), "2200");
  assert.equal(saved[2].tag, "FA7");
  if (process.env.VEDA_QA_PAYLOAD) writeFileSync(process.env.VEDA_QA_PAYLOAD, JSON.stringify(saved));
  root.unmount();
  client.clear();
  const { visiblePageActions } = await import("../ai-agent-page-action.ts");
  const { scanControls } = await import("../ai-agent-ui.ts");
  document.body.innerHTML = `<main>
    <button><svg><title>Bulk Print</title></svg></button>
    <button data-veda-action="export-excel"></button>
    <button><img alt="Send Email"></button>
    <label aria-label="Import PDF"><input type="file" hidden></label>
    <button disabled aria-label="Export CSV"></button>
  </main>`;
  const expected = ["Bulk Print", "export excel", "Send Email", "Import PDF"];
  assert.deepEqual(visiblePageActions(), expected);
  assert.deepEqual(scanControls().map(c => c.name), expected);
  console.log("License and asset updates passed");
  process.exit(0);
}
main().catch(e => { console.error(e); process.exit(1); });
