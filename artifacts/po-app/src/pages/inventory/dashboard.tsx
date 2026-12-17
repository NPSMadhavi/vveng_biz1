import { useEffect, useState } from "react";
import { inventoryApi } from "@/lib/inventory-api";
import { Badge } from "@/components/ui/badge";
import { Package, Warehouse, AlertTriangle, TrendingDown, ArrowDownToLine, ArrowUpFromLine } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  InventoryPageHeader,
  InventoryKpiCard,
  InventorySectionCard,
  inventoryThClass,
  inventoryTrClass,
} from "./inventory-page-ui";

export default function InventoryDashboard() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    inventoryApi.getDashboard()
      .then(setData)
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="p-8 text-[#6B7280]">Loading dashboard...</div>;
  if (!data) return <div className="p-8 text-destructive">Failed to load inventory dashboard.</div>;

  const cards = [
    { label: "Total Warehouses", value: data.totalWarehouses, icon: Warehouse, tone: "blue" as const },
    { label: "Total Items", value: data.totalItems, icon: Package, tone: "blue" as const },
    { label: "Stock Value", value: `$${Number(data.totalStockValue || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}`, icon: Package, tone: "green" as const },
    { label: "Low Stock", value: data.lowStock, icon: AlertTriangle, tone: "orange" as const },
    { label: "Out of Stock", value: data.outOfStock, icon: TrendingDown, tone: "red" as const },
    { label: "Near Reorder", value: data.nearReorder, icon: AlertTriangle, tone: "orange" as const },
    { label: "Today's Receipts", value: data.todayReceipts, icon: ArrowDownToLine, tone: "green" as const },
    { label: "Today's Issues", value: data.todayIssues, icon: ArrowUpFromLine, tone: "purple" as const },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      <InventoryPageHeader title="Inventory Dashboard" />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map((c) => (
          <InventoryKpiCard
            key={c.label}
            label={c.label}
            value={c.value}
            icon={c.icon}
            tone={c.tone}
          />
        ))}
      </div>

      <InventorySectionCard title="Recent Movements" contentClassName="p-0">
        {!data.recentMovements?.length ? (
          <p className="px-5 py-8 text-sm text-[#6B7280]">No movements yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-0">
                  <th className={cn(inventoryThClass, "rounded-l-xl")}>Date</th>
                  <th className={inventoryThClass}>Type</th>
                  <th className={inventoryThClass}>Document</th>
                  <th className={inventoryThClass}>Item</th>
                  <th className={inventoryThClass}>Warehouse</th>
                  <th className={cn(inventoryThClass, "text-right")}>In</th>
                  <th className={cn(inventoryThClass, "rounded-r-xl text-right")}>Out</th>
                </tr>
              </thead>
              <tbody>
                {data.recentMovements.map((m: any) => (
                  <tr key={m.id} className={inventoryTrClass}>
                    <td className="px-4 py-3.5">{new Date(m.movementDate).toLocaleDateString()}</td>
                    <td className="px-4 py-3.5"><Badge variant="outline">{m.transactionType}</Badge></td>
                    <td className="px-4 py-3.5 font-mono">{m.documentNumber}</td>
                    <td className="px-4 py-3.5">{m.itemCode}</td>
                    <td className="px-4 py-3.5">{m.warehouseName}</td>
                    <td className="px-4 py-3.5 text-right text-green-600">{Number(m.quantityIn) || "-"}</td>
                    <td className="px-4 py-3.5 text-right text-red-600">{Number(m.quantityOut) || "-"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </InventorySectionCard>
    </div>
  );
}
