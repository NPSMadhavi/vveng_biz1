/**
 * Centralized Singapore CPF calculation engine.
 * Single source of truth for age bands, effective-date rates, ceilings and rounding.
 */

export type CpfCitizenship = "citizen" | "pr" | "foreigner";
export type CpfPrYear = 1 | 2 | 3;

export type CpfAgeGroupKey =
  | "55_and_below"
  | "above_55_to_60"
  | "above_60_to_65"
  | "above_65_to_70"
  | "above_70";

export interface CpfAgeGroupRate {
  ageGroupKey: CpfAgeGroupKey | string;
  ageGroupLabel: string;
  ageMin: number;
  ageMax: number | null;
  employerPercent: number;
  employeePercent: number;
  sortOrder?: number;
}

export interface CpfRateTable {
  ordinaryWageCeiling: number;
  additionalWageCeiling: number;
  monthlyWageThreshold: number;
  ageGroups: CpfAgeGroupRate[];
  /** Graduated PR rates when not using a dedicated PR configuration */
  prYear1?: { employerPercent: number; employeePercent: number };
  prYear2?: { employerPercent: number; employeePercent: number };
}

export const DEFAULT_FULL_RATES_2026: CpfAgeGroupRate[] = [
  { ageGroupKey: "55_and_below", ageGroupLabel: "55 and Below", ageMin: 0, ageMax: 55, employerPercent: 17, employeePercent: 20, sortOrder: 1 },
  { ageGroupKey: "above_55_to_60", ageGroupLabel: "Above 55 to 60", ageMin: 56, ageMax: 60, employerPercent: 16, employeePercent: 18, sortOrder: 2 },
  { ageGroupKey: "above_60_to_65", ageGroupLabel: "Above 60 to 65", ageMin: 61, ageMax: 65, employerPercent: 12.5, employeePercent: 12.5, sortOrder: 3 },
  { ageGroupKey: "above_65_to_70", ageGroupLabel: "Above 65 to 70", ageMin: 66, ageMax: 70, employerPercent: 9, employeePercent: 7.5, sortOrder: 4 },
  { ageGroupKey: "above_70", ageGroupLabel: "Above 70", ageMin: 71, ageMax: null, employerPercent: 7.5, employeePercent: 5, sortOrder: 5 },
];

/** 2027 incremental rate changes (other bands unchanged from 2026). */
export const DEFAULT_FULL_RATES_2027: CpfAgeGroupRate[] = DEFAULT_FULL_RATES_2026.map((row) => {
  if (row.ageGroupKey === "above_55_to_60") {
    return { ...row, employerPercent: 16.5, employeePercent: 19 };
  }
  if (row.ageGroupKey === "above_60_to_65") {
    return { ...row, employerPercent: 13, employeePercent: 13 };
  }
  return { ...row };
});

export const DEFAULT_PR_YEAR1 = { employerPercent: 4, employeePercent: 5 };
export const DEFAULT_PR_YEAR2 = { employerPercent: 9, employeePercent: 15 };

export const BUILTIN_RATE_TABLE_2026: CpfRateTable = {
  ordinaryWageCeiling: 8000,
  additionalWageCeiling: 102000,
  monthlyWageThreshold: 50,
  ageGroups: DEFAULT_FULL_RATES_2026,
  prYear1: DEFAULT_PR_YEAR1,
  prYear2: DEFAULT_PR_YEAR2,
};

export const BUILTIN_RATE_TABLE_2027: CpfRateTable = {
  ...BUILTIN_RATE_TABLE_2026,
  ageGroups: DEFAULT_FULL_RATES_2027,
};

/**
 * CPF age for contribution rates:
 * rates change from the first day of the month after the employee turns 55 / 60 / 65 / 70.
 * Equivalent: chronological age as of the last day of the month before the payroll month.
 */
export function getCpfAgeForPayrollMonth(
  dateOfBirth: string | Date | null | undefined,
  payrollYear: number,
  payrollMonth: number,
): number {
  if (!dateOfBirth) return 30;
  const birth = dateOfBirth instanceof Date ? dateOfBirth : new Date(dateOfBirth);
  if (Number.isNaN(birth.getTime())) return 30;
  // Last day of month preceding payroll month
  const ref = new Date(payrollYear, payrollMonth - 1, 0);
  let age = ref.getFullYear() - birth.getFullYear();
  const m = ref.getMonth() - birth.getMonth();
  if (m < 0 || (m === 0 && ref.getDate() < birth.getDate())) age -= 1;
  return Math.max(0, age);
}

export function resolveAgeGroup(age: number, ageGroups: CpfAgeGroupRate[]): CpfAgeGroupRate {
  const sorted = [...ageGroups].sort((a, b) => (a.sortOrder ?? a.ageMin) - (b.sortOrder ?? b.ageMin));
  for (const g of sorted) {
    const max = g.ageMax == null ? Infinity : g.ageMax;
    if (age >= g.ageMin && age <= max) return g;
  }
  // Fallback by traditional bands
  if (age <= 55) {
    return sorted.find((g) => g.ageGroupKey === "55_and_below") ?? sorted[0];
  }
  if (age <= 60) {
    return sorted.find((g) => g.ageGroupKey === "above_55_to_60") ?? sorted[sorted.length - 1];
  }
  if (age <= 65) {
    return sorted.find((g) => g.ageGroupKey === "above_60_to_65") ?? sorted[sorted.length - 1];
  }
  if (age <= 70) {
    return sorted.find((g) => g.ageGroupKey === "above_65_to_70") ?? sorted[sorted.length - 1];
  }
  return sorted.find((g) => g.ageGroupKey === "above_70") ?? sorted[sorted.length - 1];
}

/** Official CPF rounding: Total nearest dollar (≥0.50 up); Employee floor; Employer = Total − Employee. */
export function applyCpfRounding(rawEmployer: number, rawEmployee: number): {
  employerCpf: number;
  employeeCpf: number;
  totalCpf: number;
} {
  const rawTotal = rawEmployer + rawEmployee;
  const totalCpf = Math.round(rawTotal);
  const employeeCpf = Math.floor(rawEmployee);
  const employerCpf = totalCpf - employeeCpf;
  return { employerCpf, employeeCpf, totalCpf };
}

export interface CalculateCpfInput {
  dateOfBirth?: string | Date | null;
  payrollYear: number;
  payrollMonth: number;
  ordinaryWages: number;
  additionalWages?: number;
  citizenshipStatus: CpfCitizenship;
  sprYear?: CpfPrYear | null;
  rateTable: CpfRateTable;
  /** Optional metadata echoed in result */
  configurationId?: number | null;
  configurationName?: string | null;
  configurationVersion?: number | null;
  effectiveFrom?: string | null;
  effectiveTo?: string | null;
}

