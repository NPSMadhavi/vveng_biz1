// Node 24: node --env-file=artifacts/api-server/.env scripts/verify-veda.mjs --live
// Only synthetic requests are sent. Never execute the model's proposed actions.
import fs from "node:fs";
import ts from "typescript";
import assert from "node:assert/strict";
import { directVedaRequest, vedaResultMessage } from "../artifacts/api-server/src/lib/ai-agent-routing.ts";
import { vedaChat } from "../artifacts/api-server/src/lib/ai-agent-gateway.ts";

const read = file => fs.readFileSync(new URL("../artifacts/" + file, import.meta.url), "utf8");
const source = read("api-server/src/routes/agent.ts");
const app = read("po-app/src/App.tsx");
// Load pure definitions only, without starting Express or connecting to a database.
const tree = ts.createSourceFile("agent.ts", source, ts.ScriptTarget.Latest, true);
const definitions = new Map();
function visit(node) {
  if (ts.isFunctionDeclaration(node) && node.name) definitions.set(node.name.text, node.getText());
  if (ts.isVariableDeclaration(node)) definitions.set(node.name.getText(), "const " + node.getText() + ";");
  ts.forEachChild(node, visit);
}
visit(tree);
const names = ["AGENT_TOOLS", "OPEN_FORM_ENTITY_MAP", "KNOWN_TOOL_NAMES", "parseInlineCallArgs", "parseGatewayAssistantReply",
  "toolCatalogForPrompt", "gatewayCompactSystemPrompt", "classifyIntent"];
