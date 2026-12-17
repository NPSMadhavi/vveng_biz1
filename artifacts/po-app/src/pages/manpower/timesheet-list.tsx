import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { Eye, FileBarChart, Pencil, Plus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { useAuth } from "@/contexts/auth-context";
import { cn } from "@/lib/utils";
import { usePagination } from "@/hooks/use-pagination";
import {
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
  ManagementEmptyState,
} from "@/operations-8june/components/layout/ManagementPageUI";
import { formatDisplayDate, type DeploymentSide } from "./deployment-store";
import { loadTimesheets, type Timesheet } from "./timesheet-store";

const createButtonStyle = {
  backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
  backgroundColor: "#2B7BE8",
  borderColor: "transparent",
} as const;

const outlineButtonClass =
  "h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]";

function statusBadge(status: Timesheet["status"]) {
  if (status === "approved") return <Badge className="bg-emerald-600 hover:bg-emerald-700">Confirmed</Badge>;
  if (status === "rejected") return <Badge variant="destructive">Rejected</Badge>;
  if (status === "submitted") return <Badge className="bg-orange-100 text-orange-700 hover:bg-orange-100">Pending</Badge>;
  return <Badge variant="secondary">Draft</Badge>;
}

export function CustomerTimesheetList() {
  return <TimesheetList side="customer" />;
}

export function SupplierTimesheetList() {
  return <TimesheetList side="supplier" />;
}

export default function TimesheetList({ side }: { side: DeploymentSide }) {
  const [, setLocation] = useLocation();
  const { selectedCompany } = useAuth();
  const [rows] = useState(() => loadTimesheets());
  const companyId = selectedCompany?.id ?? null;
  const partyLabel = side === "customer" ? "Customer" : "Vendor";
  const base = side === "customer" ? "/manpower/customers/timesheets" : "/manpower/suppliers/timesheets";
  const visible = useMemo(
    () => rows.filter((row) => row.side === side && row.companyId === companyId),
    [rows, side, companyId],
  );
  const { page, setPage, totalPages, paginatedItems } = usePagination(visible);

  const headers = [
    "Timesheet No.",
    "Work Date",
    "PO Reference No.",
    side === "customer" ? "Employee" : "Worker",
    partyLabel,
    "Status",
    "Actions",
  ];

  return (
    <>
      <ManagementPageHeader
        title="Time Sheet Management"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`${base}/report`}>
              <Button variant="outline" className={outlineButtonClass}>
                <FileBarChart className="h-4 w-4 text-[#2563EB]" /> Report
              </Button>
            </Link>
            <Link href={`${base}/new`}>
              <Button
                className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
                style={createButtonStyle}
              >
                <Plus className="mr-2 h-4 w-4" /> New Timesheet
              </Button>
            </Link>
          </div>
        }
      />

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        {visible.length === 0 ? (
          <ManagementEmptyState title="No timesheets yet." />
        ) : (
          <ManagementTableContainer>
            <Table className="w-full border-collapse">
              <TableHeader>
                <TableRow className="border-0 hover:bg-transparent">
                  {headers.map((label, index, arr) => (
                    <TableHead
                      key={label}
                      className={cn(
                        "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
                        index === 0 && "rounded-l-xl",
                        index === arr.length - 1 && "rounded-r-xl w-28",
                      )}
                    >
                      {label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedItems.map((row) => (
                  <TableRow
                    key={row.id}
                    className="cursor-pointer border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]"
                    onClick={() => setLocation(`${base}/${row.id}`)}
                  >
                    <TableCell className="px-4 py-3.5 text-base font-semibold text-[#111827]">{row.timesheetNo}</TableCell>
                    <TableCell className="px-4 py-3.5 text-base text-[#475569]">{formatDisplayDate(row.workDate)}</TableCell>
                    <TableCell className="px-4 py-3.5 text-base text-[#475569]">{row.poReference || row.deploymentNo || "—"}</TableCell>
                    <TableCell className="px-4 py-3.5 text-base text-[#475569]">
                      {(row.entries && row.entries.length > 1)
                        ? `${row.entries.length} ${side === "customer" ? "employees" : "workers"}`
                        : (row.employeeLabel || row.entries?.[0]?.employeeLabel || "—")}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-base text-[#475569]">{row.partyName || "—"}</TableCell>
                    <TableCell className="px-4 py-3.5">{statusBadge(row.status)}</TableCell>
                    <TableCell className="w-28 whitespace-nowrap px-4 py-3.5" onClick={(event) => event.stopPropagation()}>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          title="View"
                          aria-label="View timesheet"
                          onClick={() => setLocation(`${base}/${row.id}`)}
                          className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#2B7BE8] shadow-none hover:text-[#1D4ED8]"
                        >
                          <Eye className="h-4 w-4" strokeWidth={1.8} />
                        </button>
                        <button
                          type="button"
                          title="Edit"
                          aria-label="Edit timesheet"
                          onClick={() => setLocation(`${base}/${row.id}/edit`)}
                          className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#2B7BE8] shadow-none hover:text-[#1D4ED8]"
                        >
                          <Pencil className="h-4 w-4" strokeWidth={1.8} />
                        </button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ManagementTableContainer>
        )}
      </ManagementTableCard>
    </>
  );
}
