import { useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Calculator, Package } from "lucide-react";
import type { Asset } from "@shared/schema";
import { useAuth } from "@/contexts/auth-context";
import { cn } from "@/lib/utils";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter,
} from "@/components/ui/table";
import {
  ManagementEmptyState,
  ManagementPageHeader,
  ManagementTableCard,
  ManagementTableContainer,
} from "@/operations-8june/components/layout/ManagementPageUI";
import {
  buildDepreciationSchedule,
  calcAssetBookValues,
  formatAssetRegisterId,
  formatSgd,
} from "@/operations-8june/lib/asset-depreciation";
import { resolveAssetImageSrc } from "@/operations-8june/lib/asset-attachments";

function money(n: number) {
  const abs = Math.abs(n);
  const formatted = new Intl.NumberFormat("en-SG", {
    minimumFractionDigits: Number.isInteger(abs) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return `S$ ${formatted}`;
}

export default function AssetDepreciationPage() {
  const search = useSearch();
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const initialId = Number(params.get("assetId") || "") || null;
  const initialYear = Number(params.get("year") || "") || null;
  const [, setLocation] = useLocation();
  const { selectedCompany, isLoading: authLoading } = useAuth();
  const [assetId, setAssetId] = useState<number | null>(initialId);
  const [year, setYear] = useState<number | "all">(initialYear || "all");

  const { data: assets = [], isLoading } = useQuery<Asset[]>({
    queryKey: ["/api/assets"],
    enabled: !authLoading && !!selectedCompany,
  });

  const list = useMemo(() => {
    const all = Array.isArray(assets) ? assets : [];
    // Active schedule only — disposed assets stop future depreciation
    return all.filter((a) => {
      const s = String(a.status || "").toLowerCase();
      return s !== "disposed" && s !== "retired";
    });
  }, [assets]);
  const selected = list.find((a) => a.id === assetId) || list[0] || null;

  const books = useMemo(
    () => (selected ? calcAssetBookValues(selected) : null),
    [selected],
  );

  const usefulLifeLabel = useMemo(() => {
    if (!selected) return "—";
    const life = Number(selected.usefulLifeYears) || 0;
    const unit = String((selected as any).usefulLifeUnit || "Years");
    if (!life) return "—";
    return `${life} ${unit}`;
  }, [selected]);

  const methodLabel = useMemo(() => {
    const m = String(selected?.depreciationMethod || "Straight Line");
    return m.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }, [selected?.depreciationMethod]);

  const schedule = useMemo(
    () => (selected ? buildDepreciationSchedule(selected) : []),
    [selected],
  );

  const yearOptions = useMemo(() => {
    const years = Array.from(new Set(schedule.map((r) => r.year)));
    // Keep the year the user already chose, even if this asset has no schedule yet.
    if (typeof year === "number" && !years.includes(year)) years.push(year);
    years.sort((a, b) => a - b);
    return years;
  }, [schedule, year]);

  const filtered = useMemo(() => {
    if (year === "all") return schedule;
    return schedule.filter((r) => r.year === year);
  }, [schedule, year]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, r) => ({
        openingNbv: acc.openingNbv + (Number(r.openingNbv) || 0),
        depreciation: acc.depreciation + (Number(r.depreciation) || 0),
        closingNbv: acc.closingNbv + (Number(r.closingNbv) || 0),
      }),
      { openingNbv: 0, depreciation: 0, closingNbv: 0 }
    );
  }, [filtered]);

  function updateUrl(nextAssetId: number, nextYear: number | "all") {
    const qs = new URLSearchParams();
    qs.set("assetId", String(nextAssetId));
    if (nextYear !== "all") qs.set("year", String(nextYear));
    setLocation(`/assets/depreciation?${qs.toString()}`);
  }

  return (
    <div className="space-y-5 animate-in fade-in duration-300">
      <ManagementPageHeader
        title="Depreciation Schedule"
      />

      {/* Asset Details summary */}
      <section className="overflow-hidden rounded-[16px] border border-[#E2E8F0] bg-white shadow-sm">
        <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-[#EEF4FE] px-5 py-3">
          <Package className="h-4 w-4 text-[#2563EB]" />
          <h2 className="text-sm font-bold text-[#2563EB]">Asset Details</h2>
        </div>

        {!selected ? (
          <div className="p-8 text-center text-sm text-[#64748B]">
            Select an asset to view depreciation details.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1.35fr)_repeat(4,minmax(0,1fr))]">
            <div className="flex min-h-[96px] items-center gap-3.5 border-b border-[#E5E7EB] px-5 py-4 sm:border-r lg:border-b-0">
              {(() => {
                const src = resolveAssetImageSrc(
                  selected.id,
                  (selected as any).assetImage ?? (selected as any).asset_image,
                );
                return src ? (
                  <img
                    src={src}
                    alt={selected.type || "Asset"}
                    className="h-11 w-11 shrink-0 rounded-[12px] border border-[#E5E7EB] object-cover"
                  />
                ) : (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border border-[#DCE6FA] bg-[#EEF4FE] text-[#2563EB]">
                    <Package className="h-5 w-5 text-[#2563EB]" />
                  </div>
                );
              })()}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-bold leading-tight text-[#0F172A]">
                  {selected.type} – {formatAssetRegisterId(selected)}
                </p>
                <p className="mt-0.5 truncate text-xs text-[#64748B]">
                  {selected.category || "Office Equipment"}
                  {methodLabel ? ` · ${methodLabel}` : ""}
                  {selected.usefulLifeYears ? ` · ${selected.usefulLifeYears} yr` : ""}
                </p>
                <span className="mt-1.5 inline-flex items-center rounded-full bg-[#EAF8EF] px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap text-[#1E8E3E]">
                  Active Asset
                </span>
              </div>
            </div>

            {[
              { label: "Purchase Cost", value: money(books?.cost || 0) },
              { label: "Useful Life", value: usefulLifeLabel },
              { label: "Residual Value", value: money(books?.residual || 0) },
              { label: "Depreciation Method", value: methodLabel },
            ].map((item, idx, arr) => (
              <div
                key={item.label}
                className={cn(
                  "flex min-h-[96px] flex-col justify-center border-[#E5E7EB] px-5 py-4",
                  "border-b lg:border-b-0",
                  idx < arr.length - 1 && "lg:border-r",
                  idx % 2 === 0 && "sm:border-r",
                  idx === arr.length - 1 && "sm:border-r-0",
                )}
              >
                <p className="text-xs leading-none text-[#64748B]">{item.label}</p>
                <p className="mt-2 truncate text-[15px] font-bold leading-tight text-[#0F172A]">
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      <ManagementTableCard>
        <div className="flex flex-col gap-3 border-b border-[#E8EDF5] px-4 py-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-2 rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] px-3.5 py-2 text-sm font-semibold text-[#2563EB]">
              <Calculator className="h-4 w-4" />
              Schedule ({filtered.length})
            </span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Select
              value={selected ? String(selected.id) : undefined}
              onValueChange={(v) => {
                const id = Number(v);
                setAssetId(id);
                updateUrl(id, year);
              }}
            >
              <SelectTrigger className="h-10 w-full min-w-[220px] rounded-xl border border-[#BFDBFE] bg-[#EFF6FF] font-semibold text-[#2563EB] sm:w-[260px]">
                <SelectValue placeholder={isLoading ? "Loading..." : "Select asset"} />
              </SelectTrigger>
              <SelectContent>
                {list.map((a) => (
                  <SelectItem key={a.id} value={String(a.id)}>
                    {a.type} ({formatAssetRegisterId(a)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select
              value={year === "all" ? "all" : String(year)}
              onValueChange={(v) => {
                const next = v === "all" ? "all" : Number(v);
                setYear(next);
                if (selected) updateUrl(selected.id, next);
              }}
              disabled={!selected}
            >
              <SelectTrigger className="h-10 w-full min-w-[140px] rounded-xl border border-[#E5E7EB] bg-white sm:w-[150px]">
                <SelectValue placeholder="Select year" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Years</SelectItem>
                {yearOptions.map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {isLoading || authLoading ? (
          <p className="py-16 text-center text-sm text-[#6B7280]">Loading...</p>
        ) : !selected ? (
          <ManagementEmptyState
            title="No asset selected"
            description="Choose an asset to view its depreciation schedule."
          />
        ) : schedule.length === 0 ? (
          <ManagementEmptyState
            title="Schedule unavailable"
            description="Set Cost, Useful Life, and Depreciation Start Date on the asset to generate the schedule."
          />
        ) : filtered.length === 0 ? (
          <ManagementEmptyState
            title="No periods for this year"
            description="Select another year, or choose All Years."
          />
        ) : (
          <ManagementTableContainer>
            <Table className="w-full border-collapse">
              <TableHeader>
                <TableRow className="border-0 hover:bg-transparent">
                  {[
                    { label: "Period", align: "left" },
                    { label: "Opening NBV (S$)", align: "right" },
                    { label: "Depreciation (S$)", align: "right" },
                    { label: "Closing NBV (S$)", align: "right" },
                    { label: "Status", align: "left" },
                  ].map((col, index, arr) => (
                    <TableHead
                      key={col.label}
                      className={cn(
                        "h-12 border-0 bg-[#E8F0FE] px-4 text-base font-semibold text-[#1E3A8A]",
                        index === 0 && "rounded-l-xl",
                        index === arr.length - 1 && "rounded-r-xl",
                        col.align === "right" ? "text-right" : "text-left",
                      )}
                    >
                      {col.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.map((row) => (
                  <TableRow
                    key={row.periodKey}
                    className="border-b border-[#E8EDF5] bg-white hover:bg-[#F8FAFC]"
                  >
                    <TableCell className="px-4 py-3.5 text-left text-[16px] font-semibold text-[#334155]">
                      {row.periodLabel}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-right text-[16px] tabular-nums text-[#334155]">
                      {formatSgd(row.openingNbv)}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-right text-[16px] tabular-nums text-[#334155]">
                      {formatSgd(row.depreciation)}
                    </TableCell>
                    <TableCell className="px-4 py-3.5 text-right text-[16px] font-medium tabular-nums text-[#334155]">
                      {formatSgd(row.closingNbv)}
                    </TableCell>
                    <TableCell className="px-4 py-3.5">
                      {row.status === "posted" ? (
                        <span className="inline-flex rounded-full bg-[#DEF7EC] px-2.5 py-0.5 text-xs font-medium text-[#057A55]">
                          Posted
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-medium text-[#B45309]">
                          Calculated
                        </span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
              <TableFooter>
                <TableRow className="border-t border-[#BFDBFE] bg-[#EFF6FF] hover:bg-[#EFF6FF]">
                  <TableCell className="px-4 py-3.5 text-[16px] font-bold text-[#1E3A8A]">Total</TableCell>
                  <TableCell className="px-4 py-3.5 text-right text-[16px] font-bold tabular-nums text-[#1E3A8A]">
                    {formatSgd(totals.openingNbv)}
                  </TableCell>
                  <TableCell className="px-4 py-3.5 text-right text-[16px] font-bold tabular-nums text-[#1E3A8A]">
                    {formatSgd(totals.depreciation)}
                  </TableCell>
                  <TableCell className="px-4 py-3.5 text-right text-[16px] font-bold tabular-nums text-[#1E3A8A]">
                    {formatSgd(totals.closingNbv)}
                  </TableCell>
                  <TableCell />
                </TableRow>
              </TableFooter>
            </Table>
          </ManagementTableContainer>
        )}
      </ManagementTableCard>
    </div>
  );
}
