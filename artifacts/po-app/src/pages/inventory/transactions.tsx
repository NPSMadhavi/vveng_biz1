import { useEffect, useState } from "react";
import { useListStockItems } from "@workspace/api-client-react";
import { inventoryApi } from "@/lib/inventory-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Plus, Trash2 } from "lucide-react";
import { usePagination } from "@/hooks/use-pagination";
import { cn } from "@/lib/utils";
import {
  InventoryPageHeader,
  ManagementTableCard,
  inventoryCreateButtonClass,
  inventoryCreateButtonStyle,
  inventoryFieldClass,
  inventorySelectTriggerClass,
  inventoryThClass,
  inventoryTrClass,
} from "./inventory-page-ui";

type Line = { stockItemId: string; quantity: string; unitCost: string };

function TransactionPage({
  title, createLabel, listFn, createFn, showUnitCost = false, showSupplier = false, showReason = false,
}: {
  title: string; createLabel: string;
  listFn: () => Promise<any[]>;
  createFn: (data: any) => Promise<any>;
  showUnitCost?: boolean; showSupplier?: boolean; showReason?: boolean;
}) {
  const { toast } = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [header, setHeader] = useState<any>({});
  const [lines, setLines] = useState<Line[]>([{ stockItemId: "", quantity: "", unitCost: "" }]);
  const [saving, setSaving] = useState(false);
  const { data: items = [] } = useListStockItems({} as any);

  async function load() {
    try {
      const [data, wh] = await Promise.all([listFn(), inventoryApi.getWarehouses()]);
      setRows(data); setWarehouses(wh);
    } catch (e: any) { toast({ title: "Error", description: e.message, variant: "destructive" }); }
  }
  useEffect(() => { load(); }, []);

  const { page, setPage, totalPages, paginatedItems } = usePagination(rows);

  async function save() {
    if (saving) return;
    setSaving(true);
    try {
      let payload: any;
      if (title.includes("Adjustment")) {
        payload = {
          warehouseId: Number(header.warehouseId),
          stockItemId: Number(header.stockItemId),
          actualQuantity: Number(header.actualQuantity),
          reason: header.reason,
          remarks: header.remarks,
        };
      } else {
        payload = {
          ...header,
          warehouseId: Number(header.warehouseId),
          items: lines.filter((l) => l.stockItemId && Number(l.quantity) > 0).map((l) => ({
            stockItemId: Number(l.stockItemId),
            quantity: Number(l.quantity),
            unitCost: Number(l.unitCost) || 0,
          })),
        };
      }
      await createFn(payload);
      toast({ title: "Saved", description: `${title} created.` });
      setOpen(false); setLines([{ stockItemId: "", quantity: "", unitCost: "" }]); setHeader({});
      load();
    } catch (e: any) { toast({ title: "Error", description: e.message, variant: "destructive" }); }
    finally { setSaving(false); }
  }

  const numCol = title.includes("Issue") ? "ginNumber" : title.includes("Receipt") ? "grnNumber" : "adjustmentNumber";
  const colCount = 3 + (showSupplier ? 1 : 0) + (showReason ? 1 : 0);

  return (
    <div className="space-y-6">
      <InventoryPageHeader
        title={title}
        action={
          <Button
            onClick={() => setOpen(true)}
            className={cn("gap-2", inventoryCreateButtonClass)}
            style={inventoryCreateButtonStyle}
          >
            <Plus className="h-4 w-4" /> {createLabel}
          </Button>
        }
      />
      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-0">
                <th className={cn(inventoryThClass, "rounded-l-xl")}>Number</th>
                <th className={inventoryThClass}>Date</th>
                <th className={cn(inventoryThClass, !showSupplier && !showReason && "rounded-r-xl")}>Warehouse</th>
                {showSupplier ? (
                  <th className={cn(inventoryThClass, !showReason && "rounded-r-xl")}>Supplier</th>
                ) : null}
                {showReason ? (
                  <th className={cn(inventoryThClass, "rounded-r-xl")}>Reason</th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {paginatedItems.length === 0 ? (
                <tr>
                  <td colSpan={colCount} className="px-4 py-16 text-center text-[#6B7280]">No records yet.</td>
                </tr>
              ) : paginatedItems.map((r) => (
                <tr key={r.id} className={inventoryTrClass}>
                  <td className="px-4 py-3.5 font-mono">{r[numCol] || r.grnNumber || r.ginNumber || r.adjustmentNumber}</td>
                  <td className="px-4 py-3.5">{r.receiptDate || r.issueDate || r.adjustmentDate}</td>
                  <td className="px-4 py-3.5">{r.warehouseName || "-"}</td>
                  {showSupplier ? <td className="px-4 py-3.5">{r.supplier || "-"}</td> : null}
                  {showReason ? <td className="px-4 py-3.5">{r.reason || "-"}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ManagementTableCard>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{createLabel}</DialogTitle></DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-[17px] font-semibold text-[#334155]">Warehouse</Label>
              <Select value={header.warehouseId || ""} onValueChange={(v) => setHeader((h: any) => ({ ...h, warehouseId: v }))}>
                <SelectTrigger className={inventorySelectTriggerClass}><SelectValue placeholder="Select warehouse" /></SelectTrigger>
                <SelectContent>{warehouses.map((w) => <SelectItem key={w.id} value={String(w.id)}>{w.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            {showSupplier && (
              <div className="space-y-1.5">
                <Label className="text-[17px] font-semibold text-[#334155]">Supplier</Label>
                <Input className={inventoryFieldClass} value={header.supplier || ""} onChange={(e) => setHeader((h: any) => ({ ...h, supplier: e.target.value }))} />
              </div>
            )}
            {showReason && (
              <div className="space-y-1.5">
                <Label className="text-[17px] font-semibold text-[#334155]">Reason</Label>
                <Input className={inventoryFieldClass} value={header.reason || ""} onChange={(e) => setHeader((h: any) => ({ ...h, reason: e.target.value }))} />
              </div>
            )}
            {title.includes("Adjustment") ? (
              <>
                <div className="space-y-1.5">
                  <Label className="text-[17px] font-semibold text-[#334155]">Stock Item</Label>
                  <Select value={header.stockItemId || ""} onValueChange={(v) => setHeader((h: any) => ({ ...h, stockItemId: v }))}>
                    <SelectTrigger className={inventorySelectTriggerClass}><SelectValue placeholder="Select item" /></SelectTrigger>
                    <SelectContent>{(items as any[]).map((it: any) => <SelectItem key={it.id} value={String(it.id)}>{it.code} — {it.name}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-[17px] font-semibold text-[#334155]">Actual Quantity</Label>
                  <Input type="number" className={inventoryFieldClass} value={header.actualQuantity || ""} onChange={(e) => setHeader((h: any) => ({ ...h, actualQuantity: e.target.value }))} />
                </div>
              </>
            ) : (
              <div className="space-y-2">
                <Label className="text-[17px] font-semibold text-[#334155]">Lines</Label>
                {lines.map((line, idx) => (
                  <div key={idx} className="flex gap-2 items-end">
                    <div className="flex-1 space-y-1.5">
                      <Select value={line.stockItemId} onValueChange={(v) => setLines((ls) => ls.map((l, i) => i === idx ? { ...l, stockItemId: v } : l))}>
                        <SelectTrigger className={inventorySelectTriggerClass}><SelectValue placeholder="Item" /></SelectTrigger>
                        <SelectContent>{(items as any[]).map((it: any) => <SelectItem key={it.id} value={String(it.id)}>{it.code} — {it.name}</SelectItem>)}</SelectContent>
                      </Select>
                    </div>
                    <div className="w-24 space-y-1.5">
                      <Input type="number" className={inventoryFieldClass} placeholder="Qty" value={line.quantity} onChange={(e) => setLines((ls) => ls.map((l, i) => i === idx ? { ...l, quantity: e.target.value } : l))} />
                    </div>
                    {showUnitCost && (
                      <div className="w-28 space-y-1.5">
                        <Input type="number" className={inventoryFieldClass} placeholder="Cost" value={line.unitCost} onChange={(e) => setLines((ls) => ls.map((l, i) => i === idx ? { ...l, unitCost: e.target.value } : l))} />
                      </div>
                    )}
                    <Button type="button" variant="ghost" size="icon" onClick={() => setLines((ls) => ls.filter((_, i) => i !== idx))} disabled={lines.length === 1}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                ))}
                <Button type="button" variant="outline" size="sm" onClick={() => setLines((ls) => [...ls, { stockItemId: "", quantity: "", unitCost: "" }])}>
                  <Plus className="h-4 w-4 mr-1" /> Add line
                </Button>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button className={inventoryCreateButtonClass} style={inventoryCreateButtonStyle} onClick={save} disabled={saving}>
              {saving ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function GoodsReceiptsPage() {
  return <TransactionPage title="Goods Receipt (GRN)" createLabel="New Goods Receipt" listFn={inventoryApi.getGoodsReceipts} createFn={inventoryApi.createGoodsReceipt} showUnitCost showSupplier />;
}
export function GoodsIssuesPage() {
  return <TransactionPage title="Goods Issue (GIN)" createLabel="New Goods Issue" listFn={inventoryApi.getGoodsIssues} createFn={inventoryApi.createGoodsIssue} showReason />;
}
export function AdjustmentsPage() {
  return <TransactionPage title="Stock Adjustment" createLabel="New Adjustment" listFn={inventoryApi.getAdjustments} createFn={inventoryApi.createAdjustment} showReason />;
}
