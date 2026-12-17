import { useLocation } from "wouter";
import {
  ManagementPageHeader,
  ManagementTableCard,
  ManagementEmptyState,
} from "@/operations-8june/components/layout/ManagementPageUI";

const MODULES: Record<string, { title: string; group: string }> = {
  "/manpower/suppliers/quotations": { title: "Quotation", group: "Vendors" },
  "/manpower/suppliers/purchase-orders": { title: "Purchase order", group: "Vendors" },
  "/manpower/suppliers/timesheets": { title: "Time Sheet Management", group: "Vendors" },
  "/manpower/suppliers/vendor-invoices": { title: "Vendor Invoice", group: "Vendors" },
  "/manpower/customers/quotations": { title: "Quotation", group: "Customer" },
  "/manpower/customers/sales-orders": { title: "Sales order", group: "Customer" },
  "/manpower/customers/timesheets": { title: "Time Sheet Management", group: "Customer" },
  "/manpower/customers/tax-invoices": { title: "Tax Invoice", group: "Customer" },
};

export default function ManpowerModulePage() {
  const [location] = useLocation();
  const path = location.split("?")[0];
  const page = MODULES[path] ?? { title: "Man power supply", group: "Man power supply" };

  return (
    <>
      <ManagementPageHeader title={page.title} description={page.group} />
      <ManagementTableCard>
        <ManagementEmptyState title="No records yet." />
      </ManagementTableCard>
    </>
  );
}
