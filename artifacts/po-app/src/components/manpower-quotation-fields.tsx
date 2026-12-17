import { FormAmountInput, FormQtyInput } from "@/components/form-qty-input";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { z } from "zod";
import { useFieldArray, useFormContext, useWatch, type Control } from "react-hook-form";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ChevronDown, Pencil, Trash2, Upload, UserPlus, Users } from "lucide-react";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { SyncBridgeDatePicker } from "@/components/ui/sync-bridge-date-picker";
import { ImportItemsDialog } from "@/components/import-items-dialog";

export const BILLING_TYPES = ["Hourly", "Daily", "Monthly"];
export const EXTRA_WORK_TYPES = ["Selection", "Rest Day", "Public Holiday"];
const CREATE_DESIGNATION = "__create__";
const CREATE_WORKER = "__create_worker__";

/** OT rate = base × 1.5 (2 d.p.). Empty/invalid base → "". */
export function otRateFromBase(raw: string): string {
  const n = Number(String(raw || "").replace(/[^0-9.]/g, ""));
  if (!Number.isFinite(n) || n <= 0) return "";
  return String(Math.round(n * 1.5 * 100) / 100);
}

export const manpowerDetailsSchema = z.object({
  phone: z.string().optional(),
  project: z.string().optional(),
  workLocation: z.string().optional(),
  serviceStartDate: z.string().optional(),
  serviceEndDate: z.string().optional(),
  source: z.enum(["own", "supplier"]).optional(),
  designation: z.string().optional(),
  workers: z.string().optional(),
  hours: z.string().optional(),
  employeeIds: z.array(z.coerce.number()).optional(),
  supervisorId: z.coerce.number().nullable().optional(),
  employeeSupervisors: z.record(z.string(), z.coerce.number().nullable()).optional(),
  employeeNames: z.string().optional(),
  workerNames: z.string().optional(),
  extraWorkType: z.string().optional(),
  billingType: z.string().optional(),
  customerRate: z.string().optional(),
  customerRateOt15: z.string().optional(),
  customerRateGst: z.string().optional(),
  customerBillingRates: z.array(z.object({
    designation: z.string().optional(),
    workers: z.string().optional(),
    category: z.string().optional(),
    rate: z.string().optional(),
    gst: z.string().optional(),
  })).optional(),
  standardHours: z.string().optional(),
  weekdayOtRate: z.string().optional(),
  supplierRate: z.string().optional(),
  workingDates: z.string().optional(),
  otSupplierRate: z.string().optional(),
}).passthrough();

export const emptyManpowerDetails = {
  phone: "",
  project: "",
  workLocation: "",
  serviceStartDate: "",
  serviceEndDate: "",
  source: "own" as const,
  designation: "",
  workers: "",
  hours: "",
  employeeIds: [] as number[],
  supervisorId: null as number | null,
  employeeSupervisors: {} as Record<string, number | null>,
  employeeNames: "",
  workerNames: "",
  extraWorkType: "",
  billingType: "Hourly",
  customerRate: "",
  customerRateOt15: "",
  customerRateGst: "Applicable",
  customerBillingRates: [
    { category: "Normal Hour", rate: "", gst: "Applicable" },
    { category: "OT 1.5x", rate: "", gst: "Applicable" },
  ],
  standardHours: "8",
  weekdayOtRate: "",
  supplierRate: "",
  workingDates: "",
  otSupplierRate: "",
};

function fitAddressHeight(el: HTMLTextAreaElement) {
  el.style.height = "40px";
  el.style.height = `${Math.max(40, el.scrollHeight)}px`;
}

function GrowingAddress({ value, onChange, onBlur, name, disabled }: {
  value?: string;
  onChange: (value: string) => void;
  onBlur: () => void;
  name: string;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (ref.current) fitAddressHeight(ref.current);
  }, [value]);
  return (
    <Textarea
      ref={ref}
      name={name}
      rows={1}
      disabled={disabled}
      value={value || ""}
      onBlur={onBlur}
      onChange={(event) => {
        onChange(event.target.value);
        fitAddressHeight(event.target);
      }}
      className="h-10 min-h-10 resize-none overflow-hidden py-2 leading-5"
    />
  );
}

export function ManpowerServiceDateFields({ control }: { control: Control<any> }) {
  return (
    <>
      <FormField control={control} name="manpowerDetails.serviceStartDate" render={({ field }) => (
        <FormItem className="min-w-0">
          <FormLabel>Service Start Date</FormLabel>
          <FormControl>
            <SyncBridgeDatePicker value={field.value || ""} onChange={field.onChange} placeholder="DD/MM/YYYY" />
          </FormControl>
        </FormItem>
      )} />
      <FormField control={control} name="manpowerDetails.serviceEndDate" render={({ field }) => (
        <FormItem className="min-w-0">
          <FormLabel>Service End Date</FormLabel>
          <FormControl>
            <SyncBridgeDatePicker value={field.value || ""} onChange={field.onChange} placeholder="DD/MM/YYYY" />
          </FormControl>
        </FormItem>
      )} />
    </>
  );
}

export function ManpowerCustomerExtraFields({ control, addressName = "customerAddress" }: { control: Control<any>; addressName?: string }) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <FormField control={control} name="manpowerDetails.phone" render={({ field }) => (
        <FormItem>
          <FormLabel>Contact Number</FormLabel>
          <FormControl><Input {...field} value={field.value || ""} /></FormControl>
          <FormMessage />
        </FormItem>
      )} />
      <FormField control={control} name="manpowerDetails.workLocation" render={({ field }) => (
        <FormItem>
          <FormLabel>Work Location / Site</FormLabel>
          <FormControl><Input {...field} value={field.value || ""} /></FormControl>
          <FormMessage />
        </FormItem>
      )} />
      <FormField control={control} name={addressName} render={({ field }) => (
        <FormItem>
          <FormLabel>Address</FormLabel>
          <FormControl>
            <GrowingAddress
              name={field.name}
              value={field.value}
              onBlur={field.onBlur}
              disabled={field.disabled}
              onChange={field.onChange}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )} />
    </div>
  );
}

