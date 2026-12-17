import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { BankAccountField } from "@/components/bank-account-field";
import { useToast } from "@/hooks/use-toast";
import { EmployeeCombobox } from "@/operations-8june/components/forms/EmployeeCombobox";
import {
  formatPayrollMonthLabel,
  recordPayrollMonthYear,
} from "@/operations-8june/lib/payroll-batch-utils";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { apiRequest } from "@/operations-8june/lib/queryClient";
import { Banknote, Building2, ChevronDown, ChevronRight, Wallet } from "lucide-react";

const orgFieldLabelClass = "text-[13px] font-semibold text-[#334155]";
const orgInputClass =
  "h-11 rounded-xl border-[#E2E8F0] bg-white px-3 text-[14px] text-[#0F172A] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25";
const modalShellClass = cn(
  "gap-0 overflow-hidden border-0 p-0 sm:rounded-2xl",
  "shadow-[0_24px_64px_rgba(15,23,42,0.22)]",
  "[&>button]:right-4 [&>button]:top-4 [&>button]:flex [&>button]:h-8 [&>button]:w-8",
  "[&>button]:items-center [&>button]:justify-center [&>button]:rounded-full",
  "[&>button]:border [&>button]:border-[#E2E8F0] [&>button]:bg-white [&>button]:opacity-100",
  "[&>button]:shadow-sm [&>button]:hover:bg-[#F8FAFC] [&>button]:focus:ring-[#3B82F6]/30",
);

const ALL_EMPLOYEES_ID = 0;

const PAYMENT_METHODS = [
  { value: "bank_transfer", label: "Bank Transfer" },
  { value: "cash", label: "Cash" },
  { value: "credit_card", label: "Credit Card" },
  { value: "cheque", label: "Cheque" },
  { value: "paynow", label: "PayNow" },
  { value: "nets", label: "NETS" },
];

type AccountOption = {
  id: number;
  code: string;
  name: string;
  isActive?: boolean;
};

type ExpenseRow = {
  amount: string;
  notes: string | null;
  description?: string | null;
};

export type SalaryConfigPreview = {
  configId?: number;
  employeeId: number;
  employeeName?: string;
  department?: string;
  designation?: string;
  baseSalary: number;
  netPay: number;
  employeeCpf: number;
  employerCpf: number;
  totalCpf: number;
  allowances?: Record<string, number>;
  deductions?: Record<string, number>;
};

type EmployeePayheadDraft = {
  overtime: string;
  allowance: string;
  bonus: string;
  medical: string;
  advance: string;
  others: string;
};

type PayrollPaymentRecordDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employees: Array<{
    id: number;
    name?: string | null;
    employeeId?: string | null;
    designation?: string | null;
    department?: string | null;
  }>;
  payrollRecords: Array<{
    id?: number;
    employeeId?: number | string;
    payrollYear?: number | string | null;
    payrollMonth?: number | string | null;
    payPeriodStart?: string;
    grossPay?: string | number | null;
    netPay?: string | number | null;
    cpfDeduction?: string | number | null;
    cpfEmployer?: string | number | null;
    deductions?: Record<string, number> | null;
  }>;
  salaryConfigs?: SalaryConfigPreview[];
};

function money(amount: number) {
  return new Intl.NumberFormat("en-SG", { style: "currency", currency: "SGD" }).format(amount || 0);
}

function today() {
  return new Date().toISOString().slice(0, 10);
}

function monthLabel(month: string) {
  const [year, monthNumber] = month.split("-").map((part) => Number(part));
  if (!year || !monthNumber) return month;
  return formatPayrollMonthLabel(year, monthNumber);
}

