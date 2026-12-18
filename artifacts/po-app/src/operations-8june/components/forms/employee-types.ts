function legacyPass(value?: string | null) {
  const key = value?.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return key === "work_permit" || key === "s_pass" || key === "employment_pass" ? key : null;
}

/** Older employee records sometimes stored a pass label in employmentType. */
export function employeeTypeDefaults(employee?: { employmentType?: string | null; visaType?: string | null }) {
  const employment = employee?.employmentType;
  const visa = employee?.visaType;
  const misplaced = legacyPass(employment);
  return {
    employmentType: misplaced ? null : employment || null,
    visaType: legacyPass(visa) ?? (visa || misplaced),
  };
}
