/**
 * Build a rich snapshot of the CURRENT BizOne form for the server FormSession.
 * Prefers registered RHF schemas (useAiAgentForm) and falls back to DOM scan.
 */
import { getActiveVedaForm } from "@/hooks/useAiAgentForm";
import { openDialogFormRoot, scanVisibleFormFields, type VisibleFormFieldInfo } from "@/hooks/useAiAgentFormFill";

export type ClientFormSnapshot = {
  path: string;
  formId: string;
  module: string;
  recordId: string | number | null;
  mode: "create" | "edit" | "view" | "unknown";
  isDirty: boolean;
  fields: VisibleFormFieldInfo[];
  values: Record<string, unknown>;
  errors: Record<string, string>;
};

function moduleFromPath(path: string): string {
  const p = String(path || "").split("?")[0].toLowerCase();
  if (/\/employees?\b/.test(p)) return "employees";
  if (/\/assets?\b/.test(p)) return "assets";
  if (/\/licenses?\b/.test(p)) return "licenses";
  if (/\/stock\b/.test(p)) return "stock_items";
  if (/\/customers?\b/.test(p)) return "customers";
  if (/\/vendors?\b/.test(p)) return "vendors";
  if (/\/invoices?\b/.test(p)) return "invoices";
  if (/\/quotations?\b/.test(p)) return "quotations";
  if (/\/purchase-orders?\b/.test(p)) return "purchase_orders";
  if (/\/sales-orders?\b/.test(p)) return "sales_orders";
  if (/\/delivery-orders?\b/.test(p)) return "delivery_orders";
  if (/\/projects?\b/.test(p)) return "projects";
  return "unknown";
}

function modeFromPath(path: string): ClientFormSnapshot["mode"] {
  const p = String(path || "").toLowerCase();
  if (/[?&]vedaNew=1\b/.test(p) || /\/new(?:\/|$|\?)/.test(p)) return "create";
  if (/\/edit(?:\/|$|\?)/.test(p)) return "edit";
  if (/\/view(?:\/|$|\?)/.test(p)) return "view";
  if (/\/\d+(?:\/|$|\?)/.test(p)) return "edit";
  return "unknown";
}

function recordIdFromPath(path: string): string | number | null {
  const m = String(path || "").match(/\/(\d+)(?:\/(?:edit|view))?\/?(?:\?|$)/);
  return m ? Number(m[1]) : null;
}

/**
 * A form value as text for the assistant. Dates read as YYYY-MM-DD (local day), not
 * "Fri May 15 1992 00:00:00 GMT+0800"; empty values are null; objects never throw.
 */
export function snapshotValue(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    const p = (n: number) => String(n).padStart(2, "0");
    return `${raw.getFullYear()}-${p(raw.getMonth() + 1)}-${p(raw.getDate())}`;
  }
  if (Array.isArray(raw)) {
    const parts = raw.map(snapshotValue).filter((v): v is string => Boolean(v));
    return parts.length ? parts.join(", ") : null;
  }
  if (typeof raw === "object") {
    try { return JSON.stringify(raw).slice(0, 200); } catch { return null; }
  }
  return String(raw);
}

export function collectFormSnapshot(currentPath?: string): ClientFormSnapshot | null {
  if (typeof document === "undefined") return null;
  const path =
    currentPath
    || (typeof window !== "undefined" ? window.location.pathname + window.location.search : "");
  // A pop-up open over the page is the form being worked on: ignore the page's registered form
  // unless it lives inside that pop-up.
  const dialog = openDialogFormRoot();
  const registered = getActiveVedaForm();
  const reg = registered && (!dialog || dialog.querySelector(`#${CSS.escape(registered.formId)}`)) ? registered : null;
  const domFields = scanVisibleFormFields();
  if (!reg && domFields.length === 0) return null;

  const values: Record<string, unknown> = reg ? { ...reg.getValues() } : {};
  const errors = reg ? reg.getErrors() : {};
  const fields: VisibleFormFieldInfo[] = [];

  if (reg) {
    const seen = new Set<string>();
    for (const f of reg.fields) {
      seen.add(f.name);
      const raw = values[f.name];
      fields.push({
        name: f.name,
        label: f.label || f.name,
        type: f.type,
        required: Boolean(f.required),
        options: f.options?.map((o) => o.label || o.value),
        value: snapshotValue(raw),
        disabled: false,
      });
    }
    // Merge any visible DOM-only fields not in the registry
    for (const d of domFields) {
      if (seen.has(d.name)) continue;
      fields.push(d);
      if (d.value != null && d.value !== "" && values[d.name] === undefined) {
        values[d.name] = d.value;
      }
    }
  } else {
    for (const d of domFields) {
      fields.push(d);
      if (d.value != null && d.value !== "") values[d.name] = d.value;
    }
  }

  return {
    path,
    formId: reg?.formId || path || "form",
    module: moduleFromPath(path),
    recordId: recordIdFromPath(path),
    mode: modeFromPath(path),
    isDirty: reg ? reg.isDirty() : fields.some((f) => f.value != null && String(f.value).trim() !== ""),
    fields,
    values,
    errors,
  };
}
