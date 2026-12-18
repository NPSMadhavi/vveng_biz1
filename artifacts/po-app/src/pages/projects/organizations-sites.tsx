import { useState, useEffect } from "react";
import { useSearch } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Building2, MapPin, Layers, Plus, Pencil, Trash2, ChevronLeft, ChevronRight,
  Search, Users2, Info, Check, UserSearch, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/contexts/auth-context";
import { cn } from "@/lib/utils";

// ── Types ─────────────────────────────────────────────────────────────────────

type Org = {
  id: number;
  name: string;
  code?: string | null;
  customerId?: number | null;
  customerName?: string | null;
  contactEmail?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  notes?: string | null;
  siteCount: number;
};

type Site = {
  id: number;
  name: string;
  address?: string | null;
  contactName?: string | null;
  contactPhone?: string | null;
  levelCount: number;
};

type Level = {
  id: number;
  name: string;
};

type Customer = {
  id: number;
  name: string;
  contactEmail?: string | null;
  contactPerson?: string | null;
  phone?: string | null;
};

type Worksite = {
  id: number;
  customerId: number | null;
  name: string;
  address?: string | null;
};

// ── Helpers ───────────────────────────────────────────────────────────────────

async function apiFetch<T>(url: string, opts?: RequestInit): Promise<T> {
  const res = await fetch(url, { credentials: "include", ...opts });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as any).error || res.statusText);
  }
  return res.json();
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function OrganizationsSitesPage() {
  const { selectedCompany } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [selectedOrgId, setSelectedOrgId] = useState<number | null>(null);
  const [selectedSite, setSelectedSite] = useState<Site | null>(null);
  const [orgSearch, setOrgSearch] = useState("");

  const [orgModal, setOrgModal] = useState<{ open: boolean; editing: Org | null }>({ open: false, editing: null });
  // The assistant drives this page by its address (also when the page is already open):
  // ?vedaNew=1 opens the New Organization dialog ("create a new project"); ?vedaOrg=<id> opens
  // that existing organization ("open Prem organization"), as a click on its row does.
  const search = useSearch();
  const [pendingOrgId, setPendingOrgId] = useState<number | null>(null);
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(search);
    let changed = false;
    if (params.get("vedaNew") === "1") {
      setOrgModal({ open: true, editing: null });
      params.delete("vedaNew");
      changed = true;
    }
    const orgId = Number(params.get("vedaOrg"));
    if (Number.isInteger(orgId) && orgId > 0) {
      setOrgModal({ open: false, editing: null });
      setOrgSearch("");
      setPendingOrgId(orgId);
      // The edit can finish while this page is unmounted and its list is cached.
      void qc.invalidateQueries({ queryKey: ["/api/organizations", selectedCompany?.id], exact: true });
      params.delete("vedaOrg");
      changed = true;
    }
    if (!changed) return;
    const qs = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  }, [search, qc, selectedCompany?.id]);
  const [chooseCustomerOpen, setChooseCustomerOpen] = useState(false);
  const [siteModal, setSiteModal] = useState<{ open: boolean; editing: Site | null }>({ open: false, editing: null });
  const [levelModal, setLevelModal] = useState<{ open: boolean; editing: Level | null }>({ open: false, editing: null });

  useEffect(() => { setSelectedSite(null); }, [selectedOrgId]);

  // The assistant changed an organization, site or level: show the new values without a reload.
  useEffect(() => {
    const refresh = () => {
      void qc.invalidateQueries({ queryKey: ["/api/organizations"] });
      void qc.invalidateQueries({ queryKey: ["/api/sites"] });
    };
    window.addEventListener("veda:organizations-changed", refresh);
    return () => window.removeEventListener("veda:organizations-changed", refresh);
  }, [qc]);

  const { data: orgs = [], isLoading: orgsLoading, isFetching: refreshingOrgs } = useQuery<Org[]>({
    queryKey: ["/api/organizations", selectedCompany?.id],
    queryFn: () => apiFetch("/api/organizations"),
    enabled: !!selectedCompany,
  });
  // Use the current query row so a refetch also updates the Sites heading.
  const selectedOrg = orgs.find(o => Number(o.id) === selectedOrgId) ?? null;
  useEffect(() => {
    if (pendingOrgId == null || refreshingOrgs) return;
    const org = orgs.find((o) => Number(o.id) === pendingOrgId);
    if (!org) return;
    setSelectedOrgId(pendingOrgId);
    document.getElementById(`organization-row-${pendingOrgId}`)?.scrollIntoView({ block: "nearest" });
    setPendingOrgId(null);
  }, [pendingOrgId, orgs, refreshingOrgs]);

  const { data: sites = [], isLoading: sitesLoading } = useQuery<Site[]>({
    queryKey: ["/api/organizations", selectedOrg?.id, "sites"],
    queryFn: () => apiFetch(`/api/organizations/${selectedOrg!.id}/sites`),
    enabled: !!selectedOrg,
  });

  const { data: levels = [], isLoading: levelsLoading } = useQuery<Level[]>({
    queryKey: ["/api/sites", selectedSite?.id, "levels"],
    queryFn: () => apiFetch(`/api/sites/${selectedSite!.id}/levels`),
    enabled: !!selectedSite,
  });

  const { data: customers = [] } = useQuery<Customer[]>({
    queryKey: ["/api/customers", selectedCompany?.id],
    queryFn: () => apiFetch("/api/customers"),
    enabled: !!selectedCompany,
  });

  const { data: worksites = [] } = useQuery<Worksite[]>({
    queryKey: ["/api/worksites", selectedCompany?.id],
    queryFn: () => apiFetch("/api/worksites"),
    enabled: !!selectedCompany && chooseCustomerOpen,
  });

  const saveOrg = useMutation({
    mutationFn: (data: any) =>
      orgModal.editing
        ? apiFetch(`/api/organizations/${orgModal.editing!.id}`, {
            method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
          })
        : apiFetch("/api/organizations", {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
          }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/organizations", selectedCompany?.id] });
      setOrgModal({ open: false, editing: null });
      toast({ title: orgModal.editing ? "Organization updated" : "Organization created" });
    },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const importCustomer = useMutation({
    mutationFn: async (customer: Customer) => {
      const customerSites = worksites.filter((w) => Number(w.customerId) === customer.id);
      const org = await apiFetch<{ id: number }>("/api/organizations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: customer.name,
          customerId: customer.id,
          contactEmail: customer.contactEmail || null,
          contactName: customer.contactPerson || null,
          contactPhone: customer.phone || null,
        }),
      });
      for (const site of customerSites) {
        await apiFetch(`/api/organizations/${org.id}/sites`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: site.name || "Site",
            address: site.address || null,
          }),
        });
      }
      return { org, siteCount: customerSites.length };
    },
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ["/api/organizations", selectedCompany?.id] });
      setChooseCustomerOpen(false);
      toast({
        title: "Organization created",
        description: result.siteCount
          ? `${result.siteCount} site${result.siteCount === 1 ? "" : "s"} brought across.`
          : undefined,
      });
    },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const deleteOrg = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/organizations/${id}`, { method: "DELETE" }),
    onSuccess: (_, id) => {
      qc.invalidateQueries({ queryKey: ["/api/organizations", selectedCompany?.id] });
      if (selectedOrg?.id === id) setSelectedOrgId(null);
      toast({ title: "Organization deleted" });
    },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const saveSite = useMutation({
    mutationFn: (data: any) =>
      siteModal.editing
        ? apiFetch(`/api/organizations/${selectedOrg!.id}/sites/${siteModal.editing!.id}`, {
            method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
          })
        : apiFetch(`/api/organizations/${selectedOrg!.id}/sites`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
          }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/organizations", selectedOrg?.id, "sites"] });
      qc.invalidateQueries({ queryKey: ["/api/organizations", selectedCompany?.id] });
      setSiteModal({ open: false, editing: null });
      toast({ title: siteModal.editing ? "Site updated" : "Site created" });
    },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const deleteSite = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/organizations/${selectedOrg!.id}/sites/${id}`, { method: "DELETE" }),
    onSuccess: (_, id) => {
      qc.invalidateQueries({ queryKey: ["/api/organizations", selectedOrg?.id, "sites"] });
      qc.invalidateQueries({ queryKey: ["/api/organizations", selectedCompany?.id] });
      if (selectedSite?.id === id) setSelectedSite(null);
      toast({ title: "Site deleted" });
    },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const saveLevel = useMutation({
    mutationFn: (data: any) =>
      levelModal.editing
        ? apiFetch(`/api/sites/${selectedSite!.id}/levels/${levelModal.editing!.id}`, {
            method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
          })
        : apiFetch(`/api/sites/${selectedSite!.id}/levels`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
          }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/sites", selectedSite?.id, "levels"] });
      qc.invalidateQueries({ queryKey: ["/api/organizations", selectedOrg?.id, "sites"] });
      setLevelModal({ open: false, editing: null });
      toast({ title: levelModal.editing ? "Level updated" : "Level created" });
    },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const deleteLevel = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/sites/${selectedSite!.id}/levels/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["/api/sites", selectedSite?.id, "levels"] });
      qc.invalidateQueries({ queryKey: ["/api/organizations", selectedOrg?.id, "sites"] });
      toast({ title: "Level deleted" });
    },
    onError: (e: any) => toast({ title: e.message, variant: "destructive" }),
  });

  const filteredOrgs = orgs.filter((o) =>
    !orgSearch || o.name.toLowerCase().includes(orgSearch.toLowerCase()) ||
    (o.code?.toLowerCase().includes(orgSearch.toLowerCase())) ||
    (o.customerName?.toLowerCase().includes(orgSearch.toLowerCase())),
  );

  const totalSites = orgs.reduce((sum, o) => sum + (Number(o.siteCount) || 0), 0);
  const totalLevels = selectedSite ? levels.length : 0;

  const summaryCards: { label: string; value: number; icon: LucideIcon }[] = [
    { label: "Organizations", value: orgs.length, icon: Building2 },
    { label: "Sites", value: totalSites, icon: MapPin },
    { label: "Levels", value: totalLevels, icon: Layers },
  ];

  return (
    <div className="flex h-full flex-col bg-transparent">
      <div className="bg-transparent pb-2 pt-1">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-[28px] font-bold tracking-tight text-[#1E3A8A]">
              Organizations &amp; Sites
            </h1>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="outline"
              className="h-10 gap-1.5 rounded-xl border-[#BFDBFE] bg-white px-4 font-semibold text-[#2B7BE8] shadow-sm hover:bg-[#EEF3FB]"
              onClick={() => setOrgModal({ open: true, editing: null })}
            >
              <Plus className="h-4 w-4" />
              New Organization
            </Button>
            <Button
              className="h-10 gap-1.5 rounded-xl border-0 px-4 font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
              style={{
                backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                backgroundColor: "#2B7BE8",
                borderColor: "transparent",
              }}
              onClick={() => {
                if (customers.length === 0) {
                  toast({ title: "No organizations found", description: "Add a customer/organization first, then choose them here." });
                  return;
                }
                setChooseCustomerOpen(true);
              }}
            >
              <UserSearch className="h-4 w-4" />
              Choose Existing Organization
            </Button>
          </div>
        </div>
      </div>

      <div className="flex flex-1 flex-col gap-4 overflow-hidden pb-2 pt-3">
        <div className="grid shrink-0 grid-cols-1 gap-4 sm:grid-cols-3">
          {summaryCards.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.label}
                className="relative overflow-hidden rounded-2xl border border-[#E2E9F5] bg-white px-5 py-4 shadow-[0_4px_16px_rgba(43,123,232,0.06)]"
              >
                <div
                  className="pointer-events-none absolute -bottom-6 -right-4 h-24 w-36 opacity-80"
                  style={{
                    background:
                      "radial-gradient(60% 80% at 70% 40%, rgba(43,123,232,0.16) 0%, transparent 70%)",
                  }}
                />
                <div className="relative flex items-center gap-3">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#E8F1FC] text-[#2B7BE8]">
                    <Icon className="h-5 w-5" strokeWidth={2.1} />
                  </span>
                  <div>
                    <p className="text-[12px] font-semibold uppercase tracking-wide text-[#7B8BA5]">
                      {card.label}
                    </p>
                    <p className="text-[26px] font-bold leading-none tracking-tight text-[#0F1C33]">
                      {card.value}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Organizations */}
          <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[#E2E9F5] bg-white shadow-[0_4px_16px_rgba(43,123,232,0.05)]">
            <div className="flex items-center gap-2 border-b border-[#EEF3FB] px-4 py-3.5">
              <span className="font-semibold text-[#0F1C33]">Organizations</span>
              <span className="rounded-full bg-[#E8F1FC] px-2 py-0.5 text-[11px] font-bold text-[#2B7BE8]">
                {orgs.length}
              </span>
            </div>

            <div className="border-b border-[#F1F5F9] px-3 py-2.5">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#94A3B8]" />
                <Input
                  placeholder="Search by name, code or contact..."
                  className="h-9 rounded-xl border-[#D6E4F5] bg-[#F8FAFD] pl-9 text-sm focus-visible:ring-[#2B7BE8]/25"
                  value={orgSearch}
                  onChange={(e) => setOrgSearch(e.target.value)}
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto">
              {orgsLoading ? (
                <div className="flex h-24 items-center justify-center text-sm text-[#94A3B8]">Loading…</div>
              ) : filteredOrgs.length === 0 ? (
                <div className="flex h-28 flex-col items-center justify-center gap-1">
                  <Building2 className="h-8 w-8 text-[#BFDBFE]" />
                  <p className="text-sm text-[#94A3B8]">No organizations yet</p>
                </div>
              ) : (
                filteredOrgs.map((org) => (
                  <div
                    key={org.id}
                    id={`organization-row-${org.id}`}
                    className={cn(
                      "flex cursor-pointer items-center justify-between border-b border-[#F1F5F9] px-4 py-3 transition-colors",
                      selectedOrg?.id === org.id ? "bg-[#EAF3FF]" : "hover:bg-[#F8FBFF]",
                    )}
                    onClick={() => { setPendingOrgId(null); setSelectedOrgId(Number(org.id)); }}
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E8F1FC] text-[#2B7BE8]">
                        <Building2 className="h-3.5 w-3.5" strokeWidth={2.2} />
                      </span>
                      <div className="min-w-0">
                        <p data-veda-selected-id={!refreshingOrgs && selectedOrg?.id === org.id ? org.id : undefined}
                           className="truncate text-sm font-semibold text-[#0F1C33]">{org.name}</p>
                        <p className="truncate text-xs text-[#64748B]">
                          {org.siteCount} site{org.siteCount !== 1 ? "s" : ""} · 0 assets
                          {org.customerName ? ` · Organization: ${org.customerName}` : ""}
                        </p>
                      </div>
                    </div>
                    <div className="ml-2 flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-[#2B7BE8] transition-colors hover:bg-[#DBEAFE]"
                        onClick={(e) => { e.stopPropagation(); setOrgModal({ open: true, editing: org }); }}
                        title="Edit"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-[#2B7BE8] transition-colors hover:bg-red-50 hover:text-red-500"
                        onClick={(e) => { e.stopPropagation(); if (confirm(`Delete "${org.name}"?`)) deleteOrg.mutate(org.id); }}
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {filteredOrgs.length > 0 && (
              <div className="flex items-center justify-between border-t border-[#E2E9F5] px-4 py-2.5 text-xs text-[#64748B]">
                <span>{filteredOrgs.length} record{filteredOrgs.length !== 1 ? "s" : ""}</span>
                <div className="flex items-center gap-1">
                  <ChevronLeft className="h-4 w-4" />
                  <span>1 / 1</span>
                  <ChevronRight className="h-4 w-4" />
                </div>
              </div>
            )}
          </div>

          {/* Sites */}
          <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[#E2E9F5] bg-white shadow-[0_4px_16px_rgba(43,123,232,0.05)]">
            <div className="flex items-center justify-between border-b border-[#EEF3FB] px-4 py-3.5">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#0F1C33]">
                  {selectedOrg ? `Sites — ${selectedOrg.name}` : "Sites"}
                </span>
                {sites.length > 0 && (
                  <span className="rounded-full bg-[#E8F1FC] px-2 py-0.5 text-[11px] font-bold text-[#2B7BE8]">
                    {sites.length}
                  </span>
                )}
              </div>
              {selectedOrg && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 text-xs text-[#2B7BE8] hover:bg-[#EEF3FB]"
                  onClick={() => setSiteModal({ open: true, editing: null })}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Site
                </Button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto">
              {!selectedOrg ? (
                <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-3 px-4 text-center">
                  <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#E8F1FC] text-[#2B7BE8]">
                    <MapPin className="h-7 w-7" strokeWidth={1.8} />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[#334155]">Select an organization</p>
                    <p className="mt-1 text-xs text-[#94A3B8]">Sites belong to one organization.</p>
                  </div>
                </div>
              ) : sitesLoading ? (
                <div className="flex h-24 items-center justify-center text-sm text-[#94A3B8]">Loading…</div>
              ) : sites.length === 0 ? (
                <div className="flex h-full min-h-[180px] flex-col items-center justify-center gap-2 px-4">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E8F1FC] text-[#2B7BE8]">
                    <MapPin className="h-6 w-6" />
                  </span>
                  <p className="text-sm text-[#94A3B8]">No sites yet</p>
                  <Button
                    size="sm"
                    className="gap-1 border-0 text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
                    style={{
                      backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                      backgroundColor: "#2B7BE8",
                    }}
                    onClick={() => setSiteModal({ open: true, editing: null })}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add first site
                  </Button>
                </div>
              ) : (
                sites.map((site) => (
                  <div
                    key={site.id}
                    className={cn(
                      "flex cursor-pointer items-center justify-between border-b border-[#F1F5F9] px-4 py-3 transition-colors",
                      selectedSite?.id === site.id ? "bg-[#EAF3FF]" : "hover:bg-[#F8FBFF]",
                    )}
                    onClick={() => setSelectedSite(site)}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#0F1C33]">{site.name}</p>
                      {site.address && (
                        <p className="truncate text-xs text-[#64748B]">{site.address}</p>
                      )}
                      <p className="text-xs text-[#94A3B8]">
                        {site.levelCount} level{site.levelCount !== 1 ? "s" : ""}
                      </p>
                    </div>
                    <div className="ml-2 flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-[#2B7BE8] hover:bg-[#DBEAFE]"
                        onClick={(e) => { e.stopPropagation(); setSiteModal({ open: true, editing: site }); }}
                        title="Edit"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-[#2B7BE8] hover:bg-red-50 hover:text-red-500"
                        onClick={(e) => { e.stopPropagation(); if (confirm(`Delete site "${site.name}"?`)) deleteSite.mutate(site.id); }}
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Levels */}
          <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[#E2E9F5] bg-white shadow-[0_4px_16px_rgba(43,123,232,0.05)]">
            <div className="flex items-center justify-between border-b border-[#EEF3FB] px-4 py-3.5">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-[#0F1C33]">Levels</span>
                {levels.length > 0 && (
                  <span className="rounded-full bg-[#E8F1FC] px-2 py-0.5 text-[11px] font-bold text-[#2B7BE8]">
                    {levels.length}
                  </span>
                )}
              </div>
              {selectedSite && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 gap-1 text-xs text-[#2B7BE8] hover:bg-[#EEF3FB]"
                  onClick={() => setLevelModal({ open: true, editing: null })}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Level
                </Button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto">
              {!selectedSite ? (
                <div className="flex h-full min-h-[220px] flex-col items-center justify-center gap-3 px-4 text-center">
                  <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#E8F1FC] text-[#2B7BE8]">
                    <Layers className="h-7 w-7" strokeWidth={1.8} />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-[#334155]">Select a site</p>
                    <p className="mt-1 text-xs text-[#94A3B8]">Levels are optional floors or zones inside a site.</p>
                  </div>
                </div>
              ) : levelsLoading ? (
                <div className="flex h-24 items-center justify-center text-sm text-[#94A3B8]">Loading…</div>
              ) : levels.length === 0 ? (
                <div className="flex h-full min-h-[180px] flex-col items-center justify-center gap-2 px-4">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E8F1FC] text-[#2B7BE8]">
                    <Layers className="h-6 w-6" />
                  </span>
                  <p className="text-sm text-[#94A3B8]">No levels yet</p>
                  <Button
                    size="sm"
                    className="gap-1 border-0 text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95"
                    style={{
                      backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                      backgroundColor: "#2B7BE8",
                    }}
                    onClick={() => setLevelModal({ open: true, editing: null })}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add level
                  </Button>
                </div>
              ) : (
                levels.map((level) => (
                  <div
                    key={level.id}
                    className="flex items-center justify-between border-b border-[#F1F5F9] px-4 py-3 hover:bg-[#F8FBFF]"
                  >
                    <span className="text-sm font-semibold text-[#0F1C33]">{level.name}</span>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-[#2B7BE8] hover:bg-[#DBEAFE]"
                        onClick={() => setLevelModal({ open: true, editing: level })}
                        title="Edit"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-[#2B7BE8] hover:bg-red-50 hover:text-red-500"
                        onClick={() => { if (confirm(`Delete level "${level.name}"?`)) deleteLevel.mutate(level.id); }}
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      <OrgModal
        open={orgModal.open}
        editing={orgModal.editing}
        customers={customers}
        onClose={() => setOrgModal({ open: false, editing: null })}
        onSave={(data) => saveOrg.mutate(data)}
        saving={saveOrg.isPending}
      />

      <ChooseExistingCustomerModal
        open={chooseCustomerOpen}
        customers={customers}
        orgs={orgs}
        worksites={worksites}
        onClose={() => setChooseCustomerOpen(false)}
        onUse={(customer) => importCustomer.mutate(customer)}
        saving={importCustomer.isPending}
      />

      <SiteModal
        open={siteModal.open}
        editing={siteModal.editing}
        onClose={() => setSiteModal({ open: false, editing: null })}
        onSave={(data) => saveSite.mutate(data)}
        saving={saveSite.isPending}
      />

      <LevelModal
        open={levelModal.open}
        editing={levelModal.editing}
        onClose={() => setLevelModal({ open: false, editing: null })}
        onSave={(data) => saveLevel.mutate(data)}
        saving={saveLevel.isPending}
      />
    </div>
  );
}

// ── Field helpers ─────────────────────────────────────────────────────────────

const orgFieldLabelClass = "text-[13px] font-semibold text-[#334155]";
const orgInputClass =
  "h-11 rounded-xl border-[#E2E8F0] bg-white px-3 text-[14px] text-[#0F172A] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25";

const modalShellClass = cn(
  "gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl",
  "shadow-[0_24px_64px_rgba(15,23,42,0.22)]",
  "[&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8",
  "[&>button]:items-center [&>button]:justify-center [&>button]:rounded-full",
  "[&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100",
  "[&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC] [&>button]:focus:ring-[#3B82F6]/30",
);

// ── OrgModal ──────────────────────────────────────────────────────────────────

function OrgModal({
  open, editing, customers, onClose, onSave, saving,
}: {
  open: boolean;
  editing: Org | null;
  customers: Customer[];
  onClose: () => void;
  onSave: (data: any) => void;
  saving: boolean;
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [customerId, setCustomerId] = useState("none");
  const [contactEmail, setContactEmail] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (open) {
      setName(editing?.name ?? "");
      setCode(editing?.code ?? "");
      setCustomerId(editing?.customerId ? String(editing.customerId) : "none");
      setContactEmail(editing?.contactEmail ?? "");
      setContactName(editing?.contactName ?? "");
      setContactPhone(editing?.contactPhone ?? "");
      setNotes(editing?.notes ?? "");
    }
  }, [open, editing]);

  useEffect(() => {
    if (customerId && customerId !== "none" && !editing && !name) {
      const cust = customers.find((c) => String(c.id) === customerId);
      if (cust) setName(cust.name);
    }
  }, [customerId, customers, editing, name]);

  const submit = () => {
    if (!name.trim()) return;
    onSave({
      name: name.trim(),
      code: code.trim() || null,
      customerId: customerId !== "none" ? Number(customerId) : null,
      contactEmail: contactEmail.trim() || null,
      contactName: contactName.trim() || null,
      contactPhone: contactPhone.trim() || null,
      notes: notes.trim() || null,
    });
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className={cn(modalShellClass, "sm:max-w-[560px]")}>
        <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
          <div
            className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
            aria-hidden
          />
          <DialogHeader className="relative space-y-0 text-left">
            <div className="flex items-start gap-3 pr-10">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                <Building2 className="h-5 w-5" strokeWidth={2.1} />
              </span>
              <div className="min-w-0 pt-0.5">
                <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                  {editing ? "Edit Organization" : "New Organization"}
                </DialogTitle>
                <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                  {editing
                    ? "Update organization details in your system"
                    : "Add a new organization to your system"}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className={orgFieldLabelClass}>
                Organization <span className="text-[#EF4444]">*</span>
              </Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter organization name"
                autoFocus
                className={orgInputClass}
              />
            </div>
            <div className="space-y-1.5">
              <Label className={orgFieldLabelClass}>Code</Label>
              <Input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Enter code"
                className={orgInputClass}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className={orgFieldLabelClass}>Linked Organization</Label>
            <Select value={customerId} onValueChange={setCustomerId}>
              <SelectTrigger className={cn(orgInputClass, "focus:ring-0")}>
                <SelectValue placeholder="Not linked" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not linked</SelectItem>
                {customers.map((c) => (
                  <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="flex items-start gap-1.5 pt-0.5 text-[12px] text-[#64748B]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#3B82F6]" strokeWidth={2.2} />
              Optional. Selecting a linked organization fills the Organization field if it is empty.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className={orgFieldLabelClass}>Contact Email</Label>
              <Input
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
                type="email"
                placeholder="Enter contact email"
                className={orgInputClass}
              />
            </div>
            <div className="space-y-1.5">
              <Label className={orgFieldLabelClass}>Contact Person</Label>
              <Input
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Enter contact person"
                className={orgInputClass}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className={orgFieldLabelClass}>Contact Number</Label>
            <Input
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="Enter contact number"
              className={orgInputClass}
            />
          </div>

          <div className="space-y-1.5">
            <Label className={orgFieldLabelClass}>Internal Notes</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              placeholder="Enter internal notes (optional)"
              className="min-h-[84px] resize-y rounded-xl border-[#E2E8F0] px-3 py-2.5 text-[14px] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25"
            />
          </div>
        </div>

        <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 text-[17px] font-semibold text-[#334155] hover:bg-[#F8FAFC]"
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="h-10 rounded-xl border-0 px-5 text-[14px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95 disabled:opacity-50"
            style={{
              backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
              backgroundColor: "#2B7BE8",
              borderColor: "transparent",
            }}
            onClick={submit}
            disabled={saving}
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── Choose Existing Customer Modal ────────────────────────────────────────────

function ChooseExistingCustomerModal({
  open,
  customers,
  orgs,
  worksites,
  onClose,
  onUse,
  saving,
}: {
  open: boolean;
  customers: Customer[];
  orgs: Org[];
  worksites: Worksite[];
  onClose: () => void;
  onUse: (customer: Customer) => void;
  saving: boolean;
}) {
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);

  useEffect(() => {
    if (open) {
      setSearch("");
      setSelectedId(null);
    }
  }, [open]);

  const linkedCustomerIds = new Set(
    orgs.map((o) => o.customerId).filter((id): id is number => id != null),
  );

  const filtered = customers.filter((c) =>
    !search.trim() || c.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  const selected = customers.find((c) => c.id === selectedId) || null;
  const selectedSiteCount = selected
    ? worksites.filter((w) => Number(w.customerId) === selected.id).length
    : 0;
  const selectedAlreadySetup = selected ? linkedCustomerIds.has(selected.id) : false;

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className={cn(modalShellClass, "sm:max-w-[520px]")}>
        <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
          <div
            className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
            aria-hidden
          />
          <DialogHeader className="relative space-y-0 text-left">
            <div className="flex items-start gap-3 pr-10">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                <Users2 className="h-5 w-5" strokeWidth={2.1} />
              </span>
              <div className="min-w-0 pt-0.5">
                <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                  Choose Existing Organization
                </DialogTitle>
                <DialogDescription className="mt-1 text-[13px] leading-snug text-[#64748B]">
                  Pick the organization. Their name, contact and sites come across automatically — no retyping.
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="space-y-3 bg-white px-6 py-5">
          <Label className="text-[14px] font-bold text-[#0F172A]">1. Organization</Label>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Type a few letters of the organization name"
            className="h-11 rounded-xl border-[#E2E8F0] bg-white px-3 text-[14px] text-[#0F172A] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25"
          />

          <div className="max-h-[280px] overflow-y-auto rounded-xl border border-[#E2E8F0] bg-white">
            {filtered.length === 0 ? (
              <p className="px-4 py-10 text-center text-[13px] text-[#94A3B8]">No organizations found.</p>
            ) : (
              <div className="divide-y divide-[#EEF2F7]">
                {filtered.map((customer) => {
                  const already = linkedCustomerIds.has(customer.id);
                  const selectedRow = selectedId === customer.id;
                  return (
                    <button
                      key={customer.id}
                      type="button"
                      onClick={() => setSelectedId(customer.id)}
                      className={cn(
                        "flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors",
                        selectedRow ? "bg-[#F8FAFC]" : "bg-white hover:bg-[#F8FAFC]",
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-[#0F172A]">
                        {customer.name}
                      </span>
                      {selectedRow ? (
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#3B82F6] text-white">
                          <Check className="h-3.5 w-3.5" strokeWidth={2.75} />
                        </span>
                      ) : already ? (
                        <span className="shrink-0 rounded-full bg-[#DCFCE7] px-2.5 py-1 text-[11px] font-semibold text-[#16A34A]">
                          Already set up
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 text-[17px] font-semibold text-[#334155] hover:bg-[#F8FAFC]"
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="h-10 rounded-xl border-0 px-5 text-[14px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95 disabled:opacity-50"
            style={{
              backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
              backgroundColor: "#2B7BE8",
              borderColor: "transparent",
            }}
            disabled={!selected || selectedAlreadySetup || saving}
            onClick={() => selected && onUse(selected)}
          >
            {saving
              ? "Importing…"
              : `Use organization & ${selectedSiteCount} site${selectedSiteCount === 1 ? "" : "s"}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── SiteModal ─────────────────────────────────────────────────────────────────

function SiteModal({
  open, editing, onClose, onSave, saving,
}: {
  open: boolean;
  editing: Site | null;
  onClose: () => void;
  onSave: (data: any) => void;
  saving: boolean;
}) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");

  useEffect(() => {
    if (open) {
      setName(editing?.name ?? "");
      setAddress(editing?.address ?? "");
      setContactName(editing?.contactName ?? "");
      setContactPhone(editing?.contactPhone ?? "");
    }
  }, [open, editing]);

  const submit = () => {
    if (!name.trim()) return;
    onSave({ name: name.trim(), address: address.trim() || null, contactName: contactName.trim() || null, contactPhone: contactPhone.trim() || null });
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className={cn(modalShellClass, "sm:max-w-[520px]")}>
        <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
          <div
            className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
            aria-hidden
          />
          <DialogHeader className="relative space-y-0 text-left">
            <div className="flex items-start gap-3 pr-10">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                <MapPin className="h-5 w-5" strokeWidth={2.1} />
              </span>
              <div className="min-w-0 pt-0.5">
                <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                  {editing ? "Edit Site" : "New Site"}
                </DialogTitle>
                <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                  {editing ? "Update site details in your system" : "Add a new site under this organization"}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div className="space-y-1.5">
            <Label className={orgFieldLabelClass}>
              Site <span className="text-[#EF4444]">*</span>
            </Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter site name"
              autoFocus
              className={orgInputClass}
            />
          </div>
          <div className="space-y-1.5">
            <Label className={orgFieldLabelClass}>Address</Label>
            <Textarea
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              rows={3}
              placeholder="Enter address (optional)"
              className="min-h-[84px] resize-y rounded-xl border-[#E2E8F0] px-3 py-2.5 text-[14px] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25"
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className={orgFieldLabelClass}>Contact Person</Label>
              <Input
                value={contactName}
                onChange={(e) => setContactName(e.target.value)}
                placeholder="Enter contact person"
                className={orgInputClass}
              />
            </div>
            <div className="space-y-1.5">
              <Label className={orgFieldLabelClass}>Contact Number</Label>
              <Input
                value={contactPhone}
                onChange={(e) => setContactPhone(e.target.value)}
                placeholder="Enter contact number"
                className={orgInputClass}
              />
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 text-[17px] font-semibold text-[#334155] hover:bg-[#F8FAFC]"
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="h-10 rounded-xl border-0 px-5 text-[14px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95 disabled:opacity-50"
            style={{
              backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
              backgroundColor: "#2B7BE8",
              borderColor: "transparent",
            }}
            onClick={submit}
            disabled={saving}
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ── LevelModal ────────────────────────────────────────────────────────────────

function LevelModal({
  open, editing, onClose, onSave, saving,
}: {
  open: boolean;
  editing: Level | null;
  onClose: () => void;
  onSave: (data: any) => void;
  saving: boolean;
}) {
  const [name, setName] = useState("");

  useEffect(() => {
    if (open) setName(editing?.name ?? "");
  }, [open, editing]);

  const submit = () => {
    if (!name.trim()) return;
    onSave({ name: name.trim() });
  };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className={cn(modalShellClass, "sm:max-w-[480px]")}>
        <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
          <div
            className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
            aria-hidden
          />
          <DialogHeader className="relative space-y-0 text-left">
            <div className="flex items-start gap-3 pr-10">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                <Layers className="h-5 w-5" strokeWidth={2.1} />
              </span>
              <div className="min-w-0 pt-0.5">
                <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                  {editing ? "Edit Level" : "New Level"}
                </DialogTitle>
                <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                  {editing ? "Update level details in your system" : "Add a floor or zone inside this site"}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div className="space-y-1.5">
            <Label className={orgFieldLabelClass}>
              Level <span className="text-[#EF4444]">*</span>
            </Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Enter level name"
              autoFocus
              onKeyDown={(e) => e.key === "Enter" && submit()}
              className={orgInputClass}
            />
          </div>
        </div>

        <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 text-[17px] font-semibold text-[#334155] hover:bg-[#F8FAFC]"
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="h-10 rounded-xl border-0 px-5 text-[14px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95 disabled:opacity-50"
            style={{
              backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
              backgroundColor: "#2B7BE8",
              borderColor: "transparent",
            }}
            onClick={submit}
            disabled={saving}
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
