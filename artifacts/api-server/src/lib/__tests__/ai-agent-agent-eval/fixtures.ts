/**
 * Eval fixtures for Veda autonomous agent scenarios.
 * Used by unit checks and manual voice checklists.
 */
export type EvalFixture = {
  id: string;
  utterance: string;
  expect: {
    intentHint?: string;
    skillHint?: string;
    needsClarification?: boolean;
    mustNotInheritNames?: string[];
    permissionDenyTool?: string;
  };
  notes?: string;
};

export const EVAL_FIXTURES: EvalFixture[] = [
  {
    id: "ambiguous-create-asset",
    utterance: "create asset",
    expect: { needsClarification: true, intentHint: "navigate" },
    notes: "Bare create asset should ask for asset name",
  },
  {
    id: "multi-part-asset-list",
    utterance: "what assets do we have and open the assets page",
    expect: { intentHint: "data_query" },
    notes: "Leading data question wins over navigate phrase",
  },
  {
    id: "follow-up-that-one",
    utterance: "open that one",
    expect: { intentHint: "navigate", needsClarification: false },
    notes: "Needs prior context from memory/history",
  },
  {
    id: "interrupt-stop",
    utterance: "stop",
    expect: { intentHint: "unclear" },
    notes: "Barge-in stop is handled client-side; server treats as unclear",
  },
  {
    id: "permission-deny-admin",
    utterance: "open user management",
    expect: { intentHint: "navigate", permissionDenyTool: "navigateTo" },
    notes: "Non-admin without user_management module should be denied",
  },
  {
    id: "asset-list-no-madhavi",
    utterance: "what assets do we have",
    expect: {
      intentHint: "data_query",
      skillHint: "erp",
      mustNotInheritNames: ["Madhavi", "madhavi"],
    },
  },
  {
    id: "create-invoice",
    utterance: "create an invoice for Acme",
    expect: { intentHint: "navigate", skillHint: "ui_dom" },
  },
  {
    id: "ui-dashboard-refused",
    utterance: "create a modern inventory dashboard",
    expect: { intentHint: "ui_design" },
    notes: "Detected as ui_design but normal chat path refuses generation (ERP-only assistant)",
  },
  {
    id: "create-product-form",
    utterance: "create a new product",
    expect: { intentHint: "navigate" },
    notes: "Should open existing stock/new form and collect fields conversationally",
  },
];

export const MANUAL_VOICE_CHECKLIST = [
  "1. Open an existing module by voice (e.g. open inventory / open invoices)",
  "2. Open an existing form (create a new product / create invoice)",
  "3. Create a record through conversational field collection (one question at a time)",
  "4. Change an already entered value (change the quantity to 50)",
  "5. Correct a validation error and continue",
  "6. Save and verify the record (Shall I save? → yes)",
  "7. Search and open an existing record",
  "8. Edit and save an existing record",
  "9. Cancel an incomplete operation",
  "10. Navigate between modules without leaking prior form values",
  "11. Resume after barge-in interruption with form context retained",
  "12. Confirm user A form data never appears for user B",
  "Say: create a modern inventory dashboard — expect refusal to generate UI, offer ERP actions instead",
];
