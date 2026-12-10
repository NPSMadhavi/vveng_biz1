/** Where Veda should take the user after answering: a page, or a specific record on that page. */
export type ShowTarget = { path: string; label: string; entity?: string; id?: number; name?: string };

const ENTITY_PAGES: Record<string, [string, string]> = {
  employees: ["/employees", "Employees"],
  customers: ["/customers", "Customers"],
  vendors: ["/vendors", "Vendors"],
  invoices: ["/invoices", "Invoices"],
  quotations: ["/quotations", "Quotations"],
  sales_orders: ["/sales-orders", "Sales Orders"],
  purchase_orders: ["/purchase-orders", "Purchase Orders"],
  delivery_orders: ["/delivery-orders", "Delivery Orders"],
  projects: ["/projects/organizations-sites", "Projects"],
  assets: ["/assets", "Fixed Assets"],
  licenses: ["/licenses", "Licenses"],
  stock_items: ["/stock", "Stock"],
  payroll_records: ["/payroll", "Payroll"],
};

const RECORD_ENTITIES = new Set(["employees", "customers", "vendors"]);

export function entityPage(entity: string): ShowTarget | null {
  const page = ENTITY_PAGES[entity];
  return page ? { path: page[0], label: page[1] } : null;
}

/**
 * Target for one executed tool. "moved" means the tool already changed the screen itself,
 * so nothing more should be shown this turn.
 *
 * Financial metrics (queryMetric, getFinancialStats) and list/count tools never trigger
 * automatic page navigation; navigation is controlled strictly by explicit model tool calls.
 */
export function showForTool(name: string, _args: any, result: any): ShowTarget | "moved" | null {
  if (!result || result.error || result.denied) return null;
  if (result._navigate || result._openRecord || result._openForm || result._openDirectoryForm
      || result._goBack || result._triggerEmail || result._closePanel) return "moved";
  if (name === "getRecord" || name === "searchRecords" || name === "searchEmployees") {
    const entity = String(result.entity || (name === "searchEmployees" ? "employees" : ""));
    const matches = Array.isArray(result.matches) ? result.matches : [];
    const match = matches.length === 1 ? matches[0] : null;
    const matchEntity = String(match?.entity || entity);
    const page = entityPage(matchEntity);
    if (match && page && RECORD_ENTITIES.has(matchEntity) && Number.isInteger(Number(match.id))) {
      return { ...page, entity: matchEntity, id: Number(match.id), name: String(match.name || ""), label: String(match.name || page.label) };
    }
    return null;
  }
  return null;
}