export function ManpowerLineItemsTable({
  control,
  fields,
  remove,
  currency,
  formatAmount,
}: {
  control: Control<any>;
  fields: { id: string }[];
  remove: (index: number) => void;
  currency: string;
  formatAmount: (value: number) => string;
}) {
  const items = useWatch({ control, name: "items" }) || [];
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="border-b text-sm text-foreground">
          <tr>
            <th className="px-6 py-3 text-left font-semibold">Designation</th>
            <th className="px-6 py-3 text-right font-semibold w-28">Workers</th>
            <th className="px-6 py-3 text-right font-semibold w-28">Hours</th>
            <th className="px-6 py-3 text-left font-semibold w-36">Billing</th>
            <th className="px-6 py-3 text-right font-semibold w-40">Customer Rate</th>
            <th className="px-6 py-3 text-right font-semibold w-24">Disc %</th>
            <th className="px-6 py-3 text-right font-semibold w-32">Amount</th>
            <th className="px-6 py-3 text-center font-semibold w-16">FOC</th>
            <th className="w-10"></th>
          </tr>
        </thead>
        <tbody>
          {fields.map((row, index) => {
            const isFoc = !!items[index]?.isFoc;
            const amount = quotationLineAmount(items[index] || {});
            return (
              <tr key={row.id} className="border-b last:border-0">
                <td className="px-4 py-3">
                  <FormField control={control} name={`items.${index}.description`} render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <Input className="h-9 border-0 bg-transparent shadow-none focus-visible:ring-1" placeholder="Designation" {...field} value={field.value || ""} />
                      </FormControl>
                    </FormItem>
                  )} />
                </td>
                <td className="px-4 py-3">
                  <FormField control={control} name={`items.${index}.qty`} render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <FormQtyInput value={field.value} onChange={(v) => field.onChange(v)} className="h-9 shadow-none focus-visible:ring-1" />
                      </FormControl>
                    </FormItem>
                  )} />
                </td>
                <td className="px-4 py-3">
                  <FormField control={control} name={`items.${index}.hours`} render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <Input inputMode="decimal" className="h-9 border-0 bg-transparent text-right shadow-none focus-visible:ring-1" placeholder="0" {...field} value={field.value ?? ""} />
                      </FormControl>
                    </FormItem>
                  )} />
                </td>
                <td className="px-4 py-3">
                  <FormField control={control} name={`items.${index}.uom`} render={({ field }) => (
                    <FormItem>
                      <Select value={field.value || "Hourly"} onValueChange={field.onChange}>
                        <FormControl>
                          <SelectTrigger className="h-9 border-0 bg-transparent shadow-none"><SelectValue /></SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {BILLING_TYPES.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
                        </SelectContent>
                      </Select>
                    </FormItem>
                  )} />
                </td>
                <td className="px-4 py-3">
                  <FormField control={control} name={`items.${index}.unitPrice`} render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <div className="flex items-center justify-end gap-2">
                          <span className="text-xs text-muted-foreground">{currency}</span>
                          <FormAmountInput value={field.value} onChange={(v) => field.onChange(v)} className="h-9 w-24 max-w-none shadow-none focus-visible:ring-1" />
                        </div>
                      </FormControl>
                    </FormItem>
                  )} />
                </td>
                <td className="px-4 py-3">
                  <FormField control={control} name={`items.${index}.discount`} render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <Input
                          inputMode="decimal"
                          className="h-9 border-0 bg-transparent text-right shadow-none focus-visible:ring-1"
                          placeholder="0"
                          value={field.value || ""}
                          onChange={(event) => field.onChange(parseFloat(event.target.value) || 0)}
                          onBlur={field.onBlur}
                          name={field.name}
                        />
                      </FormControl>
                    </FormItem>
                  )} />
                </td>
                <td className={`px-6 py-3 text-right font-medium ${isFoc ? "text-amber-600" : ""}`}>{formatAmount(amount)}</td>
                <td className="px-4 py-3 text-center">
                  <FormField control={control} name={`items.${index}.isFoc`} render={({ field }) => (
                    <FormItem className="flex items-center justify-center space-y-0">
                      <FormControl>
                        <Checkbox checked={!!field.value} onCheckedChange={field.onChange} title="Free of Charge — excluded from subtotal" />
                      </FormControl>
                    </FormItem>
                  )} />
                </td>
                <td className="px-2 py-3">
                  {fields.length > 1 && (
                    <Button type="button" variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => remove(index)}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function quotationLineAmount(item: {
  qty?: number | string;
  unitPrice?: number | string;
  discount?: number | string;
  hours?: number | string;
  uom?: string;
}) {
  const hours = Number(item?.hours) || 0;
  const uom = String(item?.uom || "").toLowerCase();
  const hourly = uom.startsWith("hour") || uom === "hr" || uom === "hrs";
  // Hourly: Amount = hours × rate (workers are headcount only, not multiplied).
  // Daily/Monthly: Amount = workers × rate.
  const disc = Number(item?.discount) || 0;
  const qty = Number(item?.qty) || 0;
  const price = Number(item?.unitPrice) || 0;
  const base = hourly ? (hours > 0 ? hours : 0) : qty;
  return Math.round(base * price * (1 - disc / 100) * 100) / 100;
}

export function blankManpowerLine(details: {
  designation: string;
  workers?: string;
  hours?: string;
  billingType?: string;
  customerRate?: string;
  supplierRate?: string;
}) {
  const customerRate = Number(details.customerRate);
  const supplierRate = Number(details.supplierRate);
  const unitPrice = customerRate > 0 ? customerRate : supplierRate > 0 ? supplierRate : 0;
  return {
    type: "item" as const,
    sectionLabel: "",
    sectionAlign: "left" as const,
    partNumber: "",
    description: details.designation,
    qty: Number(details.workers) > 0 ? Number(details.workers) : 1,
    hours: details.hours || "",
    uom: details.billingType || "Hourly",
    unitPrice,
    discount: 0,
    isFoc: false,
    itemImage: "",
  };
}

export function ManpowerRequirementsCard({
  control,
  onAddLine,
  supplierOnly = false,
  hideSource = false,
}: {
  control: Control<any>;
  onAddLine?: (line: ReturnType<typeof blankManpowerLine>) => void;
  /** Vendor quotations: only Supplier Manpower (no Own Employees). */
  supplierOnly?: boolean;
  /** Sales orders: hide Own/Supplier radio; always Own Employees. */
  hideSource?: boolean;
}) {
  const { getValues, setValue } = useFormContext();
  const watchedSource = useWatch({ control, name: "manpowerDetails.source" });
  const source = supplierOnly ? "supplier" : hideSource ? "own" : (watchedSource || "own");
  const showSupplierFields = source === "supplier";
  const showEmployeePicker = !supplierOnly && source === "own";

  useEffect(() => {
    if (supplierOnly) {
      if (watchedSource !== "supplier") {
        setValue("manpowerDetails.source", "supplier", { shouldDirty: false });
      }
      return;
    }
    if (hideSource && watchedSource !== "own") {
      setValue("manpowerDetails.source", "own", { shouldDirty: false });
    }
  }, [supplierOnly, hideSource, watchedSource, setValue]);

  const [creating, setCreating] = useState(false);
  const [draftName, setDraftName] = useState("");
  const draftNameRef = useRef("");
  const [created, setCreated] = useState<string[]>([]);
  const [addError, setAddError] = useState("");
  const [createdWorkers, setCreatedWorkers] = useState<string[]>([]);
  const [workerError, setWorkerError] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [workersDialogOpen, setWorkersDialogOpen] = useState(false);
  const [draftIds, setDraftIds] = useState<number[]>([]);
  const [createWorkerDialogOpen, setCreateWorkerDialogOpen] = useState(false);
  const [editingWorkerIndex, setEditingWorkerIndex] = useState<number | null>(null);
  const [newWorkerName, setNewWorkerName] = useState("");
  const [newWorkerDesignation, setNewWorkerDesignation] = useState("");
  const [createWorkerError, setCreateWorkerError] = useState("");
  const [selectedDesignation, setSelectedDesignation] = useState("");

  const handleSaveNewWorker = () => {
    const name = newWorkerName.replace(/^,+|,+$/g, "").trim();
    if (!name || name === CREATE_WORKER) {
      setCreateWorkerError("Please enter a valid worker name.");
      return;
    }
    const designation = newWorkerDesignation.replace(/^,+|,+$/g, "").trim();

    setCreatedWorkers((current) => (current.includes(name) ? current : [...current, name]));

    const currentWorkerNames = String(getValues("manpowerDetails.workerNames") || "");
    const existing = currentWorkerNames
      .split(",")
      .map((v) => v.trim().replace(/^,+|,+$/g, ""))
      .filter(Boolean);
    const isEditingWorker = editingWorkerIndex !== null && editingWorkerIndex >= 0 && editingWorkerIndex < existing.length;
    const next = isEditingWorker
      ? existing.map((item, i) => (i === editingWorkerIndex ? name : item))
      : existing.includes(name)
        ? existing
        : [...existing, name];
    const cleanedWorkers = next.filter(Boolean).join(", ");
    setValue("manpowerDetails.workerNames", cleanedWorkers, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
    setValue("manpowerDetails.workers", String(next.length), { shouldDirty: true, shouldTouch: true, shouldValidate: true });

    // Keep designation list parallel to worker names (one entry per worker for the view list).
    {
      const currentDesig = String(getValues("manpowerDetails.designation") || selectedDesignation || "");
      const existingDesigs = currentDesig
        .split(",")
        .map((v) => v.trim().replace(/^,+|,+$/g, ""));
      // Clamp to exactly existing.length entries (splitting "" gives [""] which is 1 extra)
      while (existingDesigs.length > existing.length) existingDesigs.pop();
      while (existingDesigs.length < existing.length) existingDesigs.push("");
      if (isEditingWorker) {
        existingDesigs[editingWorkerIndex] = designation;
      } else if (existing.includes(name)) {
        const idx = existing.indexOf(name);
        existingDesigs[idx] = designation;
      } else {
        existingDesigs.push(designation);
      }
      const cleanedDesigs = existingDesigs.slice(0, next.length).join(", ");
      setSelectedDesignation(designation);
      setValue("manpowerDetails.designation", cleanedDesigs, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
      setCreating(false);
      setDraftName("");
      draftNameRef.current = "";
    }

    setEditingWorkerIndex(null);
    setNewWorkerName("");
    setNewWorkerDesignation("");
    setCreateWorkerError("");
    setCreateWorkerDialogOpen(false);
  };

  const selectedIds = (useWatch({ control, name: "manpowerDetails.employeeIds" }) || []) as number[];
  const watchedCustomerName = String(useWatch({ control, name: "customerName" }) || "").trim();
  const watchedSupervisorId = useWatch({ control, name: "manpowerDetails.supervisorId" }) as number | null | undefined;
  const watchedEmployeeSupervisors = (useWatch({ control, name: "manpowerDetails.employeeSupervisors" }) || {}) as Record<string, number | null>;

  const { data: customersData = [] } = useQuery<Array<{ id: number; name: string; supervisors?: Array<{ id: number; name: string; mobile?: string; email?: string }> }>>({
    queryKey: ["customers"],
    queryFn: async () => {
      const res = await fetch("/api/customers", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const selectedCustomer = customersData.find(
    (c) => c.name.trim().toLowerCase() === watchedCustomerName.toLowerCase(),
  );
  const customerSupervisors = selectedCustomer?.supervisors || [];

  useEffect(() => {
    // Do not clear saved supervisorId while customersData is still loading
    if (customersData.length === 0) return;
    if (!selectedCustomer) {
      if (watchedSupervisorId != null) {
        setValue("manpowerDetails.supervisorId", null, { shouldDirty: false });
      }
      return;
    }
    const validIds = new Set(customerSupervisors.map((s) => Number(s.id)));
    if (watchedSupervisorId != null && !validIds.has(Number(watchedSupervisorId))) {
      setValue("manpowerDetails.supervisorId", null, { shouldDirty: true });
    }
    if (watchedEmployeeSupervisors && Object.keys(watchedEmployeeSupervisors).length > 0) {
      let changed = false;
      const nextMap: Record<string, number | null> = {};
      for (const [empId, supId] of Object.entries(watchedEmployeeSupervisors)) {
        if (supId != null && validIds.has(Number(supId))) {
          nextMap[empId] = supId;
        } else if (supId != null) {
          changed = true;
        }
      }
      if (changed) {
        setValue("manpowerDetails.employeeSupervisors", nextMap, { shouldDirty: true });
      }
    }
  }, [selectedCustomer?.id, customerSupervisors, watchedSupervisorId, watchedEmployeeSupervisors, setValue]);
  const watchedDesignation = String(useWatch({ control, name: "manpowerDetails.designation" }) || "").trim();
  const watchedWorkerNames = String(useWatch({ control, name: "manpowerDetails.workerNames" }) || "");
  const lineItems = useWatch({ control, name: "items" }) || [];
  const designationOptions = useMemo(() => {
    const fromLines = (lineItems as Array<{ description?: string }>)
      .map((item) => String(item?.description || "").trim())
      .filter(Boolean);
    return Array.from(new Set([
      ...created,
      ...fromLines,
      ...(selectedDesignation ? [selectedDesignation] : []),
      ...(watchedDesignation ? [watchedDesignation] : []),
    ]));
  }, [created, lineItems, selectedDesignation, watchedDesignation]);

  const workerList = useMemo(
    () => watchedWorkerNames.split(",").map((v) => v.trim()).filter(Boolean),
    [watchedWorkerNames],
  );
  const designationList = useMemo(
    () => watchedDesignation.split(",").map((v) => v.trim()),
    [watchedDesignation],
  );
  const workerOptions = useMemo(
    () => Array.from(new Set([...createdWorkers, ...workerList])),
    [createdWorkers, workerList],
  );

  useEffect(() => {
    if (watchedDesignation && !selectedDesignation) {
      setSelectedDesignation(watchedDesignation);
    }
  }, [watchedDesignation, selectedDesignation]);

  useEffect(() => {
    if (workerList.length > 0) {
      setValue("manpowerDetails.workers", String(workerList.length), { shouldDirty: true, shouldTouch: true, shouldValidate: true });
    }
  }, [workerList.length, setValue]);

  const { data: employees = [], isLoading: employeesLoading, isError: employeesError } = useQuery({
    queryKey: ["quotation-manpower-employees"],
    queryFn: fetchQuotationEmployees,
    enabled: showEmployeePicker || pickerOpen,
  });

  const employeeRows = useMemo(
    () =>
      [...employees].sort((a, b) =>
        String(a.name || "").localeCompare(String(b.name || ""), undefined, { sensitivity: "base" }),
      ),
    [employees],
  );

  const selectedSummary = useMemo(() => {
    const names = employeeRows
      .filter((e) => selectedIds.includes(Number(e.id)))
      .map((e) => e.name || String(e.employeeId || e.id));
    if (names.length) return names.join(", ");
    if (selectedIds.length) return selectedIds.length + " employee" + (selectedIds.length === 1 ? "" : "s") + " selected";
    return "";
  }, [employeeRows, selectedIds]);

  const applyEmployeeSelection = (ids: number[]) => {
    setValue("manpowerDetails.employeeIds", ids, { shouldDirty: true });
    const picked = employeeRows.filter((e) => ids.includes(Number(e.id)));
    const names = picked.map((e) => e.name || String(e.employeeId || e.id)).filter(Boolean);
    const designations = Array.from(
      new Set(picked.map((e) => String(e.designation || "").trim()).filter(Boolean)),
    );
    setValue("manpowerDetails.employeeNames", names.join(", "), { shouldDirty: true });
    setValue("manpowerDetails.designation", designations.join(", "), { shouldDirty: true });
    if (ids.length > 0) {
      setValue("manpowerDetails.workers", String(ids.length), { shouldDirty: true });
    }
    // Group selected employees by designation and populate Customer Billing Rates
    const existingRates = Array.isArray(getValues("manpowerDetails.customerBillingRates"))
      ? (getValues("manpowerDetails.customerBillingRates") as Array<{ designation?: string; rate?: string }>)
      : [];
    const rateByDesig = new Map<string, string>();
    for (const r of existingRates) {
      const key = String(r.designation || "").trim().toLowerCase();
      if (key && r.rate) rateByDesig.set(key, String(r.rate));
    }
    const grouped = new Map<string, { designation: string; count: number }>();
    for (const emp of picked) {
      const d = String(emp.designation || "").trim() || "General";
      const key = d.toLowerCase();
      const cur = grouped.get(key);
      if (cur) {
        cur.count += 1;
      } else {
        grouped.set(key, { designation: d, count: 1 });
      }
    }
    const nextBillingRows = Array.from(grouped.entries()).map(([key, g]) => ({
      designation: g.designation,
      workers: String(g.count),
      rate: rateByDesig.get(key) || "",
    }));
    setValue("manpowerDetails.customerBillingRates", nextBillingRows, { shouldDirty: true });
    setCreating(false);
    setDraftName("");
    draftNameRef.current = "";
  };

  const openPicker = () => {
    setDraftIds(selectedIds.map(Number).filter((n) => Number.isFinite(n)));
    setPickerOpen(true);
  };

  const toggleDraft = (id: number) => {
    setDraftIds((current) =>
      current.includes(id) ? current.filter((value) => value !== id) : [...current, id],
    );
  };

  const confirmPicker = () => {
    applyEmployeeSelection(draftIds);
    setPickerOpen(false);
  };

  const addingRef = useRef(false);
  const addDesignationToLines = (nameOverride?: string) => {
    if (addingRef.current) return;
    const details = getValues("manpowerDetails") || {};
    const name = String(nameOverride || details.designation || draftNameRef.current || draftName || "").trim();
    if (!name || name === CREATE_DESIGNATION) {
      setAddError("Enter a designation, then press Enter.");
      return;
    }
    addingRef.current = true;
    setAddError("");
    setCreated((current) => (current.includes(name) ? current : [...current, name]));
    const line = blankManpowerLine({ ...details, designation: name });
    draftNameRef.current = "";
    setDraftName("");
    setCreating(false);
    setValue("manpowerDetails.designation", "", { shouldDirty: true });
    setValue("manpowerDetails.workers", "", { shouldDirty: true });
    setValue("manpowerDetails.hours", "", { shouldDirty: true });
    if (onAddLine) {
      onAddLine(line);
    } else {
      const items = (getValues("items") || []) as Array<Record<string, unknown>>;
      const onlyBlank = items.length === 1
        && !String(items[0]?.description || "").trim()
        && !String(items[0]?.partNumber || "").trim();
      if (onlyBlank) {
        setValue("items.0", { ...items[0], ...line }, { shouldDirty: true, shouldValidate: true });
      } else {
        setValue("items", [...items, line], { shouldDirty: true, shouldValidate: true });
      }
    }
    queueMicrotask(() => { addingRef.current = false; });
  };

  const addOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    const input = event.currentTarget;
    if (input.placeholder === "Type a new designation") {
      draftNameRef.current = input.value;
      addDesignationToLines(input.value);
      return;
    }
    addDesignationToLines();
  };

  return (
    <Card>
      <CardHeader className="pb-4">
        <CardTitle className="text-lg">Manpower Requirements</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Source is set via supplierOnly / hideSource props — no Manpower Source UI. */}
        {!hideSource && !supplierOnly && (
          <FormField control={control} name="manpowerDetails.source" render={({ field }) => (
            <FormItem>
              <FormControl>
                <RadioGroup value={field.value || "own"} onValueChange={field.onChange} className="flex flex-wrap gap-6">
                  <label className="flex items-center gap-2 text-sm">
                    <RadioGroupItem value="own" />
                    Own Employees
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <RadioGroupItem value="supplier" />
                    Supplier Manpower
                  </label>
                </RadioGroup>
              </FormControl>
            </FormItem>
          )} />
        )}

        <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 md:grid-cols-5">
          {showEmployeePicker ? (
            <>
              <FormItem className="min-w-0">
                <FormLabel>Select Employee</FormLabel>
                <button
                  type="button"
                  onClick={openPicker}
                  className="flex h-10 w-full items-center justify-between rounded-md border border-input bg-background px-3 text-left text-sm"
                >
                  <span className={selectedSummary ? "truncate text-foreground" : "truncate text-muted-foreground"}>
                    {selectedSummary || "Select employees"}
                  </span>
                  <ChevronDown className="ml-2 h-4 w-4 shrink-0 text-muted-foreground" />
                </button>
              </FormItem>
              <FormItem className="min-w-0">
                <FormLabel>Select Supervisor</FormLabel>
                <Select
                  key={`sup-${watchedSupervisorId ?? "none"}-${customerSupervisors.length}`}
                  value={watchedSupervisorId ? String(watchedSupervisorId) : undefined}
                  onValueChange={(val) => {
                    const supId = val ? Number(val) : null;
                    setValue("manpowerDetails.supervisorId", supId, { shouldDirty: true });
                    if (selectedIds.length > 0) {
                      const nextMap = { ...(watchedEmployeeSupervisors || {}) };
                      for (const empId of selectedIds) {
                        nextMap[String(empId)] = supId;
                      }
                      setValue("manpowerDetails.employeeSupervisors", nextMap, { shouldDirty: true });
                    }
                  }}
                  disabled={!selectedCustomer || customerSupervisors.length === 0}
                >
                  <SelectTrigger className="h-10">
                    <SelectValue
                      placeholder={
                        !selectedCustomer
                          ? "Select customer first"
                          : customerSupervisors.length === 0
                            ? "No supervisors"
                            : "Select supervisor"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {customerSupervisors.map((sup) => (
                      <SelectItem key={sup.id} value={String(sup.id)}>
                        {sup.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormItem>
            </>
          ) : (
            <FormField control={control} name="manpowerDetails.workerNames" render={({ field }) => {
              const currentWorkerNames = String(field.value || watchedWorkerNames || "")
                .split(",")
                .map((v) => v.trim().replace(/^,+|,+$/g, ""))
                .filter(Boolean)
                .join(", ");
              return (
                <FormItem className="min-w-0">
                  <FormLabel>Create Worker Name</FormLabel>
                  <Select
                    value={currentWorkerNames || undefined}
                    onValueChange={(value) => {
                      setWorkerError("");
                      if (value === CREATE_WORKER) {
                        setNewWorkerName("");
                        setNewWorkerDesignation("");
                        setCreateWorkerError("");
                        setCreateWorkerDialogOpen(true);
                        return;
                      }
                      const existing = currentWorkerNames
                        .split(",")
                        .map((v) => v.trim().replace(/^,+|,+$/g, ""))
                        .filter(Boolean);
                      const next = existing.includes(value) ? existing : [...existing, value];
                      const cleaned = next.filter(Boolean).join(", ");
                      field.onChange(cleaned);
                      setValue("manpowerDetails.workerNames", cleaned, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
                      setValue("manpowerDetails.workers", String(next.length), { shouldDirty: true, shouldTouch: true, shouldValidate: true });
                      // Sync designation list to stay index-parallel with worker names
                      if (!existing.includes(value)) {
                        const currentDesig = String(getValues("manpowerDetails.designation") || "");
                        const desigParts = currentDesig.split(",").map((v) => v.trim().replace(/^,+|,+$/g, ""));
                        while (desigParts.length > existing.length) desigParts.pop();
                        while (desigParts.length < existing.length) desigParts.push("");
                        desigParts.push(""); // empty slot for the new worker
                        const newDesigStr = desigParts.slice(0, next.length).join(", ");
                        setValue("manpowerDetails.designation", newDesigStr, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
                        setSelectedDesignation("");
                      }
                    }}
                  >
                    <FormControl>
                      <SelectTrigger>
                        {currentWorkerNames ? (
                          <span className="truncate text-foreground text-left flex-1 font-normal">{currentWorkerNames}</span>
                        ) : (
                          <SelectValue placeholder="Create worker name" />
                        )}
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value={CREATE_WORKER}>Create</SelectItem>
                      {currentWorkerNames && !workerOptions.includes(currentWorkerNames) && (
                        <SelectItem value={currentWorkerNames}>{currentWorkerNames}</SelectItem>
                      )}
                      {workerOptions.map((item) => (
                        <SelectItem key={item} value={item}>{item}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {workerList.length > 0 && (
                    <button
                      type="button"
                      className="mt-1 text-left text-xs font-medium text-blue-600 hover:underline"
                      onClick={() => setWorkersDialogOpen(true)}
                    >
                      View workers ({workerList.length})
                    </button>
                  )}
                  {workerError ? <p className="text-sm font-medium text-destructive">{workerError}</p> : null}
                </FormItem>
              );
            }} />
          )}

          <FormField control={control} name="manpowerDetails.designation" render={({ field }) => {
            // If multiple workers exist, show only the last worker's designation (most recently added).
            // The full comma-separated string is stored in field.value for data purposes.
            const rawValue = field.value !== undefined && field.value !== "" ? String(field.value) : (selectedDesignation || "");
            const parts = rawValue.split(",").map((v) => v.trim()).filter(Boolean);
            const displayValue = parts.length > 1 ? (parts[parts.length - 1] || "") : (parts[0] || "");
            return (
              <FormItem className="min-w-0">
                <FormLabel>Designation</FormLabel>
                <FormControl>
                  <Input
                    {...field}
                    value={displayValue}
                    placeholder="Create designation"
                    onChange={(e) => {
                      const newVal = e.target.value;
                      setSelectedDesignation(newVal);
                      // Update the last worker's designation slot in the parallel list
                      const currentDesig = String(getValues("manpowerDetails.designation") || "");
                      const desigParts = currentDesig.split(",").map((v) => v.trim());
                      const workerCount = workerList.length;
                      if (workerCount > 1) {
                        while (desigParts.length < workerCount) desigParts.push("");
                        desigParts[workerCount - 1] = newVal;
                        const joined = desigParts.slice(0, workerCount).join(", ");
                        field.onChange(joined);
                        setValue("manpowerDetails.designation", joined, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
                      } else {
                        field.onChange(newVal);
                        setValue("manpowerDetails.designation", newVal, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
                      }
                    }}
                  />
                </FormControl>
                {addError ? <p className="text-sm font-medium text-destructive">{addError}</p> : null}
              </FormItem>
            );
          }} />

          <FormField control={control} name="manpowerDetails.workers" render={({ field }) => {
            const autoWorkers = workerList.length > 0 ? String(workerList.length) : "";
            const displayWorkers = field.value || autoWorkers || "";
            return (
              <FormItem className="min-w-0">
                <FormLabel>Number of Workers</FormLabel>
                <FormControl>
                  <Input
                    inputMode="numeric"
                    {...field}
                    value={displayWorkers}
                    onChange={(e) => {
                      field.onChange(e.target.value);
                      setValue("manpowerDetails.workers", e.target.value, { shouldDirty: true, shouldTouch: true, shouldValidate: true });
                    }}
                  />
                </FormControl>
              </FormItem>
            );
          }} />

          <FormField control={control} name="manpowerDetails.extraWorkType" render={({ field }) => (
            <FormItem className="min-w-0">
              <FormLabel>Extra Work Type</FormLabel>
              <Select value={field.value || undefined} onValueChange={field.onChange}>
                <FormControl>
                  <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                </FormControl>
                <SelectContent>
                  {EXTRA_WORK_TYPES.map((item) => (
                    <SelectItem key={item} value={item}>{item}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormItem>
          )} />

          <FormField control={control} name="manpowerDetails.billingType" render={({ field }) => (
            <FormItem className="min-w-0">
              <FormLabel>Billing Type</FormLabel>
              <Select value={field.value || undefined} onValueChange={field.onChange}>
                <FormControl>
                  <SelectTrigger><SelectValue placeholder="Select billing type" /></SelectTrigger>
                </FormControl>
                <SelectContent>
                  {BILLING_TYPES.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}
                </SelectContent>
              </Select>
            </FormItem>
          )} />
        </div>

        <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 md:grid-cols-5">
          <FormField control={control} name="manpowerDetails.customerRate" render={({ field }) => (
            <FormItem className="min-w-0">
              <FormLabel>Customer Billing Rate</FormLabel>
              <FormControl>
                <Input
                  inputMode="decimal"
                  {...field}
                  value={field.value || ""}
                  onKeyDown={addOnEnter}
                  onChange={(e) => {
                    const v = e.target.value;
                    field.onChange(v);
                    const ot = otRateFromBase(v);
                    setValue("manpowerDetails.weekdayOtRate", ot, { shouldDirty: true });
                    setValue("manpowerDetails.customerRateOt15", ot, { shouldDirty: true });
                  }}
                />
              </FormControl>
            </FormItem>
          )} />
          <FormField control={control} name="manpowerDetails.standardHours" render={({ field }) => (
            <FormItem className="min-w-0">
              <FormLabel>Standard Hours / Day</FormLabel>
              <FormControl><Input inputMode="decimal" {...field} value={field.value || ""} onKeyDown={addOnEnter} /></FormControl>
            </FormItem>
          )} />
          <FormField control={control} name="manpowerDetails.weekdayOtRate" render={({ field }) => (
            <FormItem className="min-w-0">
              <FormLabel>Customer OT Rate</FormLabel>
              <FormControl><Input inputMode="decimal" {...field} value={field.value || ""} onKeyDown={addOnEnter} /></FormControl>
            </FormItem>
          )} />
          {showSupplierFields ? (
            <>
              <FormField control={control} name="manpowerDetails.supplierRate" render={({ field }) => (
                <FormItem className="min-w-0">
                  <FormLabel>Supplier Rate</FormLabel>
                  <FormControl>
                    <Input
                      inputMode="decimal"
                      {...field}
                      value={field.value || ""}
                      onKeyDown={addOnEnter}
                      onChange={(e) => {
                        const v = e.target.value;
                        field.onChange(v);
                        setValue("manpowerDetails.otSupplierRate", otRateFromBase(v), { shouldDirty: true });
                      }}
                    />
                  </FormControl>
                </FormItem>
              )} />
              <FormField control={control} name="manpowerDetails.otSupplierRate" render={({ field }) => (
                <FormItem className="min-w-0">
                  <FormLabel>Supplier OT Rate</FormLabel>
                  <FormControl><Input inputMode="decimal" {...field} value={field.value || ""} onKeyDown={addOnEnter} /></FormControl>
                </FormItem>
              )} />
            </>
          ) : null}
        </div>

        <Dialog open={workersDialogOpen} onOpenChange={setWorkersDialogOpen}>
          <DialogContent className="z-[80] sm:max-w-[540px] gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl shadow-[0_24px_64px_rgba(15,23,42,0.22)] [&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100 [&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC]">
            <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
              <div
                className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
                aria-hidden
              />
              <DialogHeader className="relative space-y-0 text-left">
                <div className="flex items-start gap-3 pr-10">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                    <Users className="h-5 w-5" strokeWidth={2.1} />
                  </span>
                  <div className="min-w-0 pt-0.5">
                    <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                      Workers ({workerList.length})
                    </DialogTitle>
                    <p className="mt-1 text-[13px] text-[#64748B]">
                      View, edit, or remove added workers
                    </p>
                  </div>
                </div>
              </DialogHeader>
            </div>
            <div className="px-6 py-5">
              {workerList.length === 0 ? (
                <p className="py-6 text-center text-sm text-[#64748B]">No workers added yet.</p>
              ) : (
                <div className="max-h-72 overflow-y-auto rounded-xl border border-[#E5E7EB]">
                  <table className="w-full border-collapse text-left font-['Inter',sans-serif]">
                    <thead>
                      <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[13px] font-semibold text-[#334155]">
                        <th className="px-4 py-3">Worker Name</th>
                        <th className="px-4 py-3">Designation</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF2F7] text-[15px] text-[#334155]">
                      {workerList.map((w, idx) => {
                        const desig = (designationList[idx] || "").trim();
                        return (
                          <tr key={`${w}-${idx}`} className="transition-colors hover:bg-[#F8FBFF]">
                            <td className="px-4 py-3 font-medium text-[#0F172A]">{w}</td>
                            <td className="px-4 py-3 text-[#64748B]">{desig || "—"}</td>
                            <td className="px-4 py-3">
                              <div className="flex items-center justify-end gap-1">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 rounded-lg text-[#64748B] hover:bg-[#EFF6FF] hover:text-[#2563EB]"
                                  aria-label={`Edit ${w}`}
                                  title="Edit"
                                  onClick={() => {
                                    setEditingWorkerIndex(idx);
                                    setNewWorkerName(w);
                                    setNewWorkerDesignation(desig);
                                    setCreateWorkerError("");
                                    setCreateWorkerDialogOpen(true);
                                  }}
                                >
                                  <Pencil className="h-4 w-4" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 rounded-lg text-[#64748B] hover:bg-red-50 hover:text-destructive"
                                  aria-label={`Remove ${w}`}
                                  title="Delete"
                                  onClick={() => {
                                    const next = workerList.filter((_, i) => i !== idx);
                                    const nextDesigs = designationList.filter((_, i) => i !== idx);
                                    setValue("manpowerDetails.workerNames", next.join(", "), { shouldDirty: true });
                                    setValue("manpowerDetails.workers", next.length ? String(next.length) : "", { shouldDirty: true });
                                    setValue("manpowerDetails.designation", nextDesigs.join(", "), { shouldDirty: true });
                                    setSelectedDesignation(nextDesigs.filter(Boolean).join(", "));
                                  }}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <DialogFooter className="border-t border-[#EEF2F7] bg-[#FAFBFD] px-6 py-4">
              <Button
                type="button"
                variant="outline"
                className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                onClick={() => setWorkersDialogOpen(false)}
              >
                Close
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog
          open={createWorkerDialogOpen}
          onOpenChange={(open) => {
            setCreateWorkerDialogOpen(open);
            if (!open) setEditingWorkerIndex(null);
          }}
        >
          <DialogContent className="z-[80] sm:max-w-[460px] gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl shadow-[0_24px_64px_rgba(15,23,42,0.22)] [&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8 [&>button]:items-center [&>button]:justify-center [&>button]:rounded-full [&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100 [&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC]">
            <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
              <div
                className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
                aria-hidden
              />
              <DialogHeader className="relative space-y-0 text-left">
                <div className="flex items-start gap-3 pr-10">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                    <UserPlus className="h-5 w-5" strokeWidth={2.1} />
                  </span>
                  <div className="min-w-0 pt-0.5">
                    <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                      {editingWorkerIndex !== null ? "Edit Worker" : "Create Worker"}
                    </DialogTitle>
                    <p className="mt-1 text-[13px] text-[#64748B]">
                      {editingWorkerIndex !== null ? "Update worker name and designation" : "Add a new worker and designation"}
                    </p>
                  </div>
                </div>
              </DialogHeader>
            </div>
            <div className="space-y-4 px-6 py-5">
              <div className="space-y-1.5">
                <Label htmlFor="create-worker-name" className="font-sans text-[16px] font-semibold text-[#334155]">
                  Worker Name <span className="text-[#EF4444]">*</span>
                </Label>
                <Input
                  id="create-worker-name"
                  placeholder="Enter worker name"
                  value={newWorkerName}
                  onChange={(e) => {
                    setNewWorkerName(e.target.value);
                    setCreateWorkerError("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.stopPropagation();
                      handleSaveNewWorker();
                    }
                  }}
                  className="h-11 rounded-xl border-[#E2E8F0] bg-white text-[14px] text-[#0F172A]"
                  autoFocus
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="create-worker-designation" className="font-sans text-[16px] font-semibold text-[#334155]">
                  Designation
                </Label>
                <Input
                  id="create-worker-designation"
                  placeholder="Enter designation (e.g. Electrician, Welder)"
                  value={newWorkerDesignation}
                  onChange={(e) => setNewWorkerDesignation(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.stopPropagation();
                      handleSaveNewWorker();
                    }
                  }}
                  className="h-11 rounded-xl border-[#E2E8F0] bg-white text-[14px] text-[#0F172A]"
                />
              </div>
              {createWorkerError ? (
                <p className="text-xs font-medium text-destructive">{createWorkerError}</p>
              ) : null}
            </div>
            <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFD] px-6 py-4">
              <Button
                type="button"
                variant="outline"
                className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                onClick={() => setCreateWorkerDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                onClick={handleSaveNewWorker}
                style={{
                  backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                  backgroundColor: "#2B7BE8",
                  borderColor: "transparent",
                }}
                className="h-10 rounded-xl border-0 px-5 font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] transition-opacity hover:opacity-95"
              >
                Save
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <Dialog open={pickerOpen} onOpenChange={setPickerOpen}>
          <DialogContent className="z-[80] flex max-h-[80vh] max-w-lg flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Select Employees</DialogTitle>
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto rounded-md border">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-muted">
                  <tr className="border-b text-left">
                    <th className="w-12 px-3 py-2" />
                    <th className="px-3 py-2 font-medium">Employee Name</th>
                    <th className="px-3 py-2 font-medium">Designation</th>
                  </tr>
                </thead>
                <tbody>
                  {employeesLoading ? (
                    <tr>
                      <td colSpan={3} className="px-3 py-6 text-center text-muted-foreground">Loading employees…</td>
                    </tr>
                  ) : employeesError ? (
                    <tr>
                      <td colSpan={3} className="px-3 py-6 text-center text-destructive">Could not load employees.</td>
                    </tr>
                  ) : employeeRows.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="px-3 py-6 text-center text-muted-foreground">No employees found.</td>
                    </tr>
                  ) : (
                    employeeRows.map((employee) => {
                      const id = Number(employee.id);
                      const checked = draftIds.includes(id);
                      return (
                        <tr
                          key={id}
                          className="cursor-pointer border-b last:border-0 hover:bg-muted/40"
                          onClick={() => toggleDraft(id)}
                        >
                          <td className="px-3 py-2">
                            <Checkbox
                              checked={checked}
                              onCheckedChange={() => toggleDraft(id)}
                              onClick={(event) => event.stopPropagation()}
                              aria-label={"Select " + (employee.name || "employee")}
                            />
                          </td>
                          <td className="px-3 py-2">{employee.name || "—"}</td>
                          <td className="px-3 py-2">{employee.designation || "—"}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPickerOpen(false)}>Cancel</Button>
              <Button type="button" onClick={confirmPicker} disabled={draftIds.length === 0}>
                Select{draftIds.length ? " (" + draftIds.length + ")" : ""}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  );
}

type QuotationEmployeeOption = {
  id: number;
  name?: string | null;
  employeeId?: string | null;
  designation?: string | null;
  perHourCharge?: string | number | null;
};

async function fetchQuotationEmployees(): Promise<QuotationEmployeeOption[]> {
  const res = await fetch("/api/employees", { credentials: "include" });
  if (!res.ok) throw new Error("Failed to load employees");
  const data = await res.json();
  return Array.isArray(data)
    ? data.filter((e: any) => !e.demobilizationDate && e.status !== "resigned" && e.status !== "terminated")
    : [];
}

export function ManpowerCustomerBillingRatesViewCard({
  manpowerDetails,
  currency = "SGD",
  title = "Customer Billing",
  items,
}: {
  manpowerDetails: any;
  currency?: string;
  title?: string;
  items?: any[];
}) {
  const md = manpowerDetails && typeof manpowerDetails === "object" ? manpowerDetails : {};
  const isSupplier = md.source === "supplier" || /supplier/i.test(title);
  const normalFallback = isSupplier ? (md.supplierRate || md.customerRate) : md.customerRate;
  const otFallback = isSupplier ? (md.otSupplierRate || md.weekdayOtRate) : (md.customerRateOt15 || md.weekdayOtRate);

  let rawRates: Array<{ category?: string; rate?: string | number; gst?: string }> =
    Array.isArray(md.customerBillingRates) && md.customerBillingRates.length > 0
      ? md.customerBillingRates
      : [
        ...(normalFallback
          ? [{ category: "Normal Hour", rate: normalFallback, gst: md.customerRateGst || md.gst || "Applicable" }]
          : []),
        ...(otFallback
          ? [{ category: "OT 1.5x", rate: otFallback, gst: md.customerRateGst || md.gst || "Applicable" }]
          : []),
      ];

  if (rawRates.length === 0 && Array.isArray(items) && items.length > 0) {
    const regularItems = items.filter((it: any) => it.type !== "section");
    const firstItem = regularItems.find((it: any) => Number(it.unitPrice) > 0) || regularItems[0];
    if (firstItem) {
      const up = Number(firstItem.unitPrice) || 0;
      const otVal = Number((firstItem as any).otUnitPrice) || Number((firstItem as any).otRate) || (up > 0 ? Math.round(up * 1.5 * 100) / 100 : 0);
      const gst = (firstItem as any).gst || md.customerRateGst || "Applicable";
      if (up > 0) {
        rawRates.push({ category: "Normal Hour", rate: up, gst });
      }
      if (otVal > 0) {
        rawRates.push({ category: "OT 1.5x", rate: otVal, gst });
      }
    }
  }

  if (rawRates.length === 0) {
    rawRates.push({ category: "Normal Hour", rate: "", gst: "Applicable" });
    rawRates.push({ category: "OT 1.5x", rate: "", gst: "Applicable" });
  }

  const rows = rawRates;

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 border-y text-xs text-muted-foreground uppercase">
            <tr>
              <th className="px-6 py-2.5 text-left w-14">S.No</th>
              <th className="px-6 py-2.5 text-left">Designation</th>
              <th className="px-6 py-2.5 text-center">No. of Workers</th>
              <th className="px-6 py-2.5 text-right">Rate per Hour</th>
              <th className="px-6 py-2.5 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((row: any, idx: number) => {
              const workersNum = Number(row.workers) || 0;
              const rateNum = Number(row.rate);
              const hasRate = Number.isFinite(rateNum) && String(row.rate ?? "").trim() !== "";
              const rateStr = hasRate
                ? `${currency} ${rateNum.toFixed(2)}`
                : (row.rate ? String(row.rate) : "—");
              const totalNum = workersNum * (hasRate ? rateNum : 0);
              return (
                <tr key={idx} className="hover:bg-muted/20">
                  <td className="px-6 py-2.5 text-muted-foreground">{idx + 1}</td>
                  <td className="px-6 py-2.5 font-medium">{row.designation || row.category || "—"}</td>
                  <td className="px-6 py-2.5 text-center tabular-nums">{workersNum}</td>
                  <td className="px-6 py-2.5 text-right font-mono tabular-nums">{rateStr}</td>
                  <td className="px-6 py-2.5 text-right font-mono font-semibold tabular-nums">
                    {currency} {totalNum.toFixed(2)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

export function ManpowerCustomerBillingRatesCard({
  control,
  title = "Customer Billing",
  overseas,
}: {
  control: Control<any>;
  title?: string;
  overseas?: {
    checked: boolean;
    onCheckedChange: (v: boolean) => void;
    taxPercent: number;
  };
}) {
  const { setValue, getValues } = useFormContext();
  const [importOpen, setImportOpen] = useState(false);
  const { fields, append, remove } = useFieldArray({
    control,
    name: "manpowerDetails.customerBillingRates",
  });

  const watchedRows = (useWatch({ control, name: "manpowerDetails.customerBillingRates" }) || []) as Array<{
    type?: "item" | "section";
    sectionLabel?: string;
    designation?: string;
    workers?: string;
    hours?: string;
    rate?: string;
  }>;

  return (
    <>
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <CardTitle className="text-lg">{title}</CardTitle>
            <div className="flex items-center gap-4 flex-wrap">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 text-xs"
                onClick={() => append({ type: "item", designation: "", workers: "", hours: "", rate: "" })}
              >
                + Add Line
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 text-xs"
                onClick={() => append({ type: "section", sectionLabel: "", designation: "", workers: "", hours: "", rate: "" })}
              >
                + Add Section
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 text-xs text-primary border-primary/40 hover:bg-primary/5"
                onClick={() => setImportOpen(true)}
              >
                <Upload className="h-3 w-3" /> Import from PDF / Excel
              </Button>
              {overseas && (
                <>
                  <div className="flex items-center gap-3">
                    <span className="text-sm text-muted-foreground">Overseas / Export</span>
                    <Switch checked={overseas.checked} onCheckedChange={overseas.onCheckedChange} />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm text-muted-foreground">GST:</span>
                    <span className="text-sm font-medium">{overseas.taxPercent}%</span>
                  </div>
                </>
              )}
            </div>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-hidden rounded-b-lg border-t border-[#E5E7EB]">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#DBEAFE] text-left">
                  <th className="w-14 px-4 py-2.5 font-semibold text-[#1E3A5F]">S.No</th>
                  <th className="px-4 py-2.5 font-semibold text-[#1E3A5F]">Designation</th>
                  <th className="w-36 px-4 py-2.5 font-semibold text-[#1E3A5F]">No. of Workers</th>
                  <th className="w-32 px-4 py-2.5 font-semibold text-[#1E3A5F]">No. of Hours</th>
                  <th className="w-44 px-4 py-2.5 font-semibold text-[#1E3A5F]">Rate per Hour</th>
                  <th className="w-36 px-4 py-2.5 font-semibold text-[#1E3A5F]">Total</th>
                  <th className="w-10" />
                </tr>
              </thead>
              <tbody>
                {watchedRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-xs text-muted-foreground">
                      Select employees above or click &quot;+ Add Line&quot; to add designation billing rates.
                    </td>
                  </tr>
                ) : (() => {
                  let _n = 0; return watchedRows.map((row, index) => {
                    if (row?.type === "section") {
                      return (
                        <tr key={fields[index]?.id || `billing-section-${index}`} className="border-b border-[#E5E7EB] bg-muted/30 last:border-0">
                          <td colSpan={6} className="px-4 py-2">
                            <FormField control={control} name={`manpowerDetails.customerBillingRates.${index}.sectionLabel`} render={({ field }) => (
                              <FormItem className="space-y-0">
                                <FormControl>
                                  <Input className="h-9 font-semibold bg-white" placeholder="Section Title" {...field} value={field.value || ""} />
                                </FormControl>
                              </FormItem>
                            )} />
                          </td>
                          <td className="px-2 py-2 text-center">
                            <Button type="button" variant="ghost" size="icon" className="h-8 w-8 text-destructive" onClick={() => remove(index)}>
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </td>
                        </tr>
                      );
                    }
                    const sNo = ++_n;
                    const w = Number(watchedRows[index]?.workers || 0);
                    const h = watchedRows[index]?.hours !== undefined && watchedRows[index]?.hours !== "" ? Number(watchedRows[index]?.hours) : 1;
                    const r = Number(watchedRows[index]?.rate || 0);
                    const total = (Number.isFinite(w) && Number.isFinite(h) && Number.isFinite(r) ? w * h * r : 0).toFixed(2);
                    return (
                      <tr key={fields[index]?.id || `billing-rate-${index}`} className="border-b border-[#E5E7EB] bg-white last:border-0">
                        <td className="px-4 py-2 text-xs font-medium text-slate-600">{sNo}</td>
                        <td className="px-4 py-2">
                          <FormField control={control} name={`manpowerDetails.customerBillingRates.${index}.designation`} render={({ field }) => (
                            <FormItem className="space-y-0">
                              <FormControl>
                                <Input className="h-9" placeholder="" {...field} value={field.value || ""} />
                              </FormControl>
                            </FormItem>
                          )} />
                        </td>
                        <td className="px-4 py-2">
                          <FormField control={control} name={`manpowerDetails.customerBillingRates.${index}.workers`} render={({ field }) => (
                            <FormItem className="space-y-0">
                              <FormControl>
                                <Input
                                  inputMode="numeric"
                                  className="h-9"
                                  placeholder=""
                                  value={field.value || ""}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    if (v !== "" && !/^\d*$/.test(v)) return;
                                    field.onChange(v);
                                  }}
                                />
                              </FormControl>
                            </FormItem>
                          )} />
                        </td>
                        <td className="px-4 py-2">
                          <FormField control={control} name={`manpowerDetails.customerBillingRates.${index}.hours`} render={({ field }) => (
                            <FormItem className="space-y-0">
                              <FormControl>
                                <Input
                                  inputMode="decimal"
                                  className="h-9"
                                  placeholder=""
                                  value={field.value || ""}
                                  onChange={(e) => {
                                    const v = e.target.value;
                                    if (v !== "" && !/^\d*\.?\d*$/.test(v)) return;
                                    field.onChange(v);
                                  }}
                                />
                              </FormControl>
                            </FormItem>
                          )} />
                        </td>
                        <td className="px-4 py-2">
                          <FormField control={control} name={`manpowerDetails.customerBillingRates.${index}.rate`} render={({ field }) => (
                            <FormItem className="space-y-0">
                              <FormControl>
                                <div className="flex items-center gap-2">
                                  <span className="text-muted-foreground">$</span>
                                  <Input
                                    inputMode="decimal"
                                    className="h-9"
                                    placeholder=""
                                    name={field.name}
                                    ref={field.ref}
                                    onBlur={field.onBlur}
                                    value={field.value || ""}
                                    onChange={(e) => {
                                      const v = e.target.value;
                                      if (v !== "" && !/^\d*\.?\d*$/.test(v)) return;
                                      field.onChange(v);
                                    }}
                                  />
                                </div>
                              </FormControl>
                            </FormItem>
                          )} />
                        </td>
                        <td className="px-4 py-2 font-mono text-sm font-semibold text-slate-800">
                          $ {total}
                        </td>
                        <td className="px-2 py-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-destructive"
                            onClick={() => remove(index)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </td>
                      </tr>
                    );
                  });
                })()}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
      <ImportItemsDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImport={(imported, replace) => {
          const mapped = imported.map((it) => ({
            designation: String(it.description || it.partNumber || "").trim(),
            workers: String(it.qty > 0 ? Math.round(it.qty) : 1),
            hours: "1",
            rate: it.unitPrice > 0 ? String(it.unitPrice) : "",
          }));
          if (replace) {
            setValue("manpowerDetails.customerBillingRates", mapped, { shouldDirty: true });
          } else {
            for (const row of mapped) append(row);
          }
          setImportOpen(false);
        }}
      />
    </>
  );
}


const salesManpowerShape = {
  customerPoNumber: z.string().optional(),
  customerPoDate: z.string().optional(),
  workLocation: z.string().optional(),
  project: z.string().optional(),
  poDate: z.string().optional(),
  poStartDate: z.string().optional(),
  poEndDate: z.string().optional(),
  source: z.enum(["own", "supplier"]).optional(),
  designation: z.string().optional(),
  workers: z.string().optional(),
  hours: z.string().optional(),
  employeeIds: z.array(z.coerce.number()).optional(),
  supervisorId: z.coerce.number().nullable().optional(),
  employeeSupervisors: z.record(z.string(), z.coerce.number().nullable()).optional(),
  employeeNames: z.string().optional(),
  workerNames: z.string().optional(),
  extraWorkType: z.string().optional(),
  billingType: z.string().optional(),
  customerRate: z.string().optional(),
  customerRateOt15: z.string().optional(),
  customerRateGst: z.string().optional(),
  customerBillingRates: z.array(z.object({
    designation: z.string().optional(),
    workers: z.string().optional(),
    category: z.string().optional(),
    rate: z.string().optional(),
    gst: z.string().optional(),
  })).optional(),
  standardHours: z.string().optional(),
  weekdayOtRate: z.string().optional(),
  supplierRate: z.string().optional(),
  workingDates: z.string().optional(),
  otSupplierRate: z.string().optional(),
};

// Extra keys pass through at runtime; forms are typed by the named fields only.
export const salesManpowerSchema = z.object(salesManpowerShape).passthrough() as unknown as z.ZodType<SalesManpowerDetails>;
export type SalesManpowerDetails = z.infer<z.ZodObject<typeof salesManpowerShape>>;

export const emptySalesManpower: SalesManpowerDetails = {
  customerPoNumber: "",
  customerPoDate: "",
  workLocation: "",
  project: "",
  poDate: "",
  poStartDate: "",
  poEndDate: "",
  source: "own",
  designation: "",
  workers: "",
  hours: "",
  employeeIds: [],
  employeeNames: "",
  workerNames: "",
  extraWorkType: "",
  billingType: "Hourly",
  customerRate: "",
  customerRateOt15: "",
  customerRateGst: "Applicable",
  customerBillingRates: [
    { category: "Normal Hour", rate: "", gst: "Applicable" },
    { category: "OT 1.5x", rate: "", gst: "Applicable" },
  ],
  standardHours: "8",
  weekdayOtRate: "",
  supplierRate: "",
  workingDates: "",
  otSupplierRate: "",
};

export const invoiceManpowerSchema = z.object({
  workLocation: z.string().optional(),
}).passthrough();

export const emptyInvoiceManpower = {
  workLocation: "",
};

export function ManpowerInvoiceWorkLocation({ control }: { control: Control<any> }) {
  return (
    <FormField control={control} name="manpowerDetails.workLocation" render={({ field }) => (
      <FormItem>
        <FormLabel className="flex min-h-7 items-center">Work Location / Site</FormLabel>
        <FormControl><Input {...field} value={field.value || ""} /></FormControl>
      </FormItem>
    )} />
  );
}

export function ManpowerSalesCustomerFields({ control }: { control: Control<any> }) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
      <FormField control={control} name="manpowerDetails.customerPoNumber" render={({ field }) => (
        <FormItem>
          <FormLabel>Customer PO Number</FormLabel>
          <FormControl><Input {...field} value={field.value || ""} /></FormControl>
        </FormItem>
      )} />
      <FormField control={control} name="manpowerDetails.customerPoDate" render={({ field }) => (
        <FormItem>
          <FormLabel>Customer PO Date</FormLabel>
          <FormControl>
            <SyncBridgeDatePicker value={field.value || ""} onChange={field.onChange} placeholder="DD/MM/YYYY" />
          </FormControl>
        </FormItem>
      )} />
      <FormField control={control} name="manpowerDetails.workLocation" render={({ field }) => (
        <FormItem>
          <FormLabel>Work Location / Site</FormLabel>
          <FormControl><Input {...field} value={field.value || ""} /></FormControl>
        </FormItem>
      )} />
    </div>
  );
}

export function ManpowerSalesDateFields({ control, children }: { control: Control<any>; children?: ReactNode }) {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
      <FormField control={control} name="manpowerDetails.poDate" render={({ field }) => (
        <FormItem className="min-w-0">
          <FormLabel>PO Date</FormLabel>
          <FormControl>
            <SyncBridgeDatePicker value={field.value || ""} onChange={field.onChange} placeholder="DD/MM/YYYY" />
          </FormControl>
        </FormItem>
      )} />
      {children}
    </div>
  );
}
