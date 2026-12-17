import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Building2,
  Package,
  DollarSign,
  Send,
  Search,
  Plus,
  ArrowLeftRight,
  ArrowRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useSalesPersons } from "@/hooks/use-sales-persons";
import { inventoryApi } from "@/lib/inventory-api";
import { invalidateInventoryQueries, inventoryQueryKeys } from "@/lib/invalidate-inventory";
import { usePagination } from "@/hooks/use-pagination";
import { ListPagination } from "@/components/list-pagination";
import { cn } from "@/lib/utils";
import {
  InventoryPageHeader,
  InventoryKpiCard,
  InventorySectionCard,
  InventoryStatusBadge,
  formatCurrency,
  inventoryCreateButtonClass,
  inventoryCreateButtonStyle,
  inventoryFieldClass,
  inventoryThClass,
  inventoryTrClass,
} from "./inventory-page-ui";

type StockRow = {
  warehouseId: number;
  warehouseName: string;
  stockItemId: number;
  quantity: number;
  itemCode: string;
  itemName: string;
  uom: string;
  unitPrice: number;
  salesPerson?: string | null;
};

type TransferItem = {
  stockItemId: number;
  quantity: number;
  itemCode?: string;
  itemName?: string;
};

type StockTransferRecord = {
  id: number;
  companyId: number;
  transferNumber: string;
  fromWarehouseId: number;
  toWarehouseId: number;
  fromWarehouseName: string;
  toWarehouseName: string;
  transferDate: string;
  remarks?: string | null;
  status: string;
  salesPerson?: string | null;
  items: TransferItem[];
};

const EMPTY_FORM = {
  transferDate: new Date().toISOString().slice(0, 10),
  fromWarehouseId: "",
  toWarehouseId: "",
  stockItemId: "",
  salesPerson: "",
  quantity: "",
  remarks: "",
};

function formatActivityDate(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    return String(value).slice(0, 10);
  }
  return d.toISOString().slice(0, 10);
}

