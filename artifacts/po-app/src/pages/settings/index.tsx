import { OptionalMark } from "@/components/optional-mark";
import { useState, useEffect } from "react";
import { useAuth } from "@/contexts/auth-context";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LogOut, User, Shield, Percent, Save, Mail, CheckCircle2, XCircle, Wifi, Hash, Building2, FileText, Wrench, ToggleLeft, ToggleRight, AlertTriangle, Info, Plus, Trash2, Barcode, Bot, Upload, FileSignature, ScrollText, Unlock, MapPin, Phone, Calendar, Zap, UploadCloud, RotateCcw, ChevronRight } from "lucide-react";
import { AiAssistantSettings } from "@/pages/settings/ai-assistant-settings";
import { Badge } from "@/components/ui/badge";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { Switch } from "@/components/ui/switch";
import { useGetSettings, useUpdateSettings, getGetSettingsQueryKey, useListCompanies, getListCompaniesQueryKey, getGetMeQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { useSearch } from "wouter";
import { cn } from "@/lib/utils";
import { ManagementPageHeader } from "@/operations-8june/components/layout/ManagementPageUI";
import {
  inventoryCreateButtonClass,
  inventoryCreateButtonStyle,
  inventoryFieldClass,
  inventorySelectTriggerClass,
} from "@/pages/inventory/inventory-page-ui";

const settingsFieldLabelClass = "text-[13px] font-semibold text-[#334155]";
const settingsModalShellClass = cn(
  "gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl",
  "shadow-[0_24px_64px_rgba(15,23,42,0.22)]",
  "max-h-[90vh] overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
  "[&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8",
  "[&>button]:items-center [&>button]:justify-center [&>button]:rounded-full",
  "[&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100",
  "[&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC] [&>button]:focus:ring-[#3B82F6]/30",
);
const settingsCancelBtnClass =
  "h-10 rounded-xl border-[#E2E8F0] bg-white px-5 text-[17px] font-semibold text-[#334155] hover:bg-[#F8FAFC]";

type RunningNumberConfig = {
  prefix: string;
  counter: string;
  suffix: string;
};

function formatCountryLabel(country?: string | null) {
  const raw = String(country || "").trim();
  if (!raw) return "Singapore";
  const compact = raw.replace(/\s+/g, " ");
  if (/^(sg|singapore|sg singapore)$/i.test(compact)) return "Singapore";
  if (/^(in|india)$/i.test(compact)) return "India";
  if (/^(my|malaysia)$/i.test(compact)) return "Malaysia";
  return compact.replace(/^sg\s+/i, "");
}

function formatFinancialYear(fy: { startDate?: string; endDate?: string } | null | undefined) {
  if (!fy?.startDate || !fy?.endDate) return "";
  const fmt = (iso: string) => {
    const [year, month, day] = iso.slice(0, 10).split("-").map(Number);
    if (!year || !month || !day) return iso;
    return new Date(year, month - 1, day).toLocaleDateString("en-GB", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  };
  return `${fmt(fy.startDate)} â€“ ${fmt(fy.endDate)}`;
}

export default function Settings() {
  const { user, logout, isAdmin, selectedCompany } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  // The open tab follows the address (/settings?tab=ai-assistant), so a link or the assistant
  // ("open AI assistant settings") can open a tab directly. Admin-only tabs fall back to Companies.
  const search = useSearch();
  const tabFromUrl = (() => {
    const wantedRaw = new URLSearchParams(search).get("tab");
    // Tax tab was moved into Companies (next to GST Registered).
    const wanted = wantedRaw === "tax" ? "companies" : wantedRaw;
    const SETTINGS_TABS = [{ value: "companies", adminOnly: true }, { value: "running-numbers", adminOnly: false }, { value: "currencies", adminOnly: true }, { value: "terms", adminOnly: true }, { value: "financial-years", adminOnly: true }, { value: "ai-assistant", adminOnly: true }, { value: "account", adminOnly: false }, { value: "letters", adminOnly: false }];
    const known = SETTINGS_TABS.find((t) => t.value === wanted);
    return known && (!known.adminOnly || isAdmin) ? known.value : null;
  })();
  const [activeTab, setActiveTab] = useState<string>(tabFromUrl || (isAdmin ? "companies" : "running-numbers"));
  useEffect(() => {
    if (tabFromUrl) setActiveTab(tabFromUrl);
  }, [tabFromUrl]);
  const changeTab = (value: string) => {
    setActiveTab(value);
    const params = new URLSearchParams(window.location.search);
    params.set("tab", value);
    window.history.replaceState(window.history.state, "", `${window.location.pathname}?${params.toString()}`);
  };

  const [gstInput, setGstInput] = useState<string>("");
  const [gstUnlocked, setGstUnlocked] = useState(false);
  const [gstPasswordMode, setGstPasswordMode] = useState<"unlock" | "save" | null>(null);
  const [gstPassword, setGstPassword] = useState("");
  const [gstSaving, setGstSaving] = useState(false);
  const [gstUnlocking, setGstUnlocking] = useState(false);
  const gstPasswordBusy = gstSaving || gstUnlocking;

  const [smtpHost, setSmtpHost] = useState("");
  const [smtpPort, setSmtpPort] = useState("587");
  const [smtpUser, setSmtpUser] = useState("");
  const [smtpPass, setSmtpPass] = useState("");
  const [smtpFrom, setSmtpFrom] = useState("");
  const [smtpEditing, setSmtpEditing] = useState(false);
  const [testingSmtp, setTestingSmtp] = useState(false);

  const [companyEdits, setCompanyEdits] = useState<Record<number, {
    name: string; address: string; phone: string; email: string; registrationNo: string; gstRegNo: string; logoUrl: string;
  }>>({});
  const [companyGstOn, setCompanyGstOn] = useState<Record<number, boolean>>({});
  const [savingCompany, setSavingCompany] = useState<number | null>(null);
  const [deletingCompany, setDeletingCompany] = useState<number | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<number | null>(null);
  const [deletePassword, setDeletePassword] = useState("");

  const [addCompanyOpen, setAddCompanyOpen] = useState(false);
  const [newCompany, setNewCompany] = useState({ name: "", country: "SG", registrationNo: "", gstRegistered: false, gstRegNo: "", address: "", email: "", phone: "", logoUrl: "" });
  const [addingCompany, setAddingCompany] = useState(false);

  const { data: companies, isLoading: companiesLoading } = useListCompanies({
    query: { queryKey: getListCompaniesQueryKey() },
  });

  const getCompanyField = (id: number, field: string, fallback: string) =>
    companyEdits[id]?.[field as keyof typeof companyEdits[0]] ?? fallback;

  const setCompanyField = (id: number, field: string, value: string) => {
    setCompanyEdits(prev => ({
      ...prev,
      [id]: { ...((prev[id]) || {}), [field]: value } as any,
    }));
  };

  const resolveCompanyGstOn = (company: { id: number; gstRegistered?: boolean | null; gstRegNo?: string | null }) => {
    if (companyGstOn[company.id] !== undefined) return companyGstOn[company.id];
    if (typeof (company as any).gstRegistered === "boolean") return (company as any).gstRegistered;
    return !!(company as any).gstRegNo;
  };

  const persistCompanyGst = async (
    company: { id: number; name: string; address?: string | null; phone?: string | null; email?: string | null; registrationNo?: string | null; gstRegNo?: string | null; logoUrl?: string | null },
    gstOn: boolean,
  ) => {
    const payload = {
      name: getCompanyField(company.id, "name", company.name),
      address: getCompanyField(company.id, "address", company.address || ""),
      phone: getCompanyField(company.id, "phone", company.phone || ""),
      email: getCompanyField(company.id, "email", company.email || ""),
      registrationNo: getCompanyField(company.id, "registrationNo", company.registrationNo || ""),
      gstRegistered: gstOn,
      gstRegNo: gstOn ? getCompanyField(company.id, "gstRegNo", (company as any).gstRegNo || "") : "",
      logoUrl: getCompanyField(company.id, "logoUrl", (company as any).logoUrl || ""),
    };
    const res = await fetch(`/api/companies/${company.id}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error("Failed to save");
    // Keep local override in sync; after logout/login the server value is the source of truth.
    setCompanyGstOn((prev) => ({ ...prev, [company.id]: gstOn }));
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: getListCompaniesQueryKey() }),
      queryClient.invalidateQueries({ queryKey: getGetMeQueryKey() }),
      queryClient.invalidateQueries({ queryKey: ["report-company-data"] }),
    ]);
  };

  const handleSaveCompany = async (company: { id: number; name: string; address?: string | null; phone?: string | null; email?: string | null; registrationNo?: string | null }) => {
    setSavingCompany(company.id);
    try {
      await persistCompanyGst(company as any, resolveCompanyGstOn(company as any));
      toast({ title: "Saved", description: "Company info updated successfully." });
    } catch {
      toast({ title: "Error", description: "Failed to update company info.", variant: "destructive" });
    } finally {
      setSavingCompany(null);
    }
  };

  const handleAddCompany = async () => {
    if (!newCompany.name.trim()) {
      toast({ title: "Name required", description: "Please enter a company name.", variant: "destructive" });
      return;
    }
    setAddingCompany(true);
    try {
      const res = await fetch("/api/companies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(newCompany),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create company");
      queryClient.invalidateQueries({ queryKey: getListCompaniesQueryKey() });
      setAddCompanyOpen(false);
      setNewCompany({ name: "", country: "SG", registrationNo: "", gstRegistered: false, gstRegNo: "", address: "", email: "", phone: "", logoUrl: "" });
      toast({ title: "Company created", description: `${data.name} has been added. Switch to it from the sidebar to configure its settings.` });
    } catch (err: any) {
      toast({ title: "Error", description: err.message || "Failed to create company.", variant: "destructive" });
    } finally {
      setAddingCompany(false);
    }
  };

  const handleDeleteCompany = async (id: number) => {
    if (!deletePassword) {
      toast({ title: "Password required", description: "Enter your login password to delete this company.", variant: "destructive" });
      return;
    }
    setDeletingCompany(id);
    try {
      const res = await fetch(`/api/companies/${id}`, {
        method: "DELETE",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: deletePassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || "Failed to delete");
      }
      queryClient.invalidateQueries({ queryKey: getListCompaniesQueryKey() });
      setDeleteConfirmId(null);
      setDeletePassword("");
      toast({ title: "Company deleted", description: "The company and all its data have been removed." });
    } catch (err: any) {
      toast({
        title: err?.message === "Incorrect password" ? "Incorrect password" : "Error",
        description: err.message,
        variant: "destructive",
      });
    } finally {
      setDeletingCompany(null);
    }
  };

  const [bankDetails, setBankDetails] = useState("");
  const [termsAndConditions, setTermsAndConditions] = useState("");
  const [quotationTerms, setQuotationTerms] = useState("");
  const [docsEditing, setDocsEditing] = useState(false);

  const [rnPO, setRnPO] = useState<RunningNumberConfig>({ prefix: "PO", counter: "0", suffix: "" });
  const [rnPQ, setRnPQ] = useState<RunningNumberConfig>({ prefix: "PQ", counter: "0", suffix: "" });
  const [rnQT, setRnQT] = useState<RunningNumberConfig>({ prefix: "QT", counter: "0", suffix: "" });
  const [rnSO, setRnSO] = useState<RunningNumberConfig>({ prefix: "SO", counter: "0", suffix: "" });
  const [rnINV, setRnINV] = useState<RunningNumberConfig>({ prefix: "INV", counter: "0", suffix: "" });
  const [rnDO, setRnDO] = useState<RunningNumberConfig>({ prefix: "DO", counter: "0", suffix: "" });
  const [rnGRN, setRnGRN] = useState<RunningNumberConfig>({ prefix: "GRN", counter: "0", suffix: "" });
  const [rnCN, setRnCN] = useState<RunningNumberConfig>({ prefix: "CN", counter: "0", suffix: "" });
  const [rnDN, setRnDN] = useState<RunningNumberConfig>({ prefix: "DN", counter: "0", suffix: "" });
  const [rnPI, setRnPI] = useState<RunningNumberConfig>({ prefix: "PI", counter: "0", suffix: "" });
  const [rnVPI, setRnVPI] = useState<RunningNumberConfig>({ prefix: "VPI", counter: "0", suffix: "" });
  const [rnPV, setRnPV] = useState<RunningNumberConfig>({ prefix: "PV", counter: "0", suffix: "" });
  const [rnIGR, setRnIGR] = useState<RunningNumberConfig>({ prefix: "IGR", counter: "0", suffix: "" });
  const [rnGIN, setRnGIN] = useState<RunningNumberConfig>({ prefix: "GIN", counter: "0", suffix: "" });
  const [rnST, setRnST] = useState<RunningNumberConfig>({ prefix: "ST", counter: "0", suffix: "" });
  const [rnSA, setRnSA] = useState<RunningNumberConfig>({ prefix: "SA", counter: "0", suffix: "" });
  const [rnSI, setRnSI] = useState<RunningNumberConfig>({ prefix: "STK", counter: "0", suffix: "" });
  const [rnFA, setRnFA] = useState<RunningNumberConfig>({ prefix: "FA", counter: "0", suffix: "" });
  const [rnED, setRnED] = useState<RunningNumberConfig>({ prefix: "DEP", counter: "0", suffix: "" });
  const [rnTS, setRnTS] = useState<RunningNumberConfig>({ prefix: "TS", counter: "0", suffix: "" });
  const [rnEMP, setRnEMP] = useState<RunningNumberConfig>({ prefix: "EMP", counter: "0", suffix: "" });
  const [rnBC, setRnBC] = useState<RunningNumberConfig>({ prefix: "BC", counter: "0", suffix: "" });
  const [rnEditing, setRnEditing] = useState(false);
  const [bcEditing, setBcEditing] = useState(false);

  const [maintEnabled, setMaintEnabled] = useState(false);
  const [maintStart, setMaintStart] = useState("");
  const [maintEnd, setMaintEnd] = useState("");
  const [maintMessage, setMaintMessage] = useState("");
  const [maintContact, setMaintContact] = useState("");
  const [maintSaving, setMaintSaving] = useState(false);
  const [maintLoaded, setMaintLoaded] = useState(false);


  useEffect(() => {
    fetch("/api/maintenance", { credentials: "include" })
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data) {
          setMaintEnabled(data.isEnabled ?? false);
          setMaintStart(data.scheduledStart ? data.scheduledStart.slice(0, 16) : "");
          setMaintEnd(data.scheduledEnd ? data.scheduledEnd.slice(0, 16) : "");
          setMaintMessage(data.message ?? "");
          setMaintContact(data.contactEmail ?? "");
          setMaintLoaded(true);
        }
      })
      .catch(() => {});
  }, []);

  const handleSaveMaintenance = async () => {
    setMaintSaving(true);
    try {
      const res = await fetch("/api/maintenance", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          isEnabled: maintEnabled,
          scheduledStart: maintStart ? new Date(maintStart).toISOString() : null,
          scheduledEnd: maintEnd ? new Date(maintEnd).toISOString() : null,
          message: maintMessage || null,
          contactEmail: maintContact || null,
        }),
      });
      if (!res.ok) throw new Error("Failed to save");
      window.dispatchEvent(new CustomEvent("maintenance-updated"));
      toast({ title: "Maintenance settings saved", description: maintEnabled ? "Maintenance mode is now active." : "Maintenance mode is now disabled." });
    } catch {
      toast({ title: "Error", description: "Failed to save maintenance settings.", variant: "destructive" });
    } finally {
      setMaintSaving(false);
    }
  };

  const { data: settings, isLoading: settingsLoading } = useGetSettings({
    query: { queryKey: getGetSettingsQueryKey() },
  });

  useEffect(() => {
    if (settings && !gstUnlocked) {
      setGstInput(String(settings.gstRate));
    }
    if (settings && !smtpEditing) {
      setSmtpHost(settings.smtpHost || "");
      setSmtpPort(settings.smtpPort || "587");
      setSmtpUser(settings.smtpUser || "");
      setSmtpFrom(settings.smtpFrom || "");
    }
    if (settings && !rnEditing) {
      setRnPO({ prefix: (settings as any).poPrefix ?? "PO", counter: String((settings as any).poCounter ?? 0), suffix: (settings as any).poSuffix ?? "" });
      setRnPQ({ prefix: (settings as any).pqPrefix ?? "PQ", counter: String((settings as any).pqCounter ?? 0), suffix: (settings as any).pqSuffix ?? "" });
      setRnQT({ prefix: (settings as any).qtPrefix ?? "QT", counter: String((settings as any).qtCounter ?? 0), suffix: (settings as any).qtSuffix ?? "" });
      setRnSO({ prefix: (settings as any).soPrefix ?? "SO", counter: String((settings as any).soCounter ?? 0), suffix: (settings as any).soSuffix ?? "" });
      setRnINV({ prefix: (settings as any).invPrefix ?? "INV", counter: String((settings as any).invCounter ?? 0), suffix: (settings as any).invSuffix ?? "" });
      setRnDO({ prefix: (settings as any).doPrefix ?? "DO", counter: String((settings as any).doCounter ?? 0), suffix: (settings as any).doSuffix ?? "" });
      setRnGRN({ prefix: (settings as any).grnPrefix ?? "GRN", counter: String((settings as any).grnCounter ?? 0), suffix: (settings as any).grnSuffix ?? "" });
      setRnCN({ prefix: (settings as any).cnPrefix ?? "CN", counter: String((settings as any).cnCounter ?? 0), suffix: (settings as any).cnSuffix ?? "" });
      setRnDN({ prefix: (settings as any).dnPrefix ?? "DN", counter: String((settings as any).dnCounter ?? 0), suffix: (settings as any).dnSuffix ?? "" });
      setRnPI({ prefix: (settings as any).piPrefix ?? "PI", counter: String((settings as any).piCounter ?? 0), suffix: (settings as any).piSuffix ?? "" });
      setRnVPI({ prefix: (settings as any).vpiPrefix ?? "VPI", counter: String((settings as any).vpiCounter ?? 0), suffix: (settings as any).vpiSuffix ?? "" });
      setRnPV({ prefix: (settings as any).pvPrefix ?? "PV", counter: String((settings as any).pvCounter ?? 0), suffix: (settings as any).pvSuffix ?? "" });
      setRnIGR({ prefix: (settings as any).igrPrefix ?? "IGR", counter: String((settings as any).igrCounter ?? 0), suffix: (settings as any).igrSuffix ?? "" });
      setRnGIN({ prefix: (settings as any).ginPrefix ?? "GIN", counter: String((settings as any).ginCounter ?? 0), suffix: (settings as any).ginSuffix ?? "" });
      setRnST({ prefix: (settings as any).stPrefix ?? "ST", counter: String((settings as any).stCounter ?? 0), suffix: (settings as any).stSuffix ?? "" });
      setRnSA({ prefix: (settings as any).saPrefix ?? "SA", counter: String((settings as any).saCounter ?? 0), suffix: (settings as any).saSuffix ?? "" });
      setRnSI({ prefix: (settings as any).siPrefix ?? "STK", counter: String((settings as any).siCounter ?? 0), suffix: (settings as any).siSuffix ?? "" });
      setRnFA({ prefix: (settings as any).faPrefix ?? "FA", counter: String((settings as any).faCounter ?? 0), suffix: (settings as any).faSuffix ?? "" });
      setRnED({ prefix: (settings as any).depPrefix ?? "DEP", counter: String((settings as any).depCounter ?? 0), suffix: (settings as any).depSuffix ?? "" });
      setRnTS({ prefix: (settings as any).tsPrefix ?? "TS", counter: String((settings as any).tsCounter ?? 0), suffix: (settings as any).tsSuffix ?? "" });
      setRnEMP({ prefix: (settings as any).empPrefix ?? "EMP", counter: String((settings as any).empCounter ?? 0), suffix: (settings as any).empSuffix ?? "" });
    }
    if (settings && !bcEditing) {
      setRnBC({ prefix: (settings as any).bcPrefix ?? "BC", counter: String((settings as any).bcCounter ?? 0), suffix: (settings as any).bcSuffix ?? "" });
    }
    if (settings && !docsEditing) {
      setBankDetails((settings as any).bankDetails ?? "");
      setTermsAndConditions((settings as any).termsAndConditions ?? "");
      setQuotationTerms((settings as any).quotationTerms ?? "");
    }
    if (settings && !lettersEditing) {
      setDemobLetterTemplate((settings as any).demobLetterTemplate ?? "");
      setDemobLetterName((settings as any).demobLetterName ?? "");
      setWorkContractTemplate((settings as any).workContractTemplate ?? "");
      setWorkContractName((settings as any).workContractName ?? "");
    }
  }, [settings]);

  const updateSettings = useUpdateSettings();

  const openGstPassword = (mode: "unlock" | "save") => {
    setGstPassword("");
    setGstPasswordMode(mode);
  };

  const handleUnlockGst = () => {
    openGstPassword("unlock");
  };

  const handleCancelGstUnlock = () => {
    setGstUnlocked(false);
    setGstInput(String(settings?.gstRate ?? 9));
  };

  const handleSaveGst = () => {
    const rate = parseFloat(gstInput);
    if (isNaN(rate) || rate < 0 || rate > 100) {
      toast({ title: "Invalid rate", description: "GST rate must be between 0 and 100.", variant: "destructive" });
      return;
    }
    openGstPassword("save");
  };

  const confirmGstUnlock = async () => {
    if (!gstPassword) {
      toast({ title: "Password required", description: "Enter your admin password to unlock GST.", variant: "destructive" });
      return;
    }
    setGstUnlocking(true);
    try {
      const response = await fetch("/api/auth/verify-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ password: gstPassword }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast({
          title: response.status === 401 ? "Incorrect password" : "Error",
          description: data.error || "Could not verify password.",
          variant: "destructive",
        });
        return;
      }
      setGstUnlocked(true);
      setGstInput(String(settings?.gstRate ?? 9));
      setGstPassword("");
      setGstPasswordMode(null);
      toast({ title: "Unlocked", description: "You can change the GST rate. Save to apply it." });
    } catch {
      toast({ title: "Error", description: "Failed to verify password.", variant: "destructive" });
    } finally {
      setGstUnlocking(false);
    }
  };

  const confirmGstSave = async () => {
    const rate = parseFloat(gstInput);
    if (!gstPassword) {
      toast({ title: "Password required", description: "Enter your admin password to update GST.", variant: "destructive" });
      return;
    }
    setGstSaving(true);
    try {
      const response = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ gstRate: rate, password: gstPassword }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast({
          title: response.status === 401 ? "Incorrect password" : "Error",
          description: data.error || "GST was not updated.",
          variant: "destructive",
        });
        return;
      }
      queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
      queryClient.invalidateQueries({ queryKey: ["report-company-data"] });
      setGstUnlocked(false);
      setGstPassword("");
      setGstPasswordMode(null);
      toast({ title: "Saved", description: "GST rate updated and applied across the application." });
    } catch {
      toast({ title: "Error", description: "Failed to update settings.", variant: "destructive" });
    } finally {
      setGstSaving(false);
    }
  };

  const confirmGstPassword = () => {
    if (gstPasswordMode === "unlock") return confirmGstUnlock();
    if (gstPasswordMode === "save") return confirmGstSave();
  };

  const handleSaveSmtp = () => {
    updateSettings.mutate(
      {
        data: {
          smtpHost,
          smtpPort,
          smtpUser,
          smtpFrom,
          ...(smtpPass ? { smtpPass } : {}),
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
          setSmtpEditing(false);
          setSmtpPass("");
          toast({ title: "Saved", description: "Email settings updated successfully." });
        },
        onError: () => {
          toast({ title: "Error", description: "Failed to update email settings.", variant: "destructive" });
        },
      }
    );
  };

  const handleSaveRunningNumbers = () => {
    updateSettings.mutate(
      {
        data: {
          poPrefix: rnPO.prefix, poCounter: parseInt(rnPO.counter) || 0, poSuffix: rnPO.suffix,
          pqPrefix: rnPQ.prefix, pqCounter: parseInt(rnPQ.counter) || 0, pqSuffix: rnPQ.suffix,
          qtPrefix: rnQT.prefix, qtCounter: parseInt(rnQT.counter) || 0, qtSuffix: rnQT.suffix,
          soPrefix: rnSO.prefix, soCounter: parseInt(rnSO.counter) || 0, soSuffix: rnSO.suffix,
          invPrefix: rnINV.prefix, invCounter: parseInt(rnINV.counter) || 0, invSuffix: rnINV.suffix,
          doPrefix: rnDO.prefix, doCounter: parseInt(rnDO.counter) || 0, doSuffix: rnDO.suffix,
          grnPrefix: rnGRN.prefix, grnCounter: parseInt(rnGRN.counter) || 0, grnSuffix: rnGRN.suffix,
          cnPrefix: rnCN.prefix, cnCounter: parseInt(rnCN.counter) || 0, cnSuffix: rnCN.suffix,
          dnPrefix: rnDN.prefix, dnCounter: parseInt(rnDN.counter) || 0, dnSuffix: rnDN.suffix,
          piPrefix: rnPI.prefix, piCounter: parseInt(rnPI.counter) || 0, piSuffix: rnPI.suffix,
          vpiPrefix: rnVPI.prefix, vpiCounter: parseInt(rnVPI.counter) || 0, vpiSuffix: rnVPI.suffix,
          pvPrefix: rnPV.prefix, pvCounter: parseInt(rnPV.counter) || 0, pvSuffix: rnPV.suffix,
          igrPrefix: rnIGR.prefix, igrCounter: parseInt(rnIGR.counter) || 0, igrSuffix: rnIGR.suffix,
          ginPrefix: rnGIN.prefix, ginCounter: parseInt(rnGIN.counter) || 0, ginSuffix: rnGIN.suffix,
          stPrefix: rnST.prefix, stCounter: parseInt(rnST.counter) || 0, stSuffix: rnST.suffix,
          saPrefix: rnSA.prefix, saCounter: parseInt(rnSA.counter) || 0, saSuffix: rnSA.suffix,
          siPrefix: rnSI.prefix, siCounter: parseInt(rnSI.counter) || 0, siSuffix: rnSI.suffix,
          faPrefix: rnFA.prefix, faCounter: parseInt(rnFA.counter) || 0, faSuffix: rnFA.suffix,
          depPrefix: rnED.prefix, depCounter: parseInt(rnED.counter) || 0, depSuffix: rnED.suffix,
          tsPrefix: rnTS.prefix, tsCounter: parseInt(rnTS.counter) || 0, tsSuffix: rnTS.suffix,
          empPrefix: rnEMP.prefix, empCounter: parseInt(rnEMP.counter) || 0, empSuffix: rnEMP.suffix,
          bcPrefix: rnBC.prefix, bcCounter: parseInt(rnBC.counter) || 0, bcSuffix: rnBC.suffix,
        } as any,
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
          setRnEditing(false);
          toast({ title: "Saved", description: "Running numbers updated successfully." });
        },
        onError: () => {
          toast({ title: "Error", description: "Failed to update running numbers.", variant: "destructive" });
        },
      }
    );
  };

  const [demobLetterTemplate, setDemobLetterTemplate] = useState("");
  const [demobLetterName, setDemobLetterName] = useState("");
  const [workContractTemplate, setWorkContractTemplate] = useState("");
  const [workContractName, setWorkContractName] = useState("");
  const [lettersEditing, setLettersEditing] = useState(false);

  const handleSaveLetters = () => {
    updateSettings.mutate(
      {
        data: {
          demobLetterTemplate,
          demobLetterName,
          workContractTemplate,
          workContractName,
        } as any,
      },
      {
        onSuccess: () => {
          setLettersEditing(false);
          queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
          toast({ title: "Saved", description: "Demobilization letter template saved successfully." });
        },
        onError: () => {
          toast({ title: "Error", description: "Failed to save letter template.", variant: "destructive" });
        },
      },
    );
  };

  const handleSaveBarcodeNumber = () => {
    updateSettings.mutate(
      {
        data: {
          bcPrefix: rnBC.prefix,
          bcCounter: parseInt(rnBC.counter) || 0,
          bcSuffix: rnBC.suffix,
        } as any,
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
          setBcEditing(false);
          toast({ title: "Saved", description: "Barcode number updated successfully." });
        },
        onError: () => {
          toast({ title: "Error", description: "Failed to update barcode number.", variant: "destructive" });
        },
      }
    );
  };

  const handleSaveDocs = () => {
    setDocsEditing(false);
    updateSettings.mutate(
      { data: { bankDetails, termsAndConditions, quotationTerms } as any },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
          toast({ title: "Saved", description: "Document settings updated successfully." });
        },
        onError: () => {
          toast({ title: "Error", description: "Failed to update document settings.", variant: "destructive" });
        },
      }
    );
  };

  function nextPreview(cfg: RunningNumberConfig) {
    const n = (parseInt(cfg.counter) || 0) + 1;
    return `${cfg.prefix}${String(n)}${cfg.suffix}`;
  }

  const handleTestSmtp = async () => {
    setTestingSmtp(true);
    try {
      const res = await fetch("/api/test-email", { method: "POST", credentials: "include" });
      const data = await res.json();
      if (res.ok) {
        toast({ title: "Connection Successful", description: data.message || "SMTP settings are working correctly." });
      } else {
        toast({ title: "Connection Failed", description: data.error || "Could not connect to SMTP server.", variant: "destructive" });
      }
    } catch {
      toast({ title: "Connection Failed", description: "Could not reach the server. Please try again.", variant: "destructive" });
    } finally {
      setTestingSmtp(false);
    }
  };

  return (
    <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 pb-8">
      <ManagementPageHeader title="Settings" />

      <Tabs value={activeTab} onValueChange={changeTab}>
        <TabsList className="w-full justify-start border-b rounded-none bg-transparent h-auto p-0 mb-6 gap-0">
          <TabsTrigger
            value="running-numbers"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 pb-3 pt-1 text-sm font-medium gap-2"
          >
            <Hash className="h-4 w-4" />
            Running Numbers
          </TabsTrigger>
          <TabsTrigger
            value="email"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 pb-3 pt-1 text-sm font-medium gap-2"
          >
            <Mail className="h-4 w-4" />
            Email
          </TabsTrigger>
          {isAdmin && (
            <TabsTrigger
              value="companies"
              className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 pb-3 pt-1 text-sm font-medium gap-2"
            >
              <Building2 className="h-4 w-4" />
              Companies
            </TabsTrigger>
          )}
          <TabsTrigger
            value="documents"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 pb-3 pt-1 text-sm font-medium gap-2"
          >
            <FileText className="h-4 w-4" />
            Documents
          </TabsTrigger>
          <TabsTrigger
            value="profile"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 pb-3 pt-1 text-sm font-medium gap-2"
          >
            <User className="h-4 w-4" />
            Profile
          </TabsTrigger>
          <TabsTrigger
            value="account"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 pb-3 pt-1 text-sm font-medium gap-2"
          >
            <Shield className="h-4 w-4" />
            Account
          </TabsTrigger>
          {isAdmin && (
            <TabsTrigger
              value="maintenance"
              className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 pb-3 pt-1 text-sm font-medium gap-2"
            >
              <Wrench className="h-4 w-4" />
              Maintenance
            </TabsTrigger>
          )}
          <TabsTrigger
            value="ai-assistant"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 pb-3 pt-1 text-sm font-medium gap-2"
          >
            <Bot className="h-4 w-4" />
            AI Assistant
          </TabsTrigger>
          <TabsTrigger
            value="letters"
            className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:shadow-none px-4 pb-3 pt-1 text-sm font-medium gap-2"
          >
            <FileText className="h-4 w-4" />
            Letters
          </TabsTrigger>
        </TabsList>

        {/* RUNNING NUMBERS */}
        <TabsContent value="running-numbers">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Hash className="h-5 w-5 text-primary" />
                Running Numbers
              </CardTitle>
              <CardDescription>
                Configure the prefix, last-used counter, and suffix for each document type. Next number = PREFIX + (counter + 1) + SUFFIX.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {settingsLoading ? (
                <div className="space-y-3">
                  {[1, 2, 3, 4, 5].map(i => <div key={i} className="h-16 bg-muted animate-pulse rounded-md" />)}
                </div>
              ) : (
                <>
                  {([
                    { label: "Purchase Quotation", state: rnPQ, setter: setRnPQ },
                    { label: "Purchase Order", state: rnPO, setter: setRnPO },
                    { label: "Vendor Proforma Invoice", state: rnVPI, setter: setRnVPI },
                    { label: "Goods Receipt Note (PO GRN)", state: rnGRN, setter: setRnGRN },
                    { label: "Debit Note", state: rnDN, setter: setRnDN },
                    { label: "Quotation", state: rnQT, setter: setRnQT },
                    { label: "Sales Order", state: rnSO, setter: setRnSO },
                    { label: "Proforma Invoice", state: rnPI, setter: setRnPI },
                    { label: "Invoice (Tax Invoice)", state: rnINV, setter: setRnINV },
                    { label: "Delivery Order", state: rnDO, setter: setRnDO },
                    { label: "Credit Note", state: rnCN, setter: setRnCN },
                    { label: "Payment / Project Voucher", state: rnPV, setter: setRnPV },
                    { label: "Inventory Goods Receipt (IGR)", state: rnIGR, setter: setRnIGR },
                    { label: "Goods Issue Note (GIN)", state: rnGIN, setter: setRnGIN },
                    { label: "Stock Transfer", state: rnST, setter: setRnST },
                    { label: "Stock Adjustment", state: rnSA, setter: setRnSA },
                    { label: "Stock Item Code", state: rnSI, setter: setRnSI },
                    { label: "Barcode", state: rnBC, setter: setRnBC },
                    { label: "Fixed Asset Tag", state: rnFA, setter: setRnFA },
                    { label: "Employee Deployment", state: rnED, setter: setRnED },
                    { label: "Timesheet", state: rnTS, setter: setRnTS },
                    { label: "Employee ID", state: rnEMP, setter: setRnEMP },
                  ] as { label: string; state: RunningNumberConfig; setter: (v: RunningNumberConfig) => void }[]).map(({ label, state, setter }) => (
                    <div key={label} className="rounded-lg border p-4 space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-sm">{label}</span>
                        <span className="text-xs bg-muted text-muted-foreground px-2 py-1 rounded font-mono">
                          Next: <strong>{nextPreview(state)}</strong>
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-3">
                        <div className="space-y-1.5">
                          <Label className="text-xs">Prefix</Label>
                          <Input
                            value={state.prefix}
                            onChange={e => { setter({ ...state, prefix: e.target.value }); setRnEditing(true); }}
                            disabled={!isAdmin}
                            placeholder="e.g. PO"
                            className="font-mono"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs">Last Counter</Label>
                          <Input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={state.counter}
                            onChange={e => { const v = e.target.value.replace(/[^0-9]/g, ""); setter({ ...state, counter: v }); setRnEditing(true); }}
                            disabled={!isAdmin}
                            placeholder="e.g. 0"
                            className="font-mono w-full"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-xs">Suffix</Label>
                          <Input
                            value={state.suffix}
                            onChange={e => { setter({ ...state, suffix: e.target.value }); setRnEditing(true); }}
                            disabled={!isAdmin}
                            placeholder="optional"
                            className="font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                  <div className="flex items-center gap-3">
                    {isAdmin && (
                      <Button
                        onClick={handleSaveRunningNumbers}
                        disabled={updateSettings.isPending}
                        className={cn("gap-2", inventoryCreateButtonClass)}
                        style={inventoryCreateButtonStyle}
                      >
                        <Save className="h-4 w-4" />
                        {updateSettings.isPending ? "Saving..." : "Save Running Numbers"}
                      </Button>
                    )}
                    {!isAdmin && (
                      <p className="text-xs text-muted-foreground">Only administrators can change running numbers.</p>
                    )}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <Dialog
          open={gstPasswordMode !== null}
          onOpenChange={(open) => {
            if (!open && !gstPasswordBusy) setGstPasswordMode(null);
          }}
        >
          <DialogContent className={cn(settingsModalShellClass, "sm:max-w-md")}>
            <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
              <div
                className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
                aria-hidden
              />
              <DialogHeader className="relative space-y-0 text-left">
                <div className="flex items-start gap-3 pr-10">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                    {gstPasswordMode === "unlock" ? (
                      <Unlock className="h-5 w-5" strokeWidth={2.1} />
                    ) : (
                      <Percent className="h-5 w-5" strokeWidth={2.1} />
                    )}
                  </span>
                  <div className="min-w-0 pt-0.5">
                    <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                      {gstPasswordMode === "unlock" ? "Unlock GST rate" : "Confirm GST update"}
                    </DialogTitle>
                    <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                      {gstPasswordMode === "unlock"
                        ? "Enter your admin password to unlock the GST rate field."
                        : "Enter your admin password. The new GST rate applies across the application only when the password is correct."}
                    </DialogDescription>
                  </div>
                </div>
              </DialogHeader>
            </div>
            <div className="space-y-1.5 px-6 py-5">
              <Label htmlFor="gst-password" className={settingsFieldLabelClass}>Admin Password</Label>
              <Input
                id="gst-password"
                type="password"
                autoComplete="current-password"
                value={gstPassword}
                onChange={(e) => setGstPassword(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") confirmGstPassword(); }}
                className={inventoryFieldClass}
              />
            </div>
            <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
              <Button
                variant="outline"
                onClick={() => setGstPasswordMode(null)}
                disabled={gstPasswordBusy}
                className={settingsCancelBtnClass}
              >
                Cancel
              </Button>
              <Button
                onClick={confirmGstPassword}
                disabled={gstPasswordBusy}
                className={cn(inventoryCreateButtonClass, "px-5")}
                style={inventoryCreateButtonStyle}
              >
                {gstPasswordMode === "unlock"
                  ? (gstUnlocking ? "Verifying..." : "Unlock")
                  : (gstSaving ? "Saving..." : "Update GST")}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* EMAIL */}
        <TabsContent value="email">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Mail className="h-5 w-5 text-primary" />
                Email (SMTP) Settings
              </CardTitle>
              <CardDescription>
                Configure the outgoing mail server for <strong>{selectedCompany?.name ?? "this company"}</strong>. All documents sent while this company is active will use these SMTP credentials.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {settingsLoading ? (
                <div className="space-y-2">
                  <div className="h-10 bg-muted animate-pulse rounded-md" />
                  <div className="h-10 bg-muted animate-pulse rounded-md" />
                </div>
              ) : (
                <>
                  <div className="flex items-center gap-2 mb-2">
                    {settings?.smtpConfigured ? (
                      <><CheckCircle2 className="h-4 w-4 text-emerald-600" /><span className="text-sm text-emerald-600 font-medium">Email is configured and ready</span></>
                    ) : (
                      <><XCircle className="h-4 w-4 text-muted-foreground" /><span className="text-sm text-muted-foreground">Email not yet configured</span></>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label htmlFor="smtpHost">SMTP Host</Label>
                      <Input
                        id="smtpHost"
                        placeholder="smtp.gmail.com"
                        value={smtpHost}
                        onChange={e => { setSmtpEditing(true); setSmtpHost(e.target.value); }}
                        disabled={!isAdmin}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="smtpPort">SMTP Port</Label>
                      <Input
                        id="smtpPort"
                        placeholder="587"
                        value={smtpPort}
                        onChange={e => { setSmtpEditing(true); setSmtpPort(e.target.value); }}
                        disabled={!isAdmin}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="smtpUser">Username / Email</Label>
                    <Input
                      id="smtpUser"
                      placeholder="your@email.com"
                      value={smtpUser}
                      onChange={e => { setSmtpEditing(true); setSmtpUser(e.target.value); }}
                      disabled={!isAdmin}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="smtpPass">Password / App Password</Label>
                    <Input
                      id="smtpPass"
                      name="smtp_app_password"
                      type="text"
                      autoComplete="nope"
                      placeholder={settings?.smtpConfigured ? "â€¢â€¢â€¢â€¢â€¢â€¢â€¢â€¢  (leave blank to keep current)" : "Enter password"}
                      value={smtpPass}
                      onChange={e => { setSmtpEditing(true); setSmtpPass(e.target.value); }}
                      disabled={!isAdmin}
                      className={smtpPass ? "[-webkit-text-security:disc]" : undefined}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="smtpFrom">From Address</Label>
                    <Input
                      id="smtpFrom"
                      placeholder="RSV Infotech <noreply@rsvinfotech.com>"
                      value={smtpFrom}
                      onChange={e => { setSmtpEditing(true); setSmtpFrom(e.target.value); }}
                      disabled={!isAdmin}
                    />
                    <p className="text-xs text-muted-foreground">The "From" name and email shown to recipients.</p>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap pt-1">
                    {isAdmin && (
                      <Button
                        onClick={handleSaveSmtp}
                        disabled={updateSettings.isPending}
                        className={cn("gap-2", inventoryCreateButtonClass)}
                        style={inventoryCreateButtonStyle}
                      >
                        <Save className="h-4 w-4" />
                        {updateSettings.isPending ? "Saving..." : "Save Email Settings"}
                      </Button>
                    )}
                    {settings?.smtpConfigured && (
                      <Button
                        variant="outline"
                        onClick={handleTestSmtp}
                        disabled={testingSmtp || smtpEditing}
                        className="gap-2"
                      >
                        <Wifi className="h-4 w-4" />
                        {testingSmtp ? "Testing..." : "Test Connection"}
                      </Button>
                    )}
                  </div>
                  {!isAdmin && (
                    <p className="text-xs text-muted-foreground">Only administrators can change email settings.</p>
                  )}
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* PROFILE */}
        <TabsContent value="profile">
          <Card>
            <CardHeader>
              <CardTitle>Profile Information</CardTitle>
              <CardDescription>Your current session details.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-center gap-4">
                <div className="h-16 w-16 bg-primary/10 text-primary rounded-full flex items-center justify-center">
                  <User className="h-8 w-8" />
                </div>
                <div>
                  <div className="font-semibold text-lg">{user?.username}</div>
                  <div className="flex items-center gap-2 mt-1">
                    <Shield className="h-4 w-4 text-muted-foreground" />
                    <span className="text-sm text-muted-foreground capitalize">{user?.role === "external" ? "External User" : user?.role}</span>
                    {user?.role === "admin" && (
                      <Badge variant="default" className="ml-2 text-xs py-0">System Admin</Badge>
                    )}
                    {user?.role === "external" && (
                      <Badge variant="outline" className="ml-2 text-xs py-0 text-amber-600 border-amber-300 bg-amber-50">External</Badge>
                    )}
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* COMPANIES */}
        {/* COMPANIES */}
        <TabsContent value="companies">
          <div className="space-y-6">
            <div className="relative overflow-hidden rounded-2xl border border-[#DCE7F7] bg-gradient-to-r from-[#F4F8FF] via-white to-[#EAF2FF] px-6 py-5 shadow-[0_2px_10px_rgba(15,23,42,0.03)]">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-4">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#2563EB] to-[#3B82F6] text-white shadow-[0_8px_18px_rgba(37,99,235,0.28)]">
                    <Building2 className="h-6 w-6" />
                  </span>
                  <div>
                    <h2 className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                      Company Information
                    </h2>
                    <p className="mt-0.5 text-[13px] text-[#64748B]">
                      Enter details for each registered company. These appear on all generated PDF documents.
                    </p>
                  </div>
                </div>
                {isAdmin && (
                  <Button
                    onClick={() => setAddCompanyOpen(true)}
                    className={cn("h-10 gap-2 rounded-xl px-4 text-[14px] font-semibold shrink-0", inventoryCreateButtonClass)}
                    style={inventoryCreateButtonStyle}
                  >
                    <Plus className="h-4 w-4" />
                    Add Company
                  </Button>
                )}
              </div>
            </div>
            {companiesLoading ? (
              <div className="space-y-4">
                {[1, 2, 3].map(i => <div key={i} className="h-48 bg-muted animate-pulse rounded-2xl" />)}
              </div>
            ) : (
              (companies || []).map(company => {
                const isActiveCompany = selectedCompany?.id === company.id;
                const gstOn = resolveCompanyGstOn(company as any);
                const taxLabel = String((settings as any)?.taxLabel ?? "GST").replace(/\s*\(SG\)/gi, "").trim() || "GST";
                const logoSrc = companyEdits[company.id]?.logoUrl ?? (company as any).logoUrl;
                return (
                <Card key={company.id} className="overflow-hidden rounded-2xl border border-[#DCE6F5] bg-white shadow-[0_4px_18px_rgba(15,23,42,0.04)]">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6EEF9] bg-gradient-to-r from-[#F6F9FF] via-[#F9FBFF] to-[#F2F7FF] px-6 py-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h3 className="text-[18px] font-bold tracking-tight text-[#0F172A]">{company.name}</h3>
                        {isActiveCompany && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#BBF7D0] bg-[#DCFCE7] px-2.5 py-0.5 text-[12px] font-semibold text-[#15803D]">
                            <span className="h-1.5 w-1.5 rounded-full bg-[#16A34A]" />
                            Active
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center gap-1.5 text-[13px] font-medium text-[#64748B]">
                        <MapPin className="h-3.5 w-3.5 text-[#64748B]" />
                        <span>{formatCountryLabel(company.country)}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-[13px] font-semibold text-[#334155] shadow-xs whitespace-nowrap">
                        <Calendar className="h-3.5 w-3.5 text-[#2563EB]" />
                        Financial Year: {formatFinancialYear((company as { financialYear?: { startDate?: string; endDate?: string } | null }).financialYear) || "—"}
                        <Info className="h-3.5 w-3.5 text-[#64748B]" />
                      </span>
                      {isAdmin && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-9 w-9 rounded-xl text-[#DC2626] hover:bg-red-50 hover:text-[#DC2626]"
                          aria-label="Delete company"
                          onClick={() => {
                            setDeletePassword("");
                            setDeleteConfirmId(company.id);
                          }}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                  <CardContent className="space-y-5 p-6">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label className="flex items-center gap-1.5">
                          <Building2 className="h-4 w-4 text-[#1E3A8A]" />
                          Company Name <span className="text-red-500">*</span>
                        </Label>
                        <Input
                          value={getCompanyField(company.id, "name", company.name)}
                          onChange={e => setCompanyField(company.id, "name", e.target.value)}
                          className="h-11 rounded-xl border-[#E2E8F0] bg-white"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="flex items-center gap-1.5">
                          <FileText className="h-4 w-4 text-[#1E3A8A]" />
                          Company Registration No.
                        </Label>
                        <Input
                          value={getCompanyField(company.id, "registrationNo", (company as any).registrationNo || "")}
                          onChange={e => setCompanyField(company.id, "registrationNo", e.target.value)}
                          placeholder="e.g. 2020812581D"
                          className="h-11 rounded-xl border-[#E2E8F0] bg-white"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 items-end gap-4 md:grid-cols-12">
                      <div className="space-y-1.5 md:col-span-3">
                        <Label className="flex items-center gap-1.5">
                          <CheckCircle2 className="h-4 w-4 text-[#2563EB]" />
                          GST Registered
                        </Label>
                        <div className="flex h-11 items-center gap-3">
                          <Switch
                            checked={gstOn}
                            disabled={savingCompany === company.id}
                            onCheckedChange={async (val) => {
                              const prev = gstOn;
                              setCompanyGstOn((p) => ({ ...p, [company.id]: val }));
                              if (!val) setCompanyField(company.id, "gstRegNo", "");
                              setSavingCompany(company.id);
                              try {
                                await persistCompanyGst(company as any, val);
                                toast({
                                  title: val ? "GST turned on" : "GST turned off",
                                  description: "Saved. This stays the same after logout/login.",
                                });
                              } catch {
                                setCompanyGstOn((p) => ({ ...p, [company.id]: prev }));
                                toast({
                                  title: "Error",
                                  description: "Could not save GST setting.",
                                  variant: "destructive",
                                });
                              } finally {
                                setSavingCompany(null);
                              }
                            }}
                          />
                          <span className="whitespace-nowrap text-[14px] font-medium text-[#334155]">
                            {gstOn ? "Yes — GST registered" : "No GST"}
                          </span>
                        </div>
                      </div>

                      <div className="space-y-1.5 md:col-span-3">
                        <Label htmlFor={`gst-reg-${company.id}`} className="flex items-center gap-1.5">
                          <Percent className="h-4 w-4 text-[#2563EB]" />
                          GST Reg. No.
                        </Label>
                        <Input
                          id={`gst-reg-${company.id}`}
                          className="h-11 rounded-xl border-[#E2E8F0] bg-white"
                          disabled={!gstOn}
                          value={gstOn ? getCompanyField(company.id, "gstRegNo", (company as any).gstRegNo || "") : ""}
                          onChange={e => setCompanyField(company.id, "gstRegNo", e.target.value)}
                          placeholder="e.g. M90355277T"
                        />
                      </div>

                      <div className="space-y-1.5 md:col-span-2">
                        <Label htmlFor={isActiveCompany ? "gstRate" : undefined} className="flex items-center gap-1.5">
                          <Percent className="h-4 w-4 text-[#2563EB]" />
                          GST Rate (%)
                        </Label>
                        {isActiveCompany ? (
                          settingsLoading ? (
                            <div className="h-11 w-full bg-muted animate-pulse rounded-xl" />
                          ) : (
                            <div className="flex h-11 overflow-hidden rounded-xl border border-[#E2E8F0] bg-white focus-within:border-[#2B7BE8] focus-within:ring-1 focus-within:ring-[#3B82F6]/25">
                              <Input
                                id="gstRate"
                                type="text"
                                inputMode="decimal"
                                min="0"
                                max="100"
                                step="0.1"
                                value={gstUnlocked ? gstInput : (settings?.gstRate ?? 9)}
                                onChange={(e) => setGstInput(e.target.value)}
                                disabled={!isAdmin || !gstUnlocked}
                                className="h-full border-0 bg-transparent px-3 shadow-none focus-visible:ring-0"
                              />
                              <span className="flex items-center justify-center border-l border-[#E2E8F0] bg-[#F8FAFC] px-3 text-sm font-semibold text-[#64748B]">
                                %
                              </span>
                            </div>
                          )
                        ) : (
                          <div className="flex h-11 items-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-3">
                            <p className="text-sm text-muted-foreground">Switch company</p>
                          </div>
                        )}
                      </div>

                      <div className="md:col-span-4">
                        {isActiveCompany && !settingsLoading && (
                          <div className="flex min-h-[58px] items-center justify-between gap-3 rounded-xl border border-[#DCE7F7] bg-[#F4F8FF] px-3.5 py-2.5">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <Zap className="h-4 w-4 shrink-0 text-[#2563EB]" />
                              <div className="min-w-0 text-xs leading-tight">
                                <p className="font-semibold text-[#0F172A]">
                                  Current: {settings?.gstRate ?? 9}% {taxLabel}
                                </p>
                                <p className="mt-0.5 text-[#64748B]">
                                  {isAdmin && !gstUnlocked ? "— Unlock with admin password to change." : null}
                                  {!isAdmin ? "Only administrators can change the GST rate." : null}
                                  {isAdmin && gstUnlocked ? "Unlocked — enter new rate and save." : null}
                                </p>
                              </div>
                            </div>
                            {isAdmin && !gstUnlocked && (
                              <Button
                                type="button"
                                variant="outline"
                                onClick={handleUnlockGst}
                                disabled={gstPasswordBusy}
                                className="h-9 shrink-0 gap-1.5 rounded-xl border-[#BFDBFE] bg-white px-3 text-[13px] font-semibold text-[#2563EB] hover:bg-[#EFF6FF]"
                              >
                                <Unlock className="h-3.5 w-3.5" />
                                Unlock
                              </Button>
                            )}
                            {isAdmin && gstUnlocked && (
                              <div className="flex shrink-0 items-center gap-1.5">
                                <Button
                                  type="button"
                                  onClick={handleSaveGst}
                                  disabled={gstPasswordBusy}
                                  className={cn("h-9 shrink-0 gap-1 px-2.5 text-xs", inventoryCreateButtonClass)}
                                  style={inventoryCreateButtonStyle}
                                >
                                  <Save className="h-3.5 w-3.5" />
                                  {gstSaving ? "Saving..." : "Save"}
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  onClick={handleCancelGstUnlock}
                                  disabled={gstPasswordBusy}
                                  className="h-9 shrink-0 rounded-xl border-[#E2E8F0] bg-white px-2.5 text-xs font-semibold text-[#334155]"
                                >
                                  Cancel
                                </Button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                      <div className="space-y-1.5">
                        <Label className="flex items-center gap-1.5">
                          <MapPin className="h-4 w-4 text-[#2563EB]" />
                          Address
                        </Label>
                        <Input
                          value={getCompanyField(company.id, "address", (company as any).address || "")}
                          onChange={e => setCompanyField(company.id, "address", e.target.value)}
                          placeholder="Full address"
                          className="h-11 rounded-xl border-[#E2E8F0] bg-white"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="flex items-center gap-1.5">
                          <Phone className="h-4 w-4 text-[#1E3A8A]" />
                          Phone
                        </Label>
                        <Input
                          value={getCompanyField(company.id, "phone", company.phone || "")}
                          onChange={e => setCompanyField(company.id, "phone", e.target.value)}
                          placeholder="+65 6123 4567"
                          className="h-11 rounded-xl border-[#E2E8F0] bg-white"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="flex items-center gap-1.5">
                          <Mail className="h-4 w-4 text-[#2563EB]" />
                          Email
                        </Label>
                        <Input
                          value={getCompanyField(company.id, "email", company.email || "")}
                          onChange={e => setCompanyField(company.id, "email", e.target.value)}
                          placeholder="info@example.com"
                          className="h-11 rounded-xl border-[#E2E8F0] bg-white"
                        />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-end justify-between gap-4 pt-1">
                      <div className="space-y-2">
                        <Label className="flex items-center gap-1.5">
                          <FileText className="h-4 w-4 text-[#2563EB]" />
                          Company Logo <span className="text-xs font-normal text-[#64748B]">(JPG, PNG, SVG — max 2 MB)</span>
                        </Label>
                        <div className="flex flex-wrap items-center gap-3">
                          <div className="flex h-16 min-w-[300px] items-center justify-between gap-4 rounded-xl border border-dashed border-[#CBD5E1] bg-[#FAFCFF] px-4">
                            <div className="flex items-center gap-2.5 text-[13px] font-medium text-[#64748B]">
                              <UploadCloud className="h-5 w-5 text-[#2563EB]" />
                              <span>{logoSrc ? "Logo selected" : "No logo selected"}</span>
                            </div>
                            <label className="cursor-pointer">
                              <span className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white px-3.5 text-[13px] font-semibold text-[#0F172A] shadow-xs transition-colors hover:bg-[#F8FAFC]">
                                <Upload className="h-3.5 w-3.5" />
                                Upload Logo
                              </span>
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={e => {
                                  const file = e.target.files?.[0];
                                  if (!file) return;
                                  const reader = new FileReader();
                                  reader.onload = ev => setCompanyField(company.id, "logoUrl", ev.target?.result as string);
                                  reader.readAsDataURL(file);
                                  e.target.value = "";
                                }}
                              />
                            </label>
                          </div>

                          {logoSrc && (
                            <div className="relative group flex h-16 w-16 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-1.5">
                              <img
                                src={logoSrc}
                                alt="Logo preview"
                                className="max-h-full max-w-full object-contain"
                              />
                              <button
                                type="button"
                                onClick={() => setCompanyField(company.id, "logoUrl", "")}
                                className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-destructive text-[11px] font-bold text-white opacity-0 transition-opacity group-hover:opacity-100"
                                title="Remove logo"
                              >×</button>
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3">
                        <Button
                          onClick={() => handleSaveCompany(company as any)}
                          disabled={savingCompany === company.id}
                          className={cn("h-10 gap-2 rounded-xl px-5 text-[14px] font-semibold", inventoryCreateButtonClass)}
                          style={inventoryCreateButtonStyle}
                        >
                          <Save className="h-4 w-4" />
                          {savingCompany === company.id ? "Saving..." : "Save Changes"}
                          <ChevronRight className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
                );
              })
            )}
          </div>

          {/* Add Company Dialog */}
          <Dialog open={addCompanyOpen} onOpenChange={setAddCompanyOpen}>
            <DialogContent className={cn(settingsModalShellClass, "sm:max-w-lg")}>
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
                        Add New Company
                      </DialogTitle>
                      <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                        Creates a new company with its own isolated settings, SMTP, running numbers, GST rate, and documents. All admin users will be automatically assigned to it.
                      </DialogDescription>
                    </div>
                  </div>
                </DialogHeader>
              </div>
              <div className="space-y-4 px-6 py-5">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5 col-span-2">
                    <Label htmlFor="nc-name" className={settingsFieldLabelClass}>Company Name <span className="text-destructive">*</span></Label>
                    <Input
                      id="nc-name"
                      placeholder="e.g. My Company Pte. Ltd."
                      value={newCompany.name}
                      onChange={e => setNewCompany(p => ({ ...p, name: e.target.value }))}
                      className={inventoryFieldClass}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="nc-country" className={settingsFieldLabelClass}>Country <span className="text-destructive">*</span></Label>
                    <Select value={newCompany.country} onValueChange={v => setNewCompany(p => ({ ...p, country: v }))}>
                      <SelectTrigger id="nc-country" className={inventorySelectTriggerClass}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="SG">ðŸ‡¸ðŸ‡¬ Singapore</SelectItem>
                        <SelectItem value="IN">ðŸ‡®ðŸ‡³ India</SelectItem>
                        <SelectItem value="MY">ðŸ‡²ðŸ‡¾ Malaysia</SelectItem>
                        <SelectItem value="US">ðŸ‡ºðŸ‡¸ United States</SelectItem>
                        <SelectItem value="GB">ðŸ‡¬ðŸ‡§ United Kingdom</SelectItem>
                        <SelectItem value="AU">ðŸ‡¦ðŸ‡º Australia</SelectItem>
                        <SelectItem value="OTHER">Other</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="nc-reg" className={settingsFieldLabelClass}>Company Registration No.</Label>
                    <Input
                      id="nc-reg"
                      placeholder="e.g. 200812581D"
                      value={newCompany.registrationNo}
                      onChange={e => setNewCompany(p => ({ ...p, registrationNo: e.target.value }))}
                      className={inventoryFieldClass}
                    />
                  </div>
                  <div className="col-span-2 space-y-1.5">
                    <div className="flex flex-wrap items-end gap-4">
                      <div className="space-y-1.5">
                        <Label className={settingsFieldLabelClass}>GST Registered</Label>
                        <div className="flex h-10 items-center gap-3">
                          <Switch
                            checked={newCompany.gstRegistered}
                            onCheckedChange={val => setNewCompany(p => ({ ...p, gstRegistered: val, gstRegNo: val ? p.gstRegNo : "" }))}
                          />
                          <span className="whitespace-nowrap text-sm text-muted-foreground">
                            {newCompany.gstRegistered ? "Yes â€” GST registered" : "No GST"}
                          </span>
                        </div>
                      </div>
                      <div className="w-[200px] space-y-1.5">
                        <Label htmlFor="nc-gstreg" className={settingsFieldLabelClass}>GST Reg. No.</Label>
                        <Input
                          className={cn(inventoryFieldClass, "h-10")}
                          id="nc-gstreg"
                          disabled={!newCompany.gstRegistered}
                          placeholder="e.g. M90365727T"
                          value={newCompany.gstRegistered ? newCompany.gstRegNo : ""}
                          onChange={e => setNewCompany(p => ({ ...p, gstRegNo: e.target.value }))}
                        />
                      </div>
                      <div className="w-[88px] space-y-1.5">
                        <Label className={settingsFieldLabelClass}>GST Rate (%)</Label>
                        <div className="relative">
                          <Input
                            value={newCompany.country === "IN" ? "18" : "9"}
                            disabled
                            className={cn(inventoryFieldClass, "h-10 pr-8")}
                          />
                          <Percent className="absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        </div>
                      </div>
                    </div>
                    <p className="text-xs leading-5 text-muted-foreground">Default GST rate for selected country â€” change after create.</p>
                  </div>
                  <div className="space-y-1.5 col-span-2">
                    <Label htmlFor="nc-address" className={settingsFieldLabelClass}>Address</Label>
                    <Input
                      id="nc-address"
                      placeholder="Full registered address"
                      value={newCompany.address}
                      onChange={e => setNewCompany(p => ({ ...p, address: e.target.value }))}
                      className={inventoryFieldClass}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="nc-email" className={settingsFieldLabelClass}>Email</Label>
                    <Input
                      id="nc-email"
                      type="email"
                      placeholder="info@company.com"
                      value={newCompany.email}
                      onChange={e => setNewCompany(p => ({ ...p, email: e.target.value }))}
                      className={inventoryFieldClass}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="nc-phone" className={settingsFieldLabelClass}>Phone</Label>
                    <Input
                      id="nc-phone"
                      placeholder="+65 6123 4567"
                      value={newCompany.phone}
                      onChange={e => setNewCompany(p => ({ ...p, phone: e.target.value }))}
                      className={inventoryFieldClass}
                    />
                  </div>
                </div>
                {/* Logo upload for new company */}
                <div className="space-y-2">
                  <Label className={settingsFieldLabelClass}>Company Logo <span className="text-xs text-muted-foreground font-normal">optional â€” shown in sidebar</span></Label>
                  <div className="flex items-center gap-3">
                    {newCompany.logoUrl ? (
                      <div className="relative group">
                        <img src={newCompany.logoUrl} alt="Logo preview" className="h-10 w-auto object-contain rounded border bg-white p-1 max-w-[100px]" />
                        <button type="button" onClick={() => setNewCompany(p => ({ ...p, logoUrl: "" }))}
                          className="absolute -top-1.5 -right-1.5 h-4 w-4 rounded-full bg-destructive text-white text-[10px] font-bold flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">Ã—</button>
                      </div>
                    ) : (
                      <div className="h-10 w-20 rounded border border-dashed bg-muted/40 flex items-center justify-center text-xs text-muted-foreground">No logo</div>
                    )}
                    <label className="cursor-pointer">
                      <span className="inline-flex items-center gap-1.5 rounded-md border border-input bg-background px-3 py-1.5 text-sm font-medium hover:bg-muted transition-colors">
                        <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
                        Upload
                      </span>
                      <input type="file" accept="image/*" className="hidden" onChange={e => {
                        const file = e.target.files?.[0]; if (!file) return;
                        const reader = new FileReader();
                        reader.onload = ev => setNewCompany(p => ({ ...p, logoUrl: ev.target?.result as string }));
                        reader.readAsDataURL(file); e.target.value = "";
                      }} />
                    </label>
                  </div>
                </div>

                <p className="text-xs text-muted-foreground bg-muted rounded p-2">
                  Default GST rate will be set to <strong>{newCompany.country === "IN" ? "18%" : "9%"}</strong> based on the selected country. You can change it afterwards in Settings â†’ Companies.
                </p>
              </div>
              <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
                <Button variant="outline" onClick={() => setAddCompanyOpen(false)} disabled={addingCompany} className={settingsCancelBtnClass}>Cancel</Button>
                <Button
                  onClick={handleAddCompany}
                  disabled={addingCompany}
                  className={cn("gap-2", inventoryCreateButtonClass)}
                  style={inventoryCreateButtonStyle}
                >
                  <Plus className="h-4 w-4" />
                  {addingCompany ? "Creating..." : "Create Company"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          {/* Delete Confirmation Dialog */}
          <Dialog open={deleteConfirmId !== null} onOpenChange={open => { if (!open && deletingCompany === null) { setDeleteConfirmId(null); setDeletePassword(""); } }}>
            <DialogContent className={cn(settingsModalShellClass, "sm:max-w-md")}>
              <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
                <DialogHeader className="relative space-y-0 text-left">
                  <div className="flex items-start gap-3 pr-10">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EF4444] text-white shadow-[0_8px_18px_rgba(239,68,68,0.35)]">
                      <Trash2 className="h-5 w-5" strokeWidth={2.1} />
                    </span>
                    <div className="min-w-0 pt-0.5">
                      <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                        Delete Company
                      </DialogTitle>
                      <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                        This will permanently delete <strong>{(companies || []).find(c => c.id === deleteConfirmId)?.name}</strong> and all its documents, settings, vendors, customers, and stock data. Enter your login password to confirm.
                      </DialogDescription>
                    </div>
                  </div>
                </DialogHeader>
              </div>
              <div className="space-y-1.5 px-6 py-5">
                <Label htmlFor="delete-company-password" className={settingsFieldLabelClass}>Password</Label>
                <Input
                  id="delete-company-password"
                  type="password"
                  autoComplete="current-password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && deleteConfirmId) handleDeleteCompany(deleteConfirmId);
                  }}
                  placeholder="Enter your login password"
                  className={inventoryFieldClass}
                />
              </div>
              <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
                <Button variant="outline" onClick={() => { setDeleteConfirmId(null); setDeletePassword(""); }} disabled={deletingCompany !== null} className={settingsCancelBtnClass}>Cancel</Button>
                <Button
                  variant="destructive"
                  onClick={() => deleteConfirmId && handleDeleteCompany(deleteConfirmId)}
                  disabled={deletingCompany !== null}
                  className="h-10 gap-2 rounded-xl px-5"
                >
                  {deletingCompany !== null ? "Deleting..." : "OK"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </TabsContent>

        {/* DOCUMENTS */}
        <TabsContent value="documents">
          <div className="space-y-5">
            {/* Bank Details */}
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileText className="h-5 w-5 text-primary" />
                  Bank Account Details
                </CardTitle>
                <CardDescription>
                  Printed at the bottom of all invoices and quotations.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <RichTextEditor
                  value={bankDetails}
                  onChange={(v) => { setDocsEditing(true); setBankDetails(v); }}
                  placeholder="Account No: 1234567890&#10;Account Name: Your Company&#10;Bank: Bank Name&#10;Swift / IFSC: XXXXXXXX"
                  disabled={!isAdmin}
                  expandable={false}
                />
                <p className="text-xs text-muted-foreground">Formatting (bold, lists) will render in the PDF exactly as typed here.</p>
              </CardContent>
            </Card>

            {/* Invoice T&C */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Invoice Terms &amp; Conditions</CardTitle>
                <CardDescription>
                  Printed at the bottom of <strong>Tax Invoices</strong> only.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <RichTextEditor
                  value={termsAndConditions}
                  onChange={(v) => { setDocsEditing(true); setTermsAndConditions(v); }}
                  placeholder="Use the toolbar to add numbered lists, bullet points, bold text, etc."
                  disabled={!isAdmin}
                  expandable={false}
                />
                <p className="text-xs text-muted-foreground">Formatting (bold, numbered lists, bullets) will render in the PDF exactly as typed here.</p>
              </CardContent>
            </Card>

            {/* Quotation T&C */}
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Quotation Terms &amp; Conditions</CardTitle>
                <CardDescription>
                  Printed at the bottom of <strong>Quotations</strong> only. Leave blank to omit from quotation PDFs.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <RichTextEditor
                  value={quotationTerms}
                  onChange={(v) => { setDocsEditing(true); setQuotationTerms(v); }}
                  placeholder="Use the toolbar to add numbered lists, bullet points, bold text, etc."
                  disabled={!isAdmin}
                  expandable={false}
                />
                <p className="text-xs text-muted-foreground">Formatting (bold, numbered lists, bullets) will render in the PDF exactly as typed here.</p>
              </CardContent>
            </Card>

            {isAdmin && (
              <div className="flex justify-end">
                <Button
                  onClick={handleSaveDocs}
                  className={cn("gap-2", inventoryCreateButtonClass)}
                  style={inventoryCreateButtonStyle}
                >
                  <Save className="h-4 w-4" />
                  Save Document Settings
                </Button>
              </div>
            )}
            {!isAdmin && (
              <p className="text-xs text-muted-foreground">Only administrators can change the document settings.</p>
            )}
          </div>
        </TabsContent>

        {/* MAINTENANCE */}
        {isAdmin && (
          <TabsContent value="maintenance">
            <div className="space-y-4">
              <Card className={maintEnabled ? "border-amber-300 bg-amber-50/50 dark:bg-amber-950/10" : ""}>
                <CardHeader>
                  <CardTitle className="flex items-center gap-2">
                    <Wrench className="h-5 w-5 text-primary" />
                    Maintenance Mode
                  </CardTitle>
                  <CardDescription>
                    When enabled, all non-admin users will see a maintenance page instead of the application.
                    Admins can still access and use the app normally.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="flex items-center justify-between p-4 rounded-lg border bg-background">
                    <div>
                      <div className="font-medium flex items-center gap-2">
                        Enable Maintenance Mode
                        {maintEnabled && (
                          <Badge className="bg-amber-500 hover:bg-amber-600 text-xs">Active</Badge>
                        )}
                      </div>
                      <div className="text-sm text-muted-foreground mt-0.5">
                        {maintEnabled
                          ? "Users are currently seeing the maintenance page."
                          : "App is accessible to all users."}
                      </div>
                    </div>
                    <Switch
                      checked={maintEnabled}
                      onCheckedChange={setMaintEnabled}
                    />
                  </div>

                  {maintEnabled && (
                    <div className="rounded-md border border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-900 px-4 py-3 flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5 shrink-0" />
                      <p className="text-sm text-amber-800 dark:text-amber-200">
                        <strong>Maintenance mode is ON.</strong> All regular users are currently blocked from accessing the application.
                        Remember to turn this off when maintenance is complete.
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="maintStart">Scheduled Start</Label>
                      <Input
                        id="maintStart"
                        type="datetime-local"
                        value={maintStart}
                        onChange={e => setMaintStart(e.target.value)}
                      />
                      <p className="text-xs text-muted-foreground">When the maintenance window begins.</p>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="maintEnd">Scheduled End</Label>
                      <Input
                        id="maintEnd"
                        type="datetime-local"
                        value={maintEnd}
                        onChange={e => setMaintEnd(e.target.value)}
                      />
                      <p className="text-xs text-muted-foreground">Shown as countdown on the maintenance page.</p>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="maintMessage">Message to Users</Label>
                    <Textarea
                      id="maintMessage"
                      rows={3}
                      placeholder="We are currently performing scheduled maintenance to improve our services. We apologize for any inconvenience."
                      value={maintMessage}
                      onChange={e => setMaintMessage(e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">This message will be shown on the maintenance page.</p>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="maintContact">Support Email <OptionalMark /></Label>
                    <Input
                      id="maintContact"
                      type="email"
                      placeholder="support@example.com"
                      value={maintContact}
                      onChange={e => setMaintContact(e.target.value)}
                    />
                    <p className="text-xs text-muted-foreground">Users can click this to email support during maintenance.</p>
                  </div>

                  <div className="flex justify-end pt-1">
                    <Button
                      onClick={handleSaveMaintenance}
                      disabled={maintSaving}
                      className={cn("gap-2", inventoryCreateButtonClass)}
                      style={inventoryCreateButtonStyle}
                    >
                      <Save className="h-4 w-4" />
                      {maintSaving ? "Saving..." : "Save Maintenance Settings"}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </div>
          </TabsContent>
        )}

        {/* LETTERS */}
        <TabsContent value="letters">
          <Card className="overflow-hidden border-[#D8E3F4] shadow-[0_8px_24px_rgba(30,58,138,0.06)]">
            <CardHeader className="relative border-b border-[#E6EDF8] bg-gradient-to-br from-[#F7F9FD] via-white to-[#EEF4FC] pb-5">
              <div className="min-w-0 space-y-2">
                <CardTitle className="flex items-center gap-2.5 text-xl font-semibold tracking-tight text-[#0F1C33]">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EEF3FB] text-[#2B7BE8] ring-1 ring-[#D7E3F5]">
                    <FileText className="h-5 w-5" />
                  </span>
                  Letters
                </CardTitle>
                <CardDescription className="max-w-2xl text-sm leading-relaxed text-[#64748B]">
                  Upload .docx templates once. BizOne fills employee details automatically when you generate
                  contracts or demobilization letters.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 p-5 md:p-6">
              {settingsLoading ? (
                <div className="h-40 animate-pulse rounded-2xl bg-muted" />
              ) : (
                <>
                  {/* 1. Employee Work Contract */}
                  <div className="rounded-2xl border border-[#DCE5F5] bg-white p-5 shadow-sm md:p-6">
                    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EEF3FB] text-[#2B7BE8] ring-1 ring-[#D7E3F5]">
                          <FileSignature className="h-5 w-5" />
                        </span>
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-[#EEF3FB] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-[#2F4FC4]">
                              01
                            </span>
                            <h3 className="text-base font-semibold text-[#0F1C33]">Employee Work Contract</h3>
                          </div>
                          <p className="text-sm leading-relaxed text-[#64748B]">
                            Used on the Employee page for contract download. Placeholders are filled from employee and company data.
                          </p>
                        </div>
                      </div>
                      {workContractName ? (
                        <span className="inline-flex max-w-full items-center gap-1.5 truncate rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-700">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          <span className="truncate">{workContractName}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-500">
                          No file uploaded
                        </span>
                      )}
                    </div>
                    <label
                      className={`flex cursor-pointer flex-col gap-2.5 rounded-xl border border-dashed px-4 py-4 transition-colors ${
                        isAdmin
                          ? "border-[#C5D4EE] bg-[#F8FAFD] hover:border-[#2B7BE8]/50 hover:bg-[#F0F5FC]"
                          : "cursor-not-allowed border-slate-200 bg-slate-50 opacity-70"
                      }`}
                    >
                      <div className="flex items-center gap-2 text-sm font-semibold text-[#1E3A8A]">
                        <Upload className="h-4 w-4" />
                        {workContractName ? "Replace contract template" : "Choose contract template"}
                      </div>
                      <Input
                        type="file"
                        accept=".docx,.doc,.html,.txt"
                        disabled={!isAdmin}
                        className="h-10 cursor-pointer border-0 bg-transparent p-0 text-sm shadow-none file:mr-3 file:rounded-md file:border-0 file:bg-[#EEF3FB] file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-[#1E3A8A]"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = () => {
                            if (typeof reader.result === "string") {
                              setWorkContractTemplate(reader.result);
                              setWorkContractName(file.name);
                              setLettersEditing(true);
                            }
                          };
                          reader.readAsDataURL(file);
                        }}
                      />
                      <p className="text-sm text-[#7B8BA5]">Accepted: .docx, .doc, .html, .txt</p>
                    </label>
                  </div>

                  {/* 2. Demobilization Letter */}
                  <div className="rounded-2xl border border-[#DCE5F5] bg-white p-5 shadow-sm md:p-6">
                    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#EEF3FB] text-[#2B7BE8] ring-1 ring-[#D7E3F5]">
                          <ScrollText className="h-5 w-5" />
                        </span>
                        <div className="min-w-0 space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-[#EEF3FB] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-[#2F4FC4]">
                              02
                            </span>
                            <h3 className="text-base font-semibold text-[#0F1C33]">Demobilization Letter Template</h3>
                          </div>
                          <p className="text-sm leading-relaxed text-[#64748B]">
                            Auto-filled when generating demobilization letters from the Employee page.
                          </p>
                        </div>
                      </div>
                      {demobLetterName ? (
                        <span className="inline-flex max-w-full items-center gap-1.5 truncate rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-700">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          <span className="truncate">{demobLetterName}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-500">
                          No file uploaded
                        </span>
                      )}
                    </div>
                    <label
                      className={`flex cursor-pointer flex-col gap-2.5 rounded-xl border border-dashed px-4 py-4 transition-colors ${
                        isAdmin
                          ? "border-[#C5D4EE] bg-[#F8FAFD] hover:border-[#2B7BE8]/50 hover:bg-[#F0F5FC]"
                          : "cursor-not-allowed border-slate-200 bg-slate-50 opacity-70"
                      }`}
                    >
                      <div className="flex items-center gap-2 text-sm font-semibold text-[#1E3A8A]">
                        <Upload className="h-4 w-4" />
                        {demobLetterName ? "Replace demobilization template" : "Choose demobilization template"}
                      </div>
                      <Input
                        type="file"
                        accept=".docx,.doc,.html,.txt"
                        disabled={!isAdmin}
                        className="h-10 cursor-pointer border-0 bg-transparent p-0 text-sm shadow-none file:mr-3 file:rounded-md file:border-0 file:bg-[#EEF3FB] file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-[#1E3A8A]"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = () => {
                            if (typeof reader.result === "string") {
                              setDemobLetterTemplate(reader.result);
                              setDemobLetterName(file.name);
                              setLettersEditing(true);
                            }
                          };
                          reader.readAsDataURL(file);
                        }}
                      />
                      <p className="text-sm text-[#7B8BA5]">Accepted: .docx, .doc, .html, .txt</p>
                    </label>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E6EDF8] pt-4">
                    <p className="text-sm text-[#7B8BA5]">
                      {lettersEditing
                        ? "You have unsaved template changes."
                        : "Templates are applied company-wide after you save."}
                    </p>
                    <div className="flex items-center gap-3">
                      {isAdmin ? (
                        <Button
                          onClick={handleSaveLetters}
                          disabled={updateSettings.isPending}
                          className={cn("gap-2", inventoryCreateButtonClass)}
                          style={inventoryCreateButtonStyle}
                        >
                          <Save className="h-4 w-4" />
                          {updateSettings.isPending ? "Saving..." : "Save Letter Templates"}
                        </Button>
                      ) : (
                        <p className="text-sm text-muted-foreground">Only administrators can update letter templates.</p>
                      )}
                    </div>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="ai-assistant">
          <AiAssistantSettings />
        </TabsContent>

        {/* ACCOUNT */}
        <TabsContent value="account">
          <Card>
            <CardHeader>
              <CardTitle className="text-destructive">Danger Zone</CardTitle>
              <CardDescription>Actions that affect your current session.</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="flex items-center justify-between border rounded-md p-4 border-destructive/20 bg-destructive/5">
                <div>
                  <div className="font-medium text-destructive">End Session</div>
                  <div className="text-sm text-destructive/80 mt-1">Sign out of your current account.</div>
                </div>
                <Button variant="destructive" onClick={() => logout()} className="gap-2">
                  <LogOut className="h-4 w-4" />
                  Sign Out
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
