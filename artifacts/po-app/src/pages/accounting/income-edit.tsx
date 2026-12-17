import { useState, useEffect, useRef } from "react";
import { useParams, useLocation } from "wouter";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm, Controller } from "react-hook-form";
import { useGetSettings } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useAiAgentFormFill } from "@/hooks/useAiAgentFormFill";
import { useAiAgentFormActions } from "@/hooks/useAiAgentFormActions";
import { Info, RefreshCw, Paperclip, X, FileText, FileImage, Upload, Trash2 } from "lucide-react";
import { readReturnTo, withReturnTo } from "@/lib/return-to";
import { cn } from "@/lib/utils";
import { BankAccountField } from "@/components/bank-account-field";
import { LedgerCombobox, type LedgerAccount } from "@/components/ledger-combobox";
import { VendorPayeeField } from "@/components/vendor-payee-field";
import { formatExchangeRate } from "@/lib/currencies";
import {
  ManagementPageHeader,
  inventoryCreateButtonClass,
  inventoryCreateButtonStyle,
  inventoryFieldClass,
  inventorySelectTriggerClass,
} from "@/pages/inventory/inventory-page-ui";
import { FormStickyActions } from "@/components/form-sticky-actions";

const sectionCardClass = "rounded-2xl border border-[#E8EEF5] bg-white shadow-sm";
const fieldClass = cn(inventoryFieldClass, "h-12 text-[15px]");
const selectClass = cn(inventorySelectTriggerClass, "h-12 text-[15px]");

interface IncomeForm {
  incomeDate: string;
  payerName: string;
  description: string;
  category: string;
  amount: string;
  gstTreatment: string;
  gstAmount: string;
  gstClaimable: boolean;
  isDeductible: boolean;
  deductiblePct: number;
  currency: string;
  paymentMethod: string;
  accountId: number | null;
  reference: string;
  notes: string;
}

interface AttachFile {
  data: string;
  mimeType: string;
  name: string;
  sizeKB: number;
}

interface SavedAttachment {
  id: number;
  fileName: string;
  mimeType: string;
  createdAt: string;
}

const GST_OPTIONS = [
  { value: "none", label: "None" },
  { value: "select",         label: "Select" },
  { value: "standard_rated", label: "Standard-Rated (9%)" },
  { value: "zero_rated",     label: "Zero-Rated (0%)" },
  { value: "exempt",         label: "Exempt" },
  { value: "out_of_scope",   label: "Out of Scope" },
];

const PAYMENT_METHODS = [
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "cash",          label: "Cash" },
  { value: "cheque",        label: "Cheque" },
  { value: "paynow",        label: "PayNow" },
  { value: "nets",          label: "NETS" },
];

const CURRENCIES = ["SGD", "USD", "EUR", "GBP", "MYR"];
const MAX_FILE_SIZE = 5 * 1024 * 1024;
const MAX_FILES = 10;
const ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];

function numericOnly(val: string): string {
  const cleaned = val.replace(/[^0-9.]/g, "");
  const parts = cleaned.split(".");
  if (parts.length > 2) return parts[0] + "." + parts.slice(1).join("");
  return cleaned;
}

function AttachmentIcon({ mimeType, className }: { mimeType: string; className?: string }) {
  if (mimeType === "application/pdf") return <FileText className={className} />;
  return <FileImage className={className} />;
}

export default function IncomeEdit() {
  const params = useParams<{ id: string }>();
  const id = parseInt(params.id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [saving, setSaving] = useState(false);
  const [showIncludingTax, setShowIncludingTax] = useState(false);
  const [amountFocused, setAmountFocused] = useState(false);
  const [grossText, setGrossText] = useState("");
  const [selectedBank, setSelectedBank] = useState("");
  const [exchangeRate, setExchangeRate] = useState("1.00");
  const [fetchingRate, setFetchingRate] = useState(false);
  const [newAttachments, setNewAttachments] = useState<AttachFile[]>([]);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch(`/api/income/${id}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error); }
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["income"] });
      toast({ title: "Income record deleted." });
      setLocation(readReturnTo() || "/accounting/income");
    },
    onError: (e: Error) => toast({ title: e.message, variant: "destructive" }),
  });

  const { data: settings } = useGetSettings({});
  const gstRate = settings?.gstRate ?? 9;

  const { data: accounts = [] } = useQuery<LedgerAccount[]>({
    queryKey: ["accounts"],
    queryFn: async () => {
      const res = await fetch("/api/accounts", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const { data: existing, isLoading, error: loadError } = useQuery({
    queryKey: ["income", id],
    queryFn: async () => {
      const res = await fetch(`/api/income/${id}`, { credentials: "include" });
      if (!res.ok) throw new Error("Not found");
      return res.json();
    },
    enabled: !isNaN(id),
    staleTime: 0,
    refetchOnMount: "always",
  });

  const { data: savedAttachments = [], refetch: refetchAttachments } = useQuery<SavedAttachment[]>({
    queryKey: ["income-attachments", id],
    queryFn: async () => {
      const res = await fetch(`/api/income/${id}/attachments`, { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !isNaN(id),
  });

  const form = useForm<IncomeForm>({ defaultValues: {
    incomeDate: "", payerName: "", description: "", category: "",
    amount: "", gstTreatment: "select", gstAmount: "",
    gstClaimable: false, isDeductible: true, deductiblePct: 100,
    currency: "SGD", paymentMethod: "bank_transfer", accountId: null, reference: "", notes: "",
  }});
  // Veda: let the assistant fill this form and press Save like a user would.
  useAiAgentFormFill(form);
  useAiAgentFormActions({ onSave: () => { void form.handleSubmit((d) => onSubmit(d))(); } });

  const { watch, setValue, register, handleSubmit, reset, formState: { errors } } = form;
  const accountId           = watch("accountId");
  const watchedGstTreatment = watch("gstTreatment");
  const watchedAmount       = watch("amount");
  const watchedGstAmount    = watch("gstAmount");
  const gstClaimable        = watch("gstClaimable");
  const isDeductible        = watch("isDeductible");
  const deductiblePct       = watch("deductiblePct");
  const watchedCurrency     = watch("currency");
  const watchedDate         = watch("incomeDate");
  const payerName           = watch("payerName");
  const description         = watch("description");

  // Populate form when data loads
  useEffect(() => {
    if (existing && !loaded) {
      setSelectedBank((existing as any).paymentAccount || "");
    reset({
        incomeDate:    existing.incomeDate ?? "",
        payerName:     existing.payerName ?? "",
        description:   existing.description ?? "",
        category:      existing.category ?? "",
        amount:        String(existing.amount ?? ""),
        gstTreatment:  existing.gstTreatment || "select",
        gstAmount:     String(existing.gstAmount ?? "0.00"),
        gstClaimable:  !!existing.gstClaimable,
        isDeductible:  existing.isDeductible !== false,
        deductiblePct: existing.deductiblePct ?? 100,
        currency:      existing.currency ?? "SGD",
        paymentMethod: existing.paymentMethod ?? "bank_transfer",
        accountId:     existing.accountId ?? null,
        reference:     existing.reference ?? "",
        notes:         existing.notes ?? "",
      });
      if (existing.exchangeRate) setExchangeRate(formatExchangeRate(existing.exchangeRate));
      setLoaded(true);
    }
  }, [existing, loaded, reset]);

  const fetchExchangeRateIncome = async (curr: string, date: string, isManual = false) => {
    if (curr === "SGD") {
      setExchangeRate("1.00");
      if (isManual) toast({ title: "SGD Currency", description: "SGD is the base currency (rate: 1.00)." });
      return;
    }
    setFetchingRate(true);
    try {
      const res = await fetch(`/api/exchange-rate?currency=${curr}&date=${date}`, { credentials: "include" });
      if (res.ok) {
        const d = await res.json();
        const formatted = formatExchangeRate(d.rateSGD);
        setExchangeRate(formatted);
        if (isManual) toast({ title: "Exchange Rate Updated", description: `1 ${curr} = ${formatted} SGD` });
      } else if (isManual) {
        toast({ variant: "destructive", title: "Rate fetch failed", description: "Could not retrieve exchange rate." });
      }
    } catch {
      if (isManual) toast({ variant: "destructive", title: "Network error", description: "Could not reach exchange rate service." });
    } finally { setFetchingRate(false); }
  };

  function splitInclusive(grossRaw: string) {
    const gross = parseFloat(grossRaw);
    if (!Number.isFinite(gross) || gross <= 0) return { gross: 0, gst: 0, net: 0 };
    const rate = Number(gstRate) || 0;
    const grossCents = Math.round(gross * 100);
    const gstCents = Math.round((grossCents * rate) / (100 + rate));
    const netCents = grossCents - gstCents;
    return { gross: grossCents / 100, gst: gstCents / 100, net: netCents / 100 };
  }

  function autoCalcGst(netAmount: string, claimable: boolean, treatment: string) {
    const net = parseFloat(netAmount);
    if (!claimable || treatment !== "standard_rated" || isNaN(net) || net <= 0) {
      setValue("gstAmount", "");
      return;
    }
    setValue("gstAmount", (net * gstRate / 100).toFixed(2));
  }

  function applyInclusive(grossRaw: string) {
    const split = splitInclusive(grossRaw);
    setValue("gstAmount", split.gross > 0 ? split.gst.toFixed(2) : "");
    if (split.gross > 0) setValue("gstTreatment", "standard_rated");
  }

  function onLedgerChange(account: LedgerAccount) {
    setValue("accountId", account.id);
    setValue("category", account.code);
  }

  function onAmountChange(raw: string) {
    const cleaned = numericOnly(raw);
    if (showIncludingTax) {
      setGrossText(cleaned);
      setValue("amount", cleaned);
      applyInclusive(cleaned);
      return;
    }
    setValue("amount", cleaned);
    autoCalcGst(cleaned, gstClaimable, watchedGstTreatment);
  }

  function onIncludingTaxChange(checked: boolean) {
    if (checked) {
      const gross = watchedAmount;
      setGrossText(gross);
      setShowIncludingTax(true);
      applyInclusive(gross);
      return;
    }
    const gross = grossText || watchedAmount;
    setShowIncludingTax(false);
    setGrossText("");
    setValue("amount", gross);
    autoCalcGst(gross, gstClaimable, watchedGstTreatment);
  }

  function onGstClaimableChange(checked: boolean) {
    setValue("gstClaimable", checked);
    if (showIncludingTax) {
      applyInclusive(grossText || watchedAmount);
      return;
    }
    const treatment = checked && watchedGstTreatment !== "standard_rated" ? "standard_rated" : watchedGstTreatment;
    if (checked && watchedGstTreatment !== "standard_rated") setValue("gstTreatment", "standard_rated");
    if (!checked) { setValue("gstAmount", ""); return; }
    autoCalcGst(watchedAmount, checked, treatment);
  }

  function onGstTreatmentChange(v: string) {
    setValue("gstTreatment", v);
    if (v !== "standard_rated") {
      setShowIncludingTax(false);
      setGrossText("");
      setValue("gstClaimable", false);
      setValue("gstAmount", "");
      return;
    }
    if (showIncludingTax) {
      applyInclusive(grossText || watchedAmount);
      return;
    }
    autoCalcGst(watchedAmount, gstClaimable, v);
  }

  const inclusiveSplit = showIncludingTax ? splitInclusive(grossText || watchedAmount) : null;
  const netValue = inclusiveSplit ? inclusiveSplit.net : (parseFloat(watchedAmount) || 0);
  const gstValue = inclusiveSplit ? inclusiveSplit.gst : (parseFloat(watchedGstAmount) || 0);
  const totalValue = inclusiveSplit ? inclusiveSplit.gross : netValue + gstValue;
  const amountShown = showIncludingTax
    ? (amountFocused ? grossText : (inclusiveSplit && inclusiveSplit.gross > 0 ? inclusiveSplit.net.toFixed(2) : ""))
    : watchedAmount;

  function calcDeductibleAmount() {
    if (!isDeductible) return 0;
    return Math.round(((netValue * deductiblePct) / 100) * 100) / 100;
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const totalCount = savedAttachments.length + newAttachments.length;
    const remaining = MAX_FILES - totalCount;
    if (remaining <= 0) { toast({ title: `Max ${MAX_FILES} files allowed`, variant: "destructive" }); return; }
    files.slice(0, remaining).forEach(file => {
      if (!ACCEPTED_TYPES.includes(file.type)) {
        toast({ title: `${file.name}: unsupported type. Use PDF, JPG, PNG, or WebP.`, variant: "destructive" });
        return;
      }
      if (file.size > MAX_FILE_SIZE) {
        toast({ title: `${file.name}: exceeds 5 MB limit`, variant: "destructive" });
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64 = (reader.result as string).split(",")[1];
        setNewAttachments(prev => [...prev, { data: base64, mimeType: file.type, name: file.name, sizeKB: Math.round(file.size / 1024) }]);
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  };

  const deleteExistingAttachment = async (attId: number) => {
    setDeletingId(attId);
    try {
      const res = await fetch(`/api/income/${id}/attachments/${attId}`, { method: "DELETE", credentials: "include" });
      if (!res.ok) throw new Error("Failed to delete");
      await refetchAttachments();
      qc.invalidateQueries({ queryKey: ["income", id] });
    } catch {
      toast({ title: "Failed to delete attachment", variant: "destructive" });
    } finally {
      setDeletingId(null);
    }
  };

  const onSubmit = async (data: IncomeForm) => {
    if (!data.accountId) {
      toast({ title: "Please select a ledger", variant: "destructive" });
      return;
    }
    if (!data.gstTreatment || data.gstTreatment === "select") {
      toast({ title: "GST Treatment required", description: "Please select a GST Treatment.", variant: "destructive" });
      return;
    }
    if (!data.amount || isNaN(parseFloat(data.amount))) {
      toast({ title: "Net amount is required", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/income/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          ...data,
          paymentAccount: selectedBank || null,
          amount: netValue.toFixed(2),
          gstAmount: gstValue ? gstValue.toFixed(2) : "",
          category: data.category || String(data.accountId),
          exchangeRate: watchedCurrency !== "SGD" ? parseFloat(exchangeRate) || 1 : 1,
        }),
      });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error || "Failed to save"); }

      // Upload any new attachments
      for (const att of newAttachments) {
        await fetch(`/api/income/${id}/attachments`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ fileName: att.name, mimeType: att.mimeType, fileData: att.data }),
        });
      }

      toast({ title: "Income record updated." });
      await qc.invalidateQueries({ queryKey: ["income"] });
      await qc.invalidateQueries({ queryKey: ["income", id] });
      setLocation(withReturnTo(`/accounting/income/${id}`));
    } catch (e: any) {
      toast({ title: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  const totalAttachments = savedAttachments.length + newAttachments.length;

  if (isNaN(id)) return <div className="max-w-7xl mx-auto px-4 py-12 text-center text-destructive">Invalid income record.</div>;
  if (isLoading || !loaded) return <div className="max-w-7xl mx-auto px-4 py-12 text-center text-muted-foreground">Loading…</div>;
  if (loadError || !existing) return <div className="max-w-7xl mx-auto px-4 py-12 text-center text-destructive">Income record not found.</div>;

  return (
    <div className="space-y-6">
      <ManagementPageHeader
        title="Edit Income Entry"
        description={`Record #${id}`}
        onBack={() => setLocation(withReturnTo(`/accounting/income/${id}`))}
        action={
          <Button
            type="button"
            variant="destructive"
            size="icon"
            className="h-11 w-11 rounded-xl"
            onClick={() => setDeleteOpen(true)}
            disabled={saving || deleteMutation.isPending}
            title="Delete"
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        }
      />

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
            <Card className={sectionCardClass}>
              <CardHeader><CardTitle className="text-lg font-bold text-[#1E3A8A]">Income Details</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label>Income Date <span className="text-destructive">*</span></Label>
                    <Input
                      type="date"
                      value={watchedDate || ""}
                      onChange={(e) => setValue("incomeDate", e.target.value, { shouldDirty: true, shouldValidate: true })}
                      className={fieldClass}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Currency</Label>
                    <Controller name="currency" control={form.control} render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className={selectClass}><SelectValue /></SelectTrigger>
                        <SelectContent>{CURRENCIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                      </Select>
                    )} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="payerName">Customer / Payer Name</Label>
                    <VendorPayeeField allowNone
                      id="payerName"
                      kind="customer"
                      value={payerName || ""}
                      onChange={(value) => setValue("payerName", value, { shouldDirty: true })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Ledger <span className="text-destructive">*</span></Label>
                    <LedgerCombobox accounts={accounts} value={accountId} onChange={onLedgerChange} defaultType="revenue" />
                  </div>
                  <div className="space-y-1.5 md:col-span-2">
                    <Label>Description</Label>
                    <Input
                      value={description}
                      onChange={(e) => setValue("description", e.target.value, { shouldDirty: true })}
                    />
                  </div>
                </div>

                {watchedCurrency !== "SGD" && (
                  <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 space-y-1.5">
                    <Label className="text-amber-800 font-medium text-xs flex items-center gap-1.5">
                      <Info className="h-3 w-3" />
                      Exchange Rate to SGD <span className="font-normal">(required for IRAS GST reporting)</span>
                    </Label>
                    <div className="flex gap-2 items-center">
                      <div className="flex items-center gap-1.5 flex-1 text-xs text-amber-700">
                        <span className="font-mono">1 {watchedCurrency} =</span>
                        <Input type="text" inputMode="decimal" value={exchangeRate}
                          onChange={e => setExchangeRate(e.target.value)}
                          className="h-7 font-mono text-xs w-32 bg-white" />
                        <span className="font-mono">SGD</span>
                      </div>
                      <button type="button" onClick={() => fetchExchangeRateIncome(watchedCurrency, watchedDate, true)}
                        disabled={fetchingRate}
                        className="flex items-center gap-1 text-xs text-amber-800 border border-amber-300 rounded px-2 h-7 bg-white hover:bg-amber-50 disabled:opacity-50 transition-colors">
                        <RefreshCw className={`h-3 w-3 ${fetchingRate ? "animate-spin" : ""}`} /> {fetchingRate ? "Fetching…" : "Fetch Rate"}
                      </button>
                    </div>
                    <p className="text-[10px] text-amber-600">Auto-fetched from public exchange rates for {watchedDate}. Verify with MAS for IRAS compliance.</p>
                  </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Amounts & GST</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="space-y-1.5">
                    <div className="flex min-h-6 items-center justify-between gap-2">
                      <Label htmlFor="amount" className="leading-none">Net Amount (excl. GST) <span className="text-destructive">*</span></Label>
                      <label className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                        Including Tax
                        <Switch checked={showIncludingTax} onCheckedChange={onIncludingTaxChange} />
                      </label>
                    </div>
                    <Input
                      id="amount"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={amountShown}
                      onFocus={() => {
                        setAmountFocused(true);
                        if (showIncludingTax) setGrossText(grossText || watchedAmount);
                      }}
                      onBlur={() => setAmountFocused(false)}
                      onChange={e => onAmountChange(e.target.value)}
                      className="[appearance:textfield]"
                    />
                    {errors.amount && <p className="text-xs text-destructive">Amount is required</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label>
                      GST Amount
                      {(showIncludingTax || (gstClaimable && watchedGstTreatment === "standard_rated")) && (
                        <span className="ml-1 text-xs text-muted-foreground font-normal">(auto @ {gstRate}%)</span>
                      )}
                    </Label>
                    <Input
                      inputMode="decimal"
                      placeholder="0.00"
                      value={showIncludingTax ? (gstValue ? gstValue.toFixed(2) : "") : watchedGstAmount}
                      onChange={e => setValue("gstAmount", numericOnly(e.target.value))}
                      className={cn("[appearance:textfield]", (showIncludingTax || (gstClaimable && watchedGstTreatment === "standard_rated")) && "bg-muted/50 text-muted-foreground")}
                      readOnly={showIncludingTax || (gstClaimable && watchedGstTreatment === "standard_rated")}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>GST Treatment</Label>
                    <Controller name="gstTreatment" control={form.control} render={({ field }) => (
                      <Select value={field.value || "select"} onValueChange={onGstTreatmentChange}>
                        <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                        <SelectContent>{GST_OPTIONS.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                      </Select>
                    )} />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="flex items-center justify-between rounded-lg border p-3">
                    <div>
                      <p className="text-sm font-medium">GST Input Tax Claimable</p>
                      <p className="text-xs text-muted-foreground">Claim GST back from IRAS if vendor is GST-registered</p>
                    </div>
                    <Switch checked={gstClaimable} onCheckedChange={onGstClaimableChange} />
                  </div>

                  <div className="flex items-center justify-between rounded-lg border p-3">
                    <div>
                      <p className="text-sm font-medium">Tax Deductible</p>
                      <p className="text-xs text-muted-foreground">Allowable business deduction under IRAS rules</p>
                    </div>
                    <Switch checked={isDeductible} onCheckedChange={v => setValue("isDeductible", v)} />
                  </div>

                  <div className="space-y-1.5">
                    <Label>Deductible Percentage</Label>
                    <Select
                      value={String(deductiblePct)}
                      onValueChange={v => setValue("deductiblePct", parseInt(v))}
                      disabled={!isDeductible}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="100">100% — Fully deductible</SelectItem>
                        <SelectItem value="50">50% — Entertainment (S14C)</SelectItem>
                        <SelectItem value="0">0% — Non-deductible</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader><CardTitle className="text-base">Payment Details</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <BankAccountField
                    className="contents"
                    paymentMethod={watch("paymentMethod")}
                    onPaymentMethodChange={(v) => setValue("paymentMethod", v)}
                    selectedBankAccount={selectedBank}
                    onBankAccountChange={setSelectedBank}
                    paymentMethods={PAYMENT_METHODS}
                  />
                  <div className="space-y-1.5">
                    <Label>Reference / Bank Ref</Label>
                    <Input {...register("reference")} />
                  </div>
                  <div className="space-y-1.5 md:col-span-3">
                    <Label>Notes</Label>
                    <Textarea rows={3} {...register("notes")} />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Attachments card */}
            <Card>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="text-base flex items-center gap-2">
                    <Paperclip className="h-4 w-4" />
                    Attachments
                    {totalAttachments > 0 && (
                      <span className="text-xs font-normal bg-primary/10 text-primary rounded-full px-2 py-0.5">
                        {totalAttachments}
                      </span>
                    )}
                  </CardTitle>
                  {totalAttachments < MAX_FILES && (
                    <Button type="button" variant="outline" size="sm" onClick={() => fileInputRef.current?.click()}>
                      <Upload className="h-3.5 w-3.5 mr-1.5" />Add Files
                    </Button>
                  )}
                </div>
              </CardHeader>
              <CardContent>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept="image/*,application/pdf"
                  className="hidden"
                  onChange={handleFileChange}
                />

                <div className="w-full md:w-1/2">
                  {totalAttachments === 0 ? (
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="w-full border-2 border-dashed border-muted-foreground/25 rounded-lg p-6 text-center hover:border-primary/40 hover:bg-muted/20 transition-colors"
                    >
                      <Paperclip className="h-8 w-8 mx-auto mb-2 text-muted-foreground/50" />
                      <p className="text-sm font-medium text-muted-foreground">Click to attach receipts or bills</p>
                      <p className="text-xs text-muted-foreground/70 mt-1">PDF, JPG, PNG, WebP — up to 5 MB each, max {MAX_FILES} files</p>
                    </button>
                  ) : (
                    <div className="space-y-2">
                      {savedAttachments.map(att => (
                        <div key={att.id} className="flex items-center gap-3 p-2.5 rounded-lg border bg-muted/30">
                          <AttachmentIcon mimeType={att.mimeType} className="h-4 w-4 shrink-0 text-muted-foreground" />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">{att.fileName}</p>
                            <p className="text-xs text-muted-foreground">Saved</p>
                          </div>
                          <button type="button"
                            disabled={deletingId === att.id}
                            onClick={() => deleteExistingAttachment(att.id)}
                            className="shrink-0 text-muted-foreground hover:text-destructive transition-colors p-1 rounded disabled:opacity-50">
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}

                      {newAttachments.map((att, i) => (
                        <div key={`new-${i}`} className="flex items-center gap-3 p-2.5 rounded-lg border border-dashed border-primary/30 bg-primary/5">
                          <AttachmentIcon mimeType={att.mimeType} className="h-4 w-4 shrink-0 text-primary/60" />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">{att.name}</p>
                            <p className="text-xs text-muted-foreground">{att.sizeKB} KB · pending save</p>
                          </div>
                          <button type="button"
                            onClick={() => setNewAttachments(prev => prev.filter((_, idx) => idx !== i))}
                            className="shrink-0 text-muted-foreground hover:text-destructive transition-colors p-1 rounded">
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}

                      {totalAttachments < MAX_FILES && (
                        <button type="button" onClick={() => fileInputRef.current?.click()}
                          className="w-full flex items-center justify-center gap-2 p-2 rounded-lg border-2 border-dashed border-muted-foreground/20 text-xs text-muted-foreground hover:border-primary/40 hover:text-primary transition-colors">
                          <Upload className="h-3 w-3" /> Add more files
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className={cn(sectionCardClass, !isDeductible ? "border-red-200 bg-red-50/30" : deductiblePct === 50 ? "border-amber-200 bg-amber-50/30" : "border-green-200 bg-green-50/30")}>
              <CardHeader><CardTitle className="text-lg font-bold text-[#1E3A8A]">IRAS Summary</CardTitle></CardHeader>
              <CardContent className="grid grid-cols-1 gap-4 text-[15px] sm:grid-cols-2 lg:grid-cols-3">
                <div className="flex justify-between gap-3 sm:block sm:space-y-1">
                  <span className="text-[#64748B]">Net Amount</span>
                  <span className="font-mono font-medium">{watchedCurrency} {netValue.toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between gap-3 sm:block sm:space-y-1">
                  <span className="text-[#64748B]">GST ({gstRate}%)</span>
                  <span className="font-mono text-blue-600">{watchedCurrency} {gstValue.toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className="flex justify-between gap-3 sm:block sm:space-y-1">
                  <span className="font-medium text-[#0F172A]">Total (incl. GST)</span>
                  <span className="font-mono font-semibold">{watchedCurrency} {totalValue.toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
                <div className="flex items-center justify-between gap-3 sm:block sm:space-y-1">
                  <span className="text-[#64748B]">GST Input Tax</span>
                  <Badge variant="outline" className={gstClaimable ? "border-blue-300 text-blue-700" : "text-[#64748B]"}>
                    {gstClaimable ? "Claimable" : "Not claimable"}
                  </Badge>
                </div>
                <div className="flex items-center justify-between gap-3 sm:block sm:space-y-1">
                  <span className="text-[#64748B]">Tax Deductible</span>
                  {isDeductible ? (
                    <Badge className="bg-green-100 text-green-800 hover:bg-green-100">{deductiblePct}%</Badge>
                  ) : (
                    <Badge variant="outline" className="border-red-300 text-red-600">Non-deductible</Badge>
                  )}
                </div>
                <div className="flex justify-between gap-3 sm:block sm:space-y-1">
                  <span className="font-medium text-[#0F172A]">Allowable Deduction</span>
                  <span className="font-mono font-bold text-green-700">{watchedCurrency} {calcDeductibleAmount().toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                </div>
              </CardContent>
            </Card>

            <FormStickyActions>
              <Button type="button" variant="outline" disabled={saving} onClick={() => setLocation(withReturnTo(`/accounting/income/${id}`))}>
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={saving}
                className={inventoryCreateButtonClass}
                style={inventoryCreateButtonStyle}
              >
                {saving ? "Saving..." : "Save"}
              </Button>
            </FormStickyActions>
      </form>
      {/* Delete dialog */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete income record?</AlertDialogTitle>
            <AlertDialogDescription>This action cannot be undone.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteMutation.mutate()}
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
