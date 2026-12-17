import { useState, useEffect, useCallback, useRef } from "react";
import { useForm, useFieldArray, type FieldErrors, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { insertEmployeeSchema, insertDependentSchema, Employee } from "@shared/schema";
import { z } from "zod";
import { useToast } from "@/hooks/use-toast";
import { useMutation, useQuery } from "@tanstack/react-query";
import { queryClient, apiRequest, parseApiResponse } from "@/operations-8june/lib/queryClient";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

import { isBefore, format } from "date-fns";
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";
import { Users, FileText, Plus, Trash2, User, Upload, Camera, KeyRound, Copy, Check, ShieldCheck, Mail, AlertTriangle, Eye, Download, MapPin, CloudUpload, IdCard, BookOpen } from "lucide-react";
import { GoogleMapsPreview } from "@/components/google-maps-location-picker";
import { hasValidCoordinates, parseCoordinate } from "@/lib/google-maps";
import {
  EmployeeScanFile,
  EmployeeUploadedDocuments,
} from "@/operations-8june/components/employees/EmployeeFiles";
import { SimpleDatePicker } from "@/components/ui/simple-date-picker";
import { SelectBankAccountField } from "@/components/bank-account-field";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  FormModalShell,
  ModalCancelButton,
  ModalSaveButton,
  ModalSectionHeader,
} from "@/operations-8june/components/forms/FormModalShell";
import { TooltipProvider } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/auth-context";
import { useAiAgentFormFill, clearVedaFormFillQueue } from "@/hooks/useAiAgentFormFill";
import { useAiAgentForm, type VedaFormFieldMeta } from "@/hooks/useAiAgentForm";
import { useAiAgentFormActions } from "@/hooks/useAiAgentFormActions";

const EMPLOYEE_VEDA_FIELDS: VedaFormFieldMeta[] = [
  { name: "employeeId", label: "Employee ID", type: "text", required: true, ask: "What's the employee ID?" },
  { name: "name", label: "Name", type: "text", required: true, ask: "What's the employee's full name?" },
  { name: "email", label: "Email", type: "email", required: true, ask: "What's their email address?" },
  { name: "phone", label: "Phone", type: "phone", required: true, ask: "What's their 8-digit Singapore phone number?" },
  {
    name: "gender",
    label: "Gender",
    type: "select",
    required: true,
    options: [
      { value: "Male", label: "Male" },
      { value: "Female", label: "Female" },
    ],
    ask: "What's their gender? Male or Female.",
  },
  { name: "dateOfBirth", label: "Date of Birth", type: "date", required: false, ask: "What's their date of birth?" },
  { name: "joinDate", label: "Joining Date", type: "date", required: true, ask: "What's their joining date?" },
  { name: "department", label: "Department", type: "text", required: true, ask: "Which department?" },
  { name: "designation", label: "Designation", type: "text", required: true, ask: "What's their designation?" },
  {
    name: "employmentType",
    label: "Employment Type",
    type: "select",
    required: false,
    options: [
      { value: "full_time", label: "Full Time" },
      { value: "part_time", label: "Part Time" },
      { value: "hourly", label: "Hourly" },
    ],
    ask: "What's the employment type? Full Time, Part Time, or Hourly.",
  },
  {
    name: "workType",
    label: "Salary Type",
    type: "select",
    required: false,
    options: [
      { value: "monthly", label: "Monthly" },
      { value: "hourly", label: "Hourly" },
    ],
    ask: "Is the salary monthly or hourly?",
  },
  {
    name: "perHourCharge",
    label: "Per Hour Charge",
    type: "number",
    required: true,
    when: (v) => v.workType === "hourly",
    ask: "What's the per hour charge?",
  },
  {
    name: "salary",
    label: "Monthly Salary",
    type: "number",
    required: true,
    when: (v) => v.workType !== "hourly",
    ask: "What's the monthly salary?",
  },
  {
    name: "nationality",
    label: "Nationality",
    type: "select",
    required: true,
    options: [
      { value: "Singapore", label: "Singapore" },
      { value: "PR", label: "PR" },
      { value: "Foreigner", label: "Foreigner" },
    ],
    ask: "What's their nationality? Singapore, PR, or Foreigner.",
  },
  {
    name: "prStatus",
    label: "PR Status",
    type: "select",
    required: true,
    when: (v) => v.nationality === "PR",
    options: [
      { value: "1 Year", label: "1 Year" },
      { value: "2 Years", label: "2 Years" },
      { value: "3 Years and Above", label: "3 Years and Above" },
    ],
    ask: "What's their PR status? 1 Year, 2 Years, or 3 Years and Above.",
  },
  { name: "address", label: "Address", type: "textarea", required: true, ask: "What's their address?" },
];
import { SingaporePhoneInput } from "@/components/singapore-phone-input";
import { formatSingaporePhoneForApi, parseSingaporePhoneDigits, validateSingaporePhoneDigits } from "@/lib/singapore-phone";

// Dependent schema for the form
const dependentSchema = z.object({
  name: z.string().min(1, "Name is required"),
  relationship: z.enum(["spouse", "child", "parent", "sibling", "other"]),
  passportNumber: z.string().optional(),
  passportExpiry: z.date().optional().nullable(),
  visaNumber: z.string().optional(),
  visaExpiry: z.date().optional().nullable(),
  visaType: z.enum(["s_pass", "work_permit", "employment_pass", "pr", "dependent_pass", "ltvp", "student_pass", "other"]).optional().nullable(),
  passportScan: z.string().optional(),
  visaScan: z.string().optional(),
});

// Extended employee form schema with dependents
const employeeFormSchema = insertEmployeeSchema.extend({
  employeeId: z.coerce.string().min(1, "Employee ID is required"),
  name: z.string().min(2, "Name must be at least 2 characters"),
  email: z.string().email("Valid email is required"),
  phone: z.string().refine((v) => !validateSingaporePhoneDigits(parseSingaporePhoneDigits(v)), {
    message: "Enter a valid 8-digit Singapore phone number",
  }),
  gender: z.preprocess(
    (val) => (val === "" || val == null ? undefined : val),
    z.enum(["Male", "Female"], { required_error: "Gender is required" })
  ),
  address: z.string().min(10, "Address must be at least 10 characters"),
  department: z.string().min(2, "Department must be at least 2 characters"),
  designation: z.string().min(2, "Designation must be at least 2 characters"),
  joinDate: z.date({ required_error: "Joining date is required" }),
  dateOfBirth: z.date({ required_error: "Date of birth is required" }).optional().nullable(),
  status: z.enum(["active", "resigned", "on_hold", "terminated"]),
  salary: z.string().optional().nullable(),
  annualSalary: z.string().optional().nullable(),
  employmentType: z.preprocess(
    (val) => (val === "" || val == null ? null : val),
    z.enum(["full_time", "part_time", "hourly"]).optional().nullable(),
  ),
  workType: z.preprocess(
    (val) => (val === "" || val == null ? null : val),
    z.enum(["hourly", "monthly"]).optional().nullable(),
  ),
  perHourCharge: z.string().optional().nullable(),
  nationality: z.preprocess(
    (val) => (val === "" || val == null ? undefined : val),
    z.enum(["Singapore", "PR", "Foreigner"], { required_error: "Nationality is required" })
  ),
  prStatus: z.preprocess(
    (val) => (val === "" || val == null ? undefined : val),
    z.enum(["1 Year", "2 Years", "3 Years and Above"]).optional().nullable()
  ),
  companyId: z.number().optional().nullable(),
  passportNumber: z.string().optional(),
  passportExpiry: z.date().optional().nullable(),
  visaNumber: z.string().optional(),
  visaExpiry: z.date().optional().nullable(),
  nricNumber: z.string().optional(),
  nricExpiry: z.date().optional().nullable(),
  demobilizationDate: z.date().optional().nullable(),
  demobLetterName: z.string().optional().nullable(),
  supervisorId: z.number().optional().nullable(),
  worksiteId: z.number().optional().nullable(),
  visaType: z.enum(["s_pass", "work_permit", "employment_pass", "pr", "dependent_pass", "ltvp", "student_pass", "other"]).optional().nullable(),
  visaRemarks: z.string().optional(),
  passportScan: z.string().optional(),
  visaScan: z.string().optional(),
  nricScan: z.string().optional(),
  profilePhoto: z.string().optional().nullable(),
  bankAccount: z.string().optional().nullable(),
  bankName: z.string().optional().nullable(),
  dependents: z.array(dependentSchema).optional(),
}).superRefine((data, ctx) => {
  if (data.nationality === "PR" && !data.prStatus) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "PR status is required when nationality is PR",
      path: ["prStatus"],
    });
  }
  if (data.workType === "hourly") {
    const rate = Number(data.perHourCharge);
    if (!data.perHourCharge || !Number.isFinite(rate) || rate <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Per hour charge is required",
        path: ["perHourCharge"],
      });
    }
  } else if (!String(data.salary || "").trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Salary is required",
      path: ["salary"],
    });
  }
});

type EmployeeFormData = z.infer<typeof employeeFormSchema>;

function DisabledDashField() {
  return (
    <div
      aria-disabled="true"
      className="flex h-11 w-full items-center justify-center rounded-xl border border-[#D6E4F5] bg-[#F8FAFD] text-sm text-[#64748B] select-none shadow-[0_1px_2px_rgba(43,123,232,0.06)]"
    >
      --
    </div>
  );
}

export type CreatedEmployeeInfo = { name: string; id?: number };

interface EmployeeFormProps {
  employee?: Employee;
  isOpen: boolean;
  onClose: (created?: CreatedEmployeeInfo) => void;
  formId?: string;
  hideShell?: boolean;
  onPendingChange?: (pending: boolean) => void;
}

export default function EmployeeForm({
  employee,
  isOpen,
  onClose,
  formId = "employee-form",
  hideShell = false,
  onPendingChange,
}: EmployeeFormProps) {
  const { toast } = useToast();
  const { user, selectedCompany } = useAuth();
  const isEditMode = !!employee;
  const passportInputRef = useRef<HTMLInputElement>(null);
  const visaInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [newEmployeeCredentials, setNewEmployeeCredentials] = useState<{
    name: string;
    employeeId: string;
    username: string;
    temporaryPassword?: string;
    email?: string;
    emailSent?: boolean;
  } | null>(null);
  const createdEmployeeInfoRef = useRef<CreatedEmployeeInfo | null>(null);
  const pendingScans = useRef(0);
  const [scanNames, setScanNames] = useState<Record<string, string>>({});

  const handlePhotoRemove = () => {
    form.setValue("profilePhoto", "", { shouldDirty: true });
    if (photoInputRef.current) photoInputRef.current.value = "";
  };
  
  const toFormString = (value: unknown) =>
    value == null || value === "" ? "" : String(value);

  const getDefaultValues = (emp?: Employee): EmployeeFormData => ({
    employeeId: toFormString(emp?.employeeId),
    name: emp?.name || "",
    email: (emp as any)?.email || "",
    phone: parseSingaporePhoneDigits((emp as any)?.phone || ""),
    gender: (emp as any)?.gender || "",
    address: (emp as any)?.address || "",
    department: emp?.department || "",
    designation: emp?.designation || "",
    joinDate: emp?.joinDate ? new Date(emp.joinDate) : new Date(),
    dateOfBirth: (emp as any)?.dateOfBirth ? new Date((emp as any).dateOfBirth) : undefined,
    status: (emp?.status || "active") as EmployeeFormData["status"],
    salary: (emp as any)?.salary?.toString() || "",
    annualSalary: (emp as any)?.annualSalary?.toString() || "",
    employmentType: (emp as any)?.employmentType || "",
    workType: (emp as any)?.workType || "",
    perHourCharge: (emp as any)?.perHourCharge?.toString() || "",
    nationality: (emp as any)?.nationality || "",
    prStatus: (emp as any)?.prStatus || "",
    companyId: (emp as any)?.companyId ?? selectedCompany?.id ?? null,
    passportNumber: toFormString(emp?.passportNumber),
    passportExpiry: emp?.passportExpiry ? new Date(emp.passportExpiry) : null,
    visaNumber: toFormString(emp?.visaNumber),
    visaExpiry: emp?.visaExpiry ? new Date(emp.visaExpiry) : null,
    nricNumber: toFormString((emp as any)?.nricNumber),
    nricExpiry: (emp as any)?.nricExpiry ? new Date((emp as any).nricExpiry) : null,
    demobilizationDate: (emp as any)?.demobilizationDate ? new Date((emp as any).demobilizationDate) : null,
    demobLetterName: (emp as any)?.demobLetterName || "",
    visaType: (emp?.visaType || null) as EmployeeFormData["visaType"],
    visaRemarks: emp?.visaRemarks || "",
    passportScan: emp?.passportScan || "",
    visaScan: emp?.visaScan || "",
    nricScan: emp?.nricScan || "",
    profilePhoto: (emp as any)?.profilePhoto || (emp as any)?.profile_photo || "",
    bankAccount: (emp as any)?.bankAccount || (emp as any)?.bank_account || "",
    bankName: (emp as any)?.bankName || (emp as any)?.bank_name || "",
    dependents: [],
  });

  const { data: existingDependents = [] } = useQuery<any[]>({
    queryKey: ["/api/employees", employee?.id, "dependents"],
    enabled: !!employee?.id && isOpen,
  });
  
  const form = useForm<EmployeeFormData>({
    // @hookform/resolvers 3.x is typed for older react-hook-form: name the values it returns.
    resolver: zodResolver(employeeFormSchema) as Resolver<EmployeeFormData>,
    defaultValues: getDefaultValues(employee),
    shouldFocusError: true,
  });

  // Let Veda fill fields live on the open employee form
  useAiAgentFormFill(form);
  useAiAgentForm("employee-form", form, EMPLOYEE_VEDA_FIELDS);

  const autoFilledEmpIdRef = useRef<string>("");
  const { data: companySettings } = useQuery<any>({
    queryKey: ["/api/settings"],
    queryFn: async () => {
      const res = await fetch("/api/settings", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load settings");
      return res.json();
    },
    enabled: isOpen,
    staleTime: 0,
    refetchOnMount: "always",
  });

  // Track if form has been initialized to prevent repeated resets
  const [formInitialized, setFormInitialized] = useState(false);
  const initializedFor = useRef<string | null>(null);

  // Reset form when sheet opens or employee changes (avoid wiping live Veda fills or a file just chosen)
  useEffect(() => {
    if (!isOpen) {
      initializedFor.current = null;
      autoFilledEmpIdRef.current = "";
      setFormInitialized(false);
      setScanNames({});
      clearVedaFormFillQueue();
      return;
    }
    if (employee) {
      const key = `edit-${employee.id}`;
      if (initializedFor.current === key) return;
      initializedFor.current = key;
      form.reset(getDefaultValues(employee));
      setFormInitialized(true);
      return;
    }
    if (initializedFor.current === "create") return;
    initializedFor.current = "create";
    form.reset(getDefaultValues());
    setFormInitialized(true);
    window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent("veda:fill-form-flush"));
    }, 50);
  }, [employee?.id, isOpen]);

  useEffect(() => {
    if (!isOpen || !formInitialized || employee || !companySettings) return;
    const prefix = companySettings.empPrefix ?? "EMP";
    const counter = Number(companySettings.empCounter ?? 0) + 1;
    const suffix = companySettings.empSuffix ?? "";
    const nextAutoId = `${prefix}${counter}${suffix}`;
    const currentId = String(form.getValues("employeeId") || "").trim();
    if (!currentId || currentId === autoFilledEmpIdRef.current) {
      autoFilledEmpIdRef.current = nextAutoId;
      form.setValue("employeeId", nextAutoId);
    }
  }, [isOpen, formInitialized, employee, companySettings, form]);

  // Apply Veda navigateTo prefill once the form is open
  useEffect(() => {
    if (!isOpen) return;
    const prefill = (window as any).__vedaPrefill;
    if (!prefill || typeof prefill !== "object") return;
    (window as any).__vedaPrefill = null;
    Object.entries(prefill as Record<string, unknown>).forEach(([key, value]) => {
      if (value == null) return;
      let v: unknown = value;
      if (typeof value === "string" && /(?:Date|Expiry)$/.test(key) && /^\d{4}-\d{2}-\d{2}/.test(value)) {
        const d = new Date(value);
        if (!Number.isNaN(d.getTime())) v = d;
      }
      form.setValue(key as any, v as any, { shouldDirty: true, shouldValidate: true });
    });
  }, [isOpen, form]);

  useEffect(() => {
    if (isOpen && selectedCompany?.id != null) {
      form.setValue("companyId", selectedCompany.id);
    }
  }, [isOpen, selectedCompany?.id, form]);
  
  // Load dependents separately for edit mode (only once when they arrive)
  useEffect(() => {
    if (isOpen && employee && existingDependents.length > 0 && formInitialized) {
      const currentDependents = form.getValues("dependents") || [];
      // Only update if dependents haven't been loaded yet
      if (currentDependents.length === 0) {
        form.setValue("dependents", existingDependents.map((dep: any) => ({
          name: dep.name,
          relationship: dep.relationship,
          passportNumber: dep.passportNumber || "",
          passportExpiry: dep.passportExpiry ? new Date(dep.passportExpiry) : null,
          visaNumber: dep.visaNumber || "",
          visaExpiry: dep.visaExpiry ? new Date(dep.visaExpiry) : null,
          visaType: dep.visaType || null,
          passportScan: dep.passportScan || "",
          visaScan: dep.visaScan || "",
        })));
      }
    }
  }, [existingDependents, isOpen, employee, formInitialized]);

  const { fields: dependentFields, append: addDependent, remove: removeDependent } = useFieldArray({
    control: form.control,
    name: "dependents",
  });

  // Create employee mutation
  const createMutation = useMutation({
    mutationFn: async (data: EmployeeFormData) => {
      // Convert Date objects to ISO strings for API
      const serializedData = {
        ...data,
        employeeId: data.employeeId?.trim(),
        phone: formatSingaporePhoneForApi(parseSingaporePhoneDigits(data.phone || "")),
        joinDate: data.joinDate.toISOString(),
        dateOfBirth: data.dateOfBirth ? data.dateOfBirth.toISOString() : null,
        passportExpiry: data.passportExpiry ? data.passportExpiry.toISOString() : null,
        visaExpiry: data.visaExpiry ? data.visaExpiry.toISOString() : null,
        nricExpiry: data.nricExpiry ? data.nricExpiry.toISOString() : null,
        demobilizationDate: data.demobilizationDate ? data.demobilizationDate.toISOString() : null,
        demobLetterName: data.demobLetterName || demobLetterName || null,
        bankAccount: data.bankAccount?.trim() || null,
        bankName: data.bankAccount ? data.bankAccount.split(" - ")[0]?.trim() || null : null,
        dependents: data.dependents?.map(dep => ({
          ...dep,
          passportExpiry: dep.passportExpiry ? dep.passportExpiry.toISOString() : null,
          visaExpiry: dep.visaExpiry ? dep.visaExpiry.toISOString() : null,
        }))
      };
      const response = await apiRequest("POST", "/api/employees", serializedData);
      return response.json();
    },
    onSuccess: (data) => {
      const created = parseApiResponse<any>(data);
      toast({
        title: "Success",
        description: "Employee created successfully!",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      void queryClient.refetchQueries({ queryKey: ["/api/settings"] });
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/configs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employee-payroll"] });
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/summary"] });
      form.reset();

      if (created?.attendanceCredentials) {
        createdEmployeeInfoRef.current = {
          name: String(created?.name ?? ""),
          id: created?.id != null ? Number(created.id) : undefined,
        };
        setNewEmployeeCredentials({
          name: String(created?.name ?? ""),
          employeeId: String(created?.employeeId ?? ""),
          username: String(created.attendanceCredentials.username ?? ""),
          temporaryPassword: String(created.attendanceCredentials.temporaryPassword ?? created.attendanceCredentials.attendancePassword ?? ""),
          email: String((created as any)?.email ?? form.getValues("email") ?? ""),
          emailSent: Boolean(created.attendanceCredentials.emailSent),
        });
      } else {
        onClose({
          name: String(created?.name ?? ""),
          id: created?.id != null ? Number(created.id) : undefined,
        });
      }
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message || "Failed to create employee",
        variant: "destructive",
      });
    },
  });

  // Update employee mutation
  const updateMutation = useMutation({
    mutationFn: async (data: EmployeeFormData) => {
      // Convert Date objects to ISO strings for API
      const serializedData = {
        ...data,
        employeeId: data.employeeId?.trim(),
        phone: formatSingaporePhoneForApi(parseSingaporePhoneDigits(data.phone || "")),
        joinDate: data.joinDate.toISOString(),
        dateOfBirth: data.dateOfBirth ? data.dateOfBirth.toISOString() : null,
        passportExpiry: data.passportExpiry ? data.passportExpiry.toISOString() : null,
        visaExpiry: data.visaExpiry ? data.visaExpiry.toISOString() : null,
        nricExpiry: data.nricExpiry ? data.nricExpiry.toISOString() : null,
        demobilizationDate: data.demobilizationDate ? data.demobilizationDate.toISOString() : null,
        demobLetterName: data.demobLetterName || demobLetterName || null,
        bankAccount: data.bankAccount?.trim() || null,
        bankName: data.bankAccount ? data.bankAccount.split(" - ")[0]?.trim() || null : null,
        dependents: data.dependents?.map(dep => ({
          ...dep,
          passportExpiry: dep.passportExpiry ? dep.passportExpiry.toISOString() : null,
          visaExpiry: dep.visaExpiry ? dep.visaExpiry.toISOString() : null,
        }))
      };
      const response = await apiRequest("PUT", `/api/employees/${employee!.id}`, serializedData);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Success",
        description: "Employee updated successfully!",
      });
      queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
      void queryClient.refetchQueries({ queryKey: ["/api/settings"] });
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/configs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/employee-payroll"] });
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/summary"] });
      onClose();
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message || "Failed to update employee",
        variant: "destructive",
      });
    },
  });

  // File upload handler
  const handleFileUpload = (file: File, fieldName: string) => {
    setScanNames((current) => ({ ...current, [fieldName]: file.name }));
    pendingScans.current += 1;
    const reader = new FileReader();
    reader.onloadend = () => {
      pendingScans.current = Math.max(0, pendingScans.current - 1);
      if (typeof reader.result === "string") {
        form.setValue(fieldName as any, reader.result, { shouldDirty: true });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleScanRemove = (fieldName: "passportScan" | "visaScan") => {
    form.setValue(fieldName, "", { shouldDirty: true });
    setScanNames((current) => ({ ...current, [fieldName]: "" }));
  };

  const getFirstValidationMessage = (errors: FieldErrors<EmployeeFormData>): string => {
    const walk = (value: unknown): string | undefined => {
      if (!value || typeof value !== "object") return undefined;
      if ("message" in value && typeof (value as { message?: unknown }).message === "string") {
        return (value as { message: string }).message;
      }
      for (const nested of Object.values(value)) {
        const message = walk(nested);
        if (message) return message;
      }
      return undefined;
    };
    return walk(errors) ?? "Please complete all required fields";
  };

  // Handle form submission
  const onSubmit = (values: EmployeeFormData) => {
    if (pendingScans.current > 0) {
      toast({
        title: "Please wait",
        description: "The document is still being prepared.",
      });
      return;
    }
    // Auto-set status based on document expiry
    const updatedValues = { ...values };
    if (values.passportExpiry && isBefore(values.passportExpiry, new Date())) {
      // Could add logic here for expired document handling
    }

    if (employee) {
      updateMutation.mutate(updatedValues);
    } else {
      createMutation.mutate(updatedValues);
    }
  };

  const onInvalid = useCallback(
    (errors: FieldErrors<EmployeeFormData>) => {
      toast({
        title: "Cannot save employee",
        description: getFirstValidationMessage(errors),
        variant: "destructive",
      });
    },
    [toast]
  );

  useAiAgentFormActions({
    onSave: () => {
      void form.handleSubmit(onSubmit, onInvalid)();
    },
  });

  // Handle keyboard shortcuts
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      onClose();
    }
  };

  useEffect(() => {
    onPendingChange?.(createMutation.isPending || updateMutation.isPending);
  }, [createMutation.isPending, updateMutation.isPending, onPendingChange]);

  const formLabelClass = "text-[17px] font-semibold text-[#334155]";
  const assignFieldLabelClass = "text-[17px] font-semibold text-[#334155]";
  const assignInputClass =
    "h-11 rounded-xl border-[#E2E8F0] bg-white px-3 text-[14px] text-[#0F172A] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25";
  const assignModalShellClass = cn(
    "gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl",
    "shadow-[0_24px_64px_rgba(15,23,42,0.22)]",
    "[&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8",
    "[&>button]:items-center [&>button]:justify-center [&>button]:rounded-full",
    "[&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100",
    "[&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC] [&>button]:focus:ring-[#3B82F6]/30",
  );
  const watchedNationality = form.watch("nationality");
  const [nationality, setNationality] = useState<string>(watchedNationality || "");
  useEffect(() => {
    setNationality(watchedNationality || "");
  }, [watchedNationality, isOpen, employee?.id]);
  const isPrNationality = nationality === "PR";
  const isHourlyWork = form.watch("workType") === "hourly";
  const watchedEmploymentType = form.watch("employmentType");
  const watchedVisaType = form.watch("visaType");
  const isWorkPermit = [watchedEmploymentType, watchedVisaType].some((value) => {
    const key = String(value || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
    return key === "work_permit";
  });
  const isSPass = watchedEmploymentType === "S Pass" || String(watchedVisaType || "") === "s_pass";
  const lockedMoneyClass = "disabled:cursor-not-allowed disabled:bg-[#F3F4F6] disabled:text-[#6B7280]";
  const isForeigner = nationality === "Foreigner";

  const [demobStep, setDemobStep] = useState<"idle" | "warning" | "password" | "generate" | "letter">("idle");
  const [pendingDemobDate, setPendingDemobDate] = useState<Date | null>(null);
  const [demobPassword, setDemobPassword] = useState("");
  const [demobPasswordError, setDemobPasswordError] = useState("");
  const [demobVerifying, setDemobVerifying] = useState(false);
  const [demobLetterFile, setDemobLetterFile] = useState<File | null>(null);
  const [demobLetterName, setDemobLetterName] = useState<string>((employee as any)?.demobLetterName || "");
  useEffect(() => {
    setDemobLetterName((employee as any)?.demobLetterName || "");
  }, [employee?.id, (employee as any)?.demobLetterName]);
  const [demobLetterViewOpen, setDemobLetterViewOpen] = useState(false);
  const { data: supervisorWorksites = [] } = useQuery<any[]>({
    queryKey: ["/api/supervisors/worksites", selectedCompany?.id],
    queryFn: async () => {
      const res = await fetch("/api/supervisors/worksites", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });
  const watchedSupervisorId = form.watch("supervisorId");
  const selectedSupWorksite = supervisorWorksites.find(
    (s: any) => Number(s.supervisorId) === Number(watchedSupervisorId),
  );
  const { data: customersList = [] } = useQuery<any[]>({
    queryKey: ["/api/customers", selectedCompany?.id],
    queryFn: async () => {
      const res = await fetch("/api/customers", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });
  const { data: customerAssignments = [], refetch: refetchAssignments } = useQuery<any[]>({
    queryKey: ["/api/employees", employee?.id, "customer-assignments"],
    enabled: Boolean(employee?.id),
    queryFn: async () => {
      const res = await fetch(`/api/employees/${employee!.id}/customer-assignments`, { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });
  const activeAssignment = customerAssignments.find((a: any) => a.status === "active") ?? null;
  const [assignCustomerOpen, setAssignCustomerOpen] = useState(false);
  const [assignCustomerId, setAssignCustomerId] = useState<string>("");
  const [assignSupervisorId, setAssignSupervisorId] = useState<string>("none");
  const [assignSiteLocation, setAssignSiteLocation] = useState<string>("");
  const [assignFromDate, setAssignFromDate] = useState<string>("");
  const [assignToDate, setAssignToDate] = useState<string>("");
  const [assignSaving, setAssignSaving] = useState(false);
  const [historyViewOpen, setHistoryViewOpen] = useState(false);

  // Sites linked to organizations for the selected customer
  const { data: orgSitesForCustomer = [] } = useQuery<any[]>({
    queryKey: ["/api/sites", "customer", assignCustomerId],
    queryFn: async () => {
      if (!assignCustomerId || assignCustomerId === "") return [];
      const res = await fetch(`/api/sites?customerId=${assignCustomerId}`, { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
    enabled: !!assignCustomerId && assignCustomerId !== "",
  });

  const openAssignCustomerDialog = () => {
    if (activeAssignment) {
      setAssignCustomerId(String(activeAssignment.customerId || ""));
      setAssignSupervisorId(activeAssignment.supervisorId ? String(activeAssignment.supervisorId) : "none");
      setAssignSiteLocation(activeAssignment.siteLocation || "");
      setAssignFromDate(activeAssignment.fromDate || "");
      setAssignToDate(activeAssignment.toDate || "");
    } else {
      setAssignCustomerId("");
      setAssignSupervisorId(watchedSupervisorId ? String(watchedSupervisorId) : "none");
      setAssignSiteLocation(selectedSupWorksite?.siteAddress || selectedSupWorksite?.worksiteName || "");
      setAssignFromDate("");
      setAssignToDate("");
    }
    setAssignCustomerOpen(true);
  };

  const isClosingByDateChange = Boolean(
    activeAssignment &&
      (assignFromDate !== (activeAssignment.fromDate || "") || assignToDate !== (activeAssignment.toDate || "")),
  );
  const [workContractViewOpen, setWorkContractViewOpen] = useState(false);
  const watchedDemobDate = form.watch("demobilizationDate");
  const isDemobilized = Boolean(watchedDemobDate || (employee as any)?.demobilizationDate);

  const buildDemobLetterHtml = () => {
    const empName = form.getValues("name") || "—";
    const empId = form.getValues("employeeId") || "—";
    const nricFin = form.getValues("nricNumber") || "—";
    const designation = form.getValues("designation") || "—";
    const department = form.getValues("department") || "—";
    const companyName = selectedCompany?.name || "Company";
    const companyAddr = (selectedCompany as any)?.address || "";
    const companyPhone = (selectedCompany as any)?.phone || "";
    const companyEmail = (selectedCompany as any)?.email || "";
    const dDate = watchedDemobDate || pendingDemobDate || ((employee as any)?.demobilizationDate ? new Date((employee as any).demobilizationDate) : null);
    const dateStr = dDate ? format(dDate, "dd/MM/yyyy") : format(new Date(), "dd/MM/yyyy");
    return `
      <div style="font-family: Arial, sans-serif; line-height: 1.5; color: #111827; padding: 24px;">
        <h2 style="margin: 0 0 4px 0;">${companyName}</h2>
        ${companyAddr || companyPhone || companyEmail ? `<p style="margin: 0 0 16px 0; font-size: 12px; color: #4B5563;">${[companyAddr, companyPhone, companyEmail].filter(Boolean).join(" | ")}</p>` : ""}
        <h3 style="text-align: center; text-decoration: underline; margin: 16px 0;">EMPLOYEE DEMOBILIZATION LETTER</h3>
        <p><strong>Date:</strong> ${dateStr}</p>
        <p><strong>To,</strong><br/>
        <strong>Employee Name:</strong> ${empName}<br/>
        <strong>Employee ID:</strong> ${empId}<br/>
        <strong>NRIC / FIN No.:</strong> ${nricFin}<br/>
        <strong>Designation:</strong> ${designation}<br/>
        <strong>Department:</strong> ${department}</p>
        <p><strong>Subject: Employee Demobilization Notice</strong></p>
        <p>Dear ${empName},</p>
        <p>This letter is to formally inform you that your assignment with <strong>${companyName}</strong> will end effective <strong>${dateStr}</strong>. Accordingly, you will be demobilized from the above assignment.</p>
        <p>Please complete the following handover and exit formalities on or before your last working day:</p>
        <ul>
          <li>Return all company and customer assets, equipment, uniforms, access cards and identification items issued to you.</li>
          <li>Submit all outstanding timesheets and complete any required work handover.</li>
          <li>Return any documents, tools or other property belonging to the company or customer.</li>
          <li>Complete the applicable exit formalities and coordinate with the company representative regarding any outstanding matters.</li>
        </ul>
        <p>Your final salary and any other eligible payments will be processed in accordance with your employment terms and applicable Singapore laws and regulations.</p>
        <p>Thank you for your service and cooperation.</p>
        <br/>
        <p>For <strong>${companyName}</strong><br/>Authorized Signatory</p>
      </div>
    `;
  };

  const fillDocxXmlFiles = (
    tplDataUrl: string,
    placeholderMap: Record<string, string>,
    tableFieldMap?: Record<string, string>,
    sigFieldMap?: { employer?: Record<string, string>; employee?: Record<string, string> },
  ): Record<string, Uint8Array> | null => {
    try {
      const base64 = tplDataUrl.split(",")[1] || "";
      const bin = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const files = unzipSync(bin);
      const parser = new DOMParser();
      const serializer = new XMLSerializer();
      const entries = Object.entries(placeholderMap);
      const W_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
      const normalizedTableMap: Record<string, string> = {};
      if (tableFieldMap) {
        for (const [k, v] of Object.entries(tableFieldMap)) {
          normalizedTableMap[k.replace(/\s+/g, " ").trim().toLowerCase()] = v;
        }
      }

      for (const key of Object.keys(files)) {
        if (!key.startsWith("word/") || !key.endsWith(".xml")) continue;
        const xml = strFromU8(files[key]);
        const doc = parser.parseFromString(xml, "application/xml");
        const paragraphs = Array.from(doc.getElementsByTagName("w:p"));

        for (const p of paragraphs) {
          const tNodes = Array.from(p.getElementsByTagName("w:t"));
          if (tNodes.length === 0) continue;

          let changed = true;
          while (changed) {
            changed = false;
            const texts = tNodes.map((n) => n.textContent || "");
            const fullText = texts.join("");
            const lowerFull = fullText.toLowerCase();

            for (const [placeholder, value] of entries) {
              const idx = lowerFull.indexOf(placeholder.toLowerCase());
              if (idx === -1) continue;

              const matchEnd = idx + placeholder.length;
              let cursor = 0;
              let inserted = false;

              for (let i = 0; i < tNodes.length; i++) {
                const txt = texts[i];
                const nodeStart = cursor;
                const nodeEnd = cursor + txt.length;
                cursor = nodeEnd;

                if (nodeEnd <= idx || nodeStart >= matchEnd) continue;

                const before = idx > nodeStart ? txt.slice(0, idx - nodeStart) : "";
                const after = matchEnd < nodeEnd ? txt.slice(matchEnd - nodeStart) : "";
                if (!inserted) {
                  tNodes[i].textContent = before + value + after;
                  inserted = true;
                } else {
                  tNodes[i].textContent = before + after;
                }
              }
              changed = true;
              break;
            }
          }
        }

        if (tableFieldMap || sigFieldMap) {
          const rows = Array.from(doc.getElementsByTagName("w:tr"));
          for (const row of rows) {
            const cells = Array.from(row.children).filter((el) => el.tagName === "w:tc");
            if (cells.length === 2 && tableFieldMap) {
              const leftLabel = Array.from(cells[0].getElementsByTagName("w:t"))
                .map((n) => n.textContent || "")
                .join("")
                .replace(/\s+/g, " ")
                .trim()
                .toLowerCase();
              const rightText = Array.from(cells[1].getElementsByTagName("w:t"))
                .map((n) => n.textContent || "")
                .join("")
                .trim();
              const mappedVal = normalizedTableMap[leftLabel];
              if (mappedVal && !rightText) {
                let p = cells[1].getElementsByTagName("w:p")[0];
                if (!p) {
                  p = doc.createElementNS(W_NS, "w:p");
                  cells[1].appendChild(p);
                }
                const existingT = p.getElementsByTagName("w:t")[0];
                if (existingT) {
                  existingT.textContent = mappedVal;
                } else {
                  const r = doc.createElementNS(W_NS, "w:r");
                  const t = doc.createElementNS(W_NS, "w:t");
                  t.textContent = mappedVal;
                  r.appendChild(t);
                  p.appendChild(r);
                }
              }
            }

            if (cells.length >= 2 && sigFieldMap) {
              ([0, 1] as const).forEach((colIdx) => {
                const colMap = colIdx === 0 ? sigFieldMap.employer : sigFieldMap.employee;
                if (!colMap) return;
                const cellPs = Array.from(cells[colIdx].getElementsByTagName("w:p"));
                for (const cp of cellPs) {
                  const tNodes = Array.from(cp.getElementsByTagName("w:t"));
                  if (tNodes.length === 0) continue;
                  const pText = tNodes.map((n) => n.textContent || "").join("");
                  const m = pText.match(/^([A-Za-z0-9\s/]+?)\s*:\s*_+\s*$/);
                  if (!m) continue;
                  const lblKey = m[1].replace(/\s+/g, " ").trim().toLowerCase();
                  const fillVal = colMap[lblKey];
                  if (!fillVal) continue;
                  tNodes[0].textContent = `${m[1].trim()}: ${fillVal}`;
                  for (let i = 1; i < tNodes.length; i++) {
                    tNodes[i].textContent = "";
                  }
                }
              });
            }
          }
        }

        files[key] = strToU8(serializer.serializeToString(doc));
      }

      return files;
    } catch {
      return null;
    }
  };

  const fillDocxTemplate = (
    tplDataUrl: string,
    placeholderMap: Record<string, string>,
    tableFieldMap?: Record<string, string>,
    sigFieldMap?: { employer?: Record<string, string>; employee?: Record<string, string> },
  ): Blob | null => {
    const files = fillDocxXmlFiles(tplDataUrl, placeholderMap, tableFieldMap, sigFieldMap);
    if (!files) return null;
    const out = zipSync(files);
    return new Blob([out.buffer as ArrayBuffer], {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
  };

  const getWorkContractConfig = () => {
    const tplDataUrl: string = companySettings?.workContractTemplate || "";
    const tplName: string = companySettings?.workContractName || "";
    const empName = form.getValues("name") || "";
    const empId = form.getValues("employeeId") || "employee";
    const nricFin = form.getValues("nricNumber") || form.getValues("passportNumber") || "";
    const designation = form.getValues("designation") || "";
    const department = form.getValues("department") || "";
    const salary = form.getValues("salary") || "";
    // Paid by the hour or the month: the Work Type field (there is no separate salary type).
    const salaryTypeRaw = String(form.getValues("workType") || "monthly").toLowerCase();
    const salaryUnit = salaryTypeRaw === "hourly" ? "hour" : "month";
    const employmentType = form.getValues("employmentType") || "";
    const address = form.getValues("address") || "";
    const phone = form.getValues("phone") || "";
    const email = form.getValues("email") || "";
    const joinDateVal = form.getValues("joinDate");
    const joinDateStr = joinDateVal ? format(joinDateVal, "dd/MM/yyyy") : "";
    const companyName = selectedCompany?.name || "";
    const companyUen = (selectedCompany as any)?.uen || (selectedCompany as any)?.regNo || "";
    const companyAddr = (selectedCompany as any)?.address || "";
    const companyPhone = (selectedCompany as any)?.phone || "";
    const companyEmail = (selectedCompany as any)?.email || "";
    const dateStr = format(new Date(), "dd/MM/yyyy");

    const placeholderMap: Record<string, string> = {
      "[Full legal name of company]": companyName,
      "[Unique Entity Number]": companyUen,
      "[Full Singapore address]": companyAddr,
      "[Workplace address]": companyAddr,
      "[As stated in NRIC / FIN / Passport]": empName,
      "[Identification number]": nricFin,
      "[Employee address]": address,
      "[Job Title]": designation,
      "[amount]": String(salary),
      "[month / week / day / hour]": salaryUnit,
      "[COMPANY NAME]": companyName,
      "[Company Address]": companyAddr,
      "[Contact Number]": companyPhone,
      "[Email Address]": companyEmail,
      "[DD/MM/YYYY]": joinDateStr || dateStr,
      "[Joining Date]": joinDateStr,
      "[Employee Full Name]": empName,
      "[Employee Name]": empName,
      "[Employee ID]": empId,
      "[FIN / Work Pass Number]": nricFin,
      "[NRIC / FIN]": nricFin,
      "[Job Designation]": designation,
      "[Designation]": designation,
      "[Department]": department,
      "[Salary]": String(salary),
      "[Address]": address,
      "[Phone]": phone,
      "[Email]": email,
    };

    const tableFieldMap: Record<string, string> = {
      "Employer / Company Name": companyName,
      "UEN": companyUen,
      "Registered Address": companyAddr,
      "Employee Full Name": empName,
      "NRIC / FIN / Passport No.": nricFin,
      "Residential Address": address,
      "Salary period and payment date": salaryTypeRaw === "hourly" ? "Hourly" : "Monthly",
      "Basic salary / basic rate of pay": salary ? `SGD ${salary} / ${salaryUnit}` : "",
      "Place of work": companyAddr,
      "Job Title": designation,
      "Designation": designation,
      "Department": department,
      "Employment Type": employmentType,
      "Date of Commencement": joinDateStr,
      "Commencement Date": joinDateStr,
      "Joining Date": joinDateStr,
      "Email": email,
      "Contact Number": phone,
    };

    const sigFieldMap = {
      employer: { name: companyName, date: dateStr },
      employee: { name: empName, "nric / fin / passport": nricFin, date: dateStr },
    };

    const fallbackHtml = `<div style="font-family: Arial, sans-serif; line-height: 1.6; padding: 20px;">
      <h2 style="margin:0 0 4px 0;">${companyName}</h2>
      <h3 style="margin:0 0 12px 0;">EMPLOYEE WORK CONTRACT</h3>
      <p><strong>Date:</strong> ${dateStr}</p>
      <p><strong>Employee Name:</strong> ${empName}<br/>
      <strong>Employee ID:</strong> ${empId}<br/>
      <strong>NRIC / FIN:</strong> ${nricFin || "—"}<br/>
      <strong>Department:</strong> ${department || "—"}<br/>
      <strong>Designation:</strong> ${designation || "—"}<br/>
      <strong>Joining Date:</strong> ${joinDateStr || "—"}<br/>
      <strong>Salary:</strong> ${salary || "—"}<br/>
      <strong>Address:</strong> ${address || "—"}</p>
    </div>`;

    return { tplDataUrl, tplName, empId, placeholderMap, tableFieldMap, sigFieldMap, fallbackHtml };
  };

  const escapeHtml = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

  const buildWorkContractPreviewHtml = (): string => {
    const { tplDataUrl, tplName, placeholderMap, tableFieldMap, sigFieldMap, fallbackHtml } = getWorkContractConfig();
    if (tplDataUrl && (/\.docx$/i.test(tplName) || tplDataUrl.includes("wordprocessingml"))) {
      const files = fillDocxXmlFiles(tplDataUrl, placeholderMap, tableFieldMap, sigFieldMap);
      const docXmlBytes = files?.["word/document.xml"];
      if (docXmlBytes) {
        try {
          const doc = new DOMParser().parseFromString(strFromU8(docXmlBytes), "application/xml");
          const body = doc.getElementsByTagName("w:body")[0];
          if (body) {
            const parts: string[] = ['<div style="font-family: Arial, sans-serif; font-size: 13px; line-height: 1.5; padding: 20px; color: #0f172a;">'];
            const renderParagraph = (p: Element, inCell = false) => {
              const text = Array.from(p.getElementsByTagName("w:t"))
                .map((n) => n.textContent || "")
                .join("");
              const trimmed = text.trim();
              if (!trimmed) return inCell ? "" : '<div style="height:8px;"></div>';
              const isBold = p.getElementsByTagName("w:b").length > 0;
              const pStyle = p.getElementsByTagName("w:pStyle")[0]?.getAttribute("w:val") || "";
              const isHeading = /heading|title/i.test(pStyle);
              const style = isHeading
                ? "font-size:15px; font-weight:700; color:#1e3a8a; margin:12px 0 6px 0;"
                : isBold
                  ? `font-weight:600; margin:${inCell ? "2px 0" : "6px 0"};`
                  : `margin:${inCell ? "2px 0" : "6px 0"};`;
              return `<p style="${style}">${escapeHtml(trimmed)}</p>`;
            };

            for (const child of Array.from(body.children)) {
              if (child.tagName === "w:p") {
                parts.push(renderParagraph(child));
              } else if (child.tagName === "w:tbl") {
                parts.push('<table style="width:100%; border-collapse:collapse; margin:10px 0; font-size:12px;">');
                const rows = Array.from(child.children).filter((el) => el.tagName === "w:tr");
                for (const row of rows) {
                  parts.push("<tr>");
                  const cells = Array.from(row.children).filter((el) => el.tagName === "w:tc");
                  for (const cell of cells) {
                    const shd = cell.getElementsByTagName("w:shd")[0]?.getAttribute("w:fill");
                    const bg = shd && shd.toLowerCase() !== "auto" && shd.toLowerCase() !== "ffffff" ? "#e8f1fb" : "#ffffff";
                    const cellHtml = Array.from(cell.children)
                      .filter((el) => el.tagName === "w:p")
                      .map((p) => renderParagraph(p, true))
                      .join("");
                    parts.push(`<td style="border:1px solid #94a3b8; padding:6px 8px; vertical-align:top; background:${bg};">${cellHtml || "&nbsp;"}</td>`);
                  }
                  parts.push("</tr>");
                }
                parts.push("</table>");
              }
            }
            parts.push("</div>");
            return parts.join("");
          }
        } catch {
          // fallback below
        }
      }
    }
    return fallbackHtml;
  };

  const handleDownloadWorkContract = () => {
    const { tplDataUrl, tplName, empId, placeholderMap, tableFieldMap, sigFieldMap, fallbackHtml } = getWorkContractConfig();

    if (tplDataUrl && (/\.docx$/i.test(tplName) || tplDataUrl.includes("wordprocessingml"))) {
      const blob = fillDocxTemplate(tplDataUrl, placeholderMap, tableFieldMap, sigFieldMap);
      if (blob) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Work_Contract_${empId}.docx`;
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
    }

    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Employee Work Contract</title></head><body>${fallbackHtml}</body></html>`;
    const blob = new Blob([html], { type: "application/msword" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Work_Contract_${empId}.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadGeneratedLetter = () => {
    const tplDataUrl: string = companySettings?.demobLetterTemplate || "";
    const tplName: string = companySettings?.demobLetterName || "";
    const empName = form.getValues("name") || "";
    const empId = form.getValues("employeeId") || "employee";
    const nricFin = form.getValues("nricNumber") || "";
    const designation = form.getValues("designation") || "";
    const companyName = selectedCompany?.name || "";
    const companyAddr = (selectedCompany as any)?.address || "";
    const companyPhone = (selectedCompany as any)?.phone || "";
    const companyEmail = (selectedCompany as any)?.email || "";
    const dDate = pendingDemobDate || watchedDemobDate || new Date();
    const dateStr = format(dDate, "dd/MM/yyyy");

    if (tplDataUrl && (/\.docx$/i.test(tplName) || tplDataUrl.includes("wordprocessingml"))) {
      try {
        const base64 = tplDataUrl.split(",")[1] || "";
        const bin = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const files = unzipSync(bin);
        const escapeXml = (s: string) =>
          s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        const replacements: Array<[RegExp, string]> = [
          [/\[(?:<[^>]+>)*COMPANY(?:<[^>]+>|\s)*NAME(?:<[^>]+>)*\]/gi, escapeXml(companyName)],
          [/\[(?:<[^>]+>)*Company(?:<[^>]+>|\s)*Address(?:<[^>]+>)*\]/gi, escapeXml(companyAddr)],
          [/\[(?:<[^>]+>)*Contact(?:<[^>]+>|\s)*Number(?:<[^>]+>)*\]/gi, escapeXml(companyPhone)],
          [/\[(?:<[^>]+>)*Email(?:<[^>]+>|\s)*Address(?:<[^>]+>)*\]/gi, escapeXml(companyEmail)],
          [/\[(?:<[^>]+>)*DD\/MM\/YYYY(?:<[^>]+>)*\]/gi, escapeXml(dateStr)],
          [/\[(?:<[^>]+>)*Last(?:<[^>]+>|\s)*Working(?:<[^>]+>|\s)*Date(?:<[^>]+>)*\]/gi, escapeXml(dateStr)],
          [/\[(?:<[^>]+>)*Employee(?:<[^>]+>|\s)*Full(?:<[^>]+>|\s)*Name(?:<[^>]+>)*\]/gi, escapeXml(empName)],
          [/\[(?:<[^>]+>)*Employee(?:<[^>]+>|\s)*Name(?:<[^>]+>)*\]/gi, escapeXml(empName)],
          [/\[(?:<[^>]+>)*Employee(?:<[^>]+>|\s)*ID(?:<[^>]+>)*\]/gi, escapeXml(empId)],
          [/\[(?:<[^>]+>)*FIN(?:<[^>]+>|\s)*\/(?:<[^>]+>|\s)*Work(?:<[^>]+>|\s)*Pass(?:<[^>]+>|\s)*Number(?:<[^>]+>)*\]/gi, escapeXml(nricFin)],
          [/\[(?:<[^>]+>)*Job(?:<[^>]+>|\s)*Designation(?:<[^>]+>)*\]/gi, escapeXml(designation)],
        ];
        for (const key of Object.keys(files)) {
          if (key.startsWith("word/") && key.endsWith(".xml")) {
            let xml = strFromU8(files[key]);
            for (const [rx, val] of replacements) {
              xml = xml.replace(rx, val);
            }
            files[key] = strToU8(xml);
          }
        }
        const out = zipSync(files);
        const blob = new Blob([out.buffer as ArrayBuffer], {
          type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `Demobilization_Letter_${empId}.docx`;
        a.click();
        URL.revokeObjectURL(url);
        return;
      } catch {
        // Fallback to .doc if unzip fails
      }
    }
    handleDownloadDemobLetter();
  };

  const handleDownloadDemobLetter = () => {
    const uploadedDataUrl = form.getValues("visaScan");
    const empId = form.getValues("employeeId") || "employee";
    if (uploadedDataUrl && String(uploadedDataUrl).startsWith("data:")) {
      const a = document.createElement("a");
      a.href = String(uploadedDataUrl);
      a.download = demobLetterName || `Signed_Demobilization_Letter_${empId}`;
      a.click();
      return;
    }
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Demobilization Letter</title></head><body>${buildDemobLetterHtml()}</body></html>`;
    const blob = new Blob([html], { type: "application/msword" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Demobilization_Letter_${empId}.doc`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const resetDemobFlow = () => {
    setDemobStep("idle");
    setPendingDemobDate(null);
    setDemobPassword("");
    setDemobPasswordError("");
    setDemobLetterFile(null);
  };

  const handleVerifyDemobPassword = async () => {
    if (!demobPassword.trim()) {
      setDemobPasswordError("Please enter admin password.");
      return;
    }
    setDemobVerifying(true);
    setDemobPasswordError("");
    try {
      const res = await fetch("/api/auth/verify-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ password: demobPassword }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setDemobPasswordError(err.error || "Invalid admin password.");
        return;
      }
      setDemobStep("generate");
    } catch {
      setDemobPasswordError("Unable to verify password. Please try again.");
    } finally {
      setDemobVerifying(false);
    }
  };

  const handleDemobLetterSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDemobLetterFile(file);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        form.setValue("visaScan", reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleConfirmDemob = () => {
    if (!demobLetterFile || !pendingDemobDate) return;
    setDemobLetterName(demobLetterFile.name);
    form.setValue("demobLetterName", demobLetterFile.name, { shouldDirty: true });
    form.setValue("demobilizationDate", pendingDemobDate, { shouldDirty: true });
    form.setValue("status", "resigned", { shouldDirty: true });
    toast({
      title: "Employee Demobilized",
      description: `Demobilization letter "${demobLetterFile.name}" submitted. Employee record is now disabled.`,
    });
    resetDemobFlow();
    if (employee?.id) {
      void form.handleSubmit(onSubmit, onInvalid)();
    }
  };

  const formBody = (
    <TooltipProvider>
      <Form {...form}>
        <form
          id={formId}
          onSubmit={form.handleSubmit(onSubmit, onInvalid)}
          onKeyDown={handleKeyDown}
          className="space-y-8"
        >
          <div className={isDemobilized ? "pointer-events-none opacity-65 select-none space-y-8" : "space-y-8"}>
          <section className="space-y-4">
            <ModalSectionHeader icon={User} title="Personal Information" />

            {/* Employee Profile Photo Upload */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 rounded-2xl border border-[#E2E9F5] bg-[#F8FAFD] p-4 shadow-[0_2px_8px_rgba(43,123,232,0.05)]">
              <div className="shrink-0">
                <div className="flex h-24 w-24 items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-[#BFDBFE] bg-white shadow-sm">
                  {form.watch("profilePhoto") ? (
                    <img
                      src={
                        form.watch("profilePhoto")?.startsWith("data:") || form.watch("profilePhoto")?.startsWith("http")
                          ? form.watch("profilePhoto")!
                          : `/api/employees/${employee?.id}/files/photo`
                      }
                      alt="Profile preview"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center text-[#94A3B8]">
                      <User className="h-10 w-10 stroke-[1.5]" />
                    </div>
                  )}
                </div>
              </div>
              <div className="space-y-1.5 flex-1">
                <div className="text-sm font-semibold text-[#0F172A]">Employee Photograph</div>
                <p className="text-xs text-[#64748B]">
                  Upload employee facial photograph (JPEG, PNG, max 5MB).
                </p>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="file"
                    ref={photoInputRef}
                    accept="image/png,image/jpeg,image/jpg,image/webp"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) {
                        if (file.size > 5 * 1024 * 1024) {
                          toast({
                            title: "File too large",
                            description: "Please select an image smaller than 5MB.",
                            variant: "destructive",
                          });
                          return;
                        }
                        handleFileUpload(file, "profilePhoto");
                      }
                    }}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => photoInputRef.current?.click()}
                    className="h-8 gap-1.5 border-[#BFDBFE] bg-white text-xs font-semibold text-[#2B7BE8] shadow-sm hover:bg-[#EEF3FB]"
                  >
                    <Camera className="h-3.5 w-3.5 text-[#2B7BE8]" />
                    {form.watch("profilePhoto") ? "Change Photo" : "Upload Photograph"}
                  </Button>
                  {form.watch("profilePhoto") && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handlePhotoRemove}
                      className="h-8 gap-1.5 bg-white text-xs border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 shadow-none font-medium"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <FormField control={form.control} name="employeeId" render={({ field }) => (
                  <FormItem>
                    <FormLabel className={formLabelClass}>Employee ID <span className="text-[#DC2626]">*</span></FormLabel>
                    <FormControl>
                      <Input
                        placeholder=""
                        className="font-mono"
                        name={field.name}
                        ref={field.ref}
                        onBlur={field.onBlur}
                        value={field.value != null ? String(field.value) : ""}
                        onChange={(e) => field.onChange(e.target.value)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="name" render={({ field }) => (
                  <FormItem>
                    <FormLabel className={formLabelClass}>Employee Name <span className="text-[#DC2626]">*</span></FormLabel>
                    <FormControl><Input placeholder="" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="email" render={({ field }) => (
                  <FormItem>
                    <FormLabel className={formLabelClass}>Email <span className="text-[#DC2626]">*</span></FormLabel>
                    <FormControl><Input type="email" placeholder="" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                  <FormField control={form.control} name="phone" render={({ field }) => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>Contact Number <span className="text-[#DC2626]">*</span></FormLabel>
                      <FormControl>
                        <SingaporePhoneInput
                          value={field.value || ""}
                          onChange={(digits) => field.onChange(digits)}
                          placeholder=""
                          className="h-11 rounded-xl border-[#D6E4F5] bg-white shadow-[0_1px_2px_rgba(43,123,232,0.08)] hover:border-[#BFDBFE] focus-within:border-[#2B7BE8] focus-within:ring-1 focus-within:ring-[#2B7BE8]/25"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="gender" render={({ field }) => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>Gender <span className="text-[#DC2626]">*</span></FormLabel>
                      <Select onValueChange={field.onChange} value={field.value || undefined}>
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="Male">Male</SelectItem>
                          <SelectItem value="Female">Female</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />
                <FormField control={form.control} name="dateOfBirth" render={({ field }) => (
                  <FormItem>
                    <FormLabel className={formLabelClass}>Date of Birth <span className="text-[#DC2626]">*</span></FormLabel>
                    <FormControl>
                      <SimpleDatePicker
                        date={field.value}
                        setDate={field.onChange}
                        placeholder=""
                        max={new Date().toISOString().split("T")[0]}
                        min="1900-01-01"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="joinDate" render={({ field }) => (
                  <FormItem>
                    <FormLabel className={formLabelClass}>Joining Date <span className="text-[#DC2626]">*</span></FormLabel>
                    <FormControl>
                      <SimpleDatePicker
                        date={field.value}
                        setDate={field.onChange}
                        placeholder=""
                        max={new Date().toISOString().split("T")[0]}
                        min="1900-01-01"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="department" render={({ field }) => (
                  <FormItem>
                    <FormLabel className={formLabelClass}>Department <span className="text-[#DC2626]">*</span></FormLabel>
                    <FormControl><Input placeholder="" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="designation" render={({ field }) => (
                  <FormItem>
                    <FormLabel className={formLabelClass}>Designation <span className="text-[#DC2626]">*</span></FormLabel>
                    <FormControl><Input placeholder="" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                  <FormField control={form.control} name="employmentType" render={({ field }) => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>Employment Type</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value || undefined}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="full_time">Full time</SelectItem>
                          <SelectItem value="part_time">Part time</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="workType" render={({ field }) => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>Salary Type</FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value || undefined}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="hourly">Hourly</SelectItem>
                          <SelectItem value="monthly">Monthly</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="perHourCharge" render={({ field }) => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>Per hour charge {isHourlyWork ? <span className="text-[#DC2626]">*</span> : null}</FormLabel>
                      <FormControl>
                        <Input
                          type="text"
                          inputMode="decimal"
                          placeholder=""
                          disabled={!isHourlyWork}
                          className={lockedMoneyClass}
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={field.value || ""}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v === "" || /^\d*\.?\d*$/.test(v)) field.onChange(v);
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="salary" render={({ field }) => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>Monthly Salary {!isHourlyWork ? <span className="text-[#DC2626]">*</span> : null}</FormLabel>
                      <FormControl>
                        <Input
                          type="text"
                          inputMode="decimal"
                          placeholder=""
                          disabled={isHourlyWork}
                          className={lockedMoneyClass}
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={field.value || ""}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v !== "" && !/^\d*\.?\d*$/.test(v)) return;
                            field.onChange(v);
                            const monthly = parseFloat(v);
                            if (!Number.isNaN(monthly)) {
                              form.setValue("annualSalary", (monthly * 12).toFixed(2));
                            } else {
                              form.setValue("annualSalary", "");
                            }
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="annualSalary" render={({ field }) => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>Annual Salary</FormLabel>
                      <FormControl>
                        <Input
                          type="text"
                          inputMode="decimal"
                          placeholder=""
                          disabled={isHourlyWork}
                          className={lockedMoneyClass}
                          name={field.name}
                          ref={field.ref}
                          onBlur={field.onBlur}
                          value={field.value || ""}
                          onChange={(e) => {
                            const v = e.target.value;
                            if (v === "" || /^\d*\.?\d*$/.test(v)) field.onChange(v);
                          }}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="nationality" render={({ field }) => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>Nationality <span className="text-[#DC2626]">*</span></FormLabel>
                      <Select
                        onValueChange={(value) => {
                          field.onChange(value);
                          setNationality(value);
                          if (value !== "PR") {
                            form.setValue("prStatus", null);
                          }
                          if (value !== "Foreigner") {
                            form.setValue("visaType", null);
                          }
                        }}
                        value={field.value || undefined}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="Singapore">Singaporean</SelectItem>
                          <SelectItem value="PR">PR</SelectItem>
                          <SelectItem value="Foreigner">Foreigner</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />
                  {nationality === "Foreigner" && (
                    <FormField control={form.control} name="visaType" render={({ field }) => (
                      <FormItem>
                        <FormLabel className={formLabelClass}>Employee Type</FormLabel>
                        <Select
                          onValueChange={(value) => {
                            field.onChange(value);
                            const employment = String(form.getValues("employmentType") || "");
                            if (employment === "Work Permit" || employment === "S Pass" || employment === "Employment Pass") {
                              form.setValue("employmentType", "");
                            }
                          }}
                          value={
                            field.value
                            || (watchedEmploymentType === "Work Permit" ? "work_permit"
                              : watchedEmploymentType === "S Pass" ? "s_pass"
                              : watchedEmploymentType === "Employment Pass" ? "employment_pass"
                              : undefined)
                          }
                        >
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="Select employee type" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="work_permit">Work Permit</SelectItem>
                            <SelectItem value="s_pass">S Pass</SelectItem>
                            <SelectItem value="employment_pass">Employment Pass</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                  {isPrNationality && (
                  <FormField control={form.control} name="prStatus" render={({ field }) => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>
                        PR Status <span className="text-[#DC2626]">*</span>
                      </FormLabel>
                      <Select
                        onValueChange={field.onChange}
                        value={field.value || undefined}
                      >
                        <FormControl>
                          <SelectTrigger className="w-full">
                            <SelectValue placeholder="--" />
                          </SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          <SelectItem value="1 Year">1 Year</SelectItem>
                          <SelectItem value="2 Years">2 Years</SelectItem>
                          <SelectItem value="3 Years and Above">3 Years and Above</SelectItem>
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )} />
                  )}
                  {!isForeigner && (
                    <FormField control={form.control} name="nricNumber" render={({ field }) => (
                      <FormItem>
                        <FormLabel className={formLabelClass}>NRIC Number</FormLabel>
                        <FormControl>
                          <Input placeholder="" {...field} value={field.value || ""} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                  {!isForeigner && nationality !== "Singapore" && (
                    <FormField control={form.control} name="passportNumber" render={({ field }) => (
                      <FormItem>
                        <FormLabel className={formLabelClass}>Passport Number</FormLabel>
                        <FormControl>
                          <Input placeholder="" {...field} value={field.value || ""} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                  {!isForeigner && nationality !== "Singapore" && (
                    <FormField control={form.control} name="passportExpiry" render={({ field }) => (
                      <FormItem>
                        <FormLabel className={formLabelClass}>Passport Expiry</FormLabel>
                        <FormControl>
                          <SimpleDatePicker date={field.value} setDate={field.onChange} placeholder="" min="1900-01-01" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                  {!isForeigner && (
                    <FormField control={form.control} name="status" render={({ field }) => (
                      <FormItem>
                        <FormLabel className={formLabelClass}>Status</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="active">Active</SelectItem>
                            <SelectItem value="resigned">Resigned</SelectItem>
                            <SelectItem value="on_hold">On Hold</SelectItem>
                            <SelectItem value="terminated">Terminated</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                  {isForeigner && (
                    <FormField control={form.control} name="nricNumber" render={({ field }) => (
                      <FormItem>
                        <FormLabel className={formLabelClass}>Foreigner Identification Number (FIN)</FormLabel>
                        <FormControl><Input placeholder="" {...field} value={field.value || ""} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                  {isForeigner && (
                    <FormField control={form.control} name="nricExpiry" render={({ field }) => (
                      <FormItem>
                        <FormLabel className={formLabelClass}>FIN Expiry</FormLabel>
                        <FormControl>
                          <SimpleDatePicker date={field.value} setDate={field.onChange} placeholder="" min="1900-01-01" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                  {isForeigner && (
                    <FormField control={form.control} name="status" render={({ field }) => (
                      <FormItem>
                        <FormLabel className={formLabelClass}>Status</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value}>
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="active">Active</SelectItem>
                            <SelectItem value="resigned">Resigned</SelectItem>
                            <SelectItem value="on_hold">On Hold</SelectItem>
                            <SelectItem value="terminated">Terminated</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                  <FormField control={form.control} name="companyId" render={() => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>Company</FormLabel>
                      <FormControl>
                        <Input
                          readOnly
                          disabled
                          value={selectedCompany?.name ?? ""}
                          className="h-11 min-h-11 max-h-11 rounded-xl border-[#D6E4F5] bg-[#F8FAFD] text-[#334155]"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                <FormField control={form.control} name="address" render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormLabel className={formLabelClass}>Address <span className="text-[#DC2626]">*</span></FormLabel>
                    <FormControl>
                      <Input className="h-11 min-h-11 max-h-11" placeholder="" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField
                  control={form.control}
                  name="bankAccount"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>Bank Account</FormLabel>
                      <FormControl>
                        <SelectBankAccountField
                          value={field.value || ""}
                          onChange={(val) => field.onChange(val)}
                          placeholder="Select Bank Account"
                          className="h-11 rounded-xl border-[#D6E4F5] bg-white text-[#0F172A] shadow-[0_1px_2px_rgba(43,123,232,0.08)] hover:border-[#BFDBFE] focus:border-[#2B7BE8] focus:ring-[#2B7BE8]/25"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField control={form.control} name="demobilizationDate" render={({ field }) => (
                    // Not for the assistant: setting it starts demobilization (confirm, admin password,
                    // signed letter) and disables the employee. Only the user sets it.
                    <FormItem data-veda-ignore="" data-veda-field="demobilizationDate">
                      <FormLabel className={formLabelClass}>Date of Demobilization</FormLabel>
                      <FormControl>
                        <SimpleDatePicker
                          date={field.value}
                          setDate={(d) => {
                            if (!d) {
                              field.onChange(null);
                              return;
                            }
                            setPendingDemobDate(d);
                            setDemobPassword("");
                            setDemobPasswordError("");
                            setDemobLetterFile(null);
                            setDemobStep("warning");
                          }}
                          placeholder=""
                          min="1900-01-01"
                        />
                      </FormControl>
                      <FormMessage />
                      {(isDemobilized || demobLetterName) && (
                        <div className="pointer-events-auto opacity-100 mt-1.5 flex items-center justify-between gap-2 rounded-md border border-blue-200 bg-blue-50/70 px-2.5 py-1.5">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <FileText className="h-3.5 w-3.5 text-blue-600 shrink-0" />
                            <span className="text-xs font-medium text-slate-800 truncate" title={demobLetterName || "Employee Demobilization Letter"}>
                              {demobLetterName || "Demobilization Letter"}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-7 w-7 bg-white"
                              title="View Letter"
                              aria-label="View Letter"
                              onClick={() => setDemobLetterViewOpen(true)}
                            >
                              <Eye className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              className="h-7 w-7 bg-white"
                              title="Download Letter"
                              aria-label="Download Letter"
                              onClick={handleDownloadDemobLetter}
                            >
                              <Download className="h-3.5 w-3.5" />
                            </Button>
                          </div>
                        </div>
                      )}
                    </FormItem>
                  )} />
            </div>
          </section>

          <Dialog open={historyViewOpen} onOpenChange={setHistoryViewOpen}>
            <DialogContent className={cn(assignModalShellClass, "w-[95vw] max-w-[880px] sm:max-w-[880px]")}>
              <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
                <div
                  className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
                  aria-hidden
                />
                <DialogHeader className="relative space-y-0 text-left">
                  <div className="flex items-start gap-3 pr-10">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                      <MapPin className="h-5 w-5" strokeWidth={2.1} />
                    </span>
                    <div className="min-w-0 pt-0.5">
                      <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                        Customer Assignment History
                      </DialogTitle>
                      <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                        Current and past customer site assignments ({customerAssignments.length})
                      </DialogDescription>
                    </div>
                  </div>
                </DialogHeader>
              </div>

              <div className="min-w-0 px-6 py-5">
                <div className="max-h-[55vh] w-full overflow-x-auto overflow-y-auto rounded-xl border border-[#E5E7EB]">
                  <table className="w-full border-collapse text-left font-['Inter',sans-serif]">
                    <thead>
                      <tr className="border-b border-[#E5E7EB] bg-[#F8FAFC] text-[13px] font-semibold text-[#334155]">
                        <th className="whitespace-nowrap px-3.5 py-3">Customer Name</th>
                        <th className="whitespace-nowrap px-3.5 py-3">Supervisor</th>
                        <th className="whitespace-nowrap px-3.5 py-3">Site Location</th>
                        <th className="whitespace-nowrap px-3.5 py-3">Work From Date</th>
                        <th className="whitespace-nowrap px-3.5 py-3">To Date</th>
                        <th className="whitespace-nowrap px-3.5 py-3">Close Date</th>
                        <th className="whitespace-nowrap px-3.5 py-3">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#EEF2F7] text-[14px] text-[#334155]">
                      {customerAssignments.map((a: any) => (
                        <tr key={a.id} className="transition-colors hover:bg-[#F8FBFF]">
                          <td className="px-3.5 py-3 font-semibold text-[#0F172A]">{a.customerName || "—"}</td>
                          <td className="px-3.5 py-3">{a.supervisorName || "—"}</td>
                          <td className="px-3.5 py-3">{a.siteLocation || a.worksiteName || "—"}</td>
                          <td className="whitespace-nowrap px-3.5 py-3 tabular-nums">{a.fromDate || "—"}</td>
                          <td className="whitespace-nowrap px-3.5 py-3 tabular-nums">{a.toDate || "—"}</td>
                          <td className="whitespace-nowrap px-3.5 py-3 tabular-nums">
                            {a.closedAt ? format(new Date(a.closedAt), "yyyy-MM-dd") : "—"}
                          </td>
                          <td className="whitespace-nowrap px-3.5 py-3">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${
                                a.status === "active"
                                  ? "border-[#BBF7D0] bg-[#F0FDF4] text-[#15803D]"
                                  : "border-[#E2E8F0] bg-[#F8FAFC] text-[#64748B]"
                              }`}
                            >
                              {a.status === "active" ? "Active" : "Closed"}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <DialogFooter className="border-t border-[#EEF2F7] bg-[#FAFBFD] px-6 py-4">
                <Button
                  type="button"
                  variant="outline"
                  className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                  onClick={() => setHistoryViewOpen(false)}
                >
                  Close
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <Dialog open={assignCustomerOpen} onOpenChange={setAssignCustomerOpen}>
            <DialogContent className={cn(assignModalShellClass, "sm:max-w-[560px]")}>
              <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
                <div
                  className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
                  aria-hidden
                />
                <DialogHeader className="relative space-y-0 text-left">
                  <div className="flex items-start gap-3 pr-10">
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                      <MapPin className="h-5 w-5" strokeWidth={2.1} />
                    </span>
                    <div className="min-w-0 pt-0.5">
                      <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                        Assign Customers
                      </DialogTitle>
                      <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                        Link this employee to a customer, site, and supervisor
                      </DialogDescription>
                    </div>
                  </div>
                </DialogHeader>
              </div>

              <div className="space-y-4 px-6 py-5">
                <div className="space-y-1.5">
                  <label className={assignFieldLabelClass}>
                    Select Customer <span className="text-[#EF4444]">*</span>
                  </label>
                  <Select
                    value={assignCustomerId}
                    disabled={Boolean(activeAssignment)}
                    onValueChange={(val) => {
                      setAssignCustomerId(val);
                      setAssignSiteLocation("");
                      const sups = supervisorWorksites.filter((s: any) => String(s.customerId) === val);
                      if (sups.length === 1) {
                        setAssignSupervisorId(String(sups[0].supervisorId));
                      } else {
                        setAssignSupervisorId("none");
                      }
                    }}
                  >
                    <SelectTrigger className={cn(assignInputClass, "focus:ring-0")}>
                      <SelectValue placeholder="Select customer" />
                    </SelectTrigger>
                    <SelectContent>
                      {customersList.map((c: any) => (
                        <SelectItem key={c.id} value={String(c.id)}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <label className={assignFieldLabelClass}>Site Location</label>
                  {orgSitesForCustomer.length > 0 ? (
                    <>
                      <Select
                        value={
                          orgSitesForCustomer.some(
                            (s: any) => (s.address || s.name) === assignSiteLocation,
                          )
                            ? assignSiteLocation
                            : assignSiteLocation
                              ? "__custom__"
                              : ""
                        }
                        disabled={Boolean(activeAssignment)}
                        onValueChange={(v) => {
                          if (v !== "__custom__") setAssignSiteLocation(v);
                          else setAssignSiteLocation("");
                        }}
                      >
                        <SelectTrigger className={cn(assignInputClass, "focus:ring-0")}>
                          <SelectValue placeholder="Select site" />
                        </SelectTrigger>
                        <SelectContent>
                          {orgSitesForCustomer.map((site: any) => (
                            <SelectItem key={site.id} value={site.address || site.name}>
                              {site.name}
                              {site.address && site.address !== site.name
                                ? ` — ${site.address}`
                                : ""}
                            </SelectItem>
                          ))}
                          <SelectItem value="__custom__">Other (type below)</SelectItem>
                        </SelectContent>
                      </Select>
                      {(!orgSitesForCustomer.some(
                        (s: any) => (s.address || s.name) === assignSiteLocation,
                      )) && (
                        <Input
                          value={assignSiteLocation}
                          disabled={Boolean(activeAssignment)}
                          onChange={(e) => setAssignSiteLocation(e.target.value)}
                          placeholder="Enter site address / worksite location"
                          className={assignInputClass}
                        />
                      )}
                    </>
                  ) : (
                    <Input
                      value={assignSiteLocation}
                      disabled={Boolean(activeAssignment)}
                      onChange={(e) => setAssignSiteLocation(e.target.value)}
                      placeholder="Site address / worksite location"
                      className={assignInputClass}
                    />
                  )}
                </div>

                <div className="space-y-1.5">
                  <label className={assignFieldLabelClass}>Supervisor</label>
                  <Select
                    value={assignSupervisorId}
                    disabled={Boolean(activeAssignment)}
                    onValueChange={(v) => {
                      setAssignSupervisorId(v);
                    }}
                  >
                    <SelectTrigger className={cn(assignInputClass, "focus:ring-0")}>
                      <SelectValue placeholder="Select supervisor" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">No supervisor assigned</SelectItem>
                      {supervisorWorksites
                        .filter(
                          (s: any) =>
                            !assignCustomerId ||
                            !s.customerId ||
                            String(s.customerId) === assignCustomerId,
                        )
                        .map((s: any) => (
                          <SelectItem key={s.supervisorId} value={String(s.supervisorId)}>
                            {s.supervisorName}
                            {s.worksiteName ? ` — ${s.worksiteName}` : ""}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                  {(() => {
                    const matched = supervisorWorksites.find(
                      (s: any) => String(s.supervisorId) === assignSupervisorId,
                    );
                    if (matched && hasValidCoordinates(matched.latitude, matched.longitude)) {
                      const lat = parseCoordinate(matched.latitude)!;
                      const lng = parseCoordinate(matched.longitude)!;
                      return (
                        <div className="space-y-1 pt-1">
                          {matched.worksiteName || matched.siteAddress ? (
                            <p className="text-xs text-[#64748B]">
                              Supervisor worksite:{" "}
                              <span className="font-medium text-[#0F172A]">
                                {matched.worksiteName || matched.siteAddress}
                              </span>
                            </p>
                          ) : null}
                          <GoogleMapsPreview
                            latitude={lat}
                            longitude={lng}
                            radius={Number(matched.radius) || 100}
                            heightClass="h-36"
                          />
                        </div>
                      );
                    }
                    return null;
                  })()}
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <label className={assignFieldLabelClass}>
                      From Date <span className="text-[#EF4444]">*</span>
                    </label>
                    <Input
                      type="date"
                      value={assignFromDate}
                      onChange={(e) => setAssignFromDate(e.target.value)}
                      className={assignInputClass}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className={assignFieldLabelClass}>
                      To Date <span className="text-[#EF4444]">*</span>
                    </label>
                    <Input
                      type="date"
                      value={assignToDate}
                      onChange={(e) => setAssignToDate(e.target.value)}
                      className={assignInputClass}
                    />
                  </div>
                </div>

                {isClosingByDateChange && (
                  <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                    <div>
                      <p className="font-semibold">Work Closure Validation</p>
                      <p className="mt-0.5">
                        This employee&apos;s work with{" "}
                        <span className="font-semibold">{activeAssignment?.customerName || "this customer"}</span>{" "}
                        will be closed as of <span className="font-semibold">{assignToDate}</span>. Once submitted, you can assign this employee to another customer.
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setAssignCustomerOpen(false)}
                  className="h-10 rounded-xl border-[#E2E8F0] bg-white px-5 text-[17px] font-semibold text-[#334155] hover:bg-[#F8FAFC]"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  className="h-10 rounded-xl border-0 px-5 text-[14px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95 disabled:opacity-50"
                  style={{
                    backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                    backgroundColor: "#2B7BE8",
                    borderColor: "transparent",
                  }}
                  disabled={assignSaving}
                  onClick={async () => {
                    const matchedSup = supervisorWorksites.find((s: any) => String(s.supervisorId) === assignSupervisorId);
                    if (!employee?.id) {
                      form.setValue("supervisorId", assignSupervisorId !== "none" ? Number(assignSupervisorId) : null);
                      form.setValue("worksiteId", matchedSup?.worksiteId ?? null);
                      setAssignCustomerOpen(false);
                      toast({ title: "Customer assignment prepared", description: "Save the employee to persist the assignment." });
                      return;
                    }
                    setAssignSaving(true);
                    try {
                      if (activeAssignment && isClosingByDateChange) {
                        const res = await fetch(`/api/employees/${employee.id}/customer-assignments/${activeAssignment.id}/close`, {
                          method: "PUT",
                          headers: { "Content-Type": "application/json" },
                          credentials: "include",
                          body: JSON.stringify({ fromDate: assignFromDate, toDate: assignToDate }),
                        });
                        if (!res.ok) throw new Error("Failed to close assignment");
                        form.setValue("supervisorId", null);
                        form.setValue("worksiteId", null);
                        await refetchAssignments();
                        setAssignCustomerOpen(false);
                        toast({
                          title: "Customer assignment closed",
                          description: `Employee work with ${activeAssignment.customerName || "customer"} is now closed. You can assign another customer.`,
                        });
                      } else if (!activeAssignment) {
                        const res = await fetch(`/api/employees/${employee.id}/customer-assignments`, {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          credentials: "include",
                          body: JSON.stringify({
                            customerId: Number(assignCustomerId),
                            supervisorId: assignSupervisorId !== "none" ? Number(assignSupervisorId) : null,
                            worksiteId: matchedSup?.worksiteId ?? null,
                            siteLocation: assignSiteLocation,
                            fromDate: assignFromDate,
                            toDate: assignToDate,
                          }),
                        });
                        if (!res.ok) {
                          const err = await res.json().catch(() => ({}));
                          throw new Error(err.error || "Failed to assign customer");
                        }
                        form.setValue("supervisorId", assignSupervisorId !== "none" ? Number(assignSupervisorId) : null);
                        form.setValue("worksiteId", matchedSup?.worksiteId ?? null);
                        await refetchAssignments();
                        setAssignCustomerOpen(false);
                        toast({ title: "Assigned to customer", description: "Customer assignment saved successfully." });
                      } else {
                        setAssignCustomerOpen(false);
                      }
                    } catch (err: any) {
                      toast({ title: "Error", description: err.message || "Failed to update assignment", variant: "destructive" });
                    } finally {
                      setAssignSaving(false);
                    }
                  }}
                >
                  {assignSaving ? "Saving..." : isClosingByDateChange ? "Close Assignment" : "Submit"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <section className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <FileText className="h-5 w-5 text-[#2B7BE8]" />
                  <h3 className="text-base font-semibold text-[#0F172A]">Employee Work Contract</h3>
                </div>
                <div className="pointer-events-auto flex h-11 w-full items-center gap-2 rounded-xl border border-[#D6E4F5] bg-[#F8FAFD] px-3 shadow-[0_1px_2px_rgba(43,123,232,0.06)]">
                  <button
                    type="button"
                    className="min-w-0 flex-1 truncate text-left text-xs font-semibold text-[#0F172A] hover:text-[#2B7BE8]"
                    title={companySettings?.workContractName || "Employee Work Contract"}
                    onClick={() => setWorkContractViewOpen(true)}
                  >
                    {companySettings?.workContractName || "Employee Work Contract"}
                  </button>
                  <button
                    type="button"
                    className="shrink-0 text-xs font-medium text-[#2B7BE8] hover:underline"
                    onClick={handleDownloadWorkContract}
                  >
                    Download
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <MapPin className="h-5 w-5 text-[#2B7BE8]" />
                  <h3 className="text-base font-semibold text-[#0F172A]">Assign Customers</h3>
                </div>
                <div className="flex items-center gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={openAssignCustomerDialog}
                    className="h-11 flex-1 justify-start rounded-xl border-[#BFDBFE] bg-[#EFF6FF] px-3 font-semibold text-[#2B7BE8] hover:bg-[#DBEAFE]"
                  >
                    {activeAssignment ? "Manage Customer Assignment" : "Assigned to Customer"}
                  </Button>
                  {customerAssignments.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-11 shrink-0 rounded-xl border-[#E2E8F0] bg-white px-3.5 text-sm font-semibold text-[#2B7BE8] hover:border-[#BFDBFE] hover:bg-[#EFF6FF] hover:text-[#1D4ED8]"
                      onClick={() => setHistoryViewOpen(true)}
                    >
                      History View ({customerAssignments.length})
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </section>

          <section>
            <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-[0_2px_10px_rgba(15,23,42,0.04)] md:p-6">
              <div className="mb-5 flex items-start gap-3">
                <FileText className="mt-0.5 h-5 w-5 shrink-0 text-[#2563EB]" strokeWidth={2} />
                <div className="min-w-0">
                  <h3 className="text-[17px] font-bold tracking-tight text-[#0F172A]">Document Uploads</h3>
                  <p className="mt-0.5 text-sm text-[#64748B]">Upload the required identification documents.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormField
                  control={form.control}
                  name="passportScan"
                  render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <div className="rounded-xl border border-[#E8EEF5] bg-white p-4">
                          <div className="mb-3 flex items-start gap-3">
                            <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-[#2563EB]" strokeWidth={1.9} />
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-[#0F172A]">Passport Scan</div>
                              <p className="mt-0.5 text-xs leading-relaxed text-[#64748B]">
                                Upload a clear copy of the employee&apos;s passport.
                              </p>
                            </div>
                          </div>
                          <input
                            ref={passportInputRef}
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleFileUpload(file, "passportScan");
                              e.target.value = "";
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => passportInputRef.current?.click()}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const file = e.dataTransfer.files?.[0];
                              if (file) handleFileUpload(file, "passportScan");
                            }}
                            className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#CBD5E1] bg-[#FAFBFC] px-4 py-8 text-center transition-colors hover:border-[#93C5FD] hover:bg-[#F8FBFF]"
                          >
                            <CloudUpload className="h-8 w-8 text-[#2563EB]" strokeWidth={1.6} />
                            <div className="text-sm text-[#475569]">
                              Drag &amp; drop or{" "}
                              <span className="font-semibold text-[#2563EB]">click to upload</span>
                            </div>
                            <div className="text-xs text-[#94A3B8]">PDF, JPG, PNG (max 5 MB)</div>
                          </button>
                          <div className="mt-2">
                            <EmployeeScanFile
                              value={field.value}
                              pickedName={scanNames.passportScan}
                              href={
                                employee?.id && field.value && !String(field.value).startsWith("data:")
                                  ? `/api/employees/${employee.id}/files/passport`
                                  : undefined
                              }
                              onRemove={() => handleScanRemove("passportScan")}
                            />
                          </div>
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />

                <FormField
                  control={form.control}
                  name="visaScan"
                  render={({ field }) => (
                    <FormItem>
                      <FormControl>
                        <div className="rounded-xl border border-[#E8EEF5] bg-white p-4">
                          <div className="mb-3 flex items-start gap-3">
                            <IdCard className="mt-0.5 h-5 w-5 shrink-0 text-[#2563EB]" strokeWidth={1.9} />
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-[#0F172A]">Visa/Work Permit Scan</div>
                              <p className="mt-0.5 text-xs leading-relaxed text-[#64748B]">
                                Upload the current visa or work permit document.
                              </p>
                            </div>
                          </div>
                          <input
                            ref={visaInputRef}
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) handleFileUpload(file, "visaScan");
                              e.target.value = "";
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => visaInputRef.current?.click()}
                            onDragOver={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              const file = e.dataTransfer.files?.[0];
                              if (file) handleFileUpload(file, "visaScan");
                            }}
                            className="flex w-full flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[#CBD5E1] bg-[#FAFBFC] px-4 py-8 text-center transition-colors hover:border-[#93C5FD] hover:bg-[#F8FBFF]"
                          >
                            <CloudUpload className="h-8 w-8 text-[#2563EB]" strokeWidth={1.6} />
                            <div className="text-sm text-[#475569]">
                              Drag &amp; drop or{" "}
                              <span className="font-semibold text-[#2563EB]">click to upload</span>
                            </div>
                            <div className="text-xs text-[#94A3B8]">PDF, JPG, PNG (max 5 MB)</div>
                          </button>
                          <div className="mt-2">
                            <EmployeeScanFile
                              value={field.value}
                              pickedName={scanNames.visaScan}
                              href={
                                employee?.id && field.value && !String(field.value).startsWith("data:")
                                  ? `/api/employees/${employee.id}/files/visa`
                                  : undefined
                              }
                              onRemove={() => handleScanRemove("visaScan")}
                            />
                          </div>
                        </div>
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              {employee?.id ? (
                <div className="mt-4">
                  <EmployeeUploadedDocuments employeeId={employee.id} />
                </div>
              ) : null}
            </div>
          </section>

          {!isWorkPermit && (
          <section className="space-y-4">
            <ModalSectionHeader
              icon={Users}
              title="Dependents"
              action={
                <Button
                  type="button"
                  size="sm"
                  onClick={() => addDependent({
                    name: "",
                    relationship: "spouse",
                    passportNumber: "",
                    passportExpiry: null,
                    visaNumber: "",
                    visaExpiry: null,
                    visaType: null,
                    passportScan: "",
                    visaScan: "",
                  })}
                  className="h-10 gap-1.5 rounded-xl bg-sidebar-primary px-4 font-semibold text-sidebar-primary-foreground shadow-[0_4px_12px_hsl(var(--sidebar-primary)/0.3)] hover:opacity-95"
                >
                  <Plus className="h-4 w-4" />
                  Add Dependent
                </Button>
              }
            />
            {dependentFields.length === 0 ? (
                        <p className="text-muted-foreground text-sm">No dependents added yet. Click "Add Dependent" to start.</p>
                      ) : (
                        <div className="space-y-6">
                          {dependentFields.map((dependent, index) => (
                            <div key={dependent.id} className="border rounded-lg p-4 space-y-4">
                              <div className="flex items-center justify-between">
                                <h4 className="text-sm font-medium">Dependent {index + 1}</h4>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => removeDependent(index)}
                                  className="text-red-600 hover:text-red-700"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </div>
                              
                              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                                <FormField
                                  control={form.control}
                                  name={`dependents.${index}.name`}
                                  render={({ field }) => (
                                    <FormItem>
                                      <FormLabel className={formLabelClass}>Full Name <span className="text-[#DC2626]">*</span></FormLabel>
                                      <FormControl>
                                        <Input {...field} />
                                      </FormControl>
                                      <FormMessage />
                                    </FormItem>
                                  )}
                                />

                                <FormField
                                  control={form.control}
                                  name={`dependents.${index}.relationship`}
                                  render={({ field }) => (
                                    <FormItem>
                                      <FormLabel className={formLabelClass}>Relationship <span className="text-[#DC2626]">*</span></FormLabel>
                                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                                        <FormControl>
                                          <SelectTrigger>
                                            <SelectValue placeholder="Select relationship" />
                                          </SelectTrigger>
                                        </FormControl>
                                        <SelectContent>
                                          <SelectItem value="spouse">Spouse</SelectItem>
                                          <SelectItem value="child">Child</SelectItem>
                                          <SelectItem value="parent">Parent</SelectItem>
                                          <SelectItem value="sibling">Sibling</SelectItem>
                                          <SelectItem value="other">Other</SelectItem>
                                        </SelectContent>
                                      </Select>
                                      <FormMessage />
                                    </FormItem>
                                  )}
                                />

                                <FormField
                                  control={form.control}
                                  name={`dependents.${index}.passportNumber`}
                                  render={({ field }) => (
                                    <FormItem>
                                      <FormLabel className={formLabelClass}>Passport Number</FormLabel>
                                      <FormControl>
                                        <Input {...field} />
                                      </FormControl>
                                      <FormMessage />
                                    </FormItem>
                                  )}
                                />

                                <FormField
                                  control={form.control}
                                  name={`dependents.${index}.passportExpiry`}
                                  render={({ field }) => (
                                    <FormItem className="flex flex-col">
                                      <FormLabel className={formLabelClass}>Passport Expiry</FormLabel>
                                      <FormControl>
                                        <SimpleDatePicker
                                          date={field.value}
                                          setDate={field.onChange}
                                          placeholder="Select passport expiry date"
                                        />
                                      </FormControl>
                                      <FormMessage />
                                    </FormItem>
                                  )}
                                />

                                <FormField
                                  control={form.control}
                                  name={`dependents.${index}.visaNumber`}
                                  render={({ field }) => (
                                    <FormItem>
                                      <FormLabel className={formLabelClass}>Visa Number</FormLabel>
                                      <FormControl>
                                        <Input {...field} />
                                      </FormControl>
                                      <FormMessage />
                                    </FormItem>
                                  )}
                                />

                                <FormField
                                  control={form.control}
                                  name={`dependents.${index}.visaExpiry`}
                                  render={({ field }) => (
                                    <FormItem className="flex flex-col">
                                      <FormLabel className={formLabelClass}>Visa Expiry</FormLabel>
                                      <FormControl>
                                        <SimpleDatePicker
                                          date={field.value}
                                          setDate={field.onChange}
                                          placeholder="Select visa expiry date"
                                        />
                                      </FormControl>
                                      <FormMessage />
                                    </FormItem>
                                  )}
                                />
                              </div>
                            </div>
                          ))}
                        </div>
            )}
          </section>
          )}
          </div>

        </form>
      </Form>

      <Dialog open={demobStep !== "idle"} onOpenChange={(open) => { if (!open) resetDemobFlow(); }}>
        <DialogContent className="max-w-lg">
          {demobStep === "warning" && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-amber-600">
                  <AlertTriangle className="h-5 w-5" />
                  Confirm Demobilization
                </DialogTitle>
              </DialogHeader>
              <p className="text-sm text-slate-700 leading-relaxed py-2">
                Are you sure you want to demobilize this employee? This action will close the employee&apos;s active assignment and initiate the demobilization process.
              </p>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={resetDemobFlow}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  className="bg-[#2563EB] text-white hover:bg-[#1D4ED8]"
                  onClick={() => setDemobStep("password")}
                >
                  Continue
                </Button>
              </DialogFooter>
            </>
          )}

          {demobStep === "password" && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <KeyRound className="h-5 w-5 text-blue-600" />
                  Admin Password Verification
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-3 py-2">
                <p className="text-sm text-muted-foreground">
                  Enter admin password to proceed with employee demobilization.
                </p>
                <Input
                  type="password"
                  placeholder="Enter admin password"
                  value={demobPassword}
                  onChange={(e) => {
                    setDemobPassword(e.target.value);
                    if (demobPasswordError) setDemobPasswordError("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void handleVerifyDemobPassword();
                    }
                  }}
                  autoFocus
                />
                {demobPasswordError && (
                  <p className="text-xs text-destructive font-medium">{demobPasswordError}</p>
                )}
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={resetDemobFlow} disabled={demobVerifying}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  className="bg-[#2563EB] text-white hover:bg-[#1D4ED8]"
                  onClick={handleVerifyDemobPassword}
                  disabled={demobVerifying}
                >
                  {demobVerifying ? "Verifying..." : "Continue"}
                </Button>
              </DialogFooter>
            </>
          )}

          {demobStep === "generate" && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <FileText className="h-5 w-5 text-blue-600" />
                  Generate Demobilization Letter
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-3 py-2">
                <p className="text-xs text-muted-foreground">
                  {companySettings?.demobLetterName
                    ? `Using Settings template: ${companySettings.demobLetterName}`
                    : "Using default Demobilization Letter format (you can upload a custom template in Settings -> Letters)."}
                </p>
                <div
                  className="rounded-md border bg-white p-3 text-xs max-h-64 overflow-y-auto"
                  dangerouslySetInnerHTML={{ __html: buildDemobLetterHtml() }}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={resetDemobFlow}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  className="bg-[#2563EB] text-white hover:bg-[#1D4ED8] gap-1.5"
                  onClick={() => {
                    handleDownloadGeneratedLetter();
                    setDemobStep("letter");
                  }}
                >
                  <Download className="h-4 w-4" />
                  Download &amp; Next
                </Button>
              </DialogFooter>
            </>
          )}

          {demobStep === "letter" && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Upload className="h-5 w-5 text-blue-600" />
                  Upload Signed Demobilization Letter
                </DialogTitle>
              </DialogHeader>
              <div className="space-y-4 py-2">
                <div className="space-y-1.5">
                  <label className="text-sm font-medium text-slate-700 block">
                    Signed Demobilization Letter <span className="text-destructive">*</span>
                  </label>
                  <Input
                    type="file"
                    accept=".docx,.doc,.pdf,.png,.jpg,.jpeg"
                    onChange={handleDemobLetterSelect}
                  />
                  {demobLetterFile ? (
                    <p className="text-xs text-emerald-600 font-medium">
                      Uploaded: {demobLetterFile.name}
                    </p>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Please upload the signed demobilization letter to submit and disable this employee.
                    </p>
                  )}
                </div>
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={resetDemobFlow}>
                  Cancel
                </Button>
                <Button
                  type="button"
                  className="bg-[#2563EB] text-white hover:bg-[#1D4ED8]"
                  disabled={!demobLetterFile}
                  onClick={handleConfirmDemob}
                >
                  Submit
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={demobLetterViewOpen} onOpenChange={setDemobLetterViewOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-blue-600" />
              Employee Demobilization Letter
            </DialogTitle>
          </DialogHeader>
          <div
            className="flex-1 overflow-y-auto rounded-md border bg-white text-sm"
            dangerouslySetInnerHTML={{ __html: buildDemobLetterHtml() }}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDemobLetterViewOpen(false)}>
              Close
            </Button>
            <Button
              type="button"
              className="bg-[#2563EB] text-white hover:bg-[#1D4ED8] gap-1.5"
              onClick={handleDownloadDemobLetter}
            >
              <Download className="h-4 w-4" />
              Download
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={workContractViewOpen} onOpenChange={setWorkContractViewOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-blue-600" />
              Employee Work Contract
            </DialogTitle>
          </DialogHeader>
          <div
            className="flex-1 overflow-y-auto rounded-md border bg-white text-sm"
            dangerouslySetInnerHTML={{ __html: workContractViewOpen ? buildWorkContractPreviewHtml() : "" }}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setWorkContractViewOpen(false)}>
              Close
            </Button>
            <Button
              type="button"
              className="bg-[#2563EB] text-white hover:bg-[#1D4ED8] gap-1.5"
              onClick={handleDownloadWorkContract}
            >
              <Download className="h-4 w-4" />
              Download
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </TooltipProvider>
  );

  const credentialsDialog = (
    <Dialog
      open={!!newEmployeeCredentials}
      onOpenChange={(open) => {
        if (!open) {
          const info = createdEmployeeInfoRef.current;
          setNewEmployeeCredentials(null);
          onClose(info || undefined);
        }
      }}
    >
      <DialogContent className={cn(assignModalShellClass, "sm:max-w-[560px]")}>
        <div className="relative overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
          <div
            className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
            aria-hidden
          />
          <DialogHeader className="relative space-y-0 text-left">
            <div className="flex items-start gap-3 pr-10">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                <KeyRound className="h-5 w-5" strokeWidth={2.1} />
              </span>
              <div className="min-w-0 pt-0.5">
                <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                  Attendance Login Credentials
                </DialogTitle>
                <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                  Generated for BizOne Attendance Mobile Application
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="space-y-4 px-6 py-5">
          <div className="flex items-center gap-3.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3.5">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-[#E2E8F0] bg-white text-sm font-bold text-[#64748B]">
              {(newEmployeeCredentials?.name || "E").charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-bold text-[#0F172A]">
                  {newEmployeeCredentials?.name}
                </span>
                <span className="inline-flex items-center rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                  Active
                </span>
              </div>
              <div className="mt-0.5 font-mono text-xs text-[#64748B]">
                ID: {newEmployeeCredentials?.employeeId}
              </div>
              {newEmployeeCredentials?.email && (
                <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-[#3B82F6]">
                  <Mail className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    Credentials emailed to {newEmployeeCredentials.email}
                  </span>
                </div>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[13px] font-semibold text-[#334155]">Username</label>
            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={newEmployeeCredentials?.username || ""}
                className={cn(assignInputClass, "font-mono")}
              />
              <Button
                type="button"
                variant="outline"
                disabled={!newEmployeeCredentials?.username}
                title="Copy username"
                aria-label="Copy username"
                onClick={() => {
                  if (newEmployeeCredentials?.username) {
                    navigator.clipboard.writeText(newEmployeeCredentials.username);
                    toast({ title: "Copied", description: "Username copied to clipboard" });
                  }
                }}
                className="h-10 w-10 shrink-0 rounded-xl border-[#E2E8F0] bg-white p-0 text-[#334155] hover:bg-[#F8FAFC]"
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[13px] font-semibold text-[#334155]">Password</label>
            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={newEmployeeCredentials?.temporaryPassword || ""}
                className={cn(assignInputClass, "font-mono")}
              />
              <Button
                type="button"
                variant="outline"
                disabled={!newEmployeeCredentials?.temporaryPassword}
                title="Copy password"
                aria-label="Copy password"
                onClick={() => {
                  if (newEmployeeCredentials?.temporaryPassword) {
                    navigator.clipboard.writeText(newEmployeeCredentials.temporaryPassword);
                    toast({ title: "Copied", description: "Password copied to clipboard" });
                  }
                }}
                className="h-10 w-10 shrink-0 rounded-xl border-[#E2E8F0] bg-white p-0 text-[#334155] hover:bg-[#F8FAFC]"
              >
                <Copy className="h-4 w-4" />
              </Button>
            </div>
            <p className="pt-1 text-[11px] font-medium text-[#64748B]">
              You can view, copy, or update this employee&apos;s username &amp; password anytime from the Key icon under Actions in the Employee List.
            </p>
          </div>
        </div>

        <DialogFooter className="gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
          <button
            type="button"
            onClick={() => {
              const info = createdEmployeeInfoRef.current;
              setNewEmployeeCredentials(null);
              onClose(info || undefined);
            }}
            className="h-10 rounded-xl border-2 border-[#CBD5E1] bg-white px-5 text-[13px] font-semibold text-[#334155] shadow-sm transition-colors hover:border-[#94A3B8] hover:bg-[#F8FAFC]"
          >
            Done / Continue
          </button>
          <button
            type="button"
            onClick={() => {
              if (newEmployeeCredentials) {
                const text = `BizOne Attendance Mobile App Login Credentials\nEmployee: ${newEmployeeCredentials.name} (${newEmployeeCredentials.employeeId})\nUsername: ${newEmployeeCredentials.username}\nTemporary Password: ${newEmployeeCredentials.temporaryPassword}\n\nPlease log in to the BizOne Attendance Mobile Application.`;
                navigator.clipboard.writeText(text);
                toast({ title: "Copied All Credentials", description: "Formatted and ready to share with the employee" });
              }
            }}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl border-0 px-5 text-[13px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] transition-opacity hover:opacity-95"
            style={{
              backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
              backgroundColor: "#2B7BE8",
            }}
          >
            <Copy className="h-3.5 w-3.5" />
            Copy All Details
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  if (hideShell) {
    if (!isOpen) return null;
    return (
      <>
        {formBody}
        {credentialsDialog}
      </>
    );
  }

  return (
    <>
      <Dialog open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
        <FormModalShell
          title={isEditMode ? "Edit employee" : "Create new employee"}
          maxWidth="max-w-5xl"
          onClose={onClose}
          footer={
            <>
              <ModalCancelButton
                onClick={() => {
                  form.reset();
                  onClose();
                }}
              />
              <ModalSaveButton
                type="button"
                onClick={() => {
                  const formEl = document.getElementById(formId) as HTMLFormElement | null;
                  formEl?.requestSubmit();
                }}
                loading={createMutation.isPending || updateMutation.isPending}
                label="Save"
                loadingLabel="Saving..."
              />
            </>
          }
        >
          {formBody}
        </FormModalShell>
      </Dialog>
      {credentialsDialog}
    </>
  );
}