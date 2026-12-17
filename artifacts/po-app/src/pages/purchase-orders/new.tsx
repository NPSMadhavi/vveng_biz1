import { FormAmountInput, FormQtyInput } from "@/components/form-qty-input";
import { useDocNav } from "@/lib/doc-nav";
import { blankManpowerLine, emptySalesManpower, ManpowerCustomerExtraFields, ManpowerLineItemsTable, salesManpowerSchema, ManpowerCustomerBillingRatesCard, ManpowerRequirementsCard } from "@/components/manpower-quotation-fields";
import { useState, useEffect, useRef, Fragment } from "react";
import { useForm, useFieldArray, type Resolver } from "react-hook-form";
import type { FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useSearch } from "wouter";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCreatePurchaseOrder, useGetSettings, getGetSettingsQueryKey, getListPurchaseOrdersQueryKey, useGetQuotation, getGetQuotationQueryKey } from "@workspace/api-client-react";
import { invalidateDocumentList } from "@/lib/invalidate-document-lists";
import { invalidateInventoryQueries } from "@/lib/invalidate-inventory";
import { ContactAutocomplete } from "@/components/contact-autocomplete";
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
import { useToast } from "@/hooks/use-toast";
import { useAiAgentFormFill } from "@/hooks/useAiAgentFormFill";
import { useAiAgentFormActions } from "@/hooks/useAiAgentFormActions";
import { Trash2, Save, Eye, Lock, Users, Plus, Layers, AlignCenter, AlignLeft, Package, ArrowLeft, Upload } from "lucide-react";
import { cn, plainText } from "@/lib/utils";
import { isGeneralParty, isManpowerParty } from "@/lib/party-usage";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { generatePO_PDF } from "@/lib/pdf";
import { PaymentTermsSelect } from "@/components/payment-terms-select";
import { QuotationRefSelect } from "@/components/quotation-ref-select";
import { IssueDateField, getToday } from "@/components/issue-date-field";
import { DeliveryDateField } from "@/components/delivery-date-field";
import { PdfPreviewModal } from "@/components/pdf-preview-modal";
import { StockItemPickerDialog, type StockItemSelection } from "@/components/stock-item-picker-dialog";
import { DirectoryPickerButton } from "@/components/directory-picker-button";
import { CurrencyFieldCard } from "@/components/currency-field-card";
import { CurrencyMismatchDialog } from "@/components/currency-mismatch-dialog";
import { ImportItemsDialog } from "@/components/import-items-dialog";
import { useVoucherAttachment } from "@/components/voucher-document-upload";
import { useAuth } from "@/contexts/auth-context";
import { normalizeCurrency, formatCurrency as formatCurrencySafe } from "@/lib/currencies";

const itemSchema = z.object({
  type: z.enum(["item", "section"]).default("item"),
  sectionLabel: z.coerce.string().default(""),
  sectionAlign: z.enum(["left", "center"]).default("left"),
  partNumber: z.coerce.string(),
  uom: z.coerce.string().default(""),
  description: z.coerce.string(),
  qty: z.coerce.number().min(0).default(1),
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
  tax: z.coerce.number().min(0).max(100).default(0),
  manpowerDetails: salesManpowerSchema.optional(),
  items: z.array(itemSchema).min(1, "At least one item is required"),
});