export interface CalculateCpfResult {
  cpfAge: number;
  ageGroupKey: string;
  ageGroupLabel: string;
  employerPercent: number;
  employeePercent: number;
  totalPercent: number;
  ordinaryWages: number;
  additionalWages: number;
  applicableOrdinaryWages: number;
  applicableAdditionalWages: number;
  ordinaryWageCeiling: number;
  additionalWageCeiling: number;
  rawEmployerCpf: number;
  rawEmployeeCpf: number;
  employerCpf: number;
  employeeCpf: number;
  totalCpf: number;
  citizenshipStatus: CpfCitizenship;
  sprYear: CpfPrYear | null;
  configurationId: number | null;
  configurationName: string | null;
  configurationVersion: number | null;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  breakdown: string[];
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function calculateCPF(input: CalculateCpfInput): CalculateCpfResult {
  const ordinaryWages = Math.max(0, Number(input.ordinaryWages) || 0);
  const additionalWages = Math.max(0, Number(input.additionalWages) || 0);
  const table = input.rateTable;
  const owCeiling = Number(table.ordinaryWageCeiling) || 8000;
  const awCeiling = Number(table.additionalWageCeiling) || 102000;
  const threshold = Number(table.monthlyWageThreshold) || 0;

  const cpfAge = getCpfAgeForPayrollMonth(input.dateOfBirth, input.payrollYear, input.payrollMonth);
  const citizenship = input.citizenshipStatus;
  const sprYear = citizenship === "pr" ? (input.sprYear ?? 3) : null;

  const breakdown: string[] = [];
  breakdown.push(`Payroll period: ${input.payrollYear}-${String(input.payrollMonth).padStart(2, "0")}`);
  breakdown.push(`CPF contribution age: ${cpfAge}`);

  if (citizenship === "foreigner") {
    breakdown.push("Foreigner — CPF not applicable");
    return {
      cpfAge,
      ageGroupKey: "n/a",
      ageGroupLabel: "N/A (Foreigner)",
      employerPercent: 0,
      employeePercent: 0,
      totalPercent: 0,
      ordinaryWages: round2(ordinaryWages),
      additionalWages: round2(additionalWages),
      applicableOrdinaryWages: 0,
      applicableAdditionalWages: 0,
      ordinaryWageCeiling: owCeiling,
      additionalWageCeiling: awCeiling,
      rawEmployerCpf: 0,
      rawEmployeeCpf: 0,
      employerCpf: 0,
      employeeCpf: 0,
      totalCpf: 0,
      citizenshipStatus: citizenship,
      sprYear: null,
      configurationId: input.configurationId ?? null,
      configurationName: input.configurationName ?? null,
      configurationVersion: input.configurationVersion ?? null,
      effectiveFrom: input.effectiveFrom ?? null,
      effectiveTo: input.effectiveTo ?? null,
      breakdown,
    };
  }

  let employerPercent: number;
  let employeePercent: number;
  let ageGroup: CpfAgeGroupRate;

  if (citizenship === "pr" && sprYear === 1) {
    employerPercent = table.prYear1?.employerPercent ?? DEFAULT_PR_YEAR1.employerPercent;
    employeePercent = table.prYear1?.employeePercent ?? DEFAULT_PR_YEAR1.employeePercent;
    ageGroup = {
      ageGroupKey: "pr_year_1",
      ageGroupLabel: "PR 1st Year",
      ageMin: 0,
      ageMax: null,
      employerPercent,
      employeePercent,
    };
    breakdown.push("Citizenship: Permanent Resident (1st year graduated rates)");
  } else if (citizenship === "pr" && sprYear === 2) {
    employerPercent = table.prYear2?.employerPercent ?? DEFAULT_PR_YEAR2.employerPercent;
    employeePercent = table.prYear2?.employeePercent ?? DEFAULT_PR_YEAR2.employeePercent;
    ageGroup = {
      ageGroupKey: "pr_year_2",
      ageGroupLabel: "PR 2nd Year",
      ageMin: 0,
      ageMax: null,
      employerPercent,
      employeePercent,
    };
    breakdown.push("Citizenship: Permanent Resident (2nd year graduated rates)");
  } else {
    ageGroup = resolveAgeGroup(cpfAge, table.ageGroups);
    employerPercent = Number(ageGroup.employerPercent);
    employeePercent = Number(ageGroup.employeePercent);
    breakdown.push(
      citizenship === "pr"
        ? "Citizenship: Permanent Resident (3rd year onwards — full rates)"
        : "Citizenship: Singapore Citizen",
    );
    breakdown.push(`Age group: ${ageGroup.ageGroupLabel}`);
  }

  const applicableOrdinaryWages =
    ordinaryWages < threshold ? 0 : round2(Math.min(ordinaryWages, owCeiling));
  const applicableAdditionalWages = round2(Math.min(additionalWages, awCeiling));
  const cpfWageBase = round2(applicableOrdinaryWages + applicableAdditionalWages);

  breakdown.push(`OW (capped at S$${owCeiling}): S$${applicableOrdinaryWages.toFixed(2)}`);
  if (additionalWages > 0) {
    breakdown.push(`AW (capped at S$${awCeiling}): S$${applicableAdditionalWages.toFixed(2)}`);
  }
  breakdown.push(`Employer ${employerPercent}% / Employee ${employeePercent}%`);

  const rawEmployerCpf = round2(cpfWageBase * (employerPercent / 100));
  const rawEmployeeCpf = round2(cpfWageBase * (employeePercent / 100));
  const rounded = applyCpfRounding(rawEmployerCpf, rawEmployeeCpf);

  breakdown.push(
    `Raw: Employer S$${rawEmployerCpf.toFixed(2)}, Employee S$${rawEmployeeCpf.toFixed(2)}`,
  );
  breakdown.push(
    `Rounded: Employer S$${rounded.employerCpf.toFixed(2)}, Employee S$${rounded.employeeCpf.toFixed(2)}, Total S$${rounded.totalCpf.toFixed(2)}`,
  );

  return {
    cpfAge,
    ageGroupKey: ageGroup.ageGroupKey,
    ageGroupLabel: ageGroup.ageGroupLabel,
    employerPercent,
    employeePercent,
    totalPercent: round2(employerPercent + employeePercent),
    ordinaryWages: round2(ordinaryWages),
    additionalWages: round2(additionalWages),
    applicableOrdinaryWages,
    applicableAdditionalWages,
    ordinaryWageCeiling: owCeiling,
    additionalWageCeiling: awCeiling,
    rawEmployerCpf,
    rawEmployeeCpf,
    employerCpf: rounded.employerCpf,
    employeeCpf: rounded.employeeCpf,
    totalCpf: rounded.totalCpf,
    citizenshipStatus: citizenship,
    sprYear,
    configurationId: input.configurationId ?? null,
    configurationName: input.configurationName ?? null,
    configurationVersion: input.configurationVersion ?? null,
    effectiveFrom: input.effectiveFrom ?? null,
    effectiveTo: input.effectiveTo ?? null,
    breakdown,
  };
}

/** Pick built-in fallback table by payroll date when DB has no active config. */
export function getBuiltinRateTableForDate(payrollYear: number, payrollMonth: number): CpfRateTable {
  const ym = payrollYear * 100 + payrollMonth;
  if (ym >= 202701) return BUILTIN_RATE_TABLE_2027;
  return BUILTIN_RATE_TABLE_2026;
}

export function datesOverlap(
  fromA: string,
  toA: string | null | undefined,
  fromB: string,
  toB: string | null | undefined,
): boolean {
  const aStart = fromA.slice(0, 10);
  const aEnd = (toA || "9999-12-31").slice(0, 10);
  const bStart = fromB.slice(0, 10);
  const bEnd = (toB || "9999-12-31").slice(0, 10);
  return aStart <= bEnd && bStart <= aEnd;
}
