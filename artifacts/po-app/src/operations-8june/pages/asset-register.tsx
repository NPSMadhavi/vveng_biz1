import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  MoreHorizontal,
  Package,
  Download,
  ChevronDown,
  Search,
  Plus,
  Edit2,
} from "lucide-react";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import "jspdf-autotable";
import { format } from "date-fns";
import type { Asset } from "@shared/schema";
import { useAuth } from "@/contexts/auth-context";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ManagementEmptyState,
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
} from "@/operations-8june/components/layout/ManagementPageUI";
import {
  calcAssetBookValues,
  formatAssetDateShort,
  formatAssetRegisterId,
  formatSgd,
  resolveAssetRegisterStatus,
} from "@/operations-8june/lib/asset-depreciation";
import { resolveAssetImageSrc } from "@/operations-8june/lib/asset-attachments";
import { usePagination } from "@/hooks/use-pagination";
import { cn } from "@/lib/utils";

function AssetThumb({
  assetId,
  name,
  assetImage,
}: {
  assetId: number;
  name: string;
  assetImage?: string | null;
}) {
  const src = resolveAssetImageSrc(assetId, assetImage);
  if (src) {
    return (
      <img
        src={src}
        alt={name}
        className="h-9 w-9 rounded-md object-cover border border-[#E5E7EB] shrink-0"
      />
    );
  }
  return (
    <div className="h-9 w-9 rounded-md bg-[#EFF6FF] border border-[#DBEAFE] flex items-center justify-center shrink-0">
      <Package className="h-4 w-4 text-[#2563EB]" />
    </div>
  );
}

