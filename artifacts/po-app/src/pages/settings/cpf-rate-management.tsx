import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useAuth } from "@/contexts/auth-context";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  inventoryCreateButtonClass,
  inventoryCreateButtonStyle,
  inventoryFieldClass,
} from "@/pages/inventory/inventory-page-ui";
import {
  Calculator,
  CalendarClock,
  Eye,
  EyeOff,
  History,
  Percent,
  Plus,
  Save,
  ShieldCheck,
  Table2,
  Trash2,
} from "lucide-react";

type AgeGroup = {
  id?: number;
  ageGroupKey: string;
  ageGroupLabel: string;
  ageMin: number;
  ageMax: number | null;
  employerPercent: number;
  employeePercent: number;
  sortOrder: number;
};

type WageBand = {
  id?: number;
  bandKey: string;
  bandLabel: string;
  wageType: string;
  minWage: number;
  maxWage: number | null;
  employerPercent: number | null;
  employeePercent: number | null;
  notes: string | null;
  sortOrder: number;
};

type CpfConfig = {
  id: number;
  name: string;
  effective_from: string;
  effective_to: string | null;
  citizenship_status: string;
  pr_year: number | null;
  contribution_type: string;
  ordinary_wage_ceiling: string;
  additional_wage_ceiling: string;
  monthly_wage_threshold: string;
  max_contribution: string | null;
  currency: string;
  status: string;
  version: number;
  remarks: string | null;
  ageGroups: Array<{
    id: number;
    age_group_key: string;
    age_group_label: string;
    age_min: number;
    age_max: number | null;
    employer_percent: string;
    employee_percent: string;
    sort_order: number;
  }>;
  wageBands: Array<{
    id: number;
    band_key: string;
    band_label: string;
    wage_type: string;
    min_wage: string;
    max_wage: string | null;
    employer_percent: string | null;
    employee_percent: string | null;
    notes: string | null;
    sort_order: number;
  }>;
};

type Summary = {
  activeConfiguration: CpfConfig | null;
  currentEffectiveDate: string | null;
  totalAgeGroups: number;
  upcomingRateChanges: CpfConfig[];
};

type HistoryRow = {
  configurationId: number;
  configurationName: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  ageGroup: string;
  employerPercent: number;
  employeePercent: number;
  totalPercent: number;
  status: string;
  version: number;
  createdAt: string;
  citizenshipStatus: string;
};

type AuditRow = {
  id: number;
  action_type: string;
  admin_name: string | null;
  created_at: string;
  effective_from: string | null;
  effective_to: string | null;
  change_reason: string | null;
  configuration_version: number | null;
  success: number;
};

function iso(d: string | null | undefined) {
  return d ? String(d).slice(0, 10) : "";
}

function mapAgeGroups(cfg: CpfConfig): AgeGroup[] {
  return (cfg.ageGroups || []).map((g) => ({
    id: g.id,
    ageGroupKey: g.age_group_key,
    ageGroupLabel: g.age_group_label,
    ageMin: g.age_min,
    ageMax: g.age_max,
    employerPercent: Number(g.employer_percent),
    employeePercent: Number(g.employee_percent),
    sortOrder: g.sort_order,
  }));
}

function mapWageBands(cfg: CpfConfig): WageBand[] {
  return (cfg.wageBands || []).map((b) => ({
    id: b.id,
    bandKey: b.band_key,
    bandLabel: b.band_label,
    wageType: b.wage_type,
    minWage: Number(b.min_wage),
    maxWage: b.max_wage != null ? Number(b.max_wage) : null,
    employerPercent: b.employer_percent != null ? Number(b.employer_percent) : null,
    employeePercent: b.employee_percent != null ? Number(b.employee_percent) : null,
    notes: b.notes,
    sortOrder: b.sort_order,
  }));
}

const summaryCardClass =
  "rounded-2xl border border-[#D7E3F5] bg-gradient-to-br from-white to-[#F3F7FD] p-4 shadow-sm";

