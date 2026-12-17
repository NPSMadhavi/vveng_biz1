/**
 * Idempotent Drizzle↔DB column alignment.
 * Safe for Plesk: CREATE/ADD IF NOT EXISTS only — never DROP/TRUNCATE.
 * Called from runStartupMigrations() before the app listens.
 */
import { pool } from "@workspace/db";
import { logger } from "./lib/logger";

/**
 * Ensure core document tables exist (full current shape).
 * IF NOT EXISTS — never recreates or wipes existing production tables.
 */
export const DRIZZLE_TABLE_CREATES: string[] = [
  `CREATE TABLE IF NOT EXISTS invoices (
    id serial PRIMARY KEY,
    inv_number text NOT NULL,
    company_id integer NOT NULL DEFAULT 1,
    customer_name text NOT NULL,
    customer_address text,
    customer_contact text,
    customer_contact_email text,
    delivery_address text,
    issue_date text,
    delivery_date text,
    payment_terms text,
    sales_person text,
    notes text,
    is_private boolean NOT NULL DEFAULT false,
    items jsonb NOT NULL DEFAULT '[]',
    subtotal numeric(15,2) NOT NULL DEFAULT 0,
    discount_amount numeric(15,2) NOT NULL DEFAULT 0,
    tax numeric(15,2) NOT NULL DEFAULT 0,
    total_amount numeric(15,2) NOT NULL DEFAULT 0,
    currency text NOT NULL DEFAULT 'SGD',
    exchange_rate numeric(10,6) NOT NULL DEFAULT 1.000000,
    po_ref_no text,
    so_id integer,
    so_number text,
    status text NOT NULL DEFAULT 'draft',
    is_modified boolean NOT NULL DEFAULT false,
    email_sent_to text,
    void_reason text,
    terms_and_conditions text,
    delivery_instructions text,
    customer_note text,
    authorised_signature text,
    created_by integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS quotations (
    id serial PRIMARY KEY,
    qt_number text NOT NULL UNIQUE,
    company_id integer NOT NULL DEFAULT 1,
    customer_name text NOT NULL,
    customer_address text,
    customer_contact text,
    customer_contact_email text,
    delivery_address text,
    issue_date text,
    valid_until text,
    delivery_date text,
    sales_person text,
    payment_terms text,
    notes text,
    is_private boolean NOT NULL DEFAULT false,
    items jsonb NOT NULL DEFAULT '[]',
    subtotal numeric(15,2) NOT NULL DEFAULT 0,
    discount_amount numeric(15,2) NOT NULL DEFAULT 0,
    tax numeric(15,2) NOT NULL DEFAULT 0,
    total_amount numeric(15,2) NOT NULL DEFAULT 0,
    currency text NOT NULL DEFAULT 'SGD',
    status text NOT NULL DEFAULT 'draft',
    email_sent_to text,
    terms_and_conditions text,
    delivery_instructions text,
    customer_note text,
    authorised_signature text,
    created_by integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS delivery_orders (
    id serial PRIMARY KEY,
    do_number text NOT NULL UNIQUE,
    company_id integer NOT NULL DEFAULT 1,
    customer_name text NOT NULL,
    customer_address text,
    customer_contact text,
    issue_date text,
    delivery_date text,
    payment_terms text,
    notes text,
    is_private boolean NOT NULL DEFAULT false,
    items jsonb NOT NULL DEFAULT '[]',
    status text NOT NULL DEFAULT 'draft',
    email_sent_to text,
    terms_and_conditions text,
    delivery_instructions text,
    customer_note text,
    authorised_signature text,
    inv_id integer,
    inv_number text,
    so_id integer,
    so_number text,
    created_by integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS credit_notes (
    id serial PRIMARY KEY,
    cn_number text NOT NULL,
    company_id integer NOT NULL DEFAULT 1,
    customer_name text NOT NULL,
    customer_address text,
    contact_person text,
    contact_email text,
    ref_inv_number text,
    so_id integer,
    so_number text,
    reason text,
    issue_date text,
    currency text NOT NULL DEFAULT 'SGD',
    payment_terms text,
    notes text,
    is_private boolean NOT NULL DEFAULT false,
    items jsonb NOT NULL DEFAULT '[]',
    subtotal numeric(15,2) NOT NULL DEFAULT 0,
    discount_amount numeric(15,2) NOT NULL DEFAULT 0,
    tax_rate numeric(5,2) NOT NULL DEFAULT 9,
    tax numeric(15,2) NOT NULL DEFAULT 0,
    total_amount numeric(15,2) NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'draft',
    void_reason text,
    email_sent_to text,
    terms_and_conditions text,
    delivery_instructions text,
    customer_note text,
    authorised_signature text,
    created_by integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS proforma_invoices (
    id serial PRIMARY KEY,
    pi_number text NOT NULL,
    company_id integer NOT NULL DEFAULT 1,
    customer_name text NOT NULL,
    customer_address text,
    customer_contact text,
    customer_contact_email text,
    delivery_address text,
    issue_date text,
    delivery_date text,
    payment_terms text,
    notes text,
    is_private boolean NOT NULL DEFAULT false,
    items jsonb NOT NULL DEFAULT '[]',
    subtotal numeric(15,2) NOT NULL DEFAULT 0,
    discount_amount numeric(15,2) NOT NULL DEFAULT 0,
    tax numeric(15,2) NOT NULL DEFAULT 0,
    total_amount numeric(15,2) NOT NULL DEFAULT 0,
    currency text NOT NULL DEFAULT 'SGD',
    qt_ref_no text,
    status text NOT NULL DEFAULT 'draft',
    email_sent_to text,
    terms_and_conditions text,
    delivery_instructions text,
    customer_note text,
    authorised_signature text,
    created_by integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS vendor_proforma_invoices (
    id serial PRIMARY KEY,
    vpi_number text NOT NULL,
    company_id integer NOT NULL DEFAULT 1,
    vendor_name text NOT NULL,
    vendor_address text,
    vendor_contact text,
    vendor_contact_email text,
    delivery_address text,
    issue_date text,
    delivery_date text,
    payment_terms text,
    notes text,
    is_private boolean NOT NULL DEFAULT false,
    items jsonb NOT NULL DEFAULT '[]',
    subtotal numeric(15,2) NOT NULL DEFAULT 0,
    discount_amount numeric(15,2) NOT NULL DEFAULT 0,
    tax numeric(15,2) NOT NULL DEFAULT 0,
    total_amount numeric(15,2) NOT NULL DEFAULT 0,
    currency text NOT NULL DEFAULT 'SGD',
    pq_ref_no text,
    status text NOT NULL DEFAULT 'draft',
    email_sent_to text,
    terms_and_conditions text,
    delivery_instructions text,
    customer_note text,
    authorised_signature text,
    created_by integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS purchase_orders (
    id serial PRIMARY KEY,
    po_number text NOT NULL UNIQUE,
    company_id integer NOT NULL DEFAULT 1,
    vendor_name text NOT NULL,
    vendor_address text,
    vendor_contact text,
    vendor_contact_email text,
    delivery_address text,
    issue_date text,
    delivery_date text,
    payment_terms text,
    quote_ref_no text,
    notes text,
    is_private boolean NOT NULL DEFAULT false,
    items jsonb NOT NULL DEFAULT '[]',
    subtotal numeric(15,2) NOT NULL DEFAULT 0,
    tax numeric(15,2) NOT NULL DEFAULT 0,
    total_amount numeric(15,2) NOT NULL DEFAULT 0,
    currency text NOT NULL DEFAULT 'SGD',
    status text NOT NULL DEFAULT 'draft',
    customer_id integer,
    customer_po_ref text,
    email_sent_to text,
    ack_token text,
    ack_at text,
    ack_note text,
    created_by integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  // Older Westcon/tenant DBs often lacked these — must exist on every company DB.
  `CREATE TABLE IF NOT EXISTS purchase_quotations (
    id serial PRIMARY KEY,
    pq_number text NOT NULL UNIQUE,
    company_id integer NOT NULL DEFAULT 1,
    vendor_name text NOT NULL,
    vendor_address text,
    vendor_contact text,
    vendor_contact_email text,
    delivery_address text,
    issue_date text,
    delivery_date text,
    payment_terms text,
    notes text,
    is_private boolean NOT NULL DEFAULT false,
    items jsonb NOT NULL DEFAULT '[]',
    subtotal numeric(15,2) NOT NULL DEFAULT 0,
    discount_amount numeric(15,2) NOT NULL DEFAULT 0,
    tax numeric(15,2) NOT NULL DEFAULT 0,
    total_amount numeric(15,2) NOT NULL DEFAULT 0,
    currency text NOT NULL DEFAULT 'SGD',
    status text NOT NULL DEFAULT 'draft',
    email_sent_to text,
    converted_po_id integer,
    converted_po_number text,
    created_by integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS sales_orders (
    id serial PRIMARY KEY,
    so_number text NOT NULL UNIQUE,
    company_id integer NOT NULL DEFAULT 1,
    qt_id integer,
    qt_number text,
    inv_id integer,
    inv_number text,
    do_id integer,
    do_number text,
    customer_name text NOT NULL,
    customer_address text,
    customer_contact text,
    customer_contact_email text,
    delivery_address text,
    issue_date text,
    delivery_date text,
    payment_terms text,
    notes text,
    is_private boolean NOT NULL DEFAULT false,
    items jsonb NOT NULL DEFAULT '[]',
    subtotal numeric(15,2) NOT NULL DEFAULT 0,
    discount_amount numeric(15,2) NOT NULL DEFAULT 0,
    tax numeric(15,2) NOT NULL DEFAULT 0,
    total_amount numeric(15,2) NOT NULL DEFAULT 0,
    currency text NOT NULL DEFAULT 'SGD',
    status text NOT NULL DEFAULT 'draft',
    email_sent_to text,
    terms_and_conditions text,
    delivery_instructions text,
    customer_note text,
    authorised_signature text,
    created_by integer NOT NULL,
    attachment_path text,
    attachment_name text,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS vendor_invoices (
    id serial PRIMARY KEY,
    company_id integer NOT NULL,
    pi_number text NOT NULL,
    pi_date text,
    payment_terms text NOT NULL DEFAULT '30 Days Net',
    due_date text,
    planned_payment_date text,
    reminders_enabled boolean NOT NULL DEFAULT false,
    reminder_start_after_day integer,
    reminder_emails jsonb NOT NULL DEFAULT '[]',
    vendor_name text NOT NULL,
    po_ids jsonb NOT NULL DEFAULT '[]',
    po_numbers text,
    currency text NOT NULL DEFAULT 'SGD',
    total_amount numeric(15,2) NOT NULL DEFAULT 0,
    paid_amount numeric(15,2) NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'pending',
    notes text,
    customer_note text,
    delivery_instructions text,
    terms_and_conditions text,
    authorised_signature text,
    discount_amount numeric(15,2) NOT NULL DEFAULT 0,
    expense_account_id integer,
    sales_person text,
    items jsonb NOT NULL DEFAULT '[]',
    subtotal numeric(15,2) NOT NULL DEFAULT 0,
    tax numeric(15,2) NOT NULL DEFAULT 0,
    gst_treatment text NOT NULL DEFAULT 'standard_rated',
    gst_rate numeric(5,2) NOT NULL DEFAULT 9,
    gst_amount numeric(15,2) NOT NULL DEFAULT 0,
    gst_inclusive boolean NOT NULL DEFAULT false,
    exchange_rate numeric(10,6) NOT NULL DEFAULT 1.000000,
    created_by integer NOT NULL,
    attachment_path text,
    attachment_name text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS grn (
    id serial PRIMARY KEY,
    grn_number text NOT NULL UNIQUE,
    po_id integer,
    po_number text NOT NULL DEFAULT '',
    vendor_name text NOT NULL,
    company_id integer NOT NULL DEFAULT 1,
    status text NOT NULL DEFAULT 'draft',
    items jsonb NOT NULL DEFAULT '[]',
    created_by integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS debit_notes (
    id serial PRIMARY KEY,
    dn_number text NOT NULL,
    company_id integer NOT NULL DEFAULT 1,
    customer_name text NOT NULL,
    customer_address text,
    contact_person text,
    contact_email text,
    ref_inv_number text,
    so_id integer,
    so_number text,
    reason text,
    issue_date text,
    currency text NOT NULL DEFAULT 'SGD',
    payment_terms text,
    notes text,
    is_private boolean NOT NULL DEFAULT false,
    items jsonb NOT NULL DEFAULT '[]',
    subtotal numeric(15,2) NOT NULL DEFAULT 0,
    discount_amount numeric(15,2) NOT NULL DEFAULT 0,
    tax_rate numeric(5,2) NOT NULL DEFAULT 9,
    tax numeric(15,2) NOT NULL DEFAULT 0,
    total_amount numeric(15,2) NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'draft',
    void_reason text,
    email_sent_to text,
    terms_and_conditions text,
    delivery_instructions text,
    customer_note text,
    authorised_signature text,
    created_by integer NOT NULL,
    attachment_path text,
    attachment_name text,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT debit_notes_company_dn_number_unique UNIQUE (company_id, dn_number)
  )`,
  `CREATE TABLE IF NOT EXISTS vendors (
    id serial PRIMARY KEY,
    company_id integer NOT NULL,
    name text NOT NULL,
    address text,
    postal_code text,
    country text,
    contact_person text,
    contact_email text,
    phone text,
    currency text,
    gst_registered boolean NOT NULL DEFAULT false,
    gst_no text,
    is_active boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  // Chart of accounts + journals — required by Vendor Invoice / Tax Invoice auto-post
  `CREATE TABLE IF NOT EXISTS accounts (
    id serial PRIMARY KEY,
    company_id integer NOT NULL,
    code text NOT NULL,
    name text NOT NULL,
    type text NOT NULL,
    sub_type text NOT NULL,
    description text,
    is_active boolean NOT NULL DEFAULT true,
    is_system boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT accounts_company_code_unique UNIQUE (company_id, code)
  )`,
  `CREATE TABLE IF NOT EXISTS journal_entries (
    id serial PRIMARY KEY,
    company_id integer NOT NULL,
    entry_date text NOT NULL,
    description text NOT NULL,
    ref_type text,
    ref_id integer,
    ref_number text,
    status text NOT NULL DEFAULT 'posted',
    reversal_of_id integer,
    created_by integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS journal_lines (
    id serial PRIMARY KEY,
    journal_entry_id integer NOT NULL,
    account_id integer NOT NULL,
    description text,
    debit numeric(15,2) NOT NULL DEFAULT 0,
    credit numeric(15,2) NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS vendor_payments (
    id serial PRIMARY KEY,
    company_id integer NOT NULL,
    vendor_invoice_id integer NOT NULL,
    payment_date text NOT NULL,
    amount numeric(15,2) NOT NULL,
    reference text,
    payment_method text DEFAULT 'bank_transfer',
    notes text,
    created_by integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS invoice_payments (
    id serial PRIMARY KEY,
    company_id integer NOT NULL,
    invoice_id integer NOT NULL,
    payment_date text NOT NULL,
    amount numeric(15,2) NOT NULL,
    reference text,
    payment_method text DEFAULT 'bank_transfer',
    notes text,
    created_by integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS maintenance (
    id serial PRIMARY KEY,
    is_enabled boolean NOT NULL DEFAULT false,
    scheduled_start text,
    scheduled_end text,
    message text,
    contact_email text,
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by_user text
  )`,
  `CREATE TABLE IF NOT EXISTS income_records (
    id serial PRIMARY KEY,
    company_id integer NOT NULL,
    income_date text NOT NULL,
    payer_name text NOT NULL,
    description text NOT NULL,
    category text NOT NULL,
    amount numeric(15,2) NOT NULL,
    gst_amount numeric(15,2) NOT NULL DEFAULT 0,
    gst_treatment text NOT NULL DEFAULT 'standard_rated',
    gst_claimable boolean NOT NULL DEFAULT false,
    is_deductible boolean NOT NULL DEFAULT true,
    deductible_pct integer NOT NULL DEFAULT 100,
    currency text NOT NULL DEFAULT 'SGD',
    exchange_rate numeric(10,6) NOT NULL DEFAULT 1.000000,
    payment_method text DEFAULT 'bank_transfer',
    account_id integer,
    reference text,
    notes text,
    status text NOT NULL DEFAULT 'draft',
    journal_entry_id integer,
    created_by integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS income_attachments (
    id serial PRIMARY KEY,
    income_id integer NOT NULL,
    file_name text NOT NULL DEFAULT 'attachment',
    mime_type text NOT NULL DEFAULT 'application/octet-stream',
    file_data text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS expenses (
    id serial PRIMARY KEY,
    company_id integer NOT NULL,
    expense_date text NOT NULL,
    vendor_name text NOT NULL,
    description text NOT NULL,
    category text NOT NULL,
    account_id integer,
    amount numeric(15,2) NOT NULL,
    gst_amount numeric(15,2) NOT NULL DEFAULT 0,
    gst_claimable boolean NOT NULL DEFAULT false,
    is_deductible boolean NOT NULL DEFAULT true,
    deductible_pct integer NOT NULL DEFAULT 100,
    currency text NOT NULL DEFAULT 'SGD',
    payment_method text DEFAULT 'bank_transfer',
    receipt_data text,
    receipt_mime_type text,
    vendor_id integer,
    project_id integer,
    voucher_id integer,
    journal_entry_id integer,
    status text NOT NULL DEFAULT 'draft',
    notes text,
    created_by integer NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
];

/**
 * Columns that exist in Drizzle schemas but may be missing on older Plesk DBs
 * that only ran CREATE TABLE IF NOT EXISTS (which does not upgrade existing tables).
 *
 * All statements are non-destructive and idempotent.
 */
export const DRIZZLE_COLUMN_MIGRATIONS: string[] = [
  `ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS payment_account text`,
  `ALTER TABLE vendor_payments ADD COLUMN IF NOT EXISTS payment_account text`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS payment_account text`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS payment_account text`,

  // ── sales_orders ──────────────────────────────────────────────────────────
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS inv_id integer`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS inv_number text`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS do_id integer`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS do_number text`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS manpower_details jsonb`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS terms_and_conditions text`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS delivery_instructions text`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS customer_note text`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS authorised_signature text`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS email_sent_to text`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS discount_amount numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS tax numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS total_amount numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'SGD'`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft'`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS attachment_name text`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS attachment_name text`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS attachment_name text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS attachment_name text`,
  `ALTER TABLE purchase_quotations ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE purchase_quotations ADD COLUMN IF NOT EXISTS attachment_name text`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS attachment_name text`,

  // ── invoices ──────────────────────────────────────────────────────────────
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS so_id integer`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS so_number text`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS is_modified boolean NOT NULL DEFAULT false`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS exchange_rate numeric(10,6) NOT NULL DEFAULT 1.000000`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS gst_treatment text NOT NULL DEFAULT 'standard_rated'`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS gst_tax_code text NOT NULL DEFAULT 'SR'`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS sales_person text`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS manpower_details jsonb`,
  `ALTER TABLE purchase_quotations ADD COLUMN IF NOT EXISTS manpower_details jsonb`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS manpower_details jsonb`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS terms_and_conditions text`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS authorised_signature text`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS manpower_details jsonb`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS po_ref_no text`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS void_reason text`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS email_sent_to text`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS terms_and_conditions text`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS delivery_instructions text`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS customer_note text`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS authorised_signature text`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS discount_amount numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS customer_contact_email text`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS delivery_address text`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS delivery_date text`,

  // ── quotations ────────────────────────────────────────────────────────────
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS valid_until text`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS sales_person text`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS email_sent_to text`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS terms_and_conditions text`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS delivery_instructions text`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS customer_note text`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS authorised_signature text`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS discount_amount numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS customer_contact_email text`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS delivery_address text`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS delivery_date text`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS manpower_details jsonb`,

  // ── delivery_orders ───────────────────────────────────────────────────────
  `ALTER TABLE delivery_orders ADD COLUMN IF NOT EXISTS so_id integer`,
  `ALTER TABLE delivery_orders ADD COLUMN IF NOT EXISTS so_number text`,
  `ALTER TABLE delivery_orders ADD COLUMN IF NOT EXISTS inv_id integer`,
  `ALTER TABLE delivery_orders ADD COLUMN IF NOT EXISTS inv_number text`,
  `ALTER TABLE delivery_orders ADD COLUMN IF NOT EXISTS email_sent_to text`,
  `ALTER TABLE delivery_orders ADD COLUMN IF NOT EXISTS terms_and_conditions text`,
  `ALTER TABLE delivery_orders ADD COLUMN IF NOT EXISTS delivery_instructions text`,
  `ALTER TABLE delivery_orders ADD COLUMN IF NOT EXISTS customer_note text`,
  `ALTER TABLE delivery_orders ADD COLUMN IF NOT EXISTS authorised_signature text`,
  `ALTER TABLE delivery_orders ADD COLUMN IF NOT EXISTS payment_terms text`,

  // ── credit_notes ──────────────────────────────────────────────────────────
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS so_id integer`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS so_number text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS void_reason text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS email_sent_to text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS terms_and_conditions text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS delivery_instructions text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS customer_note text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS authorised_signature text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS discount_amount numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS tax_rate numeric(5,2) NOT NULL DEFAULT 9`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS contact_person text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS contact_email text`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS manpower_details jsonb`,

  // ── debit_notes ───────────────────────────────────────────────────────────
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS so_id integer`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS so_number text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS void_reason text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS email_sent_to text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS terms_and_conditions text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS delivery_instructions text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS customer_note text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS authorised_signature text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS discount_amount numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS tax_rate numeric(5,2) NOT NULL DEFAULT 9`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS contact_person text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS contact_email text`,

  // ── proforma_invoices ─────────────────────────────────────────────────────
  `ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS email_sent_to text`,
  `ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS terms_and_conditions text`,
  `ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS delivery_instructions text`,
  `ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS customer_note text`,
  `ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS authorised_signature text`,
  `ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS discount_amount numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS qt_ref_no text`,
  `ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS customer_contact_email text`,
  `ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS delivery_address text`,
  `ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS delivery_date text`,
  `ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS is_private boolean NOT NULL DEFAULT false`,

  // ── vendor_proforma_invoices ───────────────────────────────────────────────
  `ALTER TABLE vendor_proforma_invoices ADD COLUMN IF NOT EXISTS email_sent_to text`,
  `ALTER TABLE vendor_proforma_invoices ADD COLUMN IF NOT EXISTS terms_and_conditions text`,
  `ALTER TABLE vendor_proforma_invoices ADD COLUMN IF NOT EXISTS delivery_instructions text`,
  `ALTER TABLE vendor_proforma_invoices ADD COLUMN IF NOT EXISTS customer_note text`,
  `ALTER TABLE vendor_proforma_invoices ADD COLUMN IF NOT EXISTS authorised_signature text`,
  `ALTER TABLE vendor_proforma_invoices ADD COLUMN IF NOT EXISTS discount_amount numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE vendor_proforma_invoices ADD COLUMN IF NOT EXISTS pq_ref_no text`,
  `ALTER TABLE vendor_proforma_invoices ADD COLUMN IF NOT EXISTS vendor_contact_email text`,
  `ALTER TABLE vendor_proforma_invoices ADD COLUMN IF NOT EXISTS delivery_address text`,
  `ALTER TABLE vendor_proforma_invoices ADD COLUMN IF NOT EXISTS delivery_date text`,
  `ALTER TABLE vendor_proforma_invoices ADD COLUMN IF NOT EXISTS is_private boolean NOT NULL DEFAULT false`,
  `ALTER TABLE settings ADD COLUMN IF NOT EXISTS vpi_prefix text DEFAULT 'VPI'`,
  `ALTER TABLE settings ADD COLUMN IF NOT EXISTS dep_prefix text DEFAULT 'DEP'`,
  `ALTER TABLE settings ADD COLUMN IF NOT EXISTS dep_counter integer NOT NULL DEFAULT 0`,
  `ALTER TABLE settings ADD COLUMN IF NOT EXISTS dep_suffix text DEFAULT ''`,
  `ALTER TABLE settings ADD COLUMN IF NOT EXISTS ts_prefix text DEFAULT 'TS'`,
  `ALTER TABLE settings ADD COLUMN IF NOT EXISTS ts_counter integer NOT NULL DEFAULT 0`,
  `ALTER TABLE settings ADD COLUMN IF NOT EXISTS ts_suffix text DEFAULT ''`,
  `ALTER TABLE settings ADD COLUMN IF NOT EXISTS vpi_counter integer NOT NULL DEFAULT 0`,
  `ALTER TABLE settings ADD COLUMN IF NOT EXISTS vpi_suffix text DEFAULT ''`,
  `CREATE UNIQUE INDEX IF NOT EXISTS vendor_proforma_invoices_company_vpi_number_unique ON vendor_proforma_invoices (company_id, vpi_number)`,

  // ── vendor_invoices (ensure note/signature + common fields) ───────────────
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS customer_note text`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS delivery_instructions text`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS terms_and_conditions text`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS authorised_signature text`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS payment_terms text NOT NULL DEFAULT '30 Days Net'`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS due_date text`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS planned_payment_date text`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS reminders_enabled boolean NOT NULL DEFAULT false`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS reminder_start_after_day integer`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS reminder_emails jsonb NOT NULL DEFAULT '[]'::jsonb`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS exchange_rate numeric(10,6) NOT NULL DEFAULT 1.000000`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS gst_treatment text NOT NULL DEFAULT 'standard_rated'`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS gst_rate numeric(5,2) NOT NULL DEFAULT 9`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS gst_amount numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS gst_inclusive boolean NOT NULL DEFAULT false`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS items jsonb NOT NULL DEFAULT '[]'::jsonb`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS subtotal numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS tax numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS discount_amount numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS expense_account_id integer`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS sales_person text`,

  // ── purchase_orders ───────────────────────────────────────────────────────
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS customer_id integer`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS customer_po_ref text`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS email_sent_to text`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ack_token text`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ack_at text`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS ack_note text`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS quote_ref_no text`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS vendor_contact_email text`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS is_private boolean NOT NULL DEFAULT false`,

  // ── purchase_quotations ───────────────────────────────────────────────────
  `ALTER TABLE purchase_quotations ADD COLUMN IF NOT EXISTS converted_po_id integer`,
  `ALTER TABLE purchase_quotations ADD COLUMN IF NOT EXISTS converted_po_number text`,
  `ALTER TABLE purchase_quotations ADD COLUMN IF NOT EXISTS email_sent_to text`,
  `ALTER TABLE purchase_quotations ADD COLUMN IF NOT EXISTS discount_amount numeric(15,2) NOT NULL DEFAULT 0`,

  // ── customers ─────────────────────────────────────────────────────────────
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS quotation_terms text`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS invoice_terms text`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS ship_to_address text`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS gst_registered boolean NOT NULL DEFAULT false`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS gst_no text`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS postal_code text`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS currency text DEFAULT 'SGD'`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS credit_limit_enabled boolean NOT NULL DEFAULT false`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS credit_limit numeric(15,2)`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS per_hour_amount numeric(15,2)`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS usage_type text NOT NULL DEFAULT 'general'`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS usage_type text NOT NULL DEFAULT 'general'`,
  // Core contact columns: company databases created from a thin table (e.g. test tenants) lack
  // them, and every customer/vendor list then fails. Add-only; no-op where they exist.
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS address text`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS country text`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS contact_person text`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS contact_email text`,
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS address text`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS postal_code text`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS country text`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS contact_person text`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS contact_email text`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS currency text`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS gst_registered boolean NOT NULL DEFAULT false`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS gst_no text`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true`,

  // ── companies ─────────────────────────────────────────────────────────────
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS gst_reg_no text`,
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS gst_registered boolean NOT NULL DEFAULT false`,
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS logo_url text`,
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS domain text`,
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS slug text`,
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS database_name text`,
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS business_type text`,
  `CREATE UNIQUE INDEX IF NOT EXISTS companies_slug_unique ON companies (slug) WHERE slug IS NOT NULL`,

  // ── users (master directory + company DB copies) ──────────────────────────
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS database_name text`,
  `CREATE TABLE IF NOT EXISTS login_credentials (
    user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    password_hash text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,

  `ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS category text`,
  `ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS sub_category text`,
  `ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS brand text`,
  `ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS barcode text`,
  `ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS sales_person text`,
  `ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS item_image text`,
  `ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS purchase_price numeric(15,2) DEFAULT 0`,
  `ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS track_inventory boolean NOT NULL DEFAULT true`,
  `ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS show_in_pos boolean NOT NULL DEFAULT true`,
  `ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS is_weight_based boolean NOT NULL DEFAULT false`,
  `ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS pricing_method text DEFAULT 'fixed'`,
  `ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS tax_percent numeric(5,2) DEFAULT 9`,

  // Dated purchase-cost history (Vendor Invoice + Item Master)
  `CREATE TABLE IF NOT EXISTS stock_item_purchase_prices (
    id serial PRIMARY KEY,
    company_id integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    stock_item_id integer NOT NULL REFERENCES stock_items(id) ON DELETE CASCADE,
    purchase_price numeric(15,2) NOT NULL DEFAULT 0,
    quantity numeric(15,3) NOT NULL DEFAULT 0,
    effective_date text NOT NULL,
    source_type text NOT NULL DEFAULT 'item_master',
    source_id integer,
    source_ref text,
    notes text,
    created_by integer,
    created_at timestamptz NOT NULL DEFAULT now()
  )`,
  `ALTER TABLE stock_item_purchase_prices ADD COLUMN IF NOT EXISTS quantity numeric(15,3) NOT NULL DEFAULT 0`,
  `CREATE INDEX IF NOT EXISTS stock_item_purchase_prices_item_idx
    ON stock_item_purchase_prices (stock_item_id, effective_date DESC, id DESC)`,

  // ── income_records ────────────────────────────────────────────────────────
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS exchange_rate numeric(10,6) NOT NULL DEFAULT 1.000000`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS gst_amount numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS gst_treatment text NOT NULL DEFAULT 'standard_rated'`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS gst_claimable boolean NOT NULL DEFAULT false`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS is_deductible boolean NOT NULL DEFAULT true`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS deductible_pct integer NOT NULL DEFAULT 100`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'SGD'`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS payment_method text DEFAULT 'bank_transfer'`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS account_id integer`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS reference text`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS notes text`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft'`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS journal_entry_id integer`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()`,

  // ── expenses ──────────────────────────────────────────────────────────────
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS account_id integer`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS gst_amount numeric(15,2) NOT NULL DEFAULT 0`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS gst_treatment text NOT NULL DEFAULT 'standard_rated'`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS gst_claimable boolean NOT NULL DEFAULT false`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS is_deductible boolean NOT NULL DEFAULT true`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS deductible_pct integer NOT NULL DEFAULT 100`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS currency text NOT NULL DEFAULT 'SGD'`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS payment_method text DEFAULT 'bank_transfer'`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receipt_data text`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS receipt_mime_type text`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS vendor_id integer`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS project_id integer`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS voucher_id integer`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS journal_entry_id integer`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'draft'`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS notes text`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now()`,

  // ── soft delete (is_deleted: 0 = visible in app, 1 = hidden; row kept in DB) ──
  `ALTER TABLE customers ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE vendors ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE employees ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE employees ADD COLUMN IF NOT EXISTS profile_photo TEXT`,
  `ALTER TABLE employees ADD COLUMN IF NOT EXISTS attendance_username TEXT`,
  `ALTER TABLE employees ADD COLUMN IF NOT EXISTS attendance_password TEXT`,
  `ALTER TABLE employees ADD COLUMN IF NOT EXISTS attendance_password_hash TEXT`,
  `ALTER TABLE employees ADD COLUMN IF NOT EXISTS attendance_status TEXT DEFAULT 'active'`,
  `ALTER TABLE employees ADD COLUMN IF NOT EXISTS attendance_last_login TIMESTAMPTZ`,
  `ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE invoices ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE purchase_quotations ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE delivery_orders ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE grn ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE proforma_invoices ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE credit_notes ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE expenses ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE income_records ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE journal_entries ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE projects ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE warehouses ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE sales_persons ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE assets ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE licenses ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `ALTER TABLE email_contacts ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
];

/** Columns that MUST exist after migration or startup must fail. */
export const CRITICAL_COLUMNS: Array<{ table: string; column: string }> = [
  { table: "sales_orders", column: "terms_and_conditions" },
  { table: "sales_orders", column: "delivery_instructions" },
  { table: "sales_orders", column: "customer_note" },
  { table: "sales_orders", column: "authorised_signature" },
  { table: "invoices", column: "terms_and_conditions" },
  { table: "invoices", column: "delivery_instructions" },
  { table: "invoices", column: "customer_note" },
  { table: "invoices", column: "authorised_signature" },
  { table: "quotations", column: "terms_and_conditions" },
  { table: "quotations", column: "delivery_instructions" },
  { table: "quotations", column: "customer_note" },
  { table: "quotations", column: "authorised_signature" },
  { table: "delivery_orders", column: "terms_and_conditions" },
  { table: "delivery_orders", column: "delivery_instructions" },
  { table: "delivery_orders", column: "customer_note" },
  { table: "delivery_orders", column: "authorised_signature" },
  { table: "credit_notes", column: "terms_and_conditions" },
  { table: "credit_notes", column: "delivery_instructions" },
  { table: "credit_notes", column: "customer_note" },
  { table: "credit_notes", column: "authorised_signature" },
  { table: "debit_notes", column: "terms_and_conditions" },
  { table: "debit_notes", column: "delivery_instructions" },
  { table: "debit_notes", column: "customer_note" },
  { table: "debit_notes", column: "authorised_signature" },
  { table: "proforma_invoices", column: "terms_and_conditions" },
  { table: "proforma_invoices", column: "delivery_instructions" },
  { table: "proforma_invoices", column: "customer_note" },
  { table: "proforma_invoices", column: "authorised_signature" },
  { table: "vendor_invoices", column: "terms_and_conditions" },
  { table: "vendor_invoices", column: "delivery_instructions" },
  { table: "vendor_invoices", column: "customer_note" },
  { table: "vendor_invoices", column: "authorised_signature" },
  { table: "settings", column: "vpi_prefix" },
  { table: "settings", column: "vpi_counter" },
  { table: "settings", column: "vpi_suffix" },
  { table: "vendor_proforma_invoices", column: "vpi_number" },
  { table: "income_records", column: "exchange_rate" },
  { table: "expenses", column: "amount" },
];

/** Postgres codes that are safe to ignore (idempotent / race / table not yet created). */
function isBenignSchemaError(err: unknown): boolean {
  const code = (err as { code?: string })?.code;
  // 42701 duplicate_column, 42P07 duplicate_table, 42710 duplicate_object,
  // 42P01 undefined_table (CREATE runs in a later/earlier step on some DBs)
  return (
    code === "42701" ||
    code === "42P07" ||
    code === "42710" ||
    code === "42P01"
  );
}

/** Sales person directory, user link, and POS sales. Idempotent. */
export const SALES_POS_SCHEMA_SQL: string[] = [
  `CREATE TABLE IF NOT EXISTS sales_persons (
    id serial PRIMARY KEY,
    company_id integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    name text NOT NULL,
    employment_code text NOT NULL,
    password_hash text NOT NULL DEFAULT '',
    department text NOT NULL DEFAULT '',
    phone text NOT NULL DEFAULT '',
    country text NOT NULL DEFAULT 'Singapore',
    address text NOT NULL DEFAULT '',
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS sales_persons_company_code_idx ON sales_persons (company_id, employment_code)`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS sales_person_id integer REFERENCES sales_persons(id) ON DELETE SET NULL`,
  `CREATE TABLE IF NOT EXISTS pos_sales (
    id text PRIMARY KEY,
    company_id integer NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
    channel text NOT NULL DEFAULT 'retail',
    pos_number text NOT NULL,
    sales_person_id integer REFERENCES sales_persons(id) ON DELETE SET NULL,
    sales_person_name text,
    created_by integer REFERENCES users(id) ON DELETE SET NULL,
    payload jsonb NOT NULL DEFAULT '{}'::jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS pos_sales_company_number_idx ON pos_sales (company_id, pos_number)`,
  `CREATE INDEX IF NOT EXISTS pos_sales_company_channel_idx ON pos_sales (company_id, channel)`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE sales_orders ADD COLUMN IF NOT EXISTS attachment_name text`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE purchase_orders ADD COLUMN IF NOT EXISTS attachment_name text`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE vendor_invoices ADD COLUMN IF NOT EXISTS attachment_name text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE debit_notes ADD COLUMN IF NOT EXISTS attachment_name text`,
  `ALTER TABLE purchase_quotations ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE purchase_quotations ADD COLUMN IF NOT EXISTS attachment_name text`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS attachment_path text`,
  `ALTER TABLE quotations ADD COLUMN IF NOT EXISTS attachment_name text`,
];

export async function applySalesPosSchema(
  query: (statement: string) => Promise<unknown>,
): Promise<void> {
  for (const statement of SALES_POS_SCHEMA_SQL) {
    try {
      await query(statement);
    } catch (err) {
      if (isBenignSchemaError(err)) continue;
      logger.error({ err, statement: statement.slice(0, 120) }, "[schema-migrate] sales/POS schema failed");
      throw err;
    }
  }
}

/**
 * Retire the legacy vouchers.proof_data / proof_mime_type columns (nothing reads them; proofs now
 * live in voucher_attachments). Any old proof is first copied into voucher_attachments in the
 * same raw-base64 form the app stores, then the columns are dropped. One statement, so it is all
 * or nothing. A no-op once the columns are gone, and skipped when voucher_attachments is missing
 * (the proofs could not be kept).
 */
export const RETIRE_LEGACY_VOUCHER_PROOF_SQL = `DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'vouchers' AND column_name = 'proof_data')
     AND EXISTS (SELECT 1 FROM information_schema.tables
             WHERE table_schema = current_schema() AND table_name = 'voucher_attachments') THEN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = current_schema() AND table_name = 'vouchers' AND column_name = 'proof_mime_type') THEN
      ALTER TABLE vouchers ADD COLUMN proof_mime_type text;
    END IF;
    INSERT INTO voucher_attachments (voucher_id, file_name, mime_type, file_data)
    SELECT p.id, 'proof', p.mime, p.data
    FROM (
      SELECT v.id,
        CASE WHEN v.proof_data LIKE 'data:%;base64,%'
             THEN substring(v.proof_data FROM position('base64,' IN v.proof_data) + 7)
             ELSE v.proof_data END AS data,
        CASE WHEN v.proof_data LIKE 'data:%;base64,%'
             THEN substring(v.proof_data FROM 6 FOR position(';' IN v.proof_data) - 6)
             ELSE COALESCE(NULLIF(v.proof_mime_type, ''), 'image/jpeg') END AS mime
      FROM vouchers v
      WHERE v.proof_data IS NOT NULL AND v.proof_data <> ''
    ) p
    WHERE NOT EXISTS (SELECT 1 FROM voucher_attachments a WHERE a.voucher_id = p.id AND a.file_data = p.data);
    ALTER TABLE vouchers DROP COLUMN IF EXISTS proof_data;
    ALTER TABLE vouchers DROP COLUMN IF EXISTS proof_mime_type;
  END IF;
END $$`;

export async function retireLegacyVoucherProof(
  query: (statement: string) => Promise<unknown>,
): Promise<void> {
  try {
    await query(RETIRE_LEGACY_VOUCHER_PROOF_SQL);
  } catch (err) {
    // Never block startup: the columns simply stay until the next run.
    logger.warn({ err }, "[schema-migrate] legacy voucher proof retire skipped");
  }
}

/**
 * Idempotent document/core table create + column alignment for a company tenant pool.
 * Safe to call on every openCompanyPool — IF NOT EXISTS / ADD IF NOT EXISTS only.
 */
export async function applyDocumentTablesOnPool(
  query: (statement: string) => Promise<unknown>,
): Promise<void> {
  for (const statement of DRIZZLE_TABLE_CREATES) {
    try {
      await query(statement);
    } catch (err) {
      if (isBenignSchemaError(err)) continue;
      logger.warn(
        { err, statement: statement.slice(0, 120) },
        "[schema-migrate] tenant document table create failed",
      );
    }
  }
  for (const statement of DRIZZLE_COLUMN_MIGRATIONS) {
    try {
      await query(statement);
    } catch (err) {
      if (isBenignSchemaError(err)) continue;
      logger.warn(
        { err, statement: statement.slice(0, 120) },
        "[schema-migrate] tenant document column heal failed",
      );
    }
  }
  await applySalesPosSchema(query).catch((err) => {
    logger.warn({ err }, "[schema-migrate] tenant sales/POS heal failed");
  });
  await retireLegacyVoucherProof(query);
}

async function masterIsLeanDirectory(): Promise<boolean> {
  const { isLeanMasterDirectory } = await import("./lib/master-schema.js");
  return isLeanMasterDirectory();
}

/** Directory-only migrations for lean master (no business document tables). */
const MASTER_DIRECTORY_MIGRATIONS: string[] = [
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS gst_reg_no text`,
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS gst_registered boolean NOT NULL DEFAULT false`,
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS logo_url text`,
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS domain text`,
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS slug text`,
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS database_name text`,
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS business_type text`,
  `ALTER TABLE companies ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `CREATE UNIQUE INDEX IF NOT EXISTS companies_slug_unique ON companies (slug) WHERE slug IS NOT NULL`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS database_name text`,
  `ALTER TABLE users ADD COLUMN IF NOT EXISTS is_deleted smallint NOT NULL DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS login_credentials (
    user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    password_hash text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`,
];

export async function migrateDrizzleColumns(): Promise<void> {
  const leanMaster = await masterIsLeanDirectory();
  if (leanMaster) {
    let applied = 0;
    for (const statement of MASTER_DIRECTORY_MIGRATIONS) {
      try {
        await pool.query(statement);
        applied++;
      } catch (err) {
        if (isBenignSchemaError(err)) continue;
        logger.error({ err, statement: statement.slice(0, 120) }, "[schema-migrate] master directory migration failed");
        throw err;
      }
    }
    logger.info({ applied, mode: "lean-master" }, "[schema-migrate] master directory only — skipped business tables");
    return;
  }

  await applySalesPosSchema((statement) => pool.query(statement));

  for (const statement of DRIZZLE_TABLE_CREATES) {
    try {
      await pool.query(statement);
    } catch (err) {
      if (isBenignSchemaError(err)) continue;
      logger.error(
        { err, statement: statement.slice(0, 120) },
        "[schema-migrate] CRITICAL table create failed",
      );
      throw err;
    }
  }

  let applied = 0;
  for (const statement of DRIZZLE_COLUMN_MIGRATIONS) {
    try {
      await pool.query(statement);
      applied++;
    } catch (err) {
      if (isBenignSchemaError(err)) continue;
      logger.error(
        { err, statement: statement.slice(0, 120) },
        "[schema-migrate] CRITICAL column migration failed",
      );
      throw err;
    }
  }

  await retireLegacyVoucherProof((statement) => pool.query(statement));

  // Verify critical document columns exist (table may be missing on brand-new empty DB
  // until CREATE steps run — only verify when table exists).
  for (const { table, column } of CRITICAL_COLUMNS) {
    const tableCheck = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.tables
         WHERE table_schema = 'public' AND table_name = $1
       ) AS exists`,
      [table],
    );
    if (!tableCheck.rows[0]?.exists) continue;

    const colCheck = await pool.query<{ exists: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2
       ) AS exists`,
      [table, column],
    );
    if (!colCheck.rows[0]?.exists) {
      throw new Error(
        `Critical column missing after migration: ${table}.${column}. ` +
          `Schema is not production-ready.`,
      );
    }
  }

  logger.info(
    {
      creates: DRIZZLE_TABLE_CREATES.length,
      alters: DRIZZLE_COLUMN_MIGRATIONS.length,
      applied,
    },
    "[schema-migrate] Drizzle column alignment complete",
  );
}
