/**
 * B1 eval fixtures: scripted voice/text questions for registry read paths.
 * Pass rate is measured by the runner (not estimated from code review).
 */

export type B1Expect = {
  /** Entity key the resolver / tool should target */
  entity?: string;
  /** navigate | count | list | open | deny | ambiguous */
  action: "navigate" | "count" | "list" | "open" | "deny" | "ambiguous" | "search";
  /** Expected list path fragment when mode=manpower */
  pathIncludes?: string;
  /** Must NOT navigate to this fragment */
  pathExcludes?: string;
  repeats?: number;
};

export type B1Fixture = {
  id: string;
  utterance: string;
  expect: B1Expect;
};

export const B1_FIXTURES: B1Fixture[] = [
  // Counts (each entity repeated 3x with paraphrase)
  { id: "count-emp-1", utterance: "How many employees do we have?", expect: { action: "count", entity: "employees", repeats: 1 } },
  { id: "count-emp-2", utterance: "What's the employee count?", expect: { action: "count", entity: "employees" } },
  { id: "count-emp-3", utterance: "Number of staff in the company", expect: { action: "count", entity: "employees" } },
  { id: "count-cust-1", utterance: "How many customers?", expect: { action: "count", entity: "customers" } },
  { id: "count-cust-2", utterance: "Count our clients", expect: { action: "count", entity: "customers" } },
  { id: "count-cust-3", utterance: "How many costumers do we have?", expect: { action: "count", entity: "customers" } },
  { id: "count-vend-1", utterance: "How many vendors?", expect: { action: "count", entity: "vendors" } },
  { id: "count-vend-2", utterance: "Supplier count please", expect: { action: "count", entity: "vendors" } },
  { id: "count-vend-3", utterance: "Number of venders", expect: { action: "count", entity: "vendors" } },
  { id: "count-inv-1", utterance: "How many invoices?", expect: { action: "count", entity: "invoices" } },
  { id: "count-inv-2", utterance: "Count tax invoices", expect: { action: "count", entity: "invoices" } },
  { id: "count-inv-3", utterance: "How many overdue invoices?", expect: { action: "count", entity: "invoices" } },
  { id: "count-so-1", utterance: "How many sales orders?", expect: { action: "count", entity: "sales_orders" } },
  { id: "count-so-2", utterance: "SO count", expect: { action: "count", entity: "sales_orders" } },
  { id: "count-so-3", utterance: "Number of sale orders", expect: { action: "count", entity: "sales_orders" } },
  { id: "count-stock-1", utterance: "How many stock items?", expect: { action: "count", entity: "stock_items" } },
  { id: "count-stock-2", utterance: "Product count", expect: { action: "count", entity: "stock_items" } },
  { id: "count-stock-3", utterance: "How many items in the catalogue?", expect: { action: "count", entity: "stock_items" } },

  // Navigate (mode-aware)
  { id: "nav-inv", utterance: "Go to invoices", expect: { action: "navigate", entity: "invoices", pathIncludes: "/manpower/customers/tax-invoices", pathExcludes: "/invoices" } },
  { id: "nav-qt", utterance: "Open quotations", expect: { action: "navigate", entity: "quotations", pathIncludes: "/manpower/customers/quotations" } },
  { id: "nav-so", utterance: "Show sales orders", expect: { action: "navigate", entity: "sales_orders", pathIncludes: "/manpower/customers/sales-orders" } },
  { id: "nav-po", utterance: "Go to purchase orders", expect: { action: "navigate", entity: "purchase_orders", pathIncludes: "/manpower/suppliers/purchase-orders" } },
  { id: "nav-emp", utterance: "Open employees", expect: { action: "navigate", entity: "employees", pathIncludes: "/employees" } },
  { id: "nav-sp", utterance: "Go to sales persons", expect: { action: "navigate", entity: "sales_persons", pathIncludes: "/sales-persons" } },
  { id: "nav-ab", utterance: "Open address book", expect: { action: "navigate", entity: "address_book", pathIncludes: "/address-book" } },
  // Inventory group is shell-hidden → navigate denied even with module access
  { id: "nav-stock-hidden", utterance: "Open item master", expect: { action: "deny", entity: "stock_items" } },

  // Open record (docs use mode-aware paths; stock open also denied while inventory hidden)
  { id: "open-stock-hidden", utterance: "Open stock item 12", expect: { action: "deny", entity: "stock_items" } },
  { id: "open-so", utterance: "Open sales order 5", expect: { action: "open", entity: "sales_orders", pathIncludes: "/manpower/customers/sales-orders/5" } },

  // Typo / STT names
  { id: "typo-emp", utterance: "Find empolyee Madhavi", expect: { action: "search", entity: "employees" } },
  { id: "typo-do", utterance: "List delivary orders", expect: { action: "list", entity: "delivery_orders" } },

  // Permission denied (no module)
  { id: "deny-stock-module", utterance: "Go to stock", expect: { action: "deny", entity: "stock_items" } },

  // Ambiguous
  { id: "amb-order", utterance: "Open orders", expect: { action: "ambiguous" } },

  // Follow-ups (entity continuity — eval checks entity hint only)
  { id: "follow-1", utterance: "How many customers?", expect: { action: "count", entity: "customers" } },
  { id: "follow-2", utterance: "List them", expect: { action: "list", entity: "customers" } },
  { id: "follow-3", utterance: "Open the first one", expect: { action: "open", entity: "customers" } },
];
