import { useEffect } from "react";
import type { UseFormReturn } from "react-hook-form";
import { parseSingaporePhoneDigits } from "@/lib/singapore-phone";
import { normalizeCurrency } from "@/lib/currencies";
import { checkFieldValue, recordFillProblem, fillProblemsSince, type FillProblem } from "@/lib/ai-agent-field-value";
import { dateValueForInput, fieldValueKept, isDateFormatHint, parseDateText } from "@/lib/ai-agent-date-value";
import { onPayrollScreen, routeMonthAndPeriod } from "@/lib/ai-agent-payroll-fields";

/** On Create Payroll a month goes to "Month *" and a period to "Payroll Period *", whatever key it came with. */
function routeForScreen(fields: Record<string, unknown>): Record<string, unknown> {
  const path = typeof window !== "undefined" ? window.location?.pathname || "" : "";
  return onPayrollScreen(path) ? routeMonthAndPeriod(fields) : fields;
}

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
      // Any written or spoken date, in local time (toISOString() moved Singapore dates a day back).
      const iso = parseDateText(value);
      if (!iso) return value;
      if (key === "deliveryDate" || key === "issueDate" || key === "validUntil") return iso;
      const [y, m, d] = iso.split("-").map(Number);
      return new Date(y, m - 1, d);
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
    const t = value.trim().toLowerCase();
    if (/^pr\b|permanent\s*resident/.test(t)) return "PR";
    if (/foreign|work\s*pass/.test(t)) return "Foreigner";
    if (/singapore|citizen|^sg$/.test(t)) return "Singapore";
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
  for (const [rawKey, rawVal] of Object.entries(routeForScreen(fields))) {
    const key = FIELD_ALIASES[rawKey] || FIELD_ALIASES[rawKey.replace(/([A-Z])/g, "_$1").toLowerCase()] || rawKey;
    // Spoken lead-ins stripped, wrong kinds refused ("John" is never written into a date field).
    const check = checkFieldValue(key, rawVal);
    if (!check.ok) {
      recordFillProblem({ field: key, reason: check.reason, expected_type: check.expected_type, value: check.value });
      continue;
    }
    out[key] = coerceValue(key, check.value);
  }
  if (out.salary != null && out.salary !== "" && (out.annualSalary == null || out.annualSalary === "")) {
    const n = parseFloat(String(out.salary));
    if (Number.isFinite(n)) out.annualSalary = (n * 12).toFixed(2);
  }
  return out;
}

/** Keep the field's own type: a text field gets "2", not 2; a number field gets 2, not "2". */
function fitToCurrentType(value: unknown, current: unknown): unknown {
  if (typeof current === "string" && typeof value === "number") return String(value);
  // A date field kept as text ("2026-07-20", what <input type="date"> gives) gets text, not a Date;
  // one kept as a Date gets a Date.
  if (typeof current === "string" && value instanceof Date && !Number.isNaN(value.getTime())) {
    return parseDateText(value) ?? value;
  }
  if (current instanceof Date && typeof value === "string") {
    const iso = parseDateText(value);
    if (iso) { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d); }
  }
  if (typeof current === "number" && typeof value === "string" && value.trim() !== "" && Number.isFinite(Number(value))) {
    return Number(value);
  }
  return value;
}

/**
 * After setting a value, read the form's own validation message and correct the value from it,
 * the way a person fixes what the form complains about. Works for any form (no field names here):
 *  - "Invalid enum value. Expected 'hourly' | 'monthly', received 'Monthly'" → the matching option
 *  - "Expected string, received number" → "2";  "Expected number, received string" → 2
 */
