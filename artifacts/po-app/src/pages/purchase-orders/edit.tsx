import { FormAmountInput, FormQtyInput } from "@/components/form-qty-input";
import { useDocNav } from "@/lib/doc-nav";
import { blankManpowerLine, emptySalesManpower, ManpowerCustomerExtraFields, ManpowerLineItemsTable, salesManpowerSchema, ManpowerCustomerBillingRatesCard, ManpowerRequirementsCard } from "@/components/manpower-quotation-fields";
import { useEffect, useRef, useState, Fragment } from "react";
import { useForm, useFieldArray, type Resolver } from "react-hook-form";
import type { FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useParams } from "wouter";
import {
  useGetPurchaseOrder,
  getGetPurchaseOrderQueryKey,
  getListPurchaseOrdersQueryKey,
  useUpdatePurchaseOrder,
  useGetSettings,
  getGetSettingsQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { invalidateDocumentList } from "@/lib/invalidate-document-lists";
import { invalidateInventoryQueries } from "@/lib/invalidate-inventory";
import { Button } from "@/components/ui/button";
import { FormStickyActions } from "@/components/form-sticky-actions";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { ItemImageField } from "@/components/item-image-field";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useAiAgentFormFill } from "@/hooks/useAiAgentFormFill";
import { useAiAgentFormActions } from "@/hooks/useAiAgentFormActions";
import { Trash2, Save, ArrowLeft, Eye, Lock, Users, Plus, Layers, AlignCenter, AlignLeft, Package, Upload } from "lucide-react";
import { ImportItemsDialog } from "@/components/import-items-dialog";
import { useVoucherAttachment } from "@/components/voucher-document-upload";
import { cn, plainText } from "@/lib/utils";
import { isGeneralParty, isManpowerParty } from "@/lib/party-usage";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { PaymentTermsSelect } from "@/components/payment-terms-select";
import { QuotationRefSelect } from "@/components/quotation-ref-select";
import { IssueDateField } from "@/components/issue-date-field";
import { DeliveryDateField } from "@/components/delivery-date-field";
import { PdfPreviewModal } from "@/components/pdf-preview-modal";
import { StockItemPickerDialog, type StockItemSelection } from "@/components/stock-item-picker-dialog";
import { DirectoryPickerButton } from "@/components/directory-picker-button";
import { CurrencyFieldCard } from "@/components/currency-field-card";
import { CurrencyMismatchDialog } from "@/components/currency-mismatch-dialog";
import { generatePO_PDF } from "@/lib/pdf";
import { useAuth } from "@/contexts/auth-context";
import { ContactAutocomplete } from "@/components/contact-autocomplete";
import { normalizeCurrency, formatCurrency as formatCurrencySafe } from "@/lib/currencies";

const itemSchema = z.object({
  type: z.enum(["item", "section"]).default("item"),
  sectionLabel: z.coerce.string().default(""),
  sectionAlign: z.enum(["left", "center"]).default("left"),
  partNumber: z.coerce.string(),
  description: z.coerce.string(),
  qty: z.coerce.number().min(0).default(1),
  uom: z.coerce.string().default(""),
  unitPrice: z.coerce.number().min(0, "Cannot be negative"),
  discount: z.coerce.number().min(0).default(0),
  isFoc: z.boolean().default(false),
  isStockItem: z.boolean().default(false),
  stockItemId: z.number().nullish(),
  warehouseId: z.number().nullish(),
  warehouseName: z.string().optional(),
  itemImage: z.string().default(""),
});


const poSchema = z.object({
  vendorName: z.string().min(1, "Vendor name is required"),
  vendorAddress: z.string().optional(),
  vendorContact: z.string().optional(),
  vendorContactEmail: z.string().email("Invalid email").optional().or(z.literal("")),
  issueDate: z.string().optional(),
  quoteRefNo: z.string().optional(),
  deliveryAddress: z.string().optional(),
  deliveryDate: z.string().optional(),
  paymentTerms: z.string().optional(),
  notes: z.string().optional(),
  termsAndConditions: z.string().optional(),
  authorisedSignature: z.string().optional(),
  currency: z.string().default("SGD"),
  isPrivate: z.boolean().default(false),
  customerId: z.number().nullable().optional(),
  customerPoRef: z.string().optional(),
  status: z.enum(["draft", "confirmed", "cancelled", "sent"]),
  tax: z.coerce.number().min(0).max(100).default(0),
  manpowerDetails: salesManpowerSchema.optional(),
  items: z.array(itemSchema).min(1, "At least one item is required"),
});

