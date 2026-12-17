import { useEffect, useState } from "react";
import { inventoryApi, exportCsv } from "@/lib/inventory-api";
import { Button } from "@/components/ui/button";
import { Download } from "lucide-react";
import { usePagination } from "@/hooks/use-pagination";
import { cn } from "@/lib/utils";
import {
  InventoryPageHeader,
  ManagementTableCard,
  inventoryOutlineButtonClass,
  inventoryThClass,
  inventoryTrClass,
} from "./inventory-page-ui";

export default function LedgerPage() {
  const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { inventoryApi.getLedger().then(setRows).catch(() => setRows([])); }, []);
  const { page, setPage, totalPages, paginatedItems } = usePagination(rows);
  return (
    <div className="space-y-6">
      <InventoryPageHeader
        title="Stock Ledger"
        action={
          <Button
            variant="outline"
            className={inventoryOutlineButtonClass}
            onClick={() => exportCsv("stock-ledger.csv", rows)}
          >
            <Download className="h-4 w-4 text-[#2563EB]" /> Export CSV
          </Button>
        }
      />
      <ManagementTableCard pagination={{ page, totalPages, onPageChange: setPage }}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-0">
                <th className={cn(inventoryThClass, "rounded-l-xl")}>Item ID</th>
                <th className={cn(inventoryThClass, "text-right")}>Opening</th>
                <th className={cn(inventoryThClass, "text-right")}>Received</th>
                <th className={cn(inventoryThClass, "text-right")}>Issued</th>
                <th className={cn(inventoryThClass, "text-right")}>Trans In</th>
                <th className={cn(inventoryThClass, "text-right")}>Trans Out</th>
                <th className={cn(inventoryThClass, "text-right")}>Adj In</th>
                <th className={cn(inventoryThClass, "text-right")}>Adj Out</th>
                <th className={cn(inventoryThClass, "rounded-r-xl text-right")}>Closing</th>
              </tr>
            </thead>
            <tbody>
              {paginatedItems.map((r) => (
                <tr key={r.stockItemId} className={inventoryTrClass}>
                  <td className="px-4 py-3.5 font-mono">#{r.stockItemId}</td>
                  <td className="px-4 py-3.5 text-right">{r.opening.toFixed(3)}</td>
                  <td className="px-4 py-3.5 text-right">{r.received.toFixed(3)}</td>
                  <td className="px-4 py-3.5 text-right">{r.issued.toFixed(3)}</td>
                  <td className="px-4 py-3.5 text-right">{r.transferredIn.toFixed(3)}</td>
                  <td className="px-4 py-3.5 text-right">{r.transferredOut.toFixed(3)}</td>
                  <td className="px-4 py-3.5 text-right">{r.adjustedIn.toFixed(3)}</td>
                  <td className="px-4 py-3.5 text-right">{r.adjustedOut.toFixed(3)}</td>
                  <td className="px-4 py-3.5 text-right font-bold">{r.closing.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </ManagementTableCard>
    </div>
  );
}
