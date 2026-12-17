import { useState, useEffect, useMemo, useRef } from "react";
import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertAssetSchema, type Employee, type Asset } from "@shared/schema";
import { z } from "zod";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useGetSettings, getGetSettingsQueryKey } from "@workspace/api-client-react";
import { previewRunningNumber } from "@/lib/running-number";
import { apiRequest, parseApiResponse } from "@/operations-8june/lib/queryClient";
import { useAiAgentFormFill } from "@/hooks/useAiAgentFormFill";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { DatePicker } from "@/operations-8june/components/ui/date-picker";
import { ModalSectionHeader } from "@/operations-8june/components/forms/FormModalShell";
import {
  downloadAssetAttachment,
  formatFileSize,
  loadAssetAttachments,
  mimeFromFileName,
  readFileAsDataUrl,
  saveAssetAttachments,
  saveAssetPrimaryImage,
  viewAssetAttachment,
  type AssetAttachment,
} from "@/operations-8june/lib/asset-attachments";
import { 
  Package, 
  HelpCircle,
  UserPlus,
  Plus,
  Pencil,
  Download,
  X,
  Calculator,
  Camera,
  CloudUpload,
  FileText,
} from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

const assetFieldGridClass =
  "grid grid-cols-1 items-start gap-x-4 gap-y-6 sm:grid-cols-2 xl:grid-cols-4";
const formLabelClass =
  "flex min-h-7 items-center gap-1.5 text-[17px] font-semibold leading-none text-[#334155]";
const formItemClass = "flex h-full flex-col gap-2 space-y-0";
const formControlClass = "h-11 w-full";

// Asset types for dropdown
const assetTypes = [
  "Laptop", "Desktop", "Monitor", "Phone", "Tablet", "Server", 
  "Printer", "Scanner", "Router", "Switch", "Projector", "Camera"
];

// Asset categories for dropdown
const assetCategories = [
  "Hardware", "Software", "Furniture", "Office Equipment", "Network Equipment"
];

// Manufacturers for dropdown
const manufacturers = [
  "Apple", "Dell", "HP", "Lenovo", "Microsoft", "Samsung", "LG", 
  "Asus", "Acer", "Canon", "Epson", "Cisco", "Netgear"
];

// Locations for dropdown
const locations = [
  "Headquarters", "Branch Office", "Remote", "Warehouse", "IT Room", 
  "Conference Room", "Reception"
];

type CustomOptionTarget = "type" | "category" | "manufacturer" | "location";

const optionLabels: Record<CustomOptionTarget, string> = {
  type: "Asset Name",
  category: "Asset Category",
  manufacturer: "Manufacturer",
  location: "Location",
};