export default function PurchaseOrderNew() {
  const { location, setLocation } = useDocNav();
  const isManpower = location.split("?")[0].startsWith("/manpower/");
  const search = useSearch();
  const urlParams = new URLSearchParams(search);
  const urlQuotationId = urlParams.get("quotationId");
  const urlQtIdNum = urlQuotationId ? Number(urlQuotationId) : null;
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { selectedCompany } = useAuth();
  const [isGenerating, setIsGenerating] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [stockPickerIndex, setStockPickerIndex] = useState<number | null>(null);
  const [savedPo, setSavedPo] = useState<any>(null);
  const [directoryCurrency, setDirectoryCurrency] = useState<string>("");
  const [directoryCurrencyName, setDirectoryCurrencyName] = useState<string>("");
  const [pendingConfirmValues, setPendingConfirmValues] = useState<z.infer<typeof poSchema> | null>(null);
  const [currencyDialogOpen, setCurrencyDialogOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [qtPrefilled, setQtPrefilled] = useState(false);
  const [pqLookupLoading, setPqLookupLoading] = useState(false);
  const lastLoadedPqRef = useRef("");
  const [copiedFromPo, setCopiedFromPo] = useState(
    () => Boolean((window as any).__vedaPrefill?.sourcePoNumber),
  );
  const [isOverseas, setIsOverseas] = useState(false);
  const attachment = useVoucherAttachment();

  const { data: urlSourceQt } = useGetQuotation(urlQtIdNum ?? 0, {
    query: { queryKey: getGetQuotationQueryKey(urlQtIdNum ?? 0), enabled: !!urlQtIdNum },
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
      issueDate: getToday(),
      quoteRefNo: "",
      deliveryAddress: "RSV Infotech Pte. Ltd.\nSingapore",
      deliveryDate: "",
      paymentTerms: "30 Days Net",
      notes: "",
      termsAndConditions: "",
      authorisedSignature: "",
      currency: "SGD",
      isPrivate: false,
      customerId: null,
      customerPoRef: "",
      manpowerDetails: { ...emptySalesManpower, source: "supplier" },
      tax: 0,
      items: [{ partNumber: "", description: "", qty: 1, unitPrice: 0, isStockItem: false, itemImage: "" }],
    },
  });
  useAiAgentFormFill(form);

  // Restore draft when returning from Item Master
  useEffect(() => {
    const draft = sessionStorage.getItem("bizone_po_form_draft");
    if (draft) {
      try {
        form.reset(JSON.parse(draft));
      } catch {}
      sessionStorage.removeItem("bizone_po_form_draft");
    }

    const reopen = sessionStorage.getItem("bizone_stock_picker_reopen");
    const params = new URLSearchParams(window.location.search);
    const createdCode = params.get("createdStockCode");
    if (reopen === "true" || createdCode) {
      sessionStorage.removeItem("bizone_stock_picker_reopen");
      const savedIndex = sessionStorage.getItem("bizone_stock_picker_index");
      setStockPickerIndex(savedIndex != null ? Number(savedIndex) : 0);
    }
  }, []);

  // Save draft whenever stockPickerIndex is selected
  useEffect(() => {
    if (stockPickerIndex !== null) {
      sessionStorage.setItem("bizone_po_form_draft", JSON.stringify(form.getValues()));
      sessionStorage.setItem("bizone_stock_picker_index", String(stockPickerIndex));
    }
  }, [stockPickerIndex]);


  const { fields, append, remove, insert, update } = useFieldArray({
    control: form.control,
    name: "items",
  });

  const createMutation = useCreatePurchaseOrder();
  const { data: settings } = useGetSettings({ query: { queryKey: getGetSettingsQueryKey() } });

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
    return taxable > 0 && taxAmt > 0 ? Math.round((taxAmt / taxable) * 1000) / 10 : 0;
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
      issueDate: current.issueDate || getToday(),
      quoteRefNo: pq.pqNumber || current.quoteRefNo || "",
      deliveryAddress: pq.deliveryAddress || current.deliveryAddress || "",
      deliveryDate: pq.deliveryDate || current.deliveryDate || "",
      paymentTerms: pq.paymentTerms || current.paymentTerms || "30 Days Net",
      notes: pq.notes || current.notes || "",
      currency: pq.currency || current.currency || "SGD",
      isPrivate: false,
      customerId: matchedCustomer?.id ?? (pq.customerId != null ? Number(pq.customerId) : current.customerId ?? null),
      customerPoRef: current.customerPoRef || "",
      tax: taxPctFromDoc(pq),
      manpowerDetails: {
        ...emptySalesManpower,
        source: "supplier",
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
      // List payload may omit full line items — always load detail.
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

  useEffect(() => {
    if (!urlSourceQt || qtPrefilled) return;
    const matchedCustomer = customers.find((c) =>
      String(c.name || "").trim().toLowerCase() === String(urlSourceQt.customerName || "").trim().toLowerCase(),
    );

    form.reset({
      vendorName: "",
      vendorAddress: "",
      vendorContact: "",
      vendorContactEmail: "",
      issueDate: getToday(),
      quoteRefNo: urlSourceQt.qtNumber || "",
      deliveryAddress: form.getValues("deliveryAddress"),
      deliveryDate: urlSourceQt.deliveryDate || "",
      paymentTerms: urlSourceQt.paymentTerms || "30 Days Net",
      notes: urlSourceQt.notes || "",
      termsAndConditions: (urlSourceQt as any).termsAndConditions || "",
      authorisedSignature: (urlSourceQt as any).authorisedSignature || "",
      currency: (urlSourceQt as any).currency || "SGD",
      isPrivate: false,
      customerId: matchedCustomer?.id ?? null,
      customerPoRef: urlSourceQt.qtNumber || "",
      tax: taxPctFromDoc(urlSourceQt),
      manpowerDetails: { ...emptySalesManpower, source: "supplier", ...((urlSourceQt as any).manpowerDetails || {}) },
      items: mapDocItemsToPo((urlSourceQt.items as any[]) ?? []),
    });
    setQtPrefilled(true);
    toast({ title: "Quotation data loaded", description: urlSourceQt.qtNumber });
  }, [urlSourceQt, qtPrefilled, customers, settings, form, toast]);

  // Prefill from AI agent or "Copy to New PO"
  useEffect(() => {
    const prefill = (window as any).__vedaPrefill;
    if (!prefill) return;
    if (prefill.sourcePoNumber) setCopiedFromPo(true);

    const needsCustomerMatch = !prefill.customerId && prefill.customerName && customers.length === 0;
    if (needsCustomerMatch) return;

    (window as any).__vedaPrefill = null;

    const blankPoItem = {
      type: "item" as const,
      sectionLabel: "",
      sectionAlign: "left" as const,
      partNumber: "",
      uom: "",
      description: "",
      qty: 1,
      unitPrice: 0,
      isStockItem: false,
      itemImage: "",
    };

    const matchedCustomer = prefill.customerId
      ? customers.find((c) => c.id === prefill.customerId)
      : customers.find((c) =>
          String(c.name || "").trim().toLowerCase() === String(prefill.customerName || "").trim().toLowerCase(),
        );

    const mappedItems = prefill.items?.length
      ? prefill.items.map((it: any) => (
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
                isStockItem: false,
                itemImage: "",
              }
            : {
                ...blankPoItem,
                partNumber: it.partNumber || "",
                uom: it.uom || "",
                description: it.description || "",
                qty: Number(it.qty) || 1,
                unitPrice: Number(it.unitPrice) || 0,
                itemImage: it.itemImage || "",
              }
        ))
      : [blankPoItem];

    form.reset({
      vendorName: prefill.vendorName || "",
      vendorAddress: prefill.vendorAddress || "",
      vendorContact: prefill.vendorContact || "",
      vendorContactEmail: prefill.vendorContactEmail || "",
      issueDate: getToday(),
      quoteRefNo: prefill.quoteRefNo || "",
      deliveryAddress: prefill.deliveryAddress || form.getValues("deliveryAddress"),
      deliveryDate: prefill.deliveryDate || "",
      paymentTerms: prefill.paymentTerms || "30 Days Net",
      notes: prefill.notes || "",
      termsAndConditions: prefill.termsAndConditions || "",
      authorisedSignature: prefill.authorisedSignature || "",
      currency: prefill.currency || "SGD",
      isPrivate: false,
      customerId: matchedCustomer?.id ?? prefill.customerId ?? null,
      customerPoRef: prefill.customerPoRef || "",
      tax: prefill.tax ?? 0,
      manpowerDetails: { ...emptySalesManpower, source: "supplier", ...(prefill.manpowerDetails || {}) },
      items: mappedItems,
    });

    if (prefill.sourcePoNumber) {
      toast({
        title: "Purchase order copied",
        description: `Data from ${prefill.sourcePoNumber} loaded — save to create a new PO number.`,
      });
    }
  }, [customers, settings, form, toast]);

  const nextPoNumber = (() => {
    if (!settings) return null;
    const prefix = (settings as any).poPrefix ?? "";
    const counter = (parseInt((settings as any).poCounter) || 0) + 1;
    const suffix = (settings as any).poSuffix ?? "";
    return `${prefix}${String(counter)}${suffix}`;
  })();

  useEffect(() => {
    if (!nextPoNumber) return;
    form.setValue("poNumber" as any, nextPoNumber);
  }, [nextPoNumber, form]);

  const items = form.watch("items");
  const taxPercent = isOverseas ? 0 : Number(form.watch("tax") ?? 0);
  const rawCurrency = form.watch("currency") || "SGD";
  const currency = normalizeCurrency(rawCurrency);
  const isPrivate = form.watch("isPrivate");

  useEffect(() => {
    if (isOverseas) form.setValue("tax", 0);
  }, [isOverseas, form]);

  const appendLock = useRef(false);
  useEffect(() => {
    const subscription = form.watch((values, { name }) => {
      if (!name?.startsWith("items.")) return;
      const match = name.match(/^items\.(\d+)\./);
      if (!match) return;
      const changedIndex = parseInt(match[1], 10);
      const allItems = values.items ?? [];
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
        append({ type: "item", sectionLabel: "", sectionAlign: "left", partNumber: "", uom: "", description: "", qty: 1, unitPrice: 0, isStockItem: false, itemImage: "" });
        requestAnimationFrame(() => {
          focused?.focus();
          appendLock.current = false;
        });
      }
    });
    return () => subscription.unsubscribe();
  }, [form, append]);

  const subtotal = items.reduce((sum, item) => {
    if ((item as any).type === "section" || (item as any).isFoc) return sum;
    const disc = Number((item as any).discount) || 0;
    return sum + (Number(item.qty) || 0) * (Number(item.unitPrice) || 0) * (1 - disc / 100);
  }, 0);
  const taxAmount = subtotal * (taxPercent / 100);
  const totalAmount = subtotal + taxAmount;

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

  async function saveDocument(values: z.infer<typeof poSchema>, status: "draft" | "confirmed" = "draft") {
    const filledItems = values.items.filter(
      (item) => (item as any).type === "section"
        ? plainText((item as any).sectionLabel) !== ""
        : (plainText(item.partNumber) !== "" || plainText(item.description) !== "" || (isManpower && Number(item.unitPrice) > 0))
    );
    const realItems = filledItems.filter((item: any) => item.type !== "section");
    if (realItems.length === 0 && !isManpower) {
      toast({ title: "Error", description: "At least one line item is required.", variant: "destructive" });
      return null;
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
    const itemsWithAmount = filledItems.map(item => ({
      ...item,
      partNumber: plainText(item.partNumber),
      description: item.description,
      amount: (item as any).type === "section" || (item as any).isFoc ? 0 : item.qty * item.unitPrice * (1 - (Number((item as any).discount) || 0) / 100),
      isStockItem: item.isStockItem === true || Number((item as any).stockItemId) > 0,
      stockItemId: Number((item as any).stockItemId) > 0 ? Number((item as any).stockItemId) : undefined,
      warehouseId: Number((item as any).warehouseId) > 0 ? Number((item as any).warehouseId) : undefined,
      warehouseName: (item as any).warehouseName || undefined,
    }));

    return new Promise<any>((resolve, reject) => {
      createMutation.mutate(
        { data: (() => { const payload: any = { ...values, items: itemsWithAmount, status, customerId: values.customerId ?? undefined, ...attachment.payload }; payload.manpowerDetails = isManpower ? (payload.manpowerDetails && typeof payload.manpowerDetails === "object" ? payload.manpowerDetails : {}) : null;
      if (isManpower && payload.manpowerDetails && typeof payload.manpowerDetails === "object") {
        payload.manpowerDetails.source = payload.manpowerDetails.source || "supplier";
        payload.manpowerDetails.poDate = payload.issueDate || payload.manpowerDetails.poDate || "";
      } return payload; })() },
        {
          onSuccess: async (data) => {
            // Show the new PO in the list immediately (no manual refresh).
            queryClient.setQueryData(getListPurchaseOrdersQueryKey(), (old: any) =>
              Array.isArray(old) ? [data, ...old.filter((d: any) => d.id !== (data as any)?.id)] : [data],
            );
            resolve(data);
            const invalidateTasks: Promise<void>[] = [
              invalidateDocumentList(queryClient, "purchase-orders"),
            ];
            if (status === "confirmed") {
              invalidateTasks.push(invalidateInventoryQueries(queryClient));
            }
            await Promise.all(invalidateTasks);
          },
          onError: (error: any) => reject(error),
        }
      );
    });
  }

  async function onSaveDraft(values: z.infer<typeof poSchema>) {
    setIsGenerating(true);
    try {
      const data = await saveDocument(values, "draft");
      if (!data) return;
      toast({ title: "Draft saved." });
      setLocation("/purchase-orders");
    } catch (error: any) {
      toast({ title: "Error", description: error?.message || "Failed to save draft.", variant: "destructive" });
    } finally {
      setIsGenerating(false);
    }
  }

  async function onSaveAndPreview(values: z.infer<typeof poSchema>) {
    if (directoryCurrency && values.currency !== directoryCurrency) {
      setPendingConfirmValues(values);
      setCurrencyDialogOpen(true);
      return;
    }
    await doSaveAndPreview(values);
  }

  async function doSaveAndPreview(values: z.infer<typeof poSchema>) {
    setIsGenerating(true);
    try {
      const data = await saveDocument(values, "confirmed");
      if (!data) return;
      setSavedPo(data);
      setPreviewOpen(true);
    } catch (error: any) {
      toast({ title: "Error", description: error?.message || "Failed to save.", variant: "destructive" });
    } finally {
      setIsGenerating(false);
    }
  }

  useAiAgentFormActions({
    onSave: () => { void form.handleSubmit(onSaveDraft, onFormInvalid)(); },
    onPreview: () => { void form.handleSubmit(onSaveAndPreview, onFormInvalid)(); },
    onDownload: () => { void form.handleSubmit(onSaveAndPreview, onFormInvalid)(); },
    onClose: () => { setLocation("/purchase-orders"); },
  });

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <Button
            type="button"
 variant="ghost"
 size="icon"
 onClick={() => setLocation("/purchase-orders")}
 className="h-9 w-9 shrink-0"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#2563EB]">
              {copiedFromPo ? "Copy to New Purchase Order" : "Create Purchase Order"}
            </h1>
          </div>
        </div>
        {nextPoNumber ? (
          <div className="shrink-0 text-right">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">PO Number</p>
            <p className="font-mono text-lg font-semibold text-[#0F172A]">{nextPoNumber}</p>
          </div>
        ) : null}
      </div>

      <Form {...form}>
        <form className="space-y-8">
          <CurrencyFieldCard
            value={currency}
            onChange={(val) => form.setValue("currency", normalizeCurrency(val))}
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
                      <FormControl><Input  {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" /></FormControl>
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
                      <FormControl><Input type="email" {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" /></FormControl>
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
                      <FormControl><Textarea className="resize-none rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" rows={3} {...field} /></FormControl>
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
                <div className="text-sm text-destructive mt-2">{form.formState.errors.items.root.message}</div>
              )}
            </CardHeader>
            {isManpower ? <ManpowerLineItemsTable control={form.control} fields={fields} remove={remove} currency={currency} formatAmount={(v) => formatCurrencySafe(v, currency)} /> : (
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
                            <td colSpan={10} className="px-2 py-2">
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
            <Button type="button" variant="outline" onClick={() => setLocation("/purchase-orders")}>
              Cancel
            </Button>
            <Button
              type="button"
 variant="outline"
 className="gap-2"
 disabled={createMutation.isPending || isGenerating}
 onClick={form.handleSubmit(onSaveDraft, onFormInvalid)}
            >
              <Save className="h-4 w-4" />
              Save as Draft
            </Button>
            <Button
              type="button"
 className="gap-2"
 disabled={createMutation.isPending || isGenerating}
 onClick={form.handleSubmit(onSaveAndPreview, onFormInvalid)}
            >
              {createMutation.isPending || isGenerating ? (
                "Saving..."
              ) : (
                <>
                  <Eye className="h-4 w-4" />
                  Save & Preview
                </>
              )}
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
          if (pendingConfirmValues) await doSaveAndPreview(pendingConfirmValues);
          setPendingConfirmValues(null);
        }}
 onRevert={async () => {
          setCurrencyDialogOpen(false);
          if (pendingConfirmValues) {
            const updated = { ...pendingConfirmValues, currency: directoryCurrency };
            form.setValue("currency", directoryCurrency);
            await doSaveAndPreview(updated);
          }
          setPendingConfirmValues(null);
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
      {savedPo && (
        <PdfPreviewModal
 open={previewOpen}
 onOpenChange={(open) => {
            setPreviewOpen(open);
            if (!open) setLocation(`/purchase-orders`);
          }}
 title={`Purchase Order ${savedPo.poNumber}`}
 generatePdf={(opts) => generatePO_PDF(savedPo, selectedCompany, opts)}
 pdfFilename={`${savedPo.poNumber}.pdf`}
 defaultEmailTo={(savedPo as any).vendorContactEmail || ""}
 defaultEmailSubject={`${savedPo.poNumber} for ${savedPo.vendorName} | ${(selectedCompany as any)?.name || "RSV Infotech"}`}
 defaultEmailBody={`Dear ${savedPo.vendorContact || "Sir/Madam"},\n\nPlease find attached our Purchase Order ${savedPo.poNumber}.\n\nKindly acknowledge receipt and confirm acceptance.\n\nThank you.`}
 docInfo={{
            docType: "Purchase Order",
            docNumber: savedPo.poNumber,
            customerName: savedPo.vendorName,
            companyName: (selectedCompany as any)?.name || "RSV Infotech",
            items: ((savedPo.items as any[]) || []).filter((i: any) => i.type !== "section"),
            currency: (savedPo as any).currency || "SGD",
            totalAmount: Number(savedPo.totalAmount) || 0,
          }}
 poId={savedPo.id}
        askMarkSentOnClose
        markSentUrl={`/api/purchase-orders/${savedPo.id}/mark-sent`}
        onMarkAsSentExternal={async () => {
          setSavedPo((prev: any) => prev ? { ...prev, status: "sent", emailSentTo: "Sent to External" } : prev);
        }}
 onEmailSent={async (recipients) => {
            await fetch(`/api/purchase-orders/${savedPo.id}/mark-sent`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sentTo: recipients }) });
          }}
 onEdit={() => {
            setPreviewOpen(false);
            setLocation(`/purchase-orders/${savedPo.id}/edit`);
          }}
        />
      )}
    </div>
  );
}
