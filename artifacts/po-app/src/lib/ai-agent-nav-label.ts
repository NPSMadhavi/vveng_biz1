/**
 * The navigation chip reads "Opened <label>". When the page has no known name, the label is the
 * model's own step summary ("Opening payroll configuration form"), which gave "Opened Opening
 * payroll configuration form". The summary's verb is dropped and the rest starts with a capital.
 */
export function navChipLabel(reason: string): string {
  const rest = String(reason || "")
    .replace(/^\s*(?:(?:i(?:'m| am)\s+)?(?:now\s+)?(?:opening|opened|open|going to|navigating to|navigated to|taking you to|switching to|showing|loading)\s+)+(?:the\s+|up\s+the\s+)?/i, "")
    .replace(/[.!…]+\s*$/, "")
    .trim();
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : "";
}
