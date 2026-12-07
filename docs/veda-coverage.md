# Veda coverage audit (Part B · step 1 → B1 in progress)

**Scope:** audit + **B1 started** (entity registry, mode-aware routes, read tools, eval).  
**Sources:** `artifacts/po-app/src/App.tsx`, `artifacts/po-app/src/components/layout/shell.tsx`, `artifacts/po-app/src/lib/ai-agent-nav.ts`, `artifacts/api-server/src/lib/ai-agent-data-tools.ts`, `artifacts/api-server/src/lib/ai-agent-entity-registry.ts`, `artifacts/api-server/src/routes/agent.ts`, guided form libs, `ai-agent-metric-answer.ts`.

### B1 measured eval (do not estimate)

| Runner | Result |
|--------|--------|
| **Mock** `run-eval.mjs` | **35/35 (100%)** — registry resolver only; **does not** call Qwen/agent |
| **Live** `run-eval-live.mjs` | Needs `VEDA_EVAL_COOKIE` + running api-server; reports B1+B3 separately |
| Holdout | `holdout/` (gitignored) + `run-holdout.mjs` |
| Unit | registry + accessErrorMessage — 10/10 pass |

### Answers locked (from product)

| # | Finding |
|---|---------|
| 1 | Routes are **mode-aware**. Shared `getProductTxnMode()` currently returns **`manpower`** (used by shell + Veda). No `transaction_mode` column probing. Add `companies.transaction_mode` only when General is re-enabled. Docs: per-record `manpower_details`; parties: per-record `usage_type` radio — list pages filter docs by manpower path; directory lists show all. |
| 1b | **Manpower vs canonical pages:** same React pages / same Postgres tables; manpower rows filtered by `manpower_details IS NOT NULL`. |
| 2 | **Timesheets:** localStorage-only. **Excluded from Veda.** App task: persist timesheets in DB before Veda lookup. |
| Form radio | Vendor/customer **General / Man power supply** is a **per-record** `usage_type` field. Document lists filter by per-record `manpower_details` on manpower routes. Directory list endpoints show all usage types (no server filter). Veda doc counts use `manpower_details IS NOT NULL` in manpower mode. |
| 3 | Sales persons + address book = **v1 read-only** (wired in B1). |
| 4 | Stock open = `/stock/:id/edit` (no drawer); create = `/stock/new` guided — **write later**; open blocked while Inventory hidden. |
| 5 | Export = page Export via action registry + spoken confirm + role + audit; CSV later. |
| 6 | Customer AR = **B3**, shared AR-aging metrics fn. |
| 7 | Proforma / CN / DN / GRN = registry-only entries **right after** core 9 (no custom code). |

**Cell legend**

| Mark | Meaning |
|------|---------|
| **S** | Supported end-to-end today (tool + path + typical happy path works) |
| **P** | Partial (navigate or data exists but gaps: missing openRecord enum, weak fill, hidden sidebar, no metric, etc.) |
| **M** | Missing (no reliable Veda capability) |

**Columns:** navigate · count · list/search · open record (view/edit) · create (form fill + save) · key metrics/report · export

---

## 0. Evidence notes (do not assume)

| Capability | Today |
|------------|--------|
| Navigate | `navigateTo` + `NAV_ROUTES` / `NAV_KEY_TO_PATH` cover most modules including hidden-sidebar routes |
| Count / list / get / search | `DATA_ENTITIES` + registry: core 9 + **sales_persons** + **address_book** (+ projects/assets/licenses/payroll_records). Manpower-scoped SQL when `manpowerScoped` |
| `openRecord` enum | B1: employees, customers, vendors, sales_persons, address_book, invoices, quotations, **sales_orders**, purchase_orders, delivery_orders, stock_items (path from registry; stock nav denied while Inventory hidden) |
| Create / fill | Guided: employees; sales orders; docs (QT/INV/PO/DO/PQ/PI/VI/CN/DN/GRN + customer/vendor modal). Conversational: assets, licenses, stock, projects. Generic `fillCurrentForm` / `submitCurrentForm` elsewhere |
| Metrics | `queryMetric`: total_income, total_expenses, profit_loss, receivables_outstanding, payables_outstanding, overdue_invoices, gst_payable, cash_balance, payroll_total |
| Export | `previewCurrentDocument` / `downloadCurrentDocument` (current on-screen PDF only). **No** CSV/XLS export tool |
| Sidebar (shell) | **General** `{false && …}`; **Inventory** `visible={false}`. Veda navigates to **manpower** txn routes; refuses hidden Inventory (and wrong-mode General). `__vedaModuleUnlock` is **DEV-only**. |

