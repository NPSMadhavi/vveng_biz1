/**
 * A short, specific line for one step in the chat's "Completed N steps" list, from the tool and
 * its arguments: 'Clicking "Import"', "Loading sample CSV", "Filling 6 form fields". "" when the
 * tool name alone says enough (the panel then uses its own wording).
 */

const clip = (v: unknown, n = 40) => {
  const s = String(v ?? "").replace(/\s+/g, " ").trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

const FORMAT_NAMES: Record<string, string> = { excel: "Excel", csv: "CSV", pdf: "PDF" };
const DOC_NAMES: Record<string, string> = {
  inv: "invoice", qt: "quotation", po: "purchase order", do: "delivery order", cn: "credit note", dn: "debit note",
};

function parseArgs(raw: unknown): Record<string, any> {
  if (raw && typeof raw === "object") return raw as Record<string, any>;
  try { return JSON.parse(String(raw || "{}")) || {}; } catch { return {}; }
}

export function stepLabelFor(name: string, rawArgs: unknown): string {
  const args = parseArgs(rawArgs);
  switch (name) {
    case "clickUiControl":
    case "clickControl": {
      const label = clip(args.label || args.name);
      return label ? `Clicking "${label}"` : "";
    }
    case "pageAction": {
      const action = String(args.action || "").toLowerCase();
      const label = clip(args.label);
      const format = FORMAT_NAMES[String(args.format || "").toLowerCase()];
      if (action === "confirm_import") return "Importing staged rows";
      if (action === "import") {
        if (String(args.source || "").toLowerCase() === "sample") return "Loading sample CSV";
        return label ? `Opening "${label}"` : "Opening Import";
      }
      if (action === "export") return format ? `Exporting to ${format}` : label ? `Exporting ("${label}")` : "Exporting";
      if (action === "print") return "Printing the page";
      return "";
    }
    case "fillCurrentForm": {
      const fields = args.fields;
      const n = Array.isArray(fields) ? fields.length
        : fields && typeof fields === "object" ? Object.keys(fields).length
          : typeof fields === "string" ? Object.keys(parseArgs(fields)).length : 0;
      return n > 0 ? `Filling ${n} form field${n === 1 ? "" : "s"}` : "Filling form fields";
    }
    case "getScreenState":
      return "Reading the screen";
    case "navigateTo": {
      const path = String(args.path || "").split("?")[0];
      const page = path.split("/").filter(Boolean).filter((p) => !/^\d+$/.test(p) && p !== "new" && p !== "edit").pop();
      return page ? `Opening ${page.replace(/-/g, " ")}` : "";
    }
    case "openForm": {
      const entity = clip(args.entity, 30);
      return entity ? `Opening new ${entity.replace(/[_-]+/g, " ")} form` : "";
    }
    case "submitCurrentForm":
      return "Saving the form";
    case "sendDocumentEmail": {
      const doc = clip(args.docNumber, 20) || DOC_NAMES[String(args.docType || "")] || "document";
      return `Emailing ${doc}`;
    }
    case "openOrganization": {
      const org = clip(args.name, 30);
      return org ? `Opening ${org}` : "";
    }
    default:
      return "";
  }
}
