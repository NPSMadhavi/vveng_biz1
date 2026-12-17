import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Search, Download, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  ManagementPageHeader,
  ManagementTableCard,
} from "@/operations-8june/components/layout/ManagementPageUI";
import {
  inventoryFieldClass,
  inventoryOutlineButtonClass,
  inventorySelectTriggerClass,
  inventoryThClass,
  inventoryTrClass,
} from "@/pages/inventory/inventory-page-ui";

interface AuditLog {
  id: number;
  companyId: number | null;
  userId: number | null;
  username: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  entityLabel: string | null;
  details: any;
  ipAddress: string | null;
  createdAt: string;
}

const ENTITY_LABELS: Record<string, string> = {
  purchase_order: "Purchase Order",
  purchase_quotation: "Purchase Quotation",
  quotation: "Quotation",
  sales_order: "Sales Order",
  invoice: "Invoice",
  delivery_order: "Delivery Order",
  vendor_invoice: "Vendor Invoice",
  credit_note: "Credit Note",
  debit_note: "Debit Note",
  proforma_invoice: "Proforma Invoice",
  vendor_proforma_invoice: "Vendor Proforma Invoice",
  user: "User",
  role: "Role",
  company: "Company",
  employee: "Employee",
  customer: "Customer",
  vendor: "Vendor",
  timesheet: "Timesheet",
  payroll: "Payroll",
  fixed_asset: "Fixed Asset",
  settings: "Settings",
  expense: "Expense",
  income: "Income",
  project: "Project",
  accounting: "Accounting",
  grn: "GRN",
  stock_item: "Stock Item",
};

const ACTION_COLORS: Record<string, string> = {
  create: "bg-emerald-100 text-emerald-800",
  update: "bg-blue-100 text-blue-800",
  delete: "bg-red-100 text-red-800",
  void: "bg-orange-100 text-orange-800",
  "knock-off": "bg-purple-100 text-purple-800",
  "status:confirmed": "bg-emerald-100 text-emerald-800",
  "payment:add": "bg-blue-100 text-blue-800",
  "payment:delete": "bg-red-100 text-red-800",
};

