import { installLiveDataUpdates } from "./lib/live-data-updates";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { bootstrapBrowserSession } from "./lib/browser-session";
import { installBrowserSuggestionBlocker } from "./lib/block-browser-suggestions";

// After a redeploy, a tab opened on the old build asks for page files that no longer exist, so the
// page (e.g. New Employee) never opens. Reload once to pick up the new build instead of failing.
{
  const KEY = "bizone_chunk_reload_at";
  const reloadOnce = () => {
    try {
      const last = Number(sessionStorage.getItem(KEY) || 0);
      if (Date.now() - last < 30_000) return false; // already tried: avoid a reload loop
      sessionStorage.setItem(KEY, String(Date.now()));
    } catch { /* storage blocked: still reload once */ }
    window.location.reload();
    return true;
  };
  window.addEventListener("vite:preloadError", (event) => {
    if (reloadOnce()) event.preventDefault();
  });
  window.addEventListener("unhandledrejection", (event) => {
    const msg = String((event.reason as any)?.message || event.reason || "");
    if (/Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Expected a JavaScript-or-Wasm module script/i.test(msg)) {
      if (reloadOnce()) event.preventDefault();
    }
  });
}

// Suppress benign browser noise before Vite/Replit runtime overlays see it.
// Chrome fires ErrorEvents with null `error` for ResizeObserver loops (common
// when opening Radix Dialog/Popover), which the overlay shows as
// "(unknown runtime error)" with a blank body.
if (import.meta.env.DEV) {
  const isBenignNoise = (message: string, error: unknown) => {
    if (error == null && (!message || /ResizeObserver|Script error/i.test(message))) return true;
    if (/ResizeObserver loop/i.test(message)) return true;
    return false;
  };

  window.addEventListener(
    "error",
    (event) => {
      if (isBenignNoise(event.message || "", event.error)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );

  window.addEventListener(
    "unhandledrejection",
    (event) => {
      const reason = event.reason;
      if (reason == null) {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      // SpeechRecognition / Media errors are Event-like, not Error instances
      if (typeof reason === "object" && !(reason instanceof Error) && "error" in (reason as object)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );
}

function start() {
  bootstrapBrowserSession();
  installLiveDataUpdates();
  createRoot(document.getElementById("root")!).render(<App />);
  installBrowserSuggestionBlocker();
}

void start();
