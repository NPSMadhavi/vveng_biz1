import React from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/contexts/auth-context";
import { useAssistantName } from "@/contexts/ai-assistant-context";
import { type AppModule, MODULE_GROUPS } from "@/contexts/auth-modules";
import { LicensePaywall } from "@/components/license-paywall";
import {
  LayoutDashboard,
  FileText,
  Users,
  Settings,
  LogOut,
  Menu,
  FileSpreadsheet,
  Receipt,
  Truck,
  Building2,
  RefreshCw,
  ClipboardList,
  Package,
  Users2,
  Mail,
  FileInput,
  ShieldCheck,
  BookOpen,
  ScrollText,
  TrendingUp,
  Clock,
  CreditCard,
  Wallet,
  HandCoins,
  Scale,
  Calculator,
  FileMinus,
  FilePlus,
  UserCheck,
  FileDiff,
  Building,
  BookMarked,
  Banknote,
  Archive,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FolderKanban,
  ReceiptText,
  Monitor,
  Trash2,
  KeyRound,
  DollarSign,
  Warehouse,
  BarChart3,
  Store,
  UtensilsCrossed,
  Pill,
  Hourglass,
  Boxes,
  ShoppingBag,
  ArrowLeftRight,
  CalendarClock,
  Landmark,
  LayoutTemplate,
  Sparkles,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetTrigger,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import bizoneLogo from "@assets/bizone_logo_optimized.webp";
import bizoneSgLogo from "@assets/bizone_sg_optimized.webp";
import bizoneIndiaLogo from "@assets/bizone_india_optimized.webp";
import { AgentPanel } from "@/components/agent-panel";
import { LocalBackupScheduler } from "@/components/local-backup-scheduler";
import { cn } from "@/lib/utils";
import { getProductShellVisibility } from "@/lib/product-txn-mode";
import { GlobalSearch } from "@/components/global-search";
import { ClosedPeriodWriteGuard, FinancialYearSwitcher } from "@/components/financial-year-controls";
import { StickyHeaderSlotContext } from "@/components/sticky-page-header";

// ── Sidebar collapse context ──────────────────────────────────────────────────
// true = collapsed icon-rail; false = full expanded sidebar
const SidebarCtx = React.createContext(false);

// ── Helpers ──────────────────────────────────────────────────────────────────

function isGeneralTransaction(loc: string) {
  return (
    loc.startsWith("/purchase-quotations") ||
    loc.startsWith("/purchase-orders") ||
    loc.startsWith("/vendor-invoices") ||
    loc.startsWith("/vendor-proforma-invoices") ||
    loc.startsWith("/quotations") ||
    loc.startsWith("/sales-orders") ||
    loc.startsWith("/invoices") ||
    loc.startsWith("/delivery-orders") ||
    loc.startsWith("/multi-price-level") ||
    loc.startsWith("/grn") ||
    loc.startsWith("/credit-notes") ||
    loc.startsWith("/debit-notes") ||
    loc.startsWith("/proforma-invoices")
  );
}

function getGroupForRoute(loc: string): string | null {
  if (loc.startsWith("/accounting/bank-reconciliation")) return null;
  if (loc.startsWith("/assets") || loc.startsWith("/licenses")) return "fixed_assets";
  if (isGeneralTransaction(loc) || loc.startsWith("/manpower")) return "documents";
  if (loc.startsWith("/projects")) return "projects";
  if (
    loc.startsWith("/employees") ||
    loc.startsWith("/payroll")
  ) return "payroll";
  if (loc.startsWith("/point-of-sale")) return "point_of_sale";
  if (loc.startsWith("/stock") || loc.startsWith("/inventory")) return "inventory";
  if (
    loc.startsWith("/vendors") ||
    loc.startsWith("/customers") ||
    loc.startsWith("/sales-persons") ||
    loc.startsWith("/address-book")
  ) return "business_entities";
  if (
    loc.startsWith("/accounting/income-expenses") ||
    loc === "/accounting/income" ||
    loc.startsWith("/accounting/income/") ||
    loc.startsWith("/accounting/expenses")
  ) return "income_expenses";
  if (
    loc.startsWith("/accounting/balance-sheet") ||
    loc.startsWith("/accounting/profit-loss") ||
    loc.startsWith("/accounting/cash-flow")
  ) return "financial_statements";
  if (
    loc.startsWith("/accounting/gst-f5") ||
    loc.startsWith("/accounting/gst-f7") ||
    loc.startsWith("/accounting/form-cs") ||
    loc.startsWith("/accounting/iaf")
  ) return "taxations";
  if (loc.startsWith("/accounting")) return "core_accounting";
  if (
    loc.startsWith("/admin") ||
    loc.startsWith("/audit-log") ||
    loc.startsWith("/settings") ||
    loc.startsWith("/report-templates")
  ) return "system";
  return null;
}

// ── NavItem ───────────────────────────────────────────────────────────────────

interface NavItemProps {
  href: string;
  icon: React.ElementType;
  children: React.ReactNode;
  active?: boolean;
  inGroup?: boolean;
}

function scrollSidebarNavIntoView(el: HTMLElement) {
  let scroller: HTMLElement | null = el.parentElement;
  while (scroller) {
    const style = window.getComputedStyle(scroller);
    const canScrollY =
      (style.overflowY === "auto" || style.overflowY === "scroll") &&
      scroller.scrollHeight > scroller.clientHeight + 1;
    if (canScrollY) break;
    scroller = scroller.parentElement;
  }
  if (!scroller) {
    el.scrollIntoView({ block: "center", inline: "nearest", behavior: "smooth" });
    return;
  }
  const elRect = el.getBoundingClientRect();
  const scRect = scroller.getBoundingClientRect();
  const nextTop =
    scroller.scrollTop + (elRect.top - scRect.top) - scRect.height / 2 + elRect.height / 2;
  scroller.scrollTo({ top: Math.max(0, nextTop), behavior: "smooth" });
}

function NavItem({ href, icon: Icon, children, active, inGroup = false }: NavItemProps) {
  const collapsed = React.useContext(SidebarCtx);
  const itemRef = React.useRef<HTMLDivElement | null>(null);

  // When route changes (e.g. Quick Actions → Tax Invoice / Credit Note), scroll
  // the active item into view inside the sidebar nav scroller.
  React.useEffect(() => {
    if (!active || !itemRef.current) return;
    const el = itemRef.current;
    const id = window.setTimeout(() => scrollSidebarNavIntoView(el), 120);
    return () => window.clearTimeout(id);
  }, [active, href]);

  const activeCls =
    "bg-[#1a73e8] text-white shadow-[0_4px_12px_rgba(26,115,232,0.35)]";
  const idleCls =
    "text-[#64748b] hover:bg-[#f0f4ff] hover:text-[#1a73e8]";

  const expandedEl = (
    <Link href={href} className="block">
      <div
        ref={itemRef}
        data-nav-active={active ? "true" : undefined}
        className={`flex items-center gap-3 rounded-xl text-sm font-medium transition-all ${
          inGroup ? "px-2.5 py-1.5" : "px-3 py-2.5"
        } ${active ? activeCls : idleCls}`}
      >
        <Icon className={`h-4 w-4 shrink-0 ${active ? "text-white" : "text-[#1a73e8]/80"}`} />
        {children}
      </div>
    </Link>
  );

  if (!collapsed) return expandedEl;

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Link href={href} className="block">
          <div
            ref={itemRef}
            data-nav-active={active ? "true" : undefined}
            className={`flex items-center justify-center rounded-xl h-9 w-9 mx-auto transition-all ${
              active ? activeCls : idleCls
            }`}
          >
            <Icon className={`h-4 w-4 shrink-0 ${active ? "text-white" : "text-[#1a73e8]/80"}`} />
          </div>
        </Link>
      </TooltipTrigger>
      <TooltipContent side="right" className="font-medium">
        {children}
      </TooltipContent>
    </Tooltip>
  );
}