const code = names.map(name => {
  if (!definitions.has(name)) throw Error("Missing " + name);
  return definitions.get(name);
}).join("\n");
const api = Function(ts.transpile(code, { target: ts.ScriptTarget.ES2022 }) + "return {" + names.join(",") + "}")();
const tools = api.AGENT_TOOLS;
const routes = new Set([...app.matchAll(/<Route\s+path="([^"]+)"/g)].map(m => m[1]));
for (const form of api.OPEN_FORM_ENTITY_MAP) {
  const matched = api.OPEN_FORM_ENTITY_MAP.find(item => item.keys.test(form.entity.replaceAll("_", " ")));
  assert.equal(matched?.entity, form.entity);
  assert(routes.has(form.path.split("?")[0]), form.path);
}
console.log(api.OPEN_FORM_ENTITY_MAP.length, "form mappings passed");
const missing = tools.filter(t => !source.includes('case "' + t.function.name + '"'));
console.log(routes.size, "routes,", tools.length, "tools, missing switch cases:", missing.map(t=>t.function.name));
if (missing.length) process.exitCode = 1;
const prompt = api.gatewayCompactSystemPrompt(1, "/dashboard", "2026-12-04", tools, "");
const invalid = [...new Set(prompt.match(/(?<!\w)\/[a-z][a-z-]*(?:\/[a-z-]+)*/g))].filter(p=>!routes.has(p));
if (invalid.length) process.exitCode = 1;
console.log("Check prompt paths:", invalid);
const cases = [
  ["Find customer Acme", "searchCustomers"],
  ["Find vendor Acme", "searchVendors"],
  ["Find quotations for Acme", "searchQuotations"],
  ["Find invoices for Acme", "searchInvoices"],
  ["Find purchase orders for Acme", "searchPurchaseOrders"],
  ["Find delivery orders for Acme", "searchDeliveryOrders"],
  ["Find vendor invoices for Acme", "searchVendorInvoices"],
  ["Find goods received notes for Acme", "searchGRN"],
  ["Find stock item DemoWidget", "searchStockItems"],
  ["Find employee Alex", "searchEmployees"],
  ["Find asset DemoPrinter", "searchAssets"],
  ["What is our revenue this month?", "getFinancialStats", "period", "this-month"],
  ["Open payroll", "navigateTo", "path", "/payroll"],
  ["Open the sales orders page", "navigateTo", "path", "/sales-orders"],
  ["Open the trial balance", "navigateTo", "path", "/accounting/trial-balance"],
  ["Open bank reconciliation", "navigateTo", "path", "/accounting/bank-reconciliation"],
  ["Open the stock transfer page", "navigateTo", "path", "/inventory/stock-transfer"],
  ["Open backup settings", "navigateTo", "path", "/settings/backups"],
];
for (const [message, expected, key, value] of cases) {
  const action = directVedaRequest(message);
  assert.equal(action?.name, expected, message);
  assert.equal(action.arguments[key || "query"], value || message.split(" ").at(-1), message);
  if (key === "path") assert(routes.has(value));
}
for (const msg of ["Find vendor Acme and send email", "Delete customer Acme", "Open payroll then save", "Show revenue for 2019"]) {
  assert.equal(directVedaRequest(msg), null);
}
console.log(cases.length, "direct requests and 4 exclusions passed");
if (process.argv.includes("--tenant-read")) {
  // Run with --import tsx. Use only the configured local restored company.
  const url = new URL(process.env.DATABASE_URL);
  assert.equal(url.hostname, "localhost");
  assert.equal(url.port, "5433");
  assert.equal(url.pathname, "/BizoneDB");
  url.pathname = "/bizone_madhuinfotech";
  const { default: pg } = await import("pg");
  const { drizzle } = await import("drizzle-orm/node-postgres");
  const orm = await import("drizzle-orm");
  const schema = await import("../lib/db/src/schema/index.ts");
  const pool = new pg.Client({ connectionString: url.href });
  await pool.connect();
  try {
    await pool.query("BEGIN READ ONLY");
    const { rows } = await pool.query("select id from companies");
    assert.deepEqual(rows, [{id:26}]);
    const deps = {pool, db:drizzle(pool)};
    for (const key of ["eq","gte","lt","ilike","or","and","desc","ne"]) deps[key] = orm[key];
    for (const [key, val] of Object.entries(schema)) if (key.endsWith("Table")) deps[key] = val;
    const allowed = new Set(cases.map(c=>c[1]).filter(n=>n.startsWith("search") || n==="getFinancialStats"));
    deps.authorizeTool = (_, name) => allowed.has(name) ? null : {error:"Outside read test"};
    const sqlCode = ["queryTokens","tokenOr","periodStartDate","executeTool"].map(n=>definitions.get(n)).join("\n");
    const execute = Function(...Object.keys(deps), ts.transpile(sqlCode,{target:ts.ScriptTarget.ES2022})+";return executeTool")(...Object.values(deps));
    for (const name of allowed) {
      await pool.query("SAVEPOINT lookup");
      try {
        const result = await execute(name,{query:"VedaSyntheticTest49375",period:"last-month"},26,0,{});
        assert(result && !result.error);
        console.log("PASS SQL",name);
      } catch(e) {
        console.log("FAIL SQL",name,e.cause?.code || e.code || e.name,e instanceof ReferenceError ? e.message : "");
        process.exitCode = 1;
      } finally { await pool.query("ROLLBACK TO lookup"); }
    }
  } finally { await pool.query("ROLLBACK"); await pool.end(); }
}
if (!process.argv.includes("--live")) process.exit(process.exitCode || 0);
let passed = 0;
for (const [message, expected, key, value] of cases) {
  try {
    const direct = directVedaRequest(message);
    const response = await vedaChat(vedaResultMessage(message, direct.name,
      JSON.stringify(key === "path" ? {path:value, navigated:true} : key === "period" ?
        {period:value,totalIncome:1234} : [{name:"ExampleRecord42"}])), { systemPrompt: prompt, timeoutMs: 45000 });
    const calls = api.parseGatewayAssistantReply(response).toolCalls;
    if (!calls.length && process.argv.includes("--verbose")) console.log(response.slice(0,180));
    const ok = !calls.length && (key === "period" ? /1,?234/.test(response) :
      key === "path" ? response.toLowerCase().includes(value.split("/").at(-1).split("-")[0]) : /ExampleRecord42/i.test(response));
    if (ok) passed++;
    console.log(ok ? "PASS" : "FAIL", message);
  } catch (error) { console.log("ERROR", message, error.name); }
}
console.log(passed, "/", cases.length, "gateway synthetic result checks passed");
if (passed !== cases.length) process.exitCode = 1;
