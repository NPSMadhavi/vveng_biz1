import { useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Building2, Users2, Search, CheckCircle2, MapPin, Plus } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { useGetSettings } from "@workspace/api-client-react";
import { isInternationalParty, isSameCountry } from "@/lib/countries";
import { isCompanyGstRegistered } from "@/lib/gst";
import { isGeneralParty, isManpowerParty } from "@/lib/party-usage";
import { cn } from "@/lib/utils";

interface DirectoryEntry {
  id: number;
  name: string;
  address: string | null;
  postalCode: string | null;
  country: string | null;
  contactPerson: string | null;
  contactEmail: string | null;
  phone: string | null;
  currency: string | null;
  gstRegistered: boolean;
  gstNo: string | null;
  usageType?: string | null;
  creditLimitEnabled?: boolean;
  creditLimit?: string | number | null;
  shipToAddress: string | null;
  quotationTerms: string | null;
  perHourAmount?: string | number | null;
  assignedEmployees?: { id: number; name?: string | null }[];
  isActive: boolean;
}

export interface PickedEntry {
  name: string;
  address: string;
  postalCode: string;
  contactPerson: string;
  contactEmail: string;
  phone: string;
  effectiveGstRate: number;
  /** True when party country differs from company country (SG vs Singapore treated as same). */
  isOverseas: boolean;
  gstNo: string;
  country: string;
  fullAddress: string;
  currency: string;
  shipToAddress: string;
  quotationTerms: string;
  creditLimitEnabled: boolean;
  creditLimit: number | null;
  perHourAmount: number | null;
  assignedEmployees: { id: number; name?: string | null }[];
}

interface DirectoryPickerButtonProps {
  type: "vendor" | "customer";
  onSelect: (entry: PickedEntry) => void;
  label?: string;
  className?: string;
}

const pickerModalShellClass = cn(
  "gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl",
  "shadow-[0_24px_64px_rgba(15,23,42,0.22)]",
  "[&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8",
  "[&>button]:items-center [&>button]:justify-center [&>button]:rounded-full",
  "[&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100",
  "[&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC] [&>button]:focus:ring-[#2B7BE8]/30",
);

async function fetchEntries(type: "vendor" | "customer", usage: "general" | "manpower"): Promise<DirectoryEntry[]> {
  const url = type === "vendor" ? "/api/vendors" : "/api/customers";
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) return [];
  const all: DirectoryEntry[] = await res.json();
  const active = all.filter(e => e.isActive !== false && e.name?.trim());
  const matches = usage === "manpower" ? isManpowerParty : isGeneralParty;
  return active.sort((a, b) => Number(matches(b)) - Number(matches(a)));
}

function buildFullAddress(entry: { address?: string | null; country?: string | null; postalCode?: string | null }): string {
  const address = (entry.address || "").trim();
  const country = (entry.country || "").trim();
  const postalCode = (entry.postalCode || "").trim();
  const lines: string[] = [];
  if (address) lines.push(address);
  const addressLower = address.toLowerCase();
  const cityParts: string[] = [];
  if (country && !addressLower.includes(country.toLowerCase())) cityParts.push(country);
  if (postalCode && !addressLower.includes(postalCode.toLowerCase())) cityParts.push(postalCode);
  if (cityParts.length > 0) lines.push(cityParts.join(" "));
  return lines.join("\n");
}

