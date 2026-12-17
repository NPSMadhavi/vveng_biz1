import { useState, useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
import { useToast } from "@/hooks/use-toast";
import { useAiAgentFormFill } from "@/hooks/useAiAgentFormFill";
import { useAiAgentFormActions } from "@/hooks/useAiAgentFormActions";
import { Info, RefreshCw, Paperclip, X, FileText, FileImage, Upload } from "lucide-react";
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
  inventoryOutlineButtonClass,
  inventorySelectTriggerClass,
} from "@/pages/inventory/inventory-page-ui";
import { FormStickyActions } from "@/components/form-sticky-actions";

const fieldLabelClass = "text-[17px] font-semibold text-[#334155]";
const fieldClass = cn(inventoryFieldClass, "h-12 text-[15px]");
const selectClass = cn(inventorySelectTriggerClass, "h-12 text-[15px]");
const sectionCardClass = "rounded-2xl border border-[#E8EEF5] bg-white shadow-sm";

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
  status: string;
}

interface AttachFile {
  data: string;
  mimeType: string;
  name: string;
  sizeKB: number;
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

function today() { return new Date().toISOString().slice(0, 10); }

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

export default function IncomeNew() {
  const [, setLocation] = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [showIncludingTax, setShowIncludingTax] = useState(false);
  const [amountFocused, setAmountFocused] = useState(false);
  const [grossText, setGrossText] = useState("");
  const [selectedBank, setSelectedBank] = useState("");
  const [exchangeRate, setExchangeRate] = useState("1.00");
  const [fetchingRate, setFetchingRate] = useState(false);
  const [attachments, setAttachments] = useState<AttachFile[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);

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

  const form = useForm<IncomeForm>({
    defaultValues: {
      incomeDate:    today(),
      payerName:     "",
      description:   "",
      category:      "",
      amount:        "",
      gstTreatment:  "select",
      gstAmount:     "",
      gstClaimable:  false,
      isDeductible:  true,
      deductiblePct: 100,
      currency:      "SGD",
      paymentMethod: "bank_transfer",
      accountId:     null,
      reference:     "",
      notes:         "",
      status:        "draft",
    },
  });
  // Veda: let the assistant fill this form and press Save like a user would.
  useAiAgentFormFill(form);
  useAiAgentFormActions({ onSave: () => { void form.handleSubmit((d) => onSubmit(d, "draft"))(); } });

  const { watch, setValue, register, handleSubmit, formState: { errors } } = form;
  const accountId          = watch("accountId");
  const watchedGstTreatment = watch("gstTreatment");
  const watchedAmount      = watch("amount");
  const watchedGstAmount   = watch("gstAmount");
  const gstClaimable       = watch("gstClaimable");
  const isDeductible       = watch("isDeductible");
  const deductiblePct      = watch("deductiblePct");
  const watchedCurrency    = watch("currency");
  const watchedDate        = watch("incomeDate");
  const payerName          = watch("payerName");
  const description        = watch("description");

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

  useEffect(() => {
    if (watchedCurrency !== "SGD") fetchExchangeRateIncome(watchedCurrency, watchedDate);
    else setExchangeRate("1.00");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [watchedCurrency, watchedDate]);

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
    const remaining = MAX_FILES - attachments.length;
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
        const dataUrl = reader.result as string;
        const base64 = dataUrl.split(",")[1];
        setAttachments(prev => [...prev, { data: base64, mimeType: file.type, name: file.name, sizeKB: Math.round(file.size / 1024) }]);
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  };

  const removeAttachment = (i: number) => setAttachments(prev => prev.filter((_, idx) => idx !== i));

  const onSubmit = async (data: IncomeForm, status: "draft" | "confirmed") => {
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
      // Always create as draft first so that confirmation can be processed cleanly and auto-post the journal entry
      const body = {
        ...data,
        paymentAccount: selectedBank || null,
        amount: netValue.toFixed(2),
        gstAmount: gstValue ? gstValue.toFixed(2) : "",
        category: data.category || String(data.accountId),
        status: "draft",
        exchangeRate: watchedCurrency !== "SGD" ? parseFloat(exchangeRate) || 1 : 1,
      };
      const res = await fetch("/api/income", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(body),
      });
      if (!res.ok) { const e = await res.json(); throw new Error(e.error || "Failed to save"); }
      const created = await res.json();

      // Upload attachments
      for (const att of attachments) {
        await fetch(`/api/income/${created.id}/attachments`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ fileName: att.name, mimeType: att.mimeType, fileData: att.data }),
        });
      }

      if (status === "confirmed") {
        const confirmRes = await fetch(`/api/income/${created.id}/confirm`, { method: "POST", credentials: "include" });
        if (!confirmRes.ok) { const e = await confirmRes.json(); throw new Error(e.error || "Failed to confirm"); }
      }

      toast({ title: status === "confirmed" ? "Income confirmed and posted." : "Income saved as draft." });
      await queryClient.invalidateQueries({ queryKey: ["income"] });
      setLocation("/accounting/income");
    } catch (e: any) {
      toast({ title: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <ManagementPageHeader
        title="New Income Entry"
        onBack={() => setLocation("/accounting/income")}
      />

      <form onSubmit={e => e.preventDefault()} className="space-y-6">
            <Card className={sectionCardClass}>
              <CardHeader><CardTitle className="text-lg font-bold text-[#1E3A8A]">Income Details</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="incomeDate" className={fieldLabelClass}>Income Date <span className="text-red-500">*</span></Label>
                    <Input
                      id="incomeDate"
                      type="date"
                      value={watchedDate || ""}
                      onChange={(e) => setValue("incomeDate", e.target.value, { shouldDirty: true, shouldValidate: true })}
                      className={fieldClass}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="currency" className={fieldLabelClass}>Currency</Label>
                    <Controller name="currency" control={form.control} render={({ field }) => (
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger className={selectClass}><SelectValue /></SelectTrigger>
                        <SelectContent>{CURRENCIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                      </Select>
                    )} />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="payerName" className={fieldLabelClass}>Customer / Payer Name</Label>
                    <VendorPayeeField allowNone
                      id="payerName"
                      kind="customer"
                      value={payerName}
                      onChange={(value) => setValue("payerName", value, { shouldDirty: true })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className={fieldLabelClass}>Ledger <span className="text-red-500">*</span></Label>
                    <LedgerCombobox accounts={accounts} value={accountId} onChange={onLedgerChange} defaultType="revenue" />
                  </div>
                  <div className="space-y-1.5 md:col-span-2">
                    <Label htmlFor="description" className={fieldLabelClass}>Description</Label>
                    <Input
                      id="description"
                      placeholder=""
                      value={description}
                      onChange={(e) => setValue("description", e.target.value, { shouldDirty: true })}
                      className={fieldClass}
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

            <Card className={sectionCardClass}>
              <CardHeader><CardTitle className="text-lg font-bold text-[#1E3A8A]">Amounts & GST</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="space-y-1.5">
                    <div className="flex min-h-6 items-center justify-between gap-2">
                      <Label htmlFor="amount" className={cn(fieldLabelClass, "leading-none")}>Net Amount (excl. GST) <span className="text-red-500">*</span></Label>
                      <label className="flex items-center gap-1.5 text-xs font-medium text-[#64748B]">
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
                      className={cn(fieldClass, "[appearance:textfield]")}
                    />
                    {errors.amount && <p className="text-xs text-destructive">Amount is required</p>}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="gstAmount" className={fieldLabelClass}>
                      GST Amount
                      {(showIncludingTax || (gstClaimable && watchedGstTreatment === "standard_rated")) && (
                        <span className="ml-1 text-xs font-normal text-[#64748B]">(auto @ {gstRate}%)</span>
                      )}
                    </Label>
                    <Input
                      id="gstAmount"
                      inputMode="decimal"
                      placeholder="0.00"
                      value={showIncludingTax ? (gstValue ? gstValue.toFixed(2) : "") : watchedGstAmount}
                      onChange={e => setValue("gstAmount", numericOnly(e.target.value))}
                      className={cn(fieldClass, "[appearance:textfield]", (showIncludingTax || (gstClaimable && watchedGstTreatment === "standard_rated")) && "bg-[#F8FAFC] text-[#64748B]")}
                      readOnly={showIncludingTax || (gstClaimable && watchedGstTreatment === "standard_rated")}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className={fieldLabelClass}>GST Treatment</Label>
                    <Controller name="gstTreatment" control={form.control} render={({ field }) => (
                      <Select value={field.value || "select"} onValueChange={onGstTreatmentChange}>
                        <SelectTrigger className={selectClass}><SelectValue placeholder="Select" /></SelectTrigger>
                        <SelectContent>{GST_OPTIONS.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
                      </Select>
                    )} />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                  <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] p-3.5">
                    <div>
                      <p className="text-sm font-semibold text-[#0F172A]">GST Input Tax Claimable</p>
                      <p className="text-xs text-[#64748B]">Claim GST back from IRAS if vendor is GST-registered</p>
                    </div>
                    <Switch checked={gstClaimable} onCheckedChange={onGstClaimableChange} />
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-[#E2E8F0] p-3.5">
                    <div>
                      <p className="text-sm font-semibold text-[#0F172A]">Tax Deductible</p>
                      <p className="text-xs text-[#64748B]">Allowable business deduction under IRAS rules</p>
                    </div>
                    <Switch checked={isDeductible} onCheckedChange={v => setValue("isDeductible", v)} />
                  </div>

                  <div className="space-y-1.5">
                    <Label className={fieldLabelClass}>Deductible Percentage</Label>
                    <Select
                      value={String(deductiblePct)}
                      onValueChange={v => setValue("deductiblePct", parseInt(v))}
                      disabled={!isDeductible}
                    >
                      <SelectTrigger className={selectClass}><SelectValue /></SelectTrigger>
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

            <Card className={sectionCardClass}>
              <CardHeader><CardTitle className="text-lg font-bold text-[#1E3A8A]">Payment Details</CardTitle></CardHeader>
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
                    <Label htmlFor="reference" className={fieldLabelClass}>Reference / Bank Ref</Label>
                    <Input id="reference" placeholder="Bank ref, grant approval no., cheque no." {...register("reference")} className={fieldClass} />
                  </div>
                  <div className="space-y-1.5 md:col-span-3">
                    <Label htmlFor="notes" className={fieldLabelClass}>Notes</Label>
                    <Textarea id="notes" placeholder="" rows={3} {...register("notes")} className="rounded-xl border-[#E2E8F0] bg-white text-[15px] placeholder:text-[#94A3B8] focus-visible:border-[#2B7BE8] focus-visible:ring-[#2B7BE8]/25" />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Attachments card */}
            <Card className={sectionCardClass}>
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="flex items-center gap-2 text-lg font-bold text-[#1E3A8A]">
                    <Paperclip className="h-4 w-4" />
                    Attachments
                    {attachments.length > 0 && (
                      <span className="rounded-full bg-[#EFF6FF] px-2 py-0.5 text-xs font-normal text-[#2563EB]">
                        {attachments.length}
                      </span>
                    )}
                  </CardTitle>
                  {attachments.length < MAX_FILES && (
                    <Button type="button" variant="outline" size="sm" className={inventoryOutlineButtonClass} onClick={() => fileInputRef.current?.click()}>
                      <Upload className="mr-1.5 h-3.5 w-3.5" />Add Files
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
                  {attachments.length === 0 ? (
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
                      {attachments.map((att, i) => (
                        <div key={i} className="flex items-center gap-3 p-2.5 rounded-lg border bg-muted/30">
                          <AttachmentIcon mimeType={att.mimeType} className="h-4 w-4 shrink-0 text-muted-foreground" />
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium truncate">{att.name}</p>
                            <p className="text-xs text-muted-foreground">{att.sizeKB} KB</p>
                          </div>
                          <button type="button" onClick={() => removeAttachment(i)}
                            className="shrink-0 text-muted-foreground hover:text-destructive transition-colors p-1 rounded">
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                      {attachments.length < MAX_FILES && (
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
              <Button type="button" variant="outline" onClick={() => setLocation("/accounting/income")}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={handleSubmit(data => onSubmit(data, "draft"))}
              >
                {saving ? "Saving..." : "Save as Draft"}
              </Button>
              <Button
                type="button"
                disabled={saving}
                className={inventoryCreateButtonClass}
                style={inventoryCreateButtonStyle}
                onClick={handleSubmit(data => onSubmit(data, "confirmed"))}
              >
                {saving ? "Saving..." : "Confirm & Post"}
              </Button>
            </FormStickyActions>
      </form>
    </div>
  );
}
