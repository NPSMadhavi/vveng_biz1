import { useEffect, useMemo, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { Asset } from "@shared/schema";
import { useAuth } from "@/contexts/auth-context";
import { useToast } from "@/hooks/use-toast";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow, TableFooter,
} from "@/components/ui/table";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { DatePicker } from "@/operations-8june/components/ui/date-picker";
import {
  Package, Pencil, List, Calculator, Clock,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { resolveAssetImageSrc } from "@/operations-8june/lib/asset-attachments";
import {
  buildDepreciationSchedule,
  calcAssetBookValues,
  formatAssetRegisterId,
  formatSgd,
  resolveAssetDisposalTypeKey,
} from "@/operations-8june/lib/asset-depreciation";
import { apiRequest, parseApiResponse } from "@/operations-8june/lib/queryClient";

const DISPOSAL_TYPES = [
  { value: "sale", label: "Sale" },
  { value: "scrap", label: "Scrap" },
  { value: "write_off", label: "Damaged" },
  { value: "donation", label: "Donation" },
] as const;

function money(n: number) {
  const abs = Math.abs(n);
  const formatted = new Intl.NumberFormat("en-SG", {
    minimumFractionDigits: Number.isInteger(abs) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(abs);
  return `S$ ${formatted}`;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function todayDate() {
  return new Date();
}

function toIsoDate(d: Date | undefined) {
  if (!d || Number.isNaN(d.getTime())) return "";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseIsoToDate(value?: string | null): Date | undefined {
  const s = String(value || "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined;
  const d = new Date(`${s}T00:00:00`);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function parseMoneyFromDesc(desc: string, label: string): number | null {
  const escaped = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const patterns = [
    new RegExp(`${escaped}:\\s*S\\$\\s*([\\d,]+(?:\\.\\d+)?)`, "i"),
    new RegExp(`${escaped}:\\s*SGD\\s*([\\d,]+(?:\\.\\d+)?)`, "i"),
    new RegExp(`${escaped}:\\s*([\\d,]+(?:\\.\\d+)?)`, "i"),
  ];
  for (const re of patterns) {
    const m = desc.match(re);
    if (!m) continue;
    const n = parseFloat(m[1].replace(/,/g, ""));
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function parseRemarksFromDesc(desc: string): string {
  const m = String(desc || "").match(/Remarks:\s*(.+?)(?:\s*·\s*JE#|$)/i);
  return m?.[1]?.trim() || "";
}

function parseUrlSaleAmount(raw: string | null): string {
  if (raw == null || raw === "") return "";
  const n = parseFloat(String(raw).replace(/,/g, ""));
  return Number.isFinite(n) ? n.toFixed(2) : "";
}

export default function AssetDisposalPage() {
  const search = useSearch();
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const initialId = Number(params.get("assetId") || "") || null;
  const isEditMode = params.get("mode") === "edit";
  const urlDisposalDate = params.get("disposalDate");
  const urlDisposalType = params.get("disposalType");
  const urlSaleAmount = params.get("saleAmount");
  const urlRemarks = params.get("remarks");
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { selectedCompany, isLoading: authLoading } = useAuth();

  const [assetId, setAssetId] = useState<number | null>(initialId);
  const [disposalDate, setDisposalDate] = useState<Date | undefined>(
    () => parseIsoToDate(urlDisposalDate) || todayDate(),
  );
  const [disposalType, setDisposalType] = useState(() => urlDisposalType || "sale");
  const [saleAmount, setSaleAmount] = useState(() => parseUrlSaleAmount(urlSaleAmount));
  const [remarks, setRemarks] = useState(() => urlRemarks || "");
  const [reportOpen, setReportOpen] = useState(false);
  const [saleEdited, setSaleEdited] = useState(() => Boolean(parseUrlSaleAmount(urlSaleAmount)));
  const [editPrefillDone, setEditPrefillDone] = useState(false);

  const { data: assets = [], isLoading } = useQuery<Asset[]>({
    queryKey: ["/api/assets"],
    enabled: !authLoading && !!selectedCompany,
  });

  const activeAssets = useMemo(() => {
    const list = Array.isArray(assets) ? assets : [];
    return list.filter((a) => {
      const s = String(a.status || "").toLowerCase();
      return s !== "retired" && s !== "disposed";
    });
  }, [assets]);

  const disposedAssets = useMemo(() => {
    const list = Array.isArray(assets) ? assets : [];
    return list.filter((a) => {
      const s = String(a.status || "").toLowerCase();
      return s === "retired" || s === "disposed";
    });
  }, [assets]);

  const selected = useMemo(() => {
    const list = Array.isArray(assets) ? assets : [];
    if (assetId != null) {
      const found = list.find((a) => a.id === assetId);
      if (found) return found;
    }
    if (isEditMode) return disposedAssets[0] || null;
    return activeAssets[0] || null;
  }, [assets, activeAssets, disposedAssets, assetId, isEditMode]);

  const selectableAssets = useMemo(() => {
    if (isEditMode && selected) return [selected];
    return activeAssets;
  }, [isEditMode, selected, activeAssets]);

  // Keep form in sync when navigating from Disposal Report (query string carries prior values)
  useEffect(() => {
    setAssetId(initialId);
    setEditPrefillDone(false);
    if (!isEditMode) return;

    const fromUrlSale = parseUrlSaleAmount(urlSaleAmount);
    if (fromUrlSale) {
      setSaleAmount(fromUrlSale);
      setSaleEdited(true);
    } else {
      setSaleEdited(false);
    }
    if (urlDisposalType) setDisposalType(urlDisposalType);
    const fromUrlDate = parseIsoToDate(urlDisposalDate);
    if (fromUrlDate) setDisposalDate(fromUrlDate);
    if (urlRemarks != null) setRemarks(urlRemarks);
  }, [initialId, isEditMode, search, urlSaleAmount, urlDisposalType, urlDisposalDate, urlRemarks]);

  // Prefill any missing fields from the disposed asset record
  useEffect(() => {
    if (!isEditMode || !selected || editPrefillDone) return;
    const status = String(selected.status || "").toLowerCase();
    if (status !== "disposed" && status !== "retired") return;

    const desc = String((selected as any).description || "");
    const dateRaw =
      String((selected as any).disposalDate || (selected as any).disposal_date || "").slice(0, 10) ||
      (desc.match(/Disposed on (\d{4}-\d{2}-\d{2})/i)?.[1] ?? "");
    const parsedDate = parseIsoToDate(dateRaw);
    if (parsedDate && !urlDisposalDate) setDisposalDate(parsedDate);

    const typeKey = resolveAssetDisposalTypeKey(selected);
    if (typeKey && !urlDisposalType) setDisposalType(typeKey);

    const saleFromCol = parseFloat(
      String((selected as any).disposalSaleAmount ?? (selected as any).disposal_sale_amount ?? ""),
    );
    const saleFromDesc = parseMoneyFromDesc(desc, "Sale amount");
    const resolvedSale = Number.isFinite(saleFromCol)
      ? saleFromCol
      : saleFromDesc != null
        ? saleFromDesc
        : null;
    if (resolvedSale != null && !parseUrlSaleAmount(urlSaleAmount)) {
      setSaleAmount(resolvedSale.toFixed(2));
      setSaleEdited(true);
    }
    const remarksFromDesc = parseRemarksFromDesc(desc);
    if (remarksFromDesc && !urlRemarks) setRemarks(remarksFromDesc);
    setEditPrefillDone(true);
  }, [isEditMode, selected, editPrefillDone, urlDisposalDate, urlDisposalType, urlSaleAmount, urlRemarks]);

  const asOf = disposalDate && !Number.isNaN(disposalDate.getTime()) ? disposalDate : new Date();

  const books = useMemo(
    () => (selected ? calcAssetBookValues(selected, asOf) : null),
    [selected, asOf],
  );

  useEffect(() => {
    if (!books || saleEdited || isEditMode) return;
    setSaleAmount(books.nbv > 0 ? books.nbv.toFixed(2) : "");
  }, [books, selected?.id, saleEdited, isEditMode]);

  const schedule = useMemo(
    () => (selected ? buildDepreciationSchedule(selected, asOf) : []),
    [selected, asOf],
  );

  const yearHistory = useMemo(() => {
    const byYear = new Map<number, { depreciation: number; bookValue: number }>();
    for (const row of schedule) {
      const prev = byYear.get(row.year) || { depreciation: 0, bookValue: 0 };
      prev.depreciation = round2(prev.depreciation + row.depreciation);
      prev.bookValue = row.closingNbv;
      byYear.set(row.year, prev);
    }
    return Array.from(byYear.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([year, v], idx) => ({
        label: `Year ${idx + 1}`,
        year,
        depreciation: v.depreciation,
        bookValue: round2(v.bookValue + (books?.residual || 0)),
      }));
  }, [schedule, books?.residual]);

  const sale = Math.max(0, parseFloat(saleAmount) || 0);
  const cost = books?.cost || 0;
  const accDep = books?.accDep || 0;
  const nbv = books?.nbv || 0;
  const gainLoss = round2(sale - nbv);
  const isGain = gainLoss >= 0;
  const gainLossAbs = Math.abs(gainLoss);

  const journalLines = useMemo(() => {
    const lines: { account: string; debit: number; credit: number }[] = [];
    if (sale > 0) lines.push({ account: "Bank", debit: sale, credit: 0 });
    if (accDep > 0) lines.push({ account: "Accumulated Depreciation", debit: accDep, credit: 0 });
    if (!isGain && gainLossAbs > 0) {
      lines.push({ account: "Loss on Disposal", debit: gainLossAbs, credit: 0 });
    }
    if (isGain && gainLossAbs > 0) {
      lines.push({ account: "Gain on Disposal", debit: 0, credit: gainLossAbs });
    }
    const assetLabel = selected
      ? `Fixed Asset – ${selected.type || "Asset"}`
      : "Fixed Asset";
    if (cost > 0) lines.push({ account: assetLabel, debit: 0, credit: cost });
    return lines;
  }, [sale, accDep, isGain, gainLossAbs, cost, selected]);

  const journalTotals = useMemo(() => {
    return journalLines.reduce(
      (acc, l) => ({ debit: round2(acc.debit + l.debit), credit: round2(acc.credit + l.credit) }),
      { debit: 0, credit: 0 },
    );
  }, [journalLines]);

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

  const imageSrc = selected
    ? resolveAssetImageSrc(selected.id, (selected as any).assetImage ?? (selected as any).asset_image)
    : "";

  const postMutation = useMutation({
    mutationFn: async () => {
      if (!selected) throw new Error("Select an asset to dispose.");
      if (!disposalDate) throw new Error("Disposal date is required.");
      if (!disposalType) throw new Error("Disposal type is required.");
      if (disposalType === "sale" && sale <= 0) throw new Error("Sale amount is required for a sale.");

      const method = isEditMode ? "PUT" : "POST";
      const res = await apiRequest(method, `/api/assets/${selected.id}/dispose`, {
        disposalDate: toIsoDate(disposalDate),
        disposalType,
        saleAmount: sale,
        remarks: remarks.trim() || undefined,
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || (isEditMode ? "Failed to update disposal" : "Failed to post disposal"));
      }
      return parseApiResponse(json);
    },
    onSuccess: () => {
      toast({
        title: isEditMode ? "Disposal updated" : "Disposal posted",
        description: isEditMode
          ? `${selected?.type || "Asset"} disposal details have been saved.`
          : `${selected?.type || "Asset"} status updated on the Fixed Asset Register.`,
      });
      queryClient.invalidateQueries({ queryKey: ["/api/assets"] });
      if (isEditMode) {
        setLocation("/assets/disposal-report");
        return;
      }
      setSaleAmount("");
      setRemarks("");
      setAssetId(null);
      setSaleEdited(false);
    },
    onError: (err: Error) => {
      toast({
        title: isEditMode ? "Update failed" : "Disposal failed",
        description: err.message,
        variant: "destructive",
      });
    },
  });

  return (
    <div className="space-y-5 animate-in fade-in duration-300 pb-16">
      {/* Page header */}
      <div className="flex flex-wrap items-center justify-between gap-4 py-1">
        <h1 className="text-[32px] font-bold leading-tight tracking-tight text-[#1E3A8A]">
          Fixed Asset Disposal
        </h1>
        <Select
          value={selected ? String(selected.id) : undefined}
          disabled={isEditMode}
          onValueChange={(v) => {
            setAssetId(Number(v));
            setSaleEdited(false);
            setLocation(`/assets/disposal?assetId=${v}`);
          }}
        >
          <SelectTrigger className="w-[260px] h-10 rounded-[12px] border-2 border-[#2563EB] bg-[#EEF4FE] text-sm font-semibold text-[#1E3A8A] shadow-[0_0_0_3px_rgba(37,99,235,0.18)] hover:bg-[#E4EDFD] focus:ring-2 focus:ring-[#2563EB] disabled:opacity-90">
            <SelectValue placeholder={isEditMode ? "Disposed asset" : "Select asset to dispose"} />
          </SelectTrigger>
          <SelectContent>
            {selectableAssets.map((a) => (
              <SelectItem key={a.id} value={String(a.id)}>
                {a.type} – {formatAssetRegisterId(a)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Asset Details — aligned 5-column summary */}
      <section className="overflow-hidden rounded-[16px] border border-[#E2E8F0] bg-white shadow-sm">
        <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-[#EEF4FE] px-5 py-3">
          <Package className="h-4 w-4 text-[#2563EB]" />
          <h2 className="text-sm font-bold text-[#2563EB]">Asset Details</h2>
        </div>

        {!selected ? (
          <div className="p-8 text-center text-sm text-[#64748B]">
            {isEditMode
              ? "Disposed asset not found. Open Edit again from the Asset Disposal Report."
              : "Please select an asset to dispose from the dropdown above."}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(220px,1.35fr)_repeat(4,minmax(0,1fr))]">
            <div className="flex min-h-[96px] items-center gap-3.5 border-b border-[#E5E7EB] px-5 py-4 sm:border-r lg:border-b-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] border border-[#DCE6FA] bg-[#EEF4FE] text-[#2563EB]">
                <Package className="h-5 w-5 text-[#2563EB]" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-bold leading-tight text-[#0F172A]">
                  {selected.type} – {formatAssetRegisterId(selected)}
                </p>
                <p className="mt-0.5 truncate text-xs text-[#64748B]">
                  {selected.category || "Office Equipment"}
                </p>
                <span
                  className={cn(
                    "mt-1.5 inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap",
                    isEditMode
                      ? "bg-[#EEF2FF] text-[#4F46E5]"
                      : "bg-[#EAF8EF] text-[#1E8E3E]",
                  )}
                >
                  {isEditMode ? "Disposed Asset" : "Active Asset"}
                </span>
              </div>
            </div>

            {[
              { label: "Purchase Cost", value: money(cost) },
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

      {/* Main 2-column layout */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Disposal Information Card */}
        <section className="overflow-hidden rounded-[16px] border border-[#E2E8F0] bg-white shadow-sm flex flex-col">
          <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-[#EEF4FE] px-5 py-3">
            <Pencil className="h-4 w-4 text-[#2563EB]" />
            <h2 className="text-sm font-bold text-[#2563EB]">Disposal Information</h2>
          </div>
          <div className="p-5 space-y-4 flex-1">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-[#0F172A] flex items-center gap-1">
                  Disposal Date <span className="text-red-500">*</span>
                </Label>
                <DatePicker
                  date={disposalDate}
                  setDate={(d) => setDisposalDate(d || undefined)}
                  className="h-11 rounded-[12px] border-[#DCE4F2] bg-[#F4F7FC] text-sm text-[#111827] shadow-none hover:bg-[#F4F7FC] w-full"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-[#0F172A] flex items-center gap-1">
                  Disposal Type <span className="text-red-500">*</span>
                </Label>
                <Select value={disposalType} onValueChange={setDisposalType}>
                  <SelectTrigger className="h-11 rounded-[12px] border-[#DCE4F2] bg-[#F4F7FC] text-sm text-[#111827]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DISPOSAL_TYPES.map((t) => (
                      <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-[#0F172A] flex items-center gap-1">
                  Sale Amount (S$) <span className="text-red-500">*</span>
                </Label>
                <Input
                  inputMode="decimal"
                  className="h-11 rounded-[12px] border-[#DCE4F2] bg-[#F4F7FC] text-sm text-[#111827] placeholder:!text-[#8598B2]"
                  value={saleAmount}
                  onChange={(e) => {
                    setSaleEdited(true);
                    setSaleAmount(e.target.value.replace(/[^0-9.]/g, ""));
                  }}
                  placeholder="0.00"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-sm font-semibold text-[#0F172A]">
                  Remarks <span className="text-[#8598B2] font-normal">(Optional)</span>
                </Label>
                <Input
                  className="h-11 rounded-[12px] border-[#DCE4F2] bg-[#F4F7FC] text-sm text-[#111827] placeholder:!text-[#8598B2]"
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="e.g. Sold to ABC Trading Co."
                />
              </div>
            </div>
          </div>
        </section>

        {/* Journal Entries Preview */}
        <section className="overflow-hidden rounded-[16px] border border-[#E2E8F0] bg-white shadow-sm flex flex-col">
          <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-[#EEF4FE] px-5 py-3">
            <List className="h-4 w-4 text-[#2563EB]" />
            <h2 className="text-sm font-bold text-[#2563EB]">Journal Entries Preview</h2>
          </div>
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-white">
                  <th className="px-5 py-3 text-left font-bold text-[#0F172A]">Account</th>
                  <th className="px-5 py-3 text-right font-bold text-[#0F172A]">Debit (S$)</th>
                  <th className="px-5 py-3 text-right font-bold text-[#0F172A]">Credit (S$)</th>
                </tr>
              </thead>
              <tbody>
                {journalLines.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-5 py-8 text-center text-[#94A3B8]">
                      Select an asset to preview journal entries.
                    </td>
                  </tr>
                ) : (
                  journalLines.map((line) => (
                    <tr key={line.account} className="border-b border-[#F1F5F9]">
                      <td className="px-5 py-3 font-medium text-[#334155]">{line.account}</td>
                      <td className="px-5 py-3 text-right tabular-nums text-[#334155]">
                        {line.debit > 0 ? formatSgd(line.debit).replace(/^S\$\s*/, "") : "—"}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums text-[#334155]">
                        {line.credit > 0 ? formatSgd(line.credit).replace(/^S\$\s*/, "") : "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              {journalLines.length > 0 && (
                <tfoot>
                  <tr className="border-t border-[#E2E8F0] bg-white font-bold">
                    <td className="px-5 py-3 font-bold text-[#334155]">Total</td>
                    <td className="px-5 py-3 text-right font-bold tabular-nums text-[#334155]">
                      {formatSgd(journalTotals.debit).replace(/^S\$\s*/, "")}
                    </td>
                    <td className="px-5 py-3 text-right font-bold tabular-nums text-[#334155]">
                      {formatSgd(journalTotals.credit).replace(/^S\$\s*/, "")}
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </section>
      </div>

      {/* Bottom 2-column layout: Calculation Summary + Depreciation History */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Calculation Summary Card */}
        <section className="overflow-hidden rounded-[16px] border border-[#E2E8F0] bg-white shadow-sm flex flex-col">
          <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-[#EEF4FE] px-5 py-3">
            <Calculator className="h-4 w-4 text-[#2563EB]" />
            <h2 className="text-sm font-bold text-[#2563EB]">Calculation Summary</h2>
          </div>
          <div className="p-5 space-y-3.5 flex-1 flex flex-col justify-between">
            <div className="space-y-3">
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#64748B]">Accumulated Depreciation (till date)</span>
                <span className="font-bold tabular-nums text-[#0F172A]">{money(accDep)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#64748B]">Net Book Value</span>
                <span className="font-bold tabular-nums text-[#0F172A]">{money(nbv)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-[#64748B]">Sale Amount</span>
                <span className="font-bold tabular-nums text-[#0F172A]">{money(sale)}</span>
              </div>
            </div>

            {/* Loss / Gain / Break Even Banner */}
            <div
              className={cn(
                "flex items-center justify-between rounded-[12px] p-4 mt-2 w-full",
                gainLoss > 0
                  ? "bg-[#DCFCE7] text-[#16A34A]"
                  : "bg-[#FEE4E2] text-[#DC2626]"
              )}
            >
              <span className="text-sm font-bold">
                {gainLoss > 0 ? "Gain on Disposal" : "Loss on Disposal"}
              </span>
              <span className="text-base font-bold tabular-nums">
                {money(gainLossAbs || 0)}
              </span>
            </div>
          </div>
        </section>

        {/* Depreciation History (for reference) */}
        <section className="overflow-hidden rounded-[16px] border border-[#E2E8F0] bg-white shadow-sm flex flex-col">
          <div className="flex items-center gap-2 border-b border-[#E2E8F0] bg-[#EEF4FE] px-5 py-3">
            <Clock className="h-4 w-4 text-[#2563EB]" />
            <h2 className="text-sm font-bold text-[#2563EB]">Depreciation History (for reference)</h2>
          </div>
          <div className="overflow-x-auto flex-1 max-h-[220px]">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-white">
                  <th className="px-5 py-2.5 text-left font-semibold text-[#64748B]">Year</th>
                  <th className="px-5 py-2.5 text-center font-semibold text-[#64748B]">Depreciation</th>
                  <th className="px-5 py-2.5 text-right font-semibold text-[#64748B]">Book Value</th>
                </tr>
              </thead>
              <tbody>
                {yearHistory.length === 0 ? (
                  <tr>
                    <td colSpan={3} className="px-5 py-6 text-center text-[#94A3B8]">
                      No depreciation history yet.
                    </td>
                  </tr>
                ) : (
                  yearHistory.map((row) => (
                    <tr key={row.year} className="border-b border-[#F1F5F9]">
                      <td className="px-5 py-2 text-[#334155] font-medium">{row.label}</td>
                      <td className="px-5 py-2 text-center tabular-nums text-[#334155]">{money(row.depreciation)}</td>
                      <td className="px-5 py-2 text-right tabular-nums text-[#334155]">{money(row.bookValue)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Action Buttons — match Employees Create form Cancel / Save */}
      <div className="flex w-full items-center justify-end gap-3 pt-2">
        <button
          type="button"
          onClick={() => setLocation(isEditMode ? "/assets/disposal-report" : "/assets")}
          className="h-11 rounded-xl border-2 border-[#CBD5E1] bg-white px-6 text-[17px] font-semibold text-[#334155] shadow-sm transition-colors hover:border-[#94A3B8] hover:bg-[#F8FAFC]"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={!selected || postMutation.isPending || isLoading}
          onClick={() => postMutation.mutate()}
          className="h-11 min-w-[100px] rounded-xl border-0 px-6 text-base font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] transition-opacity hover:opacity-95 disabled:opacity-50"
          style={{
            backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
            backgroundColor: "#2B7BE8",
          }}
        >
          {postMutation.isPending ? "Saving..." : "Save"}
        </button>
      </div>
    </div>
  );
}
