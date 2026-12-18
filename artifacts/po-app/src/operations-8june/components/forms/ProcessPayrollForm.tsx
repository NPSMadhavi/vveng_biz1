import { useEffect, useMemo, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { StringDatePicker } from "@/operations-8june/components/ui/date-picker";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/operations-8june/lib/queryClient";
import {
  calculateSyncBridgePayrollPreview,
  type SyncBridgePayrollPreview,
} from "@/operations-8june/lib/payroll-utils";
import {
  processIndividualPayrollForConfig,
  batchProcessPayrollForPeriod,
  findPayrollRecordForPeriod,
  hasPayrollDataChanged,
  resolveBatchPayrollStatus,
  derivePayrollMonthYear,
  getLastCompletedPayPeriod,
  payrollJoinStart,
  normalizePayPeriodFromDate,
  payPeriodForFinancialYear,
  isPayPeriodEligibleForProcessing,
  PAYROLL_CURRENT_MONTH_ERROR,
} from "@/operations-8june/lib/payroll-batch-utils";
import { useWorkingYearBounds } from "@/components/financial-year-controls";
import {
  payrollCancelButtonClass,
  payrollFormLabelClass,
  payrollPrimaryButtonClass,
} from "@/operations-8june/lib/payroll-ui";
import { ModalSectionHeader } from "@/operations-8june/components/forms/FormModalShell";
import { EmployeeCombobox } from "@/operations-8june/components/forms/EmployeeCombobox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Calculator, User, Check } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  deploymentEmployees,
  loadDeployments,
} from "@/pages/manpower/deployment-store";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

/** Special employeeId value: process every active payroll config. */
const ALL_EMPLOYEES_ID = 0;

const processPayrollSchema = z.object({
  employeeId: z.coerce.number().min(0, "Please select an employee"),
  payPeriodStart: z.string().min(1, "Start date is required"),
  payPeriodEnd: z.string().min(1, "End date is required"),
});

type ProcessPayrollFormData = z.infer<typeof processPayrollSchema>;

interface ProcessPayrollFormProps {
  onSuccess: () => void;
  onCancel: () => void;
}

type ProcessedDialogMode = "overwrite" | "no-changes" | "pending" | null;

type PreviewView = SyncBridgePayrollPreview & {
  monthlySalary: number;
  mode: "individual" | "all";
  employeeCount: number;
  /** When bulk / mixed rates, rates are omitted in the UI */
  ratesMixed?: boolean;
};

function applyPayPeriodMonth(
  dateStr: string,
  setValue: (name: "payPeriodStart" | "payPeriodEnd", value: string) => void
) {
  const { payPeriodStart, payPeriodEnd } = normalizePayPeriodFromDate(dateStr);
  setValue("payPeriodStart", payPeriodStart);
  setValue("payPeriodEnd", payPeriodEnd);
}

function calculateAge(dateOfBirth: Date): number {
  const today = new Date();
  let age = today.getFullYear() - dateOfBirth.getFullYear();
  const monthDiff = today.getMonth() - dateOfBirth.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < dateOfBirth.getDate())) {
    age -= 1;
  }
  return age;
}

function mapNationalityToCitizenship(nationality?: string): "citizen" | "pr" | "foreigner" {
  if (!nationality) return "citizen";
  const value = nationality.toLowerCase();
  if (value === "singapore") return "citizen";
  if (value === "pr") return "pr";
  if (value === "foreigner") return "foreigner";
  return "foreigner";
}

function formatCurrency(amount: number) {
  return new Intl.NumberFormat("en-SG", {
    style: "currency",
    currency: "SGD",
  }).format(amount || 0);
}

function buildEmployeePreview(config: any, employee: any): SyncBridgePayrollPreview & { monthlySalary: number } {
  const allowances = config.allowances || {};
  const deductions = config.deductions || {};
  const hourlyNormalPay = Number(allowances.hourlyNormalPay) || 0;
  const perHourCharge = Number(allowances.perHourCharge) || 0;
  const workingDays = Number(allowances.normalWorkingDays) || 0;
  const baseSalary = hourlyNormalPay > 0
    ? Math.round(hourlyNormalPay * 100) / 100
    : perHourCharge > 0 && workingDays > 0
      ? Math.round(perHourCharge * workingDays * 100) / 100
      : parseFloat(config.baseSalary) || 0;
  const otFromConfig =
    Number(allowances.overtime) ||
    (parseFloat(config.overtimeRate || "0") || 0) * (parseFloat(config.hourlyRate || "0") || 0);
  const overtimePay = Math.round(otFromConfig * 100) / 100;
  const dob = employee.dateOfBirth ? new Date(employee.dateOfBirth) : null;
  const age = dob && !Number.isNaN(dob.getTime()) ? calculateAge(dob) : 30;

  const preview = calculateSyncBridgePayrollPreview({
    monthlySalary: baseSalary,
    age,
    citizenshipStatus: mapNationalityToCitizenship(employee.nationality),
    prStatus: employee.prStatus,
    overtimePay,
    allowances,
    deductions,
  });

  return { ...preview, monthlySalary: baseSalary };
}

