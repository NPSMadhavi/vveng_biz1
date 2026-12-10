import { useState, useMemo } from "react";
import { useLocation } from "wouter";
import {
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
  ManagementEmptyState,
  ManagementSearchBar,
} from "@/operations-8june/components/layout/ManagementPageUI";
import { 
  Table, 
  TableBody, 
  TableCell, 
  TableHead, 
  TableHeader, 
  TableRow 
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { useQuery } from "@tanstack/react-query";
import { Asset } from "@shared/schema";
import { useAuth } from "@/contexts/auth-context";
import { useToast } from "@/hooks/use-toast";
import { useAiAgentActions } from "@/hooks/useAiAgentActions";
import AssetViewDialog from "@/operations-8june/components/forms/AssetViewDialog";
import {
  Plus,
  CreditCard,
  Edit2,
  Eye,
  UserPlus,
  ChevronDown,
  Package,
  Download,
} from "lucide-react";
import * as XLSX from "xlsx";
import { jsPDF } from "jspdf";
import "jspdf-autotable";
import { format } from "date-fns";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import AssignAssetModal from "@/operations-8june/components/modals/AssignAssetModal";
import { AssetPaymentRecordDialog } from "@/operations-8june/components/forms/AssetPaymentRecordDialog";
import { resolveAssetImageSrc } from "@/operations-8june/lib/asset-attachments";
import { usePagination } from "@/hooks/use-pagination";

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

function formatAssetDate(value?: string | Date | null): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-SG");
}

function formatAssetCurrency(value?: string | number | null): string {
  const amount = typeof value === "string" ? parseFloat(value) : Number(value);
  if (!Number.isFinite(amount)) return "—";
  return new Intl.NumberFormat("en-SG", {
    style: "currency",
    currency: "SGD",
    minimumFractionDigits: 2,
  }).format(amount);
}

function calcAssetDepreciation(asset: Asset) {
  const purchaseValue = parseFloat(String(asset.cost ?? "")) || 0;
  if (purchaseValue <= 0) {
    return { purchaseValue: 0, depreciationValue: 0, writtenDownValue: 0 };
  }

  const usefulLifeYears = Number(asset.usefulLifeYears) || 0;
  const startRaw = asset.depreciationStartDate || asset.purchaseDate;
  if (!usefulLifeYears || !startRaw) {
    return { purchaseValue, depreciationValue: 0, writtenDownValue: purchaseValue };
  }

  const startDate = new Date(startRaw);
  if (Number.isNaN(startDate.getTime())) {
    return { purchaseValue, depreciationValue: 0, writtenDownValue: purchaseValue };
  }

  const today = new Date();
  const monthsElapsed = Math.max(
    0,
    (today.getFullYear() - startDate.getFullYear()) * 12 +
      (today.getMonth() - startDate.getMonth())
  );
  const maxMonths = usefulLifeYears * 12;
  const appliedMonths = Math.min(monthsElapsed, maxMonths);
  const monthlyDepreciation = purchaseValue / maxMonths;
  const depreciationValue = Math.round(monthlyDepreciation * appliedMonths * 100) / 100;
  const writtenDownValue = Math.max(0, Math.round((purchaseValue - depreciationValue) * 100) / 100);

  return { purchaseValue, depreciationValue, writtenDownValue };
}

