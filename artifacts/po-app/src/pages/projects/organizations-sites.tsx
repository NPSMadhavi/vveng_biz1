import { useState, useEffect } from "react";
import { useSearch } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Building2, MapPin, Layers, Plus, Pencil, Trash2, ChevronLeft, ChevronRight,
  Search, Users2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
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

type Customer = { id: number; name: string };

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

  // Selection state
  const [selectedOrg, setSelectedOrg] = useState<Org | null>(null);
  const [selectedSite, setSelectedSite] = useState<Site | null>(null);

  // Search
  const [orgSearch, setOrgSearch] = useState("");

  // Modal state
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
      setPendingOrgId(orgId);
      params.delete("vedaOrg");
      changed = true;
    }
    if (!changed) return;
    const qs = params.toString();
    window.history.replaceState({}, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
  }, [search]);
  const [siteModal, setSiteModal] = useState<{ open: boolean; editing: Site | null }>({ open: false, editing: null });
  const [levelModal, setLevelModal] = useState<{ open: boolean; editing: Level | null }>({ open: false, editing: null });

  // Reset downstream selections when parent changes
  useEffect(() => { setSelectedSite(null); }, [selectedOrg?.id]);

  // The assistant changed an organization, site or level: show the new values without a reload.
  useEffect(() => {
    const refresh = () => {
      void qc.invalidateQueries({ queryKey: ["/api/organizations"] });
      void qc.invalidateQueries({ queryKey: ["/api/sites"] });
    };
    window.addEventListener("veda:organizations-changed", refresh);
    return () => window.removeEventListener("veda:organizations-changed", refresh);
  }, [qc]);

  // ── Queries ──────────────────────────────────────────────────────────────────

  const { data: orgs = [], isLoading: orgsLoading } = useQuery<Org[]>({
    queryKey: ["/api/organizations", selectedCompany?.id],
    queryFn: () => apiFetch("/api/organizations"),
    enabled: !!selectedCompany,
  });
  // Select the organization the assistant asked for once the list has it.
  useEffect(() => {
    if (pendingOrgId == null) return;
    const org = orgs.find((o) => o.id === pendingOrgId);
    if (!org) return;
    setSelectedOrg(org);
    setPendingOrgId(null);
  }, [pendingOrgId, orgs]);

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

  // ── Mutations ─────────────────────────────────────────────────────────────────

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

  const deleteOrg = useMutation({
    mutationFn: (id: number) => apiFetch(`/api/organizations/${id}`, { method: "DELETE" }),
    onSuccess: (_, id) => {
      qc.invalidateQueries({ queryKey: ["/api/organizations", selectedCompany?.id] });
      if (selectedOrg?.id === id) setSelectedOrg(null);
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

  // ── Filtered lists ────────────────────────────────────────────────────────────

  const filteredOrgs = orgs.filter((o) =>
    !orgSearch || o.name.toLowerCase().includes(orgSearch.toLowerCase()) ||
    (o.code?.toLowerCase().includes(orgSearch.toLowerCase())) ||
    (o.customerName?.toLowerCase().includes(orgSearch.toLowerCase())),
  );

  // ── Render ────────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col h-full bg-[#f8fafc]">
      {/* Header */}
      <div className="bg-white border-b border-[#e2e8f0] px-6 py-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-xs text-[#64748b] font-medium uppercase tracking-wide mb-0.5">
              ASSET MANAGEMENT / SERVICE
            </p>
            <h1 className="text-2xl font-bold text-[#0f172a]">Customer &amp; Sites</h1>
            <p className="text-sm text-[#64748b] mt-0.5">
              Pick a customer, bring their sites across, then open their equipment.
              Customer &gt; Site &gt; optional Level.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Button
              variant="outline"
              className="border-[#1a73e8] text-[#1a73e8] hover:bg-[#f0f4ff] gap-1.5 font-medium"
              onClick={() => setOrgModal({ open: true, editing: null })}
            >
              <Plus className="h-4 w-4" />
              New organization
            </Button>
            <Button
              className="bg-[#1a73e8] hover:bg-[#1557b0] text-white gap-1.5 font-medium"
              onClick={() => {
                if (customers.length === 0) {
                  toast({ title: "No customers found", description: "Create a customer first." });
                  return;
                }
                setOrgModal({ open: true, editing: null });
              }}
            >
              <Users2 className="h-4 w-4" />
              Choose existing customer
            </Button>
          </div>
        </div>
      </div>

      {/* 3-column body */}
      <div className="flex flex-1 gap-4 p-4 overflow-hidden">

        {/* ── Column 1: Customers ── */}
        <div className="flex flex-col bg-white rounded-xl border border-[#e2e8f0] flex-1 min-w-0 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#e2e8f0]">
            <div className="flex items-center gap-2">
              <Building2 className="h-4 w-4 text-[#1a73e8]" />
              <span className="font-semibold text-[#0f172a]">Customers</span>
              {orgs.length > 0 && (
                <span className="text-xs bg-[#f0f4ff] text-[#1a73e8] font-bold px-1.5 py-0.5 rounded-full">
                  {orgs.length}
                </span>
              )}
            </div>
          </div>

          {/* Search */}
          <div className="px-3 py-2 border-b border-[#f1f5f9]">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-[#94a3b8]" />
              <Input
                placeholder="Search name, code, contact"
                className="pl-8 h-8 text-sm border-[#e2e8f0] bg-[#f8fafc] focus-visible:ring-[#1a73e8]/30"
                value={orgSearch}
                onChange={(e) => setOrgSearch(e.target.value)}
              />
            </div>
          </div>

          {/* List */}
          <div className="flex-1 overflow-y-auto">
            {orgsLoading ? (
              <div className="flex items-center justify-center h-24 text-sm text-[#94a3b8]">Loading…</div>
            ) : filteredOrgs.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-24 gap-1">
                <Building2 className="h-8 w-8 text-[#cbd5e1]" />
                <p className="text-sm text-[#94a3b8]">No customers yet</p>
              </div>
            ) : (
              filteredOrgs.map((org) => (
                <div
                  key={org.id}
                  className={cn(
                    "flex items-center justify-between px-4 py-3 border-b border-[#f1f5f9] cursor-pointer transition-colors",
                    selectedOrg?.id === org.id
                      ? "bg-[#eff6ff] border-l-2 border-l-[#1a73e8]"
                      : "hover:bg-[#f8fafc]",
                  )}
                  onClick={() => setSelectedOrg(org)}
                >
                  <div className="min-w-0">
                    <p className="font-medium text-sm text-[#0f172a] truncate">{org.name}</p>
                    <p className="text-xs text-[#64748b] truncate">
                      {org.siteCount} site{org.siteCount !== 1 ? "s" : ""} · 0 assets
                      {org.customerName ? ` · Customer: ${org.customerName}` : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 ml-2 shrink-0">
                    <button
                      type="button"
                      className="p-1 rounded hover:bg-[#dbeafe] text-[#64748b] hover:text-[#1a73e8] transition-colors"
                      onClick={(e) => { e.stopPropagation(); setOrgModal({ open: true, editing: org }); }}
                      title="Edit"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="p-1 rounded hover:bg-red-50 text-[#64748b] hover:text-red-500 transition-colors"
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

          {/* Footer */}
          {filteredOrgs.length > 0 && (
            <div className="flex items-center justify-between px-4 py-2 border-t border-[#e2e8f0] text-xs text-[#64748b]">
              <span>{filteredOrgs.length} record{filteredOrgs.length !== 1 ? "s" : ""}</span>
              <div className="flex items-center gap-1">
                <ChevronLeft className="h-4 w-4" />
                <span>1 / 1</span>
                <ChevronRight className="h-4 w-4" />
              </div>
            </div>
          )}
        </div>

        {/* ── Column 2: Sites ── */}
        <div className="flex flex-col bg-white rounded-xl border border-[#e2e8f0] flex-1 min-w-0 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#e2e8f0]">
            <div className="flex items-center gap-2">
              <MapPin className="h-4 w-4 text-[#1a73e8]" />
              <span className="font-semibold text-[#0f172a]">
                {selectedOrg ? `Sites — ${selectedOrg.name}` : "Sites"}
              </span>
              {sites.length > 0 && (
                <span className="text-xs bg-[#f0f4ff] text-[#1a73e8] font-bold px-1.5 py-0.5 rounded-full">
                  {sites.length}
                </span>
              )}
            </div>
            {selectedOrg && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs text-[#1a73e8] hover:bg-[#f0f4ff] gap-1"
                onClick={() => setSiteModal({ open: true, editing: null })}
              >
                <Plus className="h-3.5 w-3.5" />
                Site
              </Button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto">
            {!selectedOrg ? (
              <div className="flex flex-col items-center justify-center h-32 gap-2 text-center px-4">
                <MapPin className="h-8 w-8 text-[#cbd5e1]" />
                <p className="font-medium text-sm text-[#64748b]">Select a customer</p>
                <p className="text-xs text-[#94a3b8]">Sites belong to one customer.</p>
              </div>
            ) : sitesLoading ? (
              <div className="flex items-center justify-center h-24 text-sm text-[#94a3b8]">Loading…</div>
            ) : sites.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-32 gap-2">
                <MapPin className="h-8 w-8 text-[#cbd5e1]" />
                <p className="text-sm text-[#94a3b8]">No sites yet</p>
                <Button
                  size="sm"
                  className="bg-[#1a73e8] hover:bg-[#1557b0] text-white gap-1"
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
                    "flex items-center justify-between px-4 py-3 border-b border-[#f1f5f9] cursor-pointer transition-colors",
                    selectedSite?.id === site.id
                      ? "bg-[#eff6ff] border-l-2 border-l-[#1a73e8]"
                      : "hover:bg-[#f8fafc]",
                  )}
                  onClick={() => setSelectedSite(site)}
                >
                  <div className="min-w-0">
                    <p className="font-medium text-sm text-[#0f172a] truncate">{site.name}</p>
                    {site.address && (
                      <p className="text-xs text-[#64748b] truncate">{site.address}</p>
                    )}
                    <p className="text-xs text-[#94a3b8]">
                      {site.levelCount} level{site.levelCount !== 1 ? "s" : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 ml-2 shrink-0">
                    <button
                      type="button"
                      className="p-1 rounded hover:bg-[#dbeafe] text-[#64748b] hover:text-[#1a73e8] transition-colors"
                      onClick={(e) => { e.stopPropagation(); setSiteModal({ open: true, editing: site }); }}
                      title="Edit"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="p-1 rounded hover:bg-red-50 text-[#64748b] hover:text-red-500 transition-colors"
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

        {/* ── Column 3: Levels ── */}
        <div className="flex flex-col bg-white rounded-xl border border-[#e2e8f0] flex-1 min-w-0 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-[#e2e8f0]">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[#1a73e8]" />
              <span className="font-semibold text-[#0f172a]">Levels</span>
              {levels.length > 0 && (
                <span className="text-xs bg-[#f0f4ff] text-[#1a73e8] font-bold px-1.5 py-0.5 rounded-full">
                  {levels.length}
                </span>
              )}
            </div>
            {selectedSite && (
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs text-[#1a73e8] hover:bg-[#f0f4ff] gap-1"
                onClick={() => setLevelModal({ open: true, editing: null })}
              >
                <Plus className="h-3.5 w-3.5" />
                Level
              </Button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto">
            {!selectedSite ? (
              <div className="flex flex-col items-center justify-center h-32 gap-2 text-center px-4">
                <Layers className="h-8 w-8 text-[#cbd5e1]" />
                <p className="font-medium text-sm text-[#64748b]">Select a site</p>
                <p className="text-xs text-[#94a3b8]">Levels are optional floors or zones inside a site.</p>
              </div>
            ) : levelsLoading ? (
              <div className="flex items-center justify-center h-24 text-sm text-[#94a3b8]">Loading…</div>
            ) : levels.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-32 gap-2">
                <Layers className="h-8 w-8 text-[#cbd5e1]" />
                <p className="text-sm text-[#94a3b8]">No levels yet</p>
                <Button
                  size="sm"
                  className="bg-[#1a73e8] hover:bg-[#1557b0] text-white gap-1"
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
                  className="flex items-center justify-between px-4 py-3 border-b border-[#f1f5f9] hover:bg-[#f8fafc]"
                >
                  <span className="font-medium text-sm text-[#0f172a]">{level.name}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      className="p-1 rounded hover:bg-[#dbeafe] text-[#64748b] hover:text-[#1a73e8] transition-colors"
                      onClick={() => setLevelModal({ open: true, editing: level })}
                      title="Edit"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      className="p-1 rounded hover:bg-red-50 text-[#64748b] hover:text-red-500 transition-colors"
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

          {/* Quick links at bottom when site selected */}
          {selectedOrg && selectedSite && (
            <div className="border-t border-[#e2e8f0] px-4 py-3 space-y-1.5 text-sm text-[#1a73e8]">
              <button className="flex items-center gap-1.5 hover:underline text-xs">
                View equipment for {selectedOrg.name}
              </button>
              <button className="flex items-center gap-1.5 hover:underline text-xs">
                <Plus className="h-3 w-3" /> Add equipment here
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── Customer Modal ── */}
      <OrgModal
        open={orgModal.open}
        editing={orgModal.editing}
        customers={customers}
        onClose={() => setOrgModal({ open: false, editing: null })}
        onSave={(data) => saveOrg.mutate(data)}
        saving={saveOrg.isPending}
      />

      {/* ── Site Modal ── */}
      <SiteModal
        open={siteModal.open}
        editing={siteModal.editing}
        onClose={() => setSiteModal({ open: false, editing: null })}
        onSave={(data) => saveSite.mutate(data)}
        saving={saveSite.isPending}
      />

      {/* ── Level Modal ── */}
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

  // Auto-fill name from customer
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
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit organization" : "New organization"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wide text-[#64748b]">
                NAME <span className="text-red-500">*</span>
              </Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoFocus
                className="focus-visible:ring-[#1a73e8]/40"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wide text-[#64748b]">CODE</Label>
              <Input value={code} onChange={(e) => setCode(e.target.value)} className="focus-visible:ring-[#1a73e8]/40" />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold uppercase tracking-wide text-[#64748b]">LINKED CUSTOMER</Label>
            <Select value={customerId} onValueChange={setCustomerId}>
              <SelectTrigger className="focus:ring-[#1a73e8]/40">
                <SelectValue placeholder="Not linked" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Not linked</SelectItem>
                {customers.map((c) => (
                  <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-[#64748b]">
              Optional. Choosing a customer fills an empty name.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wide text-[#64748b]">CONTACT EMAIL</Label>
              <Input value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} type="email" className="focus-visible:ring-[#1a73e8]/40" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wide text-[#64748b]">CONTACT NAME</Label>
              <Input value={contactName} onChange={(e) => setContactName(e.target.value)} className="focus-visible:ring-[#1a73e8]/40" />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold uppercase tracking-wide text-[#64748b]">CONTACT PHONE</Label>
            <Input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className="focus-visible:ring-[#1a73e8]/40" />
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-semibold uppercase tracking-wide text-[#64748b]">NOTES</Label>
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              className="resize-none focus-visible:ring-[#1a73e8]/40"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            className="bg-[#0f172a] hover:bg-[#1e293b] text-white"
            onClick={submit}
            disabled={saving || !name.trim()}
          >
            {saving ? "Saving…" : "Save"}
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
      <DialogContent className="sm:max-w-[400px]">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit site" : "New site"}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 py-2">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold uppercase tracking-wide text-[#64748b]">
              NAME <span className="text-red-500">*</span>
            </Label>
            <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus className="focus-visible:ring-[#1a73e8]/40" />
          </div>
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold uppercase tracking-wide text-[#64748b]">ADDRESS</Label>
            <Textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={2} className="resize-none focus-visible:ring-[#1a73e8]/40" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wide text-[#64748b]">CONTACT NAME</Label>
              <Input value={contactName} onChange={(e) => setContactName(e.target.value)} className="focus-visible:ring-[#1a73e8]/40" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold uppercase tracking-wide text-[#64748b]">CONTACT PHONE</Label>
              <Input value={contactPhone} onChange={(e) => setContactPhone(e.target.value)} className="focus-visible:ring-[#1a73e8]/40" />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            className="bg-[#0f172a] hover:bg-[#1e293b] text-white"
            onClick={submit}
            disabled={saving || !name.trim()}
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
      <DialogContent className="sm:max-w-[360px]">
        <DialogHeader>
          <DialogTitle>{editing ? "Edit level" : "New level"}</DialogTitle>
        </DialogHeader>
        <div className="py-2">
          <div className="space-y-1.5">
            <Label className="text-xs font-semibold uppercase tracking-wide text-[#64748b]">
              NAME <span className="text-red-500">*</span>
            </Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              onKeyDown={(e) => e.key === "Enter" && submit()}
              className="focus-visible:ring-[#1a73e8]/40"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            className="bg-[#0f172a] hover:bg-[#1e293b] text-white"
            onClick={submit}
            disabled={saving || !name.trim()}
          >
            {saving ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
