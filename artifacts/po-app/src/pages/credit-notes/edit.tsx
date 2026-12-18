import { useState, useEffect, useRef, useCallback, Fragment } from "react";
import { useForm, useFieldArray, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useParams } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDocNav } from "@/lib/doc-nav";
import { applyManpowerScopeToPayload, isManpowerPath } from "@/lib/doc-manpower";
import { ManpowerCustomerBillingRatesCard } from "@/components/manpower-quotation-fields";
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
import { getEffectiveCompanyGstRate } from "@/lib/gst";
import { Trash2, Save, Eye, Lock, Plus, Layers, ArrowLeft, Package, Upload, FileInput } from "lucide-react";
import { useGetSettings } from "@workspace/api-client-react";
import { FormAmountInput, FormQtyInput } from "@/components/form-qty-input";
import { ImportItemsDialog } from "@/components/import-items-dialog";
import { ImportFromPODialog, type InvoiceImportItem } from "@/components/import-from-po-dialog";
import { StockItemPickerDialog, type StockItemSelection } from "@/components/stock-item-picker-dialog";
import { invoiceCreditBillingDetails, creditBillingItems, fetchCreditNoteInvoice } from "@/lib/credit-note-billing";
import { InvoiceRefPicker, type InvoiceRefOption } from "@/components/invoice-ref-picker";
import { ItemImageField } from "@/components/item-image-field";
import { useVoucherAttachment } from "@/components/voucher-document-upload";
import { cn } from "@/lib/utils";
import { DirectoryPickerButton } from "@/components/directory-picker-button";
import { getToday } from "@/components/issue-date-field";
import { SyncBridgeDatePicker } from "@/components/ui/sync-bridge-date-picker";
import { PdfPreviewModal } from "@/components/pdf-preview-modal";
import { generateCreditNote_PDF } from "@/lib/pdf";
import { invalidateDocumentList } from "@/lib/invalidate-document-lists";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { Checkbox } from "@/components/ui/checkbox";
import { Link } from "wouter";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

const CURRENCIES = ["SGD", "USD", "EUR", "GBP", "MYR", "INR"];

const blankCnItem = {
  type: "item" as const,
  sectionLabel: "",
  partNumber: "",
  description: "",
  qty: 1,
  uom: "",
  unitPrice: 0,
  discount: 0,
  amount: 0,
  isFoc: false,
  itemImage: "",
  isStockItem: false,
};

const itemSchema = z.object({
  type: z.enum(["item", "section"]).default("item"),
  sectionLabel: z.string().default(""),
  partNumber: z.string().default(""),
  description: z.string().default(""),
  qty: z.coerce.number().min(0).default(1),
  uom: z.string().default(""),
  unitPrice: z.coerce.number().min(0).default(0),
  discount: z.coerce.number().min(0).max(100).default(0),
  amount: z.coerce.number().default(0),
  isFoc: z.boolean().default(false),
  itemImage: z.string().default(""),
  stockItemId: z.number().positive().optional(),
  warehouseId: z.number().positive().optional(),
  isStockItem: z.boolean().default(false),
});

const schema = z.object({
  customerName: z.string().min(1, "Customer name is required"),
  customerAddress: z.string().default(""),
  contactPerson: z.string().default(""),
  contactEmail: z.string().default(""),
  refInvNumber: z.string().default(""),
  reason: z.string().trim().min(1, "Reason for return is required"),
  issueDate: z.string().default(getToday()),
  invoiceIssueDate: z.string().default(""),
  currency: z.string().default("SGD"),
  taxRate: z.coerce.number().min(0).max(100).default(9),
  discountAmount: z.coerce.number().min(0).default(0),
  paymentTerms: z.string().default(""),
  notes: z.string().default(""),
  isPrivate: z.boolean().default(false),
  manpowerDetails: z.record(z.any()).optional(),
  items: z.array(itemSchema).min(1, "At least one item is required"),
});

type FormValues = z.infer<typeof schema>;
type FormInput = z.input<typeof schema>;

function calcAmount(qty: number, unitPrice: number, discount: number): number {
  const q = Number(qty) || 0;
  const p = Number(unitPrice) || 0;
  const d = Number(discount) || 0;
  const base = q * p;
  return base - (base * d / 100);
}

function stripHtml(html: string): string {
  return (html || "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
}

function mapInvoiceItemsToCn(items: any[]): FormValues["items"] {
  const mapped = (items || []).map((it: any) => {
    if (it.type === "section") {
      return {
        type: "section" as const,
        sectionLabel: it.sectionLabel || stripHtml(it.description || "") || "Section",
        partNumber: "",
        description: "",
        qty: 1,
        uom: "",
        unitPrice: 0,
        discount: 0,
        amount: 0,
        isFoc: false,
        itemImage: "",
        isStockItem: false,
      };
    }
    const qty = Number(it.qty) || 0;
    const unitPrice = Number(it.unitPrice) || 0;
    const discount = Number(it.discount) || 0;
    const stockItemId = Number(it.stockItemId);
    const warehouseId = Number(it.warehouseId);
    return {
      type: "item" as const,
      sectionLabel: "",
      partNumber: (it.partNumber || "").trim(),
      description: it.description || it.name || "",
      qty,
      uom: it.uom || "",
      unitPrice,
      discount,
      amount: calcAmount(qty, unitPrice, discount),
      isFoc: !!it.isFoc,
      itemImage: it.itemImage || "",
      isStockItem: !!it.isStockItem || (Number.isFinite(stockItemId) && stockItemId > 0),
      stockItemId: Number.isFinite(stockItemId) && stockItemId > 0 ? stockItemId : undefined,
      warehouseId: Number.isFinite(warehouseId) && warehouseId > 0 ? warehouseId : undefined,
    };
  });
  return mapped.length > 0 ? mapped : [{ ...blankCnItem }];
}

export default function CreditNoteEdit() {
  const { id } = useParams<{ id: string }>();
  const { location, setLocation, href } = useDocNav();
  const isManpower = isManpowerPath(location);
  const { toast } = useToast();
  const { selectedCompany } = useAuth();
  const qc = useQueryClient();
  const [showPreview, setShowPreview] = useState(false);
  const [savedDoc, setSavedDoc] = useState<any>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [ready, setReady] = useState(false);
  const [importExcelOpen, setImportExcelOpen] = useState(false);
  const [importPOOpen, setImportPOOpen] = useState(false);
  const [stockPickerIndex, setStockPickerIndex] = useState<number | null>(null);
  const [loadingInvoice, setLoadingInvoice] = useState(false);
  const [isOverseas, setIsOverseas] = useState(false);
  const [discountPct, setDiscountPct] = useState(0);
  const lastLoadedRef = useRef("");
  const { data: settings } = useGetSettings();

  const { data: doc } = useQuery<any>({
    queryKey: ["credit-note", id],
    queryFn: async () => {
      const r = await fetch(`/api/credit-notes/${id}`, { credentials: "include" });
      if (!r.ok) throw new Error("Not found");
      return r.json();
    },
  });
  const attachment = useVoucherAttachment({
    storedPath: doc?.attachmentPath,
    storedName: doc?.attachmentName,
    viewHref: id ? `/api/credit-notes/${id}/attachment` : undefined,
  });

  const form = useForm<FormInput, unknown, FormValues>({
    resolver: zodResolver(schema) as Resolver<FormInput, unknown, FormValues>,
    defaultValues: {
      customerName: "", customerAddress: "", contactPerson: "", contactEmail: "",
      refInvNumber: "", reason: "", issueDate: getToday(), invoiceIssueDate: "",
      currency: "SGD", taxRate: 9, discountAmount: 0,
      paymentTerms: "", notes: "",
      isPrivate: false,
      manpowerDetails: { customerBillingRates: [] },
      items: [{ ...blankCnItem }],
    },
  });
  // Veda: let the assistant fill this form and press Save like a user would.
  useAiAgentFormFill(form);
  useAiAgentFormActions({ onSave: () => { void doSubmit(doc?.status === "confirmed" ? "confirmed" : "draft"); } });

  const { fields, append, remove, replace, insert } = useFieldArray({ control: form.control, name: "items" });

  useEffect(() => {
    if (!doc) return;
    const items = (doc.items ?? []).map((i: any) => {
      const stockItemId = Number(i.stockItemId);
      const warehouseId = Number(i.warehouseId);
      return {
        type: i.type ?? "item",
        sectionLabel: i.sectionLabel ?? "",
        partNumber: i.partNumber ?? "",
        description: i.description ?? "",
        qty: i.qty ?? 1,
        uom: i.uom ?? "",
        unitPrice: i.unitPrice ?? 0,
        discount: i.discount ?? 0,
        amount: i.amount ?? 0,
        isFoc: !!i.isFoc,
        itemImage: i.itemImage ?? "",
        isStockItem: !!i.isStockItem || (Number.isFinite(stockItemId) && stockItemId > 0),
        stockItemId: Number.isFinite(stockItemId) && stockItemId > 0 ? stockItemId : undefined,
        warehouseId: Number.isFinite(warehouseId) && warehouseId > 0 ? warehouseId : undefined,
      };
    });
    form.reset({
      customerName: doc.customerName ?? "",
      customerAddress: doc.customerAddress ?? "",
      contactPerson: doc.contactPerson ?? "",
      contactEmail: doc.contactEmail ?? "",
      refInvNumber: doc.refInvNumber ?? "",
      reason: doc.reason ?? "",
      issueDate: doc.issueDate ?? getToday(),
      invoiceIssueDate: (doc as any).invoiceIssueDate ?? "",
      currency: doc.currency ?? "SGD",
      taxRate: doc.taxRate ?? 9,
      discountAmount: doc.discountAmount ?? 0,
      paymentTerms: doc.paymentTerms ?? "",
      notes: doc.notes ?? "",
      isPrivate: doc.isPrivate ?? false,
      manpowerDetails: isManpower ? invoiceCreditBillingDetails(doc) : undefined,
      items: items.length > 0 ? items : [{ ...blankCnItem }],
    });
    lastLoadedRef.current = doc.refInvNumber ?? "";
    const taxPct = Number(doc.taxRate) || 0;
    setIsOverseas(taxPct === 0);
    const discAmt = Number(doc.discountAmount) || 0;
    const itemsSub = (items.length > 0 ? items : []).filter((i: any) => i.type !== "section" && !i.isFoc)
      .reduce((s: number, i: any) => s + calcAmount(i.qty, i.unitPrice, i.discount), 0);
    setDiscountPct(itemsSub > 0 && discAmt > 0 ? Math.round((discAmt / itemsSub) * 1000) / 10 : 0);
    setReady(true);
  }, [doc]);

  const watchItems = form.watch("items");
  const watchTax = form.watch("taxRate");
  const watchDiscount = form.watch("discountAmount");

  const billingDetails = form.watch("manpowerDetails");
  const calculationItems = isManpower ? creditBillingItems(billingDetails?.customerBillingRates || []) : watchItems;
  const subtotal = calculationItems.filter(i => i.type !== "section" && !(i as any).isFoc).reduce((s, i) => {
    return s + calcAmount(i.qty ?? 0, i.unitPrice ?? 0, i.discount ?? 0);
  }, 0);
  const docDiscount = Number(watchDiscount) || 0;
  const taxableAmount = subtotal - docDiscount;
  const tax = taxableAmount * (Number(watchTax) / 100);
  const total = taxableAmount + tax;

  function updateItemAmount(idx: number) {
    const item = form.getValues(`items.${idx}`);
    if (!item || item.type === "section") return;
    form.setValue(
      `items.${idx}.amount`,
      calcAmount(Number(item.qty) || 0, Number(item.unitPrice) || 0, Number(item.discount) || 0),
      { shouldDirty: true },
    );
  }

  function handleImportFromPO(imported: InvoiceImportItem[]) {
    if (!imported.length) return;
    const mapped = imported.map((it) => ({
      ...blankCnItem,
      partNumber: it.partNumber || "",
      description: it.description || "",
      qty: Number(it.qty) || 0,
      uom: it.uom || "",
      unitPrice: Number(it.unitPrice) || 0,
      discount: Number(it.discount) || 0,
      amount: calcAmount(Number(it.qty) || 0, Number(it.unitPrice) || 0, Number(it.discount) || 0),
      isFoc: !!it.isFoc,
      itemImage: it.itemImage || "",
      isStockItem: !!it.isStockItem,
      stockItemId: it.stockItemId,
      warehouseId: it.warehouseId,
    }));
    const current = form.getValues("items");
    const allBlank = current.every((i) => !stripHtml(i.description || "") && !(i.partNumber || "").trim());
    if (allBlank) {
      replace(mapped);
    } else {
      const last = current[current.length - 1];
      const trailingBlank = last && !stripHtml(last.description || "") && !(last.partNumber || "").trim();
      replace([...(trailingBlank ? current.slice(0, -1) : current), ...mapped]);
    }
  }

  function applyInvoiceToForm(inv: InvoiceRefOption) {
    form.setValue("refInvNumber", inv.invNumber || "");
    form.setValue("invoiceIssueDate", inv.issueDate || "");
    form.setValue("customerName", inv.customerName || "");
    form.setValue("customerAddress", inv.customerAddress || "");
    form.setValue("contactPerson", inv.customerContact || "");
    form.setValue("contactEmail", inv.customerContactEmail || "");
    form.setValue("currency", inv.currency || "SGD");
    form.setValue("paymentTerms", inv.paymentTerms || "");
    if (inv.notes) form.setValue("notes", inv.notes);

    const sub = Number(inv.subtotal) || 0;
    const disc = Number(inv.discountAmount) || 0;
    const taxAmt = Number(inv.tax) || 0;
    const taxable = sub - disc;
    form.setValue("taxRate", taxable > 0 && taxAmt > 0 ? Math.round((taxAmt / taxable) * 1000) / 10 : 0);
    setIsOverseas(taxAmt <= 0);
    form.setValue("discountAmount", disc);

    if (isManpower) {
      const details = invoiceCreditBillingDetails(inv);
      form.setValue("manpowerDetails", details, { shouldDirty: true });
      form.setValue("manpowerDetails.customerBillingRates", details.customerBillingRates, { shouldDirty: true });
    }
    replace(mapInvoiceItemsToCn(inv.items || []));
    lastLoadedRef.current = inv.invNumber || "";
    toast({
      title: "Invoice loaded",
      description: `${inv.invNumber}: customer and billing details filled automatically.`,
    });
  }

  const loadFromInvoice = useCallback(async (rawNumber: string, invoiceId?: number) => {
    const invNumber = rawNumber.trim();
    if (!invNumber) return;
    if (lastLoadedRef.current.toLowerCase() === invNumber.toLowerCase()) return;

    setLoadingInvoice(true);
    try {
      const inv = await fetchCreditNoteInvoice(invNumber, invoiceId);
      if (String(form.getValues("refInvNumber") || "").trim().toLowerCase() !== invNumber.toLowerCase()) return;
      applyInvoiceToForm(inv);
    } catch (error: any) {
      toast({ title: "Failed to load invoice", description: error.message, variant: "destructive" });
    } finally {
      setLoadingInvoice(false);
    }
  }, [form, toast]);

  async function doSubmit(status: "draft" | "confirmed") {
    const valid = await form.trigger();
    if (!valid) return;
    const values = form.getValues();
    setSubmitting(true);
    try {
      const payload = applyManpowerScopeToPayload({
        ...values,
        items: (isManpower ? creditBillingItems(values.manpowerDetails?.customerBillingRates || []) : values.items).map((item) => ({
          ...item,
          amount: item.type === "section" || item.isFoc ? 0 : calcAmount(item.qty ?? 0, item.unitPrice ?? 0, item.discount ?? 0),
        })),
        subtotal, tax, totalAmount: total, status,
        ...attachment.payload,
      }, isManpower);
      const r = await fetch(`/api/credit-notes/${id}`, {
        method: "PUT", headers: { "Content-Type": "application/json" }, credentials: "include",
        body: JSON.stringify(payload),
      });
      if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || "Failed"); }
      const updated = await r.json();
      setSavedDoc(updated);
      qc.setQueryData(["credit-note", id], updated);
      qc.setQueryData(["credit-notes"], (old: any) =>
        Array.isArray(old) ? old.map((d: any) => (d.id === updated.id ? { ...d, ...updated } : d)) : old,
      );
      await invalidateDocumentList(qc, "credit-notes");
      toast({ title: status === "confirmed" ? "Credit note confirmed" : "Draft saved" });
      setShowPreview(true);
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally { setSubmitting(false); }
  }

  async function handleDelete() {
    if (!id) return;
    setDeleting(true);
    try {
      const r = await fetch(`/api/credit-notes/${id}`, { method: "DELETE", credentials: "include" });
      if (!r.ok) {
        const e = await r.json().catch(() => ({}));
        throw new Error(e.error || "Failed to delete credit note");
      }
      await invalidateDocumentList(qc, "credit-notes");
      toast({ title: "Deleted", description: `${doc?.cnNumber || "Credit note"} deleted.` });
      setLocation("/credit-notes");
    } catch (err: any) {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    } finally {
      setDeleting(false);
    }
  }

  const currency = form.watch("currency");
  const fmt = (n: number) => new Intl.NumberFormat("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

  if (!ready) return <div className="text-center py-16 text-gray-400">Loading…</div>;
  if (doc?.status === "void") return (
    <div className="text-center py-16">
      <p className="text-red-500">This credit note has been voided and cannot be edited.</p>
      <Link href={href(`/credit-notes/${id}`)}><Button variant="outline" className="mt-4">View Credit Note</Button></Link>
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
 onClick={() => setLocation(`/credit-notes/${id}`)}
 className="h-9 w-9 shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 className="text-2xl font-bold text-[#2563EB]">Edit Credit Note — {doc?.cnNumber}</h1>
        </div>
      </div>

      <Form {...form}>
        <form className="space-y-6">
          <div className="space-y-6">
            <Card className="rounded-xl border border-[#E8EEF5] shadow-sm">
              <CardHeader className="pb-4">
                <CardTitle className="text-lg">Customer Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  <FormField control={form.control} name="customerName" render={({ field }) => (
                    <FormItem>
                      <div className="flex min-h-7 items-center justify-between gap-2">
                        <FormLabel className="text-[17px] font-semibold text-[#334155]">Customer Name <span className="text-destructive">*</span></FormLabel>
                        <DirectoryPickerButton
                          className="h-7 px-2.5 text-xs"
                          type="customer"
                          onSelect={
                            v => {
                              form.setValue("customerName", v.name);
                              form.setValue("customerAddress", v.fullAddress || v.address || "");
                              form.setValue("contactPerson", v.contactPerson || "");
                              form.setValue("contactEmail", v.contactEmail || "");
                              if (v.effectiveGstRate !== undefined) form.setValue("taxRate", v.effectiveGstRate);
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
                <CardTitle className="text-lg">Credit Note Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <FormField control={form.control} name="issueDate" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel>Credit Note Date</FormLabel>
                      <FormControl>
                        <SyncBridgeDatePicker
                          value={field.value || getToday()}
                          onChange={field.onChange}
                          placeholder="DD/MM/YYYY"
                        />
                      </FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="refInvNumber" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel>Tax Invoice Ref No.</FormLabel>
                      <FormControl>
                        <InvoiceRefPicker
                          manpowerScope={isManpower}
                          value={field.value || ""}
                          loading={loadingInvoice}
                          placeholder=""
                          onChange={(v) => {
                            field.onChange(v);
                            if (!v) lastLoadedRef.current = "";
                          }}
                          onSelectInvoice={(inv) => {
                            lastLoadedRef.current = "";
                            void loadFromInvoice(inv.invNumber, inv.id);
                          }}
                          onCommitTyped={() => {
                            lastLoadedRef.current = "";
                            field.onChange("");
                            toast({ title: "Select a tax invoice from this list", variant: "destructive" });
                          }}
                        />
                      </FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="invoiceIssueDate" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel>Invoice Date</FormLabel>
                      <FormControl>
                        <SyncBridgeDatePicker value={field.value || ""} onChange={field.onChange} placeholder="DD/MM/YYYY" />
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
                  <FormField control={form.control} name="reason" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel>Reason for Return <span className="text-destructive">*</span></FormLabel>
                      <FormControl><Input {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="notes" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel>Internal Notes</FormLabel>
                      <FormControl><Input value={field.value ?? ""} onChange={field.onChange} /></FormControl>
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

          {isManpower ? (
            <>
              <ManpowerCustomerBillingRatesCard
                control={form.control}
                overseas={{
                  checked: isOverseas,
                  taxPercent: Number(watchTax) || 0,
                  onCheckedChange: (v) => {
                    setIsOverseas(v);
                    form.setValue("taxRate", v ? 0 : getEffectiveCompanyGstRate(selectedCompany, settings));
                  },
                }}
              />
              <Card className="overflow-hidden">
                <CardContent className="p-0">
                  <div className="bg-muted/20 p-4 flex justify-end">
                    <div className="w-72 space-y-2 text-sm">
                      <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{fmt(subtotal)}</span></div>
                      <div className="flex justify-between"><span className="text-muted-foreground">GST ({Number(watchTax) || 0}%)</span><span>{fmt(tax)}</span></div>
                      <div className="flex justify-between font-semibold text-base border-t pt-2"><span>Total</span><span>{fmt(total)}</span></div>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </>
          ) : (
          <Card className="overflow-hidden">
            <CardHeader className="pb-4 bg-muted/20 border-b">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <CardTitle className="text-lg">Line Items</CardTitle>
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs h-7" onClick={() => append({ ...blankCnItem })}>
                    <Plus className="h-3 w-3" /> Add Item
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs h-7" onClick={() => append({ ...blankCnItem, type: "section", sectionLabel: "" })}>
                    <Layers className="h-3 w-3" /> Add Section
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs h-7 text-primary border-primary/30 hover:bg-primary/5" onClick={() => setImportPOOpen(true)}>
                    <FileInput className="h-3 w-3" /> Import from PO
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs h-7 text-primary border-primary/40 hover:bg-primary/5" onClick={() => setImportExcelOpen(true)}>
                    <Upload className="h-3 w-3" /> Import from PDF / Excel
                  </Button>
                </div>
                <div className="flex items-center gap-4 flex-wrap">
                  <div className="flex items-center gap-3">
                    <span className="text-sm text-muted-foreground">Overseas / Export</span>
                    <Switch
                      checked={isOverseas}
                      onCheckedChange={(v) => {
                        setIsOverseas(v);
                        form.setValue("taxRate", v ? 0 : getEffectiveCompanyGstRate(selectedCompany, settings));
                      }}
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm text-muted-foreground">GST:</span>
                    <span className="text-sm font-medium">{Number(watchTax) || 0}%</span>
                  </div>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/30 text-xs text-muted-foreground uppercase border-b">
                    <tr>
                      <th className="px-2 py-3 text-left w-8">#</th>
                      <th className="px-2 py-3 text-left w-28">Item / Part Number</th>
                      <th className="px-2 py-3 text-left">Description</th>
                      <th className="px-2 py-3 text-right w-16">Qty</th>
                      <th className="px-2 py-3 text-center w-20">UOM</th>
                      <th className="px-2 py-3 text-right w-28">Unit Price</th>
                      <th className="px-2 py-3 text-right w-16">Disc %</th>
                      <th className="px-2 py-3 text-right w-28">Amount</th>
                      <th className="px-2 py-3 text-center w-12">FOC</th>
                      <th className="px-2 py-3 text-center w-20">Serials</th>
                      <th className="px-2 py-3 w-10"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => { let _n = 0; return fields.map((field, idx) => {
                      const isSection = watchItems[idx]?.type === "section";
                      const itemNo = isSection ? null : ++_n;
                      const isFoc = !!(watchItems[idx] as any)?.isFoc;
                      const amount = calcAmount(watchItems[idx]?.qty || 0, watchItems[idx]?.unitPrice || 0, watchItems[idx]?.discount || 0);
                      const insertBar = (
                        <tr className="group/ins border-0 h-5">
                          <td colSpan={11} className="p-0 overflow-visible">
                            <div className="relative flex items-center justify-center h-5">
                              <div className="absolute inset-x-0 top-1/2 h-px bg-border/40 group-hover/ins:bg-primary/40 transition-colors" />
                              <div className="absolute flex items-center gap-2 opacity-0 group-hover/ins:opacity-100 transition-opacity">
                                <button type="button" onClick={() => insert(idx, { ...blankCnItem })} className="flex items-center gap-1 text-[10px] text-primary bg-background border border-primary/30 rounded px-2 leading-5 whitespace-nowrap shadow-sm">
                                  <Plus className="h-2.5 w-2.5" /> + line item here
                                </button>
                                <button type="button" onClick={() => insert(idx, { ...blankCnItem, type: "section", sectionLabel: "" })} className="flex items-center gap-1 text-[10px] text-primary bg-background border border-primary/30 rounded px-2 leading-5 whitespace-nowrap shadow-sm">
                                  <Layers className="h-2.5 w-2.5" /> + section here
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                      if (isSection) {
                        return (
                          <Fragment key={field.id}>
                            {insertBar}
                            <tr className="border-b bg-muted/40">
                              <td colSpan={11} className="px-2 py-2">
                                <div className="flex items-start gap-2">
                                  <Layers className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-2" />
                                  <FormField control={form.control} name={`items.${idx}.sectionLabel`} render={({ field: f }) => (
                                    <FormItem className="flex-1 min-w-0"><FormControl>
                                      <RichTextEditor value={f.value ?? ""} onChange={f.onChange} />
                                    </FormControl></FormItem>
                                  )} />
                                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => remove(idx)}>
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </td>
                            </tr>
                          </Fragment>
                        );
                      }
                      return (
                        <Fragment key={field.id}>
                          {insertBar}
                          <tr className="border-b last:border-0 hover:bg-muted/20">
                          <td className="px-2 py-2 text-muted-foreground text-xs">{itemNo}</td>
                          <td className="px-2 py-2">
                            <FormField control={form.control} name={`items.${idx}.partNumber`} render={({ field: f }) => (
                              <FormItem><FormControl>
                                <div className="flex items-center gap-1">
                                  <Input className="h-8 text-sm border-0 bg-transparent focus:bg-background" value={f.value} onChange={f.onChange} onBlur={f.onBlur} name={f.name} ref={f.ref} />
                                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground hover:text-primary" onClick={() => setStockPickerIndex(idx)} title="Pick from stock">
                                    <Package className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </FormControl></FormItem>
                            )} />
                          </td>
                          <td className="px-2 py-2 align-top">
                            <div className="flex gap-2 items-start">
                              <FormField control={form.control} name={`items.${idx}.description`} render={({ field: f }) => (
                                <FormItem className="flex-1 min-w-0"><FormControl><RichTextEditor value={f.value ?? ""} onChange={f.onChange} /></FormControl></FormItem>
                              )} />
                              <FormField control={form.control} name={`items.${idx}.itemImage`} render={({ field: f }) => (
                                <FormItem><FormControl><ItemImageField value={f.value ?? ""} onChange={f.onChange} /></FormControl></FormItem>
                              )} />
                            </div>
                          </td>
                          <td className="px-2 py-2">
                            <FormField control={form.control} name={`items.${idx}.qty`} render={({ field: f }) => (
                              <FormItem><FormControl>
                                <FormQtyInput value={f.value} onChange={(v) => { f.onChange(v); updateItemAmount(idx); }} />
                              </FormControl></FormItem>
                            )} />
                          </td>
                          <td className="px-2 py-2">
                            <FormField control={form.control} name={`items.${idx}.uom`} render={({ field: f }) => (
                              <FormItem><FormControl>
                                <select className="h-8 text-sm w-full border-0 bg-transparent focus:outline-none cursor-pointer" value={f.value ?? ""} onChange={f.onChange} onBlur={f.onBlur} name={f.name} ref={f.ref}>
                                  <option value="">—</option>
                                  <option value="Nos">Nos</option>
                                  <option value="Pcs">Pcs</option>
                                  <option value="Set">Set</option>
                                  <option value="Lot">Lot</option>
                                  <option value="Hr">Hr</option>
                                  <option value="Day">Day</option>
                                  <option value="Month">Month</option>
                                  <option value="Yr">Yr</option>
                                  <option value="Job">Job</option>
                                  <option value="kg">kg</option>
                                  <option value="m">m</option>
                                  <option value="L">L</option>
                                  <option value="Box">Box</option>
                                  <option value="Roll">Roll</option>
                                  <option value="Pair">Pair</option>
                                  <option value="Unit">Unit</option>
                                  <option value="ls">ls</option>
                                </select>
                              </FormControl></FormItem>
                            )} />
                          </td>
                          <td className="px-2 py-2">
                            <FormField control={form.control} name={`items.${idx}.unitPrice`} render={({ field: f }) => (
                              <FormItem><FormControl>
                                <FormAmountInput value={f.value} onChange={(v) => { f.onChange(v); updateItemAmount(idx); }} />
                              </FormControl></FormItem>
                            )} />
                          </td>
                          <td className="px-2 py-2">
                            <FormField control={form.control} name={`items.${idx}.discount`} render={({ field: f }) => (
                              <FormItem><FormControl>
                                <Input inputMode="decimal" className="h-8 text-sm text-right border-0 bg-transparent focus:bg-background" placeholder="0" value={f.value || ""} onChange={(e) => { f.onChange(parseFloat(e.target.value) || 0); updateItemAmount(idx); }} />
                              </FormControl></FormItem>
                            )} />
                          </td>
                          <td className={cn("px-2 py-2 text-right text-sm font-medium", isFoc ? "text-amber-600" : "text-muted-foreground")}>{fmt(amount)}</td>
                          <td className="px-2 py-2 text-center">
                            <FormField control={form.control} name={`items.${idx}.isFoc`} render={({ field: f }) => (
                              <FormItem className="space-y-0"><FormControl>
                                <Checkbox checked={!!f.value} onCheckedChange={(v) => f.onChange(v === true)} title="Free of Charge — excluded from subtotal" />
                              </FormControl></FormItem>
                            )} />
                          </td>
                          <td className="px-2 py-2 text-center">
                            <FormField control={form.control} name={`items.${idx}.isStockItem`} render={({ field: f }) => (
                              <FormItem className="space-y-0"><FormControl>
                                <Checkbox checked={!!f.value} onCheckedChange={(v) => f.onChange(v === true)} title="Serialized stock item" />
                              </FormControl></FormItem>
                            )} />
                          </td>
                          <td className="px-2 py-2">
                            {fields.length > 1 && (
                              <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => remove(idx)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </td>
                        </tr>
                        </Fragment>
                      );
                    }); })()}
                    <tr className="group/ins-tail border-0 h-5">
                      <td colSpan={11} className="p-0 overflow-visible">
                        <div className="relative flex items-center justify-center h-5">
                          <div className="absolute inset-x-0 top-1/2 h-px bg-border/40 group-hover/ins-tail:bg-primary/40 transition-colors" />
                          <div className="absolute flex items-center gap-2 opacity-0 group-hover/ins-tail:opacity-100 transition-opacity">
                            <button type="button" onClick={() => append({ ...blankCnItem })} className="flex items-center gap-1 text-[10px] text-primary bg-background border border-primary/30 rounded px-2 leading-5 whitespace-nowrap shadow-sm">
                              <Plus className="h-2.5 w-2.5" /> + line item here
                            </button>
                            <button type="button" onClick={() => append({ ...blankCnItem, type: "section", sectionLabel: "" })} className="flex items-center gap-1 text-[10px] text-primary bg-background border border-primary/30 rounded px-2 leading-5 whitespace-nowrap shadow-sm">
                              <Layers className="h-2.5 w-2.5" /> + section here
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="border-t bg-muted/20 p-4 flex justify-end">
                <div className="w-72 space-y-2 text-sm">
                  <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{fmt(subtotal)}</span></div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-muted-foreground whitespace-nowrap">Discount</span>
                    <div className="flex items-center gap-1.5">
                      <div className="relative">
                        <Input
                          inputMode="decimal"
                          maxLength={3}
                          placeholder="0.00"
                          className="h-7 w-14 text-sm text-center pr-5"
                          value={discountPct || ""}
                          onChange={(e) => {
                            const raw = e.target.value.replace(/[^0-9.]/g, "");
                            const n = Math.min(parseFloat(raw) || 0, 100);
                            setDiscountPct(n);
                            form.setValue("discountAmount", parseFloat((subtotal * n / 100).toFixed(2)));
                          }}
                        />
                        <span className="absolute right-1.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">%</span>
                      </div>
                      <FormField control={form.control} name="discountAmount" render={({ field }) => (
                        <FormItem className="m-0 p-0"><FormControl>
                          <Input inputMode="decimal" className="h-7 w-24 text-sm text-right" placeholder=""
                            value={field.value || ""}
                            onChange={(e) => { setDiscountPct(0); field.onChange(parseFloat(e.target.value) || 0); }}
                          />
                        </FormControl></FormItem>
                      )} />
                    </div>
                  </div>
                  {docDiscount > 0 && <div className="flex justify-between text-xs text-muted-foreground"><span>Net Amount</span><span>{fmt(taxableAmount)}</span></div>}
                  <div className="flex justify-between"><span className="text-muted-foreground">GST ({Number(watchTax) || 0}%)</span><span>{fmt(tax)}</span></div>
                  <div className="flex justify-between font-semibold text-base border-t pt-2"><span>Total</span><span>{fmt(total)}</span></div>
                </div>
              </div>
            </CardContent>
          </Card>
          )}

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
                      <AlertDialogTitle>Delete Credit Note?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This will permanently delete {doc?.cnNumber || "this credit note"}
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
              <Button type="button" variant="outline" onClick={() => setLocation(`/credit-notes/${id}`)}>Cancel</Button>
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

      <ImportItemsDialog
 open={importExcelOpen}
 onClose={() => setImportExcelOpen(false)}
 onImport={(imported, replaceItems) => {
          const newItems = imported.map(it => ({
            ...blankCnItem,
            partNumber: it.partNumber,
            description: it.description,
            qty: it.qty,
            uom: (it as any).uom || "",
            unitPrice: it.unitPrice,
            amount: calcAmount(it.qty, it.unitPrice, 0),
          }));
          if (replaceItems) { replace(newItems); } else { for (const item of newItems) append(item); }
        }}
      />

      <ImportFromPODialog
        open={importPOOpen}
        onOpenChange={setImportPOOpen}
        mode="invoice"
        onImport={(imported) => handleImportFromPO(imported as InvoiceImportItem[])}
      />

      <StockItemPickerDialog
 open={stockPickerIndex !== null}
 onOpenChange={(open) => { if (!open) setStockPickerIndex(null); }}
 mode="receive"
   onSelect={({ item, qty, warehouseId }: StockItemSelection) => {
     if (stockPickerIndex === null) return;
     form.setValue(`items.${stockPickerIndex}.partNumber`, item.code);
     form.setValue(`items.${stockPickerIndex}.description`, item.name);
     form.setValue(`items.${stockPickerIndex}.unitPrice`, Number(item.unitPrice) || 0);
     form.setValue(`items.${stockPickerIndex}.stockItemId`, item.id);
     form.setValue(`items.${stockPickerIndex}.isStockItem`, true);
     if (warehouseId) form.setValue(`items.${stockPickerIndex}.warehouseId`, warehouseId);
     if (qty && qty > 0) form.setValue(`items.${stockPickerIndex}.qty`, qty);
     updateItemAmount(stockPickerIndex);
     setStockPickerIndex(null);
   }}
      />
      {showPreview && (savedDoc || doc) && (
        <PdfPreviewModal
 open={showPreview}
 onOpenChange={(open) => { if (!open) { setShowPreview(false); setLocation(`/credit-notes`); } }}
 title={`Credit Note ${(savedDoc ?? doc).cnNumber}`}
 generatePdf={(opts) => generateCreditNote_PDF(savedDoc ?? doc, selectedCompany, opts)}
 pdfFilename={`${(savedDoc ?? doc).cnNumber}.pdf`}
 defaultEmailTo={(savedDoc ?? doc as any).contactEmail || ""}
 defaultEmailSubject={`Credit Note ${(savedDoc ?? doc).cnNumber}`}
 defaultEmailBody={`Dear ${(savedDoc ?? doc as any).contactPerson || "Sir/Madam"},\n\nPlease find attached Credit Note ${(savedDoc ?? doc).cnNumber}.\n\nThank you.`}
 docInfo={{
            docType: "Credit Note",
            docNumber: (savedDoc ?? doc).cnNumber,
            customerName: (savedDoc ?? doc as any).customerName || (savedDoc ?? doc as any).contactPerson || "",
            companyName: (selectedCompany as any)?.name || "RSV Infotech",
            items: (((savedDoc ?? doc).items as any[]) || []).filter((i: any) => i.type !== "section"),
            currency: (savedDoc ?? doc as any).currency || "SGD",
            totalAmount: Number((savedDoc ?? doc as any).totalAmount) || 0,
          }}
 onEdit={() => setShowPreview(false)}
          askMarkSentOnClose
          markSentUrl={`/api/credit-notes/${(savedDoc ?? doc).id}/mark-sent`}
          onEmailSent={async (recipients) => {
            await fetch(`/api/credit-notes/${(savedDoc ?? doc).id}/mark-sent`, {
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
