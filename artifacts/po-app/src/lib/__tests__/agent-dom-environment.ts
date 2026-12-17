import { createRequire } from "node:module";
import path from "node:path";

let JSDOM: any;
try {
  const base = process.env.VEDA_JSDOM ? path.join(process.env.VEDA_JSDOM, "x.js") : import.meta.url;
  ({ JSDOM } = createRequire(base)("jsdom"));
} catch {
  console.log("agent DOM test: skipped (set VEDA_JSDOM to a folder with jsdom installed)");
  process.exit(0);
}

export const dom = new JSDOM("<!doctype html><html><body><main id='app'></main></body></html>", {
  url: "http://localhost/accounting/journal-entries/new",
  pretendToBeVisual: true,
});
export const w = dom.window as any;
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
