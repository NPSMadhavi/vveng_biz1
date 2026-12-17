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

export default function OpeningStockPage() {
  const { toast } = useToast();
  const [rows, setRows] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ warehouseId: "", stockItemId: "", quantity: "", unitCost: "", entryDate: new Date().toISOString().slice(0, 10), remarks: "" });
  const { data: items = [] } = useListStockItems({} as any);

  async function load() {
    try {
      const [os, wh] = await Promise.all([inventoryApi.getOpeningStock(), inventoryApi.getWarehouses()]);
      setRows(os); setWarehouses(wh);
    } catch (e: any) { toast({ title: "Error", description: e.message, variant: "destructive" }); }
  }
  useEffect(() => { load(); }, []);

  const { page, setPage, totalPages, paginatedItems } = usePagination(rows);

  async function save() {
    try {
      await inventoryApi.createOpeningStock({
        warehouseId: Number(form.warehouseId),
        stockItemId: Number(form.stockItemId),
        quantity: Number(form.quantity),
        unitCost: Number(form.unitCost) || 0,
        entryDate: form.entryDate,
        remarks: form.remarks,
      });
      toast({ title: "Saved", description: "Opening stock recorded." });
      setOpen(false); load();
    } catch (e: any) { toast({ title: "Error", description: e.message, variant: "destructive" }); }
  }

  return (
    <div className="space-y-6">
      <InventoryPageHeader
        title="Opening Stock"
        action={
          <Button
            onClick={() => setOpen(true)}
            className={cn("gap-2", inventoryCreateButtonClass)}
            style={inventoryCreateButtonStyle}
          >
            <Plus className="h-4 w-4" /> Add Opening Stock
          </Button>
        }
      />
      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-0">
                <th className={cn(inventoryThClass, "rounded-l-xl")}>Date</th>
                <th className={inventoryThClass}>Warehouse</th>
                <th className={inventoryThClass}>Item</th>
                <th className={cn(inventoryThClass, "text-right")}>Qty</th>
                <th className={cn(inventoryThClass, "text-right")}>Unit Cost</th>
                <th className={cn(inventoryThClass, "rounded-r-xl")} />
              </tr>
            </thead>
            <tbody>
              {paginatedItems.map((r) => (
                <tr key={r.id} className={inventoryTrClass}>
                  <td className="px-4 py-3.5">{r.entryDate}</td>
                  <td className="px-4 py-3.5">{r.warehouseName}</td>
                  <td className="px-4 py-3.5">{r.itemCode} — {r.itemName}</td>
                  <td className="px-4 py-3.5 text-right">{Number(r.quantity).toFixed(3)}</td>
                  <td className="px-4 py-3.5 text-right">{Number(r.unitCost).toFixed(2)}</td>
                  <td className="px-4 py-3.5 text-right">
                    <Button
                      size="icon"
                      variant="ghost"
                      onClick={async () => {
                        try {
                          await inventoryApi.deleteOpeningStock(r.id);
                          load();
                        } catch (e: any) {
                          toast({ title: "Error", description: e.message, variant: "destructive" });
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-destructive" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ManagementTableCard>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Opening Stock Entry</DialogTitle></DialogHeader>
          <div className="grid gap-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-[17px] font-semibold text-[#334155]">Warehouse</Label>
              <Select value={form.warehouseId} onValueChange={(v) => setForm((f) => ({ ...f, warehouseId: v }))}>
                <SelectTrigger className={inventorySelectTriggerClass}><SelectValue placeholder="Select warehouse" /></SelectTrigger>
                <SelectContent>{warehouses.map((w) => <SelectItem key={w.id} value={String(w.id)}>{w.code} — {w.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[17px] font-semibold text-[#334155]">Item</Label>
              <Select value={form.stockItemId} onValueChange={(v) => setForm((f) => ({ ...f, stockItemId: v }))}>
                <SelectTrigger className={inventorySelectTriggerClass}><SelectValue placeholder="Select item" /></SelectTrigger>
                <SelectContent>{items.filter((i: any) => i.type === "product").map((i: any) => <SelectItem key={i.id} value={String(i.id)}>{i.code} — {i.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-[17px] font-semibold text-[#334155]">Quantity</Label>
                <Input className={inventoryFieldClass} value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[17px] font-semibold text-[#334155]">Unit Cost</Label>
                <Input className={inventoryFieldClass} value={form.unitCost} onChange={(e) => setForm((f) => ({ ...f, unitCost: e.target.value }))} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[17px] font-semibold text-[#334155]">Date</Label>
              <Input type="date" className={inventoryFieldClass} value={form.entryDate} onChange={(e) => setForm((f) => ({ ...f, entryDate: e.target.value }))} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[17px] font-semibold text-[#334155]">Remarks</Label>
              <Input className={inventoryFieldClass} value={form.remarks} onChange={(e) => setForm((f) => ({ ...f, remarks: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button className={inventoryCreateButtonClass} style={inventoryCreateButtonStyle} onClick={save}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
