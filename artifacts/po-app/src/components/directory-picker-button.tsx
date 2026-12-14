import { useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { Building2, Users2, Search, CheckCircle2, MapPin, Plus } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { useGetSettings } from "@workspace/api-client-react";
import { VendorCreateDialog } from "@/components/vendor-create-dialog";
import { CustomerCreateDialog } from "@/components/customer-create-dialog";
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
  const [location] = useLocation();
  const usage = location.startsWith("/manpower/") ? "manpower" : "general";
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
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
      // Vendor transactions: calculate GST only when the supplier itself is GST-registered (and domestic)
      if (!entry.gstRegistered) return 0;
      if (isInternationalParty(entry.country, companyCountry)) return 0;
      return Number(companyGstRate) || 9;
    }
    // Sales/Customer transactions: calculate GST only when the company itself is GST-registered
    if (!isCompanyGstRegistered(selectedCompany)) return 0;
    // Overseas / export customer → 0% GST (zero-rated)
    if (isInternationalParty(entry.country, companyCountry)) return 0;
    // Domestic (same country or country not set) → company GST rate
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

  function handleOpenCreate() {
    setOpen(false);
    setSearch("");
    setCreateDialogOpen(true);
  }

  function handleClose(v: boolean) {
    if (!v) { setOpen(false); setSearch(""); }
    else setOpen(true);
  }

  // Called when a new vendor/customer is successfully created via the full dialog
  function handleCreated(entry: {
    name: string; address?: string | null; postalCode?: string | null;
    country?: string | null; contactPerson?: string | null; contactEmail?: string | null;
    phone?: string | null; currency?: string | null; gstRegistered?: boolean; gstNo?: string | null;
    creditLimitEnabled?: boolean; creditLimit?: string | number | null;
    shipToAddress?: string | null; quotationTerms?: string | null;
    perHourAmount?: string | number | null;
    assignedEmployees?: { id: number; name?: string | null }[];
  }) {
    const picked = toPickedEntry(entry);
    onSelect(picked);
    window.dispatchEvent(
      new CustomEvent("veda:directory-entry-selected", {
        detail: { type, entry: picked, raw: entry },
      })
    );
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
        className={cn("h-5 shrink-0 gap-1 px-1.5 text-[10px] leading-none", className)}
        onClick={() => setOpen(true)}
      >
        <Icon className="h-2.5 w-2.5" />
        {btnLabel}
      </Button>

      <Dialog open={open} onOpenChange={handleClose}>
        <DialogContent data-veda-picker={type} className="max-w-md max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Icon className="h-4 w-4" />
              Select {entityLabel}
            </DialogTitle>
          </DialogHeader>

          <div className="flex gap-2 mt-1">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input
                autoFocus
                placeholder={`Search by name, address or postal code…`}
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="pl-8 h-9 text-sm"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 text-xs whitespace-nowrap"
              onClick={handleOpenCreate}
            >
              <Plus className="h-3.5 w-3.5" />
              New {entityLabel}
            </Button>
          </div>

          <div className="flex-1 overflow-y-auto mt-2 space-y-1 min-h-0">
            {filtered.length === 0 ? (
              <div className="text-center py-10 text-muted-foreground text-sm">
                <Icon className="h-8 w-8 mx-auto mb-2 opacity-30" />
                {entries.length === 0
                  ? `No active ${type}s in your directory.`
                  : "No matches found."}
                <div className="mt-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5 text-xs"
                    onClick={handleOpenCreate}
                  >
                    <Plus className="h-3.5 w-3.5" />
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
                    className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-accent transition-colors border border-transparent hover:border-border"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-medium text-sm truncate">{entry.name}</div>
                        {(entry.address || entry.postalCode) && (
                          <div className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                            <MapPin className="h-2.5 w-2.5 shrink-0" />
                            <span className="truncate">
                              {[entry.address, entry.postalCode].filter(Boolean).join(", ")}
                            </span>
                          </div>
                        )}
                        {entry.contactEmail && (
                          <div className="text-xs text-muted-foreground">{entry.contactEmail}</div>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        {entry.country && (
                          <Badge variant="outline" className="text-xs font-normal">{entry.country}</Badge>
                        )}
                        {entry.gstRegistered ? (
                          <Badge className={isLocal ? "bg-emerald-100 text-emerald-800 hover:bg-emerald-100 text-xs" : "bg-orange-100 text-orange-700 hover:bg-orange-100 text-xs"}>
                            <CheckCircle2 className="h-2.5 w-2.5 mr-1" />
                            GST {effectiveGst}%{!isLocal && " (overseas)"}
                          </Badge>
                        ) : (
                          <Badge variant="secondary" className="text-xs">No GST</Badge>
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

      {type === "vendor" ? (
        <VendorCreateDialog
          open={createDialogOpen}
          onOpenChange={setCreateDialogOpen}
          onSuccess={handleCreated}
          usageType={usage}
        />
      ) : (
        <CustomerCreateDialog
          open={createDialogOpen}
          onOpenChange={setCreateDialogOpen}
          onSuccess={handleCreated}
          usageType={usage}
        />
      )}
    </>
  );
}