function oneActiveConfigPerEmployee(configs: any[]) {
  const byEmployee = new Map<number, any>();
  for (const config of configs) {
    if (config?.isActive === false) continue;
    const key = Number(config.employeeId);
    const current = byEmployee.get(key);
    if (!current || Number(config.id) > Number(current.id)) {
      byEmployee.set(key, config);
    }
  }
  return [...byEmployee.values()];
}

export default function ProcessPayrollForm({ onSuccess, onCancel }: ProcessPayrollFormProps) {
  const { toast } = useToast();
  const [selectedEmployee, setSelectedEmployee] = useState<any>(null);
  const [payrollConfig, setPayrollConfig] = useState<any>(null);
  const [processedDialogOpen, setProcessedDialogOpen] = useState(false);
  const [processedDialogMode, setProcessedDialogMode] = useState<ProcessedDialogMode>(null);
  const [pendingFormData, setPendingFormData] = useState<ProcessPayrollFormData | null>(null);

  const { data: payrollConfigs = [], isLoading: configsLoading } = useQuery<any[]>({
    queryKey: ["/api/payroll/configs"],
  });

  const { data: employees = [], isLoading: employeesLoading } = useQuery<any[]>({
    queryKey: ["/api/employees"],
  });

  const { data: payrollRecords = [] } = useQuery<any[]>({
    queryKey: ["/api/payroll/records"],
  });

  const { data: customers = [] } = useQuery<any[]>({
    queryKey: ["/api/customers"],
  });
  const [customerId, setCustomerId] = useState("");
  const customerSyncedForEmployee = useRef<number | null>(null);

  const { data: allAccounts = [] } = useQuery<any[]>({
    queryKey: ["accounts"],
    queryFn: async () => {
      const res = await fetch("/api/accounts", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const expenseAccounts = useMemo(
    () => allAccounts.filter((a: any) => a.type === "expense" && a.isActive !== false),
    [allAccounts]
  );

  const [expenseAccountId, setExpenseAccountId] = useState<string>("");
  const [expenseAccountPickerOpen, setExpenseAccountPickerOpen] = useState(false);

  useEffect(() => {
    if (expenseAccounts.length > 0 && expenseAccountId === "") {
      const defAcct = expenseAccounts.find((a: any) => a.code === "6000") || expenseAccounts[0];
      if (defAcct) {
        setExpenseAccountId(String(defAcct.id));
      }
    }
  }, [expenseAccounts, expenseAccountId]);

  const workingYear = useWorkingYearBounds();
  const form = useForm<ProcessPayrollFormData>({
    resolver: zodResolver(processPayrollSchema),
    defaultValues: {
      employeeId: undefined as unknown as number,
      ...getLastCompletedPayPeriod(),
    },
  });

  useEffect(() => {
    if (!workingYear.from || !workingYear.to) return;
    const period = payPeriodForFinancialYear(workingYear.from, workingYear.to);
    form.setValue("payPeriodStart", period.payPeriodStart);
    form.setValue("payPeriodEnd", period.payPeriodEnd);
  }, [workingYear.from, workingYear.to, form]);

  const employeeId = form.watch("employeeId");
  const payPeriodStart = form.watch("payPeriodStart");
  const payPeriodEnd = form.watch("payPeriodEnd");
  const isAllEmployees = Number(employeeId) === ALL_EMPLOYEES_ID;
  const dialogPayPeriodStart = pendingFormData?.payPeriodStart ?? payPeriodStart;
  const dialogMonthLabel = derivePayrollMonthYear(dialogPayPeriodStart).monthLabel;

  const activeConfigs = useMemo(
    () => oneActiveConfigPerEmployee(payrollConfigs),
    [payrollConfigs]
  );

  const activeConfigEmployeePairs = useMemo(() => {
    return activeConfigs
      .map((config: any) => {
        const employee = employees.find(
          (emp: any) => Number(emp.id) === Number(config.employeeId)
        );
        if (!employee) return null;
        return { config, employee };
      })
      .filter(Boolean) as Array<{ config: any; employee: any }>;
  }, [activeConfigs, employees]);

  const [deploymentTick, setDeploymentTick] = useState(0);
  useEffect(() => {
    const refresh = () => setDeploymentTick((n) => n + 1);
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  const deploymentLinks = useMemo(() => {
    void deploymentTick;
    const rows = loadDeployments().filter((row) => row.side === "customer");
    const customerToEmployees = new Map<string, Set<number>>();
    const employeeToCustomers = new Map<number, Set<string>>();
    for (const row of rows) {
      const partyKey = String(row.partyId || "").trim();
      if (!partyKey) continue;
      for (const person of deploymentEmployees(row)) {
        const employeeKey = Number(person.id);
        if (!Number.isFinite(employeeKey)) continue;
        if (!customerToEmployees.has(partyKey)) customerToEmployees.set(partyKey, new Set());
        customerToEmployees.get(partyKey)!.add(employeeKey);
        if (!employeeToCustomers.has(employeeKey)) employeeToCustomers.set(employeeKey, new Set());
        employeeToCustomers.get(employeeKey)!.add(partyKey);
      }
    }
    return { customerToEmployees, employeeToCustomers };
  }, [deploymentTick]);

  useEffect(() => {
    customerSyncedForEmployee.current = null;
  }, [deploymentTick]);

  const scopedPairs = useMemo(() => {
    if (!customerId) return activeConfigEmployeePairs;
    const ids = deploymentLinks.customerToEmployees.get(String(customerId)) || new Set<number>();
    return activeConfigEmployeePairs.filter(({ employee }) => ids.has(Number(employee.id)));
  }, [activeConfigEmployeePairs, customerId, deploymentLinks]);

  const firstPeriod = isAllEmployees
    ? scopedPairs.map(({ employee }) => payrollJoinStart(employee.joinDate)).sort()[0]
    : payrollJoinStart(selectedEmployee?.joinDate);
  const beforeJoining = !!firstPeriod && payPeriodStart < firstPeriod;
  const eligiblePairs = useMemo(
    () => scopedPairs.filter(({ employee }) => payrollJoinStart(employee.joinDate) <= payPeriodStart),
    [scopedPairs, payPeriodStart],
  );
  const scopedConfigs = eligiblePairs.map(({ config }) => config);

  const handleCustomerChange = (id: string) => {
    setCustomerId(id);
    const ids = [...(deploymentLinks.customerToEmployees.get(String(id)) || new Set<number>())];
    const current = Number(form.getValues("employeeId"));
    if (current === ALL_EMPLOYEES_ID) return;
    if (!id) return;
    if (!current || !ids.includes(current)) {
      const matched = activeConfigEmployeePairs.filter(({ employee }) =>
        ids.includes(Number(employee.id)),
      );
      form.setValue(
        "employeeId",
        matched.length === 1 ? Number(matched[0].employee.id) : (undefined as unknown as number),
        { shouldDirty: true, shouldValidate: matched.length === 1 },
      );
    }
  };

  const openProcessedDialog = (data: ProcessPayrollFormData, mode: ProcessedDialogMode) => {
    setPendingFormData(data);
    setProcessedDialogMode(mode);
    setProcessedDialogOpen(true);
  };

  const closeProcessedDialog = () => {
    setProcessedDialogOpen(false);
    setProcessedDialogMode(null);
    setPendingFormData(null);
  };

  useEffect(() => {
    if (!employeeId && employeeId !== 0) {
      setSelectedEmployee(null);
      setPayrollConfig(null);
      return;
    }

    if (Number(employeeId) === ALL_EMPLOYEES_ID) {
      setSelectedEmployee(null);
      setPayrollConfig(null);
      return;
    }

    const employee = employees.find((emp: any) => Number(emp.id) === Number(employeeId));
    const config = activeConfigs.find(
      (c: any) => Number(c.employeeId) === Number(employeeId)
    );

    if (employee && config) {
      setSelectedEmployee(employee);
      setPayrollConfig(config);
    } else {
      setSelectedEmployee(null);
      setPayrollConfig(null);
    }
  }, [employeeId, employees, activeConfigs]);

  useEffect(() => {
    const id = Number(employeeId);
    if (!employeeId || id === ALL_EMPLOYEES_ID || customers.length === 0) return;
    if (customerSyncedForEmployee.current === id) return;
    customerSyncedForEmployee.current = id;
    const partyIds = deploymentLinks.employeeToCustomers.get(id);
    const assigned = partyIds
      ? customers.filter((customer: any) => partyIds.has(String(customer.id)))
      : [];
    if (assigned.length === 1) {
      setCustomerId(String(assigned[0].id));
      return;
    }
    if (assigned.length > 1) {
      setCustomerId((current) =>
        assigned.some((customer: any) => String(customer.id) === current) ? current : "",
      );
      return;
    }
    setCustomerId("");
  }, [employeeId, customers, deploymentLinks]);

  const customerChoices = useMemo(() => {
    const id = Number(employeeId);
    if (employeeId && id !== ALL_EMPLOYEES_ID) {
      const partyIds = deploymentLinks.employeeToCustomers.get(id);
      if (!partyIds || partyIds.size === 0) return [];
      return customers.filter((customer: any) => partyIds.has(String(customer.id)));
    }
    const deployed = customers.filter((customer: any) =>
      deploymentLinks.customerToEmployees.has(String(customer.id)),
    );
    return deployed.length > 0 ? deployed : customers;
  }, [employeeId, customers, deploymentLinks]);

  const calculationPreview = useMemo((): PreviewView | null => {
    if (isAllEmployees) {
      if (eligiblePairs.length === 0) return null;

      const previews = eligiblePairs.map(({ config, employee }) =>
        buildEmployeePreview(config, employee)
      );

      const sum = (pick: (p: (typeof previews)[0]) => number) =>
        Math.round(previews.reduce((acc, p) => acc + pick(p), 0) * 100) / 100;

      const employeeRates = new Set(previews.map((p) => p.employeeRate));
      const employerRates = new Set(previews.map((p) => p.employerRate));
      const ratesMixed = employeeRates.size > 1 || employerRates.size > 1;

      return {
        mode: "all",
        employeeCount: previews.length,
        ratesMixed,
        monthlySalary: sum((p) => p.monthlySalary),
        annualSalary: sum((p) => p.annualSalary),
        allowancesTotal: sum((p) => p.allowancesTotal),
        bonusTotal: sum((p) => p.bonusTotal),
        otherIncomeTotal: sum((p) => p.otherIncomeTotal),
        incomeTaxBorneByEmployee: sum((p) => p.incomeTaxBorneByEmployee),
        overtimePay: sum((p) => p.overtimePay),
        deductionsTotal: sum((p) => p.deductionsTotal),
        grossBeforeDeductions: sum((p) => p.grossBeforeDeductions),
        grossPay: sum((p) => p.grossPay),
        employeeRate: ratesMixed ? 0 : previews[0].employeeRate,
        employerRate: ratesMixed ? 0 : previews[0].employerRate,
        employeeCpf: sum((p) => p.employeeCpf),
        employerCpf: sum((p) => p.employerCpf),
        totalCpf: sum((p) => p.totalCpf),
        netPay: sum((p) => p.netPay),
      };
    }

    if (!payrollConfig || !selectedEmployee) return null;
    const preview = buildEmployeePreview(payrollConfig, selectedEmployee);
    return {
      ...preview,
      mode: "individual",
      employeeCount: 1,
      ratesMixed: false,
    };
  }, [isAllEmployees, eligiblePairs, payrollConfig, selectedEmployee]);

  const processPayrollMutation = useMutation({
    mutationFn: async (
      data: ProcessPayrollFormData & {
        forceOverwrite?: boolean;
        processScope?: "pending" | "changed";
      }
    ) => {
      if (Number(data.employeeId) === ALL_EMPLOYEES_ID) {
        if (scopedConfigs.length === 0) {
          throw new Error(
            customerId
              ? "No payroll is set up for this customer's employees."
              : "No active payroll configurations found",
          );
        }
        const chosenExpId = (expenseAccountId && expenseAccountId !== "none") ? Number(expenseAccountId) : null;
        const result = await batchProcessPayrollForPeriod(
          data.payPeriodStart,
          data.payPeriodEnd,
          scopedConfigs.map((c: any) => Number(c.id)),
          {
            forceOverwrite: data.forceOverwrite === true,
            processScope: data.processScope,
            expenseAccountId: chosenExpId,
          }
        );
        return { kind: "batch" as const, result };
      }

      if (!payrollConfig) {
        throw new Error("Please select an employee with active payroll");
      }

      const chosenExpId = (expenseAccountId && expenseAccountId !== "none") ? Number(expenseAccountId) : null;
      const result = await processIndividualPayrollForConfig(
        payrollConfig,
        data.payPeriodStart,
        data.payPeriodEnd,
        0,
        undefined,
        {
          forceOverwrite: data.forceOverwrite === true,
          expenseAccountId: chosenExpId,
        }
      );

      if ("alreadyProcessed" in result && result.alreadyProcessed) {
        return {
          kind: "individual" as const,
          result: {
            alreadyProcessed: true as const,
            dataChanged: result.dataChanged === true,
          },
        };
      }

      if (!result.ok) {
        throw new Error(result.message || "Failed to process payroll");
      }

      return { kind: "individual" as const, result };
    },
    onSuccess: (payload, variables) => {
      if (payload.kind === "batch") {
        const result = payload.result;

        if ("scenario" in result && result.scenario === "pending" && result.needsPendingConfirmation) {
          openProcessedDialog(variables, "pending");
          return;
        }
        if ("needsOverwriteConfirmation" in result && result.needsOverwriteConfirmation) {
          openProcessedDialog(variables, "overwrite");
          return;
        }
        if ("scenario" in result && result.scenario === "no-changes" && !variables.forceOverwrite) {
          openProcessedDialog(variables, "no-changes");
          return;
        }

        if (!result.ok) {
          toast({
            title: "Batch processing result",
            description: result.message,
            variant: "destructive",
          });
          return;
        }

        queryClient.invalidateQueries({ queryKey: ["/api/payroll/records"] });
        queryClient.invalidateQueries({ queryKey: ["/api/payroll/configs"] });
        queryClient.invalidateQueries({ queryKey: ["/api/payroll/summary"] });
        queryClient.invalidateQueries({ queryKey: ["journal-entries"] });
        queryClient.invalidateQueries({ queryKey: ["balance-sheet"] });
        queryClient.invalidateQueries({ queryKey: ["/api/balance-sheet"] });
        queryClient.invalidateQueries({ queryKey: ["expenses"] });
        queryClient.invalidateQueries({ queryKey: ["journal-entries"] });
        queryClient.invalidateQueries({ queryKey: ["balance-sheet"] });
        queryClient.invalidateQueries({ queryKey: ["/api/balance-sheet"] });
        queryClient.invalidateQueries({ queryKey: ["expenses"] });
        closeProcessedDialog();
        toast({
          title: variables.forceOverwrite ? "Payroll overwritten" : "Payroll processed",
          description: `Payroll for ${derivePayrollMonthYear(variables.payPeriodStart).monthLabel} processed for all employees. Download payslips from Payroll when needed.`,
        });
        onSuccess();
        return;
      }

      const result = payload.result;
      if (result && "alreadyProcessed" in result && result.alreadyProcessed) {
        if (variables.forceOverwrite) {
          toast({
            title: "Could not overwrite",
            description: "Payroll could not be overwritten. Please try again.",
            variant: "destructive",
          });
          return;
        }
        openProcessedDialog(variables, result.dataChanged ? "overwrite" : "no-changes");
        return;
      }

      queryClient.invalidateQueries({ queryKey: ["/api/payroll/records"] });
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/configs"] });
      queryClient.invalidateQueries({ queryKey: ["/api/payroll/summary"] });
      closeProcessedDialog();
      toast({
        title: "Payroll Processed",
        description: "Payroll processed successfully. Download the payslip from Payroll when needed.",
      });
      onSuccess();
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const onSubmit = (data: ProcessPayrollFormData) => {
    if (firstPeriod && data.payPeriodStart < firstPeriod) return;
    if (!isPayPeriodEligibleForProcessing(data.payPeriodStart, data.payPeriodEnd)) {
      toast({
        title: "Month not ready",
        description: PAYROLL_CURRENT_MONTH_ERROR,
        variant: "destructive",
      });
      return;
    }

    if (Number(data.employeeId) === ALL_EMPLOYEES_ID) {
      const status = resolveBatchPayrollStatus(
        scopedConfigs,
        payrollRecords,
        data.payPeriodStart,
        data.payPeriodEnd
      );

      // All employees are brand-new for this period → process immediately
      if (
        status.scenario === "pending" &&
        status.changedCount === 0 &&
        status.unchangedCount === 0
      ) {
        setPendingFormData(data);
        processPayrollMutation.mutate({ ...data, processScope: "pending" });
        return;
      }

      if (status.scenario === "pending") {
        openProcessedDialog(data, "pending");
        return;
      }
      if (status.scenario === "values-changed") {
        openProcessedDialog(data, "overwrite");
        return;
      }
      openProcessedDialog(data, "no-changes");
      return;
    }

    const config = activeConfigs.find(
      (c: any) => Number(c.employeeId) === Number(data.employeeId)
    );
    const existingRecord = findPayrollRecordForPeriod(
      data.employeeId,
      payrollRecords,
      data.payPeriodStart,
      data.payPeriodEnd
    );

    // Add Payroll saves a draft/pending month snapshot — that is NOT Process Payroll yet.
    const existingStatus = String((existingRecord as any)?.status || "").toLowerCase();
    const isFinalized =
      !!existingRecord && (existingStatus === "processed" || existingStatus === "paid");

    if (isFinalized) {
      openProcessedDialog(
        data,
        hasPayrollDataChanged(config, existingRecord, 0) ? "overwrite" : "no-changes"
      );
      return;
    }

    setPendingFormData(data);
    processPayrollMutation.mutate({
      ...data,
      forceOverwrite: existingRecord ? true : (data as { forceOverwrite?: boolean }).forceOverwrite,
    });
  };

  const handleProcessClick = () => {
    const values = form.getValues();

    if (values.employeeId === undefined || values.employeeId === null || Number.isNaN(Number(values.employeeId))) {
      toast({
        title: "Employee required",
        description: "Please select an employee or All Employees.",
        variant: "destructive",
      });
      return;
    }

    if (!calculationPreview) {
      toast({
        title: "Payroll not calculated",
        description: isAllEmployees
          ? customerId
            ? "No payroll is set up for this customer's employees."
            : "No active payroll configurations found for employees."
          : "Please select an employee to calculate payroll first.",
        variant: "destructive",
      });
      return;
    }

    form.handleSubmit(onSubmit)();
  };

  const handleConfirmOverwrite = () => {
    const formData = pendingFormData ?? form.getValues();
    if (formData?.employeeId === undefined || formData?.employeeId === null) {
      toast({
        title: "Error",
        description: "Form data is unavailable. Please close the dialog and try again.",
        variant: "destructive",
      });
      return;
    }

    if (Number(formData.employeeId) === ALL_EMPLOYEES_ID) {
      if (processedDialogMode === "pending") {
        processPayrollMutation.mutate({ ...formData, processScope: "pending" });
      } else if (processedDialogMode === "overwrite") {
        processPayrollMutation.mutate({ ...formData, forceOverwrite: true, processScope: "changed" });
      }
      return;
    }

    if (processedDialogMode === "overwrite") {
      processPayrollMutation.mutate({ ...formData, forceOverwrite: true });
    }
  };

  const isSubmitDisabled = processPayrollMutation.isPending || !calculationPreview || beforeJoining;

  if (configsLoading || employeesLoading) {
    return (
      <div className="flex justify-center py-16 text-sm text-[#6B7280]">
        Loading payroll data...
      </div>
    );
  }

  const processEmployeeOptions = [
    {
      id: ALL_EMPLOYEES_ID,
      name: "All Employees",
      employeeId: customerId ? `${scopedPairs.length} assigned` : `${scopedPairs.length} active`,
      designation: customerId
        ? "Process payroll for everyone on this customer"
        : "Process payroll for everyone",
    },
    ...scopedPairs.map(({ config, employee }) => ({
      id: Number(config.employeeId),
      name: employee.name,
      employeeId: employee.employeeId,
      designation: `${employee.designation || ""} (${formatCurrency(parseFloat(config.baseSalary))}/month)`.trim(),
      department: employee.department,
    })),
  ];

  const rateEmployeeLabel = calculationPreview?.ratesMixed
    ? "—"
    : `${calculationPreview?.employeeRate ?? 0}%`;
  const rateEmployerLabel = calculationPreview?.ratesMixed
    ? "—"
    : `${calculationPreview?.employerRate ?? 0}%`;
  const isHourlyPreview =
    !isAllEmployees
    && String(selectedEmployee?.workType || "") === "hourly";

  return (
    <>
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-3">
        <div className="lg:col-span-2 min-w-0 max-w-2xl">
          <Form {...form}>
            <form onSubmit={(event) => { event.preventDefault(); }} className="space-y-8">
              <section className="space-y-4">
                <ModalSectionHeader icon={User} title="Employee & Pay Period" />
                <div className="space-y-4 max-w-2xl">
                  <div className="grid grid-cols-1 items-start gap-x-6 gap-y-4 md:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="employeeId"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-[17px] font-semibold text-[#334155]">Employee *</FormLabel>
                          <FormControl>
                            <EmployeeCombobox
                              employees={processEmployeeOptions}
                              value={field.value}
                              onChange={(id) => field.onChange(id)}
                              placeholder="Select employee or All Employees"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />

                    <div className="space-y-1.5">
                      <FormLabel className={payrollFormLabelClass}>
                        Expense Account (GL)
                      </FormLabel>
                      {(() => {
                        const selectedAccount = expenseAccounts.find((a: any) => String(a.id) === expenseAccountId);
                        return (
                          <>
                            <Popover modal={false} open={expenseAccountPickerOpen} onOpenChange={setExpenseAccountPickerOpen}>
                              <PopoverTrigger asChild>
                                <Button
                                  variant="outline"
                                  role="combobox"
                                  aria-expanded={expenseAccountPickerOpen}
                                  className={cn(
                                    "h-11 w-full justify-between rounded-xl border-[#D6E4F5] bg-white px-3 text-left font-normal shadow-[0_1px_2px_rgba(43,123,232,0.08)] hover:border-[#BFDBFE]",
                                    !selectedAccount && "text-muted-foreground"
                                  )}
                                >
                                  <span className="truncate">
                                    {selectedAccount ? (
                                      <>
                                        <span className="font-mono text-xs mr-2 opacity-60">{selectedAccount.code}</span>
                                        {selectedAccount.name}
                                      </>
                                    ) : (
                                      "— None (no journal entry) —"
                                    )}
                                  </span>
                                </Button>
                              </PopoverTrigger>
                              <PopoverContent className="w-[380px] p-0" align="start">
                                <Command>
                                  <CommandInput placeholder="Search expense accounts..." className="h-9" />
                                  <CommandList>
                                    <CommandEmpty>No account found.</CommandEmpty>
                                    <CommandGroup>
                                      <CommandItem
                                        value="__none__"
                                        onSelect={() => {
                                          setExpenseAccountId("none");
                                          setExpenseAccountPickerOpen(false);
                                        }}
                                        className="italic text-muted-foreground"
                                      >
                                        — None (no journal entry) —
                                        {expenseAccountId === "none" && <Check className="ml-auto h-3.5 w-3.5 shrink-0" />}
                                      </CommandItem>
                                    </CommandGroup>
                                    <CommandGroup heading="Expense Accounts">
                                      {expenseAccounts.map((a: any) => (
                                        <CommandItem
                                          key={a.id}
                                          value={`${a.code} ${a.name}`}
                                          onSelect={() => {
                                            setExpenseAccountId(String(a.id));
                                            setExpenseAccountPickerOpen(false);
                                          }}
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
                            {!selectedAccount ? (
                              <p className="text-xs text-muted-foreground">
                                — None (no journal entry will be posted)
                              </p>
                            ) : null}
                          </>
                        );
                      })()}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 items-start gap-x-6 gap-y-4 md:grid-cols-2">
                    <FormField
                      control={form.control}
                      name="payPeriodStart"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-[17px] font-semibold text-[#334155]">Pay Period Start *</FormLabel>
                          <FormControl>
                            <StringDatePicker
                              min={firstPeriod}
                              value={field.value ?? ""}
                              onChange={(v) => applyPayPeriodMonth(v ?? "", form.setValue)}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="payPeriodEnd"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel className="text-[17px] font-semibold text-[#334155]">Pay Period End *</FormLabel>
                          <FormControl>
                            <StringDatePicker
                              min={firstPeriod}
                              value={field.value ?? ""}
                              onChange={(v) => applyPayPeriodMonth(v ?? "", form.setValue)}
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                  {beforeJoining && <p role="status" className="text-sm text-amber-700">
                    Payroll starts in {derivePayrollMonthYear(firstPeriod).monthLabel}. Select that month or later.
                  </p>}
                </div>
              </section>

              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  onClick={onCancel}
                  className="h-11 rounded-xl border-2 border-[#CBD5E1] bg-white px-6 text-[17px] font-semibold text-[#334155] shadow-sm transition-colors hover:border-[#94A3B8] hover:bg-[#F8FAFC]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isSubmitDisabled}
                  onClick={handleProcessClick}
                  className="h-11 rounded-xl border-0 px-6 text-base font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] transition-opacity hover:opacity-95 disabled:opacity-50"
                  style={{
                    backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
                    backgroundColor: "#2B7BE8",
                  }}
                >
                  {processPayrollMutation.isPending
                    ? "Processing..."
                    : isAllEmployees
                      ? "Process All Employees"
                      : "Save"}
                </button>
              </div>
            </form>
          </Form>
        </div>

        <div className="lg:col-span-1">
          <div className="sticky top-4 rounded-2xl border border-[#D6E4F5] bg-white p-5 shadow-[0_4px_16px_rgba(43,123,232,0.06)]">
            <h3 className="mb-1 flex items-center gap-2 text-base font-semibold text-[#0F172A]">
              <Calculator className="h-4 w-4 text-[#2B7BE8]" />
              Singapore Payroll Calculation
            </h3>
            {calculationPreview?.mode === "all" ? (
              <p className="mb-4 text-xs text-[#6B7280]">
                Combined totals for {calculationPreview.employeeCount} employees
              </p>
            ) : (
              <div className="mb-4" />
            )}
            {calculationPreview ? (
              <div className="space-y-2 text-sm">
                {isHourlyPreview ? (
                  <>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Basic Salary</span>
                      <span className="font-medium text-[#111827]">
                        {formatCurrency(calculationPreview.monthlySalary)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#E5E7EB] pt-2">
                      <span className="font-semibold text-[#111827]">Gross Salary</span>
                      <span className="font-semibold text-[#111827]">
                        {formatCurrency(calculationPreview.grossPay)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">CPF Rate (Employee)</span>
                      <span className="text-[#111827]">{rateEmployeeLabel}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">CPF Amount (Employee)</span>
                      <span className="font-medium text-[#DC2626]">
                        -{formatCurrency(calculationPreview.employeeCpf)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">CPF Rate (Employer)</span>
                      <span className="text-[#111827]">{rateEmployerLabel}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">CPF Amount (Employer)</span>
                      <span className="font-medium text-[#111827]">
                        {formatCurrency(calculationPreview.employerCpf)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Total CPF</span>
                      <span className="text-[#111827]">
                        {formatCurrency(calculationPreview.totalCpf)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#E5E7EB] pt-3">
                      <span className="text-base font-semibold text-[#111827]">
                        {calculationPreview.mode === "all" ? "Total Net Salary" : "Net Salary"}
                      </span>
                      <span className="text-lg font-bold text-[#16A34A]">
                        {formatCurrency(calculationPreview.netPay)}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Basic Salary</span>
                      <span className="font-medium text-[#111827]">
                        {formatCurrency(calculationPreview.monthlySalary)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Basic salary for CPF</span>
                      <span className="font-medium text-[#111827]">
                        {formatCurrency(calculationPreview.monthlySalary)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Allowances</span>
                      <span className="font-medium text-[#111827]">
                        {formatCurrency(calculationPreview.allowancesTotal)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Bonus</span>
                      <span className="font-medium text-[#111827]">
                        {formatCurrency(calculationPreview.bonusTotal)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Other Income / Benefits</span>
                      <span className="font-medium text-[#111827]">
                        {formatCurrency(calculationPreview.otherIncomeTotal)}
                      </span>
                    </div>
                    {calculationPreview.overtimePay > 0 ? (
                      <div className="flex justify-between">
                        <span className="text-[#6B7280]">Overtime</span>
                        <span className="font-medium text-[#111827]">
                          {formatCurrency(calculationPreview.overtimePay)}
                        </span>
                      </div>
                    ) : null}
                    <div className="flex justify-between border-t border-[#E5E7EB] pt-2">
                      <span className="font-semibold text-[#111827]">Gross Salary</span>
                      <span className="font-semibold text-[#111827]">
                        {formatCurrency(calculationPreview.grossPay)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Deductions</span>
                      <span className="font-medium text-[#DC2626]">
                        -{formatCurrency(calculationPreview.deductionsTotal)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">CPF Rate (Employee)</span>
                      <span className="text-[#111827]">{rateEmployeeLabel}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">CPF Amount (Employee)</span>
                      <span className="font-medium text-[#DC2626]">
                        -{formatCurrency(calculationPreview.employeeCpf)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">CPF Rate (Employer)</span>
                      <span className="text-[#111827]">{rateEmployerLabel}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">CPF Amount (Employer)</span>
                      <span className="font-medium text-[#111827]">
                        {formatCurrency(calculationPreview.employerCpf)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Total CPF</span>
                      <span className="text-[#111827]">
                        {formatCurrency(calculationPreview.totalCpf)}
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-[#6B7280]">Total Deductions</span>
                      <span className="font-medium text-[#DC2626]">
                        -
                        {formatCurrency(
                          calculationPreview.deductionsTotal + calculationPreview.employeeCpf
                        )}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-[#E5E7EB] pt-3">
                      <span className="text-base font-semibold text-[#111827]">
                        {calculationPreview.mode === "all" ? "Total Net Salary" : "Net Salary"}
                      </span>
                      <span className="text-lg font-bold text-[#16A34A]">
                        {formatCurrency(calculationPreview.netPay)}
                      </span>
                    </div>
                  </>
                )}
              </div>
            ) : (
              <p className="py-8 text-center text-sm text-[#6B7280]">
                Select an employee or All Employees to view payroll calculation
              </p>
            )}
          </div>
        </div>
      </div>

      <Dialog
        open={processedDialogOpen}
        onOpenChange={(open) => {
          if (!open) closeProcessedDialog();
          else setProcessedDialogOpen(true);
        }}
      >
        <DialogContent className="max-w-md border border-gray-200 bg-white">
          <DialogHeader>
            <DialogTitle className="text-gray-900">
              {processedDialogMode === "pending"
                ? "Process Remaining Employees"
                : "Payroll Already Processed"}
            </DialogTitle>
            <div className="space-y-2 pt-2 text-sm text-gray-600">
              {processedDialogMode === "pending" ? (
                <p>
                  Payroll for{" "}
                  <span className="font-semibold text-gray-900">{dialogMonthLabel}</span> is not
                  processed for some employees. Do you want to process payroll for all pending
                  employees?
                </p>
              ) : processedDialogMode === "overwrite" ? (
                <p>
                  Payroll for{" "}
                  <span className="font-semibold text-gray-900">{dialogMonthLabel}</span> has
                  already been processed. Do you want to update and re-process payroll with the
                  latest changes?
                </p>
              ) : (
                <>
                  <p>
                    Payroll for{" "}
                    <span className="font-semibold text-gray-900">{dialogMonthLabel}</span> has
                    already been processed.
                  </p>
                  <p>You can still re-process payroll if you want to update existing records.</p>
                </>
              )}
            </div>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            {processedDialogMode === "pending" || processedDialogMode === "overwrite" ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeProcessedDialog}
                  className={payrollCancelButtonClass}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  className={payrollPrimaryButtonClass}
                  onClick={handleConfirmOverwrite}
                  disabled={processPayrollMutation.isPending}
                >
                  {processPayrollMutation.isPending
                    ? "Processing..."
                    : processedDialogMode === "overwrite"
                      ? "Yes, Re-process"
                      : "Yes, Proceed"}
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={closeProcessedDialog}
                  className={payrollCancelButtonClass}
                >
                  Close
                </Button>
                <Button
                  type="button"
                  className={payrollPrimaryButtonClass}
                  onClick={() => {
                    if (!pendingFormData) return;
                    const formData = pendingFormData;
                    closeProcessedDialog();
                    processPayrollMutation.mutate({ ...formData, forceOverwrite: true });
                  }}
                  disabled={processPayrollMutation.isPending}
                >
                  {processPayrollMutation.isPending ? "Processing..." : "Re-process Payroll"}
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