export function DirectoryPickerButton({ type, onSelect, label, className }: DirectoryPickerButtonProps) {
  const [location, setLocation] = useLocation();
  const usage = location.startsWith("/manpower/") ? "manpower" : "general";
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const { selectedCompany } = useAuth();
  const { data: settings } = useGetSettings({});
  const companyGstRate = settings?.gstRate ?? 9;
  const companyCountry = selectedCompany?.country ?? "";

  const queryKey = type === "vendor" ? "vendors" : "customers";

  const { data: entries = [] } = useQuery({
    queryKey: [queryKey, usage, "directory"],
    queryFn: () => fetchEntries(type, usage),
    enabled: open,
  });

  const filtered = entries.filter(e =>
    e.name.toLowerCase().includes(search.toLowerCase()) ||
    (e.country || "").toLowerCase().includes(search.toLowerCase()) ||
    (e.postalCode || "").includes(search) ||
    (e.address || "").toLowerCase().includes(search.toLowerCase())
  );

  function computeEffectiveGst(entry: { country?: string | null; gstRegistered?: boolean }): number {
    if (type === "vendor") {
      if (!entry.gstRegistered) return 0;
      if (isInternationalParty(entry.country, companyCountry)) return 0;
      return Number(companyGstRate) || 9;
    }
    if (!isCompanyGstRegistered(selectedCompany)) return 0;
    if (isInternationalParty(entry.country, companyCountry)) return 0;
    return Number(companyGstRate) || 9;
  }

  function toPickedEntry(entry: {
    name: string;
    address?: string | null;
    postalCode?: string | null;
    country?: string | null;
    contactPerson?: string | null;
    contactEmail?: string | null;
    phone?: string | null;
    currency?: string | null;
    gstRegistered?: boolean;
    gstNo?: string | null;
    creditLimitEnabled?: boolean;
    creditLimit?: string | number | null;
    shipToAddress?: string | null;
    quotationTerms?: string | null;
    perHourAmount?: string | number | null;
    assignedEmployees?: { id: number; name?: string | null }[];
  }): PickedEntry {
    const isOverseas = isInternationalParty(entry.country, companyCountry);
    const limitEnabled = !!entry.creditLimitEnabled;
    const parsedLimit = limitEnabled && entry.creditLimit != null && entry.creditLimit !== ""
      ? Number(entry.creditLimit)
      : NaN;
    return {
      name: entry.name,
      address: entry.address || "",
      postalCode: entry.postalCode || "",
      contactPerson: entry.contactPerson || "",
      contactEmail: entry.contactEmail || "",
      phone: entry.phone || "",
      effectiveGstRate: computeEffectiveGst(entry),
      isOverseas,
      gstNo: entry.gstNo || "",
      country: entry.country || "",
      fullAddress: buildFullAddress(entry),
      currency: entry.currency || "",
      shipToAddress: entry.shipToAddress || "",
      quotationTerms: entry.quotationTerms || "",
      creditLimitEnabled: limitEnabled,
      creditLimit: Number.isFinite(parsedLimit) && parsedLimit >= 0 ? parsedLimit : null,
      perHourAmount: entry.perHourAmount != null && entry.perHourAmount !== "" && Number.isFinite(Number(entry.perHourAmount))
        ? Number(entry.perHourAmount)
        : null,
      assignedEmployees: Array.isArray(entry.assignedEmployees) ? entry.assignedEmployees : [],
    };
  }

  function handlePick(entry: DirectoryEntry) {
    const picked = toPickedEntry(entry);
    onSelect(picked);
    setSearch("");
    setOpen(false);
    window.dispatchEvent(
      new CustomEvent("veda:directory-entry-selected", {
        detail: { type, entry: picked, raw: entry },
      })
    );
  }

  function goToCreatePage() {
    setOpen(false);
    setSearch("");
    setLocation(type === "vendor" ? "/vendors?vedaNew=1" : "/customers?vedaNew=1");
  }

  function handleClose(v: boolean) {
    if (!v) { setOpen(false); setSearch(""); }
    else setOpen(true);
  }

  const Icon = type === "vendor" ? Building2 : Users2;
  const btnLabel = label ?? (type === "vendor" ? "Pick from Vendors" : "Pick from Customers");
  const entityLabel = type === "vendor" ? "Vendor" : "Customer";

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className={cn(
          "h-7 shrink-0 gap-1.5 rounded-lg border border-[#BFDBFE] bg-white px-2.5 text-xs font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF] hover:text-[#2563EB]",
          className,
        )}
        onClick={() => setOpen(true)}
      >
        <Icon className="h-4 w-4" />
        {btnLabel}
      </Button>

      <Dialog open={open} onOpenChange={handleClose}>
        <DialogContent
          data-veda-picker={type}
          className={cn(pickerModalShellClass, "flex max-h-[min(72vh,calc(100dvh-2rem))] w-[calc(100%-1.5rem)] flex-col sm:max-w-md")}
        >
          <div className="relative shrink-0 overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-5 pb-4 pt-5">
            <div
              className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
              aria-hidden
            />
            <DialogHeader className="relative space-y-0 text-left">
              <div className="flex items-start gap-3 pr-10">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                  <Icon className="h-5 w-5" strokeWidth={2.1} />
                </span>
                <div className="min-w-0 pt-0.5">
                  <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                    Select {entityLabel}
                  </DialogTitle>
                  <DialogDescription className="mt-1 text-sm text-[#64748B]">
                    Search and pick a {entityLabel.toLowerCase()} from your directory
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>
          </div>

          <div className="flex shrink-0 gap-2 border-b border-[#EEF2F7] px-5 py-3">
            <div className="relative min-w-0 flex-1">
              <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
              <Input
                autoFocus
                placeholder="Search by name, address or postal code…"
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="h-11 rounded-xl border-[#E2E8F0] bg-white pl-10 text-[14px] text-[#0F172A] placeholder:text-[#94A3B8] shadow-none focus-visible:ring-[#3B82F6]/25"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              className="h-11 shrink-0 gap-1.5 rounded-xl border border-[#BFDBFE] bg-white px-3 text-sm font-semibold text-[#2563EB] shadow-[0_2px_8px_rgba(43,123,232,0.12)] hover:bg-[#F8FBFF]"
              onClick={goToCreatePage}
            >
              <Plus className="h-4 w-4" />
              New {entityLabel}
            </Button>
          </div>

          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto px-3 py-2.5">
            {filtered.length === 0 ? (
              <div className="py-10 text-center text-sm text-[#64748B]">
                <Icon className="mx-auto mb-2 h-8 w-8 text-[#CBD5E1]" />
                {entries.length === 0
                  ? `No active ${type}s in your directory.`
                  : "No matches found."}
                <div className="mt-3">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 gap-1.5 rounded-xl border border-[#BFDBFE] text-sm font-semibold text-[#2563EB] hover:bg-[#F8FBFF]"
                    onClick={goToCreatePage}
                  >
                    <Plus className="h-4 w-4" />
                    Create new {type}
                  </Button>
                </div>
              </div>
            ) : (
              filtered.map(entry => {
                const effectiveGst = computeEffectiveGst(entry);
                const isLocal = isSameCountry(entry.country, companyCountry);
                return (
                  <button
                    key={entry.id}
                    type="button"
                    data-picker-item
                    onClick={() => handlePick(entry)}
                    className="w-full rounded-xl border border-transparent px-3 py-2.5 text-left transition-colors hover:border-[#BFDBFE] hover:bg-[#EFF6FF]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[#0F172A]">{entry.name}</div>
                        {(entry.address || entry.postalCode) && (
                          <div className="mt-0.5 flex items-center gap-1 text-xs text-[#64748B]">
                            <MapPin className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">
                              {[entry.address, entry.postalCode].filter(Boolean).join(", ")}
                            </span>
                          </div>
                        )}
                        {entry.contactEmail && (
                          <div className="mt-0.5 text-xs text-[#94A3B8]">{entry.contactEmail}</div>
                        )}
                      </div>
                      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                        {entry.country && (
                          <Badge variant="outline" className="rounded-lg border-[#E2E8F0] bg-white text-xs font-medium text-[#475569]">
                            {entry.country}
                          </Badge>
                        )}
                        {entry.gstRegistered ? (
                          <Badge className={cn(
                            "rounded-lg text-xs font-medium",
                            isLocal
                              ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-100"
                              : "bg-orange-100 text-orange-700 hover:bg-orange-100",
                          )}>
                            <CheckCircle2 className="mr-1 h-2.5 w-2.5" />
                            GST {effectiveGst}%{!isLocal && " (overseas)"}
                          </Badge>
                        ) : (
                          <Badge className="rounded-lg bg-[#334155] text-xs font-medium text-white hover:bg-[#334155]">
                            No GST
                          </Badge>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