export function CpfRateManagement() {
  const { isAdmin, user } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [configs, setConfigs] = useState<CpfConfig[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [innerTab, setInnerTab] = useState("general");

  const [name, setName] = useState("");
  const [effectiveFrom, setEffectiveFrom] = useState("");
  const [effectiveTo, setEffectiveTo] = useState("");
  const [citizenshipStatus, setCitizenshipStatus] = useState("citizen");
  const [prYear, setPrYear] = useState<string>("");
  const [contributionType, setContributionType] = useState("full");
  const [owCeiling, setOwCeiling] = useState("8000");
  const [awCeiling, setAwCeiling] = useState("102000");
  const [wageThreshold, setWageThreshold] = useState("50");
  const [maxContribution, setMaxContribution] = useState("");
  const [status, setStatus] = useState("active");
  const [remarks, setRemarks] = useState("");
  const [ageGroups, setAgeGroups] = useState<AgeGroup[]>([]);
  const [wageBands, setWageBands] = useState<WageBand[]>([]);
  const [originalAgeGroups, setOriginalAgeGroups] = useState<AgeGroup[]>([]);

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [pendingAction, setPendingAction] = useState<"save" | "create" | "duplicate">("save");

  const [histYear, setHistYear] = useState("all");
  const [histStatus, setHistStatus] = useState("all");
  const [histCategory, setHistCategory] = useState("all");

  const [calcDob, setCalcDob] = useState("1968-06-15");
  const [calcMonth, setCalcMonth] = useState("2026-12");
  const [calcOw, setCalcOw] = useState("4000");
  const [calcAw, setCalcAw] = useState("0");
  const [calcCitizenship, setCalcCitizenship] = useState("citizen");
  const [calcPrYear, setCalcPrYear] = useState("3");
  const [calcResult, setCalcResult] = useState<any>(null);
  const [calcBusy, setCalcBusy] = useState(false);

  const selected = useMemo(
    () => configs.find((c) => c.id === selectedId) || null,
    [configs, selectedId],
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sumRes, listRes, histRes, auditRes] = await Promise.all([
        fetch("/api/cpf/summary", { credentials: "include" }),
        fetch("/api/cpf/configurations", { credentials: "include" }),
        fetch("/api/cpf/configurations/history", { credentials: "include" }),
        fetch("/api/cpf/audit-history", { credentials: "include" }),
      ]);
      if (!listRes.ok) throw new Error((await listRes.json().catch(() => ({}))).error || "Failed to load CPF configurations");
      const list = (await listRes.json()) as CpfConfig[];
      setConfigs(list);
      if (sumRes.ok) setSummary(await sumRes.json());
      if (histRes.ok) setHistory(await histRes.json());
      if (auditRes.ok) setAudit(await auditRes.json());
      const activeId =
        list.find((c) => c.status === "active")?.id ||
        list[0]?.id ||
        null;
      setSelectedId((prev) => (prev && list.some((c) => c.id === prev) ? prev : activeId));
    } catch (e: any) {
      toast({ title: "CPF rates", description: e.message || "Failed to load", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!selected) return;
    setName(selected.name);
    setEffectiveFrom(iso(selected.effective_from));
    setEffectiveTo(iso(selected.effective_to));
    setCitizenshipStatus(selected.citizenship_status || "citizen");
    setPrYear(selected.pr_year != null ? String(selected.pr_year) : "");
    setContributionType(selected.contribution_type || "full");
    setOwCeiling(String(selected.ordinary_wage_ceiling || "8000"));
    setAwCeiling(String(selected.additional_wage_ceiling || "102000"));
    setWageThreshold(String(selected.monthly_wage_threshold || "50"));
    setMaxContribution(selected.max_contribution != null ? String(selected.max_contribution) : "");
    setStatus(selected.status || "active");
    setRemarks(selected.remarks || "");
    const ages = mapAgeGroups(selected);
    setAgeGroups(ages);
    setOriginalAgeGroups(ages);
    setWageBands(mapWageBands(selected));
  }, [selected]);

  const changedAgeGroups = useMemo(() => {
    return ageGroups.filter((g) => {
      const orig = originalAgeGroups.find((o) => o.ageGroupKey === g.ageGroupKey);
      if (!orig) return true;
      return orig.employerPercent !== g.employerPercent || orig.employeePercent !== g.employeePercent;
    });
  }, [ageGroups, originalAgeGroups]);

  const buildPayload = () => ({
    name: name.trim(),
    effectiveFrom,
    effectiveTo: effectiveTo || null,
    citizenshipStatus,
    prYear: prYear ? Number(prYear) : null,
    contributionType,
    ordinaryWageCeiling: Number(owCeiling) || 8000,
    additionalWageCeiling: Number(awCeiling) || 102000,
    monthlyWageThreshold: Number(wageThreshold) || 50,
    maxContribution: maxContribution ? Number(maxContribution) : null,
    currency: "SGD",
    status,
    remarks: remarks || null,
    ageGroups: ageGroups.map((g, i) => ({
      ...g,
      sortOrder: g.sortOrder || i + 1,
    })),
    wageBands: wageBands.map((b, i) => ({
      ...b,
      sortOrder: b.sortOrder || i + 1,
    })),
  });

  const openPasswordModal = (action: "save" | "create" | "duplicate") => {
    if (!isAdmin) {
      toast({ title: "Access denied", description: "Only administrators can change CPF rates.", variant: "destructive" });
      return;
    }
    if (action !== "duplicate") {
      if (!name.trim() || !effectiveFrom) {
        toast({ title: "Missing fields", description: "Configuration name and Effective From are required.", variant: "destructive" });
        return;
      }
      for (const g of ageGroups) {
        if (g.employerPercent < 0 || g.employeePercent < 0) {
          toast({ title: "Invalid rates", description: "Percentages cannot be negative.", variant: "destructive" });
          return;
        }
      }
    }
    setPendingAction(action);
    setPassword("");
    setShowPassword(false);
    setPasswordOpen(true);
  };

  const verifyAndSave = async () => {
    if (!password) {
      toast({ title: "Password required", description: "Enter your administrator password.", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      let res: Response;
      if (pendingAction === "duplicate" && selectedId) {
        res = await fetch(`/api/cpf/configurations/${selectedId}/duplicate`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password }),
        });
      } else if (pendingAction === "create" || !selectedId) {
        res = await fetch("/api/cpf/configurations", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...buildPayload(), password }),
        });
      } else {
        res = await fetch(`/api/cpf/configurations/${selectedId}`, {
          method: "PUT",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...buildPayload(), password }),
        });
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Save failed");
      }
      toast({ title: "Saved", description: data.message || "CPF configuration updated successfully." });
      setPasswordOpen(false);
      setPassword("");
      await loadAll();
      if (data.configuration?.id) setSelectedId(data.configuration.id);
    } catch (e: any) {
      toast({ title: "Not saved", description: e.message || "Incorrect administrator password. Please try again.", variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const runCalculator = async () => {
    setCalcBusy(true);
    try {
      const res = await fetch("/api/cpf/calculate", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dateOfBirth: calcDob,
          payrollMonth: calcMonth,
          ordinaryWages: Number(calcOw) || 0,
          additionalWages: Number(calcAw) || 0,
          citizenshipStatus: calcCitizenship,
          sprYear: calcCitizenship === "pr" ? Number(calcPrYear) || 3 : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Calculation failed");
      setCalcResult(data);
    } catch (e: any) {
      toast({ title: "Calculator", description: e.message, variant: "destructive" });
    } finally {
      setCalcBusy(false);
    }
  };

  const filteredHistory = history.filter((h) => {
    if (histYear !== "all" && !String(h.effectiveFrom).startsWith(histYear)) return false;
    if (histStatus !== "all" && h.status !== histStatus) return false;
    if (histCategory !== "all" && h.citizenshipStatus !== histCategory) return false;
    return true;
  });

  if (loading) {
    return <div className="h-48 animate-pulse rounded-2xl bg-muted" />;
  }

  return (
    <div className="space-y-5">
      <Card className="overflow-hidden border-[#D8E3F4] shadow-[0_8px_24px_rgba(30,58,138,0.06)]">
        <CardHeader className="relative border-b border-[#E6EDF8] bg-gradient-to-br from-[#F7F9FD] via-white to-[#EEF4FC] pb-5">
          <CardTitle className="flex items-center gap-2.5 text-xl font-semibold tracking-tight text-[#0F1C33]">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF3FB] text-[#2B7BE8] ring-1 ring-[#D7E3F5]">
              <Percent className="h-5 w-5" />
            </span>
            CPF Rate Management
          </CardTitle>
          <CardDescription className="max-w-3xl text-sm leading-relaxed text-[#64748B]">
            Configure Singapore CPF contribution rates by effective date and age group.
            Payroll uses the rates that apply to each pay month. Historical payroll is never overwritten.
            {isAdmin ? " Saving changes requires your administrator password." : " View-only access."}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5 p-5 md:p-6">
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <div className={summaryCardClass}>
              <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Active CPF Configuration</div>
              <div className="mt-1 text-base font-semibold text-[#0F1C33]">
                {summary?.activeConfiguration?.name || "—"}
              </div>
            </div>
            <div className={summaryCardClass}>
              <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Current Effective Date</div>
              <div className="mt-1 text-base font-semibold text-[#0F1C33]">
                {summary?.currentEffectiveDate ? iso(summary.currentEffectiveDate) : "—"}
              </div>
            </div>
            <div className={summaryCardClass}>
              <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Total Age Groups</div>
              <div className="mt-1 text-base font-semibold text-[#0F1C33]">{summary?.totalAgeGroups ?? 0}</div>
            </div>
            <div className={summaryCardClass}>
              <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">Upcoming Rate Changes</div>
              <div className="mt-1 text-base font-semibold text-[#0F1C33]">
                {summary?.upcomingRateChanges?.length ?? 0}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1 space-y-1.5">
              <Label className="text-[13px] font-semibold text-[#334155]">Configuration</Label>
              <Select
                value={selectedId != null ? String(selectedId) : undefined}
                onValueChange={(v) => setSelectedId(Number(v))}
              >
                <SelectTrigger className={cn(inventoryFieldClass, "h-10")}>
                  <SelectValue placeholder="Select configuration" />
                </SelectTrigger>
                <SelectContent>
                  {configs.map((c) => (
                    <SelectItem key={c.id} value={String(c.id)}>
                      {c.name} ({iso(c.effective_from)}
                      {c.effective_to ? ` – ${iso(c.effective_to)}` : " – open"}) · {c.status}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {isAdmin && (
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 rounded-xl border-[#D7E3F5]"
                  onClick={() => {
                    setSelectedId(null);
                    setName("New CPF Configuration");
                    setEffectiveFrom("");
                    setEffectiveTo("");
                    setStatus("draft");
                    setAgeGroups([
                      { ageGroupKey: "55_and_below", ageGroupLabel: "55 and Below", ageMin: 0, ageMax: 55, employerPercent: 17, employeePercent: 20, sortOrder: 1 },
                      { ageGroupKey: "above_55_to_60", ageGroupLabel: "Above 55 to 60", ageMin: 56, ageMax: 60, employerPercent: 16, employeePercent: 18, sortOrder: 2 },
                      { ageGroupKey: "above_60_to_65", ageGroupLabel: "Above 60 to 65", ageMin: 61, ageMax: 65, employerPercent: 12.5, employeePercent: 12.5, sortOrder: 3 },
                      { ageGroupKey: "above_65_to_70", ageGroupLabel: "Above 65 to 70", ageMin: 66, ageMax: 70, employerPercent: 9, employeePercent: 7.5, sortOrder: 4 },
                      { ageGroupKey: "above_70", ageGroupLabel: "Above 70", ageMin: 71, ageMax: null, employerPercent: 7.5, employeePercent: 5, sortOrder: 5 },
                    ]);
                    setOriginalAgeGroups([]);
                    setPendingAction("create");
                  }}
                >
                  <Plus className="mr-1.5 h-4 w-4" />
                  New
                </Button>
                <Button
                  type="button"
                  className={cn("h-10 gap-2", inventoryCreateButtonClass)}
                  style={inventoryCreateButtonStyle}
                  onClick={() => openPasswordModal(selectedId ? "save" : "create")}
                >
                  <Save className="h-4 w-4" />
                  Save Changes
                </Button>
              </div>
            )}
          </div>

          <Tabs value={innerTab} onValueChange={setInnerTab}>
            <TabsList className="h-auto flex-wrap justify-start gap-1 rounded-xl bg-[#EEF3FB] p-1">
              {[
                { v: "general", l: "General Settings", i: ShieldCheck },
                { v: "age", l: "Age-Wise Rates", i: Table2 },
                { v: "wage", l: "Wage Bands", i: Percent },
                { v: "history", l: "Effective Date History", i: CalendarClock },
                { v: "calculator", l: "CPF Calculator", i: Calculator },
                { v: "audit", l: "Audit History", i: History },
              ].map((t) => (
                <TabsTrigger
                  key={t.v}
                  value={t.v}
                  className="gap-1.5 rounded-lg px-3 py-2 text-sm data-[state=active]:bg-white data-[state=active]:text-[#1E3A8A] data-[state=active]:shadow-sm"
                >
                  <t.i className="h-3.5 w-3.5" />
                  {t.l}
                </TabsTrigger>
              ))}
            </TabsList>

            <TabsContent value="general" className="mt-4 space-y-4">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <Field label="Configuration Name">
                  <Input className={inventoryFieldClass} value={name} disabled={!isAdmin} onChange={(e) => setName(e.target.value)} />
                </Field>
                <Field label="Effective From">
                  <Input type="date" className={inventoryFieldClass} value={effectiveFrom} disabled={!isAdmin} onChange={(e) => setEffectiveFrom(e.target.value)} />
                </Field>
                <Field label="Effective To (blank = open-ended)">
                  <Input type="date" className={inventoryFieldClass} value={effectiveTo} disabled={!isAdmin} onChange={(e) => setEffectiveTo(e.target.value)} />
                </Field>
                <Field label="Employee Citizenship Status">
                  <Select value={citizenshipStatus} onValueChange={setCitizenshipStatus} disabled={!isAdmin}>
                    <SelectTrigger className={inventoryFieldClass}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="citizen">Singapore Citizen</SelectItem>
                      <SelectItem value="pr">Permanent Resident</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="PR Year">
                  <Select value={prYear || "none"} onValueChange={(v) => setPrYear(v === "none" ? "" : v)} disabled={!isAdmin || citizenshipStatus !== "pr"}>
                    <SelectTrigger className={inventoryFieldClass}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">N/A / Full rates</SelectItem>
                      <SelectItem value="1">1st Year</SelectItem>
                      <SelectItem value="2">2nd Year</SelectItem>
                      <SelectItem value="3">3rd Year Onwards</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Contribution Type">
                  <Input className={inventoryFieldClass} value={contributionType} disabled={!isAdmin} onChange={(e) => setContributionType(e.target.value)} />
                </Field>
                <Field label="Monthly Ordinary Wage Ceiling (SGD)">
                  <Input className={inventoryFieldClass} value={owCeiling} disabled={!isAdmin} onChange={(e) => setOwCeiling(e.target.value)} />
                </Field>
                <Field label="Annual Additional Wage Ceiling (SGD)">
                  <Input className={inventoryFieldClass} value={awCeiling} disabled={!isAdmin} onChange={(e) => setAwCeiling(e.target.value)} />
                </Field>
                <Field label="Monthly Wage Threshold (SGD)">
                  <Input className={inventoryFieldClass} value={wageThreshold} disabled={!isAdmin} onChange={(e) => setWageThreshold(e.target.value)} />
                </Field>
                <Field label="Maximum CPF Contribution">
                  <Input className={inventoryFieldClass} value={maxContribution} disabled={!isAdmin} onChange={(e) => setMaxContribution(e.target.value)} />
                </Field>
                <Field label="Currency">
                  <Input className={inventoryFieldClass} value="SGD" disabled />
                </Field>
                <Field label="Configuration Status">
                  <Select value={status} onValueChange={setStatus} disabled={!isAdmin}>
                    <SelectTrigger className={inventoryFieldClass}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="draft">Draft</SelectItem>
                      <SelectItem value="active">Active</SelectItem>
                      <SelectItem value="expired">Expired</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Field label="Remarks">
                <Textarea className={inventoryFieldClass} value={remarks} disabled={!isAdmin} onChange={(e) => setRemarks(e.target.value)} rows={3} />
              </Field>
            </TabsContent>

            <TabsContent value="age" className="mt-4 space-y-3">
              <div className="overflow-x-auto rounded-xl border border-[#D7E3F5]">
                <table className="min-w-full text-sm">
                  <thead className="bg-[#EEF3FB] text-left text-[#334155]">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Age Group</th>
                      <th className="px-3 py-2.5 font-semibold">Employer %</th>
                      <th className="px-3 py-2.5 font-semibold">Employee %</th>
                      <th className="px-3 py-2.5 font-semibold">Total %</th>
                      <th className="px-3 py-2.5 font-semibold">Effective From</th>
                      {isAdmin && <th className="px-3 py-2.5 font-semibold">Actions</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {ageGroups.map((g, idx) => {
                      const orig = originalAgeGroups.find((o) => o.ageGroupKey === g.ageGroupKey);
                      const total = Number((g.employerPercent + g.employeePercent).toFixed(3));
                      return (
                        <tr key={g.ageGroupKey + idx} className="border-t border-[#E6EDF8]">
                          <td className="px-3 py-2">
                            <Input
                              className={cn(inventoryFieldClass, "h-9")}
                              value={g.ageGroupLabel}
                              disabled={!isAdmin}
                              onChange={(e) => {
                                const next = [...ageGroups];
                                next[idx] = { ...g, ageGroupLabel: e.target.value };
                                setAgeGroups(next);
                              }}
                            />
                          </td>
                          <td className="px-3 py-2">
                            <Input
                              type="number"
                              step="0.1"
                              className={cn(inventoryFieldClass, "h-9 w-24")}
                              value={g.employerPercent}
                              disabled={!isAdmin}
                              onChange={(e) => {
                                const next = [...ageGroups];
                                next[idx] = { ...g, employerPercent: Number(e.target.value) };
                                setAgeGroups(next);
                              }}
                            />
                            {orig && orig.employerPercent !== g.employerPercent && (
                              <div className="mt-1 text-xs text-amber-700">Was {orig.employerPercent}%</div>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            <Input
                              type="number"
                              step="0.1"
                              className={cn(inventoryFieldClass, "h-9 w-24")}
                              value={g.employeePercent}
                              disabled={!isAdmin}
                              onChange={(e) => {
                                const next = [...ageGroups];
                                next[idx] = { ...g, employeePercent: Number(e.target.value) };
                                setAgeGroups(next);
                              }}
                            />
                            {orig && orig.employeePercent !== g.employeePercent && (
                              <div className="mt-1 text-xs text-amber-700">Was {orig.employeePercent}%</div>
                            )}
                          </td>
                          <td className="px-3 py-2 font-semibold tabular-nums text-[#0F1C33]">{total}</td>
                          <td className="px-3 py-2 tabular-nums text-[#64748B]">{effectiveFrom || "—"}</td>
                          {isAdmin && (
                            <td className="px-3 py-2">
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="text-destructive"
                                onClick={() => setAgeGroups(ageGroups.filter((_, i) => i !== idx))}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {isAdmin && (
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-xl border-[#D7E3F5]"
                  onClick={() =>
                    setAgeGroups([
                      ...ageGroups,
                      {
                        ageGroupKey: `custom_${Date.now()}`,
                        ageGroupLabel: "New Age Group",
                        ageMin: 0,
                        ageMax: null,
                        employerPercent: 0,
                        employeePercent: 0,
                        sortOrder: ageGroups.length + 1,
                      },
                    ])
                  }
                >
                  <Plus className="mr-1.5 h-4 w-4" />
                  Add Age Group
                </Button>
              )}
            </TabsContent>

            <TabsContent value="wage" className="mt-4 space-y-3">
              <div className="overflow-x-auto rounded-xl border border-[#D7E3F5]">
                <table className="min-w-full text-sm">
                  <thead className="bg-[#EEF3FB] text-left text-[#334155]">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Band</th>
                      <th className="px-3 py-2.5 font-semibold">Type</th>
                      <th className="px-3 py-2.5 font-semibold">Min</th>
                      <th className="px-3 py-2.5 font-semibold">Max</th>
                      <th className="px-3 py-2.5 font-semibold">Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {wageBands.map((b, idx) => (
                      <tr key={b.bandKey + idx} className="border-t border-[#E6EDF8]">
                        <td className="px-3 py-2">
                          <Input
                            className={cn(inventoryFieldClass, "h-9")}
                            value={b.bandLabel}
                            disabled={!isAdmin}
                            onChange={(e) => {
                              const next = [...wageBands];
                              next[idx] = { ...b, bandLabel: e.target.value };
                              setWageBands(next);
                            }}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            className={cn(inventoryFieldClass, "h-9 w-20")}
                            value={b.wageType}
                            disabled={!isAdmin}
                            onChange={(e) => {
                              const next = [...wageBands];
                              next[idx] = { ...b, wageType: e.target.value };
                              setWageBands(next);
                            }}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            type="number"
                            className={cn(inventoryFieldClass, "h-9 w-28")}
                            value={b.minWage}
                            disabled={!isAdmin}
                            onChange={(e) => {
                              const next = [...wageBands];
                              next[idx] = { ...b, minWage: Number(e.target.value) };
                              setWageBands(next);
                            }}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            type="number"
                            className={cn(inventoryFieldClass, "h-9 w-28")}
                            value={b.maxWage ?? ""}
                            disabled={!isAdmin}
                            onChange={(e) => {
                              const next = [...wageBands];
                              next[idx] = { ...b, maxWage: e.target.value === "" ? null : Number(e.target.value) };
                              setWageBands(next);
                            }}
                          />
                        </td>
                        <td className="px-3 py-2">
                          <Input
                            className={cn(inventoryFieldClass, "h-9")}
                            value={b.notes || ""}
                            disabled={!isAdmin}
                            onChange={(e) => {
                              const next = [...wageBands];
                              next[idx] = { ...b, notes: e.target.value };
                              setWageBands(next);
                            }}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-sm text-[#64748B]">
                Ordinary Wage Ceiling and Additional Wage Ceiling are set under General Settings and applied automatically during payroll.
              </p>
            </TabsContent>

            <TabsContent value="history" className="mt-4 space-y-3">
              <div className="flex flex-wrap gap-3">
                <Select value={histYear} onValueChange={setHistYear}>
                  <SelectTrigger className={cn(inventoryFieldClass, "w-36")}><SelectValue placeholder="Year" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All years</SelectItem>
                    <SelectItem value="2026">2026</SelectItem>
                    <SelectItem value="2027">2027</SelectItem>
                    <SelectItem value="2028">2028</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={histCategory} onValueChange={setHistCategory}>
                  <SelectTrigger className={cn(inventoryFieldClass, "w-44")}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All categories</SelectItem>
                    <SelectItem value="citizen">Citizen</SelectItem>
                    <SelectItem value="pr">PR</SelectItem>
                  </SelectContent>
                </Select>
                <Select value={histStatus} onValueChange={setHistStatus}>
                  <SelectTrigger className={cn(inventoryFieldClass, "w-40")}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All statuses</SelectItem>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="draft">Draft</SelectItem>
                    <SelectItem value="expired">Expired</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="overflow-x-auto rounded-xl border border-[#D7E3F5]">
                <table className="min-w-full text-sm">
                  <thead className="bg-[#EEF3FB] text-left text-[#334155]">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Configuration</th>
                      <th className="px-3 py-2.5 font-semibold">Effective From</th>
                      <th className="px-3 py-2.5 font-semibold">Effective To</th>
                      <th className="px-3 py-2.5 font-semibold">Age Group</th>
                      <th className="px-3 py-2.5 font-semibold">Employer %</th>
                      <th className="px-3 py-2.5 font-semibold">Employee %</th>
                      <th className="px-3 py-2.5 font-semibold">Total %</th>
                      <th className="px-3 py-2.5 font-semibold">Status</th>
                      <th className="px-3 py-2.5 font-semibold">Version</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredHistory.map((h, i) => (
                      <tr key={`${h.configurationId}-${h.ageGroup}-${i}`} className="border-t border-[#E6EDF8]">
                        <td className="px-3 py-2">{h.configurationName}</td>
                        <td className="px-3 py-2 tabular-nums">{iso(h.effectiveFrom)}</td>
                        <td className="px-3 py-2 tabular-nums">{h.effectiveTo ? iso(h.effectiveTo) : "Open"}</td>
                        <td className="px-3 py-2">{h.ageGroup}</td>
                        <td className="px-3 py-2 tabular-nums">{h.employerPercent}</td>
                        <td className="px-3 py-2 tabular-nums">{h.employeePercent}</td>
                        <td className="px-3 py-2 tabular-nums font-semibold">{h.totalPercent}</td>
                        <td className="px-3 py-2"><Badge variant="secondary">{h.status}</Badge></td>
                        <td className="px-3 py-2 tabular-nums">{h.version}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </TabsContent>

            <TabsContent value="calculator" className="mt-4 space-y-4">
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                <Field label="Employee Date of Birth">
                  <Input type="date" className={inventoryFieldClass} value={calcDob} onChange={(e) => setCalcDob(e.target.value)} />
                </Field>
                <Field label="Payroll Month">
                  <Input type="month" className={inventoryFieldClass} value={calcMonth} onChange={(e) => setCalcMonth(e.target.value)} />
                </Field>
                <Field label="Ordinary Wages (SGD)">
                  <Input className={inventoryFieldClass} value={calcOw} onChange={(e) => setCalcOw(e.target.value)} />
                </Field>
                <Field label="Additional Wages (SGD)">
                  <Input className={inventoryFieldClass} value={calcAw} onChange={(e) => setCalcAw(e.target.value)} />
                </Field>
                <Field label="Citizenship Status">
                  <Select value={calcCitizenship} onValueChange={setCalcCitizenship}>
                    <SelectTrigger className={inventoryFieldClass}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="citizen">Singapore Citizen</SelectItem>
                      <SelectItem value="pr">Permanent Resident</SelectItem>
                      <SelectItem value="foreigner">Foreigner</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="PR Year">
                  <Select value={calcPrYear} onValueChange={setCalcPrYear} disabled={calcCitizenship !== "pr"}>
                    <SelectTrigger className={inventoryFieldClass}><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="1">1st Year</SelectItem>
                      <SelectItem value="2">2nd Year</SelectItem>
                      <SelectItem value="3">3rd Year Onwards</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Button
                type="button"
                className={cn("gap-2", inventoryCreateButtonClass)}
                style={inventoryCreateButtonStyle}
                disabled={calcBusy}
                onClick={() => void runCalculator()}
              >
                <Calculator className="h-4 w-4" />
                {calcBusy ? "Calculating…" : "Calculate CPF"}
              </Button>
              {calcResult && (
                <div className="grid gap-3 rounded-2xl border border-[#D7E3F5] bg-[#F8FAFD] p-4 md:grid-cols-2 xl:grid-cols-3">
                  <Result label="Applicable Age Group" value={calcResult.ageGroupLabel} />
                  <Result label="Configuration" value={calcResult.configurationName || "Built-in fallback"} />
                  <Result label="Effective From" value={calcResult.effectiveFrom || "—"} />
                  <Result label="Employer %" value={`${calcResult.employerPercent}%`} />
                  <Result label="Employee %" value={`${calcResult.employeePercent}%`} />
                  <Result label="Employer CPF" value={`S$${Number(calcResult.employerCpf).toFixed(2)}`} />
                  <Result label="Employee CPF" value={`S$${Number(calcResult.employeeCpf).toFixed(2)}`} />
                  <Result label="Total CPF" value={`S$${Number(calcResult.totalCpf).toFixed(2)}`} />
                  <div className="md:col-span-2 xl:col-span-3">
                    <div className="text-xs font-semibold uppercase text-[#64748B]">Breakdown</div>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm text-[#334155]">
                      {(calcResult.breakdown || []).map((line: string, i: number) => (
                        <li key={i}>{line}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              )}
            </TabsContent>

            <TabsContent value="audit" className="mt-4">
              <div className="overflow-x-auto rounded-xl border border-[#D7E3F5]">
                <table className="min-w-full text-sm">
                  <thead className="bg-[#EEF3FB] text-left text-[#334155]">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">When</th>
                      <th className="px-3 py-2.5 font-semibold">Admin</th>
                      <th className="px-3 py-2.5 font-semibold">Action</th>
                      <th className="px-3 py-2.5 font-semibold">Effective</th>
                      <th className="px-3 py-2.5 font-semibold">Version</th>
                      <th className="px-3 py-2.5 font-semibold">Result</th>
                      <th className="px-3 py-2.5 font-semibold">Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audit.length === 0 ? (
                      <tr><td colSpan={7} className="px-3 py-6 text-center text-[#94A3B8]">No audit records yet.</td></tr>
                    ) : (
                      audit.map((a) => (
                        <tr key={a.id} className="border-t border-[#E6EDF8]">
                          <td className="px-3 py-2 tabular-nums">{new Date(a.created_at).toLocaleString()}</td>
                          <td className="px-3 py-2">{a.admin_name || "—"}</td>
                          <td className="px-3 py-2">{a.action_type}</td>
                          <td className="px-3 py-2 tabular-nums">
                            {a.effective_from ? `${iso(a.effective_from)}${a.effective_to ? ` – ${iso(a.effective_to)}` : ""}` : "—"}
                          </td>
                          <td className="px-3 py-2 tabular-nums">{a.configuration_version ?? "—"}</td>
                          <td className="px-3 py-2">
                            <Badge variant={a.success ? "secondary" : "destructive"}>
                              {a.success ? "OK" : "Failed"}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 text-[#64748B]">{a.change_reason || "—"}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>

      <Dialog open={passwordOpen} onOpenChange={setPasswordOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Confirm Your Identity</DialogTitle>
            <DialogDescription>
              For security reasons, enter your current administrator password to authorize this CPF configuration change.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2 text-sm">
            <div><span className="text-[#64748B]">Configuration Name:</span> <strong>{name || "—"}</strong></div>
            <div><span className="text-[#64748B]">Effective From:</span> <strong>{effectiveFrom || "—"}</strong></div>
            {changedAgeGroups.length > 0 && (
              <div className="rounded-xl border border-[#D7E3F5] bg-[#F8FAFD] p-3">
                <div className="mb-2 font-semibold text-[#0F1C33]">Changed Age Groups</div>
                {changedAgeGroups.map((g) => {
                  const orig = originalAgeGroups.find((o) => o.ageGroupKey === g.ageGroupKey);
                  return (
                    <div key={g.ageGroupKey} className="mb-1 text-[#334155]">
                      {g.ageGroupLabel}: Employer {orig?.employerPercent ?? "—"}% → {g.employerPercent}%, Employee {orig?.employeePercent ?? "—"}% → {g.employeePercent}%
                    </div>
                  );
                })}
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Administrator Password</Label>
              <div className="relative">
                <Input
                  type={showPassword ? "text" : "password"}
                  className={cn(inventoryFieldClass, "pr-10")}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete="current-password"
                />
                <button
                  type="button"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B]"
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <p className="text-xs text-[#64748B]">Signed in as {user?.username || "admin"}.</p>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={() => setPasswordOpen(false)}>
              Cancel
            </Button>
            <Button
              type="button"
              className={cn(inventoryCreateButtonClass)}
              style={inventoryCreateButtonStyle}
              disabled={saving}
              onClick={() => void verifyAndSave()}
            >
              {saving ? "Verifying…" : "Verify & Save Changes"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-[13px] font-semibold text-[#334155]">{label}</Label>
      {children}
    </div>
  );
}

function Result({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs font-semibold uppercase tracking-wide text-[#64748B]">{label}</div>
      <div className="mt-0.5 text-sm font-semibold text-[#0F1C33]">{value}</div>
    </div>
  );
}

export default CpfRateManagement;
