import { OptionalMark } from "@/components/optional-mark";
import { FormAmountInput, FormQtyInput } from "@/components/form-qty-input";
import { useDocNav } from "@/lib/doc-nav";
import { blankManpowerLine, emptyInvoiceManpower, invoiceManpowerSchema, ManpowerInvoiceWorkLocation, ManpowerLineItemsTable, ManpowerCustomerBillingRatesCard, quotationLineAmount } from "@/components/manpower-quotation-fields";
import { useState, useEffect, useRef, Fragment } from "react";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useSearch } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { useCreateInvoice, useGetSettings, getGetSettingsQueryKey, useListPurchaseOrders, getListPurchaseOrdersQueryKey, useGetQuotation, getGetQuotationQueryKey } from "@workspace/api-client-react";
import { invalidateDocumentList } from "@/lib/invalidate-document-lists";
import { invalidateInventoryQueries } from "@/lib/invalidate-inventory";
import { previewRunningNumber } from "@/lib/running-number";
import { ContactAutocomplete } from "@/components/contact-autocomplete";
import { Button } from "@/components/ui/button";
import { FormStickyActions } from "@/components/form-sticky-actions";
import { useVoucherAttachment } from "@/components/voucher-document-upload";
import { DeliveryDateField } from "@/components/delivery-date-field";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { RichTextEditor } from "@/components/ui/rich-text-editor";
import { ItemImageField } from "@/components/item-image-field";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { useAiAgentFormFill } from "@/hooks/useAiAgentFormFill";
import { useAiAgentFormActions } from "@/hooks/useAiAgentFormActions";
import { Trash2, Save, Eye, Lock, Package, Plus, Layers, AlignLeft, AlignCenter, Upload, Sparkles, FileInput, ArrowLeft, X, AlertTriangle, RefreshCw } from "lucide-react";
import { ImportFromPODialog } from "@/components/import-from-po-dialog";
import type { InvoiceImportItem } from "@/components/import-from-po-dialog";
import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";
import { SerialPickerDialog } from "@/components/serial-picker-dialog";
import { StockItemPickerDialog, type StockItemSelection } from "@/components/stock-item-picker-dialog";
import { generateInvoice_PDF } from "@/lib/pdf";
import { deliveryOrderAttachmentNames, deliveryOrderPdfAttachments, invoiceEmailBody, markDeliveryOrdersSent, useInvoiceDeliveryOrders } from "@/lib/invoice-delivery-order-email";
import { PaymentTermsSelect } from "@/components/payment-terms-select";
import { DirectoryPickerButton } from "@/components/directory-picker-button";
import { CurrencyFieldCard } from "@/components/currency-field-card";
import { CurrencyMismatchDialog } from "@/components/currency-mismatch-dialog";
import { IssueDateField, getToday } from "@/components/issue-date-field";
import { PdfPreviewModal, SENT_TO_EXTERNAL } from "@/components/pdf-preview-modal";
import { TimesheetRefSelect } from "@/components/timesheet-ref-select";
import { loadTimesheets, type Timesheet } from "@/pages/manpower/timesheet-store";
import { scaleEntryHours } from "@/operations-8june/lib/timesheet-cpf-consolidation";
import { AiInvoiceDialog, type AiGeneratedInvoice } from "@/components/ai-invoice-dialog";
import { ImportItemsDialog } from "@/components/import-items-dialog";
import { useAuth } from "@/contexts/auth-context";
import { getEffectiveCompanyGstRate, isCompanyGstRegistered } from "@/lib/gst";

const itemSchema = z.object({
  type: z.enum(["item", "section"]).default("item"),
  sectionLabel: z.string().default(""),
  sectionAlign: z.enum(["left", "center"]).default("left"),
  partNumber: z.string(),
  description: z.string(),
  qty: z.coerce.number().min(0).default(1),
  uom: z.string().default(""),
  hours: z.string().optional().default(""),
  unitPrice: z.coerce.number().min(0, "Cannot be negative"),
  discount: z.coerce.number().min(0).max(100).default(0),
  isFoc: z.boolean().default(false),
  isStockItem: z.boolean().default(false),
  stockItemId: z.number().positive().optional(),
  warehouseId: z.number().positive().optional(),
  warehouseName: z.string().optional(),
  batchNo: z.string().optional(),
  expiryDate: z.string().optional(),
  manufacturingDate: z.string().optional(),
  selectedSerials: z.array(z.string()).default([]),
  selectedSerialIds: z.array(z.number()).default([]),
  itemImage: z.string().default(""),
});

import { normalizeCurrency, formatCurrency as formatCurrencySafe, formatExchangeRate } from "@/lib/currencies";

const schema = z.object({
  customerName: z.string().min(1, "Customer name is required"),
  customerAddress: z.string().optional(),
  customerContact: z.string().optional(),
  customerContactEmail: z.string().email("Invalid email").optional().or(z.literal("")),
  deliveryAddress: z.string().optional(),
  issueDate: z.string().optional(),
  deliveryDate: z.string().optional(),
  paymentTerms: z.string().optional(),
  poRefNo: z.string().optional(),
  soNumber: z.string().optional(),
  soId: z.number().optional().nullable(),
  timesheetReferenceNo: z.string().optional(),
  timesheetReferenceId: z.string().optional(),
  salesPerson: z.string().optional(),
  manpowerDetails: invoiceManpowerSchema.optional(),
  notes: z.string().optional(),
  termsAndConditions: z.string().optional(),
  deliveryInstructions: z.string().optional(),
  customerNote: z.string().optional(),
  currency: z.string().default("SGD"),
  tax: z.coerce.number().min(0).max(100).default(9),
  gstTreatment: z.enum(["none", "standard_rated", "zero_rated", "exempt", "out_of_scope"]).default("standard_rated"),
  gstInclusive: z.boolean().default(false),
  discountAmount: z.coerce.number().min(0).default(0),
  isPrivate: z.boolean().default(false),
  items: z.array(itemSchema).min(1, "At least one item is required"),
});

function generateInvoicePreviewPdf(invoice: any, company: any, opts?: { returnBase64?: boolean }) {
  // Match SO / PI: always use the built-in Tax Invoice layout (not report-designer templates).
  return generateInvoice_PDF(invoice, company, undefined, {
    ...opts,
    numberLabel: "Invoice Number",
  });
}

