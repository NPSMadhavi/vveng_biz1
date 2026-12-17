import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { Eye, Pencil, Plus } from "lucide-react";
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
import {
  formatDisplayDate,
  loadDeployments,
  type DeploymentSide,
} from "./deployment-store";

const createButtonStyle = {
  backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
  backgroundColor: "#2B7BE8",
  borderColor: "transparent",
} as const;

export function CustomerDeploymentList() {
  return <EmployeeDeploymentList side="customer" />;
}

export function SupplierDeploymentList() {
  return <EmployeeDeploymentList side="supplier" />;
}

export default function EmployeeDeploymentList({ side }: { side: DeploymentSide }) {
  const [, setLocation] = useLocation();
  const { selectedCompany } = useAuth();
  const [rows] = useState(() => loadDeployments());
  const companyId = selectedCompany?.id ?? null;
  const partyLabel = side === "customer" ? "Customer" : "Vendor";
  const base = side === "customer"
    ? "/manpower/customers/employee-deployment"
    : "/manpower/suppliers/employee-deployment";

  const visible = useMemo(
    () => rows.filter((row) => row.side === side && row.companyId === companyId),
    [rows, side, companyId],
  );
  const { page, setPage, totalPages, paginatedItems } = usePagination(visible);

  const headers = [
    "Deployment No.",
    "Date",
    partyLabel,
    "Employee",
    "Site",
    "Period",
    "Shift",
    "Actions",
  ];

  return (
    <>
      <ManagementPageHeader
        title="Employee Deployment"
        action={
          <Link href={`${base}/new`}>
            <Button
              className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
              style={createButtonStyle}
            >
              <Plus className="mr-2 h-4 w-4" /> Create Employee Deployment
            </Button>
          </Link>
        }
      />

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        {visible.length === 0 ? (
          <ManagementEmptyState
            title="No deployments yet"
            description="Create Employee Deployment to add one."
            action={
              <Link href={`${base}/new`}>
                <Button
                  className="border-0 text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
                  style={createButtonStyle}
                >
                  <Plus className="mr-2 h-4 w-4" /> Create Employee Deployment
                </Button>
              </Link>
            }
          />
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
                    <TableCell className="px-4 py-3.5 text-base font-semibold text-[#111827]">{row.deploymentNo}</TableCell>
                    <TableCell className="px-4 py-3.5 text-base text-[#475569]">{formatDisplayDate(row.deploymentDate)}</TableCell>
                    <TableCell className="px-4 py-3.5 text-base text-[#475569]">{row.partyName}</TableCell>
                    <TableCell className="px-4 py-3.5 text-base text-[#475569]">{row.employeeLabel}</TableCell>
                    <TableCell className="px-4 py-3.5 text-base text-[#475569]">{row.workLocation || "—"}</TableCell>
                    <TableCell className="px-4 py-3.5 text-base text-[#475569]">
                      {formatDisplayDate(row.startDate)} – {formatDisplayDate(row.endDate)}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-base text-[#475569]">{row.workShift}</TableCell>
                    <TableCell className="w-28 whitespace-nowrap px-4 py-3.5" onClick={(event) => event.stopPropagation()}>
                      <div className="flex items-center gap-0.5">
                        <button
                          type="button"
                          title="View"
                          aria-label="View deployment"
                          onClick={() => setLocation(`${base}/${row.id}`)}
                          className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#2B7BE8] shadow-none hover:text-[#1D4ED8]"
                        >
                          <Eye className="h-4 w-4" strokeWidth={1.8} />
                        </button>
                        <button
                          type="button"
                          title="Edit"
                          aria-label="Edit deployment"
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