// ── NavGroup (accordion / popover) ────────────────────────────────────────────

interface NavGroupProps {
  id: string;
  label: string;
  icon: React.ElementType;
  children: React.ReactNode;
  isOpen: boolean;
  onToggle: (id: string) => void;
  visible?: boolean;
  hasActive?: boolean;
}

function NavGroup({ id, label, icon: Icon, children, isOpen, onToggle, visible = true, hasActive = false }: NavGroupProps) {
  const collapsed = React.useContext(SidebarCtx);
  if (!visible) return null;

  if (collapsed) {
    return (
      <Popover>
        <Tooltip>
          <TooltipTrigger asChild>
            <PopoverTrigger asChild>
              <button
                type="button"
                className={`flex items-center justify-center rounded-xl h-9 w-9 mx-auto transition-all ${
                  hasActive
                    ? "bg-[#1a73e8] text-white shadow-[0_4px_12px_rgba(26,115,232,0.35)]"
                    : "text-[#64748b] hover:bg-[#f0f4ff] hover:text-[#1a73e8]"
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${hasActive ? "text-white" : "text-[#1a73e8]/80"}`} />
              </button>
            </PopoverTrigger>
          </TooltipTrigger>
          <TooltipContent side="right">{label}</TooltipContent>
        </Tooltip>
        <PopoverContent side="right" align="start" sideOffset={8} className="w-52 p-2">
          <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/70 mb-1.5 px-2">
            {label}
          </p>
          {/* Force expanded mode inside the popover */}
          <SidebarCtx.Provider value={false}>
            {children}
          </SidebarCtx.Provider>
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => onToggle(id)}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all ${
          isOpen || hasActive
            ? "text-[#1a73e8] bg-[#f0f4ff]"
            : "text-[#64748b] hover:bg-[#f0f4ff] hover:text-[#1a73e8]"
        }`}
      >
        <Icon className={`h-4 w-4 shrink-0 ${isOpen || hasActive ? "text-[#1a73e8]" : "text-[#1a73e8]/80"}`} />
        <span className="flex-1 text-left">{label}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`}
        />
      </button>

      <div
        className={`grid transition-all duration-200 ${
          isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
        }`}
      >
        <div className="overflow-hidden">
          <div className="ml-4 pl-3 border-l border-border/40 space-y-0.5 py-1">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

function TxnBranch({
  label,
  open,
  onToggle,
  children,
}: {
  label: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        className={`flex w-full items-center gap-2 rounded-xl px-2.5 py-1.5 text-sm font-semibold transition-all ${
          open
            ? "bg-[#f0f4ff] text-[#1a73e8]"
            : "text-[#64748b] hover:bg-[#f0f4ff] hover:text-[#1a73e8]"
        }`}
      >
        <span className="flex-1 text-left">{label}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform duration-200 ${
            open ? "rotate-180 text-[#1a73e8]" : "text-[#64748b]"
          }`}
        />
      </button>
      {open && <div className="space-y-0.5 py-0.5">{children}</div>}
    </div>
  );
}

// ── CompanyBadge ──────────────────────────────────────────────────────────────

function CompanyBadge() {
  const { selectedCompany } = useAuth();
  const collapsed = React.useContext(SidebarCtx);
  if (!selectedCompany) return null;
  const companyName = selectedCompany.name?.trim() || "Company";

  if (collapsed) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="flex items-center justify-center py-2">
            <Building2 className="h-3.5 w-3.5 text-primary/70" />
          </div>
        </TooltipTrigger>
        <TooltipContent side="right">{companyName}</TooltipContent>
      </Tooltip>
    );
  }

  return (
    <div className="mx-3 mb-2 px-3 py-1.5 rounded-lg bg-primary/5 border border-primary/15">
      <div className="flex items-center gap-2 min-w-0">
        <Building2 className="h-3 w-3 text-primary shrink-0" />
        <p className="text-xs text-muted-foreground truncate" title={companyName}>{companyName}</p>
      </div>
    </div>
  );
}

// ── UserMenu ───────────────────────────────────────────────────────────────────

function UserMenu() {
  const { user, logout, isAdmin } = useAuth();
  const [, setLocation] = useLocation();
  const collapsed = React.useContext(SidebarCtx);
  const hasMultiple = (user?.companies?.length ?? 0) > 1;
  if (!user) return null;

  const avatarEl = (
    <div className="h-7 w-7 rounded-full bg-primary/15 flex items-center justify-center text-primary font-semibold text-xs shrink-0">
      {user.username.charAt(0).toUpperCase()}
    </div>
  );

  if (collapsed) {
    return (
      <DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button className="w-full flex items-center justify-center py-3 hover:bg-muted/50 transition-colors outline-none">
                {avatarEl}
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right">{user.username}</TooltipContent>
        </Tooltip>
        <DropdownMenuContent side="right" align="end" sideOffset={8}>
          <div className="px-2 py-1.5 text-sm font-medium">{user.username}</div>
          {isAdmin && <div className="px-2 pb-1.5 text-xs text-muted-foreground capitalize">{user.role}</div>}
          <DropdownMenuSeparator />
          {hasMultiple && (
            <>
              <DropdownMenuItem onClick={() => setLocation("/select-company")} className="gap-2 cursor-pointer">
                <RefreshCw className="h-4 w-4 text-muted-foreground" />
                Switch Company
              </DropdownMenuItem>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem
            onClick={() => logout()}
            className="text-destructive focus:text-destructive focus:bg-destructive/10 gap-2 cursor-pointer"
          >
            <LogOut className="h-4 w-4" />
            Logout
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="w-full flex items-center gap-2.5 px-4 py-3 hover:bg-muted/50 transition-colors outline-none min-w-0">
          {avatarEl}
          <div className="text-left min-w-0 flex-1 overflow-hidden">
            <div className="text-xs font-medium leading-snug break-all">{user.username}</div>
            {isAdmin && <div className="text-[11px] text-muted-foreground leading-tight capitalize mt-0.5">{user.role}</div>}
          </div>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        side="top"
        align="start"
        sideOffset={4}
        className="w-[var(--radix-dropdown-menu-trigger-width)]"
      >
        {hasMultiple && (
          <>
            <DropdownMenuItem
              onClick={() => setLocation("/select-company")}
              className="gap-2 cursor-pointer"
            >
              <RefreshCw className="h-4 w-4 text-muted-foreground" />
              Switch Company
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuItem
          onClick={() => logout()}
          className="text-destructive focus:text-destructive focus:bg-destructive/10 gap-2 cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          Logout
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ── Shell ─────────────────────────────────────────────────────────────────────

export function Shell({ children }: { children: React.ReactNode }) {
  const [location] = useLocation();
  const { user, hasModuleAccess, selectedCompany, isAdmin } = useAuth();
  const assistantName = useAssistantName();
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [openGroup, setOpenGroup] = React.useState<string | null>(null);
  const [txnBranch, setTxnBranch] = React.useState(() => {
    const v = getProductShellVisibility();
    return { general: v.generalTransactions, manpower: v.manpowerTransactions };
  });
  const [collapsed, setCollapsed] = React.useState(() => {
    try { return localStorage.getItem("sidebar-collapsed") === "true"; } catch { return false; }
  });
  const [sidebarHidden, setSidebarHidden] = React.useState(false);
  const [stickyHeaderSlot, setStickyHeaderSlot] = React.useState<HTMLElement | null>(null);
  const collapsedBeforeForce = React.useRef<boolean | null>(null);

  React.useEffect(() => {
    document.documentElement.classList.add("app-shell-lock");
    return () => document.documentElement.classList.remove("app-shell-lock");
  }, []);

  React.useEffect(() => {
    const onHide = (event: Event) => {
      setSidebarHidden(Boolean((event as CustomEvent<boolean>).detail));
    };
    const onCollapse = (event: Event) => {
      const force = Boolean((event as CustomEvent<boolean>).detail);
      if (force) {
        setCollapsed((current) => {
          if (collapsedBeforeForce.current === null) collapsedBeforeForce.current = current;
          return true;
        });
        return;
      }
      const previous = collapsedBeforeForce.current;
      collapsedBeforeForce.current = null;
      if (previous !== null) setCollapsed(previous);
    };
    window.addEventListener("bizone-sidebar-hidden", onHide);
    window.addEventListener("bizone-sidebar-collapsed", onCollapse);
    return () => {
      window.removeEventListener("bizone-sidebar-hidden", onHide);
      window.removeEventListener("bizone-sidebar-collapsed", onCollapse);
    };
  }, []);

  React.useEffect(() => {
    const path = location.split("?")[0];
    const collapseForPos = /^\/point-of-sale\/(retail|supermarket|restaurants|pharmacy|electronics)$/.test(path);
    if (collapseForPos) {
      setCollapsed((current) => {
        if (collapsedBeforeForce.current === null) collapsedBeforeForce.current = current;
        return true;
      });
      return;
    }
    const previous = collapsedBeforeForce.current;
    collapsedBeforeForce.current = null;
    if (previous !== null) setCollapsed(previous);
  }, [location]);

  const toggleCollapsed = () => {
    setCollapsed(prev => {
      const next = !prev;
      try { localStorage.setItem("sidebar-collapsed", String(next)); } catch { /* noop */ }
      return next;
    });
  };

  React.useEffect(() => {
    const group = getGroupForRoute(location);
    if (group) setOpenGroup(group);
    const path = location.split("?")[0];
    // Exclusive: Veda/sidebar navigation opens only the matching branch
    if (path.startsWith("/manpower")) {
      setTxnBranch({ general: false, manpower: true });
    } else if (isGeneralTransaction(path)) {
      setTxnBranch({ general: true, manpower: false });
    }
  }, [location]);

  // After Transactions / Manpower expand, scroll active module (Tax Invoice, Credit Note, …) into view
  React.useEffect(() => {
    if (collapsed) return;
    const id = window.setTimeout(() => {
      const el = document.querySelector<HTMLElement>("[data-nav-active='true']");
      if (el) scrollSidebarNavIntoView(el);
    }, 180);
    return () => window.clearTimeout(id);
  }, [location, openGroup, txnBranch.manpower, txnBranch.general, collapsed]);

  React.useEffect(() => {
    setMobileOpen(false);
  }, [location]);

  React.useEffect(() => {
    const onExpandGroup = (e: Event) => {
      const detail = (e as CustomEvent<{ groupId?: string; subBranch?: "general" | "manpower" }>).detail;
      if (!detail?.groupId) return;
      setOpenGroup(detail.groupId);
      if (detail.groupId === "documents" && detail.subBranch) {
        setTxnBranch(
          detail.subBranch === "manpower"
            ? { general: false, manpower: true }
            : { general: true, manpower: false },
        );
      }
    };
    window.addEventListener("veda:expand-sidebar-group", onExpandGroup);
    return () => window.removeEventListener("veda:expand-sidebar-group", onExpandGroup);
  }, []);

  const toggleGroup = (id: string) => {
    setOpenGroup(prev => (prev === id ? null : id));
  };

  if (!user || location === "/select-company" || location.startsWith("/superadmin")) {
    return <>{children}</>;
  }

  const businessType = (selectedCompany as { businessType?: string | null } | null)?.businessType ?? null;
  const isSingapore = selectedCompany?.country?.toLowerCase() === "singapore" || selectedCompany?.country === "SG";
  const isIndia = selectedCompany?.country?.toLowerCase() === "india" || selectedCompany?.country === "IN";
  const activeLogo = isSingapore ? bizoneSgLogo : isIndia ? bizoneIndiaLogo : bizoneLogo;
  const accountingGroupModules = MODULE_GROUPS.find(g => g.id === "accounting")?.modules ?? [];
  const hasAnyAccounting = accountingGroupModules.some(m => hasModuleAccess(m as AppModule));
  const directoryModules = ["vendors", "customers", "address_book"] as const;
  // Directory ONLY for these three — never via PO/Invoice/Documents access
  const hasDirectory = directoryModules.some((m) => hasModuleAccess(m as AppModule));
  const hasPayroll =
    hasModuleAccess("employees") ||
    hasModuleAccess("payroll");
  const inventoryModules = ["warehouses", "stock_items", "stock_transfer", "inventory_reports", "sales_person_wise_report", "batch_expiry"] as const;
  // Inventory ONLY when one of these is explicitly assigned — never via Documents / GRN / defaults
  const hasInventory = inventoryModules.some((m) => hasModuleAccess(m as AppModule));
  const systemGroupModules = MODULE_GROUPS.find(g => g.id === "system")?.modules ?? [];
  const hasSystem = systemGroupModules.some(m => hasModuleAccess(m as AppModule));
  const navItems = (
    <div className="space-y-0.5">
      {/* 1. Dashboard */}
      {(hasModuleAccess("dashboard")) && (
        <NavItem
          href="/dashboard"
          icon={LayoutDashboard}
          active={location === "/dashboard" || location === "/"}
        >
          Dashboard
        </NavItem>
      )}

      {/* 2. Projects */}
      <NavItem
        href="/projects/organizations-sites"
        icon={FolderKanban}
        active={location.startsWith("/projects")}
      >
        Projects
      </NavItem>

      {/* 3. Payroll */}
      <NavGroup
        id="payroll"
        label="Payroll"
        icon={Banknote}
        isOpen={openGroup === "payroll"}
        onToggle={toggleGroup}
        visible={hasPayroll}
        hasActive={
          location.startsWith("/employees") ||
          location.startsWith("/payroll")
        }
      >
        {(hasModuleAccess("employees")) && (
          <NavItem href="/employees" icon={Users} active={location.startsWith("/employees")} inGroup>
            Employees
          </NavItem>
        )}
        {(hasModuleAccess("payroll")) && (
          <NavItem
            href="/payroll"
            icon={DollarSign}
            active={
              location === "/payroll" ||
              location.startsWith("/payroll/config") ||
              location.startsWith("/payroll/process")
            }
            inGroup
          >
            Payroll Processing
          </NavItem>
        )}
        {(hasModuleAccess("payroll")) && (
          <NavItem
            href="/payroll/ir8a"
            icon={FileText}
            active={location === "/payroll/ir8a" || location.startsWith("/payroll/ir8a/")}
            inGroup
          >
            IR8A
          </NavItem>
        )}
        {(hasModuleAccess("payroll")) && (
          <NavItem href="/payroll/ir8a/employers" icon={Building2} active={location.startsWith("/payroll/ir8a/employers")} inGroup>
            Employer's (IR8A)
          </NavItem>
        )}
      </NavGroup>

      {/* 5. Fixed Assets */}
      {(hasModuleAccess("assets") || hasModuleAccess("licenses")) && (
        <NavGroup
          id="fixed_assets"
          label="Fixed Assets"
          icon={Monitor}
          isOpen={openGroup === "fixed_assets"}
          onToggle={toggleGroup}
          visible
          hasActive={location.startsWith("/assets") || location.startsWith("/licenses")}
        >
          {hasModuleAccess("assets") && (
            <>
              <NavItem
                href="/assets"
                icon={Plus}
                active={location === "/assets" || location === "/assets/" || location.startsWith("/assets/new") || /\/assets\/\d+\/edit/.test(location)}
                inGroup
              >
                Add Asset
              </NavItem>
              <NavItem
                href="/assets/register"
                icon={FileText}
                active={location.startsWith("/assets/register")}
                inGroup
              >
                Asset Register
              </NavItem>
              <NavItem
                href="/assets/depreciation"
                icon={Banknote}
                active={location.startsWith("/assets/depreciation")}
                inGroup
              >
                Depreciation Schedule
              </NavItem>
              <NavItem
                href="/assets/disposal"
                icon={Trash2}
                active={location === "/assets/disposal" || location.startsWith("/assets/disposal?")}
                inGroup
              >
                Asset Disposal
              </NavItem>
              <NavItem
                href="/assets/disposal-report"
                icon={BarChart3}
                active={location.startsWith("/assets/disposal-report")}
                inGroup
              >
                Asset Disposal Report
              </NavItem>
            </>
          )}
          {hasModuleAccess("licenses") && (
            <NavItem
              href="/licenses"
              icon={KeyRound}
              active={location.startsWith("/licenses")}
              inGroup
            >
              Licenses
            </NavItem>
          )}
        </NavGroup>
      )}

      {/* 6. Business Entities — directly above Transactions */}
      <NavGroup
        id="business_entities"
        label="Business Entities"
        icon={Building2}
        isOpen={openGroup === "business_entities"}
        onToggle={toggleGroup}
        visible={hasDirectory}
        hasActive={location.startsWith("/vendors") || location.startsWith("/customers") || location.startsWith("/sales-persons") || location.startsWith("/address-book")}
      >
        {hasModuleAccess("vendors") && (
          <NavItem href="/vendors" icon={Building2} active={location.startsWith("/vendors")} inGroup>
            Vendors
          </NavItem>
        )}
        {hasModuleAccess("customers") && (
          <NavItem href="/customers" icon={Users2} active={location.startsWith("/customers")} inGroup>
            Customers
          </NavItem>
        )}
        {hasModuleAccess("address_book") && (
          <NavItem href="/address-book" icon={Mail} active={location.startsWith("/address-book")} inGroup>
            Address Book
          </NavItem>
        )}
      </NavGroup>

      {/* 7. Transactions */}
      <NavGroup
        id="documents"
        label="Transactions"
        icon={FileText}
        isOpen={openGroup === "documents"}
        onToggle={toggleGroup}
        visible
        hasActive={isGeneralTransaction(location) || location.startsWith("/manpower")}
      >
{false && (
        <TxnBranch
          label="General"
          open={txnBranch.general}
          onToggle={() =>
            setTxnBranch((prev) =>
              prev.general
                ? { ...prev, general: false }
                : { general: true, manpower: false },
            )
          }
        >
          {(hasModuleAccess("purchase_quotations") || hasModuleAccess("purchase_orders") || hasModuleAccess("vendor_invoices") || hasModuleAccess("vendor_proforma_invoices") || hasModuleAccess("grn") || hasModuleAccess("debit_notes")) && (
            <div className="px-3 pt-2 pb-0.5">
              <span className="text-xs font-bold uppercase tracking-wide text-[#334155] select-none">Purchases</span>
            </div>
          )}
          {hasModuleAccess("purchase_quotations") && (
            <NavItem href="/purchase-quotations" icon={FileSpreadsheet} active={location.startsWith("/purchase-quotations")} inGroup>
              Purchase Quotations
            </NavItem>
          )}
          {hasModuleAccess("purchase_orders") && (
            <NavItem href="/purchase-orders" icon={FileText} active={location.startsWith("/purchase-orders")} inGroup>
              Purchase Orders
            </NavItem>
          )}
          {hasModuleAccess("vendor_proforma_invoices") && (
            <NavItem href="/vendor-proforma-invoices" icon={FileMinus} active={location.startsWith("/vendor-proforma-invoices")} inGroup>
              Vendor Proforma Invoice
            </NavItem>
          )}
          {hasModuleAccess("grn") && (
            <NavItem href="/grn" icon={ClipboardList} active={location.startsWith("/grn")} inGroup>
              GoodsReceipt Note
            </NavItem>
          )}
          {hasModuleAccess("vendor_invoices") && (
            <NavItem href="/vendor-invoices" icon={FileInput} active={location.startsWith("/vendor-invoices")} inGroup>
              Vendor Invoices
            </NavItem>
          )}
          {hasModuleAccess("debit_notes") && (
            <NavItem href="/debit-notes" icon={FilePlus} active={location.startsWith("/debit-notes")} inGroup>
              Debit Notes
            </NavItem>
          )}

          {(hasModuleAccess("quotations") || hasModuleAccess("sales_orders") || hasModuleAccess("invoices") || hasModuleAccess("proforma_invoices") || hasModuleAccess("credit_notes") || hasModuleAccess("delivery_orders") || hasModuleAccess("multi_price_level")) && (
            <div className="px-3 pt-3 pb-0.5">
              <span className="text-xs font-bold uppercase tracking-wide text-[#334155] select-none">Sales</span>
            </div>
          )}
          {hasModuleAccess("quotations") && (
            <NavItem href="/quotations" icon={FileSpreadsheet} active={location.startsWith("/quotations")} inGroup>
              Quotations
            </NavItem>
          )}
          {hasModuleAccess("sales_orders") && (
            <NavItem href="/sales-orders" icon={ShoppingBag} active={location.startsWith("/sales-orders")} inGroup>
              Sales Orders
            </NavItem>
          )}
          {hasModuleAccess("proforma_invoices") && (
            <NavItem href="/proforma-invoices" icon={FileMinus} active={location.startsWith("/proforma-invoices")} inGroup>
              Proforma Invoices
            </NavItem>
          )}
          {hasModuleAccess("invoices") && (
            <NavItem href="/invoices" icon={Receipt} active={location.startsWith("/invoices")} inGroup>
              Tax Invoices
            </NavItem>
          )}
          {hasModuleAccess("delivery_orders") && (
            <NavItem href="/delivery-orders" icon={Truck} active={location.startsWith("/delivery-orders")} inGroup>
              Delivery Orders
            </NavItem>
          )}
          {hasModuleAccess("credit_notes") && (
            <NavItem href="/credit-notes" icon={FileMinus} active={location.startsWith("/credit-notes")} inGroup>
              Credit Notes
            </NavItem>
          )}
          {false && hasModuleAccess("multi_price_level") && (
          <NavItem href="/multi-price-level" icon={DollarSign} active={location.startsWith("/multi-price-level")} inGroup>
            Multiple Price Levels
          </NavItem>
          )}
        </TxnBranch>

)}

        <TxnBranch
          label="Man power supply"
          open={txnBranch.manpower}
          onToggle={() =>
            setTxnBranch((prev) =>
              prev.manpower
                ? { ...prev, manpower: false }
                : { manpower: true, general: false },
            )
          }
        >
          <div className="px-3 pt-2 pb-0.5">
            <span className="text-xs font-bold uppercase tracking-wide text-[#334155] select-none">Vendors</span>
          </div>
          <NavItem href="/manpower/suppliers/quotations" icon={FileSpreadsheet} active={location.startsWith("/manpower/suppliers/quotations")} inGroup>
            Quotation
          </NavItem>
          <NavItem href="/manpower/suppliers/purchase-orders" icon={FileText} active={location.startsWith("/manpower/suppliers/purchase-orders")} inGroup>
            Purchase order
          </NavItem>
          <NavItem href="/manpower/suppliers/vendor-invoices" icon={FileInput} active={location.startsWith("/manpower/suppliers/vendor-invoices")} inGroup>
            Vendor Invoice
          </NavItem>

          <div className="px-3 pt-3 pb-0.5">
            <span className="text-xs font-bold uppercase tracking-wide text-[#334155] select-none">Customer</span>
          </div>
          <NavItem href="/manpower/customers/quotations" icon={FileSpreadsheet} active={location.startsWith("/manpower/customers/quotations")} inGroup>
            Quotation
          </NavItem>
          <NavItem href="/manpower/customers/sales-orders" icon={ShoppingBag} active={location.startsWith("/manpower/customers/sales-orders")} inGroup>
            Sales order
          </NavItem>
          <NavItem href="/manpower/customers/timesheets" icon={Clock} active={location.startsWith("/manpower/customers/timesheets")} inGroup>
            Time Sheet Management
          </NavItem>
          <NavItem href="/manpower/customers/tax-invoices" icon={Receipt} active={location.startsWith("/manpower/customers/tax-invoices")} inGroup>
            Tax Invoice
          </NavItem>
          {hasModuleAccess("credit_notes") && (
            <NavItem
              href="/manpower/customers/credit-notes"
              icon={FileMinus}
              active={location.startsWith("/manpower/customers/credit-notes")}
              inGroup
            >
              Credit Note
            </NavItem>
          )}
        </TxnBranch>
      </NavGroup>

{/* Point of Sale + Bill of Materials hidden from sidebar */}
      {false && (
        <NavGroup
          id="point_of_sale"
          label="Point of Sale"
          icon={Store}
          isOpen={openGroup === "point_of_sale"}
          onToggle={toggleGroup}
          visible
          hasActive={location.startsWith("/point-of-sale")}
        >
          <NavItem href="/point-of-sale/retail" icon={Store} active={location.startsWith("/point-of-sale/retail")} inGroup>
            Retail
          </NavItem>
          <NavItem href="/point-of-sale/supermarket" icon={ShoppingBag} active={location.startsWith("/point-of-sale/supermarket")} inGroup>
            Supermarket
          </NavItem>
          <NavItem href="/point-of-sale/restaurants" icon={UtensilsCrossed} active={location.startsWith("/point-of-sale/restaurants")} inGroup>
            Restaurants
          </NavItem>
          <NavItem href="/point-of-sale/pharmacy" icon={Pill} active={location.startsWith("/point-of-sale/pharmacy")} inGroup>
            Pharmacy
          </NavItem>
          <NavItem href="/point-of-sale/electronics" icon={Monitor} active={location.startsWith("/point-of-sale/electronics")} inGroup>
            Electronics
          </NavItem>
          <NavItem href="/point-of-sale/reports" icon={BarChart3} active={location.startsWith("/point-of-sale/reports")} inGroup>
            Reports
          </NavItem>
        </NavGroup>
      )}
      {false && hasModuleAccess("bill_of_materials") && (
        <NavItem href="/bill-of-materials" icon={Boxes} active={location.startsWith("/bill-of-materials")}>
          Bill of Materials
        </NavItem>
      )}

      <NavGroup
        id="inventory"
        label="Inventory"
        icon={Package}
        isOpen={openGroup === "inventory"}
        onToggle={toggleGroup}
        visible={false}
        hasActive={location.startsWith("/stock") || location.startsWith("/inventory")}
      >
        {hasModuleAccess("warehouses") && (
          <NavItem href="/inventory/warehouses" icon={Warehouse} active={location.startsWith("/inventory/warehouses")} inGroup>
            Warehouses
          </NavItem>
        )}
        {hasModuleAccess("stock_items") && (
          <NavItem href="/stock" icon={Package} active={location.startsWith("/stock")} inGroup>
            Item Master
          </NavItem>
        )}
        {hasModuleAccess("stock_transfer") && (
          <NavItem href="/inventory/stock-transfer" icon={ArrowLeftRight} active={location.startsWith("/inventory/stock-transfer")} inGroup>
            Stock Transfer
          </NavItem>
        )}
        {hasModuleAccess("inventory_reports") && (
          <NavItem href="/inventory/reports" icon={BarChart3} active={location.startsWith("/inventory/reports")} inGroup>
            Stock Reports
          </NavItem>
        )}
        {hasModuleAccess("sales_person_wise_report") && (
          <NavItem
            href="/inventory/sales-person-wise-report"
            icon={UserCheck}
            active={location.startsWith("/inventory/sales-person-wise-report")}
            inGroup
          >
            Sales Person Wise Report
          </NavItem>
        )}
        {/* Hidden from sidebar — keep route/module access intact */}
        {false && hasModuleAccess("batch_expiry") && (
          <NavItem href="/inventory/batch-expiry" icon={Hourglass} active={location.startsWith("/inventory/batch-expiry")} inGroup>
            Batch & Expiry
          </NavItem>
        )}
      </NavGroup>

      {/* 8. Bank Reconciliation */}
      {(isSingapore && hasModuleAccess("accounting_bank_recon")) && (
        <NavItem
          href="/accounting/bank-reconciliation"
          icon={Landmark}
          active={location.startsWith("/accounting/bank-reconciliation")}
        >
          Bank Reconciliation
        </NavItem>
      )}

      {/* 9. Core Accounting */}
      <NavGroup
        id="core_accounting"
        label="Core Accounting"
        icon={BookOpen}
        isOpen={openGroup === "core_accounting"}
        onToggle={toggleGroup}
        visible={isSingapore && hasAnyAccounting}
        hasActive={
          location.startsWith("/accounting/chart-of-accounts") ||
          location.startsWith("/accounting/journal-entries") ||
          location.startsWith("/accounting/general-ledger") ||
          location.startsWith("/accounting/trial-balance") ||
          location.startsWith("/accounting/ar") ||
          location.startsWith("/accounting/customer-statement") ||
          location.startsWith("/accounting/ap") ||
          location.startsWith("/accounting/vendor-statement")
        }
      >
        {hasModuleAccess("accounting_coa") && (
          <NavItem href="/accounting/chart-of-accounts" icon={BookOpen} active={location.startsWith("/accounting/chart-of-accounts")} inGroup>
            Chart of Accounts
          </NavItem>
        )}
        {hasModuleAccess("accounting_je") && (
          <NavItem href="/accounting/journal-entries" icon={ScrollText} active={location.startsWith("/accounting/journal-entries")} inGroup>
            Journal Entries
          </NavItem>
        )}
        {hasModuleAccess("accounting_gl") && (
          <NavItem href="/accounting/general-ledger" icon={BookMarked} active={location === "/accounting/general-ledger"} inGroup>
            General Ledger
          </NavItem>
        )}
        {hasModuleAccess("accounting_tb") && (
          <NavItem href="/accounting/trial-balance" icon={Calculator} active={location === "/accounting/trial-balance"} inGroup>
            Trial Balance
          </NavItem>
        )}
        {hasModuleAccess("accounting_ar") && (
          <NavItem href="/accounting/ar" icon={Wallet} active={location === "/accounting/ar"} inGroup>
            Accounts Receivable
          </NavItem>
        )}
        {hasModuleAccess("accounting_ar_aging") && (
          <NavItem href="/accounting/ar-aging" icon={Clock} active={location === "/accounting/ar-aging"} inGroup>
            AR Aging
          </NavItem>
        )}
        {hasModuleAccess("accounting_cust_stmt") && (
          <NavItem href="/accounting/customer-statement" icon={UserCheck} active={location === "/accounting/customer-statement"} inGroup>
            Customer Statement
          </NavItem>
        )}
        {hasModuleAccess("accounting_ap") && (
          <NavItem href="/accounting/ap" icon={HandCoins} active={location === "/accounting/ap"} inGroup>
            Accounts Payable
          </NavItem>
        )}
        {hasModuleAccess("accounting_ap_aging") && (
          <NavItem href="/accounting/ap-aging" icon={CreditCard} active={location === "/accounting/ap-aging"} inGroup>
            AP Aging
          </NavItem>
        )}
        {hasModuleAccess("accounting_vendor_stmt") && (
          <NavItem href="/accounting/vendor-statement" icon={Building} active={location === "/accounting/vendor-statement"} inGroup>
            Vendor Statement
          </NavItem>
        )}
      </NavGroup>

      {/* 10. Income & Expenses */}
      <NavGroup
        id="income_expenses"
        label="Income & Expenses"
        icon={ReceiptText}
        isOpen={openGroup === "income_expenses"}
        onToggle={toggleGroup}
        visible={isSingapore && (hasModuleAccess("accounting_pl") || hasModuleAccess("accounting_income") || hasModuleAccess("accounting_expenses"))}
        hasActive={
          location.startsWith("/accounting/income-expenses") ||
          (location.startsWith("/accounting/income") && !location.startsWith("/accounting/income-expenses")) ||
          location.startsWith("/accounting/expenses")
        }
      >
        {hasModuleAccess("accounting_income") && (
          <NavItem href="/accounting/income" icon={TrendingUp} active={location.startsWith("/accounting/income") && location !== "/accounting/income-expenses"} inGroup>
            Income
          </NavItem>
        )}
        {hasModuleAccess("accounting_expenses") && (
          <NavItem href="/accounting/expenses" icon={ReceiptText} active={location.startsWith("/accounting/expenses")} inGroup>
            Expenses
          </NavItem>
        )}
        {(hasModuleAccess("accounting_pl") || hasModuleAccess("accounting_income") || hasModuleAccess("accounting_expenses")) && (
          <NavItem href="/accounting/income-expenses" icon={FileSpreadsheet} active={location === "/accounting/income-expenses"} inGroup>
            Reports
          </NavItem>
        )}
      </NavGroup>

      {/* 11. Financial Statements */}
      <NavGroup
        id="financial_statements"
        label="Financial Statements"
        icon={Scale}
        isOpen={openGroup === "financial_statements"}
        onToggle={toggleGroup}
        visible={isSingapore && (hasModuleAccess("accounting_bs") || hasModuleAccess("accounting_pl") || hasModuleAccess("accounting_cf"))}
        hasActive={
          location.startsWith("/accounting/balance-sheet") ||
          location.startsWith("/accounting/profit-loss") ||
          location.startsWith("/accounting/cash-flow")
        }
      >
        {hasModuleAccess("accounting_bs") && (
          <NavItem href="/accounting/balance-sheet" icon={Scale} active={location === "/accounting/balance-sheet"} inGroup>
            Balance Sheet
          </NavItem>
        )}
        {hasModuleAccess("accounting_pl") && (
          <NavItem href="/accounting/profit-loss" icon={TrendingUp} active={location === "/accounting/profit-loss"} inGroup>
            Profit & Loss
          </NavItem>
        )}
        {hasModuleAccess("accounting_cf") && (
          <NavItem href="/accounting/cash-flow" icon={Banknote} active={location === "/accounting/cash-flow"} inGroup>
            Cash Flow
          </NavItem>
        )}
      </NavGroup>

      {/* 12. Taxations */}
      <NavGroup
        id="taxations"
        label="Taxations"
        icon={Receipt}
        isOpen={openGroup === "taxations"}
        onToggle={toggleGroup}
        visible={isSingapore && (hasModuleAccess("accounting_gst_f5") || hasModuleAccess("accounting_gst_f7") || hasModuleAccess("accounting_formcs") || hasModuleAccess("accounting_iaf"))}
        hasActive={
          location.startsWith("/accounting/gst-f5") ||
          location.startsWith("/accounting/gst-f7") ||
          location.startsWith("/accounting/form-cs") ||
          location.startsWith("/accounting/iaf")
        }
      >
        {hasModuleAccess("accounting_gst_f5") && (
          <NavItem href="/accounting/gst-f5" icon={Receipt} active={location === "/accounting/gst-f5"} inGroup>
            GST F5 Return
          </NavItem>
        )}
        {hasModuleAccess("accounting_gst_f7") && (
          <NavItem href="/accounting/gst-f7" icon={FileDiff} active={location === "/accounting/gst-f7"} inGroup>
            GST F7 (Amended)
          </NavItem>
        )}
        {hasModuleAccess("accounting_formcs") && (
          <NavItem href="/accounting/form-cs" icon={FileText} active={location === "/accounting/form-cs"} inGroup>
            Form C-S
          </NavItem>
        )}
        {hasModuleAccess("accounting_iaf") && (
          <NavItem href="/accounting/iaf" icon={Archive} active={location === "/accounting/iaf"} inGroup>
            IRAS Audit File
          </NavItem>
        )}
      </NavGroup>

      {/* 13. System */}
      <NavGroup
        id="system"
        label="System"
        icon={Settings}
        isOpen={openGroup === "system"}
        onToggle={toggleGroup}
        visible={hasSystem}
        hasActive={location.startsWith("/admin") || location.startsWith("/audit-log") || location.startsWith("/settings") || location.startsWith("/report-templates")}
      >
        {(hasModuleAccess("user_management")) && (
          <NavItem href="/admin" icon={Users} active={location === "/admin"} inGroup>
            User Management
          </NavItem>
        )}
        {(hasModuleAccess("audit_log")) && (
          <NavItem href="/audit-log" icon={ShieldCheck} active={location === "/audit-log"} inGroup>
            Audit Log
          </NavItem>
        )}
        {(hasModuleAccess("settings")) && (
          <NavItem href="/settings" icon={Settings} active={location === "/settings"} inGroup>
            Settings
          </NavItem>
        )}
        {(hasModuleAccess("settings")) && isSingapore && (
          <NavItem href="/settings/backups" icon={Archive} active={location.startsWith("/settings/backups")} inGroup>
            Backup & Restore
          </NavItem>
        )}
        {(hasModuleAccess("settings")) && isSingapore && (
          <NavItem href="/settings/year-end" icon={CalendarClock} active={location.startsWith("/settings/year-end")} inGroup>
            Year End Process
          </NavItem>
        )}
        {(hasModuleAccess("report_templates")) && (
          <NavItem href="/report-templates" icon={LayoutTemplate} active={location.startsWith("/report-templates")} inGroup>
            Report Design
          </NavItem>
        )}
      </NavGroup>
    </div>
  );

  const sidebarContent = (
    <SidebarCtx.Provider value={collapsed}>
      <TooltipProvider delayDuration={0}>
        {/* Header: logo + toggle */}
        <div className={`border-b border-border/50 flex items-center shrink-0 ${collapsed ? "justify-center py-4 px-2" : "px-4 py-4 gap-2"}`}>
          {!collapsed && (
            <img src={activeLogo} alt="BizOne" className="h-14 w-auto object-contain object-left max-w-[200px] flex-1 min-w-0" />
          )}
          <button
            type="button"
            onClick={toggleCollapsed}
            className="rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground transition-colors shrink-0"
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        {/* Nav */}
        <div data-veda-scroll="sidebar" className={`flex-1 min-h-0 overflow-y-auto ${collapsed ? "p-1.5" : "p-3"}`}>
          {navItems}
        </div>

        {/* Bottom: veda + company + user */}
        <div className="border-t border-border/50 bg-muted/10 pt-2 shrink-0">
          <div className={collapsed ? "px-2 pb-1.5" : "px-3 pb-1.5"}>
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent("open-veda"))}
              className={cn(
                "w-full flex items-center rounded-lg text-primary hover:bg-primary/10 transition-colors",
                collapsed ? "justify-center p-2" : "gap-2.5 px-3 py-2 text-xs font-medium"
              )}
              title={`Ask ${assistantName} (Alt+M)`}
            >
              <Sparkles className="h-3.5 w-3.5 text-amber-500 shrink-0" />
              {!collapsed && <span className="truncate">Ask {assistantName}</span>}
            </button>
          </div>
          <CompanyBadge />
          <UserMenu />
        </div>
      </TooltipProvider>
    </SidebarCtx.Provider>
  );

  return (
    <div
      className="h-[100dvh] max-h-[100dvh] flex flex-col md:flex-row bg-[#EDF2FB] overflow-hidden"
      style={{ ["--app-sidebar-width" as string]: sidebarHidden ? "0px" : collapsed ? "3.5rem" : "16rem" }}
    >
      {/* ── Mobile header ────────────────────────────────────── */}
      <header data-veda-ignore="true" className="md:hidden flex items-center justify-between px-4 h-14 border-b bg-card">
        <div className="flex items-center gap-2">
          <img src={activeLogo} alt="BizOne" className="h-6" />
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => window.dispatchEvent(new CustomEvent("open-veda"))}
            className="text-primary hover:bg-muted"
            title={`Ask ${assistantName}`}
          >
            <Sparkles className="h-4 w-4" />
          </Button>
          <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
            <SheetTrigger asChild>
              <Button variant="ghost" size="icon" className="-mr-2">
                <Menu className="h-5 w-5" />
              </Button>
            </SheetTrigger>
          <SheetContent side="left" className="w-72 p-0 flex flex-col">
            <div className="p-4 border-b shrink-0">
              <img src={activeLogo} alt="BizOne" className="h-8" />
            </div>
            <div data-veda-scroll="sidebar" className="flex-1 min-h-0 overflow-y-auto p-3">
              <SidebarCtx.Provider value={false}>
                <TooltipProvider delayDuration={0}>
                  {navItems}
                </TooltipProvider>
              </SidebarCtx.Provider>
            </div>
            <div className="shrink-0 border-t border-border/50 bg-muted/10 pt-2">
              <SidebarCtx.Provider value={false}>
                <TooltipProvider delayDuration={0}>
                  <CompanyBadge />
                  <UserMenu />
                </TooltipProvider>
              </SidebarCtx.Provider>
            </div>
          </SheetContent>
        </Sheet>
      </div>
    </header>

      {/* ── Desktop sidebar (fixed height; nav scrolls inside) ── */}
      <aside
        data-veda-ignore="true"
        className={`${sidebarHidden ? "hidden" : "hidden md:flex"} flex-col border-r bg-card h-full min-h-0 max-h-full overflow-hidden shrink-0 transition-all duration-300 ${
          collapsed ? "w-14" : "w-64"
        }`}
      >
        {sidebarContent}
      </aside>

      {/* ── Main content: fixed top chrome + scrollable body ─── */}
      <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        <StickyHeaderSlotContext.Provider value={stickyHeaderSlot}>
          <div className="shrink-0 z-40 relative bg-[#EDF2FB] px-4 md:px-6 xl:px-8 pt-4 md:pt-6 xl:pt-8 border-b border-[#dce5f5]/70">
            <div className="flex flex-wrap items-start justify-between gap-3 bg-transparent">
              <div className="min-w-[240px] max-w-lg w-full sm:w-auto sm:flex-1">
                <GlobalSearch />
              </div>
              <FinancialYearSwitcher />
            </div>
            <div ref={setStickyHeaderSlot} />
          </div>
          <div data-veda-scroll="main" className="flex-1 min-h-0 overflow-y-auto overscroll-contain bg-[#EDF2FB] px-4 md:px-6 xl:px-8 py-4 md:py-6">
            <ClosedPeriodWriteGuard>
              {children}
            </ClosedPeriodWriteGuard>
          </div>
        </StickyHeaderSlotContext.Provider>
      </main>
      <LocalBackupScheduler />
      <AgentPanel />
      <LicensePaywall />
    </div>
  );
}