---

## 1. Coverage matrix

### 1.1 Core entities (Part B focus)

| Module / page | navigate | count | list/search | open record | create fill+save | key metrics/report | export | Score |
|---------------|:--------:|:-----:|:-----------:|:-----------:|:----------------:|:------------------:|:------:|------:|
| Employees (`/employees`) | S | S | S | S | S (guided) | P (payroll_total / count only) | M | **79%** |
| Customers (`/customers`) | S | S | S | S | S (modal + guided) | M | M | **71%** |
| Vendors (`/vendors`) | S | S | S | S | S (modal + guided) | M | M | **71%** |
| Invoices (`/invoices`) | S | S | S | S | S (guided doc) | S (AR / overdue / income) | S (PDF on doc) | **100%** |
| Quotations (`/quotations`) | S | S | S | S | S (guided doc) | M | S | **86%** |
| Sales orders (`/sales-orders`) | S | S | S | **M** (not in openRecord) | S (dedicated guided) | M | S | **71%** |
| Purchase orders (`/purchase-orders`) | S | S | S | S | S (guided doc) | M | S | **86%** |
| Delivery orders (`/delivery-orders`) | S | S | S | S | S (guided doc) | M | S | **86%** |
| Stock items (`/stock`) | S | S | S | **M** (not in openRecord) | P (conversational + API create; not guided walk) | M | M | **50%** |

**Focus group average: ~78%**

### 1.2 Directory (other)

| Module / page | navigate | count | list/search | open record | create | metrics | export | Score |
|---------------|:--------:|:-----:|:-----------:|:-----------:|:------:|:-------:|:------:|------:|
| Sales persons (`/sales-persons`) | S | **S** (B1) | **S** (B1) | **S** (dialog) | P (modal via nav) | M | M | **~71%** read |
| Address book (`/address-book`) | S | **S** (B1) | **S** (B1) | **S** (dialog) | M | M | M | **~57%** read |

### 1.3 Transactions (extended)

| Module / page | navigate | count | list/search | open record | create | metrics | export | Score |
|---------------|:--------:|:-----:|:-----------:|:-----------:|:------:|:-------:|:------:|------:|
| Proforma invoices | S | M | M | M | S (guided) | M | S | **43%** |
| Credit notes | S | M | M | M | S (guided) | M | S | **43%** |
| Debit notes | S | M | M | M | S (guided) | M | S | **43%** |
| Purchase quotations | S | M | M | M | S (guided) | M | S | **43%** |
| Vendor invoices | S | M | P (`searchVendorInvoices`) | M | S (guided) | P (payables) | S | **50%** |
| Vendor proforma | S | M | M | M | P (openForm path) | M | P | **29%** |
| GRN | S | M | P (`searchGRN`) | M | S (guided) | M | S | **43%** |

*Sidebar note:* canonical `/invoices`…`/grn` “General” branch is **hidden** in shell; Manpower mirrors many of these paths.

### 1.4 Manpower (visible Transactions UI)

| Module / page | navigate | count | list/search | open record | create | metrics | export | Score |
|---------------|:--------:|:-----:|:-----------:|:-----------:|:------:|:-------:|:------:|------:|
| Manpower cust quotations / SO / tax inv | S | **S** (same tables + `manpower_details`) | **S** | **S** (mode-aware path) | P (reuse doc forms) | M | P | **~71%** read |
| Manpower timesheets (+ reports) | S | M | M | M | M | M | M | **14%** — **localStorage only**, not Prisma |
| Manpower supplier PQ / PO / VI | S | **S** (PO scoped) | **S** | **S** | P | M | P | **~71%** read |

\*Verified: manpower pages share API/tables with general docs; filter = `manpower_details IS NOT NULL`.

### 1.5 Inventory (routes exist; sidebar group hidden)

| Module / page | navigate | count | list/search | open record | create | metrics | export | Score |
|---------------|:--------:|:-----:|:-----------:|:-----------:|:------:|:-------:|:------:|------:|
| Warehouses | S | M | M | M | M | M | M | **14%** |
| Stock transfer | S | M | M | M | M | M | M | **14%** |
| Stock / inventory reports | S | M | M | M | M | M | M | **14%** |
| Sales person wise report | S | M | M | M | M | M | M | **14%** |
| Batch & expiry | S | M | M | M | M | M | M | **14%** |