export default function AssetsPage() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const { selectedCompany, isLoading: authLoading } = useAuth();
  const [searchTerm, setSearchTerm] = useState("");
  const [paymentRecordOpen, setPaymentRecordOpen] = useState(false);
  const [isAssignDialogOpen, setIsAssignDialogOpen] = useState(false);
  const [isViewDialogOpen, setIsViewDialogOpen] = useState(false);
  const [selectedAssetId, setSelectedAssetId] = useState<number | null>(null);
  const [viewingAsset, setViewingAsset] = useState<Asset | null>(null);
  const [selectedLocation, setSelectedLocation] = useState<string | "all">("all");
  const [locationReportSelected, setLocationReportSelected] = useState(false);
  
  const { data: assets = [], isLoading, isError, error } = useQuery<Asset[]>({
    queryKey: ["/api/assets"],
    enabled: !authLoading && !!selectedCompany,
    staleTime: 0,
  });
  
  const handleViewAsset = (asset: Asset) => {
    setViewingAsset(asset);
    setIsViewDialogOpen(true);
  };

  const handleEditAsset = (asset: Asset) => {
    setLocation(`/assets/${asset.id}/edit`);
  };
  
  const handleAssignAsset = (id: number) => {
    setSelectedAssetId(id);
    setIsAssignDialogOpen(true);
  };

  useAiAgentActions({
    viewAsset: (id) => {
      if (isLoading) return false;
      const target = assets.find((a) => a.id === id);
      if (!target) return false;
      handleViewAsset(target);
      return true;
    },
    editAsset: (id) => {
      setLocation(`/assets/${id}/edit`);
      return true;
    },
  });

  const assetList = Array.isArray(assets) ? assets : [];

  // Default predefined locations
  const defaultLocations = [
    "Headquarters", "Branch Office", "Remote", "Warehouse", "IT Room", 
    "Conference Room", "Reception"
  ];

  // Load custom locations from localStorage
  let customLocations: string[] = [];
  try {
    const stored = localStorage.getItem("asset-custom-options-location");
    if (stored) {
      const parsed = JSON.parse(stored);
      if (Array.isArray(parsed)) {
        customLocations = parsed.filter((item): item is string => typeof item === "string");
      }
    }
  } catch (e) {
    console.error("Failed to load custom locations", e);
  }

  // Extract unique locations from asset list
  const assetLocations = assetList
    .map((asset) => asset.location?.trim())
    .filter(Boolean) as string[];

  // Combine and deduplicate case-insensitively, keeping the best casing
  const allLocationsMap = new Map<string, string>();
  defaultLocations.forEach(loc => allLocationsMap.set(loc.toLowerCase(), loc));
  customLocations.forEach(loc => allLocationsMap.set(loc.toLowerCase(), loc));
  assetLocations.forEach(loc => {
    const key = loc.toLowerCase();
    if (!allLocationsMap.has(key)) {
      allLocationsMap.set(key, loc);
    }
  });

  const locations = Array.from(allLocationsMap.values());

  const handlePrintLocationReport = (location: string | "all") => {
    const reportAssets = location === "all" 
      ? assetList 
      : assetList.filter(a => String(a.location || "").trim().toLowerCase() === location.trim().toLowerCase());

    if (reportAssets.length === 0) {
      toast({
        title: "No assets found",
        description: `There are no assets in ${location === "all" ? "any location" : location}.`,
        variant: "destructive",
      });
      return;
    }

    // Create iframe for printing
    const iframe = document.createElement("iframe");
    iframe.style.position = "absolute";
    iframe.style.width = "0px";
    iframe.style.height = "0px";
    iframe.style.border = "none";
    document.body.appendChild(iframe);

    const doc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!doc) {
      iframe.remove();
      return;
    }

    const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
      .map((n) => n.outerHTML)
      .join("\n");

    const companyName = selectedCompany?.name || "BizOne Singapore";
    const reportTitle = location === "all" 
      ? "Asset Location Wise Report - All Locations" 
      : `Asset Location Wise Report - ${location}`;
    const currentDate = new Date().toLocaleDateString("en-SG", {
      year: "numeric",
      month: "long",
      day: "numeric",
    });

    const rowsHtml = reportAssets.map(asset => {
      const { purchaseValue, depreciationValue, writtenDownValue } = calcAssetDepreciation(asset);
      return `
      <tr style="border-bottom: 1px solid #E5E7EB;">
        <td style="padding: 8px 10px; font-weight: 500; color: #111827;">${asset.tag || "—"}</td>
        <td style="padding: 8px 10px; color: #111827;">${(asset.category || asset.type || "—").replace(/\b\w/g, (c) => c.toUpperCase())}</td>
        <td style="padding: 8px 10px; font-family: monospace;">${asset.serial || "—"}</td>
        <td style="padding: 8px 10px; text-transform: capitalize;">
          <span style="display: inline-block; padding: 2px 8px; font-size: 11px; font-weight: 500; border-radius: 9999px; ${
            asset.status === "available" ? "background-color: #DEF7EC; color: #0E9F6E;" :
            asset.status === "assigned" ? "background-color: #E1EFFE; color: #2563EB;" :
            asset.status === "maintenance" ? "background-color: #FDF6B2; color: #C27803;" :
            "background-color: #FDE8E8; color: #E02424;"
          }">
            ${asset.status || "—"}
          </span>
        </td>
        <td style="padding: 8px 10px; color: #4B5563;">${(asset.assignedTo || "—").replace(/\b\w/g, (c) => c.toUpperCase())}</td>
        <td style="padding: 8px 10px; color: #4B5563;">${(asset.location || "—").replace(/\b\w/g, (c) => c.toUpperCase())}</td>
        <td style="padding: 8px 10px; color: #4B5563; white-space: nowrap;">${formatAssetDate(asset.purchaseDate)}</td>
        <td style="padding: 8px 10px; color: #4B5563; white-space: nowrap;">${formatAssetDate(asset.warrantyExpiry)}</td>
        <td style="padding: 8px 10px; color: #111827; text-align: right; white-space: nowrap;">${formatAssetCurrency(purchaseValue)}</td>
        <td style="padding: 8px 10px; color: #111827; text-align: right; white-space: nowrap;">${formatAssetCurrency(depreciationValue)}</td>
        <td style="padding: 8px 10px; color: #111827; text-align: right; white-space: nowrap;">${formatAssetCurrency(writtenDownValue)}</td>
      </tr>
    `;
    }).join("");

    doc.open();
    doc.write(`
      <!DOCTYPE html>
      <html>
      <head>
        <meta charset="utf-8" />
        <title>${reportTitle}</title>
        ${styles}
        <style>
          @page { size: A4 landscape; margin: 12mm; }
          body {
            font-family: system-ui, -apple-system, sans-serif;
            color: #1F2937;
            background-color: #FFFFFF;
            margin: 0;
            padding: 0;
          }
          .header {
            border-bottom: 2px solid #2563EB;
            padding-bottom: 16px;
            margin-bottom: 24px;
          }
          .company-name {
            font-size: 14px;
            text-transform: uppercase;
            letter-spacing: 0.05em;
            color: #4B5563;
            font-weight: 600;
          }
          .report-title {
            font-size: 24px;
            font-weight: 700;
            color: #111827;
            margin: 4px 0 8px 0;
          }
          .meta-info {
            font-size: 12px;
            color: #6B7280;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            text-align: left;
            font-size: 10px;
          }
          th {
            background-color: #F9FAFB;
            color: #374151;
            font-weight: 600;
            padding: 8px 10px;
            border-bottom: 1px solid #E5E7EB;
            white-space: nowrap;
          }
          .footer {
            margin-top: 40px;
            border-top: 1px solid #E5E7EB;
            padding-top: 12px;
            font-size: 10px;
            color: #9CA3AF;
            text-align: center;
          }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="company-name">${companyName}</div>
          <div class="report-title">${reportTitle}</div>
          <div class="meta-info">Generated on ${currentDate} &bull; Total Assets: ${reportAssets.length}</div>
        </div>
        <table>
          <thead>
            <tr>
              <th>Asset Tag</th>
              <th>Category</th>
              <th>Serial No</th>
              <th>Assignment Status</th>
              <th>Assigned To</th>
              <th>Location</th>
              <th>Purchase Date</th>
              <th>Warranty Expire Date</th>
              <th style="text-align: right;">Purchase Value</th>
              <th style="text-align: right;">Depreciation Value</th>
              <th style="text-align: right;">Written Down Value</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>
        <div class="footer">
          BizOne Asset Management System &bull; Confidential
        </div>
      </body>
      </html>
    `);
    doc.close();

    const win = iframe.contentWindow;
    if (!win) {
      iframe.remove();
      return;
    }

    const cleanup = () => {
      setTimeout(() => {
        try {
          iframe.remove();
        } catch {
          // ignore
        }
      }, 1000);
    };

    win.onafterprint = cleanup;
    setTimeout(() => {
      win.focus();
      win.print();
      cleanup();
    }, 500);
  };

  const filteredAssets = useMemo(() => assetList.filter((asset) => {
    // Keep disposed assets visible — status shows as Disposed; Balance Sheet drops via disposal JE
    // 1. Filter by selected location
    if (selectedLocation !== "all") {
      const assetLoc = (asset.location || "").trim().toLowerCase();
      const filterLoc = selectedLocation.trim().toLowerCase();
      if (assetLoc !== filterLoc) return false;
    }

    // 2. Filter by search term
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return [
      asset.tag,
      asset.type,
      asset.category,
      asset.serial,
      asset.status,
      asset.assignedTo,
      asset.location,
    ].some((value) => String(value ?? "").toLowerCase().includes(q));
  }), [assetList, selectedLocation, searchTerm]);

  const handleExport = (formatType: "excel" | "pdf") => {
    if (filteredAssets.length === 0) {
      toast({
        title: "No data to export",
        description: "There are no assets matching the current filters to export.",
        variant: "destructive",
      });
      return;
    }

    const titleCase = (value?: string | null) =>
      value ? String(value).replace(/\b\w/g, (c) => c.toUpperCase()) : "—";

    try {
      if (formatType === "excel") {
        const data = filteredAssets.map((asset) => ({
          "Asset Tag": asset.tag || "—",
          "Asset Type": titleCase(asset.type),
          "Asset Category": titleCase(asset.category),
          "Assignment Status": titleCase(asset.status),
          "Assigned To": titleCase(asset.assignedTo),
          Location: titleCase(asset.location),
          "Warranty Expiry": asset.warrantyExpiry
            ? new Date(asset.warrantyExpiry).toLocaleDateString("en-SG")
            : "—",
        }));
        const worksheet = XLSX.utils.json_to_sheet(data);
        worksheet["!cols"] = [
          { wch: 14 },
          { wch: 18 },
          { wch: 20 },
          { wch: 16 },
          { wch: 18 },
          { wch: 16 },
          { wch: 16 },
        ];
        const workbook = XLSX.utils.book_new();
        XLSX.utils.book_append_sheet(workbook, worksheet, "Assets");
        XLSX.writeFile(workbook, `assets-${format(new Date(), "yyyy-MM-dd")}.xlsx`);
        toast({
          title: "Export successful",
          description: "Assets list has been downloaded as an Excel file.",
        });
      } else {
        const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
        const dateLabel = format(new Date(), "dd MMM yyyy");
        const locationLabel =
          selectedLocation === "all" ? "All Locations" : titleCase(selectedLocation);

        doc.setFontSize(16);
        doc.setTextColor(37, 99, 235);
        doc.text("Assets", 14, 15);
        doc.setFontSize(9);
        doc.setTextColor(107, 114, 128);
        doc.text(
          `Generated: ${dateLabel}  |  Location: ${locationLabel}  |  Total: ${filteredAssets.length}`,
          14,
          21,
        );

        (doc as any).autoTable({
          startY: 25,
          head: [[
            "Asset Tag",
            "Asset Type",
            "Category",
            "Status",
            "Assigned To",
            "Location",
            "Warranty Expiry",
          ]],
          body: filteredAssets.map((asset) => [
            asset.tag || "—",
            titleCase(asset.type),
            titleCase(asset.category),
            titleCase(asset.status),
            titleCase(asset.assignedTo),
            titleCase(asset.location),
            asset.warrantyExpiry
              ? new Date(asset.warrantyExpiry).toLocaleDateString("en-SG")
              : "—",
          ]),
          headStyles: {
            fillColor: [37, 99, 235],
            textColor: 255,
            fontStyle: "bold",
          },
          styles: { fontSize: 8, cellPadding: 2 },
        });

        doc.save(`assets-${format(new Date(), "yyyy-MM-dd")}.pdf`);
        toast({
          title: "Export successful",
          description: "Assets list has been downloaded as a PDF file.",
        });
      }
    } catch {
      toast({
        title: "Export failed",
        description: "Unable to export assets. Please try again.",
        variant: "destructive",
      });
    }
  };

  const { page, setPage, totalPages, paginatedItems } = usePagination(filteredAssets);

  const getStatusPillStyle = (status: string) => {
    switch (status) {
      case "available":
        return { background: "#DEF7EC", color: "#0E9F6E" };
      case "assigned":
        return { background: "#E1EFFE", color: "#2563EB" };
      case "maintenance":
        return { background: "#FDF6B2", color: "#C27803" };
      case "retired":
      case "disposed":
        return { background: "#FDE8E8", color: "#E02424" };
      default:
        return { background: "#F3F4F6", color: "#6B7280" };
    }
  };

  const formatCapital = (value?: string | null) => {
    if (!value) return "—";
    return value
      .split(/([\s_-]+)/)
      .map((part) => (/^[\s_-]+$/.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1)))
      .join("");
  };
  
  return (
    <>
      <style>{`
        .no-scrollbar::-webkit-scrollbar {
          display: none !important;
        }
        .no-scrollbar {
          -ms-overflow-style: none !important;
          scrollbar-width: none !important;
        }
      `}</style>
      <ManagementPageHeader
        title="Assets"
        action={
          <div className="flex flex-wrap gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-9 min-w-[180px] justify-between gap-2 px-3 border-[#E4E4E4]">
                  <span className="truncate">
                    {selectedLocation === "all" ? "Location Wise Report" : `Location: ${formatCapital(selectedLocation)}`}
                  </span>
                  <ChevronDown className="h-4 w-4 shrink-0 opacity-50" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                sideOffset={4}
                className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-[var(--radix-dropdown-menu-trigger-width)] max-h-[210px] overflow-y-auto p-1 no-scrollbar"
              >
                <DropdownMenuItem
                  onClick={() => {
                    setSelectedLocation("all");
                    setLocationReportSelected(true);
                  }}
                  className={`cursor-pointer px-2 py-1.5 ${selectedLocation === "all" && locationReportSelected ? "bg-accent font-medium" : ""}`}
                >
                  All Locations
                </DropdownMenuItem>
                {locations.length > 0 && <DropdownMenuSeparator />}
                {locations.map((loc) => (
                  <DropdownMenuItem
                    key={loc}
                    onClick={() => {
                      setSelectedLocation(loc);
                      setLocationReportSelected(true);
                    }}
                    className={`cursor-pointer px-2 py-1.5 ${selectedLocation.toLowerCase() === loc.toLowerCase() && locationReportSelected ? "bg-accent font-medium" : ""}`}
                  >
                    {formatCapital(loc)}
                  </DropdownMenuItem>
                ))}
                {locations.length === 0 && (
                  <DropdownMenuItem disabled className="px-2 py-1.5 text-muted-foreground">
                    No locations found
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>

            <Button
              className="border border-[#E8D8DA] bg-[#F5EEEE] text-[#805B62] hover:bg-[#F0E7E8] hover:border-[#E8D8DA] hover:text-[#805B62] shadow-[0_4px_5.5px_#F0E7E8] font-medium gap-2"
              onClick={() => setPaymentRecordOpen(true)}
            >
              <CreditCard className="h-4 w-4" /> Payment Record
            </Button>
            <Button
              className="bg-[#2563EB] text-white shadow-sm hover:bg-[#2563EB]"
              onClick={() => setLocation("/assets/new")}
            >
              <Plus className="mr-2 h-4 w-4" /> Create Asset
            </Button>
          </div>
        }
      />

      <div className="mb-6 flex items-center justify-between gap-2">
        <div className="w-full max-w-md [&>div]:mb-0">
          <ManagementSearchBar
            value={searchTerm}
            onChange={setSearchTerm}
            placeholder="Search..."
          />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            className="h-9 w-[5.5rem] shrink-0 border-[#E5E7EB] px-4 text-sm"
            disabled={filteredAssets.length === 0}
            onClick={() => handlePrintLocationReport(selectedLocation)}
          >
            Print
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="h-9 gap-2 border-[#E5E7EB] bg-white px-3 text-sm text-[#374151] hover:bg-[#F9FAFB] shadow-sm"
                disabled={filteredAssets.length === 0}
              >
                <Download className="h-4 w-4" />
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
      </div>

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
          {isLoading || authLoading ? (
            <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
          ) : isError ? (
            <ManagementEmptyState
              title="Failed to load assets"
              description={error instanceof Error ? error.message : "Please try again."}
            />
          ) : assetList.length > 0 && filteredAssets.length > 0 ? (
            <ManagementTableContainer>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Asset Tag</TableHead>
                    <TableHead className="w-14">Image</TableHead>
                    <TableHead>Asset Type</TableHead>
                    <TableHead>Asset Category</TableHead>
                    <TableHead>Assignment Status</TableHead>
                    <TableHead>Assigned To</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead>Warranty Expiry</TableHead>
                    <TableHead className="w-px text-left">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedItems.map((asset) => (
                    <TableRow key={asset.id}>
                      <TableCell className="font-medium text-[#111827]">{asset.tag}</TableCell>
                      <TableCell>
                        <AssetThumb
                          assetId={asset.id}
                          name={asset.type || asset.tag || "Asset"}
                          assetImage={(asset as any).assetImage ?? (asset as any).asset_image}
                        />
                      </TableCell>
                      <TableCell className="text-[#111827]">
                        {formatCapital(asset.type)}
                      </TableCell>
                      <TableCell className="text-[#444651]">{formatCapital(asset.category)}</TableCell>
                      <TableCell>
                        <span
                          className="inline-flex items-center rounded-full px-3 py-0.5 text-xs font-medium capitalize"
                          style={getStatusPillStyle(asset.status)}
                        >
                          {asset.status}
                        </span>
                      </TableCell>
                      <TableCell className="text-[#444651]">{formatCapital(asset.assignedTo)}</TableCell>
                      <TableCell className="text-[#444651]">{formatCapital(asset.location)}</TableCell>
                      <TableCell className="whitespace-nowrap text-[#444651]">
                        {asset.warrantyExpiry 
                          ? new Date(asset.warrantyExpiry).toLocaleDateString() 
                          : "—"}
                      </TableCell>
                      <TableCell className="w-px whitespace-nowrap">
                        <div className="flex items-center justify-start gap-2">
                          <button
                            type="button"
                            title="View asset"
                            onClick={() => handleViewAsset(asset)}
                            className="flex h-8 w-8 items-center justify-center rounded-full bg-gray-100 text-gray-600 transition-colors hover:bg-gray-200 active:scale-95"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            title="Edit asset"
                            onClick={() => handleEditAsset(asset)}
                            className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-50 text-[#2563EB] transition-colors hover:bg-blue-100 active:scale-95"
                          >
                            <Edit2 className="h-4 w-4" />
                          </button>
                          {asset.status === "available" && (
                            <button
                              type="button"
                              title="Assign asset"
                              onClick={() => handleAssignAsset(asset.id)}
                              className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 transition-colors hover:bg-emerald-100 active:scale-95"
                            >
                              <UserPlus className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </ManagementTableContainer>
          ) : (
            <ManagementEmptyState
              title={searchTerm ? "No results found" : "No assets found"}
              description={
                searchTerm
                  ? "Try adjusting your search terms."
                  : "Get started by creating a new asset."
              }
              action={
                !searchTerm ? (
                  <Button
                    className="bg-[#2563EB] text-white shadow-sm hover:bg-[#2563EB]"
                    onClick={() => setLocation("/assets/new")}
                  >
                    <Plus className="mr-2 h-4 w-4" /> Add Asset
                  </Button>
                ) : undefined
              }
            />
          )}
      </ManagementTableCard>
      
      <AssetViewDialog
        open={isViewDialogOpen}
        onClose={() => {
          setIsViewDialogOpen(false);
          setViewingAsset(null);
        }}
        asset={viewingAsset}
      />

      <AssignAssetModal
        open={isAssignDialogOpen}
        onClose={() => {
          setIsAssignDialogOpen(false);
          setSelectedAssetId(null);
        }}
        preSelectedAssetId={selectedAssetId}
      />

      <AssetPaymentRecordDialog
        open={paymentRecordOpen}
        onOpenChange={setPaymentRecordOpen}
        assets={assets}
      />
    </>
  );
}