export default function PurchaseOrderEdit() {
  const params = useParams();
  const id = Number(params.id);
  const { location, setLocation } = useDocNav();
  const isManpower = location.split("?")[0].startsWith("/manpower/");
  const { toast } = useToast();
  const { selectedCompany } = useAuth();
  const queryClient = useQueryClient();
  const [initialized, setInitialized] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [savedPo, setSavedPo] = useState<any>(null);
  const [stockPickerIndex, setStockPickerIndex] = useState<number | null>(null);
  const [directoryCurrency, setDirectoryCurrency] = useState<string>("");
  const [directoryCurrencyName, setDirectoryCurrencyName] = useState<string>("");
  const [pendingConfirmValues, setPendingConfirmValues] = useState<z.infer<typeof poSchema> | null>(null);
  const [currencyDialogOpen, setCurrencyDialogOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [pqLookupLoading, setPqLookupLoading] = useState(false);
  const [isOverseas, setIsOverseas] = useState(false);
  const lastLoadedPqRef = useRef("");
  const { data: settings } = useGetSettings({ query: { queryKey: getGetSettingsQueryKey() } });

  const { data: po, isLoading } = useGetPurchaseOrder(id, {
    query: {
      queryKey: getGetPurchaseOrderQueryKey(id),
      enabled: !!id,
    },
  });
  const attachment = useVoucherAttachment({
    storedPath: (po as any)?.attachmentPath,
    storedName: (po as any)?.attachmentName,
    viewHref: id ? `/api/purchase-orders/${id}/attachment` : undefined,
  });

  const { data: customers = [] } = useQuery<any[]>({
    queryKey: ["customers-for-po"],
    queryFn: async () => {
      const res = await fetch("/api/customers", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const form = useForm<z.input<typeof poSchema>, unknown, z.output<typeof poSchema>>({
    resolver: zodResolver(poSchema) as Resolver<z.input<typeof poSchema>, unknown, z.output<typeof poSchema>>,
    defaultValues: {
      vendorName: "",
      vendorAddress: "",
      vendorContact: "",
      vendorContactEmail: "",
      issueDate: "",
      deliveryAddress: "",
      deliveryDate: "",
      paymentTerms: "30 Days Net",
      notes: "",
      termsAndConditions: "",
      authorisedSignature: "",
      currency: "SGD",
      status: "confirmed",
      tax: 9,
      manpowerDetails: { ...emptySalesManpower, source: "supplier" },
      items: [{ partNumber: "", description: "", qty: 1, unitPrice: 0, itemImage: "" }],
    },
  });
  useAiAgentFormFill(form);

  // When Veda updates the PO in the DB while this edit page is open, sync the form.
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail || {};
      if (detail.docType !== "po" || Number(detail.id) !== id) return;
      const fields = detail.fields || {};
      if (fields.vendorName != null) form.setValue("vendorName", fields.vendorName, { shouldDirty: true, shouldValidate: true });
      if (fields.vendorAddress != null) form.setValue("vendorAddress", fields.vendorAddress, { shouldDirty: true });
      if (fields.vendorContact != null) form.setValue("vendorContact", fields.vendorContact, { shouldDirty: true });
      if (fields.vendorContactEmail != null) form.setValue("vendorContactEmail", fields.vendorContactEmail, { shouldDirty: true });
      if (fields.paymentTerms != null) form.setValue("paymentTerms", fields.paymentTerms, { shouldDirty: true });
      if (fields.deliveryDate != null) form.setValue("deliveryDate", fields.deliveryDate, { shouldDirty: true });
      if (fields.deliveryAddress != null) form.setValue("deliveryAddress", fields.deliveryAddress, { shouldDirty: true });
      if (fields.currency != null) form.setValue("currency", fields.currency, { shouldDirty: true });
      if (fields.notes != null) form.setValue("notes", fields.notes, { shouldDirty: true });
      if (fields.quoteRefNo != null) form.setValue("quoteRefNo", fields.quoteRefNo, { shouldDirty: true });
      if (Array.isArray(fields.items)) form.setValue("items", fields.items as any, { shouldDirty: true });
    };
    window.addEventListener("veda:document-updated", handler);
    return () => window.removeEventListener("veda:document-updated", handler);
  }, [form, id]);

  useEffect(() => {
    if (po && !initialized) {
      form.reset({
        vendorName: po.vendorName ?? "",
        vendorAddress: po.vendorAddress ?? "",
        vendorContact: po.vendorContact ?? "",
        vendorContactEmail: (po as any).vendorContactEmail ?? "",
        issueDate: (po as any).issueDate ?? "",
        quoteRefNo: (po as any).quoteRefNo ?? "",
        deliveryAddress: po.deliveryAddress ?? "",
        deliveryDate: po.deliveryDate ?? "",
        paymentTerms: po.paymentTerms ?? "30 Days Net",
        notes: po.notes ?? "",
        termsAndConditions: (po as any).termsAndConditions ?? "",
        authorisedSignature: (po as any).authorisedSignature ?? "",
        currency: (po as any).currency || "SGD",
        isPrivate: (po as any).isPrivate ?? false,
        customerId: (po as any).customerId ?? null,
        customerPoRef: (po as any).customerPoRef ?? "",
        manpowerDetails: { ...emptySalesManpower, source: "supplier", ...((po as any).manpowerDetails || {}) },
        status: (po.status as any) === "sent" || po.status === "confirmed" || po.status === "draft" || po.status === "cancelled"
          ? (po.status as "draft" | "confirmed" | "cancelled" | "sent")
          : "confirmed",
        tax: po.subtotal && Number(po.subtotal) > 0 ? Math.round((Number(po.tax) / Number(po.subtotal)) * 1000) / 10 : 9,
        items: po.items.map((item: any) => ({
          type: item.type === "section" ? "section" : "item",
          sectionLabel: item.sectionLabel ?? "",
          sectionAlign: item.sectionAlign === "center" ? "center" : "left",
          partNumber: String(item.partNumber ?? ""),
          description: String(item.description ?? ""),
          qty: Number(item.qty) || 1,
          uom: item.uom ?? "",
          unitPrice: Number(item.unitPrice) || 0,
          isStockItem: item.isStockItem === true || Number(item.stockItemId) > 0,
          stockItemId: Number(item.stockItemId) > 0 ? Number(item.stockItemId) : undefined,
          warehouseId: Number(item.warehouseId) > 0 ? Number(item.warehouseId) : undefined,
          warehouseName: item.warehouseName ?? "",
          itemImage: (item as any).itemImage ?? "",
        })),
      });
      const taxPct = po.subtotal && Number(po.subtotal) > 0 ? Math.round((Number(po.tax) / Number(po.subtotal)) * 1000) / 10 : Number(po.tax) || 0;
      setIsOverseas(taxPct === 0);
      setInitialized(true);
    }
  }, [po, initialized, form]);

  const { fields, append, remove, insert, update } = useFieldArray({
    control: form.control,
    name: "items",
  });

  const updateMutation = useUpdatePurchaseOrder();

  const items = form.watch("items");
  const taxPercent = isOverseas ? 0 : Number(form.watch("tax") ?? 0);

  useEffect(() => {
    if (isOverseas) form.setValue("tax", 0);
  }, [isOverseas, form]);

  // Auto-append a new empty row ONLY when the user edits the very last row (after init)
  const appendLock = useRef(false);
  useEffect(() => {
    if (!initialized) return;
    const subscription = form.watch((values, { name }) => {
      if (!name?.startsWith("items.")) return;
      const match = name.match(/^items\.(\d+)\./);
      if (!match) return;
      const changedIndex = parseInt(match[1], 10);
      const allItems = values.items ?? [];
      // Only react when the user is typing in the last row
      if (changedIndex !== allItems.length - 1) return;
      const last = allItems[changedIndex];
      if (!last) return;
      const lastIsEmpty =
        (!last.partNumber || String(last.partNumber).trim() === "") &&
        (!last.description || String(last.description).trim() === "") &&
        (last.unitPrice === undefined || last.unitPrice === null || String(last.unitPrice).trim() === "" || Number(last.unitPrice) === 0) &&
        (last.qty === undefined || last.qty === null || String(last.qty).trim() === "" || Number(last.qty) <= 1);
      if ((last as any).type === "section") return;
      if (!lastIsEmpty && !appendLock.current) {
        appendLock.current = true;
        const focused = document.activeElement as HTMLElement | null;
        append({ type: "item", sectionLabel: "", sectionAlign: "left", partNumber: "", description: "", qty: 1, uom: "", unitPrice: 0, isStockItem: false, itemImage: "" });
        requestAnimationFrame(() => {
          focused?.focus();
          appendLock.current = false;
        });
      }
    });
    return () => subscription.unsubscribe();
  }, [form, append, initialized]);

  const subtotal = items.reduce((sum, item) => {
    if ((item as any).type === "section" || (item as any).isFoc) return sum;
    const disc = Number((item as any).discount) || 0;
    return sum + (Number(item.qty) || 0) * (Number(item.unitPrice) || 0) * (1 - disc / 100);
  }, 0);
  const taxAmount = subtotal * (taxPercent / 100);
  const totalAmount = subtotal + taxAmount;

  const rawCurrency = form.watch("currency") || "SGD";
  const currency = normalizeCurrency(rawCurrency);
  const formatCurrency = (value: number) => formatCurrencySafe(value, currency);

  function firstErrorMessage(errors: FieldErrors): string | undefined {
    for (const value of Object.values(errors)) {
      if (!value) continue;
      if ("message" in value && value.message) return String(value.message);
      const nested = firstErrorMessage(value as FieldErrors);
      if (nested) return nested;
    }
    return undefined;
  }

  function onFormInvalid(errors: FieldErrors<z.infer<typeof poSchema>>) {
    toast({
      title: "Cannot save",
      description: firstErrorMessage(errors) || "Please fill in all required fields.",
      variant: "destructive",
    });
  }

  async function onSubmit(values: z.infer<typeof poSchema>) {
    const filledItems = values.items.filter(
      (item) => (item as any).type === "section"
        ? plainText((item as any).sectionLabel) !== ""
        : (plainText(item.partNumber) !== "" || plainText(item.description) !== "" || (isManpower && Number(item.unitPrice) > 0))
    );
    const realItems = filledItems.filter((item: any) => item.type !== "section");
    if (realItems.length === 0 && !isManpower) {
      toast({ title: "Error", description: "At least one line item is required.", variant: "destructive" });
      return;
    }
    if (isManpower && realItems.length === 0) {
      const md = values.manpowerDetails || {};
      const designation = String((md as any).designation || (md as any).workerNames || (md as any).employeeNames || "Manpower").trim() || "Manpower";
      const rate = Number((md as any).customerRate || (md as any).supplierRate || (md as any).customerBillingRates?.[0]?.rate || 0) || 0;
      const workers = Number((md as any).workers) > 0 ? Number((md as any).workers) : 1;
      const seedLine = blankManpowerLine({
        designation,
        workers: String(workers),
        hours: String((md as any).hours || ""),
        billingType: (md as any).billingType || "Hourly",
        customerRate: String((md as any).customerRate || rate || ""),
        supplierRate: String((md as any).supplierRate || ""),
      });
      values.items = [seedLine as any];
      filledItems.length = 0;
      filledItems.push(seedLine as any);
    }
    const itemsWithAmount = filledItems.map((item) => ({
      ...item,
      partNumber: plainText(item.partNumber),
      amount: (item as any).type === "section" || (item as any).isFoc ? 0 : item.qty * item.unitPrice * (1 - (Number((item as any).discount) || 0) / 100),
      isStockItem: item.isStockItem === true || Number((item as any).stockItemId) > 0,
      stockItemId: Number((item as any).stockItemId) > 0 ? Number((item as any).stockItemId) : undefined,
      warehouseId: Number((item as any).warehouseId) > 0 ? Number((item as any).warehouseId) : undefined,
      warehouseName: (item as any).warehouseName || undefined,
    }));

    // After email (sent) / confirmed: keep status — forcing draft reverses stock / blocks save when GRN exists
    const saveStatus =
      values.status === "sent" || values.status === "confirmed" || values.status === "cancelled"
        ? values.status
        : "draft";
    updateMutation.mutate(
      { id, data: (() => { const payload: any = { ...values, status: saveStatus, items: itemsWithAmount, customerId: values.customerId ?? undefined, ...attachment.payload }; payload.manpowerDetails = isManpower ? (payload.manpowerDetails && typeof payload.manpowerDetails === "object" ? payload.manpowerDetails : {}) : null;
      if (isManpower && payload.manpowerDetails && typeof payload.manpowerDetails === "object") {
        payload.manpowerDetails.source = payload.manpowerDetails.source || "supplier";
        payload.manpowerDetails.poDate = payload.issueDate || payload.manpowerDetails.poDate || "";
      } return payload; })() },
      {
        onSuccess: async (data) => {
          queryClient.setQueryData(getListPurchaseOrdersQueryKey(), (old: any) =>
            Array.isArray(old)
              ? old.map((d: any) => (d.id === (data as any)?.id ? data : d))
              : old,
          );
          await invalidateDocumentList(queryClient, "purchase-orders");
          toast({ title: saveStatus === "draft" ? "Draft saved." : "Changes saved." });
          setLocation("/purchase-orders");
        },
        onError: (error: any) => {
          toast({
            title: "Error",
            description: error?.message || "Failed to update purchase order.",
            variant: "destructive",
          });
        },
      }
    );
  }

  async function doSaveConfirmed(values: z.infer<typeof poSchema>) {
    const filledItems = values.items.filter(i =>
      (i as any).type === "section"
        ? plainText((i as any).sectionLabel) !== ""
        : (plainText(i.partNumber) !== "" || plainText(i.description) !== "" || (isManpower && Number(i.unitPrice) > 0))
    );
    const realItems = filledItems.filter((i: any) => i.type !== "section");
    if (!realItems.length && !isManpower) {
      toast({ title: "Error", description: "At least one line item is required.", variant: "destructive" });
      return;
    }
    if (isManpower && !realItems.length) {
      const md = values.manpowerDetails || {};
      const designation = String((md as any).designation || (md as any).workerNames || (md as any).employeeNames || "Manpower").trim() || "Manpower";
      const rate = Number((md as any).customerRate || (md as any).supplierRate || (md as any).customerBillingRates?.[0]?.rate || 0) || 0;
      const workers = Number((md as any).workers) > 0 ? Number((md as any).workers) : 1;
      const seedLine = blankManpowerLine({
        designation,
        workers: String(workers),
        hours: String((md as any).hours || ""),
        billingType: (md as any).billingType || "Hourly",
        customerRate: String((md as any).customerRate || rate || ""),
        supplierRate: String((md as any).supplierRate || ""),
      });
      values.items = [seedLine as any];
      filledItems.length = 0;
      filledItems.push(seedLine as any);
    }
    const itemsWithAmount = filledItems.map((i) => ({
      ...i,
      partNumber: plainText(i.partNumber),
      amount: (i as any).type === "section" || (i as any).isFoc ? 0 : i.qty * i.unitPrice * (1 - (Number((i as any).discount) || 0) / 100),
      isStockItem: i.isStockItem === true || Number((i as any).stockItemId) > 0,
      stockItemId: Number((i as any).stockItemId) > 0 ? Number((i as any).stockItemId) : undefined,
      warehouseId: Number((i as any).warehouseId) > 0 ? Number((i as any).warehouseId) : undefined,
      warehouseName: (i as any).warehouseName || undefined,
    }));
    const previewStatus = values.status === "sent" ? "sent" : "confirmed";
    updateMutation.mutate(
      { id, data: (() => { const payload: any = { ...values, status: previewStatus, items: itemsWithAmount, customerId: values.customerId ?? undefined, ...attachment.payload }; payload.manpowerDetails = isManpower ? (payload.manpowerDetails && typeof payload.manpowerDetails === "object" ? payload.manpowerDetails : {}) : null;
      if (isManpower && payload.manpowerDetails && typeof payload.manpowerDetails === "object") {
        payload.manpowerDetails.source = payload.manpowerDetails.source || "supplier";
        payload.manpowerDetails.poDate = payload.issueDate || payload.manpowerDetails.poDate || "";
      } return payload; })() },
      {
        onSuccess: async (data) => {
          queryClient.setQueryData(getListPurchaseOrdersQueryKey(), (old: any) =>
            Array.isArray(old)
              ? old.map((d: any) => (d.id === (data as any)?.id ? data : d))
              : old,
          );
          queryClient.setQueryData(getGetPurchaseOrderQueryKey(id), data);
          await Promise.all([
            queryClient.refetchQueries({ queryKey: getGetPurchaseOrderQueryKey(id) }),
            invalidateDocumentList(queryClient, "purchase-orders"),
            invalidateInventoryQueries(queryClient),
          ]);
          setSavedPo(data);
          setPreviewOpen(true);
        },
        onError: (err: any) => toast({ title: "Error", description: err.message, variant: "destructive" }),
      }
    );
  }

  useAiAgentFormActions({
    onSave: () => { void form.handleSubmit(onSubmit, onFormInvalid)(); },
    onPreview: () => { void form.handleSubmit(doSaveConfirmed, onFormInvalid)(); },
    onDownload: () => { void form.handleSubmit(doSaveConfirmed, onFormInvalid)(); },
  });

  const blankPoLine = () => ({
    type: "item" as const,
    sectionLabel: "",
    sectionAlign: "left" as const,
    partNumber: "",
    uom: "",
    description: "",
    qty: 1,
    unitPrice: 0,
    discount: 0,
    isFoc: false,
    isStockItem: false,
    itemImage: "",
  });

  const mapDocItemsToPo = (rawItems: any[]) => {
    if (!rawItems?.length) return [blankPoLine()];
    return rawItems.map((it: any) =>
      it.type === "section"
        ? {
            type: "section" as const,
            sectionLabel: it.sectionLabel || "",
            sectionAlign: (it.sectionAlign || "left") as "left" | "center",
            partNumber: "",
            uom: "",
            description: "",
            qty: 1,
            unitPrice: 0,
            discount: 0,
            isFoc: false,
            isStockItem: false,
            itemImage: "",
          }
        : {
            ...blankPoLine(),
            partNumber: it.partNumber || "",
            uom: it.uom || "",
            description: it.description || "",
            qty: Number(it.qty) || 1,
            unitPrice: Number(it.unitPrice) || 0,
            discount: Number(it.discount) || 0,
            isFoc: !!it.isFoc,
            itemImage: it.itemImage || "",
          },
    );
  };

  const taxPctFromDoc = (doc: any) => {
    const sub = Number(doc.subtotal) || 0;
    const disc = Number(doc.discountAmount) || 0;
    const taxAmt = Number(doc.tax) || 0;
    const taxable = Math.max(sub - disc, 0);
    return taxable > 0 && taxAmt > 0 ? Math.round((taxAmt / taxable) * 1000) / 10 : Number(form.getValues("tax") ?? 0);
  };

  const normalizeDocNo = (value: string) => String(value || "").trim().toUpperCase().replace(/\s+/g, "");

  const prefillFromPurchaseQuotation = (pq: any) => {
    const current = form.getValues();
    const matchedCustomer =
      pq.customerId != null
        ? customers.find((c) => Number(c.id) === Number(pq.customerId))
        : undefined;
    form.reset({
      ...current,
      vendorName: pq.vendorName || current.vendorName || "",
      vendorAddress: pq.vendorAddress || current.vendorAddress || "",
      vendorContact: pq.vendorContact || current.vendorContact || "",
      vendorContactEmail: pq.vendorContactEmail || current.vendorContactEmail || "",
      quoteRefNo: pq.pqNumber || current.quoteRefNo || "",
      deliveryAddress: pq.deliveryAddress || current.deliveryAddress || "",
      deliveryDate: pq.deliveryDate || current.deliveryDate || "",
      paymentTerms: pq.paymentTerms || current.paymentTerms || "30 Days Net",
      notes: pq.notes || current.notes || "",
      currency: pq.currency || current.currency || "SGD",
      customerId: matchedCustomer?.id ?? (pq.customerId != null ? Number(pq.customerId) : current.customerId ?? null),
      tax: taxPctFromDoc(pq),
      manpowerDetails: {
        ...emptySalesManpower,
        source: "supplier",
        ...(current.manpowerDetails || {}),
        ...(pq.manpowerDetails || {}),
      },
      items: mapDocItemsToPo((pq.items as any[]) || []),
    });
    toast({ title: "Purchase quotation loaded", description: pq.pqNumber });
  };

  const loadPurchaseQuotationByRef = async (raw: string) => {
    const key = normalizeDocNo(raw);
    if (!key) return;
    if (lastLoadedPqRef.current === key || pqLookupLoading) return;
    setPqLookupLoading(true);
    try {
      const listRes = await fetch("/api/purchase-quotations", { credentials: "include" });
      if (!listRes.ok) throw new Error("Failed to load purchase quotations");
      const list = await listRes.json();
      const rows = Array.isArray(list) ? list : [];
      const match =
        rows.find((row: any) => normalizeDocNo(row.pqNumber) === key) ||
        rows.find((row: any) => normalizeDocNo(row.pqNumber).endsWith(key));
      if (!match?.id) {
        toast({
          title: "Purchase quotation not found",
          description: `No purchase quotation matches "${raw.trim()}"`,
          variant: "destructive",
        });
        return;
      }
      const detailRes = await fetch(`/api/purchase-quotations/${match.id}`, { credentials: "include" });
      if (!detailRes.ok) throw new Error("Failed to load purchase quotation details");
      const pq = await detailRes.json();
      lastLoadedPqRef.current = normalizeDocNo(pq.pqNumber || key);
      prefillFromPurchaseQuotation(pq);
    } catch (err: any) {
      toast({
        title: "Could not load purchase quotation",
        description: err?.message || "Try again",
        variant: "destructive",
      });
    } finally {
      setPqLookupLoading(false);
    }
  };

  if (isLoading || !initialized) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (!po) return <div>Purchase order not found.</div>;

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => setLocation(`/purchase-orders/${id}`)}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#2563EB]">Edit {po.poNumber}</h1>
          </div>
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit, onFormInvalid)} className="space-y-8">
          <CurrencyFieldCard
            value={currency}
            onChange={(val) => form.setValue("currency", normalizeCurrency(val), { shouldDirty: true })}
          />

          <div className="space-y-6">
            <Card className="rounded-xl border border-[#E8EEF5] shadow-sm">
              <CardHeader className="pb-4">
                <CardTitle className="text-lg">Vendor Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <FormField
 control={form.control}
 name="vendorName"
 render={({ field }) => (
                    <FormItem>
                      <div className="flex min-h-7 items-center justify-between gap-2">
                        <FormLabel className="text-[17px] font-semibold text-[#334155]">Vendor Name <span className="text-destructive">*</span></FormLabel>
                        <DirectoryPickerButton
                          className="h-7 px-2.5 text-xs"
                          type="vendor"
                          onSelect={
                            (v) => {
                              form.setValue("vendorName", v.name);
                              form.setValue("vendorAddress", v.fullAddress);
                              form.setValue("vendorContact", v.contactPerson);
                              form.setValue("vendorContactEmail", v.contactEmail);
                              if (v.isOverseas) { setIsOverseas(true); form.setValue("tax", 0); }
                              else if (v.effectiveGstRate !== undefined) { setIsOverseas(false); form.setValue("tax", v.effectiveGstRate); }
                              if (v.currency) {
                              form.setValue("currency", v.currency);
                              setDirectoryCurrency(v.currency);
                              setDirectoryCurrencyName(v.name);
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
                  )}
                />
                <FormField
 control={form.control}
 name="vendorContact"
 render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[17px] font-semibold text-[#334155] flex min-h-7 items-center">Contact Person</FormLabel>
                      <FormControl>
                        <Input  {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
 control={form.control}
 name="vendorContactEmail"
 render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[17px] font-semibold text-[#334155] flex min-h-7 items-center">Contact Email</FormLabel>
                      <FormControl>
                        <Input type="email" {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                </div>
                {isManpower ? <ManpowerCustomerExtraFields control={form.control} addressName="vendorAddress" /> : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormField
 control={form.control}
 name="vendorAddress"
 render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Address</FormLabel>
                      <FormControl>
                        <Textarea className="resize-none rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" rows={3} {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                </div>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-4">
                <CardTitle className="text-lg">Order Logistics</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <FormField
 control={form.control}
 name="customerId"
 render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="flex items-center gap-1.5 text-[17px] font-semibold text-[#334155]">
                        <Users className="h-3.5 w-3.5 text-muted-foreground" />
                        Customer (for reference)
                      </FormLabel>
                      <Select
                        value={field.value != null ? String(field.value) : ""}
 onValueChange={(v) => field.onChange(v === "" ? null : Number(v))}
                      >
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select a customer…" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {customers.filter((c: any) => (location.startsWith("/manpower/") ? isManpowerParty(c) : isGeneralParty(c)) || String(c.id) === String(field.value)).map((c: any) => (
                            <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
 control={form.control}
 name="customerPoRef"
 render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Customer PO Ref No.</FormLabel>
                      <FormControl><Input placeholder="" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
 control={form.control}
 name="quoteRefNo"
 render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">{isManpower ? "Vendor Quotation Ref No" : "Purchase Quotations Ref No"}</FormLabel>
                      <FormControl>
                        <QuotationRefSelect
                          value={field.value || ""}
                          disabled={pqLookupLoading}
                          placeholder={isManpower ? "Select vendor quotation" : "Select purchase quotation"}
                          source="purchase"
                          onChange={(value) => {
                            field.onChange(value);
                            const next = normalizeDocNo(value);
                            if (next !== lastLoadedPqRef.current) lastLoadedPqRef.current = "";
                          }}
                          onSelect={(pqNumber) => {
                            void loadPurchaseQuotationByRef(pqNumber);
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
 control={form.control}
 name="deliveryAddress"
 render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Delivery Address</FormLabel>
                      <FormControl>
                        <Input
                          className="h-11"
                          value={String(field.value || "").replace(/\s*\n+\s*/g, ", ")}
                          onChange={(e) => field.onChange(e.target.value)}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                </div>
                <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <FormField
 control={form.control}
 name="issueDate"
 render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormControl>
                        <IssueDateField value={field.value || ""} onChange={field.onChange} label="PO Date" hideHints />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
 control={form.control}
 name="paymentTerms"
 render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Payment Terms</FormLabel>
                      <FormControl>
                        <PaymentTermsSelect value={field.value} onChange={field.onChange} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                {!isManpower && (
                <FormField control={form.control} name="deliveryDate" render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormLabel className="text-[17px] font-semibold text-[#334155]">Delivery Date</FormLabel>
                    <FormControl>
                      <DeliveryDateField value={field.value || ""} onChange={field.onChange} allowCustomText={false} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                )}
                <FormField
 control={form.control}
 name="isPrivate"
 render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Private Document</FormLabel>
                      <div className="flex h-11 items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3 focus-within:border-[#2B7BE8] focus-within:ring-1 focus-within:ring-[#3B82F6]/25">
                        <Lock className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                        <p className="flex-1 text-xs text-[#94A3B8]">Only you &amp; admins</p>
                        <FormControl>
                          <Switch checked={field.value} onCheckedChange={field.onChange} />
                        </FormControl>
                      </div>
                    </FormItem>
                  )}
                />
                <FormField
 control={form.control}
 name="status"
 render={({ field }) => (
                    <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155]">Status</FormLabel>
                      <select
                        value={field.value}
                          onChange={e => field.onChange(e.target.value)}
 className="flex h-11 w-full rounded-xl border border-[#E2E8F0] bg-white px-3 py-1 text-[14px] shadow-none focus:border-[#2B7BE8] focus:outline-none focus:ring-1 focus:ring-[#3B82F6]/25"
                      >
                        <option value="draft">Draft</option>
                        <option value="confirmed">Confirmed</option>
                        <option value="sent">Sent</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                </div>
              </CardContent>
            </Card>
          </div>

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
                    form.setValue("tax", v ? 0 : (settings?.gstRate ?? 9));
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
                          <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{formatCurrency(mpSubtotal)}</span></div>
                          <div className="flex justify-between"><span className="text-muted-foreground">GST ({taxPercent}%)</span><span>{formatCurrency(mpGst)}</span></div>
                          <div className="flex justify-between font-semibold text-base border-t pt-2"><span>Total</span><span>{formatCurrency(mpTotal)}</span></div>
                        </div>
                      );
                    })()}
                  </div>
                </CardContent>
              </Card>
            </>
          )}

          {!isManpower && (
          <Card className="overflow-hidden">
            <CardHeader className="pb-4 bg-muted/20 border-b">
              <div className="flex items-center justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-3 flex-wrap">
                  <CardTitle className="text-lg">Line Items</CardTitle>
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs h-7" onClick={() => append({ type: "item", sectionLabel: "", sectionAlign: "left", partNumber: "", uom: isManpower ? "Hourly" : "", description: "", qty: 1, unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, itemImage: "" })}>
                    <Plus className="h-3 w-3" /> {isManpower ? "Add Row" : "Add Item"}
                  </Button>
                  {!isManpower && (
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs h-7" onClick={() => append({ type: "section", sectionLabel: "", sectionAlign: "left", partNumber: "", uom: "", description: "", qty: 1, unitPrice: 0, isStockItem: false, itemImage: "" })}>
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
                        form.setValue("tax", v ? 0 : (settings?.gstRate ?? 9));
                      }}
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm text-muted-foreground">GST:</span>
                    <span className="text-sm font-medium">{taxPercent}%</span>
                  </div>
                </div>
              </div>
              {form.formState.errors.items?.root && (
                <div className="text-sm text-destructive mt-2">
                  {form.formState.errors.items.root.message}
                </div>
              )}
            </CardHeader>
            {isManpower ? <ManpowerLineItemsTable control={form.control} fields={fields} remove={remove} currency={currency} formatAmount={formatCurrency} /> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/30 text-xs text-muted-foreground uppercase border-b">
                  <tr>
                    <th className="px-2 py-3 text-left w-8">#</th>
                    <th className="px-2 py-3 text-left w-28">Item / Part Number</th>
                    <th className="px-2 py-3 text-left">Description</th>
                    <th className="px-2 py-3 text-right w-20 min-w-[4.5rem]">Qty</th>
                    <th className="px-2 py-3 text-center w-20">UOM</th>
                    <th className="px-2 py-3 text-right w-28">Unit Price</th>
                    <th className="px-2 py-3 text-right w-28">Amount</th>
                    <th className="px-2 py-3 text-center w-20">Stock Item</th>
                    <th className="px-2 py-3 text-center w-12">FOC</th>
                    <th className="px-2 py-3 w-10"></th>
                  </tr>
                </thead>
                <tbody>
                  {(() => { let _n = 0; return [...fields.map((field, index) => {
                    const itemType = form.watch(`items.${index}.type`);
                    const _itemNo = itemType !== "section" ? ++_n : null;
                    const blankItem = { type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", uom: "", description: "", qty: 1, unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, itemImage: "" };
                    const blankSection = { type: "section" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", uom: "", description: "", qty: 1, unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, itemImage: "" };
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
                                    <FormItem><FormControl><RichTextEditor value={f.value ?? ""} onChange={f.onChange}  /></FormControl></FormItem>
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
                    const itemQty = Number(items[index]?.qty) || 0;
                    const itemPrice = Number(items[index]?.unitPrice) || 0;
                    const isFoc = !!(items[index] as any)?.isFoc;
                    const itemAmount = isFoc ? 0 : itemQty * itemPrice;
                    return (
                      <Fragment key={field.id}>
                        {insertBar}
                        <tr className="border-b last:border-0 hover:bg-muted/20">
                          <td className="px-2 py-2 text-muted-foreground text-xs">{_itemNo}</td>
                          <td className="px-2 py-2">
                            <FormField control={form.control} name={`items.${index}.partNumber`} render={({ field }) => (
                              <FormItem><FormControl>
                                <div className="flex flex-col gap-0.5">
                                  <div className="flex items-center gap-1">
                                    <Input className="h-8 text-sm border-0 bg-transparent focus:bg-background placeholder:text-muted-foreground/40"  {...field} />
                                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground hover:text-primary" onClick={() => setStockPickerIndex(index)} title="Pick from stock">
                                      <Package className="h-3.5 w-3.5" />
                                    </Button>
                                  </div>
                                </div>
                              </FormControl></FormItem>
                            )} />
                          </td>
                          <td className="px-2 py-2 align-top">
                            <div className="flex gap-2 items-start">
                              <FormField control={form.control} name={`items.${index}.description`} render={({ field }) => (
                                <FormItem className="flex-1 min-w-0"><FormControl><RichTextEditor value={field.value} onChange={field.onChange}  /></FormControl></FormItem>
                              )} />
                              <FormField control={form.control} name={`items.${index}.itemImage`} render={({ field }) => (
                                <FormItem><FormControl><ItemImageField value={field.value ?? ""} onChange={field.onChange} /></FormControl></FormItem>
                              )} />
                            </div>
                          </td>
                          <td className="px-2 py-2">
                            <FormField control={form.control} name={`items.${index}.qty`} render={({ field }) => (
                              <FormItem><FormControl><FormQtyInput value={field.value} onChange={(v) => field.onChange(v)} /></FormControl></FormItem>
                            )} />
                          </td>
                          <td className="px-2 py-2">
                            <FormField control={form.control} name={`items.${index}.uom`} render={({ field }) => (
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
                            )} />
                          </td>
                          <td className="px-2 py-2">
                            <FormField control={form.control} name={`items.${index}.unitPrice`} render={({ field }) => (
                              <FormItem><FormControl><FormAmountInput value={field.value} onChange={(v) => field.onChange(v)} /></FormControl></FormItem>
                            )} />
                          </td>
                          <td className={`px-2 py-2 text-right text-sm font-medium ${isFoc ? "text-amber-600" : "text-muted-foreground"}`}>
                            {formatCurrency(itemAmount)}
                          </td>
                          <td className="px-2 py-2 text-center">
                            <FormField control={form.control} name={`items.${index}.isStockItem`} render={({ field }) => (
                              <FormItem><FormControl>
                                <Checkbox checked={field.value} onCheckedChange={field.onChange} title="Track serials for this item" />
                              </FormControl></FormItem>
                            )} />
                          </td>
                          <td className="px-2 py-2 text-center">
                            <FormField control={form.control} name={`items.${index}.isFoc`} render={({ field }) => (
                              <FormItem className="space-y-0"><FormControl>
                                <Checkbox checked={!!field.value} onCheckedChange={field.onChange} title="Free of Charge — excluded from subtotal, shown in amber" />
                              </FormControl></FormItem>
                            )} />
                          </td>
                          <td className="px-2 py-2">
                            {fields.length > 1 && (
                              <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => remove(index)}>
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            )}
                          </td>
                        </tr>
                      </Fragment>
                    );
                  }), <tr key="trailing-bar" className="group/ins border-0 h-5"><td colSpan={10} className="p-0 overflow-visible"><div className="relative flex items-center justify-center h-5"><div className="absolute inset-x-0 top-1/2 h-px bg-border/40 group-hover/ins:bg-primary/40 transition-colors" /><div className="absolute flex items-center gap-2 opacity-0 group-hover/ins:opacity-100 transition-opacity"><button type="button" onClick={() => append({ type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", uom: "", description: "", qty: 1, unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, itemImage: "" })} className="flex items-center gap-1 text-[10px] text-primary bg-background border border-primary/30 rounded px-2 leading-5 whitespace-nowrap shadow-sm"><Plus className="h-2.5 w-2.5" /> + line item here</button><button type="button" onClick={() => append({ type: "section" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", uom: "", description: "", qty: 1, unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, itemImage: "" })} className="flex items-center gap-1 text-[10px] text-primary bg-background border border-primary/30 rounded px-2 leading-5 whitespace-nowrap shadow-sm"><Layers className="h-2.5 w-2.5" /> + section here</button></div></div></td></tr>]; })()}
                </tbody>
              </table>
            </div>
            )}
            <div className="border-t bg-muted/20 p-4 flex justify-end">
              <div className="w-72 space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Subtotal</span><span>{formatCurrency(subtotal)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">GST ({taxPercent}%)</span><span>{formatCurrency(taxAmount)}</span></div>
                <div className="flex justify-between font-semibold text-base border-t pt-2"><span>Total</span><span>{formatCurrency(totalAmount)}</span></div>
              </div>
            </div>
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
            <Button
              type="button"
 variant="outline"
 onClick={() => setLocation(`/purchase-orders/${id}`)}
            >
              Cancel
            </Button>
            <Button
              type="button"
 variant="outline"
 className="gap-2"
 disabled={updateMutation.isPending}
 onClick={form.handleSubmit(onSubmit, onFormInvalid)}
            >
              {updateMutation.isPending ? "Saving..." : <><Save className="h-4 w-4" />Save Changes</>}
            </Button>
            <Button
              type="button"
 className="gap-2"
 disabled={updateMutation.isPending}
 onClick={form.handleSubmit(async (values) => {
                if (directoryCurrency && values.currency !== directoryCurrency) {
                  setPendingConfirmValues(values);
                  setCurrencyDialogOpen(true);
                  return;
                }
                await doSaveConfirmed(values);
              }, onFormInvalid)}
            >
              <Eye className="h-4 w-4" />
              Save & Preview
            </Button>
          </FormStickyActions>
        </form>
      </Form>

      <CurrencyMismatchDialog
 open={currencyDialogOpen}
 entityName={directoryCurrencyName}
 entityType="vendor"
 defaultCurrency={directoryCurrency}
 selectedCurrency={form.getValues("currency") ?? ""}
 onContinue={async () => {
          setCurrencyDialogOpen(false);
          if (pendingConfirmValues) await doSaveConfirmed(pendingConfirmValues);
          setPendingConfirmValues(null);
        }}
 onRevert={async () => {
          setCurrencyDialogOpen(false);
          if (pendingConfirmValues) {
            const updated = { ...pendingConfirmValues, currency: directoryCurrency };
            form.setValue("currency", directoryCurrency);
            await doSaveConfirmed(updated);
          }
          setPendingConfirmValues(null);
        }}
      />


      <StockItemPickerDialog
 open={stockPickerIndex !== null}
 onOpenChange={(open) => { if (!open) setStockPickerIndex(null); }}
 mode="receive"
        showWarehouse
        requireWarehouse
          onSelect={({ item, qty, warehouseId, warehouseName }: StockItemSelection) => {
            if (stockPickerIndex === null) return;
            form.setValue(`items.${stockPickerIndex}.partNumber`, item.code);
            form.setValue(`items.${stockPickerIndex}.description`, `<p>${item.name}</p>`);
            form.setValue(`items.${stockPickerIndex}.unitPrice`, Number(item.unitPrice) || 0);
            form.setValue(`items.${stockPickerIndex}.uom`, item.uom || "pcs");
            form.setValue(`items.${stockPickerIndex}.isStockItem`, true);
            form.setValue(`items.${stockPickerIndex}.stockItemId`, item.id);
            form.setValue(`items.${stockPickerIndex}.warehouseId`, warehouseId ?? (undefined as any));
            form.setValue(`items.${stockPickerIndex}.warehouseName`, warehouseName || "");
            if (qty && qty > 0) form.setValue(`items.${stockPickerIndex}.qty`, qty);
            setStockPickerIndex(null);
          }}
      />
      <ImportItemsDialog
 open={importOpen}
 onClose={() => setImportOpen(false)}
 onImport={(imported, replace) => {
          const blankItem = { type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", uom: "", description: "", qty: 1, unitPrice: 0, isStockItem: false, itemImage: "" };
          const newItems = imported.map((it) => ({ ...blankItem, partNumber: it.partNumber, description: it.description, qty: it.qty, uom: it.uom, unitPrice: it.unitPrice }));
          if (replace) {
            form.setValue("items", newItems);
          } else {
            for (const item of newItems) append(item);
          }
        }}
      />
      {(savedPo || po) && (
        <PdfPreviewModal
 open={previewOpen}
 onOpenChange={(open) => {
            setPreviewOpen(open);
            if (!open) setLocation(`/purchase-orders`);
          }}
 title={`Purchase Order ${(savedPo || po).poNumber}`}
 generatePdf={(opts) => generatePO_PDF(savedPo || po, selectedCompany, opts)}
 pdfFilename={`${(savedPo || po).poNumber}.pdf`}
 defaultEmailTo={((savedPo || po) as any).vendorContactEmail || ""}
 defaultEmailSubject={`${(savedPo || po).poNumber} for ${(savedPo || po).vendorName} | ${(selectedCompany as any)?.name || "RSV Infotech"}`}
 defaultEmailBody={`Dear ${(savedPo || po).vendorContact || "Sir/Madam"},\n\nPlease find attached our Purchase Order ${(savedPo || po).poNumber}.\n\nKindly acknowledge receipt and confirm acceptance.\n\nThank you.`}
 docInfo={{
            docType: "Purchase Order",
            docNumber: (savedPo || po).poNumber,
            customerName: (savedPo || po).vendorName,
            companyName: (selectedCompany as any)?.name || "RSV Infotech",
            items: (((savedPo || po).items as any[]) || []).filter((i: any) => i.type !== "section"),
            currency: ((savedPo || po) as any).currency || "SGD",
            totalAmount: Number((savedPo || po).totalAmount) || 0,
          }}
 poId={(savedPo || po).id}
        askMarkSentOnClose
        markSentUrl={`/api/purchase-orders/${(savedPo || po).id}/mark-sent`}
 onEmailSent={async (recipients) => {
            await fetch(`/api/purchase-orders/${(savedPo || po).id}/mark-sent`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sentTo: recipients }) });
          }}
 onEdit={() => setPreviewOpen(false)}
        />
      )}
    </div>
  );
}