export function PayrollPaymentRecordDialog({
  open,
  onOpenChange,
  employees,
  payrollRecords,
  salaryConfigs = [],
}: PayrollPaymentRecordDialogProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [paymentType, setPaymentType] = useState<"salaries" | "cpf">("salaries");
  const [employeeId, setEmployeeId] = useState<number | null>(null);
  const [month, setMonth] = useState("");
  const [paymentDate, setPaymentDate] = useState(today);
  const [amount, setAmount] = useState("");
  const [amountEdited, setAmountEdited] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState("bank_transfer");
  const [bankAccount, setBankAccount] = useState("");
  const [bankReference, setBankReference] = useState("");
  const [notes, setNotes] = useState("");
  const [ledgerId, setLedgerId] = useState("");
  const [saving, setSaving] = useState(false);
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<number[]>([]);
  const [payheadDrafts, setPayheadDrafts] = useState<Record<number, EmployeePayheadDraft>>({});
  const [savingPayheadsFor, setSavingPayheadsFor] = useState<number | null>(null);

  const { data: accounts = [] } = useQuery<AccountOption[]>({
    queryKey: ["/api/accounts"],
    enabled: open,
    queryFn: async () => {
      const res = await fetch("/api/accounts", { credentials: "include" });
      if (!res.ok) throw new Error("Failed to load chart of accounts");
      return res.json();
    },
  });

  const { data: expenses = [] } = useQuery<ExpenseRow[]>({
    queryKey: ["expenses"],
    enabled: open,
    queryFn: async () => {
      const res = await fetch("/api/expenses", { credentials: "include" });
      if (!res.ok) return [];
      return res.json();
    },
  });

  const employeeOptions = useMemo(
    () => [
      {
        id: ALL_EMPLOYEES_ID,
        name: "All Employees",
        employeeId: `${employees.length} active`,
        designation: "Process payroll for everyone",
      },
      ...employees,
    ],
    [employees]
  );

  const recordNet = (record: (typeof payrollRecords)[number]) => {
    const stored = Number(record.netPay);
    if (stored > 0) return stored;
    const deductions = Object.values(record.deductions || {}).reduce(
      (sum, value) => sum + (Number(value) || 0),
      0,
    );
    const computed = (Number(record.grossPay) || 0) - deductions - (Number(record.cpfDeduction) || 0);
    return computed > 0 ? Math.round(computed * 100) / 100 : 0;
  };

  const netForEmployee = (id: number) => {
    if (!month) return 0;
    const [year, monthNumber] = month.split("-").map((part) => Number(part));
    const matched = payrollRecords.filter((record) => {
      if (Number(record.employeeId) !== id) return false;
      const period = recordPayrollMonthYear(record);
      return period.year === year && period.month === monthNumber;
    });
    // Only show amounts for months that were actually processed.
    if (matched.length === 0) return 0;
    const latest = matched.reduce((best, record) =>
      Number(record.id) >= Number(best.id) ? record : best,
    );
    return recordNet(latest);
  };

  const cpfDetailsForEmployee = (id: number) => {
    if (!month) return { employeeCpf: 0, employerCpf: 0, totalCpf: 0 };
    const [year, monthNumber] = month.split("-").map((part) => Number(part));
    const matched = payrollRecords.filter((record) => {
      if (Number(record.employeeId) !== id) return false;
      const period = recordPayrollMonthYear(record);
      return period.year === year && period.month === monthNumber;
    });
    // Only show CPF for months that were actually processed.
    if (matched.length === 0) {
      return { employeeCpf: 0, employerCpf: 0, totalCpf: 0 };
    }
    const latest = matched.reduce((best, record) =>
      Number(record.id) >= Number(best.id) ? record : best,
    );
    const employeeCpf = Number(latest.cpfDeduction) || 0;
    const employerCpf = Number((latest as any).cpfEmployer) || 0;
    const totalCpf = Math.round((employeeCpf + employerCpf) * 100) / 100 || employeeCpf;
    return { employeeCpf, employerCpf, totalCpf };
  };

  const cpfForEmployee = (id: number) => {
    const details = cpfDetailsForEmployee(id);
    return details.totalCpf;
  };

  const paidForEmployee = (id: number) => {
    if (!month) return 0;
    if (paymentType === "cpf") {
      const cpfMarker = `payroll-payment:cpf:${id}:${month}`;
      return expenses.reduce((sum, expense) => {
        const hasCpfMarker = expense.notes?.includes(cpfMarker);
        const hasLegacyCpf =
          expense.notes?.includes(`payroll-payment:${id}:${month}`) &&
          (expense.notes?.includes("Type: CPF") ||
            expense.notes?.includes("payment-type:cpf") ||
            expense.description?.toLowerCase().includes("cpf"));
        if (hasCpfMarker || hasLegacyCpf) {
          return sum + (Number(expense.amount) || 0);
        }
        return sum;
      }, 0);
    } else {
      const salaryMarker = `payroll-payment:salary:${id}:${month}`;
      const legacyMarker = `payroll-payment:${id}:${month}`;
      return expenses.reduce((sum, expense) => {
        const isSalaryMarker = expense.notes?.includes(salaryMarker);
        const isLegacySalary =
          expense.notes?.includes(legacyMarker) &&
          !expense.notes?.includes("payroll-payment:cpf:") &&
          !expense.notes?.includes("Type: CPF") &&
          !expense.notes?.includes("payment-type:cpf") &&
          !expense.description?.toLowerCase().includes("cpf");
        if (isSalaryMarker || isLegacySalary) {
          return sum + (Number(expense.amount) || 0);
        }
        return sum;
      }, 0);
    }
  };

  const ledgerOptions = useMemo(
    () =>
      accounts
        .filter((account) => account.isActive !== false)
        .slice()
        .sort((a, b) => a.code.localeCompare(b.code)),
    [accounts]
  );

  const isAllEmployees = employeeId === ALL_EMPLOYEES_ID;

  const monthOptions = useMemo(() => {
    const years = new Set<number>([new Date().getFullYear()]);
    for (const record of payrollRecords) {
      const period = recordPayrollMonthYear(record);
      if (period.year > 0) years.add(period.year);
    }
    return [...years]
      .sort((left, right) => left - right)
      .flatMap((year) =>
        Array.from({ length: 12 }, (_, index) => {
          const monthNumber = index + 1;
          return {
            key: `${year}-${String(monthNumber).padStart(2, "0")}`,
            label: formatPayrollMonthLabel(year, monthNumber),
          };
        }),
      );
  }, [payrollRecords]);

  const targetEmployeeIds = useMemo(() => {
    if (employeeId === null || employeeId === undefined) return [];
    return isAllEmployees ? employees.map((e) => e.id) : [employeeId];
  }, [employeeId, employees, isAllEmployees]);

  const computedCpfTotals = useMemo(() => {
    if (!month || targetEmployeeIds.length === 0) {
      return { employeeSum: 0, employerSum: 0, totalSum: 0 };
    }
    return targetEmployeeIds.reduce(
      (acc, id) => {
        const d = cpfDetailsForEmployee(id);
        return {
          employeeSum: acc.employeeSum + d.employeeCpf,
          employerSum: acc.employerSum + d.employerCpf,
          totalSum: acc.totalSum + d.totalCpf,
        };
      },
      { employeeSum: 0, employerSum: 0, totalSum: 0 }
    );
  }, [month, targetEmployeeIds, payrollRecords]);

  const computedTotal = useMemo(() => {
    if (employeeId === null || employeeId === undefined || !month) return 0;
    const ids = targetEmployeeIds;
    return ids.reduce(
      (sum, id) => sum + (paymentType === "cpf" ? cpfForEmployee(id) : netForEmployee(id)),
      0
    );
  }, [employeeId, month, targetEmployeeIds, paymentType, payrollRecords]);

  const totalValue = computedTotal;

  const alreadyPaid = useMemo(() => {
    if (employeeId === null || employeeId === undefined || !month) return 0;
    const ids = targetEmployeeIds;
    return ids.reduce((sum, id) => sum + paidForEmployee(id), 0);
  }, [employeeId, expenses, month, targetEmployeeIds, paymentType]);

  const initialDue = Math.max(0, Math.round((totalValue - alreadyPaid) * 100) / 100);
  const enteredAmount = parseFloat(amount) || 0;
  const remainingDue = Math.max(0, Math.round((initialDue - enteredAmount) * 100) / 100);
  const balanceDue = amountEdited && enteredAmount > 0 ? remainingDue : initialDue;

  const getDefaultLedgerId = (type: "salaries" | "cpf") => {
    if (type === "cpf") {
      const def =
        ledgerOptions.find((a) => a.code === "2050") ||
        ledgerOptions.find((a) => a.code === "6010") ||
        ledgerOptions.find((a) => a.code === "6000");
      return def ? String(def.id) : "";
    } else {
      const def =
        ledgerOptions.find((a) => a.code === "2040") ||
        ledgerOptions.find((a) => a.code === "2000") ||
        ledgerOptions.find((a) => a.code === "6000");
      return def ? String(def.id) : "";
    }
  };

  const handlePaymentTypeChange = (next: "salaries" | "cpf") => {
    if (next === paymentType) return;
    setPaymentType(next);
    setAmountEdited(false);
    const nextLedgerId = getDefaultLedgerId(next);
    if (nextLedgerId) setLedgerId(nextLedgerId);
  };

  useEffect(() => {
    if (!open) return;
    setPaymentType("salaries");
    setEmployeeId(null);
    setMonth("");
    setPaymentDate(today());
    setAmount("");
    setAmountEdited(false);
    setPaymentMethod("bank_transfer");
    setBankAccount("");
    setBankReference("");
    setNotes("");
    setSelectedEmployeeIds([]);
    setPayheadDrafts({});
    const defId = getDefaultLedgerId("salaries");
    setLedgerId(defId);
  }, [open, ledgerOptions]);

  const configByEmployeeId = useMemo(() => {
    const map = new Map<number, SalaryConfigPreview>();
    for (const config of salaryConfigs) {
      map.set(Number(config.employeeId), config);
    }
    return map;
  }, [salaryConfigs]);

  const allEmployeeRows = useMemo(() => {
    return employees.map((employee) => {
      const config = configByEmployeeId.get(Number(employee.id));
      const balance =
        paymentType === "cpf"
          ? Math.max(0, cpfForEmployee(employee.id) - paidForEmployee(employee.id))
          : Math.max(0, netForEmployee(employee.id) - paidForEmployee(employee.id));
      const processed = month
        ? payrollRecords.some((record) => {
            if (Number(record.employeeId) !== Number(employee.id)) return false;
            const period = recordPayrollMonthYear(record);
            const [year, monthNumber] = month.split("-").map(Number);
            return period.year === year && period.month === monthNumber;
          })
        : false;
      return {
        employee,
        config,
        balance,
        processed,
        pending: !processed || balance > 0,
      };
    }).filter((row) => (month ? row.pending : true));
  }, [employees, configByEmployeeId, paymentType, month, payrollRecords, expenses]);

  const totalEmployeesBasicSalary = useMemo(
    () => allEmployeeRows.reduce((sum, row) => sum + (row.config?.baseSalary || 0), 0),
    [allEmployeeRows],
  );

  const buildDraftFromConfig = (config?: SalaryConfigPreview): EmployeePayheadDraft => {
    const allowances = config?.allowances || {};
    const deductions = config?.deductions || {};
    return {
      overtime: allowances.overtime != null ? String(allowances.overtime) : "",
      allowance: allowances.allowance != null ? String(allowances.allowance) : "",
      bonus: allowances.bonus != null ? String(allowances.bonus) : "",
      medical: deductions.medical != null ? String(deductions.medical) : "",
      advance: deductions.advance != null ? String(deductions.advance) : "",
      others: deductions.others != null ? String(deductions.others) : "",
    };
  };

  const toggleEmployeePayheads = (id: number, checked: boolean) => {
    setSelectedEmployeeIds((prev) =>
      checked ? [...prev, id] : prev.filter((item) => item !== id),
    );
    if (checked) {
      setPayheadDrafts((prev) => ({
        ...prev,
        [id]: prev[id] || buildDraftFromConfig(configByEmployeeId.get(id)),
      }));
    }
  };

  const updatePayheadDraft = (id: number, key: keyof EmployeePayheadDraft, value: string) => {
    if (value !== "" && !/^\d*\.?\d*$/.test(value)) return;
    setPayheadDrafts((prev) => ({
      ...prev,
      [id]: {
        ...(prev[id] || buildDraftFromConfig(configByEmployeeId.get(id))),
        [key]: value,
      },
    }));
  };

  const saveEmployeePayheads = async (id: number) => {
    const config = configByEmployeeId.get(id);
    if (!config?.configId) {
      toast({
        title: "Payroll config missing",
        description: "Create payroll for this employee first.",
        variant: "destructive",
      });
      return;
    }
    const draft = payheadDrafts[id] || buildDraftFromConfig(config);
    const nextAllowances = { ...(config.allowances || {}) };
    const nextDeductions = { ...(config.deductions || {}) };
    const setOrClear = (map: Record<string, number>, key: string, raw: string) => {
      if (raw === "") delete map[key];
      else map[key] = Number(raw) || 0;
    };
    setOrClear(nextAllowances, "overtime", draft.overtime);
    setOrClear(nextAllowances, "allowance", draft.allowance);
    setOrClear(nextAllowances, "bonus", draft.bonus);
    setOrClear(nextDeductions, "medical", draft.medical);
    setOrClear(nextDeductions, "advance", draft.advance);
    setOrClear(nextDeductions, "others", draft.others);

    setSavingPayheadsFor(id);
    try {
      await apiRequest("PUT", `/api/employee-payroll/${config.configId}`, {
        allowances: nextAllowances,
        deductions: nextDeductions,
      });
      await queryClient.invalidateQueries({ queryKey: ["/api/payroll/configs"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/employee-payroll"] });
      toast({
        title: "Saved",
        description: `Earnings and deductions saved for ${config.employeeName || "employee"}.`,
      });
    } catch (error) {
      toast({
        title: "Could not save",
        description: error instanceof Error ? error.message : "Failed to save earnings/deductions",
        variant: "destructive",
      });
    } finally {
      setSavingPayheadsFor(null);
    }
  };

  useEffect(() => {
    if (!ledgerId && ledgerOptions.length > 0) {
      const defId = getDefaultLedgerId(paymentType);
      if (defId) setLedgerId(defId);
    }
  }, [ledgerId, ledgerOptions, paymentType]);

  useEffect(() => {
    if (!open || amountEdited) return;
    if (employeeId === null || employeeId === undefined || !month) {
      setAmount("");
      return;
    }
    setAmount(initialDue.toFixed(2));
  }, [open, amountEdited, initialDue, employeeId, month, paymentType]);

  const selectedEmployee = isAllEmployees
    ? employeeOptions[0]
    : employees.find((employee) => Number(employee.id) === Number(employeeId));
  const selectedLedger = ledgerOptions.find((account) => String(account.id) === ledgerId);

  const handleSave = async () => {
    if (employeeId === null || employeeId === undefined || !selectedEmployee) {
      toast({ title: "Employee required", description: "Select an employee.", variant: "destructive" });
      return;
    }
    if (!month) {
      toast({ title: "Month required", description: "Select the payroll month.", variant: "destructive" });
      return;
    }
    const paidAmount = Number(amount);
    if (!paidAmount || paidAmount <= 0) {
      toast({ title: "Amount required", description: "Enter a payment amount greater than zero.", variant: "destructive" });
      return;
    }
    if (!paymentDate) {
      toast({ title: "Payment date required", description: "Select the payment date.", variant: "destructive" });
      return;
    }
    if (!selectedLedger) {
      toast({ title: "Ledger required", description: "Select a ledger from the chart of accounts.", variant: "destructive" });
      return;
    }
    if (paymentMethod === "bank_transfer" && !bankAccount) {
      toast({ title: "Bank account required", description: "Select a bank account for this transfer.", variant: "destructive" });
      return;
    }

    const periodLabel = monthLabel(month);
    const ledgerLabel = `${selectedLedger.code} — ${selectedLedger.name}`;
    const payees = isAllEmployees ? employees : [selectedEmployee];
    const shares = payees.map((employee) => {
      const employeeTotal = paymentType === "cpf" ? cpfForEmployee(employee.id) : netForEmployee(employee.id);
      const employeePaid = paidForEmployee(employee.id);
      return {
        employee,
        total: employeeTotal,
        paid: employeePaid,
        balance: Math.max(0, Math.round((employeeTotal - employeePaid) * 100) / 100),
      };
    });
    const balanceTotal = shares.reduce((sum, share) => sum + share.balance, 0);
    const withBalance = shares.filter((share) => (isAllEmployees ? share.balance > 0 : true));
    let allocated = 0;
    const allocations = withBalance
      .map((share, index) => {
        const isLast = index === withBalance.length - 1;
        const portion =
          isAllEmployees && balanceTotal > 0
            ? isLast
              ? Math.round((paidAmount - allocated) * 100) / 100
              : Math.round(((paidAmount * share.balance) / balanceTotal) * 100) / 100
            : paidAmount;
        allocated += portion;
        return { ...share, portion };
      })
      .filter((share) => share.portion > 0);

    if (allocations.length === 0) {
      toast({
        title: "Nothing to pay",
        description: `This month has no ${paymentType === "cpf" ? "CPF" : "salaries"} balance left for the selected employees.`,
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    const isCpf = paymentType === "cpf";
    const typeLabel = isCpf ? "CPF" : "Salaries";

    try {
      for (const share of allocations) {
        const remainingAfterPayment = Math.max(0, Math.round((share.balance - share.portion) * 100) / 100);
        const noteLines = [
          `Employee: ${share.employee.name || "Employee"}${share.employee.employeeId ? ` (${share.employee.employeeId})` : ""}`,
          `Month: ${periodLabel}`,
          `Payment type: ${typeLabel}`,
          `Total value: ${money(isAllEmployees ? share.total : totalValue)}`,
          `Already paid: ${money(isAllEmployees ? share.paid : alreadyPaid)}`,
          `Balance due: ${money(isAllEmployees ? share.balance : initialDue)}`,
          `Payment amount: ${money(share.portion)}`,
          `Remaining balance: ${money(remainingAfterPayment)}`,
          `Ledger: ${ledgerLabel}`,
          bankAccount ? `Bank account: ${bankAccount}` : "",
          bankReference.trim() ? `Bank reference: ${bankReference.trim()}` : "",
          notes.trim() ? `Notes: ${notes.trim()}` : "",
          isCpf
            ? `payroll-payment:cpf:${share.employee.id}:${month}`
            : `payroll-payment:salary:${share.employee.id}:${month}`,
          `payroll-payment:${share.employee.id}:${month}`,
        ].filter(Boolean);

        const vendorName = isCpf
          ? "Central Provident Fund Board (CPF)"
          : (share.employee.name || "Employee");

        const description = isCpf
          ? `Payroll payment (CPF) — ${share.employee.name || "Employee"} — ${periodLabel}`
          : `Payroll payment (Salaries) — ${share.employee.name || "Employee"} — ${periodLabel}`;

        const res = await fetch("/api/expenses", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            expenseDate: paymentDate,
            vendorName,
            description,
            category: "staff_costs",
            accountId: Number(selectedLedger.id),
            amount: share.portion.toFixed(2),
            gstAmount: "0",
            gstClaimable: false,
            isDeductible: true,
            deductiblePct: 100,
            currency: "SGD",
            paymentMethod,
            notes: noteLines.join("\n"),
            status: "draft",
          }),
        });
        const created = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(created.error || created.message || "Failed to save the payment");
        }

        const confirmRes = await fetch(`/api/expenses/${created.id}/confirm`, {
          method: "POST",
          credentials: "include",
        });
        if (!confirmRes.ok) {
          const confirmBody = await confirmRes.json().catch(() => ({}));
          throw new Error(confirmBody.error || confirmBody.message || "Payment was saved as a draft expense.");
        }
      }

      await queryClient.invalidateQueries({ queryKey: ["expenses"] });
      await queryClient.invalidateQueries({ queryKey: ["journal-entries"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/journal-entries"] });
      await queryClient.invalidateQueries({ queryKey: ["balance-sheet"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/balance-sheet"] });
      await queryClient.invalidateQueries({ queryKey: ["/api/payroll/records"] });
      await queryClient.invalidateQueries({ queryKey: ["payroll-records"] });

      toast({
        title: `${typeLabel} payment recorded`,
        description: isAllEmployees
          ? `${typeLabel} payments for all employees are saved and posted to General Ledger & Balance Sheet.`
          : `${typeLabel} payment is saved and posted to General Ledger & Balance Sheet.`,
      });
      onOpenChange(false);
    } catch (error) {
      toast({
        title: "Could not record payment",
        description: error instanceof Error ? error.message : "Failed to save the payment",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn(modalShellClass, "flex max-h-[min(48rem,calc(100dvh-2rem))] w-[calc(100%-1.5rem)] flex-col sm:max-w-[720px]")}>
        <div className="relative shrink-0 overflow-hidden border-b border-[#EEF2F7] bg-gradient-to-br from-[#F8FBFF] via-white to-[#EEF4FF] px-6 pb-5 pt-6">
          <div
            className="pointer-events-none absolute -right-8 -top-10 h-36 w-44 rounded-full bg-[radial-gradient(circle_at_center,rgba(59,130,246,0.22)_0%,transparent_70%)]"
            aria-hidden
          />
          <DialogHeader className="relative space-y-0 text-left">
            <div className="flex items-start gap-3 pr-10">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#3B82F6] text-white shadow-[0_8px_18px_rgba(59,130,246,0.35)]">
                <Wallet className="h-5 w-5" strokeWidth={2.1} />
              </span>
              <div className="min-w-0 pt-0.5">
                <DialogTitle className="text-[20px] font-bold tracking-tight text-[#0F172A]">
                  Payment Record
                </DialogTitle>
                <DialogDescription className="mt-1 text-[13px] text-[#64748B]">
                  Record salary or CPF payments for your employees
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
        </div>

        <div className="grid shrink-0 grid-cols-2 gap-2 px-6 pt-4">
          <button
            type="button"
            onClick={() => handlePaymentTypeChange("salaries")}
            className={cn(
              "flex items-center justify-center gap-2 rounded-xl border-2 px-3 py-2.5 text-sm font-semibold transition-all",
              paymentType === "salaries"
                ? "border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8] shadow-[0_0_0_3px_rgba(37,99,235,0.18)]"
                : "border-[#E2E8F0] bg-white text-[#64748B] hover:border-[#BFDBFE] hover:bg-[#F8FBFF]",
            )}
          >
            <Banknote className="h-4 w-4" />
            Salaries
          </button>
          <button
            type="button"
            onClick={() => handlePaymentTypeChange("cpf")}
            className={cn(
              "flex items-center justify-center gap-2 rounded-xl border-2 px-3 py-2.5 text-sm font-semibold transition-all",
              paymentType === "cpf"
                ? "border-[#2563EB] bg-[#EFF6FF] text-[#1D4ED8] shadow-[0_0_0_3px_rgba(37,99,235,0.18)]"
                : "border-[#E2E8F0] bg-white text-[#64748B] hover:border-[#BFDBFE] hover:bg-[#F8FBFF]",
            )}
          >
            <Building2 className="h-4 w-4" />
            CPF
          </button>
        </div>

        <div className="min-h-0 min-w-0 flex-1 space-y-4 overflow-x-hidden overflow-y-auto overscroll-contain px-6 py-4 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
          <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className={orgFieldLabelClass}>Employee *</Label>
              <EmployeeCombobox
                employees={employeeOptions}
                value={employeeId}
                onChange={(id) => {
                  setEmployeeId(id);
                  setAmountEdited(false);
                  setSelectedEmployeeIds([]);
                }}
                placeholder="Select employee"
                searchPlaceholder="Search employee..."
              />
            </div>
            <div className="space-y-1.5">
              <Label className={orgFieldLabelClass}>Month *</Label>
              <Select
                value={month || undefined}
                onValueChange={(value) => {
                  setMonth(value);
                  setAmountEdited(false);
                }}
              >
                <SelectTrigger className={cn(orgInputClass, "focus:ring-0")}>
                  <SelectValue placeholder="Select month" />
                </SelectTrigger>
                <SelectContent>
                  {monthOptions.map((item) => (
                    <SelectItem key={item.key} value={item.key}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {isAllEmployees ? (
            <div className="space-y-3 rounded-xl border border-[#BFDBFE] bg-[#F8FBFF] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-[#0F172A]">
                    All Employees ({allEmployeeRows.length})
                  </p>
                  <p className="text-xs text-[#64748B]">
                    {month
                      ? "Employees not fully processed/paid for the selected month"
                      : "Select a month to filter pending employees"}
                  </p>
                </div>
                <div className="rounded-lg border border-[#BFDBFE] bg-white px-3 py-1.5 text-right">
                  <p className="text-[11px] font-medium text-[#64748B]">Total Basic Salary</p>
                  <p className="text-sm font-bold text-[#1D4ED8]">{money(totalEmployeesBasicSalary)}</p>
                </div>
              </div>

              <div className="max-h-64 space-y-2 overflow-y-auto pr-1">
                {allEmployeeRows.length === 0 ? (
                  <p className="py-6 text-center text-sm text-[#94A3B8]">
                    {month ? "No pending employees for this month." : "No employees found."}
                  </p>
                ) : (
                  allEmployeeRows.map((row) => {
                    const id = Number(row.employee.id);
                    const open = selectedEmployeeIds.includes(id);
                    const draft = payheadDrafts[id] || buildDraftFromConfig(row.config);
                    return (
                      <div key={id} className="rounded-xl border border-[#E2E8F0] bg-white">
                        <div className="flex items-start gap-3 px-3 py-2.5">
                          <Checkbox
                            checked={open}
                            onCheckedChange={(checked) => toggleEmployeePayheads(id, Boolean(checked))}
                            className="mt-1"
                          />
                          <button
                            type="button"
                            className="min-w-0 flex-1 text-left"
                            onClick={() => toggleEmployeePayheads(id, !open)}
                          >
                            <div className="flex items-center gap-1.5">
                              {open ? (
                                <ChevronDown className="h-3.5 w-3.5 text-[#2563EB]" />
                              ) : (
                                <ChevronRight className="h-3.5 w-3.5 text-[#94A3B8]" />
                              )}
                              <span className="truncate text-sm font-semibold text-[#0F172A]">
                                {row.employee.name}
                              </span>
                              <span className="truncate text-xs text-[#94A3B8]">
                                ({row.employee.employeeId || id})
                              </span>
                            </div>
                            <div className="mt-0.5 text-xs text-[#64748B]">
                              {row.config?.department || row.employee.department || "—"} ·{" "}
                              {row.config?.designation || row.employee.designation || "—"}
                            </div>
                            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
                              <span>Basic: <strong>{money(row.config?.baseSalary || 0)}</strong></span>
                              <span>
                                {paymentType === "cpf" ? "CPF" : "Net"}:{" "}
                                <strong>{money(paymentType === "cpf" ? cpfForEmployee(id) : netForEmployee(id))}</strong>
                              </span>
                              <span>
                                Balance:{" "}
                                <strong className={row.balance > 0 ? "text-orange-600" : "text-emerald-600"}>
                                  {money(row.balance)}
                                </strong>
                              </span>
                            </div>
                          </button>
                        </div>

                        {open ? (
                          <div className="space-y-3 border-t border-[#EEF2F7] px-3 py-3">
                            <div>
                              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#1D4ED8]">
                                Earnings
                              </p>
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                {(
                                  [
                                    ["overtime", "Overtime"],
                                    ["allowance", "Allowance"],
                                    ["bonus", "Bonus"],
                                  ] as const
                                ).map(([key, label]) => (
                                  <div key={key} className="space-y-1">
                                    <Label className="text-[12px] text-[#64748B]">{label}</Label>
                                    <Input
                                      inputMode="decimal"
                                      placeholder="0.00"
                                      value={draft[key]}
                                      onChange={(e) => updatePayheadDraft(id, key, e.target.value)}
                                      className="h-9 rounded-lg border-[#E2E8F0] text-sm"
                                    />
                                  </div>
                                ))}
                              </div>
                            </div>
                            <div>
                              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#B91C1C]">
                                Deductions
                              </p>
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                {(
                                  [
                                    ["medical", "Medical"],
                                    ["advance", "Advance"],
                                    ["others", "Others"],
                                  ] as const
                                ).map(([key, label]) => (
                                  <div key={key} className="space-y-1">
                                    <Label className="text-[12px] text-[#64748B]">{label}</Label>
                                    <Input
                                      inputMode="decimal"
                                      placeholder="0.00"
                                      value={draft[key]}
                                      onChange={(e) => updatePayheadDraft(id, key, e.target.value)}
                                      className="h-9 rounded-lg border-[#E2E8F0] text-sm"
                                    />
                                  </div>
                                ))}
                              </div>
                            </div>
                            <div className="flex justify-end">
                              <Button
                                type="button"
                                size="sm"
                                disabled={savingPayheadsFor === id}
                                onClick={() => void saveEmployeePayheads(id)}
                                className="h-8 rounded-lg bg-[#2563EB] px-3 text-xs font-semibold text-white hover:bg-[#1D4ED8]"
                              >
                                {savingPayheadsFor === id ? "Saving..." : "Save for this employee"}
                              </Button>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          ) : null}

          <div className="space-y-1.5 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-sm">
            {paymentType === "cpf" ? (
              <>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Employee CPF</span>
                  <span className="font-medium text-slate-800">{money(computedCpfTotals.employeeSum)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Employer CPF</span>
                  <span className="font-medium text-slate-800">{money(computedCpfTotals.employerSum)}</span>
                </div>
                <div className="flex justify-between border-t border-slate-200/80 pt-1 font-semibold text-slate-900">
                  <span>Total CPF</span>
                  <span className="font-semibold text-blue-700">{money(computedCpfTotals.totalSum)}</span>
                </div>
                <div className="flex justify-between pt-0.5">
                  <span className="text-muted-foreground">Already Paid</span>
                  <span className="font-medium text-emerald-600">{money(alreadyPaid)}</span>
                </div>
                <div className="flex justify-between border-t pt-1 font-semibold">
                  <span>
                    Balance Due
                    {amountEdited && enteredAmount > 0 && (
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                        (Remaining)
                      </span>
                    )}
                  </span>
                  <span className={cn(balanceDue > 0 ? "text-orange-600" : "text-emerald-600 font-semibold")}>
                    {money(balanceDue)}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Total Salary</span>
                  <span className="font-medium">{money(totalValue)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Already Paid</span>
                  <span className="font-medium text-emerald-600">{money(alreadyPaid)}</span>
                </div>
                <div className="flex justify-between border-t pt-1 font-semibold">
                  <span>
                    Balance Due
                    {amountEdited && enteredAmount > 0 && (
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                        (Remaining)
                      </span>
                    )}
                  </span>
                  <span className={cn(balanceDue > 0 ? "text-orange-600" : "text-emerald-600 font-semibold")}>
                    {money(balanceDue)}
                  </span>
                </div>
              </>
            )}
          </div>

          <div className="grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label className={orgFieldLabelClass}>Payment Date</Label>
              <Input
                type="date"
                value={paymentDate}
                onChange={(event) => setPaymentDate(event.target.value)}
                className={orgInputClass}
              />
            </div>
            <div className="space-y-1.5">
              <Label className={orgFieldLabelClass}>
                Amount <span className="text-[#EF4444]">*</span>
              </Label>
              <Input
                inputMode="decimal"
                placeholder="0.00"
                value={amount}
                onChange={(event) => {
                  setAmountEdited(true);
                  setAmount(event.target.value.replace(/[^0-9.]/g, ""));
                }}
                className={orgInputClass}
              />
            </div>
          </div>

          <BankAccountField
            paymentMethod={paymentMethod}
            onPaymentMethodChange={setPaymentMethod}
            selectedBankAccount={bankAccount}
            onBankAccountChange={setBankAccount}
            paymentMethods={PAYMENT_METHODS}
          />

          <div className="space-y-1.5">
            <Label className={orgFieldLabelClass}>Bank Reference / UTR</Label>
            <Input
              placeholder="Transaction reference number"
              value={bankReference}
              onChange={(event) => setBankReference(event.target.value)}
              className={orgInputClass}
            />
          </div>

          <div className="space-y-1.5">
            <Label className={orgFieldLabelClass}>Ledger *</Label>
            <Select value={ledgerId} onValueChange={setLedgerId}>
              <SelectTrigger className={cn(orgInputClass, "focus:ring-0")}>
                <SelectValue placeholder="Select ledger" />
              </SelectTrigger>
              <SelectContent className="max-h-64 [&_[data-radix-select-viewport]]:[-ms-overflow-style:none] [&_[data-radix-select-viewport]]:[scrollbar-width:none] [&_[data-radix-select-viewport]::-webkit-scrollbar]:hidden">
                {ledgerOptions.map((account) => (
                  <SelectItem key={account.id} value={String(account.id)}>
                    {account.code} — {account.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className={orgFieldLabelClass}>Notes</Label>
            <Textarea
              placeholder="Optional notes..."
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              className="min-h-[72px] resize-y rounded-xl border-[#E2E8F0] px-3 py-2.5 text-[14px] placeholder:text-[#94A3B8] focus-visible:ring-[#3B82F6]/25"
            />
          </div>
        </div>
        <DialogFooter className="relative z-10 shrink-0 gap-2 border-t border-[#EEF2F7] bg-[#FAFBFC] px-6 py-4 sm:justify-end sm:space-x-0 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-10 min-w-0 rounded-xl border-2 border-[#CBD5E1] bg-white px-5 text-[17px] font-semibold text-[#334155] shadow-sm hover:border-[#94A3B8] hover:bg-[#F8FAFC]"
            onClick={() => onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="h-10 min-w-0 whitespace-normal rounded-xl border-0 px-5 text-[14px] font-semibold text-white shadow-[0_6px_16px_rgba(30,58,138,0.28)] hover:opacity-95 disabled:opacity-50"
            style={{
              backgroundImage: "linear-gradient(to right, #1E3A8A, #2B7BE8)",
              backgroundColor: "#2B7BE8",
            }}
            onClick={() => void handleSave()}
            disabled={saving}
          >
            {saving ? "Saving..." : `Record ${paymentType === "cpf" ? "CPF" : "Salary"} Payment`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
