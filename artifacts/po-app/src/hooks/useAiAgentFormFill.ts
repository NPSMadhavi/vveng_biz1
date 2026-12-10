import { useEffect } from "react";
import type { UseFormReturn } from "react-hook-form";
import { parseSingaporePhoneDigits } from "@/lib/singapore-phone";
import { normalizeCurrency } from "@/lib/currencies";
import { validateFieldValue } from "@/lib/ai-agent-field-value";

const PENDING_KEY = "__vedaPendingFormFill";

/** Common aliases the model may send instead of RHF field names. */
const FIELD_ALIASES: Record<string, string> = {
  customer: "customerName",
  client: "customerName",
  client_name: "customerName",
  clientName: "customerName",
  customer_name: "customerName",
  vendor: "vendorName",
  supplier: "vendorName",
  supplier_name: "vendorName",
  supplierName: "vendorName",
  vendor_name: "vendorName",
  contact: "contactPerson",
  contact_person: "contactPerson",
  contact_email: "contactEmail",
  customer_address: "customerAddress",
  customer_contact: "customerContact",
  customer_contact_email: "customerContactEmail",
  payment_terms: "paymentTerms",
  payment_term: "paymentTerms",
  paymentTerm: "paymentTerms",
  terms: "paymentTerms",
  delivery_date: "deliveryDate",
  delivery_address: "deliveryAddress",
  deliveryAddress: "deliveryAddress",
  ship_to_address: "shipToAddress",
  shipping_address: "shipToAddress",
  shippingAddress: "shipToAddress",
  shipTo: "shipToAddress",
  ship_to: "shipToAddress",
  po_ref_no: "poRefNo",
  po_number: "poRefNo",
  poNumber: "poRefNo",
  po_no: "poRefNo",
  poNo: "poRefNo",
  poRef: "poRefNo",
  reference: "poRefNo",
  refNo: "poRefNo",
  invoice_date: "issueDate",
  invoiceDate: "issueDate",
  order_date: "issueDate",
  orderDate: "issueDate",
  date: "issueDate",
  note: "notes",
  customer_note: "customerNote",
  customer_notes: "customerNote",
  customerNote: "customerNote",
  delivery_instructions: "deliveryInstructions",
  deliveryInstructions: "deliveryInstructions",
  terms_and_conditions: "termsAndConditions",
  termsAndConditions: "termsAndConditions",
  quotation_terms: "quotationTerms",
  unit_price: "unitPrice",
  postal_code: "postalCode",
  gst_registered: "gstRegistered",
  gst_no: "gstNo",
  is_active: "isActive",

  // Employee fields
  employee_id: "employeeId",
  employee_code: "employeeId",
  empId: "employeeId",
  emp_id: "employeeId",
  fullName: "name",
  full_name: "name",
  employeeName: "name",
  employee_name: "name",
  dept: "department",
  jobTitle: "designation",
  job_title: "designation",
  title: "designation",
  joiningDate: "joinDate",
  joining_date: "joinDate",
  date_of_joining: "joinDate",
  dob: "dateOfBirth",
  date_of_birth: "dateOfBirth",
  mobile: "phone",
  mobileNumber: "phone",
  phoneNumber: "phone",
  phone_number: "phone",
  mail: "email",
  emailAddress: "email",
  email_address: "email",
  pr_status: "prStatus",
  visa_type: "visaType",
  passport_number: "passportNumber",
  visa_number: "visaNumber",
  visaPermitNumber: "visaNumber",
  visa_permit_number: "visaNumber",
  nric_number: "nricNumber",
  passport_expiry: "passportExpiry",
  visa_expiry: "visaExpiry",
  nric_expiry: "nricExpiry",
  annual_salary: "annualSalary",
  monthlySalary: "salary",
  monthly_salary: "salary",
};

const DATE_KEYS = new Set([
  "joinDate",
  "dateOfBirth",
  "passportExpiry",
  "visaExpiry",
  "nricExpiry",
  "deliveryDate",
  "issueDate",
  "purchaseDate",
  "warrantyExpiry",
  "expiryDate",
]);

function coerceValue(key: string, value: unknown): unknown {
  if (value == null || value === "") return value;
  if (DATE_KEYS.has(key) || /(?:Date|Expiry)$/.test(key)) {
    if (value instanceof Date) return value;
    if (typeof value === "string") {
      if (/^\d{4}-\d{2}-\d{2}/.test(value.trim())) {
        if (key === "deliveryDate" || key === "issueDate" || key === "validUntil") {
          return value.trim().slice(0, 10);
        }
        const [y, m, d] = value.trim().slice(0, 10).split("-").map(Number);
        return new Date(y, m - 1, d);
      }
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return value;
      if (key === "deliveryDate" || key === "issueDate" || key === "validUntil") {
        return d.toISOString().slice(0, 10);
      }
      return d;
    }
  }
  if (key === "currency") {
    return normalizeCurrency(value);
  }
  if (key === "phone" && typeof value === "string") {
    return parseSingaporePhoneDigits(value);
  }
  if (key === "salary" || key === "annualSalary") {
    if (typeof value === "number") return String(value);
    if (typeof value === "string") return value.replace(/[^\d.]/g, "") || value;
    return String(value);
  }
  if (key === "status" && typeof value === "string") {
    const t = value.trim().toLowerCase().replace(/\s+/g, "_");
    if (t.startsWith("active")) return "active";
    if (t.includes("resign")) return "resigned";
    if (t.includes("hold")) return "on_hold";
    if (t.includes("termin")) return "terminated";
    return t;
  }
  if (key === "nationality" && typeof value === "string") {
    return value.trim();
  }
  if (key === "tax" && typeof value === "string") {
    const num = parseFloat(value.replace(/[^\d.]/g, ""));
    return Number.isFinite(num) ? num : value;
  }
  if (key === "discountAmount" && typeof value === "string") {
    const num = parseFloat(value.replace(/[^\d.]/g, ""));
    return Number.isFinite(num) ? num : value;
  }
  if (key === "gstRegistered" || key === "isActive") {
    if (typeof value === "string") {
      const t = value.toLowerCase();
      if (["true", "yes", "1", "y"].includes(t)) return true;
      if (["false", "no", "0", "n"].includes(t)) return false;
    }
  }
  return value;
}