export default function AssetRegisterPage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { selectedCompany, isLoading: authLoading } = useAuth();
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<number>>(new Set());

  const { data: assets = [], isLoading } = useQuery<Asset[]>({
    queryKey: ["/api/assets"],
    enabled: !authLoading && !!selectedCompany,
  });

  const rows = useMemo(() => {
    const list = Array.isArray(assets) ? assets : [];
    const q = search.trim().toLowerCase();
    return list
      .filter((a) => {
        // Disposed assets stay on the register with status Disposed (BS reduced by disposal JE)
        if (!q) return true;
        const hay = `${a.tag} ${a.type} ${a.category} ${a.serial || ""} ${a.status || ""}`.toLowerCase();
        return hay.includes(q);
      })
      .map((a) => {
        const status = String(a.status || "").toLowerCase();
        const disposalDate =
          (a as any).disposalDate || (a as any).disposal_date || null;
        const asOf =
          (status === "disposed" || status === "retired") && disposalDate
            ? new Date(`${String(disposalDate).slice(0, 10)}T00:00:00`)
            : new Date();
        const books = calcAssetBookValues(a, Number.isNaN(asOf.getTime()) ? new Date() : asOf);
        // Disposed: keep cost / acc. dep. at disposal date; NBV is off the Balance Sheet
        if (status === "disposed" || status === "retired") {
          return { asset: a, books: { ...books, nbv: 0 } };
        }
        return { asset: a, books };
      });
  }, [assets, search]);

  const { page, setPage, totalPages, paginatedItems } = usePagination(rows, 20);

  const allChecked = paginatedItems.length > 0 && paginatedItems.every((r) => selected.has(r.asset.id));

  function toggleAll(checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const r of paginatedItems) {
        if (checked) next.add(r.asset.id);
        else next.delete(r.asset.id);
      }
      return next;
    });
  }

  const handleExport = (formatType: "excel" | "pdf") => {
    if (rows.length === 0) {
      toast({
        title: "No data to export",
        description: "There are no assets matching the current search to export.",
        variant: "destructive",
      });
      return;
    }

    try {
      if (formatType === "excel") {
        const data = rows.map(({ asset, books }) => ({
          "Asset ID": formatAssetRegisterId(asset),
          "Asset Name": asset.type || "—",
          Category: asset.category || "—",
          "Purchase Date": formatAssetDateShort(asset.purchaseDate || asset.depreciationStartDate || null),
          "Cost (SGD)": Number(books.cost || 0),
          "Acc. Dep. (SGD)": Number(books.accDep || 0),
          "NBV (SGD)": Number(books.nbv || 0),
          Status: resolveAssetRegisterStatus(asset).label,
        }));
        const worksheet = XLSX.utils.json_to_sheet(data);
        worksheet["!cols"] = [
          { wch: 15 },
          { wch: 25 },
          { wch: 18 },
          { wch: 16 },
          { wch: 16 },
          { wch: 16 },
          { wch: 16 },
          { wch: 12 },
        ];
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Asset Register");
        XLSX.writeFile(workbook, `asset-register-${format(new Date(), "yyyy-MM-dd")}.xlsx`);
        toast({
          title: "Export successful",
          description: "Asset Register has been downloaded as an Excel file.",
        });
      } else {
        const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        const dateLabel = format(new Date(), "dd MMM yyyy");

        doc.setFontSize(16);
        doc.setTextColor(37, 99, 235);
        doc.text("Asset Register", 14, 15);
        doc.setFontSize(9);
        doc.setTextColor(107, 114, 128);
        doc.text(`Generated: ${dateLabel}  |  Total Assets: ${rows.length}`, 14, 21);

        (doc as any).autoTable({
          startY: 25,
          head: [[
            "Asset ID",
            "Asset Name",
            "Category",
            "Purchase Date",
            "Cost (S$)",
            "Acc. Dep. (S$)",
            "NBV (S$)",
            "Status",
          ]],
          body: rows.map(({ asset, books }) => [
            formatAssetRegisterId(asset),
            asset.type || "—",
            asset.category || "—",
            formatAssetDateShort(asset.purchaseDate || asset.depreciationStartDate || null),
            formatSgd(books.cost),
            formatSgd(books.accDep),
            formatSgd(books.nbv),
            resolveAssetRegisterStatus(asset).label,
          ]),
          headStyles: {
            fillColor: [37, 99, 235],
            textColor: 255,
            fontStyle: "bold",
          },
          styles: { fontSize: 8, cellPadding: 2 },
          columnStyles: {
            4: { halign: "right" },
            5: { halign: "right" },
            6: { halign: "right" },
          },
        });

        doc.save(`asset-register-${format(new Date(), "yyyy-MM-dd")}.pdf`);
        toast({
          title: "Export successful",
          description: "Asset Register has been downloaded as a PDF file.",
        });
      }
    } catch {
      toast({
        title: "Export failed",
        description: "Unable to export Asset Register. Please try again.",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="animate-in fade-in duration-300">
      <ManagementPageHeader
        title="Asset Register"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="h-10 gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]"
                  disabled={rows.length === 0}
                >
                  <Download className="h-4 w-4 text-[#2563EB]" />
                  Export
                  <ChevronDown className="h-4 w-4 opacity-60" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-[var(--radix-dropdown-menu-trigger-width)] !min-w-[var(--radix-dropdown-menu-trigger-width)] p-0.5">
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
          </div>
        }
      />

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        <div className="flex flex-col gap-3 border-b border-[#E8EDF5] px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <span className="inline-flex items-center gap-2 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-sm font-semibold text-[#2563EB]">
            <Package className="h-4 w-4" />
            All Register ({rows.length})
          </span>
          <div className="relative w-full min-w-[260px] max-w-md lg:w-[380px]">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
            <Input
              placeholder="Search assets..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 w-full rounded-xl border border-[#E5E7EB] bg-white pl-10 pr-3 text-sm text-gray-700 shadow-none outline-none transition-all duration-200 focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
            />
          </div>
        </div>

        {isLoading ? (
          <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
        ) : rows.length === 0 ? (
          <ManagementEmptyState
            title={search ? "No results found" : "No assets found"}
            description={
              search
                ? "Try adjusting your search terms."
                : "Get started by creating a new asset."
            }
            action={
              !search ? (
                <Button
                  className="border-0 text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
                  style={{
                    backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                    backgroundColor: "#2B7BE8",
                    borderColor: "transparent",
                  }}
                  onClick={() => setLocation("/assets/register/new")}
                >
                  <Plus className="mr-2 h-4 w-4" /> Add Asset
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ManagementTableContainer>
            <Table className="w-full border-collapse">
              <TableHeader>
                <TableRow className="border-0 hover:bg-transparent">
                  {[
                    "",
                    "Asset ID",
                    "Image",
                    "Asset Name",
                    "Category",
                    "Purchase Date",
                    "Cost (S$)",
                    "Acc. Dep. (S$)",
                    "NBV (S$)",
                    "Status",
                    "Actions",
                  ].map((label, index, arr) => (
                    <TableHead
                      key={label || "check"}
                      className={cn(
                        "h-12 border-0 bg-[#E8F0FE] px-4 text-base font-semibold text-[#1E3A8A]",
                        index === 0 && "w-10 rounded-l-xl",
                        index === arr.length - 1 && "w-px rounded-r-xl",
                        label === "Image" && "w-14",
                        ["Purchase Date", "Cost (S$)", "Acc. Dep. (S$)", "NBV (S$)"].includes(label)
                          ? label === "Purchase Date"
                            ? "text-center"
                            : "text-right"
                          : "text-left",
                      )}
                    >
                      {index === 0 ? (
                        <Checkbox checked={allChecked} onCheckedChange={(v) => toggleAll(Boolean(v))} />
                      ) : (
                        label
                      )}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {paginatedItems.map(({ asset, books }) => (
                  <TableRow
                    key={asset.id}
                    className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]"
                  >
                    <TableCell className="px-4 py-3.5">
                      <Checkbox
                        checked={selected.has(asset.id)}
                        onCheckedChange={(v) => {
                          setSelected((prev) => {
                            const next = new Set(prev);
                            if (v) next.add(asset.id);
                            else next.delete(asset.id);
                            return next;
                          });
                        }}
                      />
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-left text-[16px] font-semibold text-[#334155]">
                      {formatAssetRegisterId(asset)}
                    </TableCell>
                    <TableCell className="px-4 py-3.5">
                      <AssetThumb
                        assetId={asset.id}
                        name={asset.type}
                        assetImage={(asset as any).assetImage ?? (asset as any).asset_image}
                      />
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-left text-[16px] text-[#334155]">
                      <span className="truncate font-medium">{asset.type}</span>
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-left text-[16px] text-[#334155]">
                      {asset.category || "—"}
                    </TableCell>
                    <TableCell className="whitespace-nowrap px-4 py-3.5 text-center text-[16px] text-[#334155]">
                      {formatAssetDateShort(
                        asset.purchaseDate || asset.depreciationStartDate || null,
                      )}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-right text-[16px] tabular-nums text-[#334155]">
                      {formatSgd(books.cost)}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-right text-[16px] tabular-nums text-[#334155]">
                      {formatSgd(books.accDep)}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-right text-[16px] font-medium tabular-nums text-[#334155]">
                      {formatSgd(books.nbv)}
                    </TableCell>
                    <TableCell className="px-4 py-3.5">
                      {(() => {
                        const resolved = resolveAssetRegisterStatus(asset);
                        const className =
                          resolved.tone === "sale"
                            ? "inline-flex rounded-full bg-[#DBEAFE] px-2.5 py-0.5 text-xs font-medium text-[#1D4ED8]"
                            : resolved.tone === "disposed"
                              ? "inline-flex rounded-full bg-[#FDE8E8] px-2.5 py-0.5 text-xs font-medium text-[#E02424]"
                              : resolved.tone === "active"
                                ? "inline-flex rounded-full bg-[#DEF7EC] px-2.5 py-0.5 text-xs font-medium text-[#057A55]"
                                : "inline-flex rounded-full bg-[#F3F4F6] px-2.5 py-0.5 text-xs font-medium text-[#6B7280]";
                        return <span className={className}>{resolved.label}</span>;
                      })()}
                    </TableCell>
                    <TableCell className="w-px whitespace-nowrap px-4 py-3.5">
                      <div className="flex items-center justify-start gap-0.5">
                        <button
                          type="button"
                          title="Edit asset"
                          onClick={() => setLocation(`/assets/register/${asset.id}/edit`)}
                          className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#2B7BE8] shadow-none hover:text-[#1D4ED8]"
                        >
                          <Edit2 className="h-4 w-4" strokeWidth={1.8} />
                        </button>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              title="More actions"
                              className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#64748B] shadow-none hover:text-[#0F172A]"
                            >
                              <MoreHorizontal className="h-4 w-4" strokeWidth={1.8} />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem
                              onClick={() => setLocation(`/assets/register/${asset.id}/edit`)}
                            >
                              Edit
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              onClick={() => setLocation(`/assets/depreciation?assetId=${asset.id}`)}
                            >
                              Depreciation Schedule
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </ManagementTableContainer>
        )}
      </ManagementTableCard>
    </div>
  );
}
