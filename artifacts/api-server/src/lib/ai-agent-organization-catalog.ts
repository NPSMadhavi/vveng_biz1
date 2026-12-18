/** Veda tool schemas for Projects > Organizations & Sites (data only; run by veda-organization-tools.ts). */

export const ORGANIZATION_TOOLS = [
  {
    type: "function",
    function: {
      name: "openOrganization",
      description: "Open an EXISTING organization on Projects > Organizations & Sites by its name (\"open Prem organization\", \"show the Acme organization\"): finds it and selects it on the page, showing its sites. Use this for open/show/go to an organization, never openForm (that makes a NEW one). If none matches, it says so: then tell the user and ask whether to create one.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "The organization's name as the user said it, e.g. \"Prem\"." },
          id: { type: "number", description: "Optional: the id from findOrganizations." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "findOrganizations",
      description: "READ-ONLY: Find organizations in Projects by exact numeric ID or by name, code or contact. Convert spoken IDs to numbers. Returns id, name, code, linked customer, contacts, notes and site count.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "integer", minimum: 1, description: "Exact organization ID when the user specifies an ID." },
          query: { type: "string", description: "Part of the organization's name, code or contact. Omit when using id." },
        },
      },
    },
  },
  {
    type: "function",
    function: {
      name: "listOrganizationSites",
      description: "READ-ONLY: List the sites of one organization (id, name, address, contacts, level count).",
      parameters: {
        type: "object",
        properties: { organizationId: { type: "integer" } },
        required: ["organizationId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "listSiteLevels",
      description: "READ-ONLY: List the levels (floors or zones) of one site.",
      parameters: {
        type: "object",
        properties: { siteId: { type: "integer" } },
        required: ["siteId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "updateOrganization",
      description: "Change an organization's details (rename it, or change code, contact name, email, phone or notes). Pass only the fields to change; everything else is kept. Needs the organization id from findOrganizations.",
      parameters: {
        type: "object",
        properties: {
          id: { type: "integer", description: "Organization id from findOrganizations." },
          name: { type: "string", description: "New name." },
          code: { type: "string" },
          contactName: { type: "string" },
          contactEmail: { type: "string" },
          contactPhone: { type: "string" },
          notes: { type: "string" },
        },
        required: ["id"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "updateSite",
      description: "Change a site's details (rename it, or change address, contact name or phone). Pass only the fields to change. Needs the site id from listOrganizationSites.",
      parameters: {
        type: "object",
        properties: {
          siteId: { type: "integer" },
          name: { type: "string" },
          address: { type: "string" },
          contactName: { type: "string" },
          contactPhone: { type: "string" },
        },
        required: ["siteId"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "updateSiteLevel",
      description: "Rename a site level. Needs the level id from listSiteLevels.",
      parameters: {
        type: "object",
        properties: {
          levelId: { type: "integer" },
          name: { type: "string" },
        },
        required: ["levelId", "name"],
      },
    },
  },
] as const;

export const ORGANIZATION_TOOL_NAMES: ReadonlySet<string> = new Set(ORGANIZATION_TOOLS.map((t) => t.function.name));

export function isOrganizationTool(name: string): boolean {
  return ORGANIZATION_TOOL_NAMES.has(name);
}
