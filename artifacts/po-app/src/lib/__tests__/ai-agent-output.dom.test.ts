import assert from "node:assert/strict";
import "./agent-dom-environment.ts";
import { runPageAction } from "../ai-agent-page-action.ts";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
globalThis.PointerEvent ??= MouseEvent as typeof PointerEvent;
Object.defineProperty(window.HTMLCanvasElement.prototype, "getContext", { value: () => null });
Object.assign(globalThis, { Blob: window.Blob, FormData: window.FormData, File: window.File });
// jsdom has no image decoder. Use the PDF generator's original-image fallback.
Object.defineProperty(window.HTMLImageElement.prototype, "src", {
  set() { this.dispatchEvent(new Event("error")); },
});
const images = registerHooks({
  load(url, context, next) {
    if (url.endsWith(".png")) return { format: "module", shortCircuit: true, source: 'export default "data:image/png;base64,' + readFileSync(new URL(url)).toString("base64") + '"' };
    const loaded = next(url, context);
    if (url.endsWith("/lib/pdf.ts")) {
      return { ...loaded, source: String(loaded.source).replaceAll("import.meta.env.BASE_URL", '"/"') };
    }
    return loaded;
  },
});
const { vedaAutoSendDocumentEmail } = await import("../ai-agent-send-email.ts");
images.deregister();

const pressed: string[] = [];
for (const label of ["Print", "Bulk Print", "Individual Print"]) {
  const el = document.createElement("button");
  el.setAttribute("aria-label", label);
  el.onclick = () => { pressed.push(label); };
  document.querySelector("main")!.append(el);
}
for (const label of ["Bulk Print", "Individual Print", "Print"]) {
  const action = await runPageAction("print", undefined, undefined, label);
  assert.equal(action.ok, true, action.note);
  assert.equal(pressed.at(-1), label);
}
const cancelled = AbortSignal.abort();
await assert.rejects(runPageAction("print", undefined, undefined, "Bulk Print", undefined, cancelled));
assert.equal(pressed.length, 3);

let sends = 0;
let marked = 0;
let reject = false;
globalThis.fetch = window.fetch = async (url, init) => {
  if (String(url).startsWith("/fonts/")) return new Response(readFileSync(new URL("../../../public" + url, import.meta.url)));
  if (url === "/api/send-email") {
    sends++;
    const data = init!.body as FormData;
    assert.equal(data.get("to"), "qa@example.invalid");
    const pdf = data.get("pdf") as File;
    const prefix = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(pdf.slice(0, 5));
    });
    assert.equal(prefix, "%PDF-");
    return Response.json({}, {status: reject ? 500 : 200});
  }
  if (String(url).endsWith("/mark-sent")) marked++;
  return Response.json({ id: 42, poNumber:"QA-42", vendorName:"Example", items:[], total:"0", date:"2026-01-01" });
};
const options = { docType:"po" as const, id:42, recipients:["qa@example.invalid"], company:{name:"Test"} };
assert.equal((await vedaAutoSendDocumentEmail({...options, signal:cancelled})).ok,false);
assert.equal(sends,0);
const sent = await vedaAutoSendDocumentEmail(options);
assert.ok(sent.ok, JSON.stringify(sent));
reject = true;
assert.equal((await vedaAutoSendDocumentEmail(options)).ok,false);
assert.equal(sends,2);
assert.equal(marked,1);
console.log("Print selection, cancellation, PDF email payload and failed delivery checks passed");
