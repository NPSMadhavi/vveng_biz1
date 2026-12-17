import { queryClient } from "@/operations-8june/lib/queryClient";

export function isDashboardDataKey(key: readonly unknown[]): boolean {
  const first = String(key[0] ?? "");
  return first.startsWith("dashboard-") || first === "stock-items-dashboard"
    || first === "financial-years" || first === "fy-opening-summary"
    || first === "payment-ledger-balances" || first.startsWith("income-expenses")
    || /^\/api\/(invoices|purchase-orders|quotations|delivery-orders)(?:\?|$)/.test(first);
}

export function isApiDataWrite(url: string, method: string, origin: string): boolean {
  try {
    const parsed = new URL(url, origin);
    return parsed.origin === origin && parsed.pathname.startsWith("/api/")
      && /^(POST|PUT|PATCH|DELETE)$/.test(method.toUpperCase())
      && !/^\/api\/(ai|auth|voice|chat)(?:\/|$)/.test(parsed.pathname);
  } catch { return false; }
}

let installed = false;

/** Refresh raw-fetch form writes as well as React Query mutations, across open tabs. */
export function installLiveDataUpdates() {
  if (installed) return;
  installed = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const refresh = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      void queryClient.invalidateQueries({ predicate: (q) => isDashboardDataKey(q.queryKey) });
    }, 150);
  };
  const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("bizone-data-updates");
  if (channel) channel.onmessage = refresh;
  const original = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const response = await original(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const method = init?.method ?? (input instanceof Request ? input.method : "GET");
    if (response.ok && isApiDataWrite(url, method, window.location.origin)) {
      refresh();
      channel?.postMessage("updated");
    }
    return response;
  };
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refresh();
  });
}
