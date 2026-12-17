import { useState, useMemo } from "react";
import { useLocation } from "wouter";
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
  TableRow 
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useQuery } from "@tanstack/react-query";
import { Asset } from "@shared/schema";
import { useAuth } from "@/contexts/auth-context";
import AssetViewDialog from "@/operations-8june/components/forms/AssetViewDialog";
import {
  Plus,
  Edit2,
  Eye,
  UserPlus,
  ChevronDown,
  Package,
  Search,
  Wallet,
} from "lucide-react";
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
import { resolveAssetRegisterStatus } from "@/operations-8june/lib/asset-depreciation";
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

export default function AssetsPage() {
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

  const { page, setPage, totalPages, paginatedItems } = usePagination(filteredAssets);

  const getStatusPillStyle = (tone: string) => {
    switch (tone) {
      case "active":
        return { background: "#DEF7EC", color: "#0E9F6E" };
      case "sale":
        return { background: "#DBEAFE", color: "#1D4ED8" };
      case "disposed":
        return { background: "#FDE8E8", color: "#E02424" };
      case "other":
        return { background: "#FDF6B2", color: "#C27803" };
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
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              className="h-10 gap-2 rounded-xl border-2 border-[#93C5FD] bg-[#EFF6FF] px-3.5 text-sm font-semibold text-[#1D4ED8] shadow-[0_2px_8px_rgba(43,123,232,0.18)] hover:bg-[#DBEAFE]"
              onClick={() => setPaymentRecordOpen(true)}
            >
              <Wallet className="h-4 w-4" /> Payment Record
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className="h-10 min-w-[180px] justify-between gap-2 rounded-xl border border-[#BFDBFE] bg-white px-3.5 text-[15px] font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]"
                >
                  <span className="truncate">
                    {selectedLocation === "all" ? "Location Wise Report" : `Location: ${formatCapital(selectedLocation)}`}
                  </span>
                  <ChevronDown className="h-4 w-4 shrink-0 opacity-60" />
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
              className="h-10 rounded-xl border-0 px-4 text-sm font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
              style={{
                backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                backgroundColor: "#2B7BE8",
                borderColor: "transparent",
              }}
              onClick={() => setLocation("/assets/new")}
            >
              <Plus className="mr-2 h-4 w-4" /> Create Asset
            </Button>
          </div>
        }
      />

      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
          <div className="flex flex-col gap-3 border-b border-[#E8EDF5] px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
            <span className="inline-flex items-center gap-2 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-sm font-semibold text-[#2563EB]">
              <Package className="h-4 w-4" />
              All Assets ({assetList.length})
            </span>
            <div className="relative w-full min-w-[260px] max-w-md lg:w-[380px]">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                placeholder="Search assets..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="h-10 w-full rounded-xl border border-[#E5E7EB] bg-white pl-10 pr-3 text-sm text-gray-700 shadow-none outline-none transition-all duration-200 focus:border-blue-300 focus:ring-2 focus:ring-blue-100"
              />
            </div>
          </div>

          {isLoading || authLoading ? (
            <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
          ) : isError ? (
            <ManagementEmptyState
              title="Failed to load assets"
              description={error instanceof Error ? error.message : "Please try again."}
            />
          ) : assetList.length > 0 && filteredAssets.length > 0 ? (
            <ManagementTableContainer>
              <Table className="w-full border-collapse">
                <TableHeader>
                  <TableRow className="border-0 hover:bg-transparent">
                    {[
                      "Asset Tag",
                      "Image",
                      "Asset Type",
                      "Asset Category",
                      "Assignment Status",
                      "Assigned To",
                      "Location",
                      "Warranty Expiry",
                      "Actions",
                    ].map((label, index, arr) => (
                      <TableHead
                        key={label}
                        className={cn(
                          "h-12 border-0 bg-[#E8F0FE] px-4 text-left text-base font-semibold text-[#1E3A8A]",
                          index === 0 && "rounded-l-xl",
                          index === arr.length - 1 && "rounded-r-xl w-px",
                          label === "Image" && "w-14",
                        )}
                      >
                        {label}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {paginatedItems.map((asset) => (
                    <TableRow
                      key={asset.id}
                      className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]"
                    >
                      <TableCell className="px-4 py-3.5 text-left text-[16px] font-semibold text-[#334155]">
                        <button
                          type="button"
                          onClick={() => handleViewAsset(asset)}
                          className="text-left transition-colors hover:text-[#2563EB] hover:underline"
                        >
                          {asset.tag}
                        </button>
                      </TableCell>
                      <TableCell className="px-4 py-3.5">
                        <AssetThumb
                          assetId={asset.id}
                          name={asset.type || asset.tag || "Asset"}
                          assetImage={(asset as any).assetImage ?? (asset as any).asset_image}
                        />
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-left text-[16px] text-[#334155]">
                        {formatCapital(asset.type)}
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-left text-[16px] text-[#334155]">
                        {formatCapital(asset.category)}
                      </TableCell>
                      <TableCell className="px-4 py-3.5">
                        {(() => {
                          const resolved = resolveAssetRegisterStatus(asset);
                          return (
                            <span
                              className="inline-flex items-center rounded-full px-3 py-0.5 text-xs font-medium"
                              style={getStatusPillStyle(resolved.tone)}
                            >
                              {resolved.label}
                            </span>
                          );
                        })()}
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-left text-[16px] text-[#334155]">
                        {formatCapital(asset.assignedTo)}
                      </TableCell>
                      <TableCell className="px-4 py-3.5 text-left text-[16px] text-[#334155]">
                        {formatCapital(asset.location)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap px-4 py-3.5 text-left text-[16px] text-[#334155]">
                        {asset.warrantyExpiry 
                          ? new Date(asset.warrantyExpiry).toLocaleDateString() 
                          : "—"}
                      </TableCell>
                      <TableCell className="w-px whitespace-nowrap px-4 py-3.5">
                        <div className="flex items-center justify-start gap-0.5">
                          <button
                            type="button"
                            title="View asset"
                            onClick={() => handleViewAsset(asset)}
                            className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#64748B] shadow-none hover:text-[#0F172A]"
                          >
                            <Eye className="h-4 w-4" strokeWidth={1.8} />
                          </button>
                          <button
                            type="button"
                            title="Edit asset"
                            onClick={() => handleEditAsset(asset)}
                            className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#2B7BE8] shadow-none hover:text-[#1D4ED8]"
                          >
                            <Edit2 className="h-4 w-4" strokeWidth={1.8} />
                          </button>
                          {asset.status === "available" && (
                            <button
                              type="button"
                              title="Assign asset"
                              onClick={() => handleAssignAsset(asset.id)}
                              className="inline-flex h-8 w-8 items-center justify-center bg-transparent p-0 text-[#2F8F4E] shadow-none hover:text-[#166534]"
                            >
                              <UserPlus className="h-4 w-4" strokeWidth={1.8} />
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
                    className="border-0 text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
                    style={{
                      backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                      backgroundColor: "#2B7BE8",
                      borderColor: "transparent",
                    }}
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