function normalizeFields(fields: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [rawKey, rawVal] of Object.entries(fields)) {
    const key = FIELD_ALIASES[rawKey] || FIELD_ALIASES[rawKey.replace(/([A-Z])/g, "_$1").toLowerCase()] || rawKey;
    const check = validateFieldValue(key, rawVal);
    if (!check.ok) continue;
    out[key] = coerceValue(key, check.value);
  }
  if (out.salary != null && out.salary !== "" && (out.annualSalary == null || out.annualSalary === "")) {
    const n = parseFloat(String(out.salary));
    if (Number.isFinite(n)) out.annualSalary = (n * 12).toFixed(2);
  }
  return out;
}

/** Top-level keys the line-item block below consumes on forms with an `items` array. */
const LINE_ITEM_KEYS = new Set([
  "description", "item", "itemName", "qty", "quantity", "unitPrice", "price", "rate", "discount", "uom",
]);

function applyFields(form: UseFormReturn<any>, fields: Record<string, unknown>) {
  const normalized = normalizeFields(fields);

  // 1. Direct form fields. Resolve the model's key to the form's real field name
  // case/format-insensitively ("Customer Name" / customer_name -> customerName).
  const currentValues = (form.getValues() || {}) as Record<string, unknown>;
  const knownByNorm = new Map<string, string>();
  for (const k of Object.keys(currentValues)) knownByNorm.set(normalizeFieldKey(k), k);
  const unmatched: Record<string, unknown> = {};

  Object.entries(normalized).forEach(([key, value]) => {
    if (key === "items" || key === "item" || key === "lineItem" || key === "lineItems") return;
    const target = key in currentValues ? key : knownByNorm.get(normalizeFieldKey(key));
    const isLineItemKey = Array.isArray(currentValues.items) && LINE_ITEM_KEYS.has(key);
    if (!target && !isLineItemKey) unmatched[key] = value;
    try {
      form.setValue((target || key) as any, value as any, {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      });
    } catch {
      // ignore
    }
  });

  // Keys the form model doesn't know (label-style names, uncontrolled inputs):
  // also try the visible DOM so they still land like a human typing them.
  if (Object.keys(unmatched).length > 0) fillVisibleDomForm(unmatched);

  // 2. Line item handling for document forms (invoices, sales orders, purchase orders, quotations, etc.)
  const currentItems = form.getValues("items");
  if (Array.isArray(currentItems)) {
    // If incoming payload has an items array
    if (Array.isArray(normalized.items)) {
      const updated = normalized.items.map((it: any, idx: number) => {
        const base = currentItems[idx] || currentItems[0] || {};
        return {
          ...base,
          type: it.type || base.type || "item",
          description: String(it.description || it.name || it.item || base.description || ""),
          qty: Number(it.qty ?? it.quantity ?? base.qty ?? 1),
          unitPrice: Number(it.unitPrice ?? it.price ?? it.rate ?? base.unitPrice ?? 0),
          discount: Number(it.discount ?? base.discount ?? 0),
          uom: String(it.uom || base.uom || ""),
        };
      });
      form.setValue("items" as any, updated as any, {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      });
    } else if (normalized.description || normalized.item || normalized.itemName) {
      // Single line item provided directly as top-level fields
      const desc = String(normalized.description || normalized.item || normalized.itemName || "");
      const qty = Number(normalized.qty ?? normalized.quantity ?? 1);
      const price = Number(normalized.unitPrice ?? normalized.price ?? normalized.rate ?? 0);
      const itemsCopy = [...currentItems];

      // If first row is blank, replace it; otherwise append
      const firstRow = itemsCopy[0];
      const isFirstBlank = firstRow && !firstRow.description?.trim() && (!firstRow.unitPrice || firstRow.unitPrice === 0);

      if (isFirstBlank) {
        itemsCopy[0] = {
          ...firstRow,
          description: desc,
          qty: qty || firstRow.qty || 1,
          unitPrice: price || firstRow.unitPrice || 0,
        };
      } else {
        itemsCopy.push({
          ...(firstRow || {}),
          type: "item",
          sectionLabel: "",
          partNumber: "",
          description: desc,
          qty: qty || 1,
          uom: String(firstRow?.uom || ""),
          unitPrice: price || 0,
          discount: 0,
          isFoc: false,
          isStockItem: false,
          selectedSerials: [],
          selectedSerialIds: [],
          itemImage: "",
        });
      }
      form.setValue("items" as any, itemsCopy as any, {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      });
    }
  }

  // 3. Auto-enrich directory contact details if customerName or vendorName was filled
  const targetPartyName = normalized.customerName || normalized.vendorName;
  const partyType = normalized.customerName ? "customer" : normalized.vendorName ? "vendor" : null;
  if (typeof targetPartyName === "string" && targetPartyName.trim() && partyType) {
    void fetch(`/api/contacts?type=${partyType}`, { credentials: "include" })
      .then(r => r.ok ? r.json() : [])
      .then((contacts: any[]) => {
        const query = targetPartyName.trim().toLowerCase();
        const match = contacts.find((c: any) =>
          c.name?.toLowerCase() === query || c.name?.toLowerCase().includes(query)
        );
        if (match) {
          window.dispatchEvent(new CustomEvent("veda:select-contact", {
            detail: { type: partyType, contact: match },
          }));
          if (partyType === "customer") {
            if (match.address && !form.getValues("customerAddress")) form.setValue("customerAddress" as any, match.address, { shouldDirty: true });
            if (match.contact && !form.getValues("customerContact")) form.setValue("customerContact" as any, match.contact, { shouldDirty: true });
            if (match.email && !form.getValues("customerContactEmail")) form.setValue("customerContactEmail" as any, match.email, { shouldDirty: true });
          } else {
            if (match.address && !form.getValues("vendorAddress")) form.setValue("vendorAddress" as any, match.address, { shouldDirty: true });
            if (match.contact && !form.getValues("vendorContact")) form.setValue("vendorContact" as any, match.contact, { shouldDirty: true });
            if (match.email && !form.getValues("vendorContactEmail")) form.setValue("vendorContactEmail" as any, match.email, { shouldDirty: true });
          }
        }
      })
      .catch(() => {});
  }

  queuePending(normalized);
}

function queuePending(fields: Record<string, unknown>) {
  const pathname = typeof window !== "undefined" ? window.location.pathname : "";
  const prevRaw = (window as any)[PENDING_KEY] as { pathname?: string; at?: number; fields?: Record<string, unknown> } | undefined;
  const sameRouteFresh = prevRaw && prevRaw.pathname === pathname && prevRaw.at && Date.now() - prevRaw.at < 8000;
  const prevFields = sameRouteFresh && prevRaw?.fields ? prevRaw.fields : {};
  (window as any)[PENDING_KEY] = {
    pathname,
    at: Date.now(),
    fields: { ...prevFields, ...fields },
  };
}

function takePending(): Record<string, unknown> | null {
  const raw = (window as any)[PENDING_KEY] as { pathname?: string; at?: number; fields?: Record<string, unknown> } | Record<string, unknown> | undefined;
  (window as any)[PENDING_KEY] = null;
  if (!raw || typeof raw !== "object") return null;
  if ("fields" in raw && raw.fields && typeof raw.fields === "object") {
    const entry = raw as { pathname?: string; at?: number; fields: Record<string, unknown> };
    if (entry.at && Date.now() - entry.at > 8000) return null;
    if (entry.pathname && typeof window !== "undefined" && entry.pathname !== window.location.pathname) {
      return null;
    }
    return { ...entry.fields };
  }
  return { ...(raw as Record<string, unknown>) };
}

let _reactHookFormHandledAt = 0;

function normalizeFieldKey(s: string): string {
  return String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

/**
 * Every control a person can operate on a BizOne form: native inputs, Radix/cmdk
 * dropdown triggers (button role=combobox) and Radix checkboxes/switches.
 */
const CONTROL_SELECTOR =
  'input, textarea, select, button[role="combobox"], [role="checkbox"]:not(input), [role="switch"]:not(input)';

type ControlKind = "text" | "native-select" | "native-check" | "listbox" | "toggle";

function controlKind(el: HTMLElement): ControlKind {
  if (el instanceof HTMLSelectElement) return "native-select";
  if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) return "native-check";
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return "text";
  const role = el.getAttribute("role");
  if (role === "checkbox" || role === "switch") return "toggle";
  return "listbox";
}

/** Radix marks disabled with data-disabled=""; cmdk writes data-disabled="false" on enabled items. */
function isDataDisabled(el: Element): boolean {
  return el.hasAttribute("data-disabled") && el.getAttribute("data-disabled") !== "false";
}

function textOf(el: Element | null | undefined): string {
  return String(el?.textContent || "").replace(/\s+/g, " ").trim();
}

/** Controls that count as "a field" (Radix hidden bubble inputs are part of their trigger). */
function countFieldControls(scope: Element): number {
  return Array.from(scope.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)).filter((c) => {
    if (c.getAttribute("aria-hidden") === "true") return false;
    if (c instanceof HTMLInputElement && c.type === "hidden") return false;
    return true;
  }).length;
}

const LABEL_SELECTOR = "label, [data-slot='label'], [data-veda-label]";

/**
 * The label that belongs to THIS control. A container label is only trusted when
 * that container holds no other field, so grid layouts never borrow a neighbour's label.
 */
function resolveOwnLabel(el: HTMLElement): string {
  return resolveOwnLabelRaw(el).replace(/\*/g, "").replace(/\s+/g, " ").trim();
}

/** Same as resolveOwnLabel but keeps the "*" required marker. */
function resolveOwnLabelRaw(el: HTMLElement): string {
  const aria = el.getAttribute("aria-label");
  if (aria && aria.trim()) return aria.trim();
  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const t = labelledBy.split(/\s+/).map((id) => textOf(document.getElementById(id))).filter(Boolean).join(" ");
    if (t) return t;
  }
  const id = el.getAttribute("id");
  if (id) {
    const lbl = document.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (textOf(lbl)) return textOf(lbl);
  }
  const parentLabel = el.closest("label");
  if (parentLabel && textOf(parentLabel)) return textOf(parentLabel);

  let cur: Element = el;
  for (let depth = 0; depth < 4; depth++) {
    // <Label>Name</Label><Input/> siblings (label directly before the control/its wrapper)
    let sib = cur.previousElementSibling;
    for (let i = 0; sib && i < 2; i++, sib = sib.previousElementSibling) {
      if (sib.matches(LABEL_SELECTOR) && textOf(sib)) return textOf(sib);
      if (sib.matches(CONTROL_SELECTOR) || sib.querySelector(CONTROL_SELECTOR)) break;
    }
    const parent = cur.parentElement;
    if (!parent || parent.matches("form, main, body, [role='dialog'], [data-veda-form]")) break;
    if (countFieldControls(parent) > 1) {
      // Grouped control (e.g. "Phone": [country select][number input]) — use the group's own
      // label placed right before the group, then stop climbing.
      const groupLabel = parent.previousElementSibling;
      if (groupLabel?.matches(LABEL_SELECTOR) && textOf(groupLabel)) return textOf(groupLabel);
      break;
    }
    const lbl = Array.from(parent.querySelectorAll(LABEL_SELECTOR)).find((l) => !l.contains(el) && textOf(l));
    if (lbl) return textOf(lbl);
    cur = parent;
  }
  return (el.getAttribute("placeholder") || realFieldName(el) || "").trim();
}

function getElementLabelText(el: HTMLElement): string {
  return [
    el.getAttribute("aria-label"),
    realFieldName(el),
    el.getAttribute("placeholder"),
    resolveOwnLabel(el),
  ].filter(Boolean).join(" ");
}

function setNativeReactValue(el: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, val: string) {
  const proto = el instanceof HTMLTextAreaElement
    ? HTMLTextAreaElement.prototype
    : el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  if (setter) setter.call(el, val);
  else (el as any).value = val;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

export interface VisibleFormFieldInfo {
  name: string;
  label: string;
  type: string;
  options?: string[];
  required?: boolean;
  editable?: boolean;
  value?: string | null;
  disabled?: boolean;
}

export function blurGlobalSearchInput() {
  if (typeof document === "undefined") return;
  const active = document.activeElement as HTMLElement | null;
  if (active && (active.closest("[data-veda-ignore]") || active.hasAttribute("data-global-search"))) {
    try { active.blur(); } catch {}
  }
  const searchEl = document.querySelector<HTMLElement>('[data-global-search="true"]');
  if (searchEl && document.activeElement === searchEl) {
    try { searchEl.blur(); } catch {}
  }
}

/** The top open pop-up (never Veda's panel) when it has fields of its own, else null. */
export function openDialogFormRoot(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"]:not([aria-hidden="true"]):not([data-state="closed"]), [aria-modal="true"]:not([aria-hidden="true"])')
  ).filter((el) => !el.closest("[data-veda-panel]") && !el.closest("[data-veda-ignore]"));
  const top = dialogs[dialogs.length - 1];
  if (!top || !top.querySelector("input:not([type=hidden]), textarea, select, button[role='combobox']")) return null;
  return top;
}

/**
 * True when a pop-up is open on top of the page and this react-hook-form instance is NOT inside it
 * (the page's form behind the pop-up). Then Veda's values belong to the pop-up, not to this form.
 */
function formIsBehindOpenDialog(form: UseFormReturn<any>): boolean {
  const dlg = openDialogFormRoot();
  if (!dlg) return false;
  const refs: Element[] = [];
  const walk = (o: any, depth: number) => {
    if (!o || typeof o !== "object" || depth > 5) return;
    for (const v of Object.values(o)) {
      const ref = (v as any)?._f?.ref;
      if (ref instanceof Element) refs.push(ref);
      else if (v && typeof v === "object" && !(v as any)._f) walk(v, depth + 1);
    }
  };
  try { walk((form.control as any)?._fields, 0); } catch { /* ignore */ }
  if (refs.length === 0) return true; // no DOM refs: cannot be the pop-up's form → the pop-up wins
  return !refs.some((r) => dlg.contains(r));
}

export function getActiveFormRoot(): Element | null {
  if (typeof document === "undefined") return null;
  const dialogs = Array.from(
    document.querySelectorAll<HTMLElement>('[role="dialog"]:not([aria-hidden="true"]), [aria-modal="true"]:not([aria-hidden="true"])')
  ).filter((el) => !el.closest("[data-veda-panel]") && !el.closest("[data-veda-ignore]"));
  if (dialogs.length > 0) return dialogs[dialogs.length - 1];

  return (
    document.querySelector('[data-veda-form="true"]') ||
    document.querySelector("main form") ||
    document.querySelector("form") ||
    // Many BizOne pages (vendor invoices, GRN, journals, timesheets, projects, settings)
    // keep fields in React state without a <form>; on those pages the page body is the form.
    (isFormishLocation() ? document.querySelector("main") : null) ||
    null
  );
}

/** Create/edit/settings/inline-form screens where the whole <main> area is an editable form. */
function isFormishLocation(): boolean {
  if (typeof window === "undefined") return false;
  const p = window.location.pathname || "";
  if (
    /\/(?:new|edit)(?:\/|$)/.test(p)
    || /^\/settings(?:\/|$)/.test(p)
    || /^\/payroll\/ir8a(?:\/|$)/.test(p)
    || (window.location.search || "").includes("vedaNew=1")
  ) {
    return true;
  }
  if (typeof document !== "undefined") {
    const main = document.querySelector("main");
    if (main) {
      const labeledInputs = Array.from(main.querySelectorAll("input:not([type=hidden]):not([type=search]):not([type=checkbox]):not([type=radio]), textarea, select, button[role='combobox']"))
        .filter((el) => {
          const h = el as HTMLElement;
          if (h.closest("[data-veda-panel], [data-veda-ignore], table")) return false;
          if (h.hasAttribute("data-global-search")) return false;
          return resolveOwnLabel(h) !== "";
        });
      if (labeledInputs.length >= 2) return true;
    }
  }
  return false;
}

export function isElementInsideActiveForm(el: Element | null): boolean {
  if (!el) return false;
  if (el.closest("[data-veda-ignore], [data-veda-panel], header, nav, aside")) return false;
  if (el.hasAttribute("data-global-search")) return false;
  const root = getActiveFormRoot();
  if (!root) return false;
  return root.contains(el);
}

/**
 * BizOne's <Input>/<Textarea> render readonly + data-autofill-lock="1" until first focus
 * (blocks browser autofill). That is not a real read-only field: Veda may type into it.
 * A field is truly read-only only when the component itself was given readOnly.
 */
function isTrulyReadOnly(el: HTMLElement): boolean {
  if (!(el as HTMLInputElement).readOnly) return false;
  if (el.getAttribute("data-autofill-lock") !== "1") return true;
  const fiberKey = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
  let fiber: any = fiberKey ? (el as any)[fiberKey] : null;
  for (let i = 0; fiber && i < 4; i++, fiber = fiber.return) {
    if (typeof fiber.type !== "string") return Boolean(fiber.memoizedProps?.readOnly);
  }
  return false;
}

/** <Input name="x"> is rendered as name="nf_x_<stamp>_<n>" (autofill block); recover "x". */
function realFieldName(el: HTMLElement): string {
  const raw = el.getAttribute("name") || "";
  const m = raw.match(/^nf_(.+)_[a-z0-9]+_\d+$/);
  if (!m) return raw;
  return m[1] === "field" ? "" : m[1];
}

/** Every visible, enabled control on the active form (excludes Veda's own UI and global search). */
function getVisibleFormInputs(root: Element | null): HTMLElement[] {
  if (!root) return [];
  return Array.from(root.querySelectorAll<HTMLElement>(CONTROL_SELECTOR)).filter((el) => {
    if ((el as HTMLInputElement).disabled || isTrulyReadOnly(el)) return false;
    if (el.getAttribute("aria-disabled") === "true" || isDataDisabled(el)) return false;
    if (el instanceof HTMLInputElement && (el.type === "hidden" || el.type === "file")) return false;
    // Radix renders an aria-hidden native <select>/<input> beside its trigger; the trigger is the real control.
    if (el.getAttribute("aria-hidden") === "true") return false;
    if (el.closest("[data-veda-ignore], [data-veda-panel], header, nav, aside")) return false;
    if (el.hasAttribute("data-global-search")) return false;
    if (el.getAttribute("role") === "combobox" && /search\s+pages/i.test(el.getAttribute("placeholder") || "")) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

function cleanElementLabel(el: HTMLElement): string {
  return resolveOwnLabel(el);
}

function fieldRequiredFromDom(el: HTMLElement, label: string): boolean {
  if ((el as HTMLInputElement).required || el.getAttribute("aria-required") === "true") return true;
  if (el.getAttribute("data-required") === "true") return true;
  if (/\*/.test(resolveOwnLabelRaw(el))) return true;
  if (/\*/.test(label)) return true;
  return false;
}

/** Radix trigger shows the selected option's text; data-placeholder means nothing chosen yet. */
function listboxDisplayValue(el: HTMLElement): string {
  if (el.hasAttribute("data-placeholder")) return "";
  return textOf(el);
}

function extractReactNodeText(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(extractReactNodeText).join(" ").replace(/\s+/g, " ").trim();
  if (node && typeof node === "object" && "props" in (node as any)) {
    return extractReactNodeText((node as any).props?.children);
  }
  return "";
}

function collectSelectItemLabelsFromNode(node: unknown, out: string[], seen: Set<string>, depth = 0): void {
  if (!node || depth > 10) return;
  if (Array.isArray(node)) {
    for (const child of node) collectSelectItemLabelsFromNode(child, out, seen, depth + 1);
    return;
  }
  if (typeof node !== "object") return;
  const el = node as any;
  const props = el.props;
  if (!props || typeof props !== "object") return;
  if (typeof props.value === "string" && !props.disabled) {
    const txt = extractReactNodeText(props.children) || props.value;
    const clean = String(txt || "").replace(/\s+/g, " ").trim();
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      out.push(clean);
    }
    return;
  }
  if (props.children !== undefined) {
    collectSelectItemLabelsFromNode(props.children, out, seen, depth + 1);
  }
}

/**
 * Inspect React Fiber ancestors of a Radix Select trigger so closed <SelectContent> portals
 * still expose their real <SelectItem> options without needing to flash open the dropdown.
 */
function extractOptionsFromRadixFiber(el: HTMLElement): string[] | undefined {
  try {
    const fiberKey = Object.keys(el).find((k) => k.startsWith("__reactFiber$"));
    let fiber: any = fiberKey ? (el as any)[fiberKey] : null;
    for (let hop = 0; fiber && hop < 14; hop++, fiber = fiber.return) {
      const props = fiber.memoizedProps || fiber.pendingProps;
      if (!props || typeof props !== "object" || props.children === undefined) continue;
      // Only stop when we find a Select root / container carrying sibling SelectTrigger + SelectContent
      const found: string[] = [];
      const seen = new Set<string>();
      const kids = Array.isArray(props.children) ? props.children : [props.children];
      const hasSelectTriggerAndContent = kids.some((k: any) => {
        const dName = k?.type?.displayName || k?.type?.render?.displayName || k?.type?.name || "";
        return typeof dName === "string" && /SelectContent|SelectTrigger|Content|Viewport/i.test(dName);
      });
      if (hasSelectTriggerAndContent) {
        collectSelectItemLabelsFromNode(props.children, found, seen);
        if (found.length > 0) return found;
      }
    }
  } catch {
    // Ignore fiber traversal errors across React versions
  }
  return undefined;
}

/** Options of a Radix Select, read from its hidden native <select>, open listbox DOM, or React Fiber JSX. */
function listboxKnownOptions(el: HTMLElement): string[] | undefined {
  const scope = el.closest('[data-radix-select-root], div')?.parentElement || el.parentElement;
  const bubble = el.parentElement?.querySelector<HTMLSelectElement>('select[aria-hidden="true"]')
    || scope?.querySelector<HTMLSelectElement>('select[aria-hidden="true"]');
  if (bubble) {
    const opts = Array.from(bubble.options).map((o) => o.textContent?.trim() || o.value).filter(Boolean);
    if (opts.length) return opts;
  }
  const ctrlId = el.getAttribute("aria-controls");
  if (ctrlId) {
    const listbox = document.getElementById(ctrlId);
    if (listbox) {
      const opts = Array.from(listbox.querySelectorAll('[role="option"]'))
        .map((o) => (o.textContent || "").trim())
        .filter(Boolean);
      if (opts.length) return opts;
    }
  }
  return extractOptionsFromRadixFiber(el);
}

function fieldValueFromDom(el: HTMLElement): string | null {
  const kind = controlKind(el);
  if (kind === "native-check") {
    const input = el as HTMLInputElement;
    return input.checked ? (input.value || "true") : "";
  }
  if (kind === "toggle") return el.getAttribute("aria-checked") === "true" ? "true" : "";
  if (kind === "listbox") return listboxDisplayValue(el);
  const v = (el as HTMLInputElement).value;
  return v == null ? null : String(v);
}

/** Auto-generated ids (radix-:r3:, :r1:) are useless as field names for the model. */
function isGeneratedId(id: string): boolean {
  return !id || id.includes(":") || /^radix-/i.test(id);
}

function controlFieldName(el: HTMLElement, label: string, idx: number): string {
  const name = realFieldName(el);
  if (name) return name;
  const id = el.getAttribute("id") || "";
  if (!isGeneratedId(id)) return id;
  return label || `field_${idx}`;
}

export function scanVisibleFormFields(): VisibleFormFieldInfo[] {
  if (typeof document === "undefined") return [];
  const root = getActiveFormRoot();
  const inputs = getVisibleFormInputs(root);
  const seen = new Set<string>();
  const out: VisibleFormFieldInfo[] = [];
  inputs.forEach((el, idx) => {
    const label = cleanElementLabel(el);
    const name = controlFieldName(el, label, idx);
    if (!name || seen.has(name)) return;
    seen.add(name);
    const kind = controlKind(el);
    const type =
      kind === "native-select" || kind === "listbox" ? "select"
        : kind === "toggle" ? "checkbox"
          : el instanceof HTMLTextAreaElement ? "textarea"
            : ((el as HTMLInputElement).type || "text");
    const info: VisibleFormFieldInfo = {
      name,
      label: (label || name).replace(/\*/g, "").trim() || name,
      type,
      required: fieldRequiredFromDom(el, label),
      editable: true,
      value: fieldValueFromDom(el),
      disabled: false,
    };
    if (el instanceof HTMLSelectElement) {
      info.options = Array.from(el.options).map((o) => o.textContent?.trim() || o.value).filter(Boolean);
    } else if (kind === "listbox") {
      const opts = listboxKnownOptions(el);
      if (opts) info.options = opts;
    }
    out.push(info);
  });
  return out;
}

export function validateAndFormatFieldValue(
  fieldName: string,
  fieldLabel: string,
  rawValue: string,
  selectOptions?: string[],
): { ok: true; value: string } | { ok: false; reason: string } {
  const key = `${fieldName} ${fieldLabel}`.toLowerCase();
  const val = String(rawValue || "").trim();
  if (!val) return { ok: false, reason: "Empty value" };

  if (/\b(phone|mobile|tel|contact\s*no|whatsapp)\b/.test(key)) {
    const digits = val.replace(/\D/g, "");
    if (digits.length < 6 || digits.length > 15) {
      return { ok: false, reason: "Invalid phone number" };
    }
    return { ok: true, value: digits };
  }

  if (/\b(postal|zip|pin\s*code|pincode)\b/.test(key)) {
    const cleaned = val.replace(/[^a-zA-Z0-9-]/g, "").toUpperCase();
    if (!/^[A-Z0-9-]{4,10}$/.test(cleaned)) {
      return { ok: false, reason: "Invalid postal code" };
    }
    return { ok: true, value: cleaned };
  }

  if (/\bcurrency\b/.test(key)) {
    const upper = val.toUpperCase().replace(/[^A-Z]/g, "");
    if (selectOptions && selectOptions.length > 0) {
      const hit = selectOptions.find((o) => o.toUpperCase().includes(upper) || upper.includes(o.toUpperCase()));
      if (!hit) return { ok: false, reason: "Currency not in dropdown" };
      return { ok: true, value: hit };
    }
    if (!/^[A-Z]{3}$/.test(upper)) return { ok: false, reason: "Invalid currency code" };
    return { ok: true, value: upper };
  }

  return { ok: true, value: val };
}

/** "vendorName" / "vendor_name" / "Vendor / Payee Name" -> ["vendor","name"] / ["vendor","payee","name"] */
function splitWords(s: string): string[] {
  return String(s || "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** How well a field key from Veda matches a control (0 = not at all). */
function scoreControlForKey(key: string, el: HTMLElement): number {
  const k = normalizeFieldKey(key);
  if (!k) return 0;
  const name = normalizeFieldKey(realFieldName(el));
  const rawId = el.getAttribute("id") || "";
  const id = isGeneratedId(rawId) ? "" : normalizeFieldKey(rawId);
  const label = normalizeFieldKey(resolveOwnLabel(el));
  const placeholder = normalizeFieldKey(el.getAttribute("placeholder") || "");
  if (name && name === k) return 100;
  if (id && id === k) return 95;
  if (label && label === k) return 90;
  if (label.length >= 3 && (label.startsWith(k) || k.startsWith(label))) return 70;
  if (k.length >= 3 && label.includes(k)) return 60;
  if (label.length >= 4 && k.includes(label)) return 50;
  // Word match: vendorName -> "Vendor / Payee Name", invoiceDate -> "Date of Invoice"
  const keyWords = splitWords(key);
  const labelWords = splitWords(resolveOwnLabel(el));
  if (keyWords.length >= 2 && labelWords.length && keyWords.every((w) => labelWords.includes(w))) return 65;
  if (labelWords.length >= 2 && labelWords.every((w) => keyWords.includes(w))) return 55;
  if (placeholder.length >= 3 && (placeholder === k || placeholder.includes(k))) return 40;
  if (name.length >= 3 && (name.includes(k) || k.includes(name))) return 35;
  return 0;
}

/** Best unused control for a key; ties prefer typeable inputs (e.g. phone input over its country select). */
function findControlForKey(key: string, controls: HTMLElement[], used?: Set<HTMLElement>): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestScore = 0;
  for (const el of controls) {
    if (used?.has(el)) continue;
    const s = scoreControlForKey(key, el);
    if (s > bestScore || (s === bestScore && s > 0 && best && controlKind(best) !== "text" && controlKind(el) === "text")) {
      best = el;
      bestScore = s;
    }
  }
  return best;
}

function pickOption<T>(options: T[], textOf: (o: T) => string, value: string): T | undefined {
  const v = normalizeFieldKey(value);
  if (!v) return undefined;
  const norm = options.map((o) => [o, normalizeFieldKey(textOf(o))] as const);
  return norm.find(([, t]) => t === v)?.[0]
    ?? norm.find(([, t]) => t.startsWith(v))?.[0]
    ?? norm.find(([, t]) => v.length >= 2 && t.includes(v))?.[0]
    ?? norm.find(([, t]) => t.length >= 3 && v.includes(t))?.[0];
}

function isTruthyAnswer(raw: unknown): boolean {
  if (raw === true || raw === 1) return true;
  return /^(true|yes|y|1|on|checked|enable|enabled|active)$/i.test(String(raw ?? "").trim());
}

function toIsoDate(raw: string): string | null {
  const s = raw.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); // Singapore DD/MM/YYYY
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function coerceTypedValue(el: HTMLInputElement | HTMLTextAreaElement, raw: string): string {
  if (el instanceof HTMLInputElement) {
    if (el.type === "date") return toIsoDate(raw) ?? raw;
    if (el.type === "number") {
      const n = raw.replace(/[^0-9.-]/g, "");
      return n === "" ? raw : n;
    }
  }
  return raw;
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

async function waitFor<T>(fn: () => T | null | undefined | false, timeoutMs: number): Promise<T | null> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = fn();
    if (v) return v;
    if (Date.now() >= end) return null;
    await sleep(30);
  }
}

function pressKey(target: EventTarget, key: string) {
  target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

/** Type into a text/number/date input the way a person would (focus, value, input/change, blur). */
function typeIntoControl(el: HTMLInputElement | HTMLTextAreaElement, raw: string) {
  const previousFocus = document.activeElement as HTMLElement | null;
  try { el.focus({ preventScroll: true }); } catch { /* ignore */ }
  setNativeReactValue(el, coerceTypedValue(el, raw));
  try { el.blur(); } catch { /* ignore */ }
  // Hand focus back (e.g. the Veda chat box) so typing there isn't interrupted.
  if (previousFocus && previousFocus !== el && previousFocus.isConnected) {
    try { previousFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
}

function popupForTrigger(trigger: HTMLElement): HTMLElement | null {
  const controlsId = trigger.getAttribute("aria-controls");
  const byId = controlsId ? document.getElementById(controlsId) : null;
  if (byId && byId.isConnected) return byId;
  const popups = Array.from(
    document.querySelectorAll<HTMLElement>('[data-radix-popper-content-wrapper], [role="listbox"]'),
  ).filter((p) => !p.closest("[data-veda-panel]"));
  return popups[popups.length - 1] || null;
}

function triggerOpenControl(el: HTMLElement) {
  try {
    if (typeof PointerEvent !== "undefined") {
      el.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
      el.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, cancelable: true, button: 0, pointerType: "mouse" }));
    }
  } catch {
    // Ignore PointerEvent construction errors in headless DOMs
  }
  el.click();
}

/** Open a Radix Select / cmdk combobox and click the matching option, verifying actual UI selection. */
async function chooseFromListbox(trigger: HTMLElement, value: string): Promise<boolean> {
  const current = normalizeFieldKey(listboxDisplayValue(trigger));
  const want = normalizeFieldKey(value);
  if (want && current && current === want) return true; // already chosen

  const isOpen = () => trigger.getAttribute("aria-expanded") === "true";
  if (!isOpen()) {
    triggerOpenControl(trigger);
    if (!(await waitFor(() => isOpen(), 250))) {
      // Radix ignores synthetic clicks after a real mouse interaction; the keyboard path always works.
      try { trigger.focus({ preventScroll: true }); } catch { /* ignore */ }
      pressKey(trigger, "Enter");
    }
  }
  const popup = await waitFor(() => (isOpen() ? popupForTrigger(trigger) : null), 800);
  if (!popup) return false;
  const options = (await waitFor(() => {
    const found = Array.from(popup.querySelectorAll<HTMLElement>('[role="option"], [cmdk-item]'))
      .filter((o) => o.getAttribute("aria-disabled") !== "true" && !isDataDisabled(o));
    return found.length ? found : null;
  }, 800)) || [];
  const option = pickOption(options, (o) => o.textContent || "", value);
  if (!option) {
    pressKey(document, "Escape"); // close only the dropdown (Radix closes the top-most layer)
    return false;
  }
  const chosenNorm = normalizeFieldKey(option.textContent || "");
  try { option.scrollIntoView({ block: "nearest" }); } catch { /* ignore */ }
  triggerOpenControl(option);
  const closedAfterClick = await waitFor(() => !isOpen(), 350);
  if (!closedAfterClick) {
    try { option.focus({ preventScroll: true }); } catch { /* ignore */ }
    pressKey(option, "Enter");
    await waitFor(() => !isOpen(), 300);
  }
  // Never claim success unless the trigger actually renders the chosen option text!
  await sleep(30);
  const shown = normalizeFieldKey(listboxDisplayValue(trigger));
  if (isOpen()) pressKey(document, "Escape");
  return Boolean(chosenNorm && shown && (shown === chosenNorm || (want && shown === want)));
}

async function operateControl(el: HTMLElement, rawVal: unknown): Promise<boolean> {
  const strVal = String(rawVal);
  switch (controlKind(el)) {
    case "native-check": {
      const input = el as HTMLInputElement;
      if (input.checked !== isTruthyAnswer(rawVal)) input.click();
      return true;
    }
    case "toggle": {
      const checked = el.getAttribute("aria-checked") === "true";
      if (checked !== isTruthyAnswer(rawVal)) el.click();
      return true;
    }
    case "native-select": {
      const select = el as HTMLSelectElement;
      const opts = Array.from(select.options);
      const opt = opts.find((o) => o.value === strVal) || pickOption(opts, (o) => `${o.textContent || ""}`, strVal)
        || pickOption(opts, (o) => o.value, strVal);
      if (!opt) return false;
      setNativeReactValue(select, opt.value);
      return true;
    }
    case "listbox":
      return chooseFromListbox(el, strVal);
    default:
      typeIntoControl(el as HTMLInputElement | HTMLTextAreaElement, strVal);
      return true;
  }
}

export function applyStructuredFormFill(
  fieldName: string,
  rawValue: string,
): { field: string; label: string; previousValue: string; newValue: string } | null {
  if (typeof document === "undefined") return null;
  const root = getActiveFormRoot();
  const match = findControlForKey(fieldName, getVisibleFormInputs(root));

  if (!match) {
    console.info("[VEDA-FORM-TARGET]", { fieldName, rawValue, resolved: null, inForm: false, activeElement: document.activeElement?.tagName });
    return null;
  }

  // Blur global search and bring the actual target field into view
  blurGlobalSearchInput();
  try {
    match.scrollIntoView({ behavior: "smooth", block: "center" });
  } catch {}

  const label = cleanElementLabel(match) || fieldName;
  const options = match instanceof HTMLSelectElement
    ? Array.from(match.options).map((o) => o.value || o.textContent || "").filter(Boolean)
    : undefined;
  const check = validateAndFormatFieldValue(fieldName, label, rawValue, options);
  if (!check.ok) return null;

  const previousValue = fieldValueFromDom(match) ?? "";
  queueVedaFormFill({ [fieldName]: check.value });
  console.info("[VEDA-FORM-TARGET]", {
    fieldName,
    label,
    resolvedTag: match.tagName,
    resolvedName: match.getAttribute("name") || match.getAttribute("id"),
    inForm: isElementInsideActiveForm(match),
    value: check.value,
  });
  return { field: fieldName, label, previousValue, newValue: check.value };
}

export type DomFillError = {
  field: string;
  reason: string;
  expectedType?: string;
  validOptions?: string[];
};
export type DomFillReport = {
  filled: string[];
  missed: string[];
  errors: DomFillError[];
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
  verified?: boolean;
};

async function fillVisibleDomFormNow(fields: Record<string, unknown>): Promise<DomFillReport> {
  const report: DomFillReport = { filled: [], missed: [], errors: [] };
  if (typeof document === "undefined" || !fields || typeof fields !== "object") return report;
  const used = new Set<HTMLElement>();
  for (const [rawKey, rawVal] of Object.entries(fields)) {
    if (rawVal === undefined || rawVal === null || typeof rawVal === "object") continue;
    // Re-scan each time: choosing a dropdown value can reveal or hide dependent fields.
    const controls = getVisibleFormInputs(getActiveFormRoot());
    const match = findControlForKey(rawKey, controls, used);
    if (!match) {
      report.missed.push(rawKey);
      report.errors.push({ field: rawKey, reason: "field_not_found" });
      continue;
    }
    used.add(match);
    // Bring the field being filled into view, so a long form follows along.
    try { match.scrollIntoView({ behavior: "smooth", block: "center" }); } catch { /* ignore */ }
    let value: unknown = rawVal;
    const kind = controlKind(match);
    const selectOpts = match instanceof HTMLSelectElement
      ? Array.from(match.options).map((o) => o.textContent?.trim() || o.value).filter(Boolean)
      : kind === "listbox"
        ? listboxKnownOptions(match)
        : undefined;
    if (kind === "text" || selectOpts?.length) {
      const check = validateFieldValue(rawKey, rawVal, cleanElementLabel(match), (match as HTMLInputElement).type || "", selectOpts);
      if (!check.ok) {
        report.missed.push(rawKey);
        report.errors.push({
          field: rawKey,
          reason: check.reason,
          expectedType: check.expectedType,
          ...(check.validOptions ? { validOptions: check.validOptions } : {}),
        });
        continue;
      }
      value = check.value;
    }
    let ok = false;
    try {
      ok = await operateControl(match, value);
    } catch {
      ok = false;
    }
    if (ok) {
      report.filled.push(rawKey);
    } else {
      report.missed.push(rawKey);
      report.errors.push({ field: rawKey, reason: "control_update_failed" });
    }
  }
  if (report.filled.length || report.missed.length) console.info("[VEDA-DOM-FILL]", report);
  return report;
}

let _domFillChain: Promise<unknown> = Promise.resolve();

/** Human-like fill of the visible form. Serialized so two dropdowns never open at once. */
function fillVisibleDomForm(fields: Record<string, unknown>): Promise<DomFillReport> {
  const run = _domFillChain
    .catch(() => undefined)
    .then(() => fillVisibleDomFormNow(fields));
  _domFillChain = run;
  return run;
}

export function useAiAgentFormFill(form: UseFormReturn<any>) {
  useEffect(() => {
    const apply = (fields: Record<string, unknown>) => {
      if (!fields || typeof fields !== "object") return;
      // A pop-up is open over this page's form: leave it to the pop-up fill (DOM fallback).
      if (formIsBehindOpenDialog(form)) return;
      try {
        _reactHookFormHandledAt = Date.now();
        applyFields(form, fields);
      } catch {
        queuePending(fields);
      }
    };

    const handler = (e: Event) => {
      const fields = (e as CustomEvent<Record<string, unknown>>).detail;
      apply(fields);
    };

    const flush = () => {
      const pending = takePending();
      if (pending) apply(pending);
    };

    const onAddLineItem = (e: Event) => {
      if (formIsBehindOpenDialog(form)) return;
      const item = (e as CustomEvent<Record<string, unknown>>).detail;
      if (!item || typeof item !== "object") return;
      const current = form.getValues("items");
      if (!Array.isArray(current)) return;
      const base = current[0] || {};
      const nextItem = {
        ...base,
        type: String(item.type || base.type || "item"),
        sectionLabel: String(item.sectionLabel || ""),
        partNumber: String(item.partNumber || ""),
        description: String(item.description || item.name || item.item || ""),
        qty: Number(item.qty ?? item.quantity ?? 1),
        uom: String(item.uom || base.uom || ""),
        unitPrice: Number(item.unitPrice ?? item.price ?? item.rate ?? 0),
        discount: Number(item.discount ?? 0),
      };
      const firstBlank = current.length === 1 && !current[0]?.description?.trim() && (!current[0]?.unitPrice || Number(current[0]?.unitPrice) === 0);
      const updated = firstBlank ? [nextItem] : [...current, nextItem];
      form.setValue("items" as any, updated as any, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
    };

    const onRemoveLineItem = (e: Event) => {
      if (formIsBehindOpenDialog(form)) return;
      const detail = (e as CustomEvent<{ index?: number; description?: string }>).detail || {};
      const current = form.getValues("items");
      if (!Array.isArray(current) || current.length === 0) return;
      let idx = typeof detail.index === "number" ? detail.index : -1;
      if (idx < 0 && detail.description) {
        const needle = detail.description.trim().toLowerCase();
        idx = current.findIndex((it: any) => String(it?.description || "").toLowerCase().includes(needle));
      }
      if (idx < 0 || idx >= current.length) return;
      const updated = current.filter((_: any, i: number) => i !== idx);
      form.setValue("items" as any, updated as any, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
    };

    window.addEventListener("veda:fill-form", handler);
    window.addEventListener("veda:fill-form-flush", flush);
    window.addEventListener("veda:add-line-item", onAddLineItem);
    window.addEventListener("veda:remove-line-item", onRemoveLineItem);

    // Flush anything that arrived before this form mounted (navigate race)
    flush();
    const t1 = window.setTimeout(flush, 100);
    const t2 = window.setTimeout(flush, 400);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener("veda:fill-form", handler);
      window.removeEventListener("veda:fill-form-flush", flush);
      window.removeEventListener("veda:add-line-item", onAddLineItem);
      window.removeEventListener("veda:remove-line-item", onRemoveLineItem);
    };
  }, [form]);
}

/** Read back current DOM field values for requested keys for verification. */
function readFieldMapFromDom(keys: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (typeof document === "undefined" || !keys.length) return out;
  const scanned = scanVisibleFormFields();
  for (const k of keys) {
    const kNorm = k.toLowerCase().replace(/[\s_-]+/g, "");
    const match = scanned.find(
      (f) => f.name === k || f.name.toLowerCase().replace(/[\s_-]+/g, "") === kNorm || f.label.toLowerCase().replace(/[\s_-]+/g, "") === kNorm,
    );
    out[k] = match ? (match.value ?? "") : null;
  }
  return out;
}

function normVerifyVal(v: unknown): string {
  return String(v ?? "").toLowerCase().replace(/[\s_-]+/g, " ").trim();
}

function valuesMatchForVerify(requested: unknown, actual: unknown): boolean {
  const req = normVerifyVal(requested);
  const got = normVerifyVal(actual);
  if (!req) return true;
  if (!got) return false;
  if (got === req) return true;
  // Token-prefix match avoids false positives like "inactive" matching "active"
  const reqTokens = req.split(/\s+/);
  const gotTokens = got.split(/\s+/);
  if (reqTokens.every((t) => gotTokens.includes(t))) return true;
  return false;
}

/** Fill visible DOM or queued form fields and return verified before/after read-back. */
export async function fillVedaFormWithResult(fields: Record<string, unknown>): Promise<DomFillReport> {
  const keys = Object.keys(fields || {});
  const beforeSnap = readFieldMapFromDom(keys);
  if (!openDialogFormRoot()) queuePending(fields);
  const rhfBefore = _reactHookFormHandledAt;
  window.dispatchEvent(new CustomEvent("veda:fill-form", { detail: fields }));
  let baseReport: DomFillReport;
  if (_reactHookFormHandledAt === rhfBefore) {
    baseReport = await fillVisibleDomForm(fields);
  } else {
    baseReport = { filled: keys, missed: [], errors: [] };
  }
  await new Promise((r) => setTimeout(r, 60));
  const afterSnap = readFieldMapFromDom(keys);
  const verified =
    baseReport.errors.length === 0
    && keys.length > 0
    && keys.every((k) => {
      const actual = afterSnap[k];
      if (actual === null) return baseReport.filled.includes(k);
      return valuesMatchForVerify(fields[k], actual);
    });
  return {
    ...baseReport,
    before: beforeSnap,
    after: afterSnap,
    verified,
  };
}

/** Call from agent panel when no form listener is ready yet. */
export function queueVedaFormFill(fields: Record<string, unknown>) {
  void fillVedaFormWithResult(fields);
}

/** Alias used by guided document flows. */
export const dispatchVedaFormFill = queueVedaFormFill;

export function clearVedaFormFillQueue() {
  (window as any)[PENDING_KEY] = null;
}