async function refitFromValidation(form: UseFormReturn<any>, name: string, value: unknown): Promise<void> {
  try {
    await form.trigger(name as any);
  } catch { return; }
  const message = String((form.getFieldState(name as any)?.error as any)?.message || "");
  if (!message) return;
  let next: unknown = undefined;
  const allowed = message.match(/Expected\s+((?:'[^']*'\s*\|\s*)*'[^']*')/i);
  if (allowed) {
    const options = Array.from(allowed[1].matchAll(/'([^']*)'/g)).map((m) => m[1]);
    const want = normalizeFieldKey(String(value ?? ""));
    next = options.find((o) => normalizeFieldKey(o) === want)
      ?? options.find((o) => want && (normalizeFieldKey(o).startsWith(want) || want.startsWith(normalizeFieldKey(o))));
  } else if (/expected\s+string,\s*received\s+number/i.test(message) && typeof value === "number") {
    next = String(value);
  } else if (/expected\s+number,\s*received\s+string/i.test(message) && Number.isFinite(Number(value))) {
    next = Number(value);
  }
  if (next === undefined || next === value) return;
  form.setValue(name as any, next as any, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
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
  const controls = getVisibleFormInputs(getActiveFormRoot());
  // A spoken label can differ from the registered key. Resolve only unique exact labels.
  const byLabel = new Map<string, string | null>();
  for (const el of controls) {
    const label = normalizeFieldKey(resolveOwnLabel(el));
    const field = realFieldName(el);
    if (!label || !field || !Object.prototype.hasOwnProperty.call(currentValues, field)) continue;
    byLabel.set(label, byLabel.has(label) ? null : field);
  }

  Object.entries(normalized).forEach(([key, value]) => {
    if (key === "items" || key === "item" || key === "lineItem" || key === "lineItems") return;
    const target = Object.prototype.hasOwnProperty.call(currentValues, key) ? key : knownByNorm.get(normalizeFieldKey(key)) ?? byLabel.get(normalizeFieldKey(key));
    const isLineItemKey = Array.isArray(currentValues.items) && LINE_ITEM_KEYS.has(key);
    if (!target) {
      if (!isLineItemKey) unmatched[key] = value;
      return;
    }
    const control = findControlForKey(target, controls);
    if (control && scoreControlForKey(target, control) >= 90
      && (controlKind(control) === "listbox" || controlKind(control) === "native-select")) {
      if (controlKind(control) === "listbox" && selectReactOption(control, String(value ?? ""))) return;
      // Resolve spoken option labels through the control so the form receives the stored value.
      unmatched[target] = value;
      return;
    }
    try {
      const fitted = fitToCurrentType(value, currentValues[target]);
      form.setValue(target as any, fitted as any, {
        shouldDirty: true,
        shouldTouch: true,
        shouldValidate: true,
      });
      void refitFromValidation(form, target, fitted);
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
          uom: String(it.uom || base.uom || "Pcs"),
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
          uom: "Pcs",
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
  'input, textarea, select, button[role="combobox"], button[data-veda-date-picker], [role="checkbox"]:not(input), [role="switch"]:not(input)';

type ControlKind = "text" | "native-select" | "native-check" | "listbox" | "toggle" | "date-picker";

function controlKind(el: HTMLElement): ControlKind {
  if (el instanceof HTMLSelectElement) return "native-select";
  if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) return "native-check";
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return "text";
  const role = el.getAttribute("role");
  if (role === "checkbox" || role === "switch") return "toggle";
  // BizOne's calendar picker (a button with a popover, no input to type into).
  if (el.hasAttribute("data-veda-date-picker")) return "date-picker";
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
  return lineItemLabel(el) || (el.getAttribute("placeholder") || realFieldName(el) || "").trim();
}

/**
 * A control in a line-items table (journal lines, invoice items) has no label of its own: name it
 * by its column heading and line, "Account (line 1)", "Debit (SGD) (line 2)". Works for an HTML
 * table (thead) and for a grid of rows under a text-only heading row with the same cells.
 */
function lineItemLabel(el: HTMLElement): string {
  const td = el.closest("td");
  if (td) {
    const tr = td.parentElement;
    // The heading row: in <thead>, or a first row of <th> cells.
    const table = td.closest("table");
    const head = table?.querySelector("thead tr")
      || Array.from(table?.querySelectorAll("tr") || []).find((r) => r.querySelector("th") && !r.querySelector("td"));
    if (!tr || !head) return "";
    return withLine(textOf(head.children[Array.from(tr.children).indexOf(td)] || null), tr);
  }
  let cell: HTMLElement = el;
  for (let depth = 0; depth < 4 && cell.parentElement; depth++, cell = cell.parentElement) {
    const row = cell.parentElement;
    const header = headingRowFor(row);
    if (header) return withLine(textOf(header.children[Array.from(row.children).indexOf(cell)] || null), row);
  }
  return "";
}

function headingRowFor(row: Element): Element | null {
  const cells = row.children.length;
  if (cells < 2 || countFieldControls(row) < 2) return null;
  const isHeading = (h: Element | null | undefined): h is Element => Boolean(h && h !== row
    && h.children.length === cells && countFieldControls(h) === 0 && Array.from(h.children).some((c) => textOf(c)));
  // The heading row sits above the first line, or above the block that holds the lines.
  let prev = row.previousElementSibling;
  while (prev && prev.children.length === cells && countFieldControls(prev) > 0) prev = prev.previousElementSibling;
  if (isHeading(prev)) return prev;
  const above = row.parentElement?.previousElementSibling;
  return isHeading(above) ? above : null;
}

function withLine(heading: string, row: Element): string {
  const clean = heading.replace(/\*/g, "").replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const lines = Array.from(row.parentElement?.children || [])
    .filter((r) => r.children.length === row.children.length && countFieldControls(r) > 0);
  const n = lines.indexOf(row) + 1;
  return lines.length > 1 && n > 0 ? `${clean} (line ${n})` : clean;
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
  ).filter((el) => el.getAttribute("data-state") !== "closed" && !el.closest("[data-veda-panel], [data-veda-ignore]"));
  const top = dialogs[dialogs.length - 1];
  if (!top || !top.querySelector("input:not([type=hidden]), textarea, select, button[role='combobox'], button[data-veda-date-picker]")) return null;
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
  ).filter((el) => el.getAttribute("data-state") !== "closed" && !el.closest("[data-veda-panel], [data-veda-ignore]"));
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

/** Create/edit/settings screens where the whole <main> area is an editable form. */
function isFormishLocation(): boolean {
  if (typeof window === "undefined") return false;
  const p = window.location.pathname || "";
  return /\/(?:new|edit)(?:\/|$)/.test(p)
    || /^\/settings(?:\/|$)/.test(p)
    || (window.location.search || "").includes("vedaNew=1");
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
  const registered = el.getAttribute("data-form-field");
  if (registered) return registered;
  const raw = el.getAttribute("name") || "";
  if (!raw.startsWith("nf_")) return raw;
  const m = raw.match(/^nf_(.+)_[a-z0-9]+_\d+$/);
  if (!m) return "";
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

/** Options of a Radix Select: its hidden native <select>, or (outside a <form>, where Radix renders
 *  none) the items declared in the Select's own React children. */
function listboxKnownOptions(el: HTMLElement): string[] | undefined {
  const bubble = el.parentElement?.querySelector<HTMLSelectElement>('select[aria-hidden="true"]');
  const opts = bubble
    ? Array.from(bubble.options).map((o) => o.textContent?.trim() || o.value).filter(Boolean)
    : listboxOptionsFromReact(el);
  return opts.length ? opts : undefined;
}

function reactNodeText(node: any, depth = 0): string {
  if (node == null || typeof node === "boolean" || depth > 6) return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map((n) => reactNodeText(n, depth + 1)).join(" ");
  return reactNodeText(node.props?.children, depth + 1);
}

/** Walk up from the trigger to the Select root (the fiber with onValueChange) and list its items. */
/** Exported for tests. */
export function listboxOptionsFromReact(trigger: HTMLElement): string[] {
  return [...new Set(reactOptions(trigger).map(option => option.label))];
}

export function selectReactOption(trigger: HTMLElement, spoken: string): boolean {
  const want = normalizeFieldKey(spoken);
  if (!want) return false;
  const matches = reactOptions(trigger).filter(o =>
    normalizeFieldKey(o.label) === want || normalizeFieldKey(o.value) === want);
  if (matches.length !== 1 || !matches[0].select) return false;
  matches[0].select(matches[0].value);
  return true;
}

type ReactOption = { label: string; value: string; select?: (value: string) => void };

function reactOptions(trigger: HTMLElement): ReactOption[] {
  try {
    const key = Object.keys(trigger).find((k) => k.startsWith("__reactFiber$"));
    let fiber: any = key ? (trigger as any)[key] : null;
    let root: any = null;
    for (let i = 0; fiber && i < 25; i++, fiber = fiber.return) {
      const p = fiber.memoizedProps;
      // A Radix Select (onValueChange), or a popover list such as a searchable account picker
      // (Popover + Command, onOpenChange) whose items are only in the page once it is open.
      if (p && (typeof p.onValueChange === "function" || typeof p.onOpenChange === "function") && p.children) { root = p; break; }
    }
    if (!root) return [];
    const out: ReactOption[] = [];
    // group: the heading of the group the item sits in ("Revenue", "Assets"), kept with the item so
    // the assistant can tell an income account from a bank one ("4000 Sales (Revenue)").
    const walk = (node: any, depth: number, group: string) => {
      if (!node || depth > 14 || out.length >= 80) return;
      if (Array.isArray(node)) { node.forEach((n) => walk(n, depth + 1, group)); return; }
      if (typeof node !== "object" || !node.props) return;
      // An item: a non-input element with a string value (component names are not kept in builds).
      if (typeof node.props.value === "string" && node.props.value && node.type !== "input" && node.type !== "textarea") {
        const t = reactNodeText(node.props.children).replace(/\s+/g, " ").trim() || node.props.value;
        const label = t && group ? `${t} (${group})` : t;
        if (label) out.push({ label, value: node.props.value, select: typeof root.onValueChange === 'function' ? root.onValueChange : undefined });
        return;
      }
      const heading = typeof node.props.heading === "string" ? node.props.heading.trim() : "";
      walk(node.props.children, depth + 1, heading || group);
    };
    walk(root.children, 0, "");
    return out;
  } catch {
    return [];
  }
}

function fieldValueFromDom(el: HTMLElement): string | null {
  const kind = controlKind(el);
  if (kind === "native-check") {
    const input = el as HTMLInputElement;
    return input.checked ? (input.value || "true") : "";
  }
  if (kind === "toggle") return el.getAttribute("aria-checked") === "true" ? "true" : "";
  if (kind === "listbox") return listboxDisplayValue(el);
  if (kind === "date-picker") return el.getAttribute("data-veda-date-value") || "";
  const v = (el as HTMLInputElement).value;
  return v == null ? null : String(v);
}

/**
 * Auto-generated ids (radix-:r3:, :r1:, and React 19's «r1f2» / «r1f2»-form-item) are useless as
 * field names for the model: the line table of 2026-12-16 was filled as "«r1f2»-form-item".
 */
export function isGeneratedId(id: string): boolean {
  return !id || id.includes(":") || /[«»]/.test(id) || /^radix-/i.test(id);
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
          : kind === "date-picker" ? "date"
            : el instanceof HTMLTextAreaElement ? "textarea"
              : ((el as HTMLInputElement).type || "text");
    const info: VisibleFormFieldInfo = {
      name,
      label: (label || name).replace(/\*/g, "").trim() || name,
      type,
      required: fieldRequiredFromDom(el, label),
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

/** True when `part` found at `at` inside `whole` cuts a number short ("vendor4" inside "vendor47"). */
function splitsNumber(whole: string, part: string, at: number): boolean {
  if (at < 0 || !part) return false;
  return (at > 0 && /\d/.test(whole[at - 1]) && /\d/.test(part[0]))
    || (/\d/.test(whole[at + part.length] || "") && /\d/.test(part[part.length - 1]));
}

/**
 * The option that means `value`. strict: only an exact, code-prefixed, starting or contained match
 * (used while a list is still being searched or scrolled); otherwise also an option whose whole
 * text is inside the value. A match never cuts a number short ("Vendor 4" is not "Vendor 47").
 */
function pickOption<T>(options: T[], textOf: (o: T) => string, value: string, strict = false): T | undefined {
  const v = normalizeFieldKey(value);
  if (!v) return undefined;
  const norm = options.map((o) => [o, normalizeFieldKey(textOf(o))] as const);
  return norm.find(([, t]) => t === v)?.[0]
    // "Bank" is the account "1000 Bank" (a chart-of-accounts code in front), not "6100 Bank Charges".
    ?? norm.find(([, t]) => /^\d/.test(t) && t.replace(/^\d+/, "") === v)?.[0]
    ?? norm.find(([, t]) => t.startsWith(v) && !splitsNumber(t, v, 0))?.[0]
    ?? norm.find(([, t]) => v.length >= 2 && t.includes(v) && !splitsNumber(t, v, t.indexOf(v)))?.[0]
    ?? (strict ? undefined : norm.find(([, t]) => t.length >= 3 && v.includes(t) && !splitsNumber(v, t, v.indexOf(t)))?.[0]);
}

function isTruthyAnswer(raw: unknown): boolean {
  if (raw === true || raw === 1) return true;
  return /^(true|yes|y|1|on|checked|enable|enabled|active)$/i.test(String(raw ?? "").trim());
}

/** A text input that holds a date (its placeholder is a date format like DD-MM-YYYY). */
function isTextDateInput(el: HTMLInputElement): boolean {
  return el.type === "text" && isDateFormatHint(el.getAttribute("data-date-format") || el.placeholder);
}

function coerceTypedValue(el: HTMLInputElement | HTMLTextAreaElement, raw: string): string {
  if (el instanceof HTMLInputElement) {
    // <input type="date"> only accepts YYYY-MM-DD; a text date field takes its placeholder's format.
    if (el.type === "date" || el.type === "datetime-local" || isTextDateInput(el)) {
      return dateValueForInput({ type: el.type, placeholder: el.placeholder, format: el.getAttribute("data-date-format") }, raw);
    }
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

/**
 * Type into a text/number/date input the way a person would (focus, value, input/change, blur),
 * then check the field kept it: a date the browser refused (wrong format) leaves the field empty.
 * Returns false (and why) when it did not stick.
 */
function typeIntoControl(el: HTMLInputElement | HTMLTextAreaElement, raw: string): boolean {
  if (isTrulyReadOnly(el)) {
    lastControlProblem = {
      reason: "not_taken",
      value: raw,
      tried: ["Field is read-only / computed and cannot be edited"],
    };
    return false;
  }
  const previousFocus = document.activeElement as HTMLElement | null;
  try { el.focus({ preventScroll: true }); } catch { /* ignore */ }
  const typed = coerceTypedValue(el, raw);
  setNativeReactValue(el, typed);
  // blur does not bubble; React and form libraries listen for focusout (onBlur) and blur.
  el.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
  el.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  try { el.blur(); } catch { /* ignore */ }
  const stuck = valueStuck(el, typed);
  if (!stuck) lastControlProblem = { reason: "not_taken", value: raw };
  if (el.getAttribute("role") === "combobox") {
    const wrapper = el.parentElement;
    const opts = wrapper ? Array.from(wrapper.querySelectorAll<HTMLElement>('[role="option"]')) : [];
    const opt = pickOption(opts, (o) => o.textContent || "", raw);
    if (opt) {
      opt.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));
      opt.click();
    }
  }
  // Hand focus back (e.g. the Veda chat box) so typing there isn't interrupted.
  if (previousFocus && previousFocus !== el && previousFocus.isConnected) {
    try { previousFocus.focus({ preventScroll: true }); } catch { /* ignore */ }
  }
  return stuck;
}

function valueStuck(el: HTMLInputElement | HTMLTextAreaElement, typed: string): boolean {
  const input = el instanceof HTMLInputElement ? el : null;
  return fieldValueKept(
    { type: input?.type || "text", placeholder: input?.placeholder, dateField: Boolean(input && isTextDateInput(input)) },
    typed,
    el.value,
  );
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

async function openListbox(trigger: HTMLElement): Promise<HTMLElement | null> {
  const isOpen = () => trigger.getAttribute("aria-expanded") === "true";
  if (!isOpen()) {
    trigger.click();
    if (!(await waitFor(() => isOpen(), 250))) {
      // Radix ignores synthetic clicks after a real mouse interaction; the keyboard path always works.
      try { trigger.focus({ preventScroll: true }); } catch { /* ignore */ }
      pressKey(trigger, "Enter");
    }
  }
  return waitFor(() => (isOpen() ? popupForTrigger(trigger) : null), 800);
}

/**
 * Set BizOne's calendar picker: send it the date and wait for it to show that date
 * (data-veda-date-value). Anything that is not a date, or a date it did not take, is reported.
 */
async function setDatePicker(el: HTMLElement, rawVal: unknown): Promise<boolean> {
  lastControlProblem = null;
  const iso = parseDateText(rawVal);
  if (!iso) {
    lastControlProblem = { reason: "wrong_type", expected_type: "date", value: String(rawVal ?? "") };
    return false;
  }
  const mode = el.getAttribute("data-veda-date-picker") || "date";
  const want = mode === "year" ? iso.slice(0, 4) : iso;
  if (el.getAttribute("data-veda-date-value") === want) return true;
  el.dispatchEvent(new CustomEvent("veda:set-date", { detail: { value: iso } }));
  const ok = await waitFor(() => el.getAttribute("data-veda-date-value") === want, 800);
  if (!ok) lastControlProblem = { reason: "not_taken", value: String(rawVal ?? "") };
  return Boolean(ok);
}

/** Why the last control could not be operated (read right after operateControl returns false). */
let lastControlProblem: Omit<FillProblem, "field"> | null = null;

/** Open a Radix Select / cmdk combobox and click the matching option, like a person. */
async function chooseFromListbox(trigger: HTMLElement, value: string): Promise<boolean> {
  lastControlProblem = null;
  const current = normalizeFieldKey(listboxDisplayValue(trigger));
  if (current && current === normalizeFieldKey(value)) return true;

  const isOpen = () => trigger.getAttribute("aria-expanded") === "true";
  const bubble = trigger.parentElement?.querySelector<HTMLSelectElement>('select[aria-hidden="true"]');
  const storedOption = Array.from(bubble?.options || []).find((option) => option.value === value);
  const want = storedOption?.textContent?.trim() || value;
  // The option may come back with its group, "4000 Sales (Revenue)": the list itself shows "4000 Sales".
  const bare = want.replace(/\s*\([^()]{1,40}\)\s*$/, "").trim();
  const match = (opts: HTMLElement[], strict: boolean) =>
    pickOption<HTMLElement>(opts, optionText, want, strict) ?? (bare && bare !== want ? pickOption<HTMLElement>(opts, optionText, bare, strict) : undefined);
  const tried: string[] = ["clicked the picker"];

  // a. Open it (click, then the keyboard).
  const popup = await openListbox(trigger);
  if (!popup) {
    lastControlProblem = { reason: "did_not_open", value, tried: [...tried, "pressed Enter on it", "no list appeared"] };
    return false;
  }
  tried.push("the list opened");

  // b. Read the options it shows.
  const seen = new Set<string>();
  const readOptions = () => {
    const found = Array.from(popup.querySelectorAll<HTMLElement>(OPTION_SELECTOR))
      .filter((o) => o.getAttribute("aria-disabled") !== "true" && !isDataDisabled(o));
    for (const o of found) { const t = optionText(o); if (t) seen.add(t); }
    return found;
  };
  let options = (await waitFor(() => { const f = readOptions(); return f.length ? f : null; }, 800)) || [];
  tried.push(`read ${options.length} option${options.length === 1 ? "" : "s"}`);
  const allActionItems = options.length > 0 && options.every((o) => /^\+\s*create\b|^clear\b/i.test(optionText(o)));
  if (allActionItems) {
    const emptyHint = /no\s+[\w\s]+(?:created|found|configured|available)/i.test(popup.textContent || "");
    lastControlProblem = {
      reason: "no_option",
      value,
      options: [...seen].slice(0, 60),
      tried: [...tried, emptyHint ? "No configured options in dropdown (only create/clear actions)" : "Only create/clear actions in dropdown"],
    };
    pressKey(document, "Escape");
    return false;
  }
  let option = match(options, true);

  // Searchable list: type the value into its own search box, then read again.
  const search = option ? null : popup.querySelector<HTMLInputElement>(SEARCH_INPUT_SELECTOR);
  if (search) {
    setNativeReactValue(search, bare || want);
    tried.push(`typed "${bare || want}" in its search box`);
    await sleep(150);
    options = readOptions();
    option = match(options, true);
    if (!option) {
      // Clear the filter so scrolling below sees the whole list.
      setNativeReactValue(search, "");
      await sleep(120);
      options = readOptions();
    }
  }

  // c. A long list: scroll it down step by step, reading again each time (long lists may only
  // build the rows in view), until the option shows or the bottom is reached.
  if (!option) {
    const box = scrollBoxOf(popup);
    if (box) {
      let steps = 0;
      for (; steps < 40 && !option; steps++) {
        const before = box.scrollTop;
        box.scrollTop = before + Math.max(box.clientHeight * 0.8, 120);
        box.dispatchEvent(new Event("scroll", { bubbles: true }));
        await sleep(80);
        options = readOptions();
        option = match(options, true);
        if (box.scrollTop <= before) { steps++; break; } // at the bottom
      }
      tried.push(option ? `scrolled ${steps} time${steps === 1 ? "" : "s"} and found it` : `scrolled to the end (${steps} step${steps === 1 ? "" : "s"})`);
    } else {
      tried.push("the list does not scroll: every option was already in view");
    }
  }

  // Everything has been read: now a looser match is safe ("Sales" for "Sales account").
  if (!option) option = match(readOptions(), false);
  if (!option) {
    lastControlProblem = { reason: "no_option", value, options: [...seen].slice(0, 60), tried };
    pressKey(document, "Escape"); // close only the dropdown (Radix closes the top-most layer)
    return false;
  }

  // d. Choose it, then check the picker now shows it.
  const chosenText = optionText(option);
  try { option.scrollIntoView({ block: "nearest" }); } catch { /* ignore */ }
  option.click();
  if (!(await waitFor(() => !isOpen(), 300))) {
    try { option.focus({ preventScroll: true }); } catch { /* ignore */ }
    pressKey(option, "Enter");
    await waitFor(() => !isOpen(), 300);
  }
  if (isOpen()) pressKey(document, "Escape");
  const taken = await waitFor(() => pickerShows(trigger, chosenText, bubble), 500);
  if (!taken) {
    lastControlProblem = {
      reason: "not_taken", value: chosenText,
      tried: [...tried, `clicked "${chosenText}"`, `the picker still shows "${listboxDisplayValue(trigger) || "nothing"}"`],
    };
    return false;
  }
  return true;
}

const OPTION_SELECTOR = '[role="option"], [cmdk-item], [role="menuitem"], [role="menuitemradio"]';
const SEARCH_INPUT_SELECTOR = 'input[cmdk-input], input[type="search"], input[role="combobox"], input[placeholder*="earch" i]';

/** An option's words with spaces kept between its parts ("1000 Bank", not "1000Bank"). */
function optionText(el: Element): string {
  const parts: string[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = String(n.textContent || "").trim();
    if (t) parts.push(t);
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/** The element inside an open list that scrolls (the list itself, or the popup). */
function scrollBoxOf(popup: HTMLElement): HTMLElement | null {
  const candidates = [popup, ...Array.from(popup.querySelectorAll<HTMLElement>("[cmdk-list], [role='listbox'], [data-radix-select-viewport], div"))];
  return candidates.find((el) => el.scrollHeight > el.clientHeight + 4) || null;
}

/** The picker shows the chosen option (allowing a shorter display: "SGD" for "SGD - Singapore Dollar"). */
function pickerShows(trigger: HTMLElement, chosen: string, bubble: HTMLSelectElement | null | undefined): boolean {
  const shown = normalizeFieldKey(listboxDisplayValue(trigger));
  const want = normalizeFieldKey(chosen);
  if (shown && want && (shown.includes(want) || want.includes(shown))) return true;
  const stored = bubble?.selectedOptions?.[0]?.textContent;
  return Boolean(stored && normalizeFieldKey(stored) === want);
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
      if (!opt) {
        const names = opts.map((o) => o.textContent?.trim() || o.value).filter(Boolean).slice(0, 25);
        lastControlProblem = { reason: "no_option", value: strVal, options: names };
        return false;
      }
      setNativeReactValue(select, opt.value);
      return true;
    }
    case "listbox":
      return chooseFromListbox(el, strVal);
    case "date-picker":
      return setDatePicker(el, rawVal);
    default:
      return typeIntoControl(el as HTMLInputElement | HTMLTextAreaElement, strVal);
  }
}


/**
 * Veda just asked about a field ("And what's their email address?"): scroll the open form to the
 * empty field her reply names (the last one named wins), so fields lower down come into view.
 */
export function scrollToAskedField(reply: string): boolean {
  if (typeof document === "undefined" || !reply) return false;
  const text = reply.toLowerCase();
  let best: { el: HTMLElement; at: number; len: number } | null = null;
  for (const el of getVisibleFormInputs(getActiveFormRoot())) {
    const v = fieldValueFromDom(el);
    if (v != null && String(v).trim() !== "") continue;
    const label = cleanElementLabel(el).replace(/\s*\([^)]*\)/g, " ").replace(/[*:]/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
    if (label.length < 3) continue;
    // "email address" / "phone number" belong to Email / Phone, not to an Address field below:
    // a label's match runs on over such a trailing noun, and the match that ends last wins
    // (the longer one on a tie).
    const find = (phrase: string, weight: number) => {
      const re = new RegExp(`\\b${phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s+(?:address|number|no|name|date|id))?\\b`, "g");
      let m: RegExpExecArray | null;
      let end = -1;
      let l = 0;
      while ((m = re.exec(text))) { end = m.index + m[0].length; l = m[0].length + weight; }
      return { end, l };
    };
    // Full label first; else the label without its first word ("Employee Name" → "name" for
    // "what's the employee's full name?"), ranked below any full-label match.
    let { end: at, l: len } = find(label, 0);
    if (at < 0 && label.includes(" ")) {
      const tail = label.split(" ").slice(1).join(" ");
      if (tail.length >= 4) ({ end: at, l: len } = find(tail, -100));
    }
    if (at < 0) continue;
    if (!best || at > best.at || (at === best.at && len > best.len)) best = { el, at, len };
  }
  if (!best) return false;
  const r = best.el.getBoundingClientRect();
  if (r.top < 60 || r.bottom > window.innerHeight - 40) {
    try { best.el.scrollIntoView({ behavior: "smooth", block: "center" }); } catch { /* ignore */ }
  }
  return true;
}


export type DomFillReport = { filled: string[]; missed: string[]; problems?: FillProblem[] };

/** What the last fill of the visible form could not do, for the server's screen check. */
export function recentFillProblems(sinceMs: number): FillProblem[] {
  return fillProblemsSince(sinceMs);
}

async function fillVisibleDomFormNow(fields: Record<string, unknown>): Promise<DomFillReport> {
  const report: DomFillReport = { filled: [], missed: [] };
  if (typeof document === "undefined" || !fields || typeof fields !== "object") return report;
  const used = new Set<HTMLElement>();
  for (const [rawKey, given] of Object.entries(routeForScreen(fields))) {
    // {value: "x"} is the value x; any other object cannot go in a field: say so, never skip silently.
    const rawVal = given && typeof given === "object" && !Array.isArray(given) && "value" in (given as object)
      ? (given as { value: unknown }).value
      : given;
    if (rawVal === undefined || rawVal === null) continue;
    if (typeof rawVal === "object") {
      report.missed.push(rawKey);
      (report.problems ||= []).push({ field: rawKey, reason: "wrong_type", value: JSON.stringify(rawVal).slice(0, 80) });
      continue;
    }
    // Re-scan each time: choosing a dropdown value can reveal or hide dependent fields.
    const controls = getVisibleFormInputs(getActiveFormRoot());
    const match = findControlForKey(rawKey, controls, used);
    if (!match) {
      report.missed.push(rawKey);
      const names = [...new Set(controls.map(cleanElementLabel).filter(Boolean))].slice(0, 20);
      (report.problems ||= []).push({ field: rawKey, reason: "no_such_field", valid_fields: names });
      continue;
    }
    used.add(match);
    // Bring the field being filled into view, so a long form follows along.
    try { match.scrollIntoView({ behavior: "smooth", block: "center" }); } catch { /* ignore */ }
    let value: unknown = rawVal;
    if (controlKind(match) === "text") {
      const check = checkFieldValue(rawKey, rawVal, cleanElementLabel(match), (match as HTMLInputElement).type || "");
      if (!check.ok) {
        report.missed.push(rawKey);
        (report.problems ||= []).push({ field: cleanElementLabel(match) || rawKey, reason: check.reason, expected_type: check.expected_type, value: check.value });
        continue;
      }
      value = check.value;
    }
    let ok = false;
    lastControlProblem = null;
    try {
      ok = await operateControl(match, value);
    } catch {
      ok = false;
    }
    (ok ? report.filled : report.missed).push(rawKey);
    if (!ok) (report.problems ||= []).push({ field: cleanElementLabel(match) || rawKey, ...(lastControlProblem || { reason: "could_not_set" as const }) });
  }
  if (report.filled.length || report.missed.length) console.info("[VEDA-DOM-FILL]", report);
  return report;
}

let _domFillChain: Promise<unknown> = Promise.resolve();

export async function waitForVedaFormFill(): Promise<void> {
  await _domFillChain.catch(() => undefined);
}

/** Human-like fill of the visible form. Serialized so two dropdowns never open at once. */
function fillVisibleDomForm(fields: Record<string, unknown>, retryMissed = false): Promise<DomFillReport> {
  const location = window.location.href;
  const run = _domFillChain
    .catch(() => undefined)
    .then(async () => {
      const report = await fillVisibleDomFormNow(fields);
      const retryableMissed = report.missed.filter((key, i) => {
        const prob = report.problems?.[i];
        return prob?.reason !== "no_option" && !prob?.tried?.some((t) => /read-only/i.test(t));
      });
      if (!retryMissed || !retryableMissed.length) return report;
      await sleep(180);
      if (location !== window.location.href) return report;
      const retry = await fillVisibleDomFormNow(Object.fromEntries(retryableMissed.map((key) => [key, fields[key]])));
      const keptMissed = report.missed.filter((k) => !retryableMissed.includes(k));
      return { filled: [...report.filled, ...retry.filled], missed: [...keptMissed, ...retry.missed], problems: retry.problems };
    })
    .then((report) => {
      for (const p of report.problems || []) recordFillProblem(p);
      return report;
    });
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

    window.addEventListener("veda:fill-form", handler);
    window.addEventListener("veda:fill-form-flush", flush);

    // Flush anything that arrived before this form mounted (navigate race)
    flush();
    const t1 = window.setTimeout(flush, 100);
    const t2 = window.setTimeout(flush, 400);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener("veda:fill-form", handler);
      window.removeEventListener("veda:fill-form-flush", flush);
    };
  }, [form]);
}

/** Call from agent panel when no form listener is ready yet. */
export function queueVedaFormFill(fields: Record<string, unknown>) {
  // Values said while a pop-up is open are for the pop-up; never park them for the page's form.
  if (!openDialogFormRoot()) queuePending(fields);
  const before = _reactHookFormHandledAt;
  window.dispatchEvent(new CustomEvent("veda:fill-form", { detail: fields }));
  // Universal human-like DOM fallback for modals/pages without useAiAgentFormFill
  if (_reactHookFormHandledAt === before) {
    void fillVisibleDomForm(fields, true);
  }
}

/** Alias used by guided document flows. */
export const dispatchVedaFormFill = queueVedaFormFill;

export function clearVedaFormFillQueue() {
  (window as any)[PENDING_KEY] = null;
}
