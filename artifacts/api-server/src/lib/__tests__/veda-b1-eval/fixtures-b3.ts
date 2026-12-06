/** B3 read-only fixtures (fuzzy, focus, counts spoken, metrics, customer AR, timesheets). */

export type B3Expect = {
  action: "search" | "focus" | "count" | "metric" | "customer_ar" | "timesheets";
  entity?: string;
};

export type B3Fixture = { id: string; utterance: string; expect: B3Expect };

export const B3_FIXTURES: B3Fixture[] = [
  { id: "fuzzy-emp", utterance: "Find employee Madhvi", expect: { action: "search", entity: "employees" } },
  { id: "fuzzy-cust", utterance: "Search customer acme", expect: { action: "search", entity: "customers" } },
  { id: "focus-details", utterance: "her details", expect: { action: "focus" } },
  { id: "focus-open-it", utterance: "open it", expect: { action: "focus" } },
  { id: "focus-first", utterance: "the first one", expect: { action: "focus" } },
  { id: "count-scoped", utterance: "How many employees do we have?", expect: { action: "count", entity: "employees" } },
  { id: "metric-income", utterance: "What is total income this month?", expect: { action: "metric" } },
  { id: "metric-expense", utterance: "Total expenses this month", expect: { action: "metric" } },
  { id: "metric-profit", utterance: "What is our net profit this month?", expect: { action: "metric" } },
  { id: "metric-ar", utterance: "What are outstanding receivables?", expect: { action: "metric" } },
  { id: "cust-ar", utterance: "What does Acme owe?", expect: { action: "customer_ar" } },
  { id: "timesheets-block", utterance: "How many timesheets?", expect: { action: "timesheets" } },
];
