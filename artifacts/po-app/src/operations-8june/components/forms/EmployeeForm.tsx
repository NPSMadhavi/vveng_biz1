import { useState, useEffect, useCallback, useRef } from "react";
import { useForm, useFieldArray, type FieldErrors } from "react-hook-form";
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

import { isBefore } from "date-fns";
import { Users, FileText, Plus, Trash2, User, Upload, Camera, KeyRound, Copy, Check, ShieldCheck, Mail } from "lucide-react";
import {
  EmployeeScanFile,
  EmployeeUploadedDocuments,
} from "@/operations-8june/components/employees/EmployeeFiles";
import { SimpleDatePicker } from "@/components/ui/simple-date-picker";
import { formFieldGridClass, formFieldGrid2Class } from "@/lib/form-ui";
import { SelectBankAccountField } from "@/components/bank-account-field";
import {
  Dialog,
  DialogContent,
} from "@/components/ui/dialog";
import {
  FormModalShell,
  ModalCancelButton,
  ModalSaveButton,
  ModalSectionHeader,
} from "@/operations-8june/components/forms/FormModalShell";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAuth } from "@/contexts/auth-context";
import { useVedaFormFill, clearVedaFormFillQueue } from "@/hooks/useVedaFormFill";
import { useVedaFormActions } from "@/hooks/useVedaFormActions";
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
      className="flex h-10 w-full items-center justify-center rounded-lg border border-[#E5E7EB] bg-[#F3F4F6] text-sm text-[#6B7280] select-none"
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

  const getDefaultValues = (emp?: Employee) => ({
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
    status: emp?.status || "active",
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
    visaType: emp?.visaType || null,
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
    resolver: zodResolver(employeeFormSchema),
    defaultValues: getDefaultValues(employee),
    shouldFocusError: true,
  });

  // Let Veda fill fields live on the open employee form
  useVedaFormFill(form);

  // Track if form has been initialized to prevent repeated resets
  const [formInitialized, setFormInitialized] = useState(false);
  const initializedFor = useRef<string | null>(null);

  // Reset form when sheet opens or employee changes (avoid wiping live Veda fills or a file just chosen)
  useEffect(() => {
    if (!isOpen) {
      initializedFor.current = null;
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

  useVedaFormActions({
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

  const formLabelClass = "text-sm font-medium text-[#111827]";
  const watchedNationality = form.watch("nationality");
  const [nationality, setNationality] = useState<string>(watchedNationality || "");
  useEffect(() => {
    setNationality(watchedNationality || "");
  }, [watchedNationality, isOpen, employee?.id]);
  const isPrNationality = nationality === "PR";
  const isHourlyWork = form.watch("workType") === "hourly";
  const lockedMoneyClass = "disabled:cursor-not-allowed disabled:bg-[#F3F4F6] disabled:text-[#6B7280]";
  const isForeigner = nationality === "Foreigner";

  const formBody = (
    <TooltipProvider>
      <Form {...form}>
        <form
          id={formId}
          onSubmit={form.handleSubmit(onSubmit, onInvalid)}
          onKeyDown={handleKeyDown}
          className="space-y-8"
        >
          <section className="space-y-4">
            <ModalSectionHeader icon={User} title="Personal Information" />

            {/* Employee Profile Photo Upload */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-5 p-4 rounded-xl border border-slate-200 bg-slate-50/70">
              <div className="relative group shrink-0">
                <div className="h-24 w-24 rounded-full border-2 border-dashed border-slate-300 bg-white overflow-hidden flex items-center justify-center shadow-sm">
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
                    <div className="flex flex-col items-center justify-center text-slate-400">
                      <User className="h-10 w-10 stroke-[1.5]" />
                    </div>
                  )}
                </div>
                {form.watch("profilePhoto") && (
                  <button
                    type="button"
                    onClick={handlePhotoRemove}
                    title="Remove photograph"
                    className="absolute -top-1 -right-1 h-6 w-6 rounded-full bg-red-600 text-white flex items-center justify-center shadow hover:bg-red-700 transition"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
              <div className="space-y-1.5 flex-1">
                <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                  <span>Employee Photograph</span>
                  <span className="text-[11px] font-normal px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200">
                    Attendance Mobile ID
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Upload employee facial photograph (JPEG, PNG, max 5MB). This image is saved with the employee profile and used for attendance identification.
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
                    className="h-8 gap-1.5 bg-white text-xs border-slate-300 hover:bg-slate-50 shadow-none font-medium"
                  >
                    <Camera className="h-3.5 w-3.5 text-blue-600" />
                    {form.watch("profilePhoto") ? "Change Photo" : "Upload Photograph"}
                  </Button>
                  {form.watch("profilePhoto") && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={handlePhotoRemove}
                      className="h-8 text-xs text-red-600 hover:text-red-700 hover:bg-red-50"
                    >
                      Remove
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className={formFieldGridClass}>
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
                      <FormLabel className={formLabelClass}>Phone Number <span className="text-[#DC2626]">*</span></FormLabel>
                      <FormControl>
                        <SingaporePhoneInput
                          value={field.value || ""}
                          onChange={(digits) => field.onChange(digits)}
                          placeholder=""
                          className="h-10 rounded-lg border-[#E5E7EB] bg-[#F8FAFC] shadow-none"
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
                  <div className="col-span-full grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                  <FormField control={form.control} name="employmentType" render={({ field }) => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>Work Type</FormLabel>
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
                          <SelectItem value="hourly">Hourly</SelectItem>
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
                  </div>

                  <div className={`col-span-full grid grid-cols-1 gap-4 ${isForeigner ? "md:grid-cols-4" : "md:grid-cols-3"}`}>
                  <FormField control={form.control} name="nationality" render={({ field }) => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>Nationality <span className="text-[#DC2626]">*</span></FormLabel>
                      <Select
                        onValueChange={(value) => {
                          field.onChange(value);
                          setNationality(value);
                          if (value !== "PR") {
                            form.setValue("prStatus", "");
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
                    <FormField control={form.control} name="employmentType" render={({ field }) => (
                      <FormItem>
                        <FormLabel className={formLabelClass}>Employment Type</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value || undefined}>
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="Select employment type" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="Work Type">Work Type</SelectItem>
                            <SelectItem value="S Type">S Type</SelectItem>
                            <SelectItem value="Employment Pass">Employment Pass</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                  <FormField control={form.control} name="prStatus" render={({ field }) => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>
                        PR Status{isPrNationality ? <> <span className="text-[#DC2626]">*</span></> : null}
                      </FormLabel>
                      {isPrNationality ? (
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
                      ) : (
                        <DisabledDashField />
                      )}
                      <FormMessage />
                    </FormItem>
                  )} />
                  {!isForeigner && (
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
                  {!isForeigner && (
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
                  {!isForeigner && (
                    <FormField control={form.control} name="nricExpiry" render={({ field }) => (
                      <FormItem>
                        <FormLabel className={formLabelClass}>NRIC Expiry Date</FormLabel>
                        <FormControl>
                          <SimpleDatePicker date={field.value} setDate={field.onChange} placeholder="" min="1900-01-01" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                  {isForeigner && (
                    <FormField control={form.control} name="nricNumber" render={({ field }) => (
                      <FormItem>
                        <FormLabel className={formLabelClass}>FIN Number</FormLabel>
                        <FormControl><Input placeholder="" {...field} value={field.value || ""} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                  </div>
                  <div className={`col-span-full grid grid-cols-1 gap-4 ${isForeigner ? "md:grid-cols-4" : "md:grid-cols-3"}`}>
                  <div className={`col-span-full grid grid-cols-1 gap-4 ${isForeigner ? "md:grid-cols-4" : "md:grid-cols-3"}`}>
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
                    <FormField control={form.control} name="visaType" render={({ field }) => (
                      <FormItem>
                        <FormLabel className={formLabelClass}>Visa Type</FormLabel>
                        <Select onValueChange={field.onChange} value={field.value || undefined}>
                          <FormControl>
                            <SelectTrigger className="w-full">
                              <SelectValue placeholder="" />
                            </SelectTrigger>
                          </FormControl>
                          <SelectContent>
                            <SelectItem value="s_pass">S Pass</SelectItem>
                            <SelectItem value="work_permit">Work Permit</SelectItem>
                            <SelectItem value="employment_pass">Employment Pass</SelectItem>
                            <SelectItem value="dependent_pass">Dependent Pass</SelectItem>
                            <SelectItem value="ltvp">Long Term Visit Pass</SelectItem>
                            <SelectItem value="student_pass">Student Pass</SelectItem>
                            <SelectItem value="other">Other</SelectItem>
                          </SelectContent>
                        </Select>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                  {isForeigner && (
                    <FormField control={form.control} name="visaNumber" render={({ field }) => (
                      <FormItem>
                        <FormLabel className={formLabelClass}>Work Permit Number</FormLabel>
                        <FormControl><Input placeholder="" {...field} value={field.value || ""} /></FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                  {isForeigner && (
                    <FormField control={form.control} name="visaExpiry" render={({ field }) => (
                      <FormItem>
                        <FormLabel className={formLabelClass}>Visa Expiry</FormLabel>
                        <FormControl>
                          <SimpleDatePicker date={field.value} setDate={field.onChange} placeholder="" />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )} />
                  )}
                  </div>
            </div>
            </div>
            <div className={formFieldGridClass}>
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
                  <FormField control={form.control} name="companyId" render={() => (
                    <FormItem>
                      <FormLabel className={formLabelClass}>Company</FormLabel>
                      <FormControl>
                        <Input
                          readOnly
                          disabled
                          value={selectedCompany?.name ?? ""}
                          className="h-10 min-h-10 max-h-10 bg-slate-50 text-slate-700"
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                <FormField control={form.control} name="address" render={({ field }) => (
                  <FormItem className="min-w-0">
                    <FormLabel className={formLabelClass}>Address <span className="text-[#DC2626]">*</span></FormLabel>
                    <FormControl>
                      <Input className="h-10 min-h-10 max-h-10" placeholder="" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
            </div>
            {isForeigner ? (
              <div className={formFieldGrid2Class}>
                <FormField control={form.control} name="visaRemarks" render={({ field }) => (
                  <FormItem>
                    <FormLabel className={formLabelClass}>Visa Remarks</FormLabel>
                    <FormControl><Textarea className="min-h-[100px]" placeholder="" {...field} value={field.value || ""} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
            ) : null}
          </section>

          <section className="space-y-4">
            <ModalSectionHeader icon={FileText} title="Document Uploads" />
            <div className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2 lg:grid-cols-3">
              <FormField
                control={form.control}
                name="passportScan"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Passport Scan</FormLabel>
                            <FormControl>
                              <div className="flex flex-col gap-2">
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
                                <Button
                                  type="button"
                                  variant="outline"
                                  onClick={() => passportInputRef.current?.click()}
                                  className="border-[#E5E7EB] text-[#111827]"
                                >
                                  <Upload className="mr-2 h-4 w-4" />
                                  Upload
                                </Button>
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
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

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
                        className="h-10 border-[#E5E7EB] bg-white text-[#111827]"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

                      {isForeigner && (
                      <FormField
                        control={form.control}
                        name="visaScan"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Visa/Work Permit Scan</FormLabel>
                            <FormControl>
                              <div className="flex flex-col gap-2">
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
                                <Button
                                  type="button"
                                  variant="outline"
                                  onClick={() => visaInputRef.current?.click()}
                                  className="border-[#E5E7EB] text-[#111827]"
                                >
                                  <Upload className="mr-2 h-4 w-4" />
                                  Upload
                                </Button>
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
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                      )}
            </div>
            {employee?.id ? <EmployeeUploadedDocuments employeeId={employee.id} /> : null}
          </section>

          <section className="space-y-4">
            <ModalSectionHeader
              icon={Users}
              title="Dependents"
              action={
                <Button
                  type="button"
                  variant="outline"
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
                >
                  <Plus className="h-4 w-4 mr-1" />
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
                              
                              <div className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-2">
                                {/* Dependent Name */}
                                <FormField
                                  control={form.control}
                                  name={`dependents.${index}.name`}
                                  render={({ field }) => (
                                    <FormItem>
                                      <FormLabel>Full Name<span className="text-destructive">*</span></FormLabel>
                                      <FormControl>
                                        <Input {...field} />
                                      </FormControl>
                                      <FormMessage />
                                    </FormItem>
                                  )}
                                />

                                {/* Relationship */}
                                <FormField
                                  control={form.control}
                                  name={`dependents.${index}.relationship`}
                                  render={({ field }) => (
                                    <FormItem>
                                      <FormLabel>Relationship<span className="text-destructive">*</span></FormLabel>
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

                                {/* Passport Number */}
                                <FormField
                                  control={form.control}
                                  name={`dependents.${index}.passportNumber`}
                                  render={({ field }) => (
                                    <FormItem>
                                      <FormLabel>Passport Number</FormLabel>
                                      <FormControl>
                                        <Input {...field} />
                                      </FormControl>
                                      <FormMessage />
                                    </FormItem>
                                  )}
                                />

                                {/* Passport Expiry */}
                                <FormField
                                  control={form.control}
                                  name={`dependents.${index}.passportExpiry`}
                                  render={({ field }) => (
                                    <FormItem className="flex flex-col">
                                      <FormLabel>Passport Expiry</FormLabel>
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

                                {/* Visa Number */}
                                <FormField
                                  control={form.control}
                                  name={`dependents.${index}.visaNumber`}
                                  render={({ field }) => (
                                    <FormItem>
                                      <FormLabel>Visa Number</FormLabel>
                                      <FormControl>
                                        <Input {...field} />
                                      </FormControl>
                                      <FormMessage />
                                    </FormItem>
                                  )}
                                />

                                {/* Visa Expiry */}
                                <FormField
                                  control={form.control}
                                  name={`dependents.${index}.visaExpiry`}
                                  render={({ field }) => (
                                    <FormItem className="flex flex-col">
                                      <FormLabel>Visa Expiry</FormLabel>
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

        </form>
      </Form>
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
      <DialogContent className="max-w-md p-0 overflow-hidden rounded-2xl border-0 shadow-2xl">
        <div className="bg-gradient-to-br from-blue-600 to-indigo-700 p-6 text-white text-center">
          <div className="mx-auto w-12 h-12 rounded-full bg-white/20 backdrop-blur flex items-center justify-center mb-3">
            <ShieldCheck className="h-6 w-6 text-white" />
          </div>
          <h3 className="text-lg font-bold">Attendance Login Credentials</h3>
          <p className="text-xs text-blue-100 mt-1">
            Generated for BizOne Attendance Mobile App
          </p>
        </div>
        <div className="p-6 space-y-4 bg-white">
          <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
            <div className="flex justify-between text-slate-500">
              <span>Employee Name</span>
              <span className="font-semibold text-slate-800">{newEmployeeCredentials?.name}</span>
            </div>
            <div className="flex justify-between text-slate-500">
              <span>Employee ID</span>
              <span className="font-mono font-medium text-slate-700">{newEmployeeCredentials?.employeeId}</span>
            </div>
          </div>

          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Attendance Username</label>
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={newEmployeeCredentials?.username || ""}
                  className="font-mono text-xs bg-slate-50 border-slate-200 text-slate-900"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (newEmployeeCredentials?.username) {
                      navigator.clipboard.writeText(newEmployeeCredentials.username);
                      toast({ title: "Copied", description: "Username copied to clipboard" });
                    }
                  }}
                  className="h-9 px-3 gap-1 text-xs shrink-0"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </Button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700">Attendance Password</label>
              <div className="flex items-center gap-2">
                <Input
                  readOnly
                  value={newEmployeeCredentials?.temporaryPassword || ""}
                  className="font-mono text-xs bg-amber-50/70 border-amber-300 text-amber-900 font-bold"
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    if (newEmployeeCredentials?.temporaryPassword) {
                      navigator.clipboard.writeText(newEmployeeCredentials.temporaryPassword);
                      toast({ title: "Copied", description: "Password copied to clipboard" });
                    }
                  }}
                  className="h-9 px-3 gap-1 text-xs border-amber-300 hover:bg-amber-50 text-amber-800 shrink-0"
                >
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </Button>
              </div>
              {newEmployeeCredentials?.email && (
                <div className="mt-2 p-2.5 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-800 flex items-center gap-2">
                  <Mail className="h-4 w-4 text-blue-600 shrink-0" />
                  <span>
                    Login credentials have been automatically emailed to <strong>{newEmployeeCredentials.email}</strong>.
                  </span>
                </div>
              )}
              <p className="text-[11px] text-slate-500 font-medium pt-1">
                You can view, copy, or update this employee&apos;s username & password anytime from the Key icon under Actions in the Employee List.
              </p>
            </div>
          </div>

          <div className="pt-2 flex flex-col gap-2">
            <Button
              type="button"
              className="w-full gap-2 bg-blue-600 hover:bg-blue-700 text-white font-medium"
              onClick={() => {
                if (newEmployeeCredentials) {
                  const text = `BizOne Attendance Mobile App Login Credentials\nEmployee: ${newEmployeeCredentials.name} (${newEmployeeCredentials.employeeId})\nUsername: ${newEmployeeCredentials.username}\nTemporary Password: ${newEmployeeCredentials.temporaryPassword}\n\nPlease log in to the BizOne Attendance Mobile Application.`;
                  navigator.clipboard.writeText(text);
                  toast({ title: "Copied All Credentials", description: "Formatted and ready to share with the employee" });
                }
              }}
            >
              <Copy className="h-4 w-4" />
              Copy All Details for Employee
            </Button>
            <Button
              type="button"
              variant="outline"
              className="w-full border-slate-200 text-slate-700"
              onClick={() => {
                const info = createdEmployeeInfoRef.current;
                setNewEmployeeCredentials(null);
                onClose(info || undefined);
              }}
            >
              Done / Continue
            </Button>
          </div>
        </div>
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
      <Dialog open={isOpen} onOpenChange={onClose}>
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