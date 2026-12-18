import { vendorQuotationDetails } from "@/lib/vendor-quotation-hours";
import { FormAmountInput, FormQtyInput } from "@/components/form-qty-input";
import { useDocNav } from "@/lib/doc-nav";
import { emptyManpowerDetails, manpowerDetailsSchema, ManpowerCustomerExtraFields, ManpowerLineItemsTable, ManpowerServiceDateFields, quotationLineAmount, ManpowerCustomerBillingRatesCard, ManpowerRequirementsCard, blankManpowerLine } from "@/components/manpower-quotation-fields";
import { useState, useEffect, useRef, Fragment } from "react";
import { useForm, useFieldArray, type FieldErrors, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useParams } from "wouter";
import { ContactAutocomplete } from "@/components/contact-autocomplete";
import { useGetPurchaseQuotation, useUpdatePurchaseQuotation, getGetPurchaseQuotationQueryKey, useGetSettings, getGetSettingsQueryKey } from "@workspace/api-client-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { invalidateDocumentList } from "@/lib/invalidate-document-lists";
import { Button } from "@/components/ui/button";
import { FormStickyActions } from "@/components/form-sticky-actions";
import { useVoucherAttachment } from "@/components/voucher-document-upload";
import { Checkbox } from "@/components/ui/checkbox";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { ItemImageField } from "@/components/item-image-field";
import { ImportItemsDialog } from "@/components/import-items-dialog";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useAiAgentFormFill } from "@/hooks/useAiAgentFormFill";
import { useAiAgentFormActions } from "@/hooks/useAiAgentFormActions";
import { Trash2, Save, ArrowLeft, Eye, Lock, Plus, Layers, AlignLeft, AlignCenter, Upload, Copy, Package, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { PaymentTermsSelect } from "@/components/payment-terms-select";
import { IssueDateField } from "@/components/issue-date-field";
import { DeliveryDateField } from "@/components/delivery-date-field";
import { SyncBridgeDatePicker } from "@/components/ui/sync-bridge-date-picker";
import { PdfPreviewModal } from "@/components/pdf-preview-modal";
import { DirectoryPickerButton } from "@/components/directory-picker-button";
import { CurrencyFieldCard } from "@/components/currency-field-card";
import { CurrencyMismatchDialog } from "@/components/currency-mismatch-dialog";
import { generatePurchaseQuotation_PDF } from "@/lib/pdf";
import { useAuth } from "@/contexts/auth-context";
import { StockItemPickerDialog, type StockItemSelection } from "@/components/stock-item-picker-dialog";
import { normalizeCurrency, formatCurrency as formatCurrencySafe } from "@/lib/currencies";
import { isGeneralParty, isManpowerParty } from "@/lib/party-usage";

const itemSchema = z.object({
  type: z.enum(["item", "section"]).default("item"),
  sectionLabel: z.string().default(""),
  sectionAlign: z.enum(["left", "center"]).default("left"),
  partNumber: z.string(),
  description: z.string(),
  qty: z.coerce.number().min(0).default(1),
  uom: z.string().default(""),
  hours: z.string().optional().default(""),
  unitPrice: z.coerce.number().min(0),
  discount: z.coerce.number().min(0).max(100).default(0),
  isFoc: z.boolean().default(false),
  itemImage: z.string().default(""),
});

const schema = z.object({
  vendorName: z.string().min(1, "Required"),
  vendorAddress: z.string().optional(),
  vendorContact: z.string().optional(),
  vendorContactEmail: z.string().email("Invalid email").optional().or(z.literal("")),
  deliveryAddress: z.string().optional(),
  supplierQuoteRef: z.string().optional(),
  customerId: z.number().nullable().optional(),
  issueDate: z.string().optional(),
  validUntil: z.string().optional(),
  deliveryDate: z.string().optional(),
  paymentTerms: z.string().optional(),
  notes: z.string().optional(),
  currency: z.string().default("SGD"),
  status: z.enum(["draft", "confirmed", "cancelled", "sent", "converted_to_po"]),
  tax: z.coerce.number().min(0).max(100).default(9),
  discountAmount: z.coerce.number().min(0).default(0),
  isPrivate: z.boolean().default(false),
  manpowerDetails: manpowerDetailsSchema.optional(),
  items: z.array(itemSchema).default([]),
});

export default function PurchaseQuotationEdit() {
  const params = useParams();
  const id = Number(params.id);
  const { location, setLocation } = useDocNav();
  const isManpower = location.split("?")[0].startsWith("/manpower/");
  const { toast } = useToast();
  const { selectedCompany } = useAuth();
  const queryClient = useQueryClient();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [stockPickerIndex, setStockPickerIndex] = useState<number | null>(null);
  const [isOverseas, setIsOverseas] = useState(false);
  const initialized = useRef(false);
  const [hydratedId, setHydratedId] = useState<number | null>(null);
  const [directoryCurrency, setDirectoryCurrency] = useState<string>("");
  const [directoryCurrencyName, setDirectoryCurrencyName] = useState<string>("");
  const [pendingConfirmValues, setPendingConfirmValues] = useState<z.infer<typeof schema> | null>(null);
  const [currencyDialogOpen, setCurrencyDialogOpen] = useState(false);

  const { data: doc } = useGetPurchaseQuotation(id, {
    query: { queryKey: getGetPurchaseQuotationQueryKey(id), enabled: !!id },
  });

  const { data: docSettings } = useGetSettings({
    query: { queryKey: getGetSettingsQueryKey() },
  });
  const { data: customers = [] } = useQuery<any[]>({
    queryKey: ["customers-for-pq"],
    queryFn: async () => {
      const res = await fetch("/api/customers", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load customers");
      return res.json();
    },
  });
  const attachment = useVoucherAttachment({
    storedPath: (doc as any)?.attachmentPath,
    storedName: (doc as any)?.attachmentName,
    viewHref: id ? `/api/purchase-quotations/${id}/attachment` : undefined,
  });

  const form = useForm<z.input<typeof schema>, unknown, z.output<typeof schema>>({
    resolver: zodResolver(schema) as Resolver<z.input<typeof schema>, unknown, z.output<typeof schema>>,
    defaultValues: {
      vendorName: "", vendorAddress: "", vendorContact: "", vendorContactEmail: "",
      deliveryAddress: "", supplierQuoteRef: "", customerId: null,
      issueDate: "", validUntil: "", deliveryDate: "", paymentTerms: "", notes: "",
      currency: "SGD", status: "draft", tax: 9,
      discountAmount: 0,
      isPrivate: false,
      manpowerDetails: { ...emptyManpowerDetails, source: "supplier" },
      items: [{ type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, uom: "", unitPrice: 0, discount: 0, isFoc: false, itemImage: "" }],
    },
  });
  useAiAgentFormFill(form);

  // Re-hydrate when opening a different quotation (or when cached doc id mismatches route).
  useEffect(() => {
    initialized.current = false;
    setHydratedId(null);
  }, [id]);

  useEffect(() => {
    if (!doc) return;
    // Avoid hydrating with a stale cached document for a previous id.
    if (Number((doc as any).id) !== Number(id)) return;
    const d = doc as any;
    const toDateStr = (v: unknown) => {
      if (v == null || v === "") return "";
      const s = String(v);
      const m = s.match(/^(\d{4}-\d{2}-\d{2})/);
      return m ? m[1] : s;
    };
    const normalizeDeliveryDate = (raw: unknown) => {
      if (raw == null || raw === "") return "";
      const s = String(raw);
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return toDateStr(s);
      return s;
    };
    const customerIdRaw = d.customerId ?? d.customer_id;
    const nextCustomerId =
      customerIdRaw != null && customerIdRaw !== "" && !Number.isNaN(Number(customerIdRaw))
        ? Number(customerIdRaw)
        : null;
    const nextDeliveryDate = normalizeDeliveryDate(d.deliveryDate ?? d.delivery_date ?? "");

    // After first hydrate, only backfill Customer / Delivery Date if they stayed blank
    // (e.g. customers list raced, or a partial cached doc hydrated first).
    if (initialized.current) {
      if (form.getValues("customerId") == null && nextCustomerId != null) {
        form.setValue("customerId", nextCustomerId, { shouldDirty: false });
      }
      if (!String(form.getValues("deliveryDate") || "").trim() && nextDeliveryDate) {
        form.setValue("deliveryDate", nextDeliveryDate, { shouldDirty: false });
      }
      return;
    }

    const items = (doc.items as any[]) || [];
    // Use post-discount taxable amount as the denominator so the derived
    // rate doesn't degrade each time the form is saved (cascade bug).
    const qtTaxBase = Math.max(
      Number(doc.subtotal) - Number(d.discountAmount || 0), 0
    );
    const derivedTaxPct = qtTaxBase > 0
      ? Math.round((Number(doc.tax) / qtTaxBase) * 1000) / 10
      : (Number(doc.subtotal) > 0
        ? Math.round((Number(doc.tax) / Number(doc.subtotal)) * 1000) / 10
        : 9);
    form.reset({
      vendorName: doc.vendorName || "",
      vendorAddress: doc.vendorAddress || d.vendor_address || "",
      vendorContact: doc.vendorContact || d.vendor_contact || "",
      vendorContactEmail: d.vendorContactEmail || d.vendor_contact_email || "",
      deliveryAddress: d.deliveryAddress || d.delivery_address || "",
      supplierQuoteRef: d.supplierQuoteRef || d.supplier_quote_ref || "",
      customerId: nextCustomerId,
      issueDate: toDateStr(d.issueDate || d.issue_date),
      validUntil: toDateStr(d.validUntil || d.valid_until),
      deliveryDate: nextDeliveryDate,
      paymentTerms: doc.paymentTerms || d.payment_terms || "",
      notes: doc.notes || "",
      currency: doc.currency || "SGD",
      status: (doc.status as any) || "draft",
      manpowerDetails: { ...emptyManpowerDetails, ...vendorQuotationDetails(d.manpowerDetails, items), source: "supplier" },
      tax: derivedTaxPct,
      discountAmount: Number(d.discountAmount ?? d.discount_amount) || 0,
      isPrivate: d.isPrivate ?? d.is_private ?? false,
      items: items.length > 0 ? items.map((i: any) => (
        i.type === "section"
          ? { type: "section" as const, sectionLabel: i.sectionLabel || "", sectionAlign: i.sectionAlign || "left", partNumber: "", description: "", qty: 1, uom: "", unitPrice: 0, discount: 0, isFoc: false, itemImage: "" }
          : { type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: i.partNumber || "", description: i.description || "", qty: Number(i.qty) || 1, hours: String(i.hours ?? ""), uom: i.uom || "", unitPrice: Number(i.unitPrice) || 0, discount: Number(i.discount) || 0, isFoc: !!(i as any).isFoc, itemImage: (i as any).itemImage || "" }
      )) : [{ type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, uom: "", unitPrice: 0, discount: 0, isFoc: false, itemImage: "" }],
    });
    // Derive discount percentage from saved flat amount so the % input is
    // restored when the user comes back to edit a purchaseQuotation with a discount.
    const docDiscAmt = Number(d.discountAmount ?? d.discount_amount) || 0;
    if (docDiscAmt > 0) {
      const subtot = items
        .filter((i: any) => i.type !== "section")
        .reduce((s: number, i: any) => s + quotationLineAmount(i), 0);
      if (subtot > 0) setDiscountPct(parseFloat((docDiscAmt / subtot * 100).toFixed(2)));
    } else {
      setDiscountPct(0);
    }
    initialized.current = true;
    setHydratedId(Number(d.id));
  }, [doc, form, id]);

  const { fields, append, remove, insert, update } = useFieldArray({ control: form.control, name: "items" });
  const updateMutation = useUpdatePurchaseQuotation();
  const items = form.watch("items") ?? [];
  const taxPercent = isOverseas ? 0 : Number(form.watch("tax") ?? 0);

  useEffect(() => {
    if (isOverseas) form.setValue("tax", 0);
  }, [isOverseas]);

  const appendLock = useRef(false);
  useEffect(() => {
    if (!initialized.current) return;
    const sub = form.watch((values, { name }) => {
      if (!name?.startsWith("items.")) return;
      const match = name.match(/^items\.(\d+)\./);
      if (!match) return;
      const idx = parseInt(match[1], 10);
      const allItems = values.items ?? [];
      if (idx !== allItems.length - 1) return;
      const last = allItems[idx];
      if (!last) return;
      if ((last as any).type === "section") return;
      const isEmpty =
        (!last.partNumber || String(last.partNumber).trim() === "") &&
        (!last.description || String(last.description).trim() === "") &&
        (Number(last.unitPrice) === 0) && (Number(last.qty) <= 1);
      if (!isEmpty && !appendLock.current) {
        appendLock.current = true;
        const focused = document.activeElement as HTMLElement | null;
        append({ type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, uom: "", unitPrice: 0, discount: 0, isFoc: false, itemImage: "" });
        requestAnimationFrame(() => { focused?.focus(); appendLock.current = false; });
      }
    });
    return () => sub.unsubscribe();
  }, [form, append]);

  const rawCurrency = form.watch("currency") || "SGD";
  const currency = normalizeCurrency(rawCurrency);

  const subtotal = items.reduce((s, i) => ((i as any).type === "section" || (i as any).isFoc) ? s : s + quotationLineAmount(i), 0);
  const discountAmt = form.watch("discountAmount") || 0;
  const taxableAmount = subtotal - discountAmt;
  const [discountPct, setDiscountPct] = useState(0);
  useEffect(() => {
    if (discountPct > 0) form.setValue("discountAmount", parseFloat((subtotal * discountPct / 100).toFixed(2)));
  }, [subtotal]);
  const taxAmount = taxableAmount * (taxPercent / 100);
  const totalAmount = taxableAmount + taxAmount;
  const fmt = (v: number) => formatCurrencySafe(v, currency);

  async function onSubmit(values: z.infer<typeof schema>, openPreview = false) {
    if (openPreview && directoryCurrency && values.currency !== directoryCurrency) {
      setPendingConfirmValues(values);
      setCurrencyDialogOpen(true);
      return;
    }
    await doSubmit(values, openPreview);
  }

  async function doSubmit(values: z.infer<typeof schema>, openPreview = false) {
    setIsSubmitting(true);
    const filledItems = values.items.filter(i => {
      if ((i as any).type === "section") return ((i as any).sectionLabel || "").trim() !== "";
      return i.partNumber.trim() !== "" || i.description.trim() !== "" || (isManpower && Number(i.unitPrice) > 0);
    });
    const realItems = filledItems.filter((i: any) => i.type !== "section");
        if (realItems.length === 0 && !isManpower) {
      toast({ title: "Error", description: "At least one line item required.", variant: "destructive" });
      setIsSubmitting(false);
      return;
    }
    if (isManpower && realItems.length === 0) {
      const md = values.manpowerDetails || {};
      const designation = String(md.designation || md.workerNames || md.employeeNames || "Manpower").trim() || "Manpower";
      const rate = Number(md.customerRate || md.supplierRate || md.customerBillingRates?.[0]?.rate || 0) || 0;
      const workers = Number(md.workers) > 0 ? Number(md.workers) : 1;
      const seedLine = blankManpowerLine({
        designation,
        workers: String(workers),
        hours: String(md.hours || ""),
        billingType: md.billingType || "Hourly",
        customerRate: String(md.customerRate || rate || ""),
        supplierRate: String(md.supplierRate || ""),
      });
      values.items = [seedLine];
      filledItems.length = 0;
      filledItems.push(seedLine);
    }
    const itemsWithAmount = filledItems.map(i => {
      if ((i as any).type === "section") return { type: "section", sectionLabel: (i as any).sectionLabel || "", sectionAlign: (i as any).sectionAlign || "left" };
      const disc = Number(i.discount) || 0;
      return { ...i, discount: disc, isFoc: !!(i as any).isFoc, amount: quotationLineAmount({ ...i, discount: disc }).toFixed(2) };
    });
    const isCancelled = values.status === "cancelled";
    const today = new Date().toISOString().split("T")[0];
    const validUntil = values.validUntil || "";
    const reactivateFromExpiry = isCancelled && validUntil && validUntil >= today;
    // Keep emailed / converted status — do not force back to draft (blocks save after email)
    const newStatus = reactivateFromExpiry
      ? "confirmed"
      : isCancelled
        ? "cancelled"
        : openPreview
          ? (values.status === "sent" || values.status === "converted_to_po" ? values.status : "confirmed")
          : values.status;
    const payload: any = { ...values, status: newStatus, discountAmount: values.discountAmount, items: itemsWithAmount, ...attachment.payload };
    payload.manpowerDetails = isManpower ? (payload.manpowerDetails && typeof payload.manpowerDetails === "object" ? payload.manpowerDetails : {}) : null;
      if (isManpower && payload.manpowerDetails && typeof payload.manpowerDetails === "object") {
        payload.manpowerDetails.source = payload.manpowerDetails.source || "supplier";
      }
    updateMutation.mutate({ id, data: payload }, {
      onSuccess: async (saved: any) => {
        if (saved?.status) form.setValue("status", saved.status as any);
        await queryClient.refetchQueries({ queryKey: getGetPurchaseQuotationQueryKey(id) });
        await invalidateDocumentList(queryClient, "purchase-quotations");
        setIsSubmitting(false);
        if (openPreview) { setPreviewOpen(true); }
        else {
          toast({
            title: reactivateFromExpiry ? "Quotation reactivated" : "Changes saved.",
            description: reactivateFromExpiry
              ? "Validity date extended — status is Confirmed again."
              : undefined,
          });
        }
      },
      onError: (err: any) => {
        toast({ title: "Error", description: err?.message || "Update failed.", variant: "destructive" });
        setIsSubmitting(false);
      },
    });
  }

  function firstErrorMessage(errors: FieldErrors): string | undefined {
    for (const value of Object.values(errors)) {
      if (!value) continue;
      if ("message" in value && value.message) return String(value.message);
      const nested = firstErrorMessage(value as FieldErrors);
      if (nested) return nested;
    }
    return undefined;
  }

  function onFormInvalid(errors: FieldErrors<z.infer<typeof schema>>) {
    toast({
      title: "Cannot save",
      description: firstErrorMessage(errors) || "Please fill in all required fields.",
      variant: "destructive",
    });
  }

  useAiAgentFormActions({
    onSave: () => { void form.handleSubmit((v) => doSubmit(v, false), onFormInvalid)(); },
    onPreview: () => { void form.handleSubmit((v) => onSubmit(v, true), onFormInvalid)(); },
    onDownload: () => { void form.handleSubmit((v) => onSubmit(v, true), onFormInvalid)(); },
  });

  if (!doc || hydratedId !== Number((doc as any).id)) return <div className="flex items-center justify-center h-64"><div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full" /></div>;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => setLocation(`/purchase-quotations/${id}`)}><ArrowLeft className="h-4 w-4" /></Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#2563EB]">{isManpower ? "Edit Vendor Quotation" : "Edit Purchase Quotation"}</h1>
            <p className="text-muted-foreground mt-1">{doc.pqNumber}</p>
          </div>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit((v) => onSubmit(v))} className="space-y-8">
          <CurrencyFieldCard
            value={currency}
            onChange={(val) => form.setValue("currency", val)}
          />

          <div className="space-y-6">
            <Card className="rounded-xl border border-[#E8EEF5] shadow-sm">
              <CardHeader className="pb-4">
                <CardTitle className="text-lg">Vendor Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <FormField control={form.control} name="vendorName" render={({ field }) => (
                  <FormItem>
                      <div className="flex min-h-7 items-center justify-between gap-2">
                        <FormLabel className="text-[17px] font-semibold text-[#334155]">Vendor Name <span className="text-destructive">*</span></FormLabel>
                        <DirectoryPickerButton
                          className="h-7 px-2.5 text-xs"
                          type="vendor"
                          onSelect={
                            (c) => {
                              form.setValue("vendorName", c.name);
                              form.setValue("vendorAddress", c.fullAddress);
                              form.setValue("vendorContact", c.contactPerson);
                              form.setValue("vendorContactEmail", c.contactEmail);
                              if (c.effectiveGstRate !== undefined) { form.setValue("tax", c.effectiveGstRate); setIsOverseas(!!c.isOverseas); }
                              if (c.currency) {
                              form.setValue("currency", c.currency);
                              setDirectoryCurrency(c.currency);
                              setDirectoryCurrencyName(c.name);
                            }
                              // Use customer-specific T&C if set; otherwise fall back to settings default
                              if (c.quotationTerms) {
                              form.setValue("notes", c.quotationTerms);
                            } else {
                              form.setValue("notes", (docSettings as any)?.quotationTerms ?? "");
                            }
                            }
                          }
                        />
                      </div>
                    <FormControl>
                            <ContactAutocomplete
                              type="vendor"
                              value={field.value}
                              onChange={field.onChange}
                              onSelect={
                                (c) => {
                                  form.setValue("vendorName", c.name);
                                  if (c.address) form.setValue("vendorAddress", c.address);
                                  if (c.contact) form.setValue("vendorContact", c.contact);
                                  if (c.email) form.setValue("vendorContactEmail", c.email);
                                  if (c.deliveryAddress) form.setValue("deliveryAddress", c.deliveryAddress);
                                }
                              }
                              className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25"
                            />
                          </FormControl>
                      <FormMessage />
                    </FormItem>
                )} />
                <FormField control={form.control} name="vendorContact" render={({ field }) => (
                  <FormItem>
                      <FormLabel className="text-[17px] font-semibold text-[#334155] flex min-h-7 items-center">Contact Person</FormLabel>
                    <FormControl><Input {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="vendorContactEmail" render={({ field }) => (
                  <FormItem>
                      <FormLabel className="text-[17px] font-semibold text-[#334155] flex min-h-7 items-center">Contact Email</FormLabel>
                    <FormControl><Input type="email" {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" /></FormControl><FormMessage /></FormItem>
                )} />
                </div>
                {isManpower ? <ManpowerCustomerExtraFields control={form.control} addressName="vendorAddress" /> : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormField control={form.control} name="vendorAddress" render={({ field }) => (
                  <FormItem><FormLabel className="text-[17px] font-semibold text-[#334155]">Address</FormLabel>
                    <FormControl><Textarea className="resize-none rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" rows={3} {...field} /></FormControl></FormItem>
                )} />
                </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-4"><CardTitle className="text-lg">{isManpower ? "Vendor Quotation Details" : "Purchase Quotation Details"}</CardTitle></CardHeader>
              <CardContent className="space-y-4">
                {isManpower ? (
                <>
                <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                  <FormField control={form.control} name="issueDate" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormControl>
                        <IssueDateField value={field.value || ""} onChange={field.onChange} label={isManpower ? "Vendor Quotation Date" : "Purchase Quotation Date"} hideHints />
                      </FormControl><FormMessage />
                    </FormItem>
                  )} />
                  <ManpowerServiceDateFields control={form.control} />
                  <FormField control={form.control} name="paymentTerms" render={({ field }) => (
                    <FormItem className="min-w-0"><FormLabel className="text-[17px] font-semibold text-[#334155]">Payment Terms</FormLabel>
                      <FormControl><PaymentTermsSelect value={field.value} onChange={field.onChange} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="isPrivate" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Private Document</FormLabel>
                      <div className="flex h-11 items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3">
                        <Lock className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                        <p className="flex-1 text-xs text-[#94A3B8]">Only you &amp; admins</p>
                        <FormControl><Switch checked={field.value} onCheckedChange={field.onChange} /></FormControl>
                      </div>
                    </FormItem>
                  )} />
                </div>
                <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
                  <FormField control={form.control} name="status" render={({ field }) => (
                    <FormItem className="min-w-0"><FormLabel className="text-[17px] font-semibold text-[#334155]">Status</FormLabel>
                      <select value={field.value} onChange={e => field.onChange(e.target.value)} className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring">
                        <option value="draft">Draft</option>
                        <option value="confirmed">Confirmed</option>
                        <option value="sent">Sent</option>
                        <option value="cancelled">Cancelled</option>
                        {field.value === "converted_to_po" && <option value="converted_to_po">Converted to PO</option>}
                      </select></FormItem>
                  )} />
                </div>
                </>
                ) : (
                <>
                <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <FormField control={form.control} name="issueDate" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormControl>
                        <IssueDateField value={field.value || ""} onChange={field.onChange} label={isManpower ? "Vendor Quotation Date" : "Purchase Quotation Date"} hideHints />
                      </FormControl><FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="customerId" render={({ field }) => {
                    const selectedId = field.value != null ? String(field.value) : "";
                    const partyOk = isManpower ? isManpowerParty : isGeneralParty;
                    const options = customers.filter(
                      (c: any) => partyOk(c) || String(c.id) === selectedId,
                    );
                    // Keep selected customer visible even if not in filtered list yet.
                    if (selectedId && !options.some((c: any) => String(c.id) === selectedId)) {
                      const orphan = customers.find((c: any) => String(c.id) === selectedId);
                      if (orphan) options.unshift(orphan);
                      else options.unshift({ id: Number(selectedId), name: `Customer #${selectedId}` });
                    }
                    return (
                    <FormItem className="min-w-0">
                      <FormLabel className="flex items-center gap-1.5 text-[17px] font-semibold text-[#334155]">
                        <Users className="h-3.5 w-3.5 text-muted-foreground" />
                        Customer (for Reference)
                      </FormLabel>
                      <Select
                        key={`pq-customer-${selectedId || "none"}-${options.length}`}
                        value={selectedId || undefined}
                        onValueChange={(v) => field.onChange(v === "" ? null : Number(v))}
                      >
                        <FormControl>
                          <SelectTrigger className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none focus:ring-[#3B82F6]/25">
                            <SelectValue placeholder="Select a customer…" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {options.map((c: any) => (
                            <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                    );
                  }} />
                  <FormField control={form.control} name="supplierQuoteRef" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Supplier Quote Ref No</FormLabel>
                      <FormControl>
                        <Input {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="deliveryAddress" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Delivery Address</FormLabel>
                      <FormControl>
                        <Input
                          className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25"
                          value={String(field.value || "").replace(/\s*\n+\s*/g, ", ")}
                          onChange={(e) => field.onChange(e.target.value)}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                </div>
                <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <FormField control={form.control} name="validUntil" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Quotation Validity Date</FormLabel>
                      <FormControl>
                        <SyncBridgeDatePicker value={field.value || ""} onChange={field.onChange} placeholder="DD/MM/YYYY" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="deliveryDate" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Delivery Date</FormLabel>
                      <FormControl>
                        <DeliveryDateField value={field.value || ""} onChange={field.onChange} allowCustomText={false} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="paymentTerms" render={({ field }) => (
                    <FormItem className="min-w-0"><FormLabel className="text-[17px] font-semibold text-[#334155]">Payment Terms</FormLabel>
                      <FormControl><PaymentTermsSelect value={field.value} onChange={field.onChange} /></FormControl><FormMessage /></FormItem>
                  )} />
                  <FormField control={form.control} name="isPrivate" render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Private Document</FormLabel>
                      <div className="flex h-11 items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3">
                        <Lock className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                        <p className="flex-1 text-xs text-[#94A3B8]">Only you &amp; admins</p>
                        <FormControl><Switch checked={field.value} onCheckedChange={field.onChange} /></FormControl>
                      </div>
                    </FormItem>
                  )} />
                </div>
                <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <FormField control={form.control} name="status" render={({ field }) => (
                    <FormItem className="min-w-0"><FormLabel className="text-[17px] font-semibold text-[#334155]">Status</FormLabel>
                      <select value={field.value} onChange={e => field.onChange(e.target.value)} className="flex h-11 w-full rounded-xl border border-[#E2E8F0] bg-white px-3 text-sm shadow-none focus:outline-none focus:ring-1 focus:ring-[#3B82F6]/25">
                        <option value="draft">Draft</option>
                        <option value="confirmed">Confirmed</option>
                        <option value="sent">Sent</option>
                        <option value="cancelled">Cancelled</option>
                        {field.value === "converted_to_po" && <option value="converted_to_po">Converted to PO</option>}
                      </select></FormItem>
                  )} />
                </div>
                </>
                )}
              </CardContent>
            </Card>
            
            {isManpower && (
              <ManpowerRequirementsCard
                control={form.control}
                supplierOnly
                onAddLine={(line) => {
                  const current = form.getValues("items") || [];
                  const onlyBlank = current.length === 1
                    && (current[0] as any)?.type !== "section"
                    && !String(current[0]?.description || "").trim()
                    && !String(current[0]?.partNumber || "").trim();
                  if (onlyBlank) update(0, { ...current[0], ...line });
                  else append(line);
                }}
              />
            )}
            {isManpower && (
              <>
                <ManpowerCustomerBillingRatesCard
                  control={form.control}
                  title="Supplier Billing Rates"
                  overseas={{
                    checked: isOverseas,
                    taxPercent,
                    onCheckedChange: (v) => {
                      setIsOverseas(v);
                      form.setValue("tax", v ? 0 : (docSettings?.gstRate ?? 0));
                    },
                  }}
                />
                <Card className="overflow-hidden">
                  <CardContent className="p-0">
                    <div className="bg-muted/20 p-4 flex justify-end">
                      {(() => {
                        const mpSubtotal =
                          ((form.watch("manpowerDetails.customerBillingRates") as any[]) || []).reduce(
                            (sum, r) => sum
                              + (Number(r?.workers) || 0)
                              * (r?.hours === "" || r?.hours == null ? 1 : Number(r.hours) || 0)
                              * (Number(r?.rate) || 0),
                            0,
                          ) || subtotal;
                        const mpGst = mpSubtotal * (taxPercent / 100);
                        const mpTotal = mpSubtotal + mpGst;
                        return (
                          <div className="w-72 space-y-2 text-sm">
                            <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{fmt(mpSubtotal)}</span></div>
                            <div className="flex justify-between"><span className="text-muted-foreground">GST ({taxPercent}%)</span><span>{fmt(mpGst)}</span></div>
                            <div className="flex justify-between font-semibold text-base border-t pt-2"><span>Total</span><span>{fmt(mpTotal)}</span></div>
                          </div>
                        );
                      })()}
                    </div>
                  </CardContent>
                </Card>
              </>
            )}
          </div>

          {!isManpower && (
          <Card className="overflow-hidden">
            <CardHeader className="pb-4 bg-muted/20 border-b">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <CardTitle className="text-lg">Line Items</CardTitle>
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs h-7" onClick={() => append({ type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, uom: isManpower ? "Hourly" : "", unitPrice: 0, discount: 0, isFoc: false, itemImage: "" })}>
                    <Plus className="h-3 w-3" /> {isManpower ? "Add Row" : "Add Item"}
                  </Button>
                  {!isManpower && (
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs h-7" onClick={() => append({ type: "section" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, uom: "", unitPrice: 0, discount: 0, isFoc: false, itemImage: "" })}>
                    <Layers className="h-3 w-3" /> Add Section
                  </Button>
                  )}
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs h-7 text-primary border-primary/40 hover:bg-primary/5" onClick={() => setImportOpen(true)}>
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
                        form.setValue("tax", v ? 0 : (docSettings?.gstRate ?? 0));
                      }}
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm text-muted-foreground">GST:</span>
                    <span className="text-sm font-medium">{taxPercent}%</span>
                  </div>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-0">
              {isManpower ? <ManpowerLineItemsTable control={form.control} fields={fields} remove={remove} currency={currency} formatAmount={fmt} /> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/30 text-xs text-muted-foreground uppercase border-b">
                    <tr>
                      <th className="px-4 py-3 text-left w-8">#</th>
                      <th className="px-4 py-3 text-left w-36">Item / Part Number</th>
                      <th className="px-4 py-3 text-left">Description</th>
                      <th className="px-4 py-3 text-right w-20">Qty</th>
                      <th className="px-4 py-3 text-center w-28">UOM</th>
                      <th className="px-4 py-3 text-right w-28">Unit Price</th>
                      <th className="px-4 py-3 text-right w-24">Disc %</th>
                      <th className="px-4 py-3 text-right w-28">Amount</th>
                      <th className="px-4 py-3 text-center w-12">FOC</th>
                      <th className="px-4 py-3 w-10"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => { let _n = 0; return [...fields.map((field, index) => {
                      const itemType = form.watch(`items.${index}.type`);
                      const _itemNo = itemType !== "section" ? ++_n : null;
                      const blankItem = { type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, uom: "", unitPrice: 0, discount: 0, isFoc: false, itemImage: "" };
                      const blankSection = { type: "section" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, uom: "", unitPrice: 0, discount: 0, isFoc: false, itemImage: "" };
                      const insertBar = (
                        <tr className="group/ins border-0 h-5">
                          <td colSpan={10} className="p-0 overflow-visible">
                            <div className="relative flex items-center justify-center h-5">
                              <div className="absolute inset-x-0 top-1/2 h-px bg-border/40 group-hover/ins:bg-primary/40 transition-colors" />
                              <div className="absolute flex items-center gap-2 opacity-0 group-hover/ins:opacity-100 transition-opacity">
                                <button type="button" onClick={() => insert(index, blankItem)} className="flex items-center gap-1 text-[10px] text-primary bg-background border border-primary/30 rounded px-2 leading-5 whitespace-nowrap shadow-sm">
                                  <Plus className="h-2.5 w-2.5" /> + line item here
                                </button>
                                <button type="button" onClick={() => insert(index, blankSection)} className="flex items-center gap-1 text-[10px] text-primary bg-background border border-primary/30 rounded px-2 leading-5 whitespace-nowrap shadow-sm">
                                  <Layers className="h-2.5 w-2.5" /> + section here
                                </button>
                              </div>
                            </div>
                          </td>
                        </tr>
                      );
                      if (itemType === "section") {
                        return (
                          <Fragment key={field.id}>
                            {insertBar}
                            <tr className="border-b bg-muted/40">
                              <td colSpan={10} className="px-4 py-2">
                                <div className="flex items-start gap-2">
                                  <Layers className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-2" />
                                  <div className="flex-1 min-w-0">
                                    <FormField control={form.control} name={`items.${index}.sectionLabel`} render={({ field: f }) => (
                                      <FormItem><FormControl>
                                        <RichTextEditor value={f.value ?? ""} onChange={f.onChange}  />
                                      </FormControl></FormItem>
                                    )} />
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0 mt-1">
                                    <FormField control={form.control} name={`items.${index}.sectionAlign`} render={({ field: f }) => (
                                      <FormItem><FormControl>
                                        <Button type="button" variant="ghost" size="icon" title={f.value === "center" ? "Switch to left-align" : "Switch to center-align"} className={cn("h-7 w-7", f.value === "center" ? "text-primary bg-primary/10" : "text-muted-foreground")} onClick={() => f.onChange(f.value === "center" ? "left" : "center")}>
                                          {f.value === "center" ? <AlignCenter className="h-3.5 w-3.5" /> : <AlignLeft className="h-3.5 w-3.5" />}
                                        </Button>
                                      </FormControl></FormItem>
                                    )} />
                                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => remove(index)}>
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          </Fragment>
                        );
                      }
                      const qty = Number(form.watch(`items.${index}.qty`)) || 0;
                      const price = Number(form.watch(`items.${index}.unitPrice`)) || 0;
                      const disc = Number(form.watch(`items.${index}.discount`)) || 0;
                      const isFoc = !!(form.watch(`items.${index}.isFoc`));
                      const amount = qty * price * (1 - disc / 100);
                      return (
                        <Fragment key={field.id}>
                          {insertBar}
                          <tr className="border-b last:border-0 hover:bg-muted/20">
                            <td className="px-4 py-2 text-muted-foreground text-xs">{_itemNo}</td>
                            <td className="px-4 py-2"><FormField control={form.control} name={`items.${index}.partNumber`} render={({ field }) => (
                              <FormItem><FormControl>
                                <div className="flex items-center gap-1">
                                  <Input className="h-8 text-sm border-0 bg-transparent focus:bg-background placeholder:text-muted-foreground/40"  {...field} />
                                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground hover:text-primary" onClick={() => setStockPickerIndex(index)} title="Pick from stock">
                                    <Package className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </FormControl></FormItem>
                            )} /></td>
                            <td className="px-4 py-2 align-top"><div className="flex gap-2 items-start"><FormField control={form.control} name={`items.${index}.description`} render={({ field }) => (
                              <FormItem className="flex-1 min-w-0"><FormControl><RichTextEditor value={field.value ?? ""} onChange={field.onChange}  /></FormControl></FormItem>
                            )} /><FormField control={form.control} name={`items.${index}.itemImage`} render={({ field }) => (
                              <FormItem><FormControl><ItemImageField value={field.value ?? ""} onChange={field.onChange} /></FormControl></FormItem>
                            )} /></div></td>
                            <td className="px-4 py-2"><FormField control={form.control} name={`items.${index}.qty`} render={({ field }) => (
                              <FormItem><FormControl><FormQtyInput value={field.value} onChange={(v) => field.onChange(v)} /></FormControl></FormItem>
                            )} /></td>
                            <td className="px-4 py-2"><FormField control={form.control} name={`items.${index}.uom`} render={({ field }) => (
                              <FormItem><FormControl>
                                <select className="h-8 text-sm w-full border-0 bg-transparent focus:outline-none cursor-pointer" {...field}>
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
                            )} /></td>
                            <td className="px-4 py-2"><FormField control={form.control} name={`items.${index}.unitPrice`} render={({ field }) => (
                              <FormItem><FormControl><FormAmountInput value={field.value} onChange={(v) => field.onChange(v)} /></FormControl></FormItem>
                            )} /></td>
                            <td className="px-4 py-2"><FormField control={form.control} name={`items.${index}.discount`} render={({ field }) => (
                              <FormItem><FormControl><Input inputMode="decimal" className="h-8 text-sm text-right border-0 bg-transparent focus:bg-background" placeholder="0" {...field} onChange={e => field.onChange(parseFloat(e.target.value) || 0)} value={field.value || ""} /></FormControl></FormItem>
                            )} /></td>
                            <td className={`px-4 py-2 text-right text-sm font-medium ${isFoc ? "text-amber-600" : "text-muted-foreground"}`}>{fmt(amount)}</td>
                            <td className="px-4 py-2 text-center">
                              <FormField control={form.control} name={`items.${index}.isFoc`} render={({ field }) => (
                                <FormItem className="space-y-0"><FormControl>
                                  <Checkbox checked={!!field.value} onCheckedChange={field.onChange} title="Free of Charge — excluded from subtotal, shown in amber" />
                                </FormControl></FormItem>
                              )} />
                            </td>
                            <td className="px-4 py-2">{fields.length > 1 && (
                              <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => remove(index)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}</td>
                          </tr>
                        </Fragment>
                      );
                    }), <tr key="trailing-bar" className="group/ins border-0 h-5"><td colSpan={10} className="p-0 overflow-visible"><div className="relative flex items-center justify-center h-5"><div className="absolute inset-x-0 top-1/2 h-px bg-border/40 group-hover/ins:bg-primary/40 transition-colors" /><div className="absolute flex items-center gap-2 opacity-0 group-hover/ins:opacity-100 transition-opacity"><button type="button" onClick={() => append({ type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, uom: "", unitPrice: 0, discount: 0, isFoc: false, itemImage: "" })} className="flex items-center gap-1 text-[10px] text-primary bg-background border border-primary/30 rounded px-2 leading-5 whitespace-nowrap shadow-sm"><Plus className="h-2.5 w-2.5" /> + line item here</button><button type="button" onClick={() => append({ type: "section" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, uom: "", unitPrice: 0, discount: 0, isFoc: false, itemImage: "" })} className="flex items-center gap-1 text-[10px] text-primary bg-background border border-primary/30 rounded px-2 leading-5 whitespace-nowrap shadow-sm"><Layers className="h-2.5 w-2.5" /> + section here</button></div></div></td></tr>]; })()}
                  </tbody>
                </table>
              </div>
              )}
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
 placeholder="0"
 className="h-7 w-14 text-sm text-center pr-5"
   value={discountPct || ""}
     onChange={e => {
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
                          <Input inputMode="decimal" className="h-7 w-24 text-sm text-right" placeholder="0.00"
                            value={field.value || ""}
                              onChange={e => { setDiscountPct(0); field.onChange(parseFloat(e.target.value) || 0); }}
                          />
                        </FormControl></FormItem>
                      )} />
                    </div>
                  </div>
                  {discountAmt > 0 && <div className="flex justify-between text-xs text-muted-foreground"><span>Net Amount</span><span>{fmt(taxableAmount)}</span></div>}
                  <div className="flex justify-between"><span className="text-muted-foreground">GST ({taxPercent}%)</span><span>{fmt(taxAmount)}</span></div>
                  <div className="flex justify-between font-semibold text-base border-t pt-2"><span>Total</span><span>{fmt(totalAmount)}</span></div>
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

          <FormStickyActions>
            <Button type="button" variant="outline" onClick={() => setLocation(`/purchase-quotations/${id}`)}>Cancel</Button>
            <Button
              type="button"
 variant="outline"
 disabled={isSubmitting}
 className="gap-2 min-w-32"
 onClick={form.handleSubmit(v => doSubmit(v, false))}
            >
              <Save className="h-4 w-4" />
              {isSubmitting ? "Saving..." : "Save Changes"}
            </Button>
            <Button
              type="button"
 disabled={isSubmitting}
 className="gap-2"
 onClick={form.handleSubmit(v => onSubmit(v, true))}
            >
              <Eye className="h-4 w-4" />
              Save & Preview
            </Button>
          </FormStickyActions>
        </form>
      </Form>
      <ImportItemsDialog
 open={importOpen}
 onClose={() => setImportOpen(false)}
 onImport={(imported, replace) => {
          const blankItem = { type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, uom: "", unitPrice: 0, discount: 0, isFoc: false, itemImage: "" };
          const newItems = imported.map((it) => ({ ...blankItem, partNumber: it.partNumber, description: it.description, qty: it.qty, uom: it.uom, unitPrice: it.unitPrice }));
          if (replace) {
            form.setValue("items", newItems);
          } else {
            for (const item of newItems) append(item);
          }
        }}
      />
      <StockItemPickerDialog
 open={stockPickerIndex !== null}
 onOpenChange={(open) => { if (!open) setStockPickerIndex(null); }}
        ignoreStockLimit
        showWarehouse={false}
          onSelect={({ item, qty }: StockItemSelection) => {
            if (stockPickerIndex === null) return;
            form.setValue(`items.${stockPickerIndex}.partNumber`, item.code);
            form.setValue(`items.${stockPickerIndex}.description`, `<p>${item.name}</p>`);
            form.setValue(`items.${stockPickerIndex}.unitPrice`, Number(item.unitPrice) || 0);
            form.setValue(`items.${stockPickerIndex}.uom`, item.uom || "");
            if (qty && qty > 0) form.setValue(`items.${stockPickerIndex}.qty`, qty);
            setStockPickerIndex(null);
          }}
      />

      <CurrencyMismatchDialog
 open={currencyDialogOpen}
 entityName={directoryCurrencyName}
 entityType="vendor"
 defaultCurrency={directoryCurrency}
 selectedCurrency={form.getValues("currency") ?? ""}
 onContinue={async () => {
          setCurrencyDialogOpen(false);
          if (pendingConfirmValues) await doSubmit(pendingConfirmValues, true);
          setPendingConfirmValues(null);
        }}
 onRevert={async () => {
          setCurrencyDialogOpen(false);
          if (pendingConfirmValues) {
            const updated = { ...pendingConfirmValues, currency: directoryCurrency };
            form.setValue("currency", directoryCurrency);
            await doSubmit(updated, true);
          }
          setPendingConfirmValues(null);
        }}
      />
      <PdfPreviewModal
 open={previewOpen}
 onOpenChange={(open) => {
          setPreviewOpen(open);
          if (!open) setLocation(`/purchase-quotations`);
        }}
 title={doc ? `${isManpower ? "Vendor Quotation" : "Purchase Quotation"} ${doc.pqNumber}` : (isManpower ? "Vendor Quotation Preview" : "Purchase Quotation Preview")}
 generatePdf={(opts) => generatePurchaseQuotation_PDF(doc!, selectedCompany, docSettings as any, opts)}
 pdfFilename={doc ? `${doc.pqNumber}.pdf` : "purchase-quotation.pdf"}
 defaultEmailTo={(doc as any)?.vendorContactEmail || ""}
 defaultEmailSubject={doc ? `${isManpower ? "Vendor Quotation" : "Purchase Quotation"} ${doc.pqNumber}` : (isManpower ? "Vendor Quotation" : "Purchase Quotation")}
 docInfo={doc ? {
          docType: isManpower ? "Vendor Quotation" : "Purchase Quotation",
          docNumber: doc.pqNumber,
          customerName: doc.vendorName,
          companyName: (selectedCompany as any)?.name || "RSV Infotech",
          items: ((doc.items as any[]) || []).filter((i: any) => i.type !== "section"),
          currency: (doc as any).currency || "SGD",
          totalAmount: Number(doc.totalAmount) || 0,
        } : undefined}
        askMarkSentOnClose
        markSentUrl={`/api/purchase-quotations/${id}/mark-sent`}
 onEmailSent={async (recipients) => {
          await fetch(`/api/purchase-quotations/${id}/mark-sent`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sentTo: recipients }) });
        }}
 onEdit={() => { setPreviewOpen(false); }}
      />
    </div>
  );
}
