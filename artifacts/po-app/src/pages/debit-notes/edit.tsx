import { useState, useEffect, useRef, useCallback } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useParams, useLocation } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { FormStickyActions } from "@/components/form-sticky-actions";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useAiAgentFormFill } from "@/hooks/useAiAgentFormFill";
import { useAiAgentFormActions } from "@/hooks/useAiAgentFormActions";
import { useAuth } from "@/contexts/auth-context";
import { Trash2, Save, Eye, Lock, ArrowLeft } from "lucide-react";
import { useVoucherAttachment } from "@/components/voucher-document-upload";
import { InvoiceRefPicker, type InvoiceRefOption } from "@/components/invoice-ref-picker";
import { DirectoryPickerButton } from "@/components/directory-picker-button";
import { getToday } from "@/components/issue-date-field";
import { SyncBridgeDatePicker } from "@/components/ui/sync-bridge-date-picker";
import { PdfPreviewModal } from "@/components/pdf-preview-modal";
import { generateDebitNote_PDF } from "@/lib/pdf";
import { invalidateDocumentList } from "@/lib/invalidate-document-lists";
import { VendorInvoiceLineItems } from "@/components/vendor-invoice-line-items";
import {
  calcViSubtotal,
  emptyViLineItem,
  mapDocItemsToViLines,
  normalizeViItemsForApi,
  stripHtml,
  type VendorInvoiceLineItem,
} from "@/lib/vendor-invoice-items";
import { Link } from "wouter";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { useGetSettings } from "@workspace/api-client-react";

const CURRENCIES = ["SGD", "USD", "EUR", "GBP", "MYR", "INR"];

const schema = z.object({
  customerName: z.string().min(1, "Vendor name is required"),
  customerAddress: z.string().default(""),
  contactPerson: z.string().default(""),
  contactEmail: z.string().default(""),
  refInvNumber: z.string().default(""),
  reason: z.string().trim().min(1, "Reason for return is required"),
  vendorInvoiceDate: z.string().default(""),
  issueDate: z.string().default(getToday()),
  currency: z.string().default("SGD"),
  gstTreatment: z.string().default("standard_rated"),
  taxRate: z.coerce.number().min(0).max(100).default(9),
  discountAmount: z.coerce.number().min(0).default(0),
  paymentTerms: z.string().default(""),
  notes: z.string().default(""),
  isPrivate: z.boolean().default(false),
});

type FormValues = z.infer<typeof schema>;

export default function DebitNoteEdit() {
  const { id } = useParams<{ id: string }>();
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { selectedCompany } = useAuth();
  const qc = useQueryClient();
  const [showPreview, setShowPreview] = useState(false);
  const [savedDoc, setSavedDoc] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [ready, setReady] = useState(false);
  const [loadingInvoice, setLoadingInvoice] = useState(false);
  const [lineItems, setLineItems] = useState<VendorInvoiceLineItem[]>([emptyViLineItem()]);
  const [docDiscount, setDocDiscount] = useState(0);
  const lastLoadedRef = useRef("");
  const defaultGstRef = useRef(9);

  const { data: settings } = useGetSettings();
  const { data: doc } = useQuery<any>({
    queryKey: ["debit-note", id],
    queryFn: async () => {
      const r = await fetch(`/api/debit-notes/${id}`, { credentials: "include" });
      if (!r.ok) throw new Error("Not found");
      return r.json();
    },
  });
  const attachment = useVoucherAttachment({
    storedPath: doc?.attachmentPath,
    storedName: doc?.attachmentName,
    viewHref: id ? `/api/debit-notes/${id}/attachment` : undefined,
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      customerName: "", customerAddress: "", contactPerson: "", contactEmail: "",
      refInvNumber: "", reason: "", vendorInvoiceDate: "", issueDate: getToday(),
      currency: "SGD", gstTreatment: "standard_rated", taxRate: 9, discountAmount: 0,
      paymentTerms: "", notes: "",
      isPrivate: false,
    },
  });
  // Veda: let the assistant fill this form and press Save like a user would.
  useAiAgentFormFill(form);
  useAiAgentFormActions({ onSave: () => { void doSubmit(doc?.status === "confirmed" ? "confirmed" : "draft"); } });

  useEffect(() => {
    if (settings?.gstRate) {
      const rate = parseFloat(String(settings.gstRate));
      if (Number.isFinite(rate)) defaultGstRef.current = rate;
    }
  }, [settings]);

  useEffect(() => {
    if (!doc) return;
    const disc = Number(doc.discountAmount) || 0;
    const taxRate = Number(doc.taxRate) || 0;
    const treatment = taxRate > 0 ? "standard_rated" : "zero_rated";
    if (taxRate > 0) defaultGstRef.current = taxRate;
    form.reset({
      customerName: doc.customerName ?? "",
      customerAddress: doc.customerAddress ?? "",
      contactPerson: doc.contactPerson ?? "",
      contactEmail: doc.contactEmail ?? "",
      refInvNumber: doc.refInvNumber ?? "",
      reason: doc.reason ?? "",
      vendorInvoiceDate: doc.vendorInvoiceDate ?? "",
      issueDate: doc.issueDate ?? getToday(),
      currency: doc.currency ?? "SGD",
      gstTreatment: treatment,
      taxRate: taxRate || defaultGstRef.current,
      discountAmount: disc,
      paymentTerms: doc.paymentTerms ?? "",
      notes: doc.notes ?? "",
      isPrivate: doc.isPrivate ?? false,
    });
    setDocDiscount(disc);
    setLineItems(mapDocItemsToViLines(doc.items ?? []));
    lastLoadedRef.current = doc.refInvNumber ?? "";
    setReady(true);
  }, [doc]);

  const gstTreatment = form.watch("gstTreatment");
  const watchTax = form.watch("taxRate");
  const subtotal = calcViSubtotal(lineItems);
  const taxableAmount = Math.max(0, subtotal - docDiscount);
  const taxRateNum = gstTreatment === "standard_rated" ? (Number(watchTax) || defaultGstRef.current) : 0;
  const tax = taxableAmount * (taxRateNum / 100);
  const total = taxableAmount + tax;
  const isOverseas = gstTreatment === "zero_rated";

  function applyGstTreatment(next: string) {
    form.setValue("gstTreatment", next);
    form.setValue("taxRate", next === "standard_rated" ? defaultGstRef.current : 0);
  }

  function applyInvoiceToForm(inv: InvoiceRefOption) {
    form.setValue("refInvNumber", inv.invNumber || "");
    form.setValue("customerName", inv.customerName || "");
    form.setValue("customerAddress", inv.customerAddress || "");
    form.setValue("contactPerson", inv.customerContact || "");
    form.setValue("contactEmail", inv.customerContactEmail || "");
    form.setValue("currency", inv.currency || "SGD");
    form.setValue("paymentTerms", inv.paymentTerms || "");
    form.setValue("vendorInvoiceDate", inv.issueDate || "");
    if (inv.notes) form.setValue("notes", inv.notes);

    const sub = Number(inv.subtotal) || 0;
    const disc = Number(inv.discountAmount) || 0;
    const taxAmt = Number(inv.tax) || 0;
    const taxable = sub - disc;
    if (taxable > 0 && taxAmt > 0) {
      const rate = Math.round((taxAmt / taxable) * 1000) / 10;
      defaultGstRef.current = rate;
      applyGstTreatment("standard_rated");
      form.setValue("taxRate", rate);
    } else {
      applyGstTreatment("zero_rated");
    }
    setDocDiscount(disc > 0 ? disc : 0);
    form.setValue("discountAmount", disc > 0 ? disc : 0);

    setLineItems(mapDocItemsToViLines(inv.items || []));
    lastLoadedRef.current = inv.invNumber || "";
    toast({
      title: "Vendor invoice loaded",
      description: `${inv.invNumber}: vendor and line items filled automatically.`,
    });
  }

  const loadFromInvoice = useCallback(async (rawNumber: string) => {
    const invNumber = rawNumber.trim();
    if (!invNumber) return;
    if (lastLoadedRef.current.toLowerCase() === invNumber.toLowerCase()) return;

    setLoadingInvoice(true);
    try {
      const res = await fetch("/api/vendor-invoices", { credentials: "include" });
      if (!res.ok) {
        toast({
          title: "Vendor invoice not found",
          description: `Could not load vendor invoices`,
          variant: "destructive",
        });
        return;
      }
      const rows = await res.json();
      const match = (Array.isArray(rows) ? rows : []).find(
        (row: any) => String(row.piNumber || "").toLowerCase() === invNumber.toLowerCase()
      );
      if (!match) {
        toast({
          title: "Vendor invoice not found",
          description: `No vendor invoice matching "${invNumber}"`,
          variant: "destructive",
        });
        return;
      }
      let detail = match;
      if (match.id != null) {
        const detailRes = await fetch(`/api/vendor-invoices/${match.id}`, { credentials: "include" });
        if (detailRes.ok) detail = await detailRes.json();
      }
      applyInvoiceToForm({
        id: detail.id,
        invNumber: detail.piNumber || "",
        customerName: detail.vendorName || "",
        customerAddress: detail.vendorAddress || null,
        customerContact: detail.vendorContact || detail.contactPerson || null,
        customerContactEmail: detail.vendorContactEmail || detail.contactEmail || null,
        currency: detail.currency || "SGD",
        paymentTerms: detail.paymentTerms || null,
        notes: detail.notes || null,
        subtotal: detail.subtotal,
        discountAmount: detail.discountAmount,
        tax: detail.tax ?? detail.gstAmount,
        totalAmount: detail.totalAmount,
        status: detail.status,
        issueDate: detail.piDate || null,
        items: Array.isArray(detail.items) ? detail.items : [],
      });
    } catch {
      toast({ title: "Failed to load vendor invoice", variant: "destructive" });
    } finally {
      setLoadingInvoice(false);
    }
  }, [form, toast]);

  async function doSubmit(status: "draft" | "confirmed") {
    const valid = await form.trigger();
    if (!valid) return;
    const hasLine = lineItems.some(
      (it) =>
        it.type === "section"
          ? stripHtml(it.sectionLabel || "").length > 0
          : stripHtml(it.description || "").length > 0 || String(it.partNumber || "").trim().length > 0,
    );
    if (!hasLine) {
      toast({ title: "Add at least one line item", variant: "destructive" });
      return;
    }
    const values = form.getValues();
    setSubmitting(true);
    try {
      const r = await fetch(`/api/debit-notes/${id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify({
          ...values,
          taxRate: taxRateNum,
          discountAmount: docDiscount,
          items: normalizeViItemsForApi(lineItems),
          subtotal, tax, totalAmount: total, status,
          ...attachment.payload,
        }),
      });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || "Failed"); }
      const updated = await r.json();
      setSavedDoc(updated);
      qc.setQueryData(["debit-note", id], updated);
      qc.setQueryData(["debit-notes"], (old: any) =>
        Array.isArray(old) ? old.map((d: any) => (d.id === updated.id ? { ...d, ...updated } : d)) : old,
      );
      await invalidateDocumentList(qc, "debit-notes");
      toast({ title: status === "confirmed" ? "Debit note confirmed" : "Draft saved" });
      setShowPreview(true);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally { setSubmitting(false); }
  }

  async function handleDelete() {
    if (!id) return;
    setDeleting(true);
    try {
      const r = await fetch(`/api/debit-notes/${id}`, { method: "DELETE", credentials: "include" });
      if (!r.ok) {
        const e = await r.json().catch(() => ({}));
        throw new Error(e.error || "Failed to delete debit note");
      }
      await invalidateDocumentList(qc, "debit-notes");
      toast({ title: "Deleted", description: `${doc?.dnNumber || "Debit note"} deleted.` });
      setLocation("/debit-notes");
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  }

  const currency = form.watch("currency");

  if (!ready) return <div className="text-center py-16 text-gray-400">Loading…</div>;
  if (doc?.status === "void") return (
    <div className="text-center py-16">
      <p className="text-red-500">This credit note has been voided and cannot be edited.</p>
      <Link href={`/debit-notes/${id}`}><Button variant="outline" className="mt-4">View Debit Note</Button></Link>
    </div>
  );

  return (
    <div className="max-w-[1600px] mx-auto space-y-6 animate-in fade-in duration-300">
      <div className="flex items-center justify-between pb-4 border-b border-gray-200">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setLocation(`/debit-notes/${id}`)}
            className="h-9 w-9 shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 className="text-2xl font-bold tracking-tight text-[#2563EB]">Edit Debit Note — {doc?.dnNumber}</h1>
        </div>
      </div>

      <Form {...form}>
        <form className="space-y-6">
          <div className="space-y-6">
            <Card className="rounded-xl border border-[#E8EEF5] shadow-sm">
              <CardHeader className="pb-4">
                <CardTitle className="text-lg">Vendor Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <FormField control={form.control} name="customerName" render={({ field }) => (
                    <FormItem>
                      <div className="flex min-h-7 items-center justify-between gap-2">
                        <FormLabel className="text-[17px] font-semibold text-[#334155]">Vendor Name <span className="text-destructive">*</span></FormLabel>
                        <DirectoryPickerButton
                          className="h-7 px-2.5 text-xs"
                          type="vendor"
                          onSelect={
                            v => {
                              form.setValue("customerName", v.name);
                              form.setValue("customerAddress", v.fullAddress || v.address || "");
                              form.setValue("contactPerson", v.contactPerson || "");
                              form.setValue("contactEmail", v.contactEmail || "");
                              if (v.effectiveGstRate !== undefined) {
                                defaultGstRef.current = v.effectiveGstRate;
                                applyGstTreatment(v.effectiveGstRate > 0 ? "standard_rated" : "zero_rated");
                                form.setValue("taxRate", v.effectiveGstRate);
                              }
                              if (v.currency) form.setValue("currency", v.currency);
                            }
                          }
                        />
                      </div>
                    <FormControl>
                            <Input {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" />
                          </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="contactPerson" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[17px] font-semibold text-[#334155] flex min-h-7 items-center">Contact Person</FormLabel>
                      <FormControl><Input {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="contactEmail" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[17px] font-semibold text-[#334155] flex min-h-7 items-center">Contact Email</FormLabel>
                      <FormControl><Input {...field} type="email" className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" /></FormControl>
                    </FormItem>
                  )} />
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <FormField control={form.control} name="customerAddress" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Address</FormLabel>
                      <FormControl><Textarea className="resize-none rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" {...field} rows={3} /></FormControl>
                    </FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-4">
                <CardTitle className="text-lg">Debit Note Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <FormField control={form.control} name="refInvNumber" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel>Reference Vendor Invoice No.</FormLabel>
                      <FormControl>
                        <InvoiceRefPicker
                          source="vendor"
                          value={field.value || ""}
                          loading={loadingInvoice}
                          placeholder=""
                          onChange={(v) => {
                            field.onChange(v);
                            if (!v) lastLoadedRef.current = "";
                          }}
                          onSelectInvoice={(inv) => {
                            if (Array.isArray(inv.items) && inv.items.length > 0) {
                              applyInvoiceToForm(inv);
                            } else {
                              void loadFromInvoice(inv.invNumber);
                            }
                          }}
                          onCommitTyped={(v) => void loadFromInvoice(v)}
                        />
                      </FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="vendorInvoiceDate" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel>Vendor Invoice Date</FormLabel>
                      <FormControl>
                        <SyncBridgeDatePicker value={field.value || ""} onChange={field.onChange} placeholder="DD/MM/YYYY" />
                      </FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="issueDate" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel>Debit Note Date</FormLabel>
                      <FormControl>
                        <SyncBridgeDatePicker
                          value={field.value || getToday()}
                          onChange={field.onChange}
                          placeholder="DD/MM/YYYY"
                        />
                      </FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="currency" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel>Currency</FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>{CURRENCIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                      </Select>
                    </FormItem>
                  )} />
                </div>
                <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <FormField control={form.control} name="gstTreatment" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel>GST Treatment</FormLabel>
                      <Select
                        value={field.value}
                        onValueChange={(v) => {
                          field.onChange(v);
                          applyGstTreatment(v);
                        }}
                      >
                        <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">None</SelectItem>
                          <SelectItem value="standard_rated">Standard Rate (SR 9%)</SelectItem>
                          <SelectItem value="zero_rated">Zero-Rated (ZR 0%)</SelectItem>
                          <SelectItem value="exempt">Exempt (ES)</SelectItem>
                          <SelectItem value="out_of_scope">Out of Scope (OS)</SelectItem>
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="reason" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel>Reason for Return <span className="text-destructive">*</span></FormLabel>
                      <FormControl><Input {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="isPrivate" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel>Private Document</FormLabel>
                      <div className="flex h-11 items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3 focus-within:border-[#2B7BE8] focus-within:ring-1 focus-within:ring-[#3B82F6]/25">
                        <Lock className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                        <p className="flex-1 text-xs text-[#94A3B8]">Only you &amp; admins</p>
                        <FormControl>
                          <Switch checked={field.value} onCheckedChange={field.onChange} />
                        </FormControl>
                      </div>
                    </FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>
          </div>

          <VendorInvoiceLineItems
            items={lineItems}
            onChange={setLineItems}
            currency={currency}
            gstTreatment={gstTreatment}
            gstRate={taxRateNum}
            isOverseas={isOverseas}
            onOverseasChange={(on) => {
              applyGstTreatment(on ? "zero_rated" : "standard_rated");
            }}
            discountAmount={docDiscount}
            onDiscountAmountChange={(v) => {
              setDocDiscount(v);
              form.setValue("discountAmount", v);
            }}
            totals={{
              subtotal,
              discountAmount: docDiscount,
              taxableAmount,
              netAmount: taxableAmount,
              gstAmount: tax,
              totalAmount: total,
            }}
          />

          <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch">
            <Card className="min-w-0 flex-1">
              <CardHeader className="pb-4"><CardTitle className="text-lg">Additional Information</CardTitle></CardHeader>
              <CardContent>
                <FormField control={form.control} name="notes" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Internal Notes</FormLabel>
                    <FormControl>
                      <Textarea
                        value={field.value ?? ""}
                        onChange={field.onChange}
                        placeholder=""
                        className="min-h-[140px] resize-y bg-white"
                        rows={5}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </CardContent>
            </Card>
            <div className="w-full max-w-xl shrink-0 lg:self-stretch [&>div]:h-full [&>div]:max-w-none">
              {attachment.node}
            </div>
          </div>

          <FormStickyActions className="justify-between">
            <div>
              {doc?.status !== "void" && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      type="button"
                      variant="destructive"
                      size="icon"
                      disabled={deleting || submitting}
                      title="Delete"
                      aria-label="Delete"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete Debit Note?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This will permanently delete {doc?.dnNumber || "this debit note"}
                        {doc?.status === "confirmed" ? " (confirmed)" : ""}. This cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handleDelete}
                        disabled={deleting}
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      >
                        {deleting ? "Deleting..." : "Delete"}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </div>
            <div className="flex gap-3">
              <Button type="button" variant="outline" onClick={() => setLocation(`/debit-notes/${id}`)}>Cancel</Button>
              <Button type="button" variant="outline" onClick={() => doSubmit("draft")} disabled={submitting} className="gap-2">
                <Save className="h-4 w-4" />
                {submitting ? "Saving..." : "Save Draft"}
              </Button>
              <Button type="button" onClick={() => doSubmit("confirmed")} disabled={submitting} className="gap-2">
                <Eye className="h-4 w-4" />
                {submitting ? "Saving..." : "Save & Preview"}
              </Button>
            </div>
          </FormStickyActions>
        </form>
      </Form>

      {showPreview && (savedDoc || doc) && (
        <PdfPreviewModal
          open={showPreview}
          onOpenChange={(open) => { if (!open) { setShowPreview(false); setLocation(`/debit-notes`); } }}
          title={`Debit Note ${(savedDoc ?? doc).dnNumber}`}
          generatePdf={(opts) => generateDebitNote_PDF(savedDoc ?? doc, selectedCompany, opts)}
          pdfFilename={`${(savedDoc ?? doc).dnNumber}.pdf`}
          defaultEmailTo={(savedDoc ?? doc as any).contactEmail || ""}
          defaultEmailSubject={`Debit Note ${(savedDoc ?? doc).dnNumber}`}
          defaultEmailBody={`Dear ${(savedDoc ?? doc as any).contactPerson || "Sir/Madam"},\n\nPlease find attached Debit Note ${(savedDoc ?? doc).dnNumber}.\n\nThank you.`}
          docInfo={{
            docType: "Debit Note",
            docNumber: (savedDoc ?? doc).dnNumber,
            customerName: (savedDoc ?? doc as any).customerName || (savedDoc ?? doc as any).contactPerson || "",
            companyName: (selectedCompany as any)?.name || "RSV Infotech",
            items: (((savedDoc ?? doc).items as any[]) || []).filter((i: any) => i.type !== "section"),
            currency: (savedDoc ?? doc as any).currency || "SGD",
            totalAmount: Number((savedDoc ?? doc as any).totalAmount) || 0,
          }}
          onEdit={() => setShowPreview(false)}
          askMarkSentOnClose
          markSentUrl={`/api/debit-notes/${(savedDoc ?? doc).id}/mark-sent`}
          onEmailSent={async (recipients) => {
            await fetch(`/api/debit-notes/${(savedDoc ?? doc).id}/mark-sent`, {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sentTo: recipients }),
            });
          }}
        />
      )}
    </div>
  );
}