### 1.6 Payroll & fixed assets

| Module / page | navigate | count | list/search | open record | create | metrics | export | Score |
|---------------|:--------:|:-----:|:-----------:|:-----------:|:------:|:-------:|:------:|------:|
| Payroll runs / process | S | P (`payroll_records`) | P | M | M | S (`payroll_total`) | M | **43%** |
| IR8A / AIS / Employers | S | M | M | M | M | M | M | **14%** |
| Assets (+ register / depreciation / disposal) | S | S | S | P (list/get; weak openRecord) | P (conversational) | M | M | **50%** |
| Licenses | S | S | S | M | P (conversational) | M | M | **43%** |

### 1.7 Accounting

| Module / page | navigate | count | list/search | open record | create | metrics | export | Score |
|---------------|:--------:|:-----:|:-----------:|:-----------:|:------:|:-------:|:------:|------:|
| P&L / BS / TB / GL / CF | S | M | M | M | M | S (P&L via metric; pages via nav) | M | **29%** |
| Income / Expenses | S | M | M | M | P (openForm) | S | M | **36%** |
| Journal entries | S | M | M | M | P (openForm) | M | M | **21%** |
| AR / AP / aging / statements | S | M | M | M | M | S (AR/AP outstanding) | M | **29%** |
| GST F5/F7/IO, WHT, ECI, Form CS, IAF | S | M | M | M | M | P (`gst_payable` only) | M | **21%** |
| Bank reconciliation | S | M | M | M | M | S (`cash_balance`) | M | **29%** |
| Chart of accounts | S | M | M | M | M | M | M | **14%** |

### 1.8 System / misc

| Module / page | navigate | count | list/search | open record | create | metrics | export | Score |
|---------------|:--------:|:-----:|:-----------:|:-----------:|:------:|:-------:|:------:|------:|
| Dashboard | S | M | M | M | M | P (card NLP) | M | **21%** |
| Projects | S | S | S | M | P (conversational) | M | M | **43%** |
| POS / BOM / multi-price (routes; often hidden) | S | M | M | M | M | M | M | **14%** |
| Admin / settings / backups / audit / report templates | S | M | M | M | M | M | P (backup download via click) | **18%** |

### 1.9 Summary by module group

| Group | Approx. coverage | Notes |
|-------|-----------------:|-------|
| **Core 9 entities (focus)** | **~78%** | Gaps: SO/stock `openRecord`; stock guided create; entity-level metrics for most docs |
| Directory (excl. cust/vendor) | **~18%** | Sales persons / address book navigate-only |
| Extended transactions | **~42%** | Create+PDF often OK; count/list/openRecord missing |
| Manpower UI | **~24%** | Navigate strong; data layer not manpower-aware |
| Inventory (non-stock) | **~14%** | Navigate only; sidebar hidden |
| Payroll / FA / licenses | **~38%** | Employees strong; rest thin |
| Accounting | **~25%** | Navigate + a few money metrics |
| System / misc | **~20%** | Navigate / clickUi |

**Rough whole-app weighted average (all matrix rows): ~35–40%.**  
**User-facing “money docs + directory + employees” subset: ~70%+.**

---

## 2. Draft entity registry (proposed config shape)

> **Implemented (B1):** `artifacts/api-server/src/lib/ai-agent-entity-registry.ts` — mode-aware routes, aliases, `canNavigateEntity`, `openRecordPath`, `rewritePathForMode`.

### 2.1 Schema (per entity)

```ts
type EntityRegistryEntry = {
  key: string;                 // stable id: "employees"
  label: string;               // "Employees"
  aliases: string[];           // speech + STT mishearings
  module: string;              // hasModuleAccess key
  listRoute: string;
  newRoute: string | "inline"; // "inline" => ?vedaNew=1 / modal
  editRoute: string;           // pattern with :id
  viewAction: "route" | "dialog"; // how openRecord should land
  table: string;               // DB / DATA_ENTITIES.table
  searchFields: string[];
  countFilters?: string[];     // e.g. status=active, overdue
  defaultSort: { field: string; dir: "asc" | "desc" };
  formFields: Array<{
    name: string;
    label: string;
    type: "text" | "email" | "phone" | "date" | "number" | "select" | "textarea" | "currency";
    required?: boolean;
    options?: { value: string; label: string }[];
  }>;
  metrics?: string[];          // DATA_METRICS keys or future metric ids
};
```

### 2.2 Draft entries (focus entities)

