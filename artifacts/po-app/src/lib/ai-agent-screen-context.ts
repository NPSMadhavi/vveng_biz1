import { labelFromPath, moduleForPath } from "./ai-agent-page-catalog";
import { scanVisibleFormFields } from "@/hooks/useAiAgentFormFill";

export interface ScreenDashboardCard {
  label: string;
  value: string;
  subtitle?: string;
}

export interface ScreenTableSummary {
  caption?: string;
  headers: string[];
  rows: Array<{ id?: string | number; cells: string[]; selected?: boolean }>;
  totalVisibleRows: number;
}

export interface ScreenControlSummary {
  label: string;
  kind: string;
  enabled: boolean;
  action?: string;
}

export interface RichScreenContext {
  route: string;
  pageTitle: string;
  activeModule: string | null;
  companyName?: string;
  financialYear?: string;
  entity?: string;
  selectedRecord?: { entity?: string; id?: string | number; label?: string; summary?: Record<string, string> } | null;
  selectedTab?: string | null;
  tabs?: Array<{ label: string; active: boolean }>;
  activeFilters?: Record<string, string>;
  activeFilter?: string;
  dashboardCards?: ScreenDashboardCard[];
  tables?: ScreenTableSummary[];
  visibleRows?: string[];
  dialogs?: Array<{ title: string; open: boolean }>;
  dropdownOptions?: Record<string, string[]>;
  controls?: ScreenControlSummary[];
}

const SECRET_RE = /(?:password|secret|token|api[-_]?key|authorization|bearer\s+[a-z0-9._-]+|sk-[a-z0-9]{10,})/i;

function sanitizeText(raw: unknown, max = 140): string {
  const s = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!s || SECRET_RE.test(s)) return "";
  return s.slice(0, max);
}

function isElementVisible(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement) || !el.isConnected) return false;
  if (el.closest('[data-veda-panel="true"], [aria-hidden="true"], [data-state="closed"]')) return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

/**
 * Collects rich structured context of the currently displayed BizOne screen.
 * Strictly skips password inputs, hidden secrets, and the assistant panel itself.
 */
