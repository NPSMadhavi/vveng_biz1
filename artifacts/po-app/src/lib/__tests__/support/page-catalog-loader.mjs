// Test-only loader: serves `virtual:ai-agent-page-catalog` (a Vite virtual module) from the real
// sidebar and router, so nav tests run under plain Node/tsx.
// Use: node --import tsx --import ./src/lib/__tests__/support/page-catalog-register.mjs <test>
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildPageCatalog } from "../../../../scripts/ai-agent-page-catalog.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");

export async function resolve(specifier, context, next) {
  if (specifier === "virtual:ai-agent-page-catalog") return { url: "veda-test:page-catalog", shortCircuit: true };
  return next(specifier, context);
}

export async function load(url, context, next) {
  if (url === "veda-test:page-catalog") {
    return { format: "module", source: `export default ${JSON.stringify(buildPageCatalog(root))};`, shortCircuit: true };
  }
  return next(url, context);
}