#### employees
| Field | Draft |
|-------|--------|
| key / label | `employees` / Employees |
| aliases | employee, employees, staff, hr, worker, workers, empolyee, emplyee, employe |
| module | `employees` |
| listRoute | `/employees` |
| newRoute | `/employees/new` |
| editRoute | `/employees/:id/edit` |
| viewAction | `dialog` (profile / credentials / payslip modes already on openRecord) |
| table | `employees` |
| searchFields | name, employee_id, email, department, designation |
| countFilters | status=active, status=inactive |
| defaultSort | `{ field: "name", dir: "asc" }` |
| formFields | employeeId*, name*, email*, phone*, gender* (Male/Female), dateOfBirth, joinDate*, department*, designation*, salaryType (monthly/hourly), perHourCharge \| monthlySalary*, nationality* (Singapore/PR/Foreigner), prStatus, address* — *from guided employee* |
| metrics | `payroll_total` (company-level; not per-employee) |

#### customers
| Field | Draft |
|-------|--------|
| key / label | `customers` / Customers |
| aliases | customer, customers, client, clients, custmer, costumer |
| module | `customers` |
| listRoute | `/customers` |
| newRoute | **`inline`** (`/customers?vedaNew=1`) |
| editRoute | dialog / inline edit on list (confirm UI) |
| viewAction | `dialog` |
| table | `customers` |
| searchFields | name, email, phone, uen |
| countFilters | — |
| defaultSort | `{ field: "name", dir: "asc" }` |
| formFields | name*, email, phone, address, billing/shipping as on modal (confirm field ids against form registry) |
| metrics | — (AR is company metric, not customer entity metric yet) |

#### vendors
| Field | Draft |
|-------|--------|
| key / label | `vendors` / Vendors |
| aliases | vendor, vendors, supplier, suppliers, vender, venders |
| module | `vendors` |
| listRoute | `/vendors` |
| newRoute | **`inline`** (`/vendors?vedaNew=1`) |
| editRoute | dialog / inline |
| viewAction | `dialog` |
| table | `vendors` |
| searchFields | name, email, phone |
| defaultSort | `{ field: "name", dir: "asc" }` |
| formFields | name*, contact, email, phone, address (confirm vs modal) |
| metrics | — |

#### invoices
| Field | Draft |
|-------|--------|
| key / label | `invoices` / Invoices |
| aliases | invoice, invoices, tax invoice, tax invoices, inv, in voice, invoicee |
| module | `invoices` |
| listRoute | `/invoices` |
| newRoute | `/invoices/new` |
| editRoute | `/invoices/:id/edit` |
| viewAction | `route` (view/edit page) |
| table | `invoices` |
| searchFields | inv_number, customer_name, status |
| countFilters | status=unpaid, status=paid, overdue |
| defaultSort | `{ field: "inv_number", dir: "desc" }` |
| formFields | customerName*, customerAddress, currency, paymentTerms, deliveryDate, items[0].description*, qty*, unitPrice*, notes — *guided doc* |
| metrics | `overdue_invoices`, `receivables_outstanding`, `total_income` |

#### quotations
| Field | Draft |
|-------|--------|
| key / label | `quotations` / Quotations |
| aliases | quotation, quotations, quote, quotes, qt, quotatione |
| module | `quotations` |
| listRoute | `/quotations` |
| newRoute | `/quotations/new` |
| editRoute | `/quotations/:id/edit` |
| viewAction | `route` |
| table | `quotations` |
| searchFields | qt_number, customer_name, status |
| defaultSort | `{ field: "qt_number", dir: "desc" }` |
| formFields | customerName*, customerAddress, validUntil*, currency, paymentTerms, items[0].*, notes — *guided* |
| metrics | — |

#### sales_orders
| Field | Draft |
|-------|--------|
| key / label | `sales_orders` / Sales Orders |
| aliases | sales order, sales orders, so, sale order, salesorder |
| module | `sales_orders` |
| listRoute | `/sales-orders` |
| newRoute | `/sales-orders/new` |
| editRoute | `/sales-orders/:id/edit` |
| viewAction | `route` (**needs openRecord enum + client handler**) |
| table | `sales_orders` |
| searchFields | so_number, customer_name, status |
| defaultSort | `{ field: "so_number", dir: "desc" }` |
| formFields | from `ai-agent-guided-sales-order` (customer, dates, lines, …) |
| metrics | — |