export default function StockTransferPage() {
  const { toast } = useToast();
  const { salesPersons } = useSalesPersons();
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [activeView, setActiveView] = useState<"all" | "transfers" | "inventory">("all");
  const [warehouseFilter, setWarehouseFilter] = useState<string>("all");
  const [search, setSearch] = useState("");
  const [transferSearch, setTransferSearch] = useState("");
  const [transferWarehouseFilter, setTransferWarehouseFilter] = useState<string>("all");
  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [saving, setSaving] = useState(false);
  const [lastRefreshed, setLastRefreshed] = useState(() => new Date());

  const dashboardQuery = useQuery({
    queryKey: inventoryQueryKeys.dashboard,
    queryFn: () => inventoryApi.getDashboard(),
  });

  const warehousesQuery = useQuery({
    queryKey: inventoryQueryKeys.warehouses,
    queryFn: () => inventoryApi.getWarehouses(),
  });

  const stockQuery = useQuery({
    queryKey: inventoryQueryKeys.currentStock,
    queryFn: () => inventoryApi.getCurrentStockReport(),
  });

  const transfersQuery = useQuery({
    queryKey: inventoryQueryKeys.stockTransfers,
    queryFn: () => inventoryApi.getStockTransfers(),
  });

  const warehouses = warehousesQuery.data ?? [];
  const stockRows = (stockQuery.data ?? []) as StockRow[];
  const transfers = (transfersQuery.data ?? []) as StockTransferRecord[];

  // Filtered Stock Inventory
  const filteredStock = useMemo(() => {
    const q = search.trim().toLowerCase();
    const whId = warehouseFilter !== "all" ? Number(warehouseFilter) : null;
    return stockRows
      .filter((row) => Number(row.quantity) > 0)
      .filter((row) => (whId ? row.warehouseId === whId : true))
      .filter((row) => {
        if (!q) return true;
        return (
          String(row.itemCode || "").toLowerCase().includes(q)
          || String(row.itemName || "").toLowerCase().includes(q)
          || String(row.warehouseName || "").toLowerCase().includes(q)
          || String(row.salesPerson || "").toLowerCase().includes(q)
        );
      });
  }, [stockRows, search, warehouseFilter]);

  // Filtered Stock Transfers
  const filteredTransfers = useMemo(() => {
    const q = transferSearch.trim().toLowerCase();
    const whId = transferWarehouseFilter !== "all" ? Number(transferWarehouseFilter) : null;
    return transfers
      .filter((tr) => {
        if (!whId) return true;
        return tr.fromWarehouseId === whId || tr.toWarehouseId === whId;
      })
      .filter((tr) => {
        if (!q) return true;
        const inItems = tr.items?.some(
          (it) =>
            String(it.itemCode || "").toLowerCase().includes(q)
            || String(it.itemName || "").toLowerCase().includes(q)
        );
        return (
          String(tr.transferNumber || "").toLowerCase().includes(q)
          || String(tr.fromWarehouseName || "").toLowerCase().includes(q)
          || String(tr.toWarehouseName || "").toLowerCase().includes(q)
          || String(tr.salesPerson || "").toLowerCase().includes(q)
          || String(tr.remarks || "").toLowerCase().includes(q)
          || inItems
        );
      });
  }, [transfers, transferSearch, transferWarehouseFilter]);

  const {
    page: stockPage,
    setPage: setStockPage,
    totalPages: stockTotalPages,
    paginatedItems: paginatedStock,
  } = usePagination(filteredStock);

  const {
    page: transferPage,
    setPage: setTransferPage,
    totalPages: transferTotalPages,
    paginatedItems: paginatedTransfers,
  } = usePagination(filteredTransfers);

  const sourceItems = useMemo(() => {
    const fromId = Number(form.fromWarehouseId);
    if (!fromId) return [] as StockRow[];
    return stockRows.filter(
      (row) => row.warehouseId === fromId && Number(row.quantity) > 0,
    );
  }, [stockRows, form.fromWarehouseId]);

  const selectedSourceItem = sourceItems.find(
    (row) => String(row.stockItemId) === form.stockItemId,
  );

  async function refreshAll() {
    await invalidateInventoryQueries(queryClient);
    await Promise.all([
      dashboardQuery.refetch(),
      warehousesQuery.refetch(),
      stockQuery.refetch(),
      transfersQuery.refetch(),
    ]);
    setLastRefreshed(new Date());
  }

  function resetForm() {
    setForm({
      ...EMPTY_FORM,
      transferDate: new Date().toISOString().slice(0, 10),
    });
  }

  async function handleTransfer() {
    const fromWarehouseId = Number(form.fromWarehouseId);
    const toWarehouseId = Number(form.toWarehouseId);
    const stockItemId = Number(form.stockItemId);
    const quantity = Number(form.quantity);

    if (!fromWarehouseId || !toWarehouseId) {
      toast({
        title: "Select warehouses",
        description: "Choose both source and destination warehouses.",
        variant: "destructive",
      });
      return;
    }
    if (fromWarehouseId === toWarehouseId) {
      toast({
        title: "Invalid warehouses",
        description: "From and To warehouse must be different.",
        variant: "destructive",
      });
      return;
    }
    if (!stockItemId) {
      toast({
        title: "Select item",
        description: "Choose a stock item from the source warehouse.",
        variant: "destructive",
      });
      return;
    }
    if (!Number.isFinite(quantity) || quantity <= 0) {
      toast({
        title: "Invalid quantity",
        description: "Enter a transfer quantity greater than zero.",
        variant: "destructive",
      });
      return;
    }
    if (selectedSourceItem && quantity > Number(selectedSourceItem.quantity)) {
      toast({
        title: "Insufficient stock",
        description: `Only ${selectedSourceItem.quantity} available in ${selectedSourceItem.warehouseName}.`,
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      await inventoryApi.createStockTransfer({
        fromWarehouseId,
        toWarehouseId,
        transferDate: form.transferDate,
        remarks: form.remarks || undefined,
        salesPerson: form.salesPerson || undefined,
        items: [{ stockItemId, quantity }],
      });
      toast({
        title: "Stock transferred successfully",
        description: `Transferred ${quantity} ${selectedSourceItem?.uom || "Pcs"} to destination warehouse.`,
      });
      resetForm();
      setDialogOpen(false);
      await refreshAll();
    } catch (e: any) {
      toast({
        title: "Transfer failed",
        description: e.message || "Could not transfer stock",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  }

  const dash = dashboardQuery.data;
  const refreshedLabel = lastRefreshed.toLocaleTimeString();

  return (
    <div className="space-y-6">
      <InventoryPageHeader
        title="Stock Transfer & Warehouse Management"
        action={
          <Button
            onClick={() => setDialogOpen(true)}
            className={cn("gap-2", inventoryCreateButtonClass)}
            style={inventoryCreateButtonStyle}
          >
            <Plus className="h-4 w-4" /> Create Stock Transfer
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <InventoryKpiCard
          label="Total Warehouses"
          value={dash?.totalWarehouses ?? warehouses.length}
          icon={Building2}
          tone="blue"
        />
        <InventoryKpiCard
          label="Stock Transfers"
          value={transfers.length}
          icon={ArrowLeftRight}
          tone="purple"
        />
        <InventoryKpiCard
          label="Total Stock Items"
          value={dash?.totalItems ?? 0}
          icon={Package}
          tone="green"
        />
        <InventoryKpiCard
          label="Total Stock Value"
          value={formatCurrency(Number(dash?.totalStockValue ?? 0))}
          icon={DollarSign}
          tone="orange"
        />
      </div>

      {/* View Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] pb-3">
        <div className="flex items-center gap-1.5 bg-[#F3F4F6] p-1 rounded-lg text-xs font-medium">
          <button
            type="button"
            onClick={() => setActiveView("all")}
            className={cn(
              "px-3 py-1.5 rounded-md transition-colors",
              activeView === "all"
                ? "bg-white text-[#111827] shadow-sm font-semibold"
                : "text-[#6B7280] hover:text-[#111827]"
            )}
          >
            All Sections
          </button>
          <button
            type="button"
            onClick={() => setActiveView("transfers")}
            className={cn(
              "px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5",
              activeView === "transfers"
                ? "bg-white text-[#111827] shadow-sm font-semibold"
                : "text-[#6B7280] hover:text-[#111827]"
            )}
          >
            <ArrowLeftRight className="h-3.5 w-3.5" />
            Stock Transfers
            <span className="rounded-full bg-[#EDE9FE] px-1.5 py-0.2 text-[10px] font-bold text-[#7C3AED]">
              {transfers.length}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setActiveView("inventory")}
            className={cn(
              "px-3 py-1.5 rounded-md transition-colors flex items-center gap-1.5",
              activeView === "inventory"
                ? "bg-white text-[#111827] shadow-sm font-semibold"
                : "text-[#6B7280] hover:text-[#111827]"
            )}
          >
            <Package className="h-3.5 w-3.5" />
            Item Inventory
            <span className="rounded-full bg-[#DEF7EC] px-1.5 py-0.2 text-[10px] font-bold text-[#0E9F6E]">
              {filteredStock.length}
            </span>
          </button>
        </div>
      </div>

      <div className="space-y-6">
        {/* Section 1: Stock Transfers Table */}
        {(activeView === "all" || activeView === "transfers") && (
          <InventorySectionCard
            title="Stock Transfers"
          >
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Select value={transferWarehouseFilter} onValueChange={setTransferWarehouseFilter}>
                <SelectTrigger className="h-10 w-full sm:w-[200px] shrink-0">
                  <SelectValue placeholder="All Warehouses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Warehouses</SelectItem>
                  {warehouses.map((wh: any) => (
                    <SelectItem key={wh.id} value={String(wh.id)}>
                      {wh.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="relative w-full max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
                <Input
                  className={cn("pl-10", inventoryFieldClass)}
                  placeholder="Search"
                  value={transferSearch}
                  onChange={(e) => setTransferSearch(e.target.value)}
                />
              </div>
            </div>

            <div className="overflow-x-auto -mx-5 -mb-5">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-0">
                    <th className={cn(inventoryThClass, "rounded-l-xl")}>Transfer #</th>
                    <th className={inventoryThClass}>Date</th>
                    <th className={inventoryThClass}>From Warehouse</th>
                    <th className={inventoryThClass}>To Warehouse</th>
                    <th className={inventoryThClass}>Transferred Items</th>
                    <th className={inventoryThClass}>Sales Person</th>
                    <th className={inventoryThClass}>Remarks</th>
                    <th className={cn(inventoryThClass, "rounded-r-xl text-center")}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {transfersQuery.isLoading ? (
                    <tr>
                      <td colSpan={8} className="px-5 py-8 text-center text-muted-foreground">
                        Loading stock transfers…
                      </td>
                    </tr>
                  ) : filteredTransfers.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-5 py-8 text-center text-muted-foreground">
                        No stock transfers recorded yet. Click &quot;Create Stock Transfer&quot; to transfer items.
                      </td>
                    </tr>
                  ) : (
                    paginatedTransfers.map((tr) => (
                      <tr
                        key={tr.id}
                        className={cn(inventoryTrClass, "last:border-0 transition-colors")}
                      >
                        <td className="px-5 py-3 font-semibold text-[#1265d8]">
                          {tr.transferNumber}
                        </td>
                        <td className="px-5 py-3 text-[#374151]">
                          {formatActivityDate(tr.transferDate)}
                        </td>
                        <td className="px-5 py-3 text-[#374151] font-medium">
                          {tr.fromWarehouseName}
                        </td>
                        <td className="px-5 py-3 text-[#374151] font-medium">
                          <div className="flex items-center gap-1.5">
                            <ArrowRight className="h-3.5 w-3.5 text-[#9CA3AF] shrink-0" />
                            <span>{tr.toWarehouseName}</span>
                          </div>
                        </td>
                        <td className="px-5 py-3 text-[#111827]">
                          {tr.items && tr.items.length > 0 ? (
                            <div className="space-y-1">
                              {tr.items.map((it, idx) => (
                                <div key={idx} className="flex items-center gap-1.5 text-xs">
                                  <span className="font-semibold text-[#111827]">{it.itemCode}</span>
                                  <span className="text-[#6B7280]">({it.itemName})</span>
                                  <span className="ml-auto font-bold text-[#0E9F6E]">
                                    {it.quantity} Pcs
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[#9CA3AF]">—</span>
                          )}
                        </td>
                        <td className="px-5 py-3 text-[#374151]">
                          {tr.salesPerson || "—"}
                        </td>
                        <td className="px-5 py-3 text-[#6B7280] max-w-[200px] truncate" title={tr.remarks || ""}>
                          {tr.remarks || "—"}
                        </td>
                        <td className="px-5 py-3 text-center">
                          <InventoryStatusBadge status={tr.status || "Completed"} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              <ListPagination
                page={transferPage}
                totalPages={transferTotalPages}
                onPageChange={setTransferPage}
              />
            </div>
          </InventorySectionCard>
        )}

        {/* Section 2: Item Inventory Table */}
        {(activeView === "all" || activeView === "inventory") && (
          <InventorySectionCard
            title="Item Inventory"
          >
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
              <Select value={warehouseFilter} onValueChange={setWarehouseFilter}>
                <SelectTrigger className="h-10 w-full sm:w-[200px] shrink-0">
                  <SelectValue placeholder="All Warehouses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Warehouses</SelectItem>
                  {warehouses.map((wh: any) => (
                    <SelectItem key={wh.id} value={String(wh.id)}>
                      {wh.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="relative w-full max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]" />
                <Input
                  className={cn("pl-10", inventoryFieldClass)}
                  placeholder="Search item code or name..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
            </div>

            <div className="overflow-x-auto -mx-5 -mb-5">
              <table className="w-full border-collapse text-sm">
                <thead>
                  <tr className="border-0">
                    <th className={cn(inventoryThClass, "rounded-l-xl")}>Item Code</th>
                    <th className={inventoryThClass}>Item Name</th>
                    <th className={inventoryThClass}>Warehouse</th>
                    <th className={inventoryThClass}>Sales Person</th>
                    <th className={inventoryThClass}>Availability</th>
                    <th className={inventoryThClass}>Unit</th>
                    <th className={cn(inventoryThClass, "rounded-r-xl text-right")}>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {stockQuery.isLoading ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-8 text-center text-muted-foreground">
                        Loading inventory…
                      </td>
                    </tr>
                  ) : filteredStock.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-8 text-center text-muted-foreground">
                        No warehouse stock found.
                      </td>
                    </tr>
                  ) : (
                    paginatedStock.map((row) => (
                      <tr
                        key={`${row.warehouseId}-${row.stockItemId}`}
                        className={cn(inventoryTrClass, "last:border-0 transition-colors")}
                      >
                        <td className="px-5 py-3 font-medium text-[#111827]">{row.itemCode}</td>
                        <td className="px-5 py-3 text-[#374151]">{row.itemName}</td>
                        <td className="px-5 py-3 text-[#374151]">{row.warehouseName}</td>
                        <td className="px-5 py-3 text-[#374151]">{row.salesPerson || "—"}</td>
                        <td className="px-5 py-3 font-semibold text-[#0E9F6E]">
                          {Number(row.quantity)} {row.uom || "Pcs"}
                        </td>
                        <td className="px-5 py-3 text-[#6B7280]">{row.uom || "Pcs"}</td>
                        <td className="px-5 py-3 text-right text-[#111827]">
                          {formatCurrency(Number(row.quantity) * Number(row.unitPrice || 0))}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
              <ListPagination
                page={stockPage}
                totalPages={stockTotalPages}
                onPageChange={setStockPage}
              />
            </div>
          </InventorySectionCard>
        )}
      </div>

      {/* Popup Modal / Dialog for Create Stock Transfer */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="flex flex-col overflow-hidden rounded-[22px] border border-[#E2E8F0] bg-white p-0 shadow-[0_24px_60px_rgba(15,23,42,0.18)] sm:max-w-[540px] [&>button]:right-5 [&>button]:top-5 [&>button]:flex [&>button]:h-9 [&>button]:w-9 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:text-[#334155] [&>button]:opacity-100 [&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC]">
          <div className="relative shrink-0 overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-3.5 pt-4">
            <div
              className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
              aria-hidden
            />
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  <ArrowLeftRight className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[21px] font-bold tracking-tight text-[#0F172A]">
                    Create Stock Transfer
                  </DialogTitle>
                  <p className="mt-1 text-[14px] text-[#64748B]">
                    Transfer stock items between warehouses
                  </p>
                </div>
              </div>
            </DialogHeader>
          </div>

          <div className="space-y-3 px-6 py-4 text-xs">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Transfer Date</Label>
              <Input
                type="date"
                value={form.transferDate}
                onChange={(e) => setForm((f) => ({ ...f, transferDate: e.target.value }))}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">From Warehouse *</Label>
                <Select
                  value={form.fromWarehouseId || undefined}
                  onValueChange={(value) =>
                    setForm((f) => ({
                      ...f,
                      fromWarehouseId: value,
                      stockItemId: "",
                      quantity: "",
                    }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select source" />
                  </SelectTrigger>
                  <SelectContent>
                    {warehouses.map((wh: any) => (
                      <SelectItem key={wh.id} value={String(wh.id)}>
                        {wh.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">To Warehouse *</Label>
                <Select
                  value={form.toWarehouseId || undefined}
                  onValueChange={(value) => setForm((f) => ({ ...f, toWarehouseId: value }))}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select destination" />
                  </SelectTrigger>
                  <SelectContent>
                    {warehouses
                      .filter((wh: any) => String(wh.id) !== form.fromWarehouseId)
                      .map((wh: any) => (
                        <SelectItem key={wh.id} value={String(wh.id)}>
                          {wh.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Item *</Label>
                <Select
                  value={form.stockItemId || undefined}
                  onValueChange={(value) => setForm((f) => ({ ...f, stockItemId: value }))}
                  disabled={!form.fromWarehouseId}
                >
                  <SelectTrigger>
                    <SelectValue placeholder={form.fromWarehouseId ? "Select stock item" : "Select from warehouse first"} />
                  </SelectTrigger>
                  <SelectContent>
                    {sourceItems.map((row) => (
                      <SelectItem key={row.stockItemId} value={String(row.stockItemId)}>
                        {row.itemCode} — {row.itemName} ({row.quantity} {row.uom || "Pcs"})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {selectedSourceItem ? (
                  <p className="text-[11px] text-[#0E9F6E]">
                    Available: {selectedSourceItem.quantity} {selectedSourceItem.uom || "Pcs"}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Transfer Qty *</Label>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  placeholder="Enter quantity"
                  value={form.quantity}
                  onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Sales Person</Label>
              <Select
                value={form.salesPerson || ""}
                onValueChange={(value) => setForm((f) => ({ ...f, salesPerson: value }))}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select Sales Person" />
                </SelectTrigger>
                <SelectContent>
                  {salesPersons.map((sp) => (
                    <SelectItem key={sp.id} value={sp.name}>
                      {sp.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Remarks</Label>
              <Textarea
                placeholder="Stock transfer remarks..."
                rows={2}
                value={form.remarks}
                onChange={(e) => setForm((f) => ({ ...f, remarks: e.target.value }))}
              />
            </div>

          </div>

          <div className="flex shrink-0 flex-row items-center justify-end gap-3 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => setDialogOpen(false)}
              disabled={saving}
              className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 text-[17px] font-semibold text-[#334155] hover:bg-[#F8FAFC]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => void handleTransfer()}
              disabled={saving}
              className={cn("h-10 rounded-xl px-6 text-[15px] font-semibold", inventoryCreateButtonClass)}
              style={inventoryCreateButtonStyle}
            >
              {saving ? "Transferring…" : "Save"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
