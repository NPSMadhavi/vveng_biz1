import { useEffect, useState } from "react";
import { inventoryApi, exportCsv } from "@/lib/inventory-api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Download, Search } from "lucide-react";
import { usePagination } from "@/hooks/use-pagination";
import { cn } from "@/lib/utils";
import {
  InventoryPageHeader,
  ManagementTableCard,
  inventoryOutlineButtonClass,
  inventoryFieldClass,
  inventoryThClass,
  inventoryTrClass,
} from "./inventory-page-ui";

export default function MovementsPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [search, setSearch] = useState("");
  useEffect(() => { inventoryApi.getMovements(search ? { search } : undefined).then(setRows).catch(() => setRows([])); }, [search]);
  const { page, setPage, totalPages, paginatedItems } = usePagination(rows);
  return (
    <div className="space-y-6">
      <InventoryPageHeader
        title="Stock Movement History"
        action={
          <Button
            variant="outline"
            className={inventoryOutlineButtonClass}
            onClick={() => exportCsv("stock-movements.csv", rows)}
          >
            <Download className="h-4 w-4 text-[#2563EB]" /> Export CSV
          </Button>
        }
      />
      <div className="rounded-xl border border-[#E8EDF5] bg-white p-4 shadow-sm">
        <div className="relative max-w-sm">
          <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
          <Input
            placeholder="Search document, item..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={cn("pl-10", inventoryFieldClass)}
          />
        </div>
      </div>
      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-0">
                <th className={cn(inventoryThClass, "rounded-l-xl")}>Date</th>
                <th className={inventoryThClass}>Type</th>
                <th className={inventoryThClass}>Document</th>
                <th className={inventoryThClass}>Warehouse</th>
                <th className={inventoryThClass}>Item</th>
                <th className={cn(inventoryThClass, "text-right")}>In</th>
                <th className={cn(inventoryThClass, "text-right")}>Out</th>
                <th className={cn(inventoryThClass, "text-right")}>Balance</th>
                <th className={cn(inventoryThClass, "rounded-r-xl")}>User</th>
              </tr>
            </thead>
            <tbody>
              {paginatedItems.map((r) => (
                <tr key={r.id} className={inventoryTrClass}>
                  <td className="px-4 py-3.5">{new Date(r.movementDate).toLocaleDateString()}</td>
                  <td className="px-4 py-3.5"><Badge variant="outline">{r.transactionType}</Badge></td>
                  <td className="px-4 py-3.5 font-mono">{r.documentNumber}</td>
                  <td className="px-4 py-3.5">{r.warehouseName}</td>
                  <td className="px-4 py-3.5">{r.itemCode}</td>
                  <td className="px-4 py-3.5 text-right text-green-600">{Number(r.quantityIn) || "-"}</td>
                  <td className="px-4 py-3.5 text-right text-red-600">{Number(r.quantityOut) || "-"}</td>
                  <td className="px-4 py-3.5 text-right font-medium">{Number(r.balance).toFixed(3)}</td>
                  <td className="px-4 py-3.5">{r.username || "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ManagementTableCard>
    </div>
  );
}