export default function InvoiceNew() {
  const { location, setLocation } = useDocNav();
  const isManpower = location.split("?")[0].startsWith("/manpower/");
  const search = useSearch();
  const qtParams = new URLSearchParams(search);
  const qtId = qtParams.get("qtId");
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { selectedCompany, user } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [savedDoc, setSavedDoc] = useState<any>(null);
  const { data: linkedDos = [] } = useInvoiceDeliveryOrders(
    savedDoc?.id ? { id: savedDoc.id, invNumber: savedDoc.invNumber, soId: savedDoc.soId } : null,
  );
  const [isOverseas, setIsOverseas] = useState(false);
  const [soLookupLoading, setSoLookupLoading] = useState(false);
  const lastLoadedSoRef = useRef<string>("");
  const [directoryCurrency, setDirectoryCurrency] = useState<string>("");
  const [directoryCurrencyName, setDirectoryCurrencyName] = useState<string>("");
  const [customerCreditLimit, setCustomerCreditLimit] = useState<number | null>(null);
  const [pendingConfirmValues, setPendingConfirmValues] = useState<z.infer<typeof schema> | null>(null);
  const [currencyDialogOpen, setCurrencyDialogOpen] = useState(false);
  const [pickerIndex, setPickerIndex] = useState<number | null>(null);
  const [stockPickerIndex, setStockPickerIndex] = useState<number | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [importExcelOpen, setImportExcelOpen] = useState(false);
  const [createDeliveryOrder, setCreateDeliveryOrder] = useState(false);
  const [discountPct, setDiscountPct] = useState(0);
  const [exchangeRate, setExchangeRate] = useState("1.00");
  const [fetchingRate, setFetchingRate] = useState(false);
  const [copiedFromInvoice, setCopiedFromInvoice] = useState(
    () => Boolean((window as any).__ariaPrefill?.sourceInvNumber),
  );

  const allReservedIds = useRef<Set<number>>(new Set());

  async function releaseSerials(ids: number[]) {
    if (ids.length === 0) return;
    try {
      await fetch("/api/stock-serials/release", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ serialIds: ids }),
      });
    } catch { }
  }

  async function reserveSerials(ids: number[], invoiceNumber?: string) {
    if (ids.length === 0) return;
    try {
      await fetch("/api/stock-serials/reserve", {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          serialIds: ids,
          invoiceNumber: invoiceNumber || nextInvNumber || "PENDING",
          reservedByUser: (user as any)?.username || "unknown",
        }),
      });
    } catch { }
  }

  useEffect(() => {
    const handleBeforeUnload = () => {
      const ids = Array.from(allReservedIds.current);
      if (ids.length > 0) {
        navigator.sendBeacon("/api/stock-serials/release", new Blob([JSON.stringify({ serialIds: ids })], { type: "application/json" }));
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      const ids = Array.from(allReservedIds.current);
      releaseSerials(ids);
    };
  }, []);

  const { data: settings } = useGetSettings({ query: { queryKey: getGetSettingsQueryKey() } });
  const attachment = useVoucherAttachment();
  const qtIdNum = qtId ? Number(qtId) : null;
  const { data: sourceQt } = useGetQuotation(qtIdNum ?? 0, {
    query: { queryKey: getGetQuotationQueryKey(qtIdNum ?? 0), enabled: !!qtIdNum },
  });

  const blankInvItem = { type: "item" as const, sectionLabel: "", partNumber: "", description: "", qty: 1, hours: "", uom: isManpower ? "Hourly" : "", unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, selectedSerials: [], selectedSerialIds: [], itemImage: "" };

  const form = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      customerName: qtParams.get("customer") || "", customerAddress: "", customerContact: "", customerContactEmail: "",
      issueDate: getToday(), deliveryDate: "", paymentTerms: "30 Days Net", poRefNo: "", soNumber: "", soId: null, timesheetReferenceNo: "", timesheetReferenceId: "", notes: "",
      termsAndConditions: "", deliveryInstructions: "", customerNote: "",
      currency: "SGD",
      tax: 0,
      gstTreatment: "standard_rated",
      gstInclusive: false,
      discountAmount: 0,
      isPrivate: false,
      manpowerDetails: { ...emptyInvoiceManpower },
      items: [blankInvItem],
    },
  });

  useAiAgentFormFill(form);

  const appliedDefaultGst = useRef(false);
  useEffect(() => {
    if (!settings || appliedDefaultGst.current) return;
    appliedDefaultGst.current = true;
    if (isOverseas) return;
    form.setValue("tax", getEffectiveCompanyGstRate(selectedCompany, settings));
  }, [settings, isOverseas, selectedCompany]);

  useEffect(() => {
    if (!isCompanyGstRegistered(selectedCompany)) form.setValue("tax", 0);
  }, [selectedCompany]);

  useEffect(() => {
    if (isOverseas) form.setValue("tax", 0);
  }, [isOverseas]);

  useEffect(() => {
    if (!sourceQt) return;
    const qtItems = (sourceQt.items as any[]) ?? [];
    form.reset({
      customerName: sourceQt.customerName || "",
      customerAddress: (sourceQt as any).customerAddress || "",
      customerContact: (sourceQt as any).customerContact || "",
      customerContactEmail: (sourceQt as any).customerContactEmail || "",
      issueDate: getToday(),
      deliveryDate: (sourceQt as any).deliveryDate || "",
      paymentTerms: (sourceQt as any).paymentTerms || "30 Days Net",
      poRefNo: "",
      soNumber: "",
      soId: null,
      timesheetReferenceNo: "",
      timesheetReferenceId: "",
      notes: (sourceQt as any).notes || "",
      termsAndConditions: (sourceQt as any).termsAndConditions || "",
      deliveryInstructions: (sourceQt as any).deliveryInstructions || "",
      customerNote: (sourceQt as any).customerNote || "",
      currency: (sourceQt as any).currency || "SGD",
      tax: (() => {
        const sub = Number((sourceQt as any).subtotal) || 0;
        const disc = Number((sourceQt as any).discountAmount) || 0;
        const taxAmt = Number((sourceQt as any).tax) || 0;
        const taxable = sub - disc;
        if (!isCompanyGstRegistered(selectedCompany)) return 0;
        if (taxable > 0 && taxAmt > 0) return Math.round((taxAmt / taxable) * 1000) / 10;
        return getEffectiveCompanyGstRate(selectedCompany, settings);
      })(),
      discountAmount: Number((sourceQt as any).discountAmount ?? 0),
      isPrivate: false,
      manpowerDetails: {
        ...emptyInvoiceManpower,
        ...((sourceQt as any).manpowerDetails || {}),
        workLocation: (sourceQt as any).manpowerDetails?.workLocation || "",
      },
      items: qtItems.length > 0
        ? qtItems.map((it: any) => ({
            ...blankInvItem,
            type: it.type || "item",
            sectionLabel: it.sectionLabel || "",
            partNumber: it.partNumber || "",
            description: it.description || "",
            qty: Number(it.qty) || 1,
            hours: it.hours != null ? String(it.hours) : "",
            uom: it.uom || "",
            unitPrice: Number(it.unitPrice) || 0,
            discount: Number(it.discount) || 0,
            isFoc: !!it.isFoc,
            itemImage: it.itemImage || "",
          }))
        : [blankInvItem],
    });
  }, [sourceQt]);

  function handleAiApply(data: AiGeneratedInvoice) {
    const blankItem = { type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, hours: "", uom: "", unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, selectedSerials: [], selectedSerialIds: [], itemImage: "" };
    form.reset({
      customerName: data.customerName || "",
      customerAddress: data.customerAddress || "",
      customerContact: data.customerContact || "",
      customerContactEmail: data.customerContactEmail || "",
      currency: data.currency || "SGD",
      paymentTerms: data.paymentTerms || "30 Days Net",
      notes: data.notes || "",
      issueDate: getToday(),
      deliveryDate: "",
      tax: getEffectiveCompanyGstRate(selectedCompany, settings),
      discountAmount: Number(data.discountAmount) || 0,
      poRefNo: "",
      isPrivate: false,
      items: data.items?.length
        ? data.items.map(it => ({ ...blankItem, partNumber: it.partNumber || "", description: it.description || "", qty: Number(it.qty) || 1, uom: it.uom || "", unitPrice: Number(it.unitPrice) || 0 }))
        : [blankItem],
    });
  }

  // Prefill from AI agent or "Copy to New Invoice"
  useEffect(() => {
    const prefill = (window as any).__ariaPrefill;
    if (!prefill) return;
    (window as any).__ariaPrefill = null;

    const blankItem = {
      type: "item" as const,
      sectionLabel: "",
      sectionAlign: "left" as const,
      partNumber: "",
      description: "",
      qty: 1,
      uom: "",
      unitPrice: 0,
      discount: 0,
      isFoc: false,
      isStockItem: false,
      selectedSerials: [],
      selectedSerialIds: [],
      itemImage: "",
    };

    const mappedItems = prefill.items?.length
      ? prefill.items.map((it: any) => (
          it.type === "section"
            ? {
                type: "section" as const,
                sectionLabel: it.sectionLabel || "",
                sectionAlign: (it.sectionAlign || "left") as "left" | "center",
                partNumber: "",
                description: "",
                qty: 1,
                uom: "",
                unitPrice: 0,
                discount: 0,
                isFoc: false,
                isStockItem: false,
                selectedSerials: [],
                selectedSerialIds: [],
                itemImage: "",
              }
            : {
                ...blankItem,
                partNumber: it.partNumber || "",
                description: it.description || "",
                qty: Number(it.qty) || 1,
                hours: it.hours != null ? String(it.hours) : "",
                uom: it.uom || "",
                unitPrice: Number(it.unitPrice) || 0,
                discount: Number(it.discount) || 0,
                isFoc: !!it.isFoc,
                itemImage: it.itemImage || "",
              }
        ))
      : [blankItem];

    form.reset({
      customerName: prefill.customerName || "",
      customerAddress: prefill.customerAddress || "",
      customerContact: prefill.customerContact || "",
      customerContactEmail: prefill.customerContactEmail || "",
      deliveryAddress: prefill.deliveryAddress || "",
      currency: prefill.currency || "SGD",
      paymentTerms: prefill.paymentTerms || "30 Days Net",
      poRefNo: prefill.poRefNo || "",
      salesPerson: prefill.salesPerson || "",
      manpowerDetails: {
        ...emptyInvoiceManpower,
        ...(prefill.manpowerDetails || {}),
        workLocation: prefill.manpowerDetails?.workLocation || prefill.workLocation || "",
      },
      notes: prefill.notes || "",
      termsAndConditions: prefill.termsAndConditions || "",
      deliveryInstructions: prefill.deliveryInstructions || "",
      customerNote: prefill.customerNote || "",
      issueDate: getToday(),
      deliveryDate: prefill.deliveryDate || "",
      tax: prefill.tax ?? settings?.gstRate ?? 9,
      discountAmount: prefill.discountAmount ?? 0,
      isPrivate: false,
      items: mappedItems,
    });

    if (prefill.discountPct > 0) setDiscountPct(prefill.discountPct);
    if (prefill.tax === 0) setIsOverseas(true);

    if (prefill.sourceInvNumber) {
      setCopiedFromInvoice(true);
      toast({
        title: "Invoice copied",
        description: `Data from ${prefill.sourceInvNumber} loaded — save to create a new invoice number.`,
      });
    }
  }, []);

  const { fields, append, remove, insert } = useFieldArray({ control: form.control, name: "items" });
  const normalizeDocNo = (value: string) => String(value || "").trim().toUpperCase().replace(/\s+/g, "");

  const mapSoItems = (soItems: any[]) =>
    soItems.map((it: any) => ({
      type: it.type || "item",
      sectionLabel: it.sectionLabel || "",
      sectionAlign: it.sectionAlign || "left",
      partNumber: it.partNumber || "",
      description: it.description || "",
      qty: Number(it.qty) || 1,
      hours: it.hours != null ? String(it.hours) : "",
      uom: it.uom || "",
      unitPrice: Number(it.unitPrice) || 0,
      discount: Number(it.discount) || 0,
      isFoc: !!it.isFoc,
      isStockItem: !!it.isStockItem,
      stockItemId: it.stockItemId ? Number(it.stockItemId) : undefined,
      warehouseId: it.warehouseId ? Number(it.warehouseId) : undefined,
      warehouseName: it.warehouseName || "",
      batchNo: it.batchNo || "",
      expiryDate: it.expiryDate || "",
      manufacturingDate: it.manufacturingDate || "",
      selectedSerials: Array.isArray(it.selectedSerials) ? it.selectedSerials : [],
      selectedSerialIds: Array.isArray(it.selectedSerialIds) ? it.selectedSerialIds : [],
      itemImage: it.itemImage || "",
    }));

  const loadSalesOrderByRef = async (raw: string, opts?: { force?: boolean; preserveItems?: boolean }) => {
    const key = normalizeDocNo(raw);
    if (!key || soLookupLoading) return;
    if (!opts?.force && lastLoadedSoRef.current === key) return;
    setSoLookupLoading(true);
    try {
      const listRes = await fetch("/api/sales-orders", { credentials: "include" });
      if (!listRes.ok) throw new Error("Failed to load sales orders");
      const listJson = await listRes.json();
      const rows = Array.isArray(listJson) ? listJson : [];
      const match = rows.find((row: any) => normalizeDocNo(row.soNumber) === key)
        || rows.find((row: any) => normalizeDocNo(row.soNumber).endsWith(key));
      if (!match?.id) {
        toast({ title: "Sales Order not found", description: `No sales order matches \"${raw.trim()}\"`, variant: "destructive" });
        return;
      }
      const detailRes = await fetch(`/api/sales-orders/${match.id}`, { credentials: "include" });
      if (!detailRes.ok) throw new Error("Failed to load sales order details");
      const so = await detailRes.json();
      const soItems = (so.items as any[]) ?? [];
      const sub = Number(so.subtotal) || 0;
      const disc = Number(so.discountAmount) || 0;
      const taxAmt = Number(so.tax) || 0;
      const taxable = sub - disc;
      const taxPct = taxable > 0 && taxAmt > 0
        ? Math.round((taxAmt / taxable) * 1000) / 10
        : (Number(form.getValues("tax")) || 9);
      const current = form.getValues();
      form.reset({
        ...current,
        customerName: so.customerName || current.customerName,
        customerAddress: so.customerAddress || current.customerAddress,
        customerContact: so.customerContact || current.customerContact,
        customerContactEmail: so.customerContactEmail || current.customerContactEmail,
        deliveryAddress: so.deliveryAddress || current.deliveryAddress,
        deliveryDate: so.deliveryDate || current.deliveryDate,
        paymentTerms: so.paymentTerms || current.paymentTerms,
        notes: so.notes || current.notes,
        termsAndConditions: so.termsAndConditions || current.termsAndConditions,
        deliveryInstructions: so.deliveryInstructions || current.deliveryInstructions,
        customerNote: so.customerNote || current.customerNote,
        currency: so.currency || current.currency,
        tax: isCompanyGstRegistered(selectedCompany) ? taxPct : 0,
        discountAmount: disc,
        soNumber: so.soNumber || raw.trim(),
        soId: Number(so.id) || null,
        poRefNo: current.poRefNo,
        manpowerDetails: {
          ...(current.manpowerDetails as any || {}),
          ...(so.manpowerDetails || {}),
          timesheetReferenceNo: current.timesheetReferenceNo || (current.manpowerDetails as any)?.timesheetReferenceNo || "",
          timesheetReferenceId: current.timesheetReferenceId || (current.manpowerDetails as any)?.timesheetReferenceId || "",
        },
        timesheetReferenceNo: current.timesheetReferenceNo || (current.manpowerDetails as any)?.timesheetReferenceNo || "",
        timesheetReferenceId: current.timesheetReferenceId || (current.manpowerDetails as any)?.timesheetReferenceId || "",
        items: opts?.preserveItems ? current.items : (soItems.length > 0 ? mapSoItems(soItems) : current.items),
      });
      if (disc > 0 && sub > 0) setDiscountPct(parseFloat((disc / sub * 100).toFixed(2)));
      if (taxPct === 0) setIsOverseas(true);
      else setIsOverseas(false);
      lastLoadedSoRef.current = normalizeDocNo(so.soNumber || key);
      toast({ title: "Sales Order loaded", description: so.soNumber });
    } catch (err: any) {
      toast({ title: "Could not load sales order", description: err?.message || "Try again", variant: "destructive" });
    } finally {
      setSoLookupLoading(false);
    }
  };

  const loadTimesheetByRef = async (raw: string, sheet?: Timesheet) => {
    const key = normalizeDocNo(raw);
    if (!key) return;
    const companyId = selectedCompany?.id ?? null;
    const companySheets = loadTimesheets().filter((row) => row.side === "customer" && row.companyId === companyId);
    const found = sheet || companySheets.find((row) => normalizeDocNo(row.timesheetNo) === key)
      || companySheets.find((row) => normalizeDocNo(row.timesheetNo).endsWith(key));
    if (!found) {
      toast({ title: "Timesheet not found", description: `No timesheet matches "${raw.trim()}"`, variant: "destructive" });
      return;
    }
    const current = form.getValues();
    const md = {
      ...(current.manpowerDetails as any || {}),
      workLocation: found.workLocation || (current.manpowerDetails as any)?.workLocation || "",
    };
    const billing = Number(String(found.billingRate || "").replace(/[^0-9.]/g, "")) || 0;
    const otRate = Number(String(found.otBillingRate || "").replace(/[^0-9.]/g, "")) || (billing > 0 ? billing * 1.5 : 0);
    const entries = Array.isArray(found.entries) && found.entries.length > 0
      ? found.entries
      : [{
          normalHours: found.normalHours,
          overtimeHours: found.overtimeHours,
          dayType: found.dayType,
          employeeId: found.employeeId,
          employeeLabel: found.employeeLabel,
        }];
    let employees: any[] = [];
    try {
      const employeesRes = await fetch("/api/employees", { credentials: "include" });
      if (!employeesRes.ok) throw new Error("Failed to load employee details");
      const employeeData = await employeesRes.json();
      employees = Array.isArray(employeeData) ? employeeData : [];
    } catch (err: any) {
      toast({
        title: "Employee details could not be loaded",
        description: err?.message || "Timesheet employee names will be used instead.",
        variant: "destructive",
      });
    }

    const employeesById = new Map<string, any>();
    for (const employee of employees) {
      if (employee.id != null) employeesById.set(String(employee.id), employee);
      if (employee.employeeId) employeesById.set(String(employee.employeeId), employee);
    }
    const billingGroups = new Map<string, {
      designation: string;
      employeeIds: Set<string>;
      employeeNames: Set<string>;
      hours: number;
    }>();
    for (const [index, entry] of (entries as any[]).entries()) {
      const ids = String(entry.employeeId || "").split(",").map((id) => id.trim()).filter(Boolean);
      const labels = String(entry.employeeLabel || "").split(",").map((label) => label.trim()).filter(Boolean);
      const people = ids.length ? ids : [labels[0] || `employee-${index}`];
      const scaled = scaleEntryHours({
        workFrom: entry.workFrom ?? found.workFrom,
        workTo: entry.workTo ?? found.workTo,
        workDate: entry.workDate ?? found.workDate,
        dayType: entry.dayType ?? found.dayType,
        normalHours: entry.normalHours ?? found.normalHours,
        overtimeHours: entry.overtimeHours ?? found.overtimeHours,
        days: entry.days,
      });

      people.forEach((personId, personIndex) => {
        const employee = employeesById.get(personId);
        const label = labels[personIndex] || labels[0] || "";
        const employeeName = String(employee?.name || label.split(/—|–/).pop()?.trim() || personId);
        const designation = String(employee?.designation || employeeName || "General").trim();
        const groupKey = designation.toLowerCase();
        const group = billingGroups.get(groupKey) || {
          designation,
          employeeIds: new Set<string>(),
          employeeNames: new Set<string>(),
          hours: 0,
        };
        group.employeeIds.add(personId);
        group.employeeNames.add(employeeName);
        // Normal hours only in designation rows; OT / Rest / PH added as separate lines below
        group.hours += scaled.normal / people.length;
        billingGroups.set(groupKey, group);
      });
    }
    const workersByType = {
      normal: new Set<string>(),
      ot15: new Set<string>(),
      ot20: new Set<string>(),
      restDay: new Set<string>(),
      publicHoliday: new Set<string>(),
    };
    const classified = { normal: 0, ot15: 0, ot20: 0, restDay: 0, publicHoliday: 0 };
    for (const entry of entries as any[]) {
      const workerKey = String(entry.employeeId || entry.employeeLabel || found.employeeId || found.employeeLabel || "worker").trim();
      const hours = scaleEntryHours({
        workFrom: entry.workFrom ?? found.workFrom,
        workTo: entry.workTo ?? found.workTo,
        workDate: entry.workDate ?? found.workDate,
        dayType: entry.dayType,
        normalHours: entry.normalHours,
        overtimeHours: entry.overtimeHours,
        days: entry.days,
      });
      classified.normal += hours.normal;
      classified.ot15 += hours.ot15;
      classified.ot20 += hours.ot20;
      classified.restDay += hours.restDay;
      classified.publicHoliday += hours.publicHoliday;
      if (hours.normal > 0) workersByType.normal.add(workerKey);
      if (hours.ot15 > 0) workersByType.ot15.add(workerKey);
      if (hours.ot20 > 0) workersByType.ot20.add(workerKey);
      if (hours.restDay > 0) workersByType.restDay.add(workerKey);
      if (hours.publicHoliday > 0) workersByType.publicHoliday.add(workerKey);
    }
    const round2 = (n: number) => Math.round(n * 100) / 100;
    const ot20Rate = otRate > 0 ? Math.round(otRate * (2 / 1.5) * 100) / 100 : 0;
    const nextItems: any[] = [];
    if (isManpower) {
      const pushLine = (designation: string, hours: number, rate: number, workerCount: number) => {
        if (hours <= 0) return;
        const line = blankManpowerLine({
          designation,
          workers: String(Math.max(1, workerCount)),
          hours: String(round2(hours)),
          billingType: "Hourly",
          customerRate: rate > 0 ? String(rate) : "",
        });
        nextItems.push({ ...line, amount: quotationLineAmount(line), hours: String(round2(hours)) });
      };
      pushLine("Normal Hours", classified.normal, billing, workersByType.normal.size);
      pushLine("OT 1.5x", classified.ot15, otRate, workersByType.ot15.size);
      pushLine("OT 2.0x", classified.ot20, ot20Rate || otRate, workersByType.ot20.size);
      pushLine("Rest Day", classified.restDay, otRate, workersByType.restDay.size);
      pushLine("Public Holiday", classified.publicHoliday, otRate, workersByType.publicHoliday.size);
    }

        md.timesheetReferenceNo = found.timesheetNo || raw.trim();
    md.timesheetReferenceId = found.id;
    form.setValue("timesheetReferenceNo", found.timesheetNo || raw.trim(), { shouldDirty: true });
    form.setValue("timesheetReferenceId", found.id, { shouldDirty: true });
    if (found.partyName) form.setValue("customerName", found.partyName, { shouldDirty: true });
    form.setValue("manpowerDetails", md, { shouldDirty: true });
    if (nextItems.length > 0) {
      form.setValue("items", nextItems, { shouldDirty: true, shouldValidate: true });
    }

    if (found.poReference) {
      await loadSalesOrderByRef(found.poReference, { force: true, preserveItems: true });
    } else {
      toast({ title: "Timesheet loaded", description: found.timesheetNo });
    }

    const currentMd = form.getValues("manpowerDetails") as any;
    const currentRates = Array.isArray(currentMd?.customerBillingRates) ? currentMd.customerBillingRates : [];
    const rateByDesignation = new Map<string, string>();
    for (const row of currentRates) {
      const designation = String(row?.designation || "").trim().toLowerCase();
      const rate = String(row?.rate ?? "").trim();
      if (designation && rate) rateByDesignation.set(designation, rate);
    }
    const invoiceEmployees = new Set<string>();
    const invoiceEmployeeNames = new Set<string>();
    const customerBillingRates: Array<{ designation: string; workers: string; hours: string; rate: string }> = [];
    for (const group of billingGroups.values()) {
      if (group.hours <= 0) continue;
      group.employeeIds.forEach((id) => invoiceEmployees.add(id));
      group.employeeNames.forEach((name) => invoiceEmployeeNames.add(name));
      const rate = rateByDesignation.get(group.designation.toLowerCase()) || (billing > 0 ? String(billing) : "");
      const headcount = Math.max(1, group.employeeIds.size || group.employeeNames.size);
      customerBillingRates.push({
        designation: group.designation,
        workers: String(headcount),
        hours: String(round2(group.hours / headcount)),
        rate,
      });
    }
    // Auto-show OT / Rest / Public Holiday in Customer Billing Rates when timesheet has those hours
    const pushBillingCategory = (designation: string, hours: number, rate: number, workerCount: number) => {
      if (hours <= 0) return;
      const headcount = Math.max(1, workerCount);
      customerBillingRates.push({
        designation,
        workers: String(headcount),
        hours: String(round2(hours / headcount)),
        rate: rate > 0 ? String(rate) : "",
      });
    };
    pushBillingCategory("OT 1.5x", classified.ot15, otRate, workersByType.ot15.size);
    pushBillingCategory("OT 2.0x", classified.ot20, ot20Rate || otRate, workersByType.ot20.size);
    pushBillingCategory("Rest Day", classified.restDay, otRate, workersByType.restDay.size);
    pushBillingCategory("Public Holiday", classified.publicHoliday, otRate, workersByType.publicHoliday.size);
    const timesheetSnapshot = {
      timesheetNo: found.timesheetNo || raw.trim(),
      workFrom: found.workFrom || found.workDate || "",
      workTo: found.workTo || found.workDate || "",
      workLocation: found.workLocation || "",
      entries: (entries as any[]).map((entry) => ({
        employeeId: String(entry.employeeId || ""),
        employeeLabel: String(entry.employeeLabel || found.employeeLabel || ""),
        workDate: String(entry.workDate || found.workDate || ""),
        workFrom: String(entry.workFrom || found.workFrom || found.workDate || ""),
        workTo: String(entry.workTo || found.workTo || found.workDate || ""),
        workLocation: String(entry.workLocation || found.workLocation || ""),
        timeIn: String(entry.timeIn || found.timeIn || ""),
        timeOut: String(entry.timeOut || found.timeOut || ""),
        days: entry.days,
        normalHours: String(entry.normalHours ?? found.normalHours ?? "0"),
        overtimeHours: String(entry.overtimeHours ?? found.overtimeHours ?? "0"),
        dayType: String(entry.dayType || found.dayType || ""),
      })),
    };
    form.setValue("manpowerDetails", {
      ...(currentMd || {}),
      workLocation: found.workLocation || currentMd?.workLocation || "",
      employeeIds: Array.from(invoiceEmployees).map(Number).filter((id) => Number.isFinite(id) && id > 0),
      employeeNames: Array.from(invoiceEmployeeNames).join(", "),
      workers: String(invoiceEmployeeNames.size || invoiceEmployees.size),
      designation: customerBillingRates.map((row) => row.designation).join(", "),
      customerBillingRates,
      timesheetReferenceNo: found.timesheetNo || raw.trim(),
      timesheetReferenceId: found.id,
      timesheetSnapshot,
    }, { shouldDirty: true });
    form.setValue("manpowerDetails.customerBillingRates", customerBillingRates, { shouldDirty: true });
    if (nextItems.length > 0) {
      form.setValue("items", nextItems, { shouldDirty: true, shouldValidate: true });
    }
  };

  const createMutation = useCreateInvoice();

  const nextInvNumber = settings
    ? previewRunningNumber((settings as any).invPrefix ?? "", (settings as any).invCounter, (settings as any).invSuffix ?? "")
    : null;

  const items = form.watch("items");
  const gstTreatment = form.watch("gstTreatment") || "standard_rated";
  const gstInclusive = !!form.watch("gstInclusive");
  const taxPercent = !isCompanyGstRegistered(selectedCompany) || isOverseas || gstTreatment !== "standard_rated"
    ? 0
    : Number(form.watch("tax") ?? 0);

  const [importPOOpen, setImportPOOpen] = useState(false);
  function handleImportFromPO(imported: InvoiceImportItem[]) {
    if (!imported.length) return;
    const current = form.getValues("items");
    const allBlank = current.every(i => !i.description?.trim());
    if (allBlank) {
      form.setValue("items", imported as any);
    } else {
      const last = current[current.length - 1];
      const trailingBlank = last && !last.description?.trim();
      form.setValue("items", [...(trailingBlank ? current.slice(0, -1) : current), ...(imported as any)]);
    }
  }

  const appendLock = useRef(false);
  useEffect(() => {
    const sub = form.watch((values, { name }) => {
      if (!name?.startsWith("items.")) return;
      const match = name.match(/^items\.(\d+)\./);
      if (!match) return;
      const idx = parseInt(match[1], 10);
      const allItems = values.items ?? [];
      if (idx !== allItems.length - 1) return;
      const last = allItems[idx];
      if (!last) return;
      const descText = String(last.description || "").replace(/<[^>]*>/g, "").trim();
      const isEmpty =
        (!last.partNumber || String(last.partNumber).trim() === "") &&
        descText === "" &&
        (Number(last.unitPrice) === 0) && (Number(last.qty) <= 1);
      if ((last as any).type === "section") return;
      if (!isEmpty && !appendLock.current) {
        appendLock.current = true;
        const focused = document.activeElement as HTMLElement | null;
        append({ type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, hours: "", uom: "", unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, selectedSerials: [], selectedSerialIds: [], itemImage: "" });
        requestAnimationFrame(() => { focused?.focus(); appendLock.current = false; });
      }
    });
    return () => sub.unsubscribe();
  }, [form, append]);

  const rawCurrency = form.watch("currency") || "SGD";
  const currency = normalizeCurrency(rawCurrency);
  const issueDate = form.watch("issueDate") || getToday();

  const fetchExchangeRate = async (curr: string, date: string, isManual = false) => {
    if (curr === "SGD") {
      setExchangeRate("1.00");
      if (isManual) {
        toast({ title: "SGD Currency", description: "SGD is the base currency (rate: 1.00)." });
      }
      return;
    }
    setFetchingRate(true);
    try {
      const res = await fetch(`/api/exchange-rate?currency=${curr}&date=${date}`, { credentials: "include" });
      if (res.ok) {
        const data = await res.json();
        const formatted = formatExchangeRate(data.rateSGD);
        setExchangeRate(formatted);
        if (isManual) {
          toast({
            title: "Exchange Rate Updated",
            description: `1 ${curr} = ${formatted} SGD`,
          });
        }
      } else {
        const err = await res.json().catch(() => ({}));
        if (isManual) {
          toast({
            variant: "destructive",
            title: "Rate fetch failed",
            description: err.error || "Could not retrieve exchange rate. Please enter manually.",
          });
        }
      }
    } catch {
      if (isManual) {
        toast({
          variant: "destructive",
          title: "Network error",
          description: "Could not reach exchange rate service. Please enter rate manually.",
        });
      }
    } finally {
      setFetchingRate(false);
    }
  };

  useEffect(() => {
    if (currency !== "SGD") fetchExchangeRate(currency, issueDate);
    if (currency === "SGD") setExchangeRate("1.00");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currency, issueDate]);

  async function applyCustomerCurrency(customerName: string) {
    try {
      const res = await fetch("/api/customers", { credentials: "include" });
      if (!res.ok) return;
      const list = await res.json();
      const match = (list || []).find((x: any) => (x.name || "").toLowerCase().trim() === customerName.toLowerCase().trim());
      if (match?.currency) {
        form.setValue("currency", match.currency);
        setDirectoryCurrency(match.currency);
        setDirectoryCurrencyName(match.name);
      }
      if (match?.creditLimitEnabled && match?.creditLimit != null && match.creditLimit !== "") {
        const n = Number(match.creditLimit);
        setCustomerCreditLimit(Number.isFinite(n) && n >= 0 ? n : null);
      } else {
        setCustomerCreditLimit(null);
      }
    } catch { /* ignore */ }
  }

  const subtotal = items.reduce((s, i) => ((i as any).type === "section" || (i as any).isFoc) ? s : s + quotationLineAmount(i), 0);
  const discountAmt = form.watch("discountAmount") || 0;
  const taxableAmount = subtotal - discountAmt;
  useEffect(() => {
    if (discountPct > 0) form.setValue("discountAmount", parseFloat((subtotal * discountPct / 100).toFixed(2)));
  }, [subtotal]);
  const taxAmount = taxPercent > 0 && gstInclusive
    ? +(taxableAmount * taxPercent / (100 + taxPercent)).toFixed(2)
    : taxableAmount * (taxPercent / 100);
  const totalAmount = gstInclusive && taxPercent > 0 ? taxableAmount : taxableAmount + taxAmount;
  const creditLimitExceeded = customerCreditLimit != null && totalAmount > customerCreditLimit;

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
    if (isSubmitting) return;
    setIsSubmitting(true);
    // Manpower: invoice amounts come from Customer Billing Rates (workers × hours × rate)
    const billingRateRows = isManpower
      ? (((values.manpowerDetails as any)?.customerBillingRates as any[]) || []).filter(
          (r) => String(r?.designation || "").trim() && (Number(r?.rate) || 0) > 0,
        )
      : [];
    const filledItems = billingRateRows.length > 0
      ? billingRateRows.map((r) => {
          const workers = Math.max(1, Number(r.workers) || 1);
          const hoursText = r?.hours == null || r?.hours === "" ? "1" : String(r.hours);
          const hours = Number(hoursText) || 0;
          const rate = Number(r.rate) || 0;
          const line = blankManpowerLine({
            designation: String(r.designation || "").trim(),
            workers: String(workers),
            hours: String(Math.round(workers * hours * 100) / 100), // total hours for Hourly amount = hours × rate
            billingType: "Hourly",
            customerRate: String(rate),
          });
          return { ...line, amount: quotationLineAmount(line) };
        })
      : values.items.filter(i =>
          (i as any).type === "section"
            ? ((i as any).sectionLabel || "").trim() !== ""
            : (i.partNumber || "").replace(/<[^>]*>/g, "").trim() !== "" || (i.description || "").replace(/<[^>]*>/g, "").trim() !== "" || (isManpower && Number(i.unitPrice) > 0)
        );
    const realItems = filledItems.filter((i: any) => i.type !== "section");
    if (realItems.length === 0) {
      toast({ title: "Error", description: "At least one line item is required.", variant: "destructive" });
      setIsSubmitting(false);
      return;
    }
    const itemsWithAmount = filledItems.map(i => {
      if ((i as any).type === "section") return { type: "section" as const, sectionLabel: (i as any).sectionLabel || "", sectionAlign: (i as any).sectionAlign || "left", partNumber: "", description: "", qty: 1, hours: "", uom: "", unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, selectedSerials: [], selectedSerialIds: [], itemImage: "" };
      const disc = Number(i.discount) || 0;
      const qty = Number(i.qty) || 0;
      const partNumber = (i.partNumber || "").replace(/<[^>]*>/g, "").trim();
      const stockItemId = Number((i as any).stockItemId);
      const warehouseId = Number((i as any).warehouseId);
      return {
        ...i,
        qty,
        partNumber,
        discount: disc,
        isFoc: !!(i as any).isFoc,
        isStockItem: !!(i as any).isStockItem || (Number.isFinite(stockItemId) && stockItemId > 0),
        stockItemId: Number.isFinite(stockItemId) && stockItemId > 0 ? stockItemId : undefined,
        warehouseId: Number.isFinite(warehouseId) && warehouseId > 0 ? warehouseId : undefined,
        warehouseName: (i as any).warehouseName || undefined,
        amount: quotationLineAmount({ ...i, qty, discount: disc }).toFixed(2),
      };
    });
    for (const item of itemsWithAmount) {
      if ((item as any).type === "section") continue;
      const serials = Array.isArray((item as any).selectedSerials) ? (item as any).selectedSerials.filter((s: string) => String(s).trim()) : [];
      if (serials.length > 0 && serials.length !== Number(item.qty)) {
        toast({
          title: "Serial count must match quantity",
          description: `${item.partNumber || "Item"}: qty ${item.qty} but ${serials.length} serials selected.`,
          variant: "destructive",
        });
        setIsSubmitting(false);
        return;
      }
    }
    const cleanAddress = (values.deliveryAddress || "")
      .split("\n\n")
      .map((s: string) => s.trim())
      .filter(Boolean)
      .join("\n\n");

    const payload: any = {
      ...values,
      discountAmount: values.discountAmount,
      deliveryAddress: cleanAddress || null,
      poRefNo: values.poRefNo || null,
      soNumber: values.soNumber?.trim() || null,
      soId: values.soId ?? null,
        timesheetReferenceNo: values.timesheetReferenceNo?.trim() || null,
        timesheetReferenceId: values.timesheetReferenceId || null,
      gstTreatment: values.gstTreatment || (Number(values.tax) > 0 ? "standard_rated" : "zero_rated"),
      gstTaxCode: values.gstTreatment === "standard_rated" || (!values.gstTreatment && Number(values.tax) > 0) ? "SR" : "ZR",
      items: itemsWithAmount,
      createDeliveryOrder,
      exchangeRate: currency !== "SGD" ? parseFloat(exchangeRate) || 1 : 1,
      ...attachment.payload,
    };
    payload.manpowerDetails = isManpower ? (payload.manpowerDetails && typeof payload.manpowerDetails === "object" ? { ...payload.manpowerDetails } : {}) : null;
      if (payload.manpowerDetails && typeof payload.manpowerDetails === "object") {
        payload.manpowerDetails.timesheetReferenceNo = values.timesheetReferenceNo?.trim() || payload.manpowerDetails.timesheetReferenceNo || "";
        payload.manpowerDetails.timesheetReferenceId = values.timesheetReferenceId || payload.manpowerDetails.timesheetReferenceId || "";
        payload.manpowerDetails.gstInclusive = !!values.gstInclusive;
        // Keep snapshot so later invoice Preview includes attached timesheet pages
        const snap = (values.manpowerDetails as any)?.timesheetSnapshot;
        if (snap && Array.isArray(snap.entries) && snap.entries.length > 0) {
          payload.manpowerDetails.timesheetSnapshot = snap;
        }
      }
    // Tax invoice always confirms on save so entered stock qty is reduced once
    // (Save Changes used to stay draft and never touch stock).
    createMutation.mutate({ data: { ...payload, status: "confirmed" } as any }, {
      onSuccess: async (data) => {
        const saved: any = data;
        await invalidateDocumentList(queryClient, "invoices");
        await Promise.all([
          invalidateInventoryQueries(queryClient),
          invalidateDocumentList(queryClient, "delivery-orders"),
        ]);
        // The invoice now owns these reservations; unmount cleanup must not
        // release serials that were successfully saved.
        allReservedIds.current.clear();
        setIsSubmitting(false);
        const doNumber = (saved as any)?.deliveryOrderNumber ?? (data as any)?.deliveryOrderNumber;
        if (createDeliveryOrder) {
          toast(doNumber
            ? { title: `Delivery Order ${doNumber} created.` }
            : { title: "Delivery Order was not created.", description: "Please try again from the invoice.", variant: "destructive" });
        }
        if (openPreview) {
          setSavedDoc(saved);
          setPreviewOpen(true);
        } else {
          const apply = (saved as any)?.stockApply;
          const reduced = Array.isArray(apply?.reducedThisSave) ? apply.reducedThisSave : [];
          if (reduced.length > 0) {
            const summary = reduced
              .map((l: any) => `${l.warehouseName || `WH#${l.warehouseId}`}: −${l.quantity}`)
              .join(", ");
            toast({
              title: "Invoice saved — stock reduced",
              description: `${summary}. Open Warehouses or Stock Items to verify qty.`,
            });
          } else {
            toast({
              title: "Invoice saved",
              description: "No warehouse stock was reduced (pick stock with the cube icon and warehouse).",
            });
          }
          setLocation("/invoices");
        }
      },
      onError: (err: any) => {
        toast({ title: "Error", description: err?.message || "Failed to create invoice.", variant: "destructive" });
        setIsSubmitting(false);
      },
    });
  }

  useAiAgentFormActions({
    onSave: () => { void form.handleSubmit((v) => onSubmit(v, false))(); },
    onPreview: () => { void form.handleSubmit((v) => onSubmit(v, true))(); },
    onDownload: () => { void form.handleSubmit((v) => onSubmit(v, true))(); },
    onClose: () => { setLocation("/invoices"); },
  });

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-center gap-4">
          <Button
            type="button"
 variant="ghost"
 size="icon"
 onClick={() => setLocation("/invoices")}
 className="h-9 w-9 shrink-0"
            aria-label="Back to invoices"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#2563EB]">
              {copiedFromInvoice ? "Copy New Tax Invoice" : "New Tax Invoice"}
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Button
            type="button"
 variant="outline"
 className="gap-2 border-dashed border-violet-500/60 text-violet-600 hover:bg-violet-50 dark:hover:bg-violet-950/30"
 onClick={() => setAiOpen(true)}
          >
            <Sparkles className="h-4 w-4" />
            Generate with AI
          </Button>
          {nextInvNumber && (
            <div className="text-right">
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Invoice Number</p>
              <p className="font-mono text-lg font-semibold text-[#0F172A]">{nextInvNumber}</p>
            </div>
          )}
        </div>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit((v) => onSubmit(v))} className="space-y-8">
          <CurrencyFieldCard
            value={currency}
            onChange={(val) => form.setValue("currency", normalizeCurrency(val))}
          />

          {isManpower ? (
          <Card>
            <CardHeader className="pb-4">
              <CardTitle className="text-lg">Customer & Invoice Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Row 1 — 4 fields */}
              <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <FormField control={form.control} name="issueDate" render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormControl>
                      <IssueDateField value={field.value || ""} onChange={field.onChange} label="Invoice Date" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="timesheetReferenceNo" render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormLabel className="flex min-h-7 items-center">Timesheet Reference No.</FormLabel>
                    <FormControl>
                      <TimesheetRefSelect
                        value={field.value || ""}
                        placeholder="Select timesheet reference"
                        onChange={(value) => field.onChange(value)}
                        onSelect={(timesheetNo, sheet) => {
                          void loadTimesheetByRef(timesheetNo, sheet);
                        }}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <ManpowerInvoiceWorkLocation control={form.control} />
                <FormField control={form.control} name="customerName" render={({ field }) => (
                  <FormItem>
                      <div className="flex min-h-7 items-center justify-between gap-2">
                        <FormLabel className="text-[17px] font-semibold text-[#334155]">Customer Name <span className="text-destructive">*</span></FormLabel>
                        <DirectoryPickerButton
                          className="h-7 px-2.5 text-xs"
                          type="customer"
                          onSelect={
                            (c) => {
                              form.setValue("customerName", c.name);
                              form.setValue("customerAddress", c.fullAddress);
                              form.setValue("customerContact", c.contactPerson);
                              form.setValue("customerContactEmail", c.contactEmail);
                              if (c.shipToAddress) form.setValue("deliveryAddress", c.shipToAddress);
                              if (c.effectiveGstRate !== undefined) { form.setValue("tax", c.effectiveGstRate); setIsOverseas(!!c.isOverseas); }
                              if (c.currency) {
                              form.setValue("currency", c.currency);
                              setDirectoryCurrency(c.currency);
                              setDirectoryCurrencyName(c.name);
                            }
                              setCustomerCreditLimit(
                              c.creditLimitEnabled && c.creditLimit != null ? c.creditLimit : null
                              );
                            }
                          }
                        />
                      </div>
                    <FormControl>
                            <ContactAutocomplete
                              type="customer"
                              value={field.value}
                              onChange={field.onChange}
                              onSelect={
                                (c) => {
                                  form.setValue("customerName", c.name);
                                  if (c.address) form.setValue("customerAddress", c.address);
                                  if (c.contact) form.setValue("customerContact", c.contact);
                                  if (c.email) form.setValue("customerContactEmail", c.email);
                                  if (c.deliveryAddress) form.setValue("deliveryAddress", c.deliveryAddress);
                                  void applyCustomerCurrency(c.name);
                                }
                              }
                              className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25"
                            />
                          </FormControl>
                      <FormMessage />
                    </FormItem>
                )} />
              </div>
              {/* Row 2 — 4 fields: Contact · Email · Address · Customer PO Ref */}
              <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <FormField control={form.control} name="customerContact" render={({ field }) => (
                  <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155] flex min-h-7 items-center">Contact Person</FormLabel>
                    <FormControl><Input {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="customerContactEmail" render={({ field }) => (
                  <FormItem className="min-w-0">
                      <FormLabel className="text-[17px] font-semibold text-[#334155] flex min-h-7 items-center">Contact Email</FormLabel>
                    <FormControl><Input type="email" {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="customerAddress" render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormLabel className="text-[17px] font-semibold text-[#334155]">Address</FormLabel>
                    <FormControl><Input {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="poRefNo" render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormLabel className="text-[17px] font-semibold text-[#334155]">Customer PO Ref No.</FormLabel>
                    <FormControl><Input value={field.value ?? ""} onChange={field.onChange} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none focus-visible:ring-[#3B82F6]/25" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
              {/* Row 3 — 4 fields: SO Ref · Payment Terms · GST Treatment · Private */}
              <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <FormField control={form.control} name="soNumber" render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormLabel className="text-[17px] font-semibold text-[#334155]">Sales Order Ref No.</FormLabel>
                    <FormControl>
                      <Input
                        value={field.value || ""}
                        onChange={(e) => {
                          field.onChange(e.target.value);
                          const next = String(e.target.value || "").trim().toUpperCase().replace(/\s+/g, "");
                          if (next !== lastLoadedSoRef.current) lastLoadedSoRef.current = "";
                        }}
                        onBlur={() => {
                          const v = String(form.getValues("soNumber") || "").trim();
                          if (v) void loadSalesOrderByRef(v);
                        }}
                        className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none focus-visible:ring-[#3B82F6]/25"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="paymentTerms" render={({ field }) => (
                  <FormItem className="min-w-0"><FormLabel>Payment Terms</FormLabel>
                    <FormControl><PaymentTermsSelect value={field.value} onChange={field.onChange} /></FormControl><FormMessage /></FormItem>
                )} />
                <FormField control={form.control} name="gstTreatment" render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormLabel>GST Treatment</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={(v) => {
                        field.onChange(v);
                        if (v !== "standard_rated") {
                          form.setValue("gstInclusive", false);
                          form.setValue("tax", 0);
                          setIsOverseas(v === "zero_rated");
                        } else {
                          const rate = getEffectiveCompanyGstRate(selectedCompany, settings);
                          form.setValue("tax", rate);
                          setIsOverseas(false);
                        }
                      }}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full h-11 rounded-xl border-[#E2E8F0] bg-white">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        <SelectItem value="none">None</SelectItem>
                        <SelectItem value="standard_rated">Standard Rate (SR 9%)</SelectItem>
                        <SelectItem value="zero_rated">Zero-Rated (ZR 0%)</SelectItem>
                        <SelectItem value="exempt">Exempt (ES)</SelectItem>
                        <SelectItem value="out_of_scope">Out of Scope (OS)</SelectItem>
                      </SelectContent>
                    </Select>
                    <div className="flex items-center gap-2 pt-1">
                      <Switch
                        id="gst-inclusive-inv-new"
                        checked={!!form.watch("gstInclusive") && form.watch("gstTreatment") === "standard_rated"}
                        onCheckedChange={(on) => {
                          form.setValue("gstInclusive", on);
                          if (on) {
                            form.setValue("gstTreatment", "standard_rated");
                            form.setValue("tax", getEffectiveCompanyGstRate(selectedCompany, settings));
                            setIsOverseas(false);
                          }
                        }}
                      />
                      <FormLabel htmlFor="gst-inclusive-inv-new" className="cursor-pointer font-normal text-sm">Inclusive of all taxes</FormLabel>
                    </div>
                    <FormMessage />
                  </FormItem>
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
            </CardContent>
          </Card>
          ) : (
          <>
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
                            (c) => {
                              form.setValue("customerName", c.name);
                              form.setValue("customerAddress", c.fullAddress);
                              form.setValue("customerContact", c.contactPerson);
                              form.setValue("customerContactEmail", c.contactEmail);
                              if (c.shipToAddress) form.setValue("deliveryAddress", c.shipToAddress);
                              if (c.effectiveGstRate !== undefined) { form.setValue("tax", c.effectiveGstRate); setIsOverseas(!!c.isOverseas); }
                              if (c.currency) {
                              form.setValue("currency", c.currency);
                              setDirectoryCurrency(c.currency);
                              setDirectoryCurrencyName(c.name);
                            }
                              setCustomerCreditLimit(c.creditLimitEnabled && c.creditLimit != null ? c.creditLimit : null);
                            }
                          }
                        />
                      </div>
                    <FormControl>
                            <ContactAutocomplete
                              type="customer"
                              value={field.value}
                              onChange={field.onChange}
                              onSelect={
                                (c) => {
                                  form.setValue("customerName", c.name);
                                  if (c.address) form.setValue("customerAddress", c.address);
                                  if (c.contact) form.setValue("customerContact", c.contact);
                                  if (c.email) form.setValue("customerContactEmail", c.email);
                                  if (c.deliveryAddress) form.setValue("deliveryAddress", c.deliveryAddress);
                                  void applyCustomerCurrency(c.name);
                                }
                              }
                              className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25"
                            />
                          </FormControl>
                      <FormMessage />
                    </FormItem>
                )} />
                <FormField control={form.control} name="customerContact" render={({ field }) => (
                  <FormItem>
                      <FormLabel className="text-[17px] font-semibold text-[#334155] flex min-h-7 items-center">Contact Person</FormLabel>
                    <FormControl><Input {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="customerContactEmail" render={({ field }) => (
                  <FormItem>
                      <FormLabel className="text-[17px] font-semibold text-[#334155] flex min-h-7 items-center">Contact Email</FormLabel>
                    <FormControl><Input type="email" {...field} className="h-11 rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormField control={form.control} name="customerAddress" render={({ field }) => (
                  <FormItem>
                    <FormLabel className="text-[17px] font-semibold text-[#334155]">Address</FormLabel>
                    <FormControl><Textarea className="resize-none rounded-xl border-[#E2E8F0] bg-white shadow-none placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25" rows={3} {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="deliveryAddress" render={({ field }) => {
                  const addrs = (field.value || "").split("\n\n");
                  if (addrs.length === 0 || (addrs.length === 1 && addrs[0] === "")) addrs[0] = "";
                  return (
                    <FormItem>
                      <FormLabel>Ship To Address <OptionalMark className="text-xs" /></FormLabel>
                      <div className="space-y-2">
                        {addrs.map((addr, idx) => (
                          <div key={idx} className="group relative">
                            <FormControl>
                              <Textarea
                                value={addr}
                                onChange={(e) => {
                                  const next = [...addrs];
                                  next[idx] = e.target.value;
                                  field.onChange(next.join("\n\n"));
                                }}
                                className="resize-none pr-8 text-sm"
                                rows={2}
                              />
                            </FormControl>
                            {addrs.length > 1 && (
                              <button
                                type="button"
                                onClick={() => field.onChange(addrs.filter((_, i) => i !== idx).join("\n\n"))}
                                className="absolute right-2 top-2 text-[#EF4444] opacity-0 transition-opacity group-hover:opacity-100"
                                title="Remove Address"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        ))}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-auto w-full gap-1.5 py-1.5 text-xs text-[#2563EB] hover:text-[#1D4ED8]"
                          onClick={() => field.onChange([...addrs, ""].join("\n\n"))}
                        >
                          <Plus className="h-3.5 w-3.5" /> Add More Ship-To Address
                        </Button>
                      </div>
                      <p className="text-[11px] text-muted-foreground">Auto-filled from customer directory. Appears on the invoice PDF when set.</p>
                      <FormMessage />
                    </FormItem>
                  );
                }} />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-4"><CardTitle className="text-lg">Invoice Details</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <FormField control={form.control} name="issueDate" render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormControl>
                      <IssueDateField value={field.value || ""} onChange={field.onChange} label="Invoice Date" hideHints />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="poRefNo" render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormLabel className="text-[17px] font-semibold text-[#334155]">Customer PO Ref No.</FormLabel>
                    <FormControl><Input value={field.value ?? ""} onChange={field.onChange} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="soNumber" render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormLabel className="text-[17px] font-semibold text-[#334155]">Sales Order Ref No.</FormLabel>
                    <FormControl>
                      <Input
                        value={field.value || ""}
                        onChange={(e) => {
                          field.onChange(e.target.value);
                          const next = String(e.target.value || "").trim().toUpperCase().replace(/\s+/g, "");
                          if (next !== lastLoadedSoRef.current) lastLoadedSoRef.current = "";
                        }}
                        onBlur={() => {
                          const v = String(form.getValues("soNumber") || "").trim();
                          if (v) void loadSalesOrderByRef(v);
                        }}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
              <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <FormField control={form.control} name="paymentTerms" render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormLabel className="text-[17px] font-semibold text-[#334155]">Payment Terms</FormLabel>
                    <FormControl><PaymentTermsSelect value={field.value} onChange={field.onChange} /></FormControl>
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
                <FormField control={form.control} name="isPrivate" render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormLabel className="text-[17px] font-semibold text-[#334155]">Private Document</FormLabel>
                    <div className="flex h-11 items-center gap-3 rounded-xl border border-[#E2E8F0] bg-white px-3 focus-within:border-[#2B7BE8] focus-within:ring-1 focus-within:ring-[#3B82F6]/25">
                      <Lock className="h-4 w-4 shrink-0 text-[#94A3B8]" />
                      <p className="flex-1 text-xs text-[#94A3B8]">Only you &amp; admins</p>
                      <FormControl><Switch checked={field.value} onCheckedChange={field.onChange} /></FormControl>
                    </div>
                  </FormItem>
                )} />
              </div>
            </CardContent>
          </Card>
          </>
          )}

          {currency !== "SGD" && (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 space-y-1.5">
              <p className="text-amber-800 font-medium text-xs flex items-center gap-1.5">
                <AlertTriangle className="h-3 w-3" />
                Exchange Rate to SGD <span className="font-normal">(required for IRAS GST reporting)</span>
              </p>
              <div className="flex gap-2 items-center">
                <div className="flex items-center gap-1.5 flex-1 text-xs text-amber-700">
                  <span className="font-mono">1 {currency} =</span>
                  <Input
                    type="text" inputMode="decimal" placeholder="0.00"
                    value={exchangeRate}
                    onChange={e => setExchangeRate(e.target.value)}
                    className="h-7 font-mono text-xs w-32 bg-white"
                  />
                  <span className="font-mono">SGD</span>
                </div>
                <button
                  type="button"
                  onClick={() => fetchExchangeRate(currency, issueDate, true)}
                  disabled={fetchingRate}
                  className="flex items-center gap-1 text-xs text-amber-800 border border-amber-300 rounded px-2 h-7 bg-white hover:bg-amber-50 disabled:opacity-50 transition-colors"
                >
                  <RefreshCw className={`h-3 w-3 ${fetchingRate ? "animate-spin" : ""}`} />
                  {fetchingRate ? "Fetching…" : "Fetch Rate"}
                </button>
              </div>
              <p className="text-[10px] text-amber-600">Rate auto-fetched from public exchange rates for {issueDate}. Verify with MAS (mas.gov.sg) for IRAS compliance.</p>
            </div>
          )}

          {isManpower ? (
            <>
              <ManpowerCustomerBillingRatesCard
                control={form.control}
                overseas={{
                  checked: isOverseas,
                  taxPercent,
                  onCheckedChange: (v) => {
                    setIsOverseas(v);
                    form.setValue("tax", v ? 0 : getEffectiveCompanyGstRate(selectedCompany, settings));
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
                      const mpGst = taxPercent > 0 && gstInclusive
                        ? +(mpSubtotal * taxPercent / (100 + taxPercent)).toFixed(2)
                        : mpSubtotal * (taxPercent / 100);
                      const mpTotal = taxPercent > 0 && gstInclusive ? mpSubtotal : mpSubtotal + mpGst;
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
          ) : (
          <Card className="overflow-hidden">
            <CardHeader className="pb-4 bg-muted/20 border-b">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <CardTitle className="text-lg">Line Items</CardTitle>
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs h-7" onClick={() => append({ type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, hours: "", uom: isManpower ? "Hourly" : "", unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, selectedSerials: [], selectedSerialIds: [], itemImage: "" })}>
                    <Plus className="h-3 w-3" /> {isManpower ? "Add Row" : "Add Item"}
                  </Button>
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs h-7" onClick={() => append({ type: "section" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, hours: "", uom: "", unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, selectedSerials: [], selectedSerialIds: [], itemImage: "" })}>
                    <Layers className="h-3 w-3" /> Add Section
                  </Button>
                  {!isManpower && (
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs h-7 text-primary border-primary/30 hover:bg-primary/5" onClick={() => setImportPOOpen(true)}>
                    <FileInput className="h-3 w-3" /> Import from PO
                  </Button>
                  )}
                  {!isManpower && (
                  <Button type="button" variant="outline" size="sm" className="gap-1.5 text-xs h-7 text-primary border-primary/40 hover:bg-primary/5" onClick={() => setImportExcelOpen(true)}>
                    <Upload className="h-3 w-3" /> Import from PDF / Excel
                  </Button>
                  )}
                </div>
                <div className="flex items-center gap-4 flex-wrap">
                  <div className="flex items-center gap-3">
                    <span className="text-sm text-muted-foreground">Overseas / Export</span>
                    <Switch
 checked={isOverseas}
 onCheckedChange={(v) => {
                        setIsOverseas(v);
                        form.setValue("tax", v ? 0 : getEffectiveCompanyGstRate(selectedCompany, settings));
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
                    {(() => { let _n = 0; return fields.map((field, index) => {
                      const itemType = form.watch(`items.${index}.type`);
                      const _itemNo = itemType !== "section" ? ++_n : null;
                      const blankItem = { type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, hours: "", uom: "", unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, selectedSerials: [], selectedSerialIds: [], itemImage: "" };
                      const blankSection = { type: "section" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, hours: "", uom: "", unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, selectedSerials: [], selectedSerialIds: [], itemImage: "" };
                      const insertBar = (
                        <tr className="group/ins border-0 h-5">
                          <td colSpan={11} className="p-0 overflow-visible">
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
                              <td colSpan={11} className="px-2 py-2">
                                <div className="flex items-start gap-2">
                                  <Layers className="h-3.5 w-3.5 text-muted-foreground shrink-0 mt-2" />
                                  <div className="flex-1 min-w-0">
                                    <FormField control={form.control} name={`items.${index}.sectionLabel`} render={({ field: f }) => (
                                      <FormItem><FormControl>
                                        <RichTextEditor value={f.value} onChange={f.onChange}  />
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
                          <td className="px-2 py-2 text-muted-foreground text-xs">{_itemNo}</td>
                          <td className="px-2 py-2">
                            <FormField control={form.control} name={`items.${index}.partNumber`} render={({ field }) => (
                              <FormItem><FormControl>
                                <div className="flex items-center gap-1">
                                  <Input
 className="h-8 text-sm border-0 bg-transparent focus:bg-background"
                                    
   value={field.value}
     onChange={(e) => {
                                      const next = e.target.value;
                                      field.onChange(next);
                                      // Manual part edits must not keep a stale cube-picked binding
                                      // (that deducted the wrong stock item / warehouse).
                                      const boundId = form.getValues(`items.${index}.stockItemId`);
                                      if (boundId) {
                                        form.setValue(`items.${index}.stockItemId`, undefined as any);
                                        form.setValue(`items.${index}.warehouseId`, undefined as any);
                                        form.setValue(`items.${index}.warehouseName`, "" as any);
                                        form.setValue(`items.${index}.isStockItem`, false);
                                        form.setValue(`items.${index}.selectedSerials`, []);
                                        form.setValue(`items.${index}.selectedSerialIds`, []);
                                      }
                                    }}
 onBlur={field.onBlur}
 name={field.name}
 ref={field.ref}
                                  />
                                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7 shrink-0 text-muted-foreground hover:text-primary" onClick={() => setStockPickerIndex(index)} title="Pick from stock">
                                    <Package className="h-3.5 w-3.5" />
                                  </Button>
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
                                <FormItem><FormControl><ItemImageField value={field.value} onChange={field.onChange} /></FormControl></FormItem>
                              )} />
                            </div>
                          </td>
                          <td className="px-2 py-2">
                            <FormField control={form.control} name={`items.${index}.qty`} render={({ field }) => (
                              <FormItem><FormControl>
                                <FormQtyInput value={field.value} onChange={(v) => field.onChange(v)} />
                              </FormControl></FormItem>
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
                          <td className="px-2 py-2">
                            <FormField control={form.control} name={`items.${index}.discount`} render={({ field }) => (
                              <FormItem><FormControl><Input inputMode="decimal" className="h-8 text-sm text-right border-0 bg-transparent focus:bg-background" placeholder="0" {...field} onChange={e => field.onChange(parseFloat(e.target.value) || 0)} value={field.value || ""} /></FormControl></FormItem>
                            )} />
                          </td>
                          <td className={`px-2 py-2 text-right text-sm font-medium ${isFoc ? "text-amber-600" : "text-muted-foreground"}`}>{fmt(amount)}</td>
                          <td className="px-2 py-2 text-center">
                            <FormField control={form.control} name={`items.${index}.isFoc`} render={({ field }) => (
                              <FormItem className="space-y-0"><FormControl>
                                <Checkbox checked={!!field.value} onCheckedChange={field.onChange} title="Free of Charge — excluded from subtotal, shown in amber" />
                              </FormControl></FormItem>
                            )} />
                          </td>
                          <td className="px-2 py-2 text-center">
                            <FormField control={form.control} name={`items.${index}.isStockItem`} render={({ field }) => (
                              <FormItem className="space-y-0">
                                <div className="flex flex-col items-center gap-1">
                                  <Checkbox checked={field.value} onCheckedChange={field.onChange} title="Serialized stock item" />
                                  {field.value && (
                                    <button
                                      type="button"
 onClick={() => setPickerIndex(index)}
 className="text-xs text-primary hover:underline whitespace-nowrap"
                                    >
                                      {(form.watch(`items.${index}.selectedSerials`) || []).length > 0
                                        ? `${(form.watch(`items.${index}.selectedSerials`) || []).length} S/N`
                                        : "Pick S/N"}
                                    </button>
                                  )}
                                </div>
                              </FormItem>
                            )} />
                          </td>
                          <td className="px-2 py-2">
                            {fields.length > 1 && (
                              <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => {
                                const ids = form.getValues(`items.${index}.selectedSerialIds`) || [];
                                if (ids.length > 0) {
                                  ids.forEach((id: number) => allReservedIds.current.delete(id));
                                  releaseSerials(ids);
                                }
                                remove(index);
                              }}>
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
                            <button type="button" onClick={() => append({ type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, hours: "", uom: "", unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, selectedSerials: [], selectedSerialIds: [], itemImage: "" })} className="flex items-center gap-1 text-[10px] text-primary bg-background border border-primary/30 rounded px-2 leading-5 whitespace-nowrap shadow-sm">
                              <Plus className="h-2.5 w-2.5" /> + line item here
                            </button>
                            <button type="button" onClick={() => append({ type: "section" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, hours: "", uom: "", unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, selectedSerials: [], selectedSerialIds: [], itemImage: "" })} className="flex items-center gap-1 text-[10px] text-primary bg-background border border-primary/30 rounded px-2 leading-5 whitespace-nowrap shadow-sm">
                              <Layers className="h-2.5 w-2.5" /> + section here
                            </button>
                          </div>
                        </div>
                      </td>
                    </tr>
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
 placeholder="0.00"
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
                          <Input inputMode="decimal" className="h-7 w-24 text-sm text-right" placeholder=""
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
                  {creditLimitExceeded && customerCreditLimit != null && (
                    <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                      <AlertTriangle className="h-3.5 w-3.5 mt-0.5 shrink-0 text-amber-600" />
                      <span>
                        Invoice total exceeds this customer&apos;s credit limit of{" "}
                        <strong>{fmt(customerCreditLimit)}</strong>.
                      </span>
                    </div>
                  )}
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

          {!isManpower && (
            <div className="flex justify-end px-1">
              <label className="flex items-center gap-2 text-base font-medium text-[#334155]">
                <Checkbox checked={createDeliveryOrder} onCheckedChange={(checked) => setCreateDeliveryOrder(!!checked)} />
                Convert to DO
              </label>
            </div>
          )}

          <FormStickyActions>
            <Button type="button" variant="outline" onClick={() => setLocation("/invoices")}>Cancel</Button>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              className="gap-2"
              onClick={form.handleSubmit(v => doSubmit(v, false))}
            >
              <Save className="h-4 w-4" />
              {isSubmitting ? "Saving..." : "Save as Draft"}
            </Button>
            <Button
              type="button"
              disabled={isSubmitting}
              className="gap-2"
              onClick={form.handleSubmit(v => onSubmit(v, true))}
            >
              <Eye className="h-4 w-4" />
              {isSubmitting ? "Saving..." : "Save & Preview"}
            </Button>
          </FormStickyActions>
        </form>
      </Form>

      {pickerIndex !== null && (
        <SerialPickerDialog
 open={pickerIndex !== null}
 onOpenChange={(open) => { if (!open) setPickerIndex(null); }}
 partNumber={form.watch(`items.${pickerIndex}.partNumber`) || ""}
 currentSelected={form.watch(`items.${pickerIndex}.selectedSerials`) || []}
 currentSelectedIds={form.watch(`items.${pickerIndex}.selectedSerialIds`) || []}
 onConfirm={(serials, serialIds) => {
            const prevIds: number[] = form.getValues(`items.${pickerIndex!}.selectedSerialIds`) || [];
            const toRelease = prevIds.filter(id => !serialIds.includes(id));
            const toReserve = serialIds.filter(id => !prevIds.includes(id));
            toRelease.forEach(id => allReservedIds.current.delete(id));
            toReserve.forEach(id => allReservedIds.current.add(id));
            releaseSerials(toRelease);
            reserveSerials(toReserve);
            // Pick S/N sets quantity from the chosen serials for this line only.
            form.setValue(`items.${pickerIndex!}.qty`, serials.length);
            form.setValue(`items.${pickerIndex!}.selectedSerials`, serials);
            form.setValue(`items.${pickerIndex!}.selectedSerialIds`, serialIds);
            setPickerIndex(null);
          }}
        />
      )}

      <StockItemPickerDialog
 open={stockPickerIndex !== null}
 onOpenChange={(open) => { if (!open) setStockPickerIndex(null); }}
        requireWarehouse={false}
        showBatchFields
          onSelect={({ item, selectedSerials, selectedSerialIds, qty, warehouseId, warehouseName, batchNo, expiryDate, manufacturingDate }: StockItemSelection) => {
            if (stockPickerIndex === null) return;
            const prevIds: number[] = form.getValues(`items.${stockPickerIndex}.selectedSerialIds`) || [];
            const toRelease = prevIds.filter(id => !selectedSerialIds.includes(id));
            toRelease.forEach(id => allReservedIds.current.delete(id));
            selectedSerialIds.forEach(id => allReservedIds.current.add(id));
            releaseSerials(toRelease);
            reserveSerials(selectedSerialIds);
            const serialRows: string[] = [];
            for (let i = 0; i < selectedSerials.length; i += 3) {
            serialRows.push(selectedSerials.slice(i, i + 3).join("&nbsp;&nbsp;&nbsp;"));
          }
            const serialHtml = serialRows.map((row) => `<p>${row}</p>`).join("");
            const desc = selectedSerials.length > 0
            ? `<p>${item.name}</p><p><strong>Serial Numbers:</strong></p>${serialHtml}`
            : `<p>${item.name}</p>`;
            const importQty = Number(qty);
            if (!Number.isFinite(importQty) || importQty <= 0) return;
            form.setValue(`items.${stockPickerIndex}.partNumber`, item.code);
            form.setValue(`items.${stockPickerIndex}.description`, desc);
            form.setValue(`items.${stockPickerIndex}.unitPrice`, Number(item.unitPrice) || 0);
            form.setValue(`items.${stockPickerIndex}.isStockItem`, true);
            form.setValue(`items.${stockPickerIndex}.stockItemId`, item.id);
            form.setValue(`items.${stockPickerIndex}.qty`, importQty);
            form.setValue(`items.${stockPickerIndex}.selectedSerials`, selectedSerials);
            form.setValue(`items.${stockPickerIndex}.selectedSerialIds`, selectedSerialIds);
            form.setValue(`items.${stockPickerIndex}.warehouseId`, warehouseId || undefined);
            form.setValue(`items.${stockPickerIndex}.warehouseName`, warehouseName ?? "");
            form.setValue(`items.${stockPickerIndex}.batchNo`, batchNo || "");
            form.setValue(`items.${stockPickerIndex}.expiryDate`, expiryDate || "");
            form.setValue(`items.${stockPickerIndex}.manufacturingDate`, manufacturingDate || "");
            setStockPickerIndex(null);
          }}
      />

      <CurrencyMismatchDialog
 open={currencyDialogOpen}
 entityName={directoryCurrencyName}
 entityType="customer"
 defaultCurrency={directoryCurrency}
 selectedCurrency={form.getValues("currency")}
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

      <AiInvoiceDialog
 open={aiOpen}
 onOpenChange={setAiOpen}
 onApply={handleAiApply}
      />

      <ImportItemsDialog
 open={importExcelOpen}
 onClose={() => setImportExcelOpen(false)}
 onImport={(imported, replace) => {
          const blankItem = { type: "item" as const, sectionLabel: "", sectionAlign: "left" as const, partNumber: "", description: "", qty: 1, hours: "", uom: "", unitPrice: 0, discount: 0, isFoc: false, isStockItem: false, selectedSerials: [] as string[], selectedSerialIds: [] as number[], itemImage: "" };
          const newItems = imported.map((it) => ({ ...blankItem, partNumber: it.partNumber, description: it.description, qty: it.qty, uom: it.uom, unitPrice: it.unitPrice }));
          if (replace) {
            form.setValue("items", newItems);
          } else {
            for (const item of newItems) append(item);
          }
        }}
      />

      <ImportFromPODialog
 open={importPOOpen}
 onOpenChange={setImportPOOpen}
 mode="invoice"
 onImport={imported => handleImportFromPO(imported as InvoiceImportItem[])}
      />
      {savedDoc && (
        <PdfPreviewModal
 open={previewOpen}
 onOpenChange={(open) => {
            setPreviewOpen(open);
            if (!open) setLocation(`/invoices`);
          }}
 title={`Invoice ${savedDoc.invNumber}`}
 generatePdf={(opts) => generateInvoicePreviewPdf(savedDoc, selectedCompany, opts)}
 pdfFilename={`${savedDoc.invNumber}.pdf`}
 pdfFilenames={[`${savedDoc.invNumber}.pdf`, ...deliveryOrderAttachmentNames(linkedDos, [savedDoc])]}
 generateAttachments={async () => {
          const content = await generateInvoicePreviewPdf(savedDoc, selectedCompany, { returnBase64: true });
          if (typeof content !== "string" || !content) throw new Error("Could not generate the invoice PDF.");
          const deliveryOrders = await deliveryOrderPdfAttachments(savedDoc, selectedCompany);
          return [{ filename: `${savedDoc.invNumber}.pdf`, content }, ...deliveryOrders];
        }}
 defaultEmailTo={savedDoc.customerContactEmail || ""}
 defaultEmailSubject={`Invoice ${savedDoc.invNumber}`}
 defaultEmailBody={invoiceEmailBody(savedDoc.customerContact, savedDoc.invNumber, deliveryOrderAttachmentNames(linkedDos, [savedDoc]).map((name) => name.replace(/\.pdf$/i, "")))}
 onEdit={() => { setPreviewOpen(false); setLocation(`/invoices/${savedDoc.id}/edit`); }}
 askMarkSentOnClose
 onMarkAsSentExternal={async () => {
            await fetch(`/api/invoices/${savedDoc.id}/mark-sent`, {
              method: "POST",
              credentials: "include",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ sentTo: [SENT_TO_EXTERNAL] }),
            });
            setSavedDoc((prev: any) => prev ? { ...prev, status: "sent", emailSentTo: SENT_TO_EXTERNAL } : prev);
          }}
 onEmailSent={async (recipients) => {
            await fetch(`/api/invoices/${savedDoc.id}/mark-sent`, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sentTo: recipients }) });
            await markDeliveryOrdersSent({ id: savedDoc.id, invNumber: savedDoc.invNumber, soId: savedDoc.soId }, recipients);
            setSavedDoc((prev: any) => prev ? { ...prev, status: "sent", emailSentTo: recipients.join(", ") } : prev);
          }}
        />
      )}
    </div>
  );
}
