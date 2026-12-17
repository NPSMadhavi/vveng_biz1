import { useDocNav } from "@/lib/doc-nav";
import { useState, useMemo, useRef, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useAiAgentFormActions } from "@/hooks/useAiAgentFormActions";
import { useAuth } from "@/contexts/auth-context";
import { useParams } from "wouter";
import { Check, AlertTriangle, RefreshCw, Plus, ArrowLeft, Eye, BookOpen, Save } from "lucide-react";
import { VendorCreateDialog } from "@/components/vendor-create-dialog";
import { FormStickyActions } from "@/components/form-sticky-actions";
import { useVoucherAttachment } from "@/components/voucher-document-upload";
import { isInternationalParty } from "@/lib/countries";
import { PdfPreviewModal } from "@/components/pdf-preview-modal";
import { generateVendorInvoice_PDF } from "@/lib/pdf";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { isGeneralParty, isManpowerParty } from "@/lib/party-usage";
import { filterDocsByManpowerScope } from "@/lib/doc-manpower";
import { withReturnTo } from "@/lib/return-to";
import { CURRENCIES, formatExchangeRate } from "@/lib/currencies";
import { CurrencySelect } from "@/components/currency-select";
import { SyncBridgeDatePicker } from "@/components/ui/sync-bridge-date-picker";
import { PaymentTermsSelect } from "@/components/payment-terms-select";
import { VendorInvoiceLineItems } from "@/components/vendor-invoice-line-items";
import { VendorInvoicePaymentReminders } from "@/components/vendor-invoice-payment-reminders";
import { VendorInvoiceAdditionalInfo } from "@/components/vendor-invoice-additional-info";
import {
  calcViSubtotal,
  computeViGstTotals,
  emptyViLineItem,
  mapDocItemsToViLines,
  newViLineId,
  normalizeViItemsForApi,
  type VendorInvoiceLineItem,
} from "@/lib/vendor-invoice-items";
import { invalidateInventoryQueries } from "@/lib/invalidate-inventory";
import { loadTimesheets, type Timesheet } from "@/pages/manpower/timesheet-store";
import { scaleEntryHours } from "@/operations-8june/lib/timesheet-cpf-consolidation";

function dueDateFromTerms(date: string, terms: string) {
  const match = terms.match(/(\d+)\s+Days?\s+Net/i);
  if (!date || !match) return "";
  const due = new Date(`${date}T00:00:00`);
  due.setDate(due.getDate() + Number(match[1]));
  return due.toISOString().split("T")[0];
}