function loadCustomOptions(target: CustomOptionTarget): string[] {
  try {
    const value = localStorage.getItem(`asset-custom-options-${target}`);
    const parsed = value ? JSON.parse(value) : [];
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
}

function loadOptionRenames(target: CustomOptionTarget): Record<string, string> {
  try {
    const value = localStorage.getItem(`asset-option-renames-${target}`);
    const parsed = value ? JSON.parse(value) : {};
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed).filter(
        (entry): entry is [string, string] => typeof entry[0] === "string" && typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

function capitalizeStart(value: string): string {
  const text = value.trim();
  if (!text) return text;
  return text
    .split(/([\s_-]+)/)
    .map((part) => (/^[\s_-]+$/.test(part) ? part : part.charAt(0).toUpperCase() + part.slice(1)))
    .join("");
}

function applyOptionRenames(options: string[], renames: Record<string, string>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const option of options) {
    const renamed = renames[option.trim().toLowerCase()] ?? option;
    const key = renamed.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(renamed);
  }
  return result;
}

type OptionDialogState =
  | { mode: "create"; target: CustomOptionTarget }
  | { mode: "edit"; target: CustomOptionTarget; original: string };

// Depreciation methods
const depreciationMethods = [
  "Straight Line", "Reducing Balance", "Sum of Years Digits"
];

const depreciationFrequencies = ["Monthly", "Quarterly", "Yearly"];
const depreciationBooks = ["Financial (SFRS(I))", "Tax", "Management"];
const usefulLifeUnits = ["Years", "Months"];

const optionalDate = z.union([z.date(), z.string(), z.null(), z.undefined()]).optional().transform((val) => {
  if (val == null || val === "") return undefined;
  if (val instanceof Date) return !Number.isNaN(val.getTime()) ? val : undefined;
  const parsed = new Date(val);
  return !Number.isNaN(parsed.getTime()) ? parsed : undefined;
});

// Enhanced form schema with better validation
const formSchema = insertAssetSchema.extend({
  tag: z.string().optional(),
  type: z.string().min(1, "Asset name is required"),
  category: z.string().min(1, "Asset category is required"),
  serial: z.string().optional(),
  model: z.string().optional(),
  manufacturer: z.string().optional(),
  status: z.string().min(1, "Assignment Status is required"),
  condition: z.string().optional(),
  assignedTo: z.string().optional(),
  location: z.string().optional(),
  vendor: z.string().optional(),
  invoiceNumber: z.string().optional(),
  purchaseDate: optionalDate,
  warrantyExpiry: optionalDate,
  depreciationStartDate: optionalDate,
  usefulLifeYears: z.coerce.number().min(1).max(100).optional(),
  usefulLifeUnit: z.string().optional(),
  depreciationMethod: z.string().optional(),
  residualValue: z.string().optional(),
  depreciationFrequency: z.string().optional(),
  depreciationBook: z.string().optional(),
  assetImage: z.string().optional().nullable(),
  description: z.string().optional(),
});

type AssetFormData = z.infer<typeof formSchema>;
// What is sent: dates go as ISO strings.
type AssetPayload = Omit<AssetFormData, "purchaseDate" | "warrantyExpiry" | "depreciationStartDate"> & { purchaseDate?: string; warrantyExpiry?: string; depreciationStartDate?: string };

interface AssetFormProps {
  assetId?: number;
  initialAsset?: Asset | null;
  onSuccess?: () => void;
  formId?: string;
  hideFooter?: boolean;
  onPendingChange?: (pending: boolean) => void;
}

type AssetRecord = Record<string, unknown>;

function pickField(data: AssetRecord, camel: string, snake: string): unknown {
  return data[camel] ?? data[snake];
}

function residualFieldValue(value: unknown): string {
  if (value == null || String(value).trim() === "") return "";
  const n = Number(value);
  if (!Number.isFinite(n) || n === 0) return "";
  return String(value);
}

function normalizeAssetRecord(data: AssetRecord): AssetRecord {
  const type =
    pickField(data, "type", "asset_type") ??
    pickField(data, "assetType", "asset_type") ??
    pickField(data, "assetName", "asset_name") ??
    pickField(data, "name", "name");
  return {
    ...data,
    tag: pickField(data, "tag", "tag"),
    type,
    category: pickField(data, "category", "category"),
    serial: pickField(data, "serial", "serial"),
    model: pickField(data, "model", "model"),
    manufacturer: pickField(data, "manufacturer", "manufacturer"),
    status: pickField(data, "status", "status"),
    condition: pickField(data, "condition", "condition"),
    assignedTo: pickField(data, "assignedTo", "assigned_to"),
    location: pickField(data, "location", "location"),
    vendor: pickField(data, "vendor", "vendor"),
    invoiceNumber: pickField(data, "invoiceNumber", "invoice_number"),
    purchaseDate: pickField(data, "purchaseDate", "purchase_date"),
    warrantyExpiry: pickField(data, "warrantyExpiry", "warranty_expiry"),
    depreciationStartDate: pickField(data, "depreciationStartDate", "depreciation_start_date"),
    usefulLifeYears: pickField(data, "usefulLifeYears", "useful_life_years"),
    usefulLifeUnit: pickField(data, "usefulLifeUnit", "useful_life_unit"),
    depreciationMethod: pickField(data, "depreciationMethod", "depreciation_method"),
    residualValue: pickField(data, "residualValue", "residual_value"),
    depreciationFrequency: pickField(data, "depreciationFrequency", "depreciation_frequency"),
    depreciationBook: pickField(data, "depreciationBook", "depreciation_book"),
    assetImage: pickField(data, "assetImage", "asset_image"),
    description: pickField(data, "description", "description"),
    vendorId: pickField(data, "vendorId", "vendor_id"),
    cost: pickField(data, "cost", "cost"),
  };
}

function matchSelectValue(
  stored: unknown,
  options: readonly string[],
  renames: Record<string, string> = {},
): string {
  if (stored == null || stored === "") return "";
  const normalized = String(stored).trim().toLowerCase();
  if (normalized === "other") return "";

  // Prefer renamed label so SelectItem value (option.toLowerCase()) matches.
  const renamedTo = renames[normalized];
  if (renamedTo && renamedTo.trim()) {
    return renamedTo.trim().toLowerCase();
  }

  const match = options.find((option) => option.toLowerCase() === normalized);
  if (match) return match.toLowerCase();

  for (const to of Object.values(renames)) {
    if (to.trim().toLowerCase() === normalized) return to.trim().toLowerCase();
  }

  return normalized;
}

function withStoredOption(options: readonly string[], stored: unknown): string[] {
  if (stored == null || String(stored).trim() === "") return [...options];
  const normalized = String(stored).trim().toLowerCase();
  if (normalized === "other") return [...options];
  if (options.some((option) => option.toLowerCase() === normalized)) return [...options];
  return [...options, String(stored).trim()];
}

function getExistingAssetOptions(
  assets: AssetRecord[],
  camelField: string,
  snakeField: string,
): string[] {
  const seen = new Set<string>();
  return assets.flatMap((asset) => {
    const value = pickField(asset, camelField, snakeField);
    if (value == null) return [];
    const label = String(value).trim();
    const normalized = label.toLowerCase();
    if (!label || normalized === "other" || seen.has(normalized)) return [];
    seen.add(normalized);
    return [label];
  });
}

function mergeOptions(...groups: readonly string[][]): string[] {
  const seen = new Set<string>();
  return groups.flatMap((group) =>
    group.filter((option) => {
      const normalized = option.trim().toLowerCase();
      if (!normalized || normalized === "other" || seen.has(normalized)) return false;
      seen.add(normalized);
      return true;
    }),
  );
}

function toDateValue(value: unknown): Date | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(date.getTime()) ? undefined : date;
}

function mapAssetToFormValues(data: AssetRecord): AssetFormData {
  const normalized = normalizeAssetRecord(data);
  return {
    tag: String(normalized.tag ?? ""),
    type: matchSelectValue(normalized.type, assetTypes),
    category: matchSelectValue(normalized.category, assetCategories),
    serial: String(normalized.serial ?? ""),
    model: String(normalized.model ?? ""),
    manufacturer: matchSelectValue(normalized.manufacturer, manufacturers),
    status:
      matchSelectValue(normalized.status, ["available", "assigned", "maintenance", "retired", "disposed"]) ||
      "available",
    condition:
      matchSelectValue(normalized.condition, ["new", "used", "refurbished", "damaged"]) || "new",
    assignedTo: String(normalized.assignedTo ?? ""),
    location: matchSelectValue(normalized.location, locations),
    vendor: String(normalized.vendor ?? ""),
    invoiceNumber: String(normalized.invoiceNumber ?? ""),
    purchaseDate: toDateValue(normalized.purchaseDate),
    warrantyExpiry: toDateValue(normalized.warrantyExpiry),
    depreciationStartDate: toDateValue(normalized.depreciationStartDate),
    usefulLifeYears: normalized.usefulLifeYears != null && normalized.usefulLifeYears !== ""
      ? Number(normalized.usefulLifeYears)
      : undefined,
    usefulLifeUnit:
      matchSelectValue(normalized.usefulLifeUnit || "Years", usefulLifeUnits) || "Years",
    depreciationMethod:
      matchSelectValue(normalized.depreciationMethod, depreciationMethods) || "straight line",
    residualValue: residualFieldValue(normalized.residualValue),
    depreciationFrequency:
      matchSelectValue(normalized.depreciationFrequency || "Monthly", depreciationFrequencies) ||
      "Monthly",
    depreciationBook:
      matchSelectValue(
        normalized.depreciationBook || "Financial (SFRS(I))",
        depreciationBooks,
      ) || "Financial (SFRS(I))",
    assetImage: String(normalized.assetImage ?? "") || "",
    description: String(normalized.description ?? ""),
    vendorId: normalized.vendorId as number | undefined,
    cost: normalized.cost as string | undefined,
  };
}

const emptyFormValues: AssetFormData = {
  tag: "",
  type: "",
  category: "",
  serial: "",
  model: "",
  manufacturer: "",
  status: "available",
  condition: "new",
  assignedTo: "",
  location: "",
  vendor: "",
  invoiceNumber: "",
  purchaseDate: undefined,
  warrantyExpiry: undefined,
  depreciationStartDate: undefined,
  usefulLifeYears: undefined,
  usefulLifeUnit: "Years",
  depreciationMethod: "straight line",
  residualValue: "",
  depreciationFrequency: "Monthly",
  depreciationBook: "Financial (SFRS(I))",
  assetImage: "",
  description: "",
  vendorId: undefined,
  cost: undefined,
};

const ASSET_FORM_DRAFT_KEY = "asset-form-return-draft";

type AssetFormDraft = {
  assetId?: number;
  values: Record<string, unknown>;
  attachments: AssetAttachment[];
};

function serializeAssetFormValues(values: AssetFormData): Record<string, unknown> {
  return {
    ...values,
    purchaseDate:
      values.purchaseDate instanceof Date && !Number.isNaN(values.purchaseDate.getTime())
        ? values.purchaseDate.toISOString()
        : undefined,
    warrantyExpiry:
      values.warrantyExpiry instanceof Date && !Number.isNaN(values.warrantyExpiry.getTime())
        ? values.warrantyExpiry.toISOString()
        : undefined,
    depreciationStartDate:
      values.depreciationStartDate instanceof Date &&
      !Number.isNaN(values.depreciationStartDate.getTime())
        ? values.depreciationStartDate.toISOString()
        : undefined,
  };
}

function deserializeAssetFormValues(raw: Record<string, unknown>): Partial<AssetFormData> {
  const next = { ...raw };
  if (typeof next.purchaseDate === "string") next.purchaseDate = toDateValue(next.purchaseDate);
  if (typeof next.warrantyExpiry === "string") next.warrantyExpiry = toDateValue(next.warrantyExpiry);
  if (typeof next.depreciationStartDate === "string") {
    next.depreciationStartDate = toDateValue(next.depreciationStartDate);
  }
  return next as Partial<AssetFormData>;
}

function saveAssetFormDraft(draft: AssetFormDraft) {
  try {
    sessionStorage.setItem(ASSET_FORM_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore quota errors — navigation still works without draft restore.
  }
}

function loadAssetFormDraft(): AssetFormDraft | null {
  try {
    const raw = sessionStorage.getItem(ASSET_FORM_DRAFT_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(ASSET_FORM_DRAFT_KEY);
    const parsed = JSON.parse(raw) as AssetFormDraft;
    if (!parsed || typeof parsed !== "object") return null;
    return parsed;
  } catch {
    sessionStorage.removeItem(ASSET_FORM_DRAFT_KEY);
    return null;
  }
}

function EditableOptionItem({ option, onEdit }: { option: string; onEdit: () => void }) {
  const label = capitalizeStart(option);
  return (
    <div className="relative">
      <SelectItem value={option.toLowerCase()} className="pr-14">
        {label}
      </SelectItem>
      <button
        type="button"
        title={`Edit ${label}`}
        className="absolute right-8 top-1/2 z-10 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded text-[#6B7280] hover:bg-gray-100 hover:text-[#111827]"
        onPointerDown={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onEdit();
        }}
      >
        <Pencil className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export default function AssetForm({ assetId, initialAsset, onSuccess, formId, hideFooter, onPendingChange }: AssetFormProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [, setLocation] = useLocation();
  const isEditMode = !!assetId;
  const [customOptions, setCustomOptions] = useState<Record<CustomOptionTarget, string[]>>(() => ({
    type: loadCustomOptions("type"),
    category: loadCustomOptions("category"),
    manufacturer: loadCustomOptions("manufacturer"),
    location: loadCustomOptions("location"),
  }));
  const [optionRenames, setOptionRenames] = useState<Record<CustomOptionTarget, Record<string, string>>>(() => ({
    type: loadOptionRenames("type"),
    category: loadOptionRenames("category"),
    manufacturer: loadOptionRenames("manufacturer"),
    location: loadOptionRenames("location"),
  }));
  const [optionDialog, setOptionDialog] = useState<OptionDialogState | null>(null);
  const [openOptionMenu, setOpenOptionMenu] = useState<CustomOptionTarget | null>(null);
  const [newOptionName, setNewOptionName] = useState("");
  const [optionSaving, setOptionSaving] = useState(false);
  const [attachments, setAttachments] = useState<AssetAttachment[]>(() => loadAssetAttachments(assetId));
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const draftRestoredRef = useRef(false);

  const { data: settings } = useGetSettings({ query: { queryKey: getGetSettingsQueryKey() } });
  const nextAssetTag = !isEditMode
    ? previewRunningNumber(
        (settings as any)?.faPrefix ?? "FA",
        (settings as any)?.faCounter,
        (settings as any)?.faSuffix ?? "",
      )
    : "";
  
  // Fetch vendors for dropdown
  const { data: vendors = [] } = useQuery({
    queryKey: ["/api/vendors"],
  });
  
  // Fetch employees for dropdown
  const { data: employees = [], isLoading: isLoadingEmployees } = useQuery<Employee[]>({
    queryKey: ["/api/employees"],
  });

  // Existing asset values make newly created options available to every user
  // in the selected company, not only in the browser that created them.
  const { data: existingAssets = [] } = useQuery<Asset[]>({
    queryKey: ["/api/assets"],
  });
  
  // Fetch asset data if in edit mode
  const { data: assetData, isLoading: isLoadingAsset } = useQuery({
    queryKey: ["/api/assets", assetId],
    enabled: !!assetId,
    staleTime: 0,
    placeholderData: initialAsset ?? undefined,
    queryFn: async () => {
      const res = await apiRequest("GET", `/api/assets/${assetId}`);
      const json = await res.json();
      return parseApiResponse(json) as AssetRecord;
    },
  });

  const resolvedAsset = useMemo(() => {
    const source = (assetData ?? initialAsset) as AssetRecord | null | undefined;
    return source ? normalizeAssetRecord(source) : undefined;
  }, [assetData, initialAsset]);

  const typeOptions = useMemo(
    () => applyOptionRenames(
      withStoredOption(
        mergeOptions(
          assetTypes,
          getExistingAssetOptions(existingAssets as AssetRecord[], "type", "asset_type"),
          customOptions.type,
        ),
        resolvedAsset?.type,
      ),
      optionRenames.type,
    ),
    [customOptions.type, existingAssets, optionRenames.type, resolvedAsset?.type],
  );
  const categoryOptions = useMemo(
    () => applyOptionRenames(
      withStoredOption(
        mergeOptions(
          assetCategories,
          getExistingAssetOptions(existingAssets as AssetRecord[], "category", "category"),
          customOptions.category,
        ),
        resolvedAsset?.category,
      ),
      optionRenames.category,
    ),
    [customOptions.category, existingAssets, optionRenames.category, resolvedAsset?.category],
  );
  const manufacturerOptions = useMemo(
    () => applyOptionRenames(
      withStoredOption(
        mergeOptions(
          manufacturers,
          getExistingAssetOptions(existingAssets as AssetRecord[], "manufacturer", "manufacturer"),
          customOptions.manufacturer,
        ),
        resolvedAsset?.manufacturer,
      ),
      optionRenames.manufacturer,
    ),
    [customOptions.manufacturer, existingAssets, optionRenames.manufacturer, resolvedAsset?.manufacturer],
  );
  const locationOptions = useMemo(
    () => applyOptionRenames(
      withStoredOption(
        mergeOptions(
          locations,
          getExistingAssetOptions(existingAssets as AssetRecord[], "location", "location"),
          customOptions.location,
        ),
        resolvedAsset?.location,
      ),
      optionRenames.location,
    ),
    [customOptions.location, existingAssets, optionRenames.location, resolvedAsset?.location],
  );
  const depreciationMethodOptions = useMemo(
    () => withStoredOption(depreciationMethods, resolvedAsset?.depreciationMethod),
    [resolvedAsset?.depreciationMethod],
  );

  const editFormValues = useMemo(() => {
    if (!assetId || !resolvedAsset) return undefined;
    const base = mapAssetToFormValues(resolvedAsset);
    const apiImage = String(base.assetImage || "").trim();
    return {
      ...base,
      purchaseDate: base.purchaseDate || toDateValue(resolvedAsset.depreciationStartDate),
      assetImage: apiImage,
      type: matchSelectValue(resolvedAsset.type, typeOptions, optionRenames.type),
      category: matchSelectValue(resolvedAsset.category, categoryOptions, optionRenames.category),
      manufacturer: matchSelectValue(
        resolvedAsset.manufacturer,
        manufacturerOptions,
        optionRenames.manufacturer,
      ),
      location: matchSelectValue(resolvedAsset.location, locationOptions, optionRenames.location),
      depreciationMethod:
        matchSelectValue(resolvedAsset.depreciationMethod, depreciationMethodOptions) ||
        "straight line",
    };
  }, [
    assetId,
    resolvedAsset,
    typeOptions,
    categoryOptions,
    manufacturerOptions,
    locationOptions,
    depreciationMethodOptions,
    optionRenames.type,
    optionRenames.category,
    optionRenames.manufacturer,
    optionRenames.location,
  ]);

  useEffect(() => {
    if (!assetId || !resolvedAsset) return;
    const apiImage = String(
      (resolvedAsset as any).assetImage ?? (resolvedAsset as any).asset_image ?? "",
    ).trim();
    // Keep local cache in sync with API so a removed image does not reappear in tables.
    saveAssetPrimaryImage(assetId, apiImage || "");
  }, [assetId, resolvedAsset]);

  const employeeSelectOptions = useMemo(() => {
    const seen = new Set<string>();
    return employees.filter((employee) => {
      const name = String(employee.name ?? "").trim();
      if (!name) return false;
      const key = name.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [employees]);
  
  const form = useForm<AssetFormData>({
    resolver: zodResolver(formSchema),
    defaultValues: editFormValues ?? emptyFormValues,
    values: editFormValues,
  });

  useAiAgentFormFill(form);

  useEffect(() => {
    if (!isEditMode && nextAssetTag) {
      form.setValue("tag", nextAssetTag, { shouldValidate: true });
    }
  }, [form, isEditMode, nextAssetTag]);

  useEffect(() => {
    if (draftRestoredRef.current) return;
    // Edit mode: wait until asset values are ready before restoring draft / reset.
    if (assetId && !editFormValues) return;

    const draft = loadAssetFormDraft();
    if (assetId && editFormValues) {
      if (draft && draft.assetId === assetId) {
        const draftValues = deserializeAssetFormValues(draft.values);
        // Draft is only for returning from "create employee" — keep loaded asset
        // fields and only overlay non-empty draft values (esp. assignedTo).
        const merged: AssetFormData = { ...editFormValues };
        for (const [key, value] of Object.entries(draftValues) as [keyof AssetFormData, unknown][]) {
          if (value === "" || value == null) continue;
          (merged as Record<string, unknown>)[key as string] = value;
        }
        form.reset(merged);
        if (draft.attachments?.length) setAttachments(draft.attachments);
      } else {
        form.reset(editFormValues);
      }
      draftRestoredRef.current = true;
      return;
    }

    if (!assetId && draft && draft.assetId == null) {
      form.reset({
        ...emptyFormValues,
        ...deserializeAssetFormValues(draft.values),
      } as AssetFormData);
      if (draft.attachments?.length) setAttachments(draft.attachments);
      draftRestoredRef.current = true;
      return;
    }

    if (!assetId) {
      draftRestoredRef.current = true;
    }
  }, [assetId, editFormValues, form]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const assignEmployee = params.get("assignEmployee");
    if (!assignEmployee) return;

    form.setValue("assignedTo", assignEmployee, { shouldDirty: true, shouldValidate: true });
    queryClient.invalidateQueries({ queryKey: ["/api/employees"] });

    params.delete("assignEmployee");
    const qs = params.toString();
    const path = window.location.pathname + (qs ? `?${qs}` : "");
    window.history.replaceState({}, "", path);
  }, [form, queryClient]);

  const handleOpenEmployeeForm = () => {
    saveAssetFormDraft({
      assetId,
      values: serializeAssetFormValues(form.getValues()),
      attachments,
    });
    const returnTo = encodeURIComponent(
      window.location.pathname + window.location.search,
    );
    setLocation(`/employees/new?returnTo=${returnTo}`);
  };

  const optionsFor = (target: CustomOptionTarget) => {
    if (target === "type") return typeOptions;
    if (target === "category") return categoryOptions;
    if (target === "manufacturer") return manufacturerOptions;
    return locationOptions;
  };

  const handleOpenCreateOption = (target: CustomOptionTarget) => {
    setOpenOptionMenu(null);
    setOptionDialog({ mode: "create", target });
    setNewOptionName("");
  };

  const handleOpenEditOption = (target: CustomOptionTarget, original: string) => {
    setOpenOptionMenu(null);
    setOptionDialog({ mode: "edit", target, original });
    setNewOptionName(original);
  };

  const closeOptionDialog = () => {
    setOptionDialog(null);
    setNewOptionName("");
  };

  const rememberCustomOption = (target: CustomOptionTarget, name: string, previous?: string) => {
    setCustomOptions((current) => {
      const withoutPrevious = current[target].filter(
        (item) => !previous || item.toLowerCase() !== previous.toLowerCase(),
      );
      const next = withoutPrevious.some((item) => item.toLowerCase() === name.toLowerCase())
        ? withoutPrevious
        : [...withoutPrevious, name];
      try {
        localStorage.setItem(`asset-custom-options-${target}`, JSON.stringify(next));
      } catch {
        // The value still remains available for the current session.
      }
      return { ...current, [target]: next };
    });
  };

  const rememberRename = (target: CustomOptionTarget, original: string, name: string) => {
    setOptionRenames((current) => {
      const next = { ...current[target], [original.toLowerCase()]: name };
      for (const [key, value] of Object.entries(next)) {
        if (value.toLowerCase() === original.toLowerCase()) next[key] = name;
      }
      try {
        localStorage.setItem(`asset-option-renames-${target}`, JSON.stringify(next));
      } catch {
        // Keep the rename for this session even if storage is full.
      }
      return { ...current, [target]: next };
    });
  };

  const handleSaveOption = async () => {
    if (!optionDialog) return;
    const name = capitalizeStart(newOptionName);
    const label = optionLabels[optionDialog.target].toLowerCase();
    if (!name) {
      toast({
        title: "Name required",
        description: `Enter a ${label} name.`,
        variant: "destructive",
      });
      return;
    }

    const existingOptions = optionsFor(optionDialog.target);
    if (optionDialog.mode === "create") {
      const existing = existingOptions.find((option) => option.toLowerCase() === name.toLowerCase());
      const selectedName = existing ?? name;
      if (!existing) rememberCustomOption(optionDialog.target, selectedName);
      form.setValue(optionDialog.target, selectedName.toLowerCase(), {
        shouldDirty: true,
        shouldValidate: true,
      });
      closeOptionDialog();
      toast({
        title: existing ? "Option selected" : `${optionLabels[optionDialog.target]} created`,
        description: `${selectedName} is now selected.`,
      });
      return;
    }

    const original = optionDialog.original;
    const conflict = existingOptions.find(
      (option) =>
        option.toLowerCase() === name.toLowerCase() &&
        option.toLowerCase() !== original.toLowerCase(),
    );
    if (conflict) {
      toast({
        title: "Name already exists",
        description: `${conflict} is already in this list.`,
        variant: "destructive",
      });
      return;
    }

    if (name.toLowerCase() === original.toLowerCase() && name === original) {
      closeOptionDialog();
      return;
    }

    setOptionSaving(true);
    try {
      const field = optionDialog.target;
      const matches = (existingAssets as AssetRecord[]).filter((asset) => {
        const value = pickField(
          asset,
          field,
          field === "type" ? "asset_type" : field,
        );
        return String(value ?? "").trim().toLowerCase() === original.toLowerCase();
      });
      await Promise.all(
        matches.map(async (asset) => {
          const id = Number(pickField(asset, "id", "id"));
          if (!Number.isFinite(id)) return;
          await apiRequest("PUT", `/api/assets/${id}`, { [field]: name });
        }),
      );
      rememberCustomOption(field, name, original);
      rememberRename(field, original, name);
      if (String(form.getValues(field) ?? "").trim().toLowerCase() === original.toLowerCase()) {
        form.setValue(field, name.toLowerCase(), { shouldDirty: true, shouldValidate: true });
      }
      await queryClient.invalidateQueries({ queryKey: ["/api/assets"] });
      closeOptionDialog();
      toast({
        title: `${optionLabels[field]} updated`,
        description: `${original} is now ${name}.`,
      });
    } catch (error) {
      toast({
        title: "Failed to update option",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setOptionSaving(false);
    }
  };
  
  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const allowed = /\.(pdf|jpe?g|png)$/i;
    const files = Array.from(fileList).filter((file) => {
      if (!allowed.test(file.name) && !["application/pdf", "image/jpeg", "image/png"].includes(file.type)) {
        toast({
          title: "Invalid file",
          description: `${file.name} must be PDF, JPG, or PNG.`,
          variant: "destructive",
        });
        return false;
      }
      if (file.size > 5 * 1024 * 1024) {
        toast({
          title: "File too large",
          description: `${file.name} exceeds 5 MB.`,
          variant: "destructive",
        });
        return false;
      }
      return true;
    });
    if (files.length === 0) return;

    try {
      const uploaded = await Promise.all(
        files.map(async (file) => ({
          id: `${Date.now()}-${file.name}-${Math.random().toString(36).slice(2, 8)}`,
          name: file.name,
          size: file.size,
          type: file.type || mimeFromFileName(file.name),
          dataUrl: await readFileAsDataUrl(file),
        })),
      );
      if (uploaded.length === 0) return;
      setAttachments((current) => [...current, ...uploaded]);
      toast({
        title: uploaded.length === 1 ? "File attached" : "Files attached",
        description: `${uploaded.map((file) => file.name).join(", ")} will be saved with this asset.`,
      });
    } catch {
      toast({
        title: "Upload failed",
        description: "The selected file could not be read. Please try again.",
        variant: "destructive",
      });
    }
  };

  const handleRemoveAttachment = (id: string) => {
    setAttachments((current) => current.filter((attachment) => attachment.id !== id));
  };

  const handleAssetImage = (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast({
        title: "Invalid file",
        description: "Please choose a PNG or JPG image.",
        variant: "destructive",
      });
      return;
    }
    if (file.size > 5_000_000) {
      toast({
        title: "Image too large",
        description: "Keep image under 5 MB.",
        variant: "destructive",
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || "");
      if (!raw) return;
      const img = new Image();
      img.onload = () => {
        const maxSide = 320;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          form.setValue("assetImage", raw, { shouldDirty: true });
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        form.setValue("assetImage", canvas.toDataURL("image/jpeg", 0.72) || raw, {
          shouldDirty: true,
        });
      };
      img.onerror = () => form.setValue("assetImage", raw, { shouldDirty: true });
      img.src = raw;
    };
    reader.readAsDataURL(file);
  };

  const createAssetMutation = useMutation({
    mutationFn: async (data: AssetPayload) => {
      const res = await apiRequest("POST", "/api/assets", data);
      const responseData = await res.json();
      if (!res.ok) {
        console.error("❌ Asset creation failed:", responseData);
        throw new Error(responseData.error || responseData.message || "Failed to create asset");
      }
      return responseData;
    },
    onSuccess: async (created: any, variables) => {
      toast({
        title: "Asset created",
        description: "The asset has been created successfully.",
      });
      if (created?.id != null) {
        saveAssetAttachments(created.id, attachments);
        saveAssetPrimaryImage(created.id, (variables as any)?.assetImage || created?.assetImage);
      }
      await queryClient.invalidateQueries({ queryKey: ["/api/assets"] });
      await queryClient.invalidateQueries({ queryKey: getGetSettingsQueryKey() });
      await queryClient.refetchQueries({ queryKey: ["/api/assets"] });
      form.reset(emptyFormValues);
      setAttachments([]);
      if (onSuccess) onSuccess();
    },
    onError: (error: any) => {
      console.error("❌ Asset creation error:", error);
      const errorMessage = error?.message || "Failed to create asset";
      toast({
        title: "Failed to create asset",
        description: errorMessage,
        variant: "destructive",
      });
    },
  });
  
  const updateAssetMutation = useMutation({
    mutationFn: async (data: AssetPayload) => {
      const res = await apiRequest("PUT", `/api/assets/${assetId}`, data);
      const responseData = await res.json();
      if (!res.ok) {
        console.error("❌ Asset update failed:", responseData);
        throw new Error(responseData.error || responseData.message || "Failed to update asset");
      }
      return responseData;
    },
    onSuccess: (_updated, variables) => {
      toast({
        title: "Asset updated",
        description: "The asset has been updated successfully.",
      });
      if (assetId != null) {
        saveAssetAttachments(assetId, attachments);
        saveAssetPrimaryImage(assetId, (variables as any)?.assetImage);
      }
      queryClient.invalidateQueries({ queryKey: ["/api/assets"] });
      queryClient.invalidateQueries({ queryKey: ["/api/assets", assetId] });
      queryClient.invalidateQueries({ queryKey: ["/api/dashboard"] });
      if (onSuccess) onSuccess();
    },
    onError: (error: Error) => {
      toast({
        title: "Failed to update asset",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  useEffect(() => {
    onPendingChange?.(createAssetMutation.isPending || updateAssetMutation.isPending);
  }, [createAssetMutation.isPending, updateAssetMutation.isPending, onPendingChange]);

  const onSubmit = (data: AssetFormData) => {
    const cleanedData = {
      ...data,
      tag: (data.tag && data.tag.trim()) || nextAssetTag || "AUTO",
      type: capitalizeStart(data.type || ""),
      category: capitalizeStart(data.category || ""),
      manufacturer: data.manufacturer ? capitalizeStart(data.manufacturer) : data.manufacturer,
      model: data.model ? capitalizeStart(data.model) : data.model,
      condition: data.condition ? capitalizeStart(data.condition) : data.condition,
      location: data.location ? capitalizeStart(data.location) : data.location,
      assignedTo: data.assignedTo ? capitalizeStart(data.assignedTo) : data.assignedTo,
      vendor: data.vendor ? capitalizeStart(data.vendor) : data.vendor,
      serial: data.serial?.trim() || "",
      purchaseDate: data.purchaseDate
        ? (data.purchaseDate instanceof Date ? data.purchaseDate.toISOString() : new Date(data.purchaseDate).toISOString())
        : (data.depreciationStartDate
          ? (data.depreciationStartDate instanceof Date ? data.depreciationStartDate.toISOString() : new Date(data.depreciationStartDate).toISOString())
          : undefined),
      warrantyExpiry: data.warrantyExpiry ? (data.warrantyExpiry instanceof Date ? data.warrantyExpiry.toISOString() : new Date(data.warrantyExpiry).toISOString()) : undefined,
      depreciationStartDate: data.depreciationStartDate ? (data.depreciationStartDate instanceof Date ? data.depreciationStartDate.toISOString() : new Date(data.depreciationStartDate).toISOString()) : undefined,
      residualValue: data.residualValue != null && String(data.residualValue).trim() !== ""
        ? String(Number(data.residualValue) || 0)
        : "0",
      depreciationFrequency: data.depreciationFrequency || "Monthly",
      depreciationBook: data.depreciationBook || "Financial (SFRS(I))",
      usefulLifeUnit: data.usefulLifeUnit || "Years",
      // Keep the entered number; unit is stored separately for schedule math.
      usefulLifeYears: data.usefulLifeYears == null ? undefined : Number(data.usefulLifeYears),
      // Send null (not undefined) so the API clears a removed image.
      assetImage: data.assetImage?.trim() ? data.assetImage.trim() : null,
    };
    
    if (isEditMode) {
      updateAssetMutation.mutate(cleanedData);
    } else {
      createAssetMutation.mutate(cleanedData);
    }
  };

  // Handle keyboard shortcuts
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      if (onSuccess) onSuccess();
    }
  };
  
  if (isEditMode && isLoadingAsset && !initialAsset) {
    return (
      <p className="py-8 text-center text-sm text-[#6B7280]">Loading...</p>
    );
  }
  
  return (
    <TooltipProvider>
      <Form {...form}>
        <form
          id={formId}
          onSubmit={form.handleSubmit(onSubmit, (errors) => {
            console.warn("Asset form validation errors:", errors);
            const firstError = Object.values(errors)[0];
            if (firstError?.message) {
              toast({
                title: "Please complete required fields",
                description: String(firstError.message),
                variant: "destructive",
              });
            }
          })}
          onKeyDown={handleKeyDown}
          className="space-y-8"
        >
          {/* Basic Details */}
          <section className="space-y-4">
            <ModalSectionHeader icon={Package} title="Basic Details" />

            <div className={assetFieldGridClass}>
                      <FormField
                        control={form.control}
                        name="tag"
                        render={({ field }) => (
                          <FormItem className={formItemClass}>
                            <FormLabel className={formLabelClass}>
                              Asset Tag <span className="text-[#DC2626]">*</span>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    type="button"
                                    className="inline-flex h-4 w-4 shrink-0 items-center justify-center text-gray-400"
                                    aria-label="Asset tag help"
                                  >
                                    <HelpCircle className="h-4 w-4" />
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>
                                  <p>{isEditMode ? "Unique identifier for tracking this asset" : "Auto-generated from Settings → Running Numbers"}</p>
                                </TooltipContent>
                              </Tooltip>
                            </FormLabel>
                            <FormControl>
                              <Input 
                                placeholder="Auto-generated" 
                                className={formControlClass}
                                autoFocus={!isEditMode ? false : true}
                                readOnly={!isEditMode}
                                {...field}
                                value={field.value || (!isEditMode ? nextAssetTag : "") || ""}
                              />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="type"
                        render={({ field }) => (
                          <FormItem className={formItemClass}>
                            <FormLabel className={formLabelClass}>
                              Asset Name <span className="text-[#DC2626]">*</span>
                            </FormLabel>
                            <Select
                              key={`type-${assetId ?? "new"}-${field.value}`}
                              open={openOptionMenu === "type"}
                              onOpenChange={(open) => setOpenOptionMenu(open ? "type" : null)}
                              onValueChange={field.onChange}
                              value={field.value || undefined}
                            >
                              <FormControl>
                                <SelectTrigger className={formControlClass}>
                                  <SelectValue placeholder="Select asset name">
                                    {field.value ? capitalizeStart(field.value) : undefined}
                                  </SelectValue>
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent className="max-h-[14rem]">
                                <div
                                  className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-medium text-primary hover:bg-accent"
                                  onClick={(event) => {
                                    event.preventDefault();
                                    handleOpenCreateOption("type");
                                  }}
                                >
                                  <Plus className="h-4 w-4" />
                                  Create New Asset Name
                                </div>
                                <div className="my-1 border-t" />
                                {typeOptions.map((type) => (
                                  <EditableOptionItem
                                    key={type}
                                    option={type}
                                    onEdit={() => handleOpenEditOption("type", type)}
                                  />
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="category"
                        render={({ field }) => (
                          <FormItem className={formItemClass}>
                            <FormLabel className={formLabelClass}>
                              Asset Category <span className="text-[#DC2626]">*</span>
                            </FormLabel>
                            <Select
                              key={`category-${assetId ?? "new"}-${field.value}`}
                              open={openOptionMenu === "category"}
                              onOpenChange={(open) => setOpenOptionMenu(open ? "category" : null)}
                              onValueChange={field.onChange}
                              value={field.value || undefined}
                            >
                              <FormControl>
                                <SelectTrigger className={formControlClass}>
                                  <SelectValue placeholder="Select asset category">
                                    {field.value ? capitalizeStart(field.value) : undefined}
                                  </SelectValue>
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent className="max-h-[14rem]">
                                <div
                                  className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-medium text-primary hover:bg-accent"
                                  onClick={(event) => {
                                    event.preventDefault();
                                    handleOpenCreateOption("category");
                                  }}
                                >
                                  <Plus className="h-4 w-4" />
                                  Create New Asset Category
                                </div>
                                <div className="my-1 border-t" />
                                {categoryOptions.map((category) => (
                                  <EditableOptionItem
                                    key={category}
                                    option={category}
                                    onEdit={() => handleOpenEditOption("category", category)}
                                  />
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="serial"
                        render={({ field }) => (
                          <FormItem className={formItemClass}>
                            <FormLabel className={formLabelClass}>Serial Number</FormLabel>
                            <FormControl>
                              <Input placeholder="" className={formControlClass} {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="model"
                        render={({ field }) => (
                          <FormItem className={formItemClass}>
                            <FormLabel className={formLabelClass}>Model Number</FormLabel>
                            <FormControl>
                              <Input placeholder="" className={formControlClass} {...field} />
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="manufacturer"
                        render={({ field }) => (
                          <FormItem className={formItemClass}>
                            <FormLabel className={formLabelClass}>Manufacturer</FormLabel>
                            <Select
                              key={`manufacturer-${assetId ?? "new"}-${field.value}`}
                              open={openOptionMenu === "manufacturer"}
                              onOpenChange={(open) => setOpenOptionMenu(open ? "manufacturer" : null)}
                              onValueChange={field.onChange}
                              value={field.value || undefined}
                            >
                              <FormControl>
                                <SelectTrigger className={formControlClass}>
                                  <SelectValue placeholder="Select manufacturer">
                                    {field.value ? capitalizeStart(field.value) : undefined}
                                  </SelectValue>
                                </SelectTrigger>
                              </FormControl>
                              <SelectContent className="max-h-[14rem]">
                                <div
                                  className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-medium text-primary hover:bg-accent"
                                  onClick={(event) => {
                                    event.preventDefault();
                                    handleOpenCreateOption("manufacturer");
                                  }}
                                >
                                  <Plus className="h-4 w-4" />
                                  Create New Manufacturer
                                </div>
                                <div className="my-1 border-t" />
                                {manufacturerOptions.map((manufacturer) => (
                                  <EditableOptionItem
                                    key={manufacturer}
                                    option={manufacturer}
                                    onEdit={() => handleOpenEditOption("manufacturer", manufacturer)}
                                  />
                                ))}
                              </SelectContent>
                            </Select>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                    <FormField
                      control={form.control}
                      name="status"
                      render={({ field }) => (
                        <FormItem className={formItemClass}>
                          <FormLabel className={formLabelClass}>
                            Assignment Status <span className="text-[#DC2626]">*</span>
                          </FormLabel>
                          <Select onValueChange={field.onChange} value={field.value || undefined}>
                            <FormControl>
                              <SelectTrigger className={formControlClass}>
                                <SelectValue placeholder="" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent className="max-h-[14rem]">
                              <SelectItem value="available">Available</SelectItem>
                              <SelectItem value="assigned">Assigned</SelectItem>
                              <SelectItem value="maintenance">Under Repair</SelectItem>
                              <SelectItem value="disposed">Disposed</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="condition"
                      render={({ field }) => (
                        <FormItem className={formItemClass}>
                          <FormLabel className={formLabelClass}>Condition</FormLabel>
                          <Select onValueChange={field.onChange} value={field.value || undefined}>
                            <FormControl>
                              <SelectTrigger className={formControlClass}>
                                <SelectValue placeholder="Select condition" />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent className="max-h-[14rem]">
                              <SelectItem value="new">New</SelectItem>
                              <SelectItem value="used">Used</SelectItem>
                              <SelectItem value="refurbished">Refurbished</SelectItem>
                              <SelectItem value="damaged">Damaged</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="assignedTo"
                      render={({ field }) => {
                        const selectedName = String(field.value ?? "").trim();
                        const orphanName =
                          selectedName ||
                          String(resolvedAsset?.assignedTo ?? "").trim();
                        const orphanInList =
                          orphanName &&
                          employeeSelectOptions.some(
                            (employee) => employee.name === orphanName,
                          );

                        return (
                        <FormItem className={formItemClass}>
                          <FormLabel className={formLabelClass}>Assigned To</FormLabel>
                          <Select
                            key={`assigned-${assetId ?? "new"}-${field.value}`}
                            onValueChange={(val) => field.onChange(val === "__none__" ? "" : val)}
                            value={field.value || undefined}
                          >
                            <FormControl>
                              <SelectTrigger className={formControlClass}>
                                <SelectValue placeholder={
                                  isLoadingEmployees 
                                    ? "Loading employees..." 
                                    : employeeSelectOptions.length === 0 
                                      ? "No employees found - Create one first" 
                                      : "Select employee"
                                }>
                                  {selectedName || undefined}
                                </SelectValue>
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent className="max-h-[14rem]">
                              <div 
                                className="flex items-center gap-2 px-2 py-1.5 text-sm font-medium text-primary cursor-pointer hover:bg-accent rounded-sm"
                                onClick={(e) => {
                                  e.preventDefault();
                                  handleOpenEmployeeForm();
                                }}
                              >
                                <UserPlus className="h-4 w-4" />
                                Create New Employee
                              </div>
                              <div className="border-t my-1" />
                              <SelectItem value="__none__">None</SelectItem>
                              {orphanName && !orphanInList && (
                                <SelectItem value={orphanName}>
                                  {orphanName}
                                </SelectItem>
                              )}
                              {employeeSelectOptions.map((employee) => (
                                <SelectItem key={employee.id} value={employee.name}>
                                  {employee.name} - {employee.designation}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                        );
                      }}
                    />

                    <FormField
                      control={form.control}
                      name="location"
                      render={({ field }) => (
                        <FormItem className={formItemClass}>
                          <FormLabel className={formLabelClass}>Location</FormLabel>
                          <Select
                            key={`location-${assetId ?? "new"}-${field.value}`}
                            open={openOptionMenu === "location"}
                            onOpenChange={(open) => setOpenOptionMenu(open ? "location" : null)}
                            onValueChange={field.onChange}
                            value={field.value || undefined}
                          >
                            <FormControl>
                              <SelectTrigger className={formControlClass}>
                                <SelectValue placeholder="Select location">
                                  {field.value ? capitalizeStart(field.value) : undefined}
                                </SelectValue>
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent className="max-h-[14rem]">
                              <div
                                className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-medium text-primary hover:bg-accent"
                                onClick={(event) => {
                                  event.preventDefault();
                                  handleOpenCreateOption("location");
                                }}
                              >
                                <Plus className="h-4 w-4" />
                                Create New Location
                              </div>
                              <div className="my-1 border-t" />
                              {locationOptions.map((location) => (
                                <EditableOptionItem
                                  key={location}
                                  option={location}
                                  onEdit={() => handleOpenEditOption("location", location)}
                                />
                              ))}
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="vendor"
                      render={({ field }) => (
                        <FormItem className={formItemClass}>
                          <FormLabel className={formLabelClass}>Vendor</FormLabel>
                          <FormControl>
                            <Input placeholder="" className={formControlClass} {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="invoiceNumber"
                      render={({ field }) => (
                        <FormItem className={formItemClass}>
                          <FormLabel className={formLabelClass}>Invoice Number</FormLabel>
                          <FormControl>
                            <Input placeholder="" className={formControlClass} {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="purchaseDate"
                      render={({ field }) => (
                        <FormItem className={formItemClass}>
                          <FormLabel className={formLabelClass}>Purchase Date</FormLabel>
                          <FormControl>
                            <DatePicker
                              date={field.value ? new Date(field.value) : undefined}
                              setDate={(date) => field.onChange(date)}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="cost"
                      render={({ field }) => (
                        <FormItem className={formItemClass}>
                          <FormLabel className={formLabelClass}>
                            Purchase Cost <span className="text-red-500">*</span>
                          </FormLabel>
                          <FormControl>
                            <div className="relative">
                              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[#6B7280]">
                                S$
                              </span>
                              <Input
                                className={cn(formControlClass, "pl-9")}
                                name={field.name}
                                aria-label="Purchase Cost"
                                inputMode="decimal"
                                placeholder="0.00"
                                value={field.value ?? ""}
                                onChange={(e) => field.onChange(e.target.value)}
                              />
                            </div>
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <FormField
                      control={form.control}
                      name="warrantyExpiry"
                      render={({ field }) => (
                        <FormItem className={formItemClass}>
                          <FormLabel className={formLabelClass}>Warranty Expiry Date</FormLabel>
                          <FormControl>
                            <DatePicker
                              date={field.value ? new Date(field.value) : undefined}
                              setDate={(date) => field.onChange(date)}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className={formItemClass}>
                      <label className={formLabelClass}>Asset Image</label>
                      <button
                        type="button"
                        className="flex h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-3 hover:border-[#2563EB]/50"
                        onClick={() => imageInputRef.current?.click()}
                      >
                        {form.watch("assetImage") ? (
                          <img
                            src={form.watch("assetImage") || ""}
                            alt=""
                            className="h-8 w-8 rounded-md border object-cover"
                          />
                        ) : (
                          <>
                            <Camera className="h-4 w-4 text-[#2563EB]" />
                            <span className="text-sm font-semibold text-[#1E293B]">Add Image</span>
                          </>
                        )}
                      </button>
                      {form.watch("assetImage") ? (
                        <button
                          type="button"
                          className="text-xs font-medium text-red-600 hover:underline"
                          onClick={() => {
                            form.setValue("assetImage", "", { shouldDirty: true });
                            if (assetId != null) saveAssetPrimaryImage(assetId, "");
                          }}
                        >
                          Remove
                        </button>
                      ) : null}
                      <input
                        ref={imageInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/jpg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          handleAssetImage(e.target.files?.[0] || null);
                          e.target.value = "";
                        }}
                      />
                    </div>

            </div>
          </section>

          <section className="space-y-4">
            <ModalSectionHeader icon={Calculator} title="Depreciation Settings" />
            <div className={assetFieldGridClass}>
              <FormField
                control={form.control}
                name="depreciationMethod"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className={formLabelClass}>
                      Depreciation Method <span className="text-red-500">*</span>
                    </FormLabel>
                    <Select onValueChange={field.onChange} value={field.value || undefined}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select method" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent className="max-h-[14rem]">
                        {depreciationMethodOptions.map((method) => (
                          <SelectItem key={method} value={method.toLowerCase()}>
                            {method}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="usefulLifeYears"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className={formLabelClass}>
                      Useful Life <span className="text-red-500">*</span>
                    </FormLabel>
                    <div className="flex gap-2">
                      <FormControl>
                        <Input
                          type="text"
                          inputMode="numeric"
                          aria-label="Useful Life"
                          className="flex-1"
                          placeholder=""
                          value={field.value ?? ""}
                          onChange={(e) => {
                            const v = e.target.value.replace(/\D/g, "");
                            field.onChange(v === "" ? undefined : parseInt(v, 10));
                          }}
                          onBlur={field.onBlur}
                          name={field.name}
                          ref={field.ref}
                        />
                      </FormControl>
                      <Select
                        onValueChange={(v) => form.setValue("usefulLifeUnit", v)}
                        value={form.watch("usefulLifeUnit") || "Years"}
                      >
                        <SelectTrigger className="w-[110px]" aria-label="Useful Life Unit">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {usefulLifeUnits.map((u) => (
                            <SelectItem key={u} value={u}>{u}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="residualValue"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className={formLabelClass}>Residual Value</FormLabel>
                    <FormControl>
                      <div className="relative">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-[#6B7280]">
                          S$
                        </span>
                        <Input
                          className="pl-9"
                          inputMode="decimal"
                          placeholder=""
                          {...field}
                          value={field.value ?? ""}
                        />
                      </div>
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="depreciationStartDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className={formLabelClass}>
                      Depreciation Start Date <span className="text-red-500">*</span>
                    </FormLabel>
                    <FormControl>
                      <DatePicker
                        date={field.value ? new Date(field.value) : undefined}
                        setDate={(date) => field.onChange(date)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="depreciationFrequency"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className={formLabelClass}>Depreciation Frequency</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value || "Monthly"}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select frequency" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {depreciationFrequencies.map((f) => (
                          <SelectItem key={f} value={f}>{f}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="depreciationBook"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className={formLabelClass}>Depreciation Book</FormLabel>
                    <Select
                      onValueChange={field.onChange}
                      value={field.value || "Financial (SFRS(I))"}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select book" />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {depreciationBooks.map((b) => (
                          <SelectItem key={b} value={b}>{b}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>
          </section>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:items-stretch">
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem className="flex h-full min-h-[140px] flex-col gap-2 space-y-0">
                  <FormLabel className={cn("shrink-0", formLabelClass)}>
                    Description / Notes
                  </FormLabel>
                  <FormControl>
                    <Textarea
                      placeholder=""
                      className="min-h-0 flex-1 resize-none"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            <div className="flex h-full min-h-[140px] flex-col rounded-xl border border-[#E8EEF5] bg-white p-3">
              <div className="mb-2 flex items-start gap-2.5">
                <FileText className="mt-0.5 h-4 w-4 shrink-0 text-[#2563EB]" strokeWidth={1.9} />
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#0F172A]">Attachments</div>
                  <p className="mt-0.5 text-xs leading-relaxed text-[#64748B]">
                    Attach invoices, warranty cards or photos.
                  </p>
                </div>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                className="hidden"
                onChange={(event) => {
                  void handleFilesSelected(event.target.files);
                  event.target.value = "";
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  void handleFilesSelected(e.dataTransfer.files);
                }}
                className="flex w-full flex-1 flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#CBD5E1] bg-[#FAFBFC] px-3 py-4 text-center transition-colors hover:border-[#93C5FD] hover:bg-[#F8FBFF]"
              >
                <CloudUpload className="h-6 w-6 text-[#2563EB]" strokeWidth={1.6} />
                <div className="text-sm text-[#475569]">
                  Drag &amp; drop or{" "}
                  <span className="font-semibold text-[#2563EB]">click to upload</span>
                </div>
                <div className="text-xs text-[#94A3B8]">PDF, JPG, PNG (max 5 MB)</div>
              </button>

              {attachments.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {attachments.map((attachment) => (
                    <li
                      key={attachment.id}
                      className="flex items-center justify-between gap-3 rounded-md border border-[#E5E7EB] bg-[#F8FAFC] px-3 py-2"
                    >
                      <button
                        type="button"
                        onClick={() => viewAssetAttachment(attachment)}
                        className="min-w-0 flex-1 truncate text-left text-sm font-medium text-[#2563EB] hover:underline"
                        title={`View ${attachment.name}`}
                      >
                        {attachment.name}
                      </button>
                      <span className="shrink-0 text-xs text-[#6B7280]">
                        {formatFileSize(attachment.size)}
                      </span>
                      <button
                        type="button"
                        onClick={() => downloadAssetAttachment(attachment)}
                        className="shrink-0 rounded p-1 text-[#6B7280] transition-colors hover:bg-[#EFF6FF] hover:text-[#2563EB]"
                        aria-label={`Download ${attachment.name}`}
                        title="Download"
                      >
                        <Download className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveAttachment(attachment.id)}
                        className="shrink-0 rounded p-1 text-[#6B7280] transition-colors hover:bg-[#F3F4F6] hover:text-[#DC2626]"
                        aria-label={`Remove ${attachment.name}`}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {!hideFooter && (
            <div className="flex justify-end gap-3">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  form.reset(emptyFormValues);
                  if (onSuccess) onSuccess();
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={createAssetMutation.isPending || updateAssetMutation.isPending}
                className="bg-[#2563EB] text-white hover:bg-[#2563EB]"
              >
                {isEditMode ? "Update Asset" : "Create Asset"}
              </Button>
            </div>
          )}
        </form>
      </Form>

      <Dialog
        open={optionDialog !== null}
        onOpenChange={(open) => {
          if (!open && !optionSaving) closeOptionDialog();
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {optionDialog?.mode === "edit" ? "Edit" : "Create New"}{" "}
              {optionDialog ? optionLabels[optionDialog.target] : "Option"}
            </DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={newOptionName}
            onChange={(event) => setNewOptionName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void handleSaveOption();
              }
            }}
            placeholder={`Enter ${optionDialog ? optionLabels[optionDialog.target].toLowerCase() : "option"}`}
          />
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={optionSaving}
              onClick={closeOptionDialog}
            >
              Cancel
            </Button>
            <Button type="button" disabled={optionSaving} onClick={() => void handleSaveOption()}>
              {optionSaving
                ? "Saving..."
                : optionDialog?.mode === "edit"
                  ? "Save"
                  : "Create & Select"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  );
}