#### purchase_orders
| Field | Draft |
|-------|--------|
| key / label | `purchase_orders` / Purchase Orders |
| aliases | purchase order, purchase orders, po, p o, purchaseorder |
| module | `purchase_orders` |
| listRoute | `/purchase-orders` |
| newRoute | `/purchase-orders/new` |
| editRoute | `/purchase-orders/:id/edit` |
| viewAction | `route` |
| table | `purchase_orders` |
| searchFields | po_number, vendor_name, status |
| defaultSort | `{ field: "po_number", dir: "desc" }` |
| formFields | vendorName*, vendorAddress, currency, paymentTerms, items[0].*, notes — *guided* |
| metrics | — (AP is company-level) |

#### delivery_orders
| Field | Draft |
|-------|--------|
| key / label | `delivery_orders` / Delivery Orders |
| aliases | delivery order, delivery orders, do, delivary order, delivary orders |
| module | `delivery_orders` |
| listRoute | `/delivery-orders` |
| newRoute | `/delivery-orders/new` |
| editRoute | `/delivery-orders/:id/edit` |
| viewAction | `route` |
| table | `delivery_orders` |
| searchFields | do_number, customer_name, status |
| defaultSort | `{ field: "do_number", dir: "desc" }` |
| formFields | customerName*, lines, dates — *guided* |
| metrics | — |

#### stock_items
| Field | Draft |
|-------|--------|
| key / label | `stock_items` / Stock Items (Item Master) |
| aliases | stock, stock item, stock items, item, items, product, products, catalogue, catalog, item master |
| module | `stock_items` |
| listRoute | `/stock` |
| newRoute | `/stock/new` |
| editRoute | `/stock/:id/edit` |
| viewAction | `route` (**needs openRecord**) |
| table | `stock_items` |
| searchFields | name, code, barcode |
| defaultSort | `{ field: "name", dir: "asc" }` |
| formFields | code*, name*, uom, type/category, unit price, … (confirm against StockItemForm; today conversational not guided) |
| metrics | — |

### 2.3 Deferred / next registry entries
- **In B1 read:** sales_persons, address_book (done).
- **Next registry-only (no custom code):** proforma, CN, DN, GRN.
- **Later:** timesheets (localStorage), warehouses, accounting docs, payroll IR8A.

---

## 3. Proposed implementation order (read-only first)

| Step | Work | Why (usage × risk) | Effort |
|------|------|--------------------|--------|
| **B1** | ✅ Registry + mode-aware nav + read paths (core 9 + SP + address book) + eval 35/35 + unlock DEV-only. No create/write tools. | Unblocks consistency | **done (measured)** |
| **B2** | Stock open/create when Inventory visible; page-action export scaffold | Remaining open gaps | **S** |
| **B3** | Harden **list/search** UX: speak top-N results, “open #2”, status filters for invoices/SO/PO | Daily questions; read-only | **M** (2–3 d) |
| **B4** | Invoice / quotation / PO / DO **view + PDF** voice flows (preview/download after open) | High value; low mutation risk | **S–M** (1–2 d) |
| **B5** | Customer / vendor **inline create** registry fields + validation parity with modal | Medium risk (writes) but already guided | **M** (2 d) |
| **B6** | Employee guided create: registry-driven fields (replace hardcoding) | Already strong; reduce drift | **S** (1 d) |
| **B7** | Sales order guided: registry + openRecord round-trip | Write path; complex lines | **M** (2–3 d) |
| **B8** | Stock item: proper guided create + open/edit | Inventory sidebar hidden but API used; medium risk | **M** (2 d) |
| **B9** | Metrics pack per entity (e.g. invoice overdue count spoken; customer AR stub) | Read-only analytics | **M** (2 d) |
| **B10** | Extended docs (PQ, VI, GRN, CN) into `DATA_ENTITIES` + openRecord | Lower frequency | **L** (3–5 d) |
| **B11** | Manpower / timesheets data layer | Ambiguous schema; high risk | **L** (defer) |
| **B12** | Accounting create (JE/expense) + CSV export | High risk / compliance | **L** (defer) |

**Effort key:** S ≤ 1–2 days · M ≈ 2–3 days · L ≥ 3–5 days (one engineer familiar with Veda).

**Recommended next coding step after your review:** **B1 registry (read-only)** then **B2 openRecord gaps** — still no broad new tools.

---

## 4. Answers applied (was questions)

See locked answers table at top. Remaining product decision: when Inventory is un-hidden in shell, stock navigate/open will automatically allow via `SHELL_VISIBILITY.inventory`.

---

*B1 read-path wiring + eval landed. No create/write tools yet.*