function actionBadge(action: string) {
  const cls = ACTION_COLORS[action] ?? "bg-muted text-muted-foreground";
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium ${cls}`}>
      {action}
    </span>
  );
}

const PAGE_SIZE = 12;
const EXPORT_HEADERS = ["Timestamp", "User", "Action", "Type", "Reference", "Details"];

function formatStamp(value: string) {
  return new Date(value).toLocaleString("en-SG", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
}

function detailText(details: unknown) {
  if (details == null || details === "") return "";
  if (typeof details === "string") return details;
  try {
    return JSON.stringify(details);
  } catch {
    return String(details);
  }
}

function exportCells(log: AuditLog) {
  return [
    formatStamp(log.createdAt),
    log.username || "",
    log.action || "",
    ENTITY_LABELS[log.entityType] ?? log.entityType ?? "",
    log.entityLabel || log.entityId || "",
    detailText(log.details),
  ];
}

function downloadFile(filename: string, content: string, type: string) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function toCsv(rows: string[][]) {
  return rows
    .map((row) => row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\r\n");
}

function toTxt(rows: string[][]) {
  const widths = EXPORT_HEADERS.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => String(row[index] ?? "").length)),
  );
  const line = (cells: string[]) => cells.map((cell, index) => String(cell ?? "").padEnd(widths[index])).join("  ");
  return [line(EXPORT_HEADERS), line(widths.map((width) => "-".repeat(width))), ...rows.map(line)].join("\r\n");
}

async function fetchAuditLogs(params: Record<string, string>): Promise<{ total: number; rows: AuditLog[] }> {
  const qs = new URLSearchParams(params).toString();
  const res = await fetch(`/api/audit-logs?${qs}`, { credentials: "include" });
  if (!res.ok) throw new Error("Failed to load audit logs");
  return res.json();
}

export default function AuditLogPage() {
  const [search, setSearch] = useState("");
  const [actionFilter, setActionFilter] = useState("all");
  const [entityFilter, setEntityFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [exporting, setExporting] = useState<"csv" | "txt" | null>(null);

  const params: Record<string, string> = {
    limit: String(PAGE_SIZE),
    offset: String(page * PAGE_SIZE),
  };
  if (search) params.search = search;
  if (actionFilter !== "all") params.action = actionFilter;
  if (entityFilter !== "all") params.entityType = entityFilter;

  const { data, isLoading } = useQuery({
    queryKey: ["audit-logs", params],
    queryFn: () => fetchAuditLogs(params),
    staleTime: 30_000,
  });

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const handleSearch = (v: string) => { setSearch(v); setPage(0); };
  const handleAction = (v: string) => { setActionFilter(v); setPage(0); };
  const handleEntity = (v: string) => { setEntityFilter(v); setPage(0); };

  const exportLogs = async (format: "csv" | "txt") => {
    setExporting(format);
    try {
      const exportParams: Record<string, string> = { limit: "10000", offset: "0" };
      if (search) exportParams.search = search;
      if (actionFilter !== "all") exportParams.action = actionFilter;
      if (entityFilter !== "all") exportParams.entityType = entityFilter;
      const result = await fetchAuditLogs(exportParams);
      const cells = result.rows.map(exportCells);
      const stamp = new Date().toISOString().slice(0, 10);
      if (format === "csv") {
        downloadFile(`audit-log-${stamp}.csv`, `\uFEFF${toCsv([EXPORT_HEADERS, ...cells])}`, "text/csv;charset=utf-8");
      } else {
        downloadFile(`audit-log-${stamp}.txt`, toTxt(cells), "text/plain;charset=utf-8");
      }
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 w-full pb-8">
      <ManagementPageHeader
        title="Audit Log"
        action={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className={cn("gap-2", inventoryOutlineButtonClass)} disabled={exporting !== null}>
                <Download className="h-4 w-4" />
                {exporting ? "Exporting…" : "Export"}
                <ChevronDown className="h-4 w-4 opacity-60" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={exporting !== null} onSelect={() => exportLogs("csv")}>
                CSV
              </DropdownMenuItem>
              <DropdownMenuItem disabled={exporting !== null} onSelect={() => exportLogs("txt")}>
                TXT
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      <div className="mb-4 rounded-xl border border-[#E8EDF5] bg-white p-4 shadow-sm">
        <div className="flex flex-wrap gap-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
            <Input
              placeholder="Search by user, document, action…"
              value={search}
              onChange={(e) => handleSearch(e.target.value)}
              className={cn("pl-10", inventoryFieldClass)}
            />
          </div>
          <Select value={entityFilter} onValueChange={handleEntity}>
            <SelectTrigger className={cn("w-44", inventorySelectTriggerClass)}>
              <SelectValue placeholder="All document types" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All types</SelectItem>
              {Object.entries(ENTITY_LABELS).map(([k, v]) => (
                <SelectItem key={k} value={k}>{v}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={actionFilter} onValueChange={handleAction}>
            <SelectTrigger className={cn("w-40", inventorySelectTriggerClass)}>
              <SelectValue placeholder="All actions" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All actions</SelectItem>
              <SelectItem value="create">Create</SelectItem>
              <SelectItem value="update">Update</SelectItem>
              <SelectItem value="delete">Delete</SelectItem>
              <SelectItem value="status:confirmed">Confirmed</SelectItem>
              <SelectItem value="void">Void</SelectItem>
              <SelectItem value="knock-off">Knock-off</SelectItem>
              <SelectItem value="payment:add">Payment Add</SelectItem>
              <SelectItem value="payment:delete">Payment Delete</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <ManagementTableCard
        pagination={
          totalPages > 1
            ? { page: page + 1, totalPages, onPageChange: (p) => setPage(p - 1) }
            : undefined
        }
      >
        <div className="border-b border-[#E8EDF5] px-5 py-3">
          <p className="text-sm font-semibold text-[#0F172A]">
            {isLoading ? "Loading…" : `${total.toLocaleString()} event${total !== 1 ? "s" : ""}`}
          </p>
        </div>
        {isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
          </div>
        ) : rows.length === 0 ? (
          <div className="px-5 py-12 text-center text-[#6B7280]">
            <p>No audit events found.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-0">
                  <th className={cn(inventoryThClass, "rounded-l-xl")}>Timestamp</th>
                  <th className={inventoryThClass}>User</th>
                  <th className={inventoryThClass}>Action</th>
                  <th className={inventoryThClass}>Type</th>
                  <th className={inventoryThClass}>Reference</th>
                  <th className={cn(inventoryThClass, "rounded-r-xl")}>Details</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((log) => (
                  <tr key={log.id} className={inventoryTrClass}>
                    <td className="whitespace-nowrap px-4 py-3.5 text-xs text-[#64748B]">
                      {formatStamp(log.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 font-medium text-[#111827]">
                      {log.username ?? <span className="text-[#94A3B8]">—</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5">
                      {actionBadge(log.action)}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-[#64748B]">
                      {ENTITY_LABELS[log.entityType] ?? log.entityType}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 font-mono text-xs font-medium text-[#111827]">
                      {log.entityLabel ?? log.entityId ?? "—"}
                    </td>
                    <td className="max-w-[200px] truncate px-4 py-3.5 text-xs text-[#64748B]">
                      {log.details ? JSON.stringify(log.details) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ManagementTableCard>
    </div>
  );
}
