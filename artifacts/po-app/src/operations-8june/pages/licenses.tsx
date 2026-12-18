import { useState, useMemo, useEffect } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
  ManagementEmptyState,
} from "@/operations-8june/components/layout/ManagementPageUI";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Download, Edit2, Eye, Plus, ChevronDown, Search, FileKey2 } from "lucide-react";
import { License } from "@shared/schema";
import { format, isAfter, isBefore, addDays } from "date-fns";
import LicenseViewDialog from "@/operations-8june/components/forms/LicenseViewDialog";
import { useToast } from "@/hooks/use-toast";
import { usePagination } from "@/hooks/use-pagination";
import { cn } from "@/lib/utils";
import {
  exportLicensesToExcel,
  exportLicensesToPdf,
} from "@/operations-8june/lib/license-export";

type FilterTabId = "all" | "expiring" | "expired";

export default function LicensesPage() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [isViewModalOpen, setIsViewModalOpen] = useState(false);
  const [selectedLicense, setSelectedLicense] = useState<License | null>(null);
  const [activeTab, setActiveTab] = useState<FilterTabId>("all");
  const [searchTerm, setSearchTerm] = useState("");

  const { data: licenses = [], isLoading } = useQuery<License[]>({
    queryKey: ["/api/licenses"],
  });

  const tabCounts = useMemo(() => {
    const now = new Date();
    const soon = addDays(now, 90);
    let expiring = 0;
    let expired = 0;
    for (const license of licenses) {
      if (!license.expiryDate) continue;
      const expiry = new Date(license.expiryDate);
      if (isBefore(expiry, now)) expired += 1;
      else if (isBefore(expiry, soon)) expiring += 1;
    }
    return { all: licenses.length, expiring, expired };
  }, [licenses]);

  const matchesTab = (license: License) => {
    if (activeTab === "all") return true;
    if (!license.expiryDate) return false;
    const expiryDate = new Date(license.expiryDate);
    const now = new Date();
    if (activeTab === "expiring") {
      return isAfter(expiryDate, now) && isBefore(expiryDate, addDays(now, 90));
    }
    if (activeTab === "expired") {
      return isBefore(expiryDate, now);
    }
    return true;
  };

  const filteredLicenses = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return licenses.filter((license) => {
      if (!matchesTab(license)) return false;
      if (!q) return true;
      return [
        license.name,
        license.type,
        license.assetId,
        license.seats,
        license.vendorId,
      ].some((value) => String(value ?? "").toLowerCase().includes(q));
    });
  }, [licenses, activeTab, searchTerm]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(filteredLicenses);

  useEffect(() => {
    setPage(1);
  }, [activeTab, searchTerm, setPage]);

  const handleExport = (formatType: "excel" | "pdf") => {
    if (filteredLicenses.length === 0) {
      toast({
        title: "No data to export",
        description: "There are no licenses matching the current filter to export.",
        variant: "destructive",
      });
      return;
    }

    try {
      if (formatType === "excel") {
        exportLicensesToExcel(filteredLicenses, activeTab);
        toast({
          title: "Export successful",
          description: "License data has been downloaded as an Excel file.",
        });
      } else {
        exportLicensesToPdf(filteredLicenses, activeTab);
        toast({
          title: "Export successful",
          description: "License data has been downloaded as a PDF file.",
        });
      }
    } catch {
      toast({
        title: "Export failed",
        description: "Unable to download the report. Please try again.",
        variant: "destructive",
      });
    }
  };

  const getLicenseStatusPill = (license: License) => {
    if (!license.expiryDate) {
      return (
        <span className="inline-flex rounded-full bg-[#F1F5F9] px-2.5 py-0.5 text-xs font-medium text-[#64748B]">
          —
        </span>
      );
    }
    const expiryDate = new Date(license.expiryDate);
    const now = new Date();
    if (isBefore(expiryDate, now)) {
      return (
        <span className="inline-flex rounded-full bg-[#FDE8E8] px-2.5 py-0.5 text-xs font-medium text-[#E02424]">
          Expired
        </span>
      );
    }
    if (isBefore(expiryDate, addDays(now, 90))) {
      return (
        <span className="inline-flex rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-medium text-[#B45309]">
          Expiring Soon
        </span>
      );
    }
    return (
      <span className="inline-flex rounded-full bg-[#DEF7EC] px-2.5 py-0.5 text-xs font-medium text-[#057A55]">
        Valid
      </span>
    );
  };

  const createButtonStyle = {
    backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
    backgroundColor: "#2B7BE8",
    borderColor: "transparent",
  } as const;

  return (
    <>
      <ManagementPageHeader
        title="Licenses"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]"
                  disabled={filteredLicenses.length === 0}
                >
                  <Download className="h-4 w-4 text-[#2563EB]" />
                  Export
                  <ChevronDown className="h-4 w-4 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="w-[var(--radix-dropdown-menu-trigger-width)] !min-w-[var(--radix-dropdown-menu-trigger-width)] p-0.5"
              >
                <DropdownMenuItem
                  onClick={() => handleExport("excel")}
                  className="cursor-pointer px-2.5 py-1 text-sm"
                >
                  Excel
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={() => handleExport("pdf")}
                  className="cursor-pointer px-2.5 py-1 text-sm"
                >
                  PDF
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
              style={createButtonStyle}
              onClick={() => setLocation("/licenses/new")}
            >
              <Plus className="mr-2 h-4 w-4" /> Create License
            </Button>
          </div>
        }
      />

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        <div className="flex flex-col gap-3 border-b border-[#E8EDF5] px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab("all")}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
                activeTab === "all"
                  ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
                  : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]",
              )}
            >
              <FileKey2 className="h-4 w-4" />
              All Licenses ({tabCounts.all})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("expiring")}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
                activeTab === "expiring"
                  ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
                  : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]",
              )}
            >
              <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
              Expiring ({tabCounts.expiring})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("expired")}
              className={cn(
                "inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-sm font-semibold transition-colors",
                activeTab === "expired"
                  ? "border-[#BFDBFE] bg-[#EFF6FF] text-[#2563EB]"
                  : "border-[#E2E8F0] bg-white text-[#64748B] hover:bg-[#F8FAFC]",
              )}
            >
              <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
              Expired ({tabCounts.expired})
            </button>
          </div>
          <div className="relative w-full min-w-[260px] max-w-md lg:w-[380px]">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              placeholder="Search licenses..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="h-10 w-full rounded-xl border border-[#E5E7EB] bg-white pl-10 pr-3 text-sm text-gray-700 shadow-none outline-none transition-all duration-200 focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
            />
          </div>
        </div>

        {isLoading ? (
          <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
        ) : licenses.length > 0 && filteredLicenses.length > 0 ? (
          <ManagementTableContainer>
            <Table className="w-full border-collapse">
              <TableHeader>
                <TableRow className="border-0 hover:bg-transparent">
                  {[
                    "Name",
                    "Type",
                    "Purchase Date",
                    "Expiry Date",
                    "Status",
                    "Asset",
                    "Seats",
                    "Actions",
                  ].map((label, index, arr) => (
                    <TableHead
                      key={label}
                      className={cn(
                        "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
                        index === 0 && "rounded-l-xl",
                        index === arr.length - 1 && "rounded-r-xl w-px",
                      )}
                    >
                      {label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedItems.map((license) => (
                  <TableRow
                    key={license.id}
                    className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]"
                  >
                    <TableCell className="px-4 py-3.5 text-left text-base font-semibold text-[#111827]">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedLicense(license);
                          setIsViewModalOpen(true);
                        }}
                        className="text-left transition-colors hover:text-[#2563EB] hover:underline"
                      >
                        {license.name}
                      </button>
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-left text-base capitalize text-[#475569]">
                      {license.type || "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-3.5 text-left text-base text-[#475569]">
                      {license.purchaseDate
                        ? format(new Date(license.purchaseDate), "dd MMM yyyy")
                        : "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-3.5 text-left text-base text-[#475569]">
                      {license.expiryDate
                        ? format(new Date(license.expiryDate), "dd MMM yyyy")
                        : "Never"}
                    </TableCell>
                    <TableCell className="px-4 py-3.5">{getLicenseStatusPill(license)}</TableCell>
                    <TableCell className="px-4 py-3.5 text-left text-base text-[#475569]">
                      {license.assetId ? `#${license.assetId}` : "—"}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-left text-base text-[#475569]">
                      {license.seats || "—"}
                    </TableCell>
                    <TableCell className="w-px whitespace-nowrap px-4 py-3.5">
                      <div className="flex items-center justify-start gap-0.5">
                        <button
                          type="button"
                          title="View license"
                          onClick={() => {
                            setSelectedLicense(license);
                            setIsViewModalOpen(true);
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#64748B] shadow-none hover:text-[#0F172A]"
                        >
                          <Eye className="h-4 w-4" strokeWidth={1.8} />
                        </button>
                        <button
                          type="button"
                          title="Edit license"
                          onClick={() => setLocation(`/licenses/${license.id}/edit`)}
                          className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#2B7BE8] shadow-none hover:text-[#1D4ED8]"
                        >
                          <Edit2 className="h-4 w-4" strokeWidth={1.8} />
                        </button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ManagementTableContainer>
        ) : (
          <ManagementEmptyState
            title={
              searchTerm || activeTab !== "all"
                ? "No results found"
                : "No licenses found"
            }
            description={
              searchTerm || activeTab !== "all"
                ? "Try adjusting your search or filter."
                : "Get started by creating a new license."
            }
            action={
              !searchTerm && activeTab === "all" ? (
                <Button
                  className="border-0 text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
                  style={createButtonStyle}
                  onClick={() => setLocation("/licenses/new")}
                >
                  <Plus className="mr-2 h-4 w-4" /> Add License
                </Button>
              ) : undefined
            }
          />
        )}
      </ManagementTableCard>

      <LicenseViewDialog
        open={isViewModalOpen}
        onClose={() => setIsViewModalOpen(false)}
        license={selectedLicense}
      />
    </>
  );
}