export default function VendorInvoiceEdit() {
  const params = useParams();
  const id = Number(params.id);
  const { toast } = useToast();
  const { selectedCompany } = useAuth();
  const { location, setLocation } = useDocNav();
  const isManpower = location.split("?")[0].startsWith("/manpower/");
  const qc = useQueryClient();

  const [saving, setSaving] = useState(false);
  const [savedDoc, setSavedDoc] = useState<any>(null);
  const [showPreview, setShowPreview] = useState(false);
  const editingFromPreview = useRef(false);
  const [salesPerson, setSalesPerson] = useState("");
  const [workLocation, setWorkLocation] = useState("");
  const [newVendorOpen, setNewVendorOpen] = useState(false);
  const initialized = useRef(false);
  const skipNextRateFetch = useRef(false);
  const prevIdRef = useRef(id);
  if (prevIdRef.current !== id) {
    prevIdRef.current = id;
    initialized.current = false;
    skipNextRateFetch.current = false;
  }

  const [piNumber, setPiNumber] = useState("");
  const [piDate, setPiDate] = useState("");
  const [paymentTerms, setPaymentTerms] = useState("30 Days Net");
  const [dueDate, setDueDate] = useState("");
  const [plannedPaymentDate, setPlannedPaymentDate] = useState("");
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  const [reminderStartAfterDay, setReminderStartAfterDay] = useState(15);
  const [reminderEmails, setReminderEmails] = useState<string[]>([]);
  const [customerPoRef, setCustomerPoRef] = useState("");
  const [vendorSearch, setVendorSearch] = useState("");
  const [selectedVendor, setSelectedVendor] = useState<any>(null);
  const [vendorFromPo, setVendorFromPo] = useState(false);
  const [timesheetReferenceNo, setTimesheetReferenceNo] = useState("");
  const [timesheetReferenceId, setTimesheetReferenceId] = useState("");
  const [vendorFromTimesheet, setVendorFromTimesheet] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [currency, setCurrency] = useState((selectedCompany as any)?.currency || "SGD");
  const [lineItems, setLineItems] = useState<VendorInvoiceLineItem[]>([emptyViLineItem()]);
  const [notes, setNotes] = useState("");
  const [customerNote, setCustomerNote] = useState("");
  const [deliveryInstructions, setDeliveryInstructions] = useState("");
  const [termsAndConditions, setTermsAndConditions] = useState("");
  const [authorisedSignature, setAuthorisedSignature] = useState("");
  const [discountAmount, setDiscountAmount] = useState(0);
  const [selectedPoIds, setSelectedPoIds] = useState<number[]>([]);
  const [itemsAutoFilled, setItemsAutoFilled] = useState(false);
  const [poPickerOpen, setPoPickerOpen] = useState(false);
  const [gstTreatment, setGstTreatment] = useState("standard_rated");
  const [gstInclusive, setGstInclusive] = useState(false);
  const [expenseAccountId, setExpenseAccountId] = useState<string>("none");
  const [expenseAccountPickerOpen, setExpenseAccountPickerOpen] = useState(false);
  const [exchangeRate, setExchangeRate] = useState("1.00");
  const [fetchingRate, setFetchingRate] = useState(false);
  const vendorInputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const handleCancel = () => setLocation(withReturnTo(`/vendor-invoices/${id}`));

  const { data: pi, isLoading, isError } = useQuery<any>({
    queryKey: ["vendor-invoice", id],
    queryFn: async () => {
      const res = await fetch(`/api/vendor-invoices/${id}`, { credentials: "include" });
      if (!res.ok) throw new Error("Not found");
      return res.json();
    },
    enabled: !!id,
  });
  const attachment = useVoucherAttachment({
    storedPath: pi?.attachmentPath,
    storedName: pi?.attachmentName,
    viewHref: id ? `/api/vendor-invoices/${id}/attachment` : undefined,
  });

  const { data: vendors = [] } = useQuery<any[]>({
    queryKey: ["vendors", selectedCompany?.id],
    queryFn: async () => {
      const res = await fetch("/api/vendors", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const { data: pos = [] } = useQuery<any[]>({
    queryKey: ["purchase-orders-confirmed-edit", selectedCompany?.id, isManpower],
    queryFn: async () => {
      const res = await fetch("/api/purchase-orders?status=confirmed", { credentials: "include" });
      if (!res.ok) return [];
      const all = await res.json();
      const confirmed = all.filter((p: any) => p.status === "confirmed" || p.status === "sent");
      // Purchase VI → general POs only; Manpower VI → manpower POs only
      return filterDocsByManpowerScope(confirmed, isManpower);
    },
  });

  const { data: allAccounts = [] } = useQuery<any[]>({
    queryKey: ["accounts"],
    queryFn: async () => {
      const res = await fetch("/api/accounts", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const expenseAccounts = useMemo(() =>
    allAccounts.filter((a: any) => a.type === "expense" && a.isActive)
      .sort((a: any, b: any) => a.code.localeCompare(b.code)),
    [allAccounts]
  );

  useEffect(() => {
    if (!pi || initialized.current) return;
    // Wait for GL accounts so goods invoices on 5010 can be remapped to 5000.
    if (expenseAccounts.length === 0) return;

    const piTotalAmount = parseFloat(String(pi.totalAmount ?? "0"));
    const piGstAmount = parseFloat(String(pi.gstAmount ?? "0"));
    const netAmount = +(piTotalAmount - piGstAmount).toFixed(2);
    const isGstInclusive = !!pi.gstInclusive;

    setPiNumber(pi.piNumber || "");
    setPiDate(pi.piDate ? String(pi.piDate).split("T")[0] : new Date().toISOString().split("T")[0]);
    setPaymentTerms(pi.paymentTerms || "30 Days Net");
    setDueDate(pi.dueDate ? String(pi.dueDate).split("T")[0] : dueDateFromTerms(pi.piDate, pi.paymentTerms || "30 Days Net"));
    setPlannedPaymentDate(pi.plannedPaymentDate ? String(pi.plannedPaymentDate).split("T")[0] : "");
    setRemindersEnabled(!!pi.remindersEnabled);
    setReminderStartAfterDay(pi.reminderStartAfterDay != null && pi.reminderStartAfterDay !== "" ? Number(pi.reminderStartAfterDay) : 15);
    setReminderEmails(Array.isArray(pi.reminderEmails) ? pi.reminderEmails.map(String) : []);
    setCustomerPoRef(pi.customerPoRef || "");
    setVendorSearch(pi.vendorName || "");
    setSelectedVendor(null);
    setSelectedPoIds(Array.isArray(pi.poIds) ? pi.poIds.map(Number) : []);
    setCurrency(pi.currency || (selectedCompany as any)?.currency || "SGD");
    if (Array.isArray(pi.items) && pi.items.length > 0) {
      setLineItems(mapDocItemsToViLines(pi.items));
    } else {
      const legacyAmount = isGstInclusive ? piTotalAmount : netAmount;
      setLineItems([{ ...emptyViLineItem(), unitPrice: legacyAmount, qty: legacyAmount > 0 ? 1 : 1 }]);
    }
    setNotes(pi.notes || "");
    setCustomerNote(pi.customerNote || "");
    setDeliveryInstructions(pi.deliveryInstructions || "");
    setTermsAndConditions(pi.termsAndConditions || "");
    setAuthorisedSignature(pi.authorisedSignature || "");
    setDiscountAmount(parseFloat(String(pi.discountAmount ?? "0")) || 0);
    setGstTreatment(pi.gstTreatment || "standard_rated");
    setGstInclusive(isGstInclusive);
    setSalesPerson(pi.salesPerson || "");
    setWorkLocation(pi.manpowerDetails?.workLocation || "");
    setTimesheetReferenceNo(pi.manpowerDetails?.timesheetReferenceNo || "");
    setTimesheetReferenceId(pi.manpowerDetails?.timesheetReferenceId || "");
    setVendorFromTimesheet(!!pi.manpowerDetails?.timesheetReferenceNo);
    // Goods invoices wrongly stored on Cost of Services → show Cost of Goods Sold instead.
    let nextExpenseId = pi.expenseAccountId ? String(pi.expenseAccountId) : "none";
    if (!isManpower && nextExpenseId !== "none" && expenseAccounts.length > 0) {
      const chosen = expenseAccounts.find((a: any) => String(a.id) === nextExpenseId);
      if (chosen && String(chosen.code) === "5010") {
        const cogs = expenseAccounts.find((a: any) => String(a.code) === "5000");
        if (cogs) nextExpenseId = String(cogs.id);
      }
    } else if (isManpower && nextExpenseId === "none" && expenseAccounts.length > 0) {
      const services = expenseAccounts.find((a: any) => String(a.code) === "5010");
      if (services) nextExpenseId = String(services.id);
    } else if (!isManpower && nextExpenseId === "none" && expenseAccounts.length > 0) {
      const cogs = expenseAccounts.find((a: any) => String(a.code) === "5000");
      if (cogs) nextExpenseId = String(cogs.id);
    }
    setExpenseAccountId(nextExpenseId);
    setExchangeRate(
      pi.exchangeRate != null && pi.exchangeRate !== ""
        ? formatExchangeRate(pi.exchangeRate)
        : "1.00"
    );
    skipNextRateFetch.current = true;
    initialized.current = true;
  }, [pi, selectedCompany, isManpower, expenseAccounts]);

  useEffect(() => {
    if (!initialized.current) return;
    const calculated = dueDateFromTerms(piDate, paymentTerms);
    if (calculated && !pi?.dueDate) setDueDate(calculated);
  }, [piDate, paymentTerms, pi?.dueDate]);

  const filteredVendors = useMemo(() => {
    const partyOk = location.startsWith("/manpower/") ? isManpowerParty : isGeneralParty;
    const matching = vendors.filter((v: any) => partyOk(v));
    if (!vendorSearch.trim()) return matching.slice(0, 50);
    const q = vendorSearch.toLowerCase();
    return matching.filter((v: any) => v.name.toLowerCase().includes(q)).slice(0, 50);
  }, [vendors, vendorSearch, location]);

  const vendorName = selectedVendor ? selectedVendor.name : vendorSearch.trim();

  const normalizeDocNo = (value: string) => String(value || "").trim().toUpperCase().replace(/\s+/g, "");

  const loadTimesheetByRef = (raw: string, sheet?: Timesheet) => {
    const key = normalizeDocNo(raw);
    if (!key) return;
    const companyId = selectedCompany?.id;
    const found = sheet
      || loadTimesheets().find((row) => (row.side === "supplier" || !row.side) && (!companyId || String(row.companyId) === String(companyId)) && normalizeDocNo(row.timesheetNo) === key)
      || loadTimesheets().find((row) => (!companyId || String(row.companyId) === String(companyId)) && normalizeDocNo(row.timesheetNo) === key)
      || loadTimesheets().find((row) => normalizeDocNo(row.timesheetNo) === key)
      || loadTimesheets().find((row) => normalizeDocNo(row.timesheetNo).endsWith(key));
    if (!found) {
      toast({ title: "Timesheet not found", description: `No timesheet matches "${raw.trim()}"`, variant: "destructive" });
      return;
    }

    setTimesheetReferenceNo(found.timesheetNo || raw.trim());
    setTimesheetReferenceId(found.id);
    if (found.workLocation) setWorkLocation(found.workLocation);

    if (found.partyName) {
      const match = vendors.find((v: any) =>
        String(v.name || "").trim().toLowerCase() === String(found.partyName || "").trim().toLowerCase(),
      );
      if (match) {
        setSelectedVendor(match);
        setVendorSearch(match.name);
        if (match.currency) setCurrency(match.currency);
      } else {
        setSelectedVendor(null);
        setVendorSearch(found.partyName);
      }
      setVendorFromTimesheet(true);
      setVendorFromPo(false);
    }

    let matchedPo: any = null;
    if (found.poReference) {
      const poKey = normalizeDocNo(found.poReference);
      matchedPo = pos.find((p: any) =>
        normalizeDocNo(p.poNumber) === poKey || normalizeDocNo(p.poNumber).endsWith(poKey),
      );
      if (matchedPo && !selectedPoIds.includes(matchedPo.id)) {
        setSelectedPoIds([matchedPo.id]);
        if (matchedPo.currency) setCurrency(matchedPo.currency);
      }
    }

    let billing = Number(String(found.billingRate || (found as any).supplierRate || (found as any).customerRate || "").replace(/[^0-9.]/g, "")) || 0;
    if (billing <= 0 && matchedPo) {
      billing = Number(matchedPo.items?.[0]?.unitPrice) || Number((matchedPo as any).manpowerDetails?.supplierRate) || 0;
    }
    if (billing <= 0) {
      billing = 30;
    }
    const otRate = Number(String(found.otBillingRate || (found as any).otSupplierRate || "").replace(/[^0-9.]/g, "")) || Math.round(billing * 1.5 * 100) / 100;

    const entries = Array.isArray(found.entries) && found.entries.length > 0
      ? found.entries
      : [{
          normalHours: found.normalHours,
          overtimeHours: found.overtimeHours,
          dayType: found.dayType,
          employeeId: found.employeeId,
          employeeLabel: found.employeeLabel,
        }];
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

    if (classified.normal <= 0 && classified.ot15 <= 0 && classified.ot20 <= 0 && classified.restDay <= 0 && classified.publicHoliday <= 0) {
      classified.normal = Number(found.normalHours) || Number((found as any).totalHours) || 8;
      workersByType.normal.add("worker");
    }

    const round2 = (n: number) => Math.round(n * 100) / 100;
    const nextItems: VendorInvoiceLineItem[] = [];
    const pushLine = (designation: string, hours: number, rate: number, workerCount: number) => {
      if (hours <= 0) return;
      nextItems.push({
        lineId: newViLineId(),
        type: "item",
        sectionLabel: "",
        sectionAlign: "left",
        partNumber: "",
        description: designation,
        qty: Math.max(1, workerCount),
        hours: String(round2(hours)),
        unitPrice: rate > 0 ? rate : billing,
        discount: 0,
        uom: "Hourly",
        isFoc: false,
      });
    };
    const ot20Rate = otRate > 0 ? Math.round(otRate * (2 / 1.5) * 100) / 100 : 0;
    pushLine("Normal Hours", classified.normal, billing, workersByType.normal.size);
    pushLine("OT 1.5x", classified.ot15, otRate, workersByType.ot15.size);
    pushLine("OT 2.0x", classified.ot20, ot20Rate || otRate, workersByType.ot20.size);
    pushLine("Rest Day", classified.restDay, otRate, workersByType.restDay.size);
    pushLine("Public Holiday", classified.publicHoliday, otRate, workersByType.publicHoliday.size);

    if (nextItems.length > 0) {
      setLineItems(nextItems);
      setItemsAutoFilled(true);
    }

    toast({ title: "Timesheet loaded", description: found.timesheetNo });
  };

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
    if (!initialized.current) return;
    if (skipNextRateFetch.current) {
      skipNextRateFetch.current = false;
      return;
    }
    if (currency !== "SGD") fetchExchangeRate(currency, piDate);
    if (currency === "SGD") setExchangeRate("1.00");
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currency, piDate]);

  const filteredPos = useMemo(() => {
    if (!vendorName) return pos;
    return pos.filter((p: any) =>
      p.vendorName?.toLowerCase().includes(vendorName.toLowerCase())
    );
  }, [pos, vendorName]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (
        dropdownRef.current && !dropdownRef.current.contains(e.target as Node) &&
        vendorInputRef.current && !vendorInputRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSelectVendor = (vendor: any) => {
    setSelectedVendor(vendor);
    setVendorSearch(vendor.name);
    setVendorFromPo(false);
    if (vendor.currency) setCurrency(vendor.currency);
    const vendorHasGst = Boolean(vendor.gstRegistered) && !isInternationalParty(vendor.country, (selectedCompany as any)?.country);
    setGstTreatment(vendorHasGst ? "standard_rated" : "zero_rated");
    if (!vendorHasGst) setGstInclusive(false);
    setSelectedPoIds([]);
    setItemsAutoFilled(false);
    setDropdownOpen(false);
  };

  const loadPoItems = (selectedPos: any[]) => {
    const lines: VendorInvoiceLineItem[] = [];
    for (const po of selectedPos) {
      for (const it of po.items || []) {
        lines.push(mapDocItemsToViLines([it])[0]);
      }
    }
    if (lines.length > 0) {
      setLineItems(lines);
      setItemsAutoFilled(true);
    }
  };

  const togglePo = (po: any) => {
    const alreadySelected = selectedPoIds.includes(po.id);
    const newIds = alreadySelected
      ? selectedPoIds.filter(x => x !== po.id)
      : [...selectedPoIds, po.id];
    setSelectedPoIds(newIds);
    setPoPickerOpen(false);

    const newSelectedPos = pos.filter((p: any) => newIds.includes(p.id));
    if (newIds.length > 0) loadPoItems(newSelectedPos);
    else if (itemsAutoFilled) {
      setLineItems([emptyViLineItem()]);
      setItemsAutoFilled(false);
    }

    if (!alreadySelected && !vendorName && po.vendorName) {
      setVendorSearch(po.vendorName);
      setSelectedVendor(null);
      setVendorFromPo(true);
      if (po.currency) setCurrency(po.currency);
    }
    if (newIds.length === 0 && vendorFromPo) {
      setVendorSearch("");
      setVendorFromPo(false);
    }
  };

  const selectedPos = pos.filter((p: any) => selectedPoIds.includes(p.id));
  const poNumbers = selectedPos.length > 0
    ? selectedPos.map((p: any) => p.poNumber).join(", ")
    : (selectedPoIds.length > 0 ? (pi?.poNumbers || null) : null);

  const poTotal = useMemo(() => {
    if (selectedPoIds.length === 0) return 0;
    return pos.filter((p: any) => selectedPoIds.includes(p.id))
      .reduce((sum: number, p: any) => sum + parseFloat(p.remainingAmount ?? p.totalAmount ?? "0"), 0);
  }, [selectedPoIds, pos]);

  const itemsSubtotal = calcViSubtotal(lineItems);
  const enteredAmount = itemsSubtotal;
  const poOverrun = poTotal > 0 && enteredAmount > poTotal + 0.005;
  const overrunBy = poOverrun ? enteredAmount - poTotal : 0;
  const poMismatch = poTotal > 0 && !poOverrun && enteredAmount > 0 && !itemsAutoFilled &&
    Math.abs(enteredAmount - poTotal) / poTotal > 0.05;

  const isOverseas = gstTreatment === "zero_rated";
  const gstRateNum = gstTreatment === "standard_rated" ? 9 : 0;
  const gstTotals = computeViGstTotals(itemsSubtotal, gstTreatment, gstInclusive, gstRateNum, discountAmount);
  const { netAmount: computedNetAmount, gstAmount: computedGstAmount, totalAmount: computedTotal, taxableAmount } = gstTotals;

  const handleOverseasChange = (v: boolean) => {
    if (v) {
      setGstTreatment("zero_rated");
      setGstInclusive(false);
    } else {
      setGstTreatment("standard_rated");
    }
  };

  const handleSave = async (openPreview = true) => {
    if (!piNumber.trim()) { toast({ title: "Error", description: "Vendor PI number is required", variant: "destructive" }); return; }
    if (!vendorName) {
      toast({
        title: "Error",
        description: "Vendor name is required",
        variant: "destructive",
      });
      return;
    }
    if (itemsSubtotal <= 0) { toast({ title: "Error", description: "Add at least one line item with an amount", variant: "destructive" }); return; }

    setSaving(true);
    try {
      const res = await fetch(`/api/vendor-invoices/${id}`, {
        method: "PUT",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          piNumber: piNumber.trim(),
          piDate,
          vendorName,
          poIds: selectedPoIds,
          poNumbers: poNumbers || null,
          customerPoRef: customerPoRef.trim() || null,
          currency,
          totalAmount: computedTotal,
          items: normalizeViItemsForApi(lineItems),
          subtotal: computedNetAmount,
          gstTreatment,
          gstRate: gstRateNum,
          gstAmount: computedGstAmount,
          gstInclusive,
          paymentTerms,
          dueDate: dueDate || null,
          plannedPaymentDate: plannedPaymentDate || null,
          remindersEnabled,
          reminderStartAfterDay: remindersEnabled ? reminderStartAfterDay : null,
          reminderEmails: remindersEnabled ? reminderEmails : [],
          exchangeRate: currency !== "SGD" ? parseFloat(exchangeRate) || 1 : 1,
          notes: notes || null,
          customerNote: customerNote || null,
          deliveryInstructions: deliveryInstructions || null,
          termsAndConditions: termsAndConditions || null,
          authorisedSignature: authorisedSignature || null,
          discountAmount,
          salesPerson: salesPerson || null,
          status: openPreview ? "pending" : "draft",
          manpowerDetails: isManpower
            ? {
                workLocation,
                timesheetReferenceNo: timesheetReferenceNo || "",
                timesheetReferenceId: timesheetReferenceId || "",
              }
            : null,
          ...attachment.payload,
          expenseAccountId: (expenseAccountId && expenseAccountId !== "none") ? parseInt(expenseAccountId) : null,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to update");
      }
      const updated = await res.json();
      toast({ title: openPreview ? "Vendor PI Updated" : "Draft Saved" });
      qc.setQueryData(["vendor-invoices"], (old: any) =>
        Array.isArray(old)
          ? old.map((d: any) => (d.id === updated.id ? { ...d, ...updated } : d))
          : [updated],
      );
      qc.setQueryData(["vendor-invoice", String(id)], updated);
      await qc.invalidateQueries({ queryKey: ["vendor-invoices"] });
      await qc.invalidateQueries({ queryKey: ["vendor-invoice", id] });
      await invalidateInventoryQueries(qc);
      if (openPreview) {
        setSavedDoc(updated);
        setShowPreview(true);
      } else {
        setLocation("/vendor-invoices");
      }
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setSaving(false);
    }
  };

  useAiAgentFormActions({
    onSave: () => { void handleSave(false); },
    onPreview: () => { void handleSave(true); },
    onDownload: () => { void handleSave(true); },
  });

  if (isLoading || (pi && !initialized.current)) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (isError || !pi) {
    return <div className="p-6 text-muted-foreground">Vendor invoice not found.</div>;
  }

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500 pb-20">
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={handleCancel}>
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex-1">
          <h1 className="text-2xl font-bold tracking-tight text-[#2563EB]">Edit Vendor Invoice</h1>
          <p className="text-muted-foreground mt-1 font-mono">{pi.piNumber}</p>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-4">
          <CardTitle className="text-lg">Invoice Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4 items-start">
            <div className="space-y-1.5">
              <Label>Vendor Invoice Number <span className="text-destructive">*</span></Label>
              <Input
                value={piNumber}
                onChange={e => setPiNumber(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Vendor Invoice Date</Label>
              <SyncBridgeDatePicker value={piDate} onChange={setPiDate} />
            </div>
            <div className="space-y-1.5">
              <Label>
                Customer PO Ref No.{" "}
                <span className="font-normal text-muted-foreground">(optional)</span>
              </Label>
              <Input
                value={customerPoRef}
                onChange={(e) => setCustomerPoRef(e.target.value)}
                placeholder=""
              />
            </div>
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <BookOpen className="h-3.5 w-3.5 text-muted-foreground" />
                Expense Account (GL)
              </Label>
              {(() => {
                const selectedAccount = expenseAccounts.find((a: any) => String(a.id) === expenseAccountId);
                return (
                  <Popover modal={false} open={expenseAccountPickerOpen} onOpenChange={setExpenseAccountPickerOpen}>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        role="combobox"
                        aria-expanded={expenseAccountPickerOpen}
                        className={cn("w-full justify-between font-normal text-left h-9 px-3", !selectedAccount && "text-muted-foreground")}
                      >
                        <span className="truncate">
                          {selectedAccount
                            ? <><span className="font-mono text-xs mr-2 opacity-60">{selectedAccount.code}</span>{selectedAccount.name}</>
                            : "— None (defaults to Cost of Goods Sold) —"}
                        </span>
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent className="w-[420px] p-0" align="start">
                      <Command>
                        <CommandInput placeholder="Search expense accounts…" className="h-9" />
                        <CommandList>
                          <CommandEmpty>No account found.</CommandEmpty>
                          <CommandGroup>
                            <CommandItem
                              value="__none__"
                              onSelect={() => { setExpenseAccountId("none"); setExpenseAccountPickerOpen(false); }}
                              className="italic text-muted-foreground"
                            >
                              — None (defaults to Cost of Goods Sold) —
                              {expenseAccountId === "none" && <Check className="ml-auto h-3.5 w-3.5 shrink-0" />}
                            </CommandItem>
                          </CommandGroup>
                          <CommandGroup heading="Expense Accounts">
                            {expenseAccounts.map((a: any) => (
                              <CommandItem
                                key={a.id}
                                value={`${a.code} ${a.name}`}
                                onSelect={() => { setExpenseAccountId(String(a.id)); setExpenseAccountPickerOpen(false); }}
                                className="gap-2"
                              >
                                <span className="font-mono text-xs text-muted-foreground w-10 shrink-0">{a.code}</span>
                                <span className="flex-1">{a.name}</span>
                                {String(a.id) === expenseAccountId && <Check className="h-3.5 w-3.5 shrink-0" />}
                              </CommandItem>
                            ))}
                          </CommandGroup>
                        </CommandList>
                      </Command>
                    </PopoverContent>
                  </Popover>
                );
              })()}
            </div>
          </div>

          <div className="rounded-md border bg-muted/20 p-3">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 items-start">
              <div className="space-y-1.5"><Label>Payment Terms</Label><PaymentTermsSelect value={paymentTerms} onChange={setPaymentTerms} /></div>
              <div className="space-y-1.5"><Label>Due Date</Label><SyncBridgeDatePicker value={dueDate} onChange={setDueDate} /></div>
              <div className="space-y-1.5"><Label>Planned Payment Date</Label><SyncBridgeDatePicker value={plannedPaymentDate} onChange={setPlannedPaymentDate} /></div>
            </div>
          </div>

          <div className={cn(
            "grid grid-cols-1 gap-4 sm:grid-cols-2 items-start",
            isManpower ? "xl:grid-cols-4" : "lg:grid-cols-3",
          )}>
            <div className="space-y-1.5">
              <Label>Vendor <span className="text-destructive">*</span></Label>
              <div className="relative">
                  <Input
                    ref={vendorInputRef}
                    placeholder="Type to search vendors…"
                    value={vendorSearch}
                    onChange={e => {
                      setVendorSearch(e.target.value);
                      setSelectedVendor(null);
                      setDropdownOpen(true);
                    }}
                    onFocus={() => setDropdownOpen(true)}
                    className={cn(selectedVendor && "bg-primary/5 border-primary/40")}
                  />

                {dropdownOpen && (
                  <div
                    ref={dropdownRef}
                    className="absolute z-50 w-full mt-1 bg-popover border rounded-md shadow-lg max-h-52 overflow-y-auto"
                  >
                    {filteredVendors.length === 0 ? (
                      <div className="px-3 py-2 text-sm text-muted-foreground">
                        {vendorSearch ? `No vendors matching "${vendorSearch}"` : "No vendors in directory"}
                      </div>
                    ) : (
                      <>
                        <div className="border-b">
                          <button
                            type="button"
                            onMouseDown={e => { e.preventDefault(); setDropdownOpen(false); setNewVendorOpen(true); }}
                            className="w-full text-left flex items-center gap-2 px-3 py-2 text-sm text-primary hover:bg-accent font-medium"
                          >
                            <Plus className="h-3.5 w-3.5 shrink-0" />
                            Create new vendor{vendorSearch.trim() ? ` "${vendorSearch.trim()}"` : ""}
                          </button>
                        </div>
                        {filteredVendors.map((v: any) => (
                          <button
                            key={v.id}
                            type="button"
                            onMouseDown={e => { e.preventDefault(); handleSelectVendor(v); }}
                            className="w-full text-left flex items-center gap-2 px-3 py-2 text-sm hover:bg-accent hover:text-accent-foreground"
                          >
                            <Check className={cn("h-3.5 w-3.5 shrink-0", selectedVendor?.id === v.id ? "opacity-100" : "opacity-0")} />
                            <span className="flex-1 truncate">{v.name}</span>
                            {v.currency && <span className="text-xs text-muted-foreground">{v.currency}</span>}
                          </button>
                        ))}
                        {vendors.length > 50 && filteredVendors.length === 50 && (
                          <div className="px-3 py-1.5 text-xs text-muted-foreground border-t">
                            Showing first 50 results — type to narrow down
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
              {selectedVendor && (
                <p className="text-xs text-primary flex items-center gap-1">
                  <Check className="h-3 w-3" /> Selected from vendor directory
                </p>
              )}
              {!selectedVendor && !vendorFromPo && vendorSearch && (
                <p className="text-xs text-muted-foreground">Not in directory — will be saved as typed</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label>
                Link to Purchase Order(s)
                {vendorName && filteredPos.length !== pos.length && (
                  <span className="ml-2 text-xs font-normal text-primary">
                    {filteredPos.length} of {pos.length} shown
                  </span>
                )}
              </Label>
              <Popover modal={false} open={poPickerOpen} onOpenChange={setPoPickerOpen}>
                <PopoverTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    role="combobox"
                    aria-expanded={poPickerOpen}
                    className={cn(
                      "w-full justify-between font-normal text-left h-9 px-3",
                      selectedPoIds.length === 0 && "text-muted-foreground",
                    )}
                  >
                    <span className="truncate">
                      {selectedPoIds.length === 0
                        ? "Select purchase order(s)…"
                        : selectedPoIds.length === 1
                          ? (poNumbers || pi?.poNumbers || "1 PO selected")
                          : `${selectedPoIds.length} POs selected`}
                    </span>
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
                  <div className="max-h-56 overflow-y-auto p-2 space-y-1">
                    {filteredPos.length === 0 ? (
                      <p className="text-sm text-muted-foreground px-2 py-1.5">
                        {pos.length === 0
                          ? "No confirmed POs found"
                          : vendorName
                            ? `No confirmed POs for "${vendorName}"`
                            : "No confirmed POs found"}
                      </p>
                    ) : filteredPos.map((po: any) => {
                      const invoiced = po.invoicedAmount || 0;
                      const remaining = po.remainingAmount ?? po.totalAmount;
                      const hasPartial = invoiced > 0;
                      return (
                        <div
                          key={po.id}
                          className="flex items-center gap-2 px-2 py-1.5 rounded-md hover:bg-accent cursor-pointer"
                          onClick={() => togglePo(po)}
                        >
                          <Checkbox
                            id={`po-edit-${po.id}`}
                            checked={selectedPoIds.includes(po.id)}
                            onCheckedChange={() => togglePo(po)}
                            onClick={e => e.stopPropagation()}
                          />
                          <div className="flex-1 min-w-0 text-sm">
                            <span className="font-medium font-mono">{po.poNumber}</span>
                            <span className="text-muted-foreground ml-2">{po.vendorName}</span>
                            {hasPartial && (
                              <span className="ml-1.5 text-[10px] font-semibold text-amber-600 uppercase tracking-wide">
                                partial
                              </span>
                            )}
                          </div>
                          <div className="text-right shrink-0">
                            {hasPartial ? (
                              <>
                                <div className="text-xs font-semibold text-emerald-700">
                                  {po.currency}{" "}
                                  {remaining.toLocaleString(undefined, {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}{" "}
                                  left
                                </div>
                                <div className="text-[10px] text-muted-foreground line-through">
                                  {po.currency}{" "}
                                  {parseFloat(po.totalAmount).toLocaleString(undefined, {
                                    minimumFractionDigits: 2,
                                    maximumFractionDigits: 2,
                                  })}
                                </div>
                              </>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                {po.currency}{" "}
                                {parseFloat(po.totalAmount).toLocaleString(undefined, {
                                  minimumFractionDigits: 2,
                                  maximumFractionDigits: 2,
                                })}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </PopoverContent>
              </Popover>
              {selectedPoIds.length > 0 && (
                <p className="text-xs text-muted-foreground">
                  {selectedPoIds.length} PO{selectedPoIds.length > 1 ? "s" : ""} selected: {poNumbers || pi.poNumbers}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Currency</Label>
              <CurrencySelect value={currency} onValueChange={setCurrency} />
            </div>
            {isManpower && (
              <div className="space-y-1.5">
                <Label>Work Location / Site</Label>
                <Input value={workLocation} onChange={(e) => setWorkLocation(e.target.value)} />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3 items-start">
            <div className="space-y-1.5">
              <Label>GST Treatment</Label>
              <Select value={gstTreatment} onValueChange={v => { setGstTreatment(v); if (v !== "standard_rated") setGstInclusive(false); }}>
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="standard_rated">Standard Rate (SR 9%)</SelectItem>
                  <SelectItem value="zero_rated">Zero-Rated (ZR 0%)</SelectItem>
                  <SelectItem value="exempt">Exempt (ES)</SelectItem>
                  <SelectItem value="out_of_scope">Out of Scope (OS)</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex items-center gap-2 pt-1">
                <Switch
                  id="gst-inclusive-edit"
                  checked={gstInclusive && gstTreatment === "standard_rated"}
                  onCheckedChange={(on) => {
                    setGstInclusive(on);
                    if (on) setGstTreatment("standard_rated");
                  }}
                />
                <Label htmlFor="gst-inclusive-edit" className="cursor-pointer font-normal text-sm">GST Inclusive</Label>
              </div>
            </div>
            <VendorInvoicePaymentReminders
              enabled={remindersEnabled}
              onEnabledChange={setRemindersEnabled}
              startAfterDay={reminderStartAfterDay}
              onStartAfterDayChange={setReminderStartAfterDay}
              emails={reminderEmails}
              onEmailsChange={setReminderEmails}
            />
            <div className="space-y-1.5">
              <Label>Internal Notes</Label>
              <Input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder=""
              />
            </div>
          </div>
          {selectedPoIds.length > 0 && itemsAutoFilled && (
            <div className="space-y-1.5">
              <p className="text-xs text-primary flex items-center gap-1">
                <Check className="h-3 w-3" /> Line items loaded from selected PO(s) — edit if needed
              </p>
            </div>
          )}

        </CardContent>
      </Card>

      {currency !== "SGD" && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 space-y-1.5">
          <Label className="text-amber-800 font-medium text-xs flex items-center gap-1.5">
            <AlertTriangle className="h-3 w-3" />
            Exchange Rate to SGD <span className="font-normal">(required for IRAS GST reporting)</span>
          </Label>
          <div className="flex flex-wrap gap-2 items-center text-xs text-amber-700">
            <span className="font-mono">1 {currency} =</span>
            <Input
              type="text" inputMode="decimal" step="0.000001" min="0.000001" placeholder="1.00"
              value={exchangeRate}
              onChange={e => setExchangeRate(e.target.value)}
              className="h-7 font-mono text-xs w-24 bg-white"
            />
            <span className="font-mono">SGD</span>
            <button
              type="button"
              onClick={() => fetchExchangeRate(currency, piDate, true)}
              disabled={fetchingRate}
              className="flex items-center gap-1 text-xs text-amber-800 border border-amber-300 rounded px-2 h-7 bg-white hover:bg-amber-50 disabled:opacity-50 transition-colors"
            >
              <RefreshCw className={`h-3 w-3 ${fetchingRate ? "animate-spin" : ""}`} />
              {fetchingRate ? "Fetching…" : "Fetch Rate"}
            </button>
          </div>
          <p className="text-[10px] text-amber-600">Rate auto-fetched from public exchange rates for {piDate}. Verify with MAS (mas.gov.sg) for IRAS compliance.</p>
        </div>
      )}

      <VendorInvoiceLineItems
        manpower={isManpower}
        items={lineItems}
        onChange={(items) => { setLineItems(items); setItemsAutoFilled(false); }}
        currency={currency}
        gstTreatment={gstTreatment}
        gstRate={gstRateNum}
        isOverseas={isOverseas}
        onOverseasChange={handleOverseasChange}
        discountAmount={discountAmount}
        onDiscountAmountChange={setDiscountAmount}
        totals={{
          subtotal: itemsSubtotal,
          discountAmount,
          taxableAmount,
          netAmount: computedNetAmount,
          gstAmount: computedGstAmount,
          totalAmount: computedTotal,
        }}
      />

      <div className="flex flex-col gap-4 lg:flex-row lg:items-stretch">
        <Card className="min-w-0 flex-1">
          <CardHeader className="pb-4">
            <CardTitle className="text-lg">Additional Information</CardTitle>
          </CardHeader>
          <CardContent>
            <VendorInvoiceAdditionalInfo
              customerNote={customerNote}
              onCustomerNoteChange={setCustomerNote}
              deliveryInstructions={deliveryInstructions}
              onDeliveryInstructionsChange={setDeliveryInstructions}
              termsAndConditions={termsAndConditions}
              onTermsAndConditionsChange={setTermsAndConditions}
              authorisedSignature={authorisedSignature}
              onAuthorisedSignatureChange={setAuthorisedSignature}
            />
          </CardContent>
        </Card>
        <div className="w-full max-w-xl shrink-0 lg:self-stretch [&>div]:h-full [&>div]:max-w-none">
          {attachment.node}
        </div>
      </div>

      <FormStickyActions>
        <Button type="button" variant="outline" onClick={handleCancel}>Cancel</Button>
        <Button
          type="button"
          variant="outline"
          disabled={saving}
          className="gap-2"
          onClick={() => void handleSave(false)}
        >
          <Save className="h-4 w-4" />
          {saving ? "Saving..." : "Save as Draft"}
        </Button>
        <Button
          type="button"
          disabled={saving}
          className="gap-2"
          onClick={() => void handleSave(true)}
        >
          <Eye className="h-4 w-4" />
          {saving ? "Saving..." : "Save & Preview"}
        </Button>
      </FormStickyActions>

      <VendorCreateDialog
        open={newVendorOpen}
        onOpenChange={setNewVendorOpen}
        onSuccess={vendor => {
          handleSelectVendor(vendor);
        }}
      />

      {savedDoc && showPreview && (
        <PdfPreviewModal
          open={showPreview}
          onOpenChange={(open) => {
            if (!open) {
              setShowPreview(false);
              if (editingFromPreview.current) {
                editingFromPreview.current = false;
                return;
              }
              setLocation("/vendor-invoices");
            }
          }}
          title={`Vendor Invoice ${savedDoc.piNumber}`}
          generatePdf={(opts) => generateVendorInvoice_PDF(savedDoc, selectedCompany, opts)}
          pdfFilename={`${savedDoc.piNumber}.pdf`}
          defaultEmailTo=""
          defaultEmailSubject={`Vendor Invoice ${savedDoc.piNumber}`}
          defaultEmailBody={`Dear Sir/Madam,\n\nPlease find attached Vendor Invoice ${savedDoc.piNumber}.\n\nThank you.`}
          docInfo={{
            docType: "Vendor Invoice",
            docNumber: savedDoc.piNumber,
            customerName: savedDoc.vendorName || "",
            companyName: (selectedCompany as any)?.name || "RSV Infotech",
            items: ((savedDoc.items as any[]) || []).filter((i: any) => i.type !== "section"),
            currency: savedDoc.currency || "SGD",
            totalAmount: Number(savedDoc.totalAmount) || 0,
          }}
          onEdit={() => {
            const editId = savedDoc.id ?? id;
            editingFromPreview.current = true;
            setShowPreview(false);
            setLocation(`/vendor-invoices/${editId}/edit`);
          }}
        />
      )}
    </div>
  );
}