export function collectRichScreenContext(currentPath?: string): RichScreenContext {
  if (typeof document === "undefined" || typeof window === "undefined") {
    return { route: currentPath || "/", pageTitle: "", activeModule: null };
  }

  const route = currentPath || `${window.location.pathname}${window.location.search}`;
  const pathname = route.split("?")[0] || "/";
  const main = document.querySelector("main") || document.body;
  const h1 = main.querySelector("h1, h2, [data-page-title]");
  const headingText = sanitizeText(h1?.textContent, 80);
  const pageTitle = headingText || sanitizeText(document.title, 80) || labelFromPath(pathname);
  const activeModule = moduleForPath(pathname);

  // Header metadata: company and FY badges if visible
  const companyEl = document.querySelector("header [data-company-name], aside [data-company-name], header button[aria-label*='Company' i]");
  const companyName = sanitizeText(companyEl?.textContent, 80) || undefined;
  const fyEl = document.querySelector("[data-fy-active], header [aria-label*='Financial Year' i]");
  const financialYear = sanitizeText(fyEl?.textContent, 40) || undefined;

  // Tabs
  const tabEls = Array.from(main.querySelectorAll('[role="tab"]')).filter(isElementVisible);
  const tabs = tabEls.slice(0, 12).map((el) => ({
    label: sanitizeText(el.textContent, 50),
    active: el.getAttribute("aria-selected") === "true" || el.getAttribute("data-state") === "active",
  })).filter((t) => Boolean(t.label));
  const selectedTab = tabs.find((t) => t.active)?.label || null;

  // Active filters from URL search params & visible filter/search inputs
  const activeFilters: Record<string, string> = {};
  const qs = new URLSearchParams(route.includes("?") ? route.split("?")[1] : window.location.search);
  qs.forEach((v, k) => {
    const cleanV = sanitizeText(v, 60);
    if (cleanV && k !== "vedaNew") activeFilters[k] = cleanV;
  });
  const searchInput = main.querySelector<HTMLInputElement>(
    'input[type="search"], input[placeholder*="search" i], input[placeholder*="filter" i]',
  );
  const searchVal = searchInput && !SECRET_RE.test(searchInput.name || "") ? sanitizeText(searchInput.value, 60) : "";
  if (searchVal) activeFilters.search = searchVal;

  // Open dialogs
  const dialogEls = Array.from(
    document.querySelectorAll('[role="dialog"], [role="alertdialog"]'),
  ).filter(isElementVisible);
  const dialogs = dialogEls.slice(0, 4).map((d) => {
    const titleEl = d.querySelector('h1, h2, h3, [role="heading"]');
    return { title: sanitizeText(titleEl?.textContent || d.getAttribute("aria-label") || "Dialog", 80), open: true };
  });

  // Dashboard / KPI summary cards
  const dashboardCards: ScreenDashboardCard[] = [];
  const cardEls = Array.from(main.querySelectorAll("[data-testid*='card' i], .rounded-xl.border, .rounded-lg.border.bg-card")).filter(isElementVisible);
  for (const card of cardEls.slice(0, 12)) {
    if (card.querySelector("table, form")) continue;
    const raw = (card.innerText || "").split(/\n+/).map((x) => sanitizeText(x, 60)).filter(Boolean);
    if (raw.length >= 2 && raw.length <= 5) {
      dashboardCards.push({
        label: raw[0],
        value: raw[1],
        ...(raw[2] ? { subtitle: raw[2] } : {}),
      });
    }
  }

  // Tables (headers + rows + selected row detection)
  const tables: ScreenTableSummary[] = [];
  const visibleRows: string[] = [];
  let selectedRecord: RichScreenContext["selectedRecord"] = null;
  const tableEls = Array.from(main.querySelectorAll("table")).filter(isElementVisible);
  for (const tbl of tableEls.slice(0, 2)) {
    const headers = Array.from(tbl.querySelectorAll("thead th"))
      .map((th) => sanitizeText(th.textContent, 35))
      .filter(Boolean);
    const trEls = Array.from(tbl.querySelectorAll("tbody tr")).filter(isElementVisible);
    const rows: ScreenTableSummary["rows"] = [];
    for (const tr of trEls.slice(0, 25)) {
      const cells = Array.from(tr.querySelectorAll("td"))
        .map((td) => sanitizeText(td.textContent, 60))
        .filter((c) => c !== "");
      if (!cells.length) continue;
      const checkbox = tr.querySelector<HTMLInputElement>('input[type="checkbox"]');
      const isSelected = Boolean(checkbox?.checked || tr.getAttribute("aria-selected") === "true" || tr.getAttribute("data-selected") === "true");
      const link = tr.querySelector<HTMLAnchorElement>("a[href]");
      const hrefMatch = link?.getAttribute("href")?.match(/\/(\d+)(?:\/|$|\?)/);
      const rowId = tr.getAttribute("data-id") || (hrefMatch ? Number(hrefMatch[1]) : undefined);
      rows.push({ id: rowId, cells, ...(isSelected ? { selected: true } : {}) });
      visibleRows.push(cells.join(" | "));
      if (isSelected && !selectedRecord) {
        selectedRecord = { entity: activeModule || undefined, id: rowId, label: cells[0] };
      }
    }
    tables.push({ headers, rows, totalVisibleRows: trEls.length });
  }

  // Detail/edit route selected record detection when no table selection is present
  if (!selectedRecord) {
    const detailIdMatch = pathname.match(/\/(\d+)(?:\/(?:edit|view))?$/);
    if (detailIdMatch) {
      selectedRecord = {
        entity: activeModule || undefined,
        id: Number(detailIdMatch[1]),
        label: headingText || undefined,
      };
    }
  }

  // Visible actionable controls inside main / open dialog
  const controlScope = dialogEls.length ? dialogEls[dialogEls.length - 1] : main;
  const ctrlNodes = Array.from(controlScope.querySelectorAll("button, a[href], [data-veda-action]")).filter(isElementVisible);
  const controls: ScreenControlSummary[] = [];
  const seenLabels = new Set<string>();
  for (const node of ctrlNodes) {
    const label = sanitizeText(node.innerText || node.getAttribute("aria-label") || node.getAttribute("title"), 45);
    if (!label || seenLabels.has(label.toLowerCase())) continue;
    seenLabels.add(label.toLowerCase());
    const disabled = node.hasAttribute("disabled") || node.getAttribute("aria-disabled") === "true";
    controls.push({
      label,
      kind: node.getAttribute("role") || node.tagName.toLowerCase(),
      enabled: !disabled,
      action: node.getAttribute("data-veda-action") || undefined,
    });
  }

  // Dropdown options from visible form/filter controls
  const dropdownOptions: Record<string, string[]> = {};
  for (const field of scanVisibleFormFields()) {
    if (Array.isArray(field.options) && field.options.length > 0) {
      const key = sanitizeText(field.label || field.name, 60) || field.name;
      dropdownOptions[key] = field.options.map((o) => sanitizeText(o, 60)).filter(Boolean);
    }
  }

  return {
    route,
    pageTitle,
    activeModule,
    ...(companyName ? { companyName } : {}),
    ...(financialYear ? { financialYear } : {}),
    entity: activeModule || undefined,
    selectedRecord,
    selectedTab,
    tabs: tabs.length ? tabs : undefined,
    activeFilters: Object.keys(activeFilters).length ? activeFilters : undefined,
    activeFilter: searchVal || undefined,
    dashboardCards: dashboardCards.length ? dashboardCards : undefined,
    tables: tables.length ? tables : undefined,
    visibleRows: visibleRows.length ? visibleRows : undefined,
    dialogs: dialogs.length ? dialogs : undefined,
    ...(Object.keys(dropdownOptions).length ? { dropdownOptions } : {}),
    controls: controls.length ? controls : undefined,
  };
}
