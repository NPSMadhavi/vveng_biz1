import { pgTable, text, serial, timestamp, integer, decimal, jsonb, boolean, unique, smallint } from "drizzle-orm/pg-core";

export const invoicesTable = pgTable("invoices", {
  id: serial("id").primaryKey(),
  invNumber: text("inv_number").notNull(),
  companyId: integer("company_id").notNull().default(1),
  customerName: text("customer_name").notNull(),
  customerAddress: text("customer_address"),
  customerContact: text("customer_contact"),
  customerContactEmail: text("customer_contact_email"),
  deliveryAddress: text("delivery_address"),
  issueDate: text("issue_date"),
  deliveryDate: text("delivery_date"),
  paymentTerms: text("payment_terms"),
  salesPerson: text("sales_person"),
  manpowerDetails: jsonb("manpower_details"),
  notes: text("notes"),
  isPrivate: boolean("is_private").default(false).notNull(),
  items: jsonb("items").notNull().default([]),
  subtotal: decimal("subtotal", { precision: 15, scale: 2 }).notNull().default("0"),
  discountAmount: decimal("discount_amount", { precision: 15, scale: 2 }).notNull().default("0"),
  tax: decimal("tax", { precision: 15, scale: 2 }).notNull().default("0"),
  // gstTreatment: 'standard_rated' | 'zero_rated' | 'exempt' | 'out_of_scope'
  gstTreatment: text("gst_treatment").notNull().default("standard_rated"),
  // IRAS-aligned tax code from @workspace/gst-sg (SR, ZR, ES33, OS, …)
  gstTaxCode: text("gst_tax_code").notNull().default("SR"),
  totalAmount: decimal("total_amount", { precision: 15, scale: 2 }).notNull().default("0"),
  currency: text("currency").notNull().default("SGD"),
  // Exchange rate to SGD at invoice date (1.000000 for SGD invoices)
  exchangeRate: decimal("exchange_rate", { precision: 10, scale: 6 }).notNull().default("1.000000"),
  poRefNo: text("po_ref_no"),
  soId: integer("so_id"),
  soNumber: text("so_number"),
  status: text("status").notNull().default("draft"),
  /** True after a confirmed invoice is edited and saved again (not on first draft→confirmed save). */
  isModified: boolean("is_modified").default(false).notNull(),
  emailSentTo: text("email_sent_to"),
  voidReason: text("void_reason"),
  termsAndConditions: text("terms_and_conditions"),
  deliveryInstructions: text("delivery_instructions"),
  customerNote: text("customer_note"),
  authorisedSignature: text("authorised_signature"),
  createdBy: integer("created_by").notNull(),
  /** Soft delete: 0 = visible in app, 1 = hidden (row kept in DB). */
  isDeleted: smallint("is_deleted").notNull().default(0),

  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (t) => ({
  companyInvUnique: unique("invoices_company_inv_number_unique").on(t.companyId, t.invNumber),
}));

export type InvoiceRecord = typeof invoicesTable.$inferSelect;
