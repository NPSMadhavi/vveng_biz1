import { SelectBankAccountField } from "@/components/bank-account-field";
import { paymentLedgerKind } from "@/lib/payment-ledgers";
import { useEffect, useMemo, useRef, useState, type ComponentType, type FormEvent } from "react";
import { useLocation } from "wouter";
import { useListStockItems, getListStockItemsQueryKey, useGetSettings, getGetSettingsQueryKey } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { usePagination } from "@/hooks/use-pagination";
import { ListPagination } from "@/components/list-pagination";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  ShoppingCart,
  ShoppingBag,
  FileText,
  Tag,
  Minus,
  Plus,
  Trash2,
  ArrowRight,
  ArrowLeft,
  Banknote,
  CreditCard,
  Smartphone,
  Ticket,
  Search,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Package,
  Barcode,
  LogIn,
  LogOut,
  Eye,
  EyeOff,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { SimpleDatePicker } from "@/components/ui/simple-date-picker";
import { PdfPreviewModal } from "@/components/pdf-preview-modal";
import { generatePOS_PDF } from "@/lib/pdf";
import { amountFromWeight, getScaleService, parseSubUomFactor, parseWeightInputToKg, roundMoney } from "@/lib/pos-scale-service";
import { createPosSale, deletePosSale, loadPosSalesFromServer, updatePosSale } from "@/lib/pos-sales-api";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

type CatalogTab = "all" | "category" | "favourites";
type PaymentMethod = "Cash" | "NETS" | "Credit Card" | "PayNow" | "Voucher";

const PAYMENT_METHODS: { label: string; method: PaymentMethod }[] = [
  { label: "Cash", method: "Cash" },
  { label: "NETS", method: "NETS" },
  { label: "Credit Card", method: "Credit Card" },
  { label: "PayNow", method: "PayNow" },
  { label: "Voucher", method: "Voucher" },
];

const STANDARD_PAYMENT_METHODS: {
  label: string;
  method: PaymentMethod;
  icon: typeof Banknote;
}[] = [
  { label: "Cash", method: "Cash", icon: Banknote },
  { label: "NETS", method: "NETS", icon: CreditCard },
  { label: "PayNow", method: "PayNow", icon: Smartphone },
  { label: "Voucher", method: "Voucher", icon: Ticket },
];

import { useAuth } from "@/contexts/auth-context";
import { isCompanyGstRegistered } from "@/lib/gst";
import {
  loginSalesPerson,
  updateSalesPersonAccount,
  useSalesPersons,
  loadPosEmployeeSession,
  savePosEmployeeSession,
  clearPosEmployeeSession,
  posChannelFromLocation,
  POS_CHANNEL_LABELS,
  type PosChannel,
  type PosEmployeeSession,
} from "@/hooks/use-sales-persons";

type CartLine = {
  /** Unique per stock item + purchase-price lot (cart merge key). */
  key: string;
  /** Stock item id */
  id: number;
  code: string;
  name: string;
  barcode?: string;
  unitPrice: number;
  purchasePrice?: number;
  qty: number;
  /** Weight in KG when isWeightBased. */
  weight?: number;
  unit?: string;
  isWeightBased?: boolean;
  tag?: string;
  discPct?: number;
  taxPct?: number;
  cessPct?: number;
  serialNo?: string;
  description?: string;
  counterNo?: string;
  batchNo?: string;
  expiry?: string;
  manufacturing?: string;
};

type PosProduct = {
  key: string;
  stockItemId: number;
  code: string;
  name: string;
  barcode: string;
  unitPrice: number;
  purchasePrice: number;
  stockQty: number;
  uom: string;
  /** Pack / weight Sub UOMs from Item Master (not shown in stock table). */
  subUoms?: string[];
  /** When this card is a Sub UOM pack. */
  subUomLabel?: string;
  /** Portion of parent UOM (e.g. 0.25 for 250g). */
  packFactor?: number;
  imageUrl?: string | null;
  isWeightBased?: boolean;
  category?: string;
  brand?: string;
  description?: string;
  stockGroup?: string;
};

function lineAmount(line: CartLine): number {
  if (line.isWeightBased) {
    return amountFromWeight(Number(line.weight) || 0, Number(line.unitPrice) || 0);
  }
  const price = Number(line.unitPrice) || 0;
  const qty = Number(line.qty) || 0;
  const disc = Number(line.discPct) || 0;
  return roundMoney(price * (1 - disc / 100) * qty);
}

type PaymentTender = {
  method: PaymentMethod;
  amount: number;
  ledgerAccount?: string;
};

type PosSaleRecord = {
  id: string;
  posNumber: string;
  createdAt: string;
  items: CartLine[];
  itemCount: number;
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  payments: PaymentTender[];
  salesPerson?: string;
  salesPersonId?: string;
  createdByUserId?: number;
  channel?: string;
  counter?: string;
  note: string;
  status: "paid";
};

const PAGE_SIZE = 12;
const GST_FALLBACK = 9;

function money(n: number) {
  const value = Number(n);
  const safe = Number.isFinite(value) ? value : 0;
  return `S$ ${safe.toLocaleString("en-SG", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatStamp(iso: string) {
  try {
    return new Date(iso).toLocaleString("en-SG", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return iso;
  }
}

function paymentsLabel(payments: PaymentTender[]) {
  const rows = payments || [];
  if (!rows.length) return "—";
  return rows.map((p) => `${p.method} ${money(p.amount)}`).join(" · ");
}

function paymentAmount(payments: PaymentTender[], methods: string | string[]) {
  const list = Array.isArray(methods) ? methods : [methods];
  const sum = (payments || [])
    .filter((p) => list.includes(p.method) || (list.includes("Voucher") && (p.method as string) === "Other"))
    .reduce((s, p) => s + p.amount, 0);
  return sum > 0 ? money(sum) : "—";
}

function tenderTotalByMethod(tenders: PaymentTender[], method: PaymentMethod) {
  return Math.round(
    tenders.filter((t) => t.method === method).reduce((s, t) => s + t.amount, 0) * 100,
  ) / 100;
}

function normalizePayments(payments: PaymentTender[] = []): PaymentTender[] {
  return payments.map((p) => ({
    ...p,
    method: (p.method === ("Other" as string) ? "Voucher" : p.method) as PaymentMethod,
  }));
}

function KpiCard({
  label,
  value,
  icon: Icon,
  iconClass,
}: {
  label: string;
  value: string;
  icon: ComponentType<{ className?: string }>;
  iconClass: string;
}) {
  return (
    <div className="rounded-xl border border-[#E5E7EB] bg-white px-4 py-3.5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-[#6B7280]">{label}</p>
          <p className="mt-1 text-xl font-bold tracking-tight text-[#111827]">{value}</p>
        </div>
        <div className={cn("flex h-9 w-9 items-center justify-center rounded-lg", iconClass)}>
          <Icon className="h-4 w-4" />
        </div>
      </div>
    </div>
  );
}

export default function PointOfSalePage() {
  const { toast } = useToast();
  const { user, selectedCompany } = useAuth();
  const { salesPersons } = useSalesPersons();
  const [location] = useLocation();
  const posChannel = posChannelFromLocation(location);
  const isRestaurant = posChannel === "restaurants";
  const isElectronics = posChannel === "electronics";
  const isPharmacy = posChannel === "pharmacy";
  const isRetail = posChannel === "retail";
  const isSupermarket = posChannel === "supermarket";
  const invoicePos = isRetail || isPharmacy;
  const [mode, setMode] = useState<"list" | "pos">("pos");
  const [salesList, setSalesList] = useState<PosSaleRecord[]>([]);
  const [listSearch, setListSearch] = useState("");
  const [editingSale, setEditingSale] = useState<PosSaleRecord | null>(null);
  const [tab, setTab] = useState<CatalogTab>("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [salesPerson, setSalesPerson] = useState("");
  const [retailItemQuery, setRetailItemQuery] = useState("");
  const [retailPickMode, setRetailPickMode] = useState<"tag" | "code">("code");
  const [retailDraft, setRetailDraft] = useState<{
    productKey: string;
    stockItemId: number;
    code: string;
    name: string;
    barcode: string;
    unit: string;
    qty: string;
    salePrice: string;
    mrp: string;
    disc: string;
    tax: string;
    cess: string;
    description: string;
    counterNo: string;
    serialNo: string;
    purchasePrice: number;
    batchNo: string;
    expiry: string;
    manufacturing: string;
  } | null>(null);
  const [supermarketCategory, setSupermarketCategory] = useState("all");
  const [billTo, setBillTo] = useState<"cash" | "customer">("cash");
  const [invoiceType, setInvoiceType] = useState<"GST" | "Non GST">("GST");
  const [invoiceNo, setInvoiceNo] = useState("");
  const [contactNo, setContactNo] = useState("");
  const [customerName, setCustomerName] = useState("Cash");
  const [customerAddress, setCustomerAddress] = useState("");
  const [customerGst, setCustomerGst] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState("");
  const [customerCreditLimit, setCustomerCreditLimit] = useState<number | null>(null);
  const [retailCustomers, setRetailCustomers] = useState<Array<{
    id: number;
    name: string;
    address?: string | null;
    phone?: string | null;
    gstNo?: string | null;
    creditLimitEnabled?: boolean;
    creditLimit?: string | number | null;
  }>>([]);
  const [invoiceDate, setInvoiceDate] = useState<Date | null>(null);
  const [dueDate, setDueDate] = useState<Date | null>(null);
  const [discount, setDiscount] = useState(0);
  const [discountType, setDiscountType] = useState("manual");
  const [note, setNote] = useState("");
  const [favourites, setFavourites] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem("pos-favourites");
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  });
  const [tenders, setTenders] = useState<PaymentTender[]>([]);
  const [baselinePayments, setBaselinePayments] = useState<PaymentTender[]>([]);
  const [payOpen, setPayOpen] = useState(false);
  const [payMethod, setPayMethod] = useState<PaymentMethod>("Cash");
  const [payLedgerByMethod, setPayLedgerByMethod] = useState<Partial<Record<PaymentMethod, string>>>({});
  const [payAmount, setPayAmount] = useState(0);
  const [showAmountZero, setShowAmountZero] = useState(false);
  const payAmountEdited = useRef(false);
  const [pendingPayByMethod, setPendingPayByMethod] = useState<Partial<Record<PaymentMethod, number>>>({});
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewSale, setPreviewSale] = useState<PosSaleRecord | null>(null);
  const [barcodeInput, setBarcodeInput] = useState("");
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const [employeeLoginOpen, setEmployeeLoginOpen] = useState(false);
  const [employeeIdInput, setEmployeeIdInput] = useState("");
  const [employeePassword, setEmployeePassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [creatingAccount, setCreatingAccount] = useState(false);
  const [employeeLoginError, setEmployeeLoginError] = useState("");
  const [employeeLoggingIn, setEmployeeLoggingIn] = useState(false);
  const [showEmployeePassword, setShowEmployeePassword] = useState(false);
  const employeeIdRef = useRef<HTMLInputElement>(null);
  const savingSale = useRef(false);
  const editingSaleRef = useRef<PosSaleRecord | null>(null);
  const [boundChannel, setBoundChannel] = useState<PosChannel | null>(posChannel);
  const [posEmployee, setPosEmployee] = useState<PosEmployeeSession | null>(() =>
    posChannel ? loadPosEmployeeSession(posChannel) : null,
  );

  const linkedSalesPerson = (user as { salesPerson?: { id: number | string; name: string; employmentCode?: string } | null } | null)?.salesPerson ?? null;

  function retailOperator(): PosEmployeeSession | null {
    if (!user) return null;
    if (linkedSalesPerson?.name) {
      return {
        id: String(linkedSalesPerson.id),
        name: linkedSalesPerson.name,
        employmentCode: linkedSalesPerson.employmentCode || linkedSalesPerson.name,
      };
    }
    const fullName = (user as { fullName?: string | null }).fullName;
    const name = String(fullName || user.username || "Sales").trim() || "Sales";
    return { id: `user-${user.id}`, name, employmentCode: user.username };
  }

  if (posChannel !== boundChannel) {
    setBoundChannel(posChannel);
    setEditingSale(null);
    setCart([]);
    setEmployeeLoginOpen(false);
    setEmployeeIdInput("");
    setEmployeePassword("");
    setConfirmPassword("");
    setCreatingAccount(false);
    setEmployeeLoginError("");
    setMode("pos");
  }

  editingSaleRef.current = editingSale;

  useEffect(() => {
    if (!posChannel || !user) return;
    const operator = retailOperator();
    if (!operator) return;
    setPosEmployee((current) => {
      if (current?.id === operator.id) return current;
      savePosEmployeeSession(posChannel, operator);
      return operator;
    });
    if (!editingSaleRef.current) setSalesPerson(operator.name);
  }, [posChannel, user?.id, linkedSalesPerson?.id, linkedSalesPerson?.name]);

  useEffect(() => {
    if (cart.length === 0) savingSale.current = false;
  }, [cart]);

  useEffect(() => {
    let cancel = false;
    loadPosSalesFromServer(posChannel)
      .then((rows) => {
        if (!cancel) setSalesList(rows as PosSaleRecord[]);
      })
      .catch(() => {
        if (!cancel) {
          toast({ title: "Could not load POS sales", variant: "destructive" });
        }
      });
    return () => {
      cancel = true;
    };
  }, [posChannel, user?.id]);

  const { data: settings } = useGetSettings({ query: { queryKey: getGetSettingsQueryKey() } });
  const gstRate = isCompanyGstRegistered(selectedCompany)
    ? (Number((settings as any)?.gstRate ?? GST_FALLBACK) || GST_FALLBACK)
    : 0;

  const stockParams = { type: "product" } as any;
  const { data: stockItems = [], isLoading } = useListStockItems(stockParams, {
    query: { queryKey: getListStockItemsQueryKey(stockParams), refetchOnWindowFocus: false },
  });

  const products = useMemo((): PosProduct[] => {
    const out: PosProduct[] = [];

    function pushWithSubUoms(base: PosProduct, subUoms: string[]) {
      out.push({ ...base, subUoms: [] });
      for (const su of subUoms) {
        const factor = parseSubUomFactor(su, base.uom);
        if (factor == null || !(factor > 0)) continue;
        const slug = su.toLowerCase().replace(/[^a-z0-9]+/g, "-");
        if (base.isWeightBased) {
          out.push({
            ...base,
            key: `${base.key}-su-${slug}`,
            subUoms: [],
            subUomLabel: su,
            packFactor: factor,
            // unitPrice stays price-per-KG; packFactor is weight added to cart.
            stockQty: base.stockQty,
          });
        } else {
          out.push({
            ...base,
            key: `${base.key}-su-${slug}`,
            subUoms: [],
            subUomLabel: su,
            packFactor: factor,
            unitPrice: roundMoney(base.unitPrice * factor),
            purchasePrice: roundMoney(base.purchasePrice * factor),
            stockQty: Math.max(0, Math.floor(base.stockQty / factor)),
            uom: su,
            isWeightBased: false,
          });
        }
      }
    }

    for (const i of stockItems as any[]) {
      if (i.isActive === false || i.showInPos === false) continue;

      const baseCost = parseFloat(String(i.purchasePrice ?? 0)) || 0;
      const baseSell = parseFloat(String(i.unitPrice ?? 0)) || 0;
      const basePriceCents = Math.round(baseCost * 100);
      const totalQty = parseFloat(String(i.stockQty ?? 0)) || 0;
      const history: any[] = Array.isArray(i.purchasePriceHistory) ? i.purchasePriceHistory : [];

      const byPrice = new Map<number, { purchasePrice: number; quantity: number; historyId: number }>();
      for (const h of history) {
        const cost = parseFloat(String(h.purchasePrice ?? 0)) || 0;
        const cents = Math.round(cost * 100);
        const histQty = Math.max(0, parseFloat(String(h.quantity ?? 0)) || 0);
        if (cents === basePriceCents && histQty <= 0) continue;
        const existing = byPrice.get(cents);
        if (existing) {
          existing.quantity += histQty;
          existing.historyId = h.id ?? existing.historyId;
        } else {
          byPrice.set(cents, { purchasePrice: cost, quantity: histQty, historyId: Number(h.id) || 0 });
        }
      }

      const imageUrl =
        typeof i.itemImage === "string" && i.itemImage.trim()
          ? i.itemImage.trim()
          : typeof i.item_image === "string" && i.item_image.trim()
            ? i.item_image.trim()
            : null;
      const barcode = String(i.barcode || "").trim();
      const isWeightBased = Boolean(i.isWeightBased);
      const subUoms = String(i.alternateUom || "")
        .split(",")
        .map((s: string) => s.trim())
        .filter(Boolean);
      const uom = String(i.uom || "Pcs");

      let historyQtySum = 0;
      const priceLots = Array.from(byPrice.entries()).sort((a, b) => b[0] - a[0]);
      for (const [cents, lot] of priceLots) {
        historyQtySum += lot.quantity;
        const sell =
          baseCost > 0
            ? Math.round(lot.purchasePrice * (1 + (baseSell - baseCost) / baseCost) * 100) / 100
            : baseSell;
        pushWithSubUoms(
          {
            key: `${i.id}-p-${cents}`,
            stockItemId: i.id as number,
            code: String(i.code || `ITEM${i.id}`),
            name: String(i.name || "Item"),
            barcode,
            unitPrice: Number.isFinite(sell) ? sell : baseSell,
            purchasePrice: lot.purchasePrice,
            stockQty: lot.quantity,
            uom,
            imageUrl,
            isWeightBased,
            category: String(i.category || "").trim(),
            brand: String(i.brand || "").trim(),
            description: String(i.description || "").trim(),
            stockGroup: String(i.stockGroup || "").trim(),
          },
          subUoms,
        );
      }

      const baseStockQty = Math.max(0, Math.round((totalQty - historyQtySum) * 1000) / 1000);
      pushWithSubUoms(
        {
          key: `${i.id}-base`,
          stockItemId: i.id as number,
          code: String(i.code || `ITEM${i.id}`),
          name: String(i.name || "Item"),
          barcode,
          unitPrice: baseSell,
          purchasePrice: baseCost,
          stockQty: baseStockQty,
          uom,
          imageUrl,
          isWeightBased,
          category: String(i.category || "").trim(),
          brand: String(i.brand || "").trim(),
          description: String(i.description || "").trim(),
          stockGroup: String(i.stockGroup || "").trim(),
        },
        subUoms,
      );
    }
    return out;
  }, [stockItems]);

  const supermarketProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((product) => {
      if (product.packFactor) return false;
      if (supermarketCategory !== "all" && product.category !== supermarketCategory) return false;
      if (!q) return true;
      return (
        product.name.toLowerCase().includes(q) ||
        product.brand?.toLowerCase().includes(q) ||
        product.code.toLowerCase().includes(q) ||
        product.barcode.toLowerCase().includes(q)
      );
    });
  }, [products, search, supermarketCategory]);

  const filtered = useMemo(() => {
    let rows = products;
    if (tab === "favourites") rows = rows.filter((p) => favourites.includes(p.stockItemId));
    const q = search.trim().toLowerCase();
    if (q) {
      rows = rows.filter(
        (p) =>
          p.code.toLowerCase().includes(q) ||
          p.name.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          (p.subUomLabel || "").toLowerCase().includes(q) ||
          String(p.purchasePrice).includes(q) ||
          String(p.unitPrice).includes(q),
      );
    }
    return rows;
  }, [products, tab, favourites, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageRows = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const showingFrom = filtered.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1;
  const showingTo = Math.min(currentPage * PAGE_SIZE, filtered.length);

  useEffect(() => {
    setPage(1);
  }, [tab, search]);

  const lineGross = cart.reduce((sum, line) => {
    if (line.isWeightBased) return sum + amountFromWeight(Number(line.weight) || 0, Number(line.unitPrice) || 0);
    return sum + (Number(line.unitPrice) || 0) * (Number(line.qty) || 0);
  }, 0);
  const lineDiscount = cart.reduce((sum, line) => {
    const gross = line.isWeightBased
      ? amountFromWeight(Number(line.weight) || 0, Number(line.unitPrice) || 0)
      : (Number(line.unitPrice) || 0) * (Number(line.qty) || 0);
    return sum + gross * ((Number(line.discPct) || 0) / 100);
  }, 0);
  const lineTaxable = Math.max(0, lineGross - lineDiscount);
  const lineTax = cart.reduce((sum, line) => {
    const gross = line.isWeightBased
      ? amountFromWeight(Number(line.weight) || 0, Number(line.unitPrice) || 0)
      : (Number(line.unitPrice) || 0) * (Number(line.qty) || 0);
    const taxableLine = gross * (1 - (Number(line.discPct) || 0) / 100);
    const rate = line.taxPct != null ? Number(line.taxPct) || 0 : gstRate;
    return sum + taxableLine * (rate / 100);
  }, 0);
  const lineCess = cart.reduce((sum, line) => {
    const gross = line.isWeightBased
      ? amountFromWeight(Number(line.weight) || 0, Number(line.unitPrice) || 0)
      : (Number(line.unitPrice) || 0) * (Number(line.qty) || 0);
    const taxableLine = gross * (1 - (Number(line.discPct) || 0) / 100);
    return sum + taxableLine * ((Number(line.cessPct) || 0) / 100);
  }, 0);
  const catalogSubtotal = cart.reduce((sum, line) => sum + lineAmount(line), 0);
  const rawDiscount = Math.max(0, Number(discount) || 0);
  const catalogDiscount =
    discountType === "percent"
      ? Math.min(catalogSubtotal, (catalogSubtotal * rawDiscount) / 100)
      : Math.min(catalogSubtotal, rawDiscount);
  const subtotal = invoicePos ? lineGross : catalogSubtotal;
  const discountAmt = invoicePos ? lineDiscount : catalogDiscount;
  const taxable = invoicePos ? lineTaxable : Math.max(0, catalogSubtotal - catalogDiscount);
  const gstAmt = invoicePos ? lineTax : (taxable * gstRate) / 100;
  const cessAmt = invoicePos ? lineCess : 0;
  const total = taxable + gstAmt + cessAmt;
  const retailTaxRate = invoicePos && cart.length > 0
    ? (cart.every((line) => (line.taxPct != null ? Number(line.taxPct) : gstRate) === (cart[0].taxPct != null ? Number(cart[0].taxPct) : gstRate))
      ? (cart[0].taxPct != null ? Number(cart[0].taxPct) : gstRate)
      : null)
    : gstRate;
  const taxLabel = retailTaxRate == null ? "Tax" : `GST ${retailTaxRate}%`;
  const baselinePaid = baselinePayments.reduce((s, t) => s + t.amount, 0);
  const sessionPaid = tenders.reduce((s, t) => s + t.amount, 0);
  const paidSoFar = baselinePaid + sessionPaid;
  const balanceDue = Math.max(0, Math.round((total - paidSoFar) * 100) / 100);
  const alreadyPaidTenders = editingSale ? baselinePayments : tenders;
  const alreadyPaidTotal = alreadyPaidTenders.reduce((s, t) => s + t.amount, 0);

  const listStats = useMemo(() => {
    // KPIs match the transactions list (all saved POS sales), not a today-only filter.
    const sales = salesList.reduce((s, r) => s + (Number(r.total) || 0), 0);
    const transactions = salesList.length;
    const itemsSold = salesList.reduce(
      (s, r) => s + (Number(r.itemCount) || r.items?.reduce((n, i) => n + (Number(i.qty) || 0), 0) || 0),
      0,
    );
    const avgSale = transactions > 0 ? sales / transactions : 0;
    return { sales, transactions, itemsSold, avgSale };
  }, [salesList]);

  function addWeightBasedToCart(product: PosProduct, weightKg: number) {
    const weight = Math.round(weightKg * 1000) / 1000;
    if (!(weight > 0)) {
      toast({ title: "Invalid weight", description: "Weight must be greater than 0.", variant: "destructive" });
      return;
    }
    if (product.stockQty > 0 && weight > product.stockQty) {
      toast({
        title: "Stock limit",
        description: `Only ${product.stockQty} ${product.uom} available.`,
        variant: "destructive",
      });
      return;
    }
    const displayName = product.subUomLabel
      ? `${product.name} (${product.subUomLabel})`
      : product.name;
    setCart((prev) => {
      const existing = prev.find((l) => l.key === product.key && l.isWeightBased);
      if (existing) {
        const nextWeight = Math.round(((existing.weight || 0) + weight) * 1000) / 1000;
        if (product.stockQty > 0 && nextWeight > product.stockQty) {
          toast({
            title: "Stock limit",
            description: `Only ${product.stockQty} ${product.uom} available.`,
            variant: "destructive",
          });
          return prev;
        }
        return prev.map((l) =>
          l.key === product.key && l.isWeightBased
            ? { ...l, weight: nextWeight, qty: 1, unit: product.uom || "Kg", name: displayName }
            : l,
        );
      }
      return [
        ...prev,
        {
          key: product.key,
          id: product.stockItemId,
          code: product.code,
          name: displayName,
          barcode: product.barcode,
          unitPrice: product.unitPrice > 0 ? product.unitPrice : 0,
          purchasePrice: product.purchasePrice,
          qty: 1,
          weight,
          unit: product.uom || "Kg",
          isWeightBased: true,
        },
      ];
    });
    toast({
      title: "Added",
      description: `${displayName} · ${weight.toFixed(3)} KG · ${money(amountFromWeight(weight, product.unitPrice))}`,
    });
  }

  function defaultWeightKg(product: PosProduct): number {
    if (product.packFactor != null && product.packFactor > 0) return product.packFactor;
    for (const raw of product.subUoms || []) {
      const kg = parseWeightInputToKg(raw);
      if (kg != null && kg > 0) return kg;
    }
    return 1;
  }

  function requestAddProduct(product: PosProduct) {
    if (product.isWeightBased) {
      if (product.unitPrice < 0) {
        toast({ title: "Invalid price", description: "Price per KG cannot be negative.", variant: "destructive" });
        return;
      }
      addWeightBasedToCart(product, defaultWeightKg(product));
      return;
    }
    addToCart(product);
  }

  function addToCart(product: PosProduct) {
    setCart((prev) => {
      const existing = prev.find((l) => l.key === product.key);
      const nextQty = (existing?.qty || 0) + 1;
      if (product.stockQty > 0 && nextQty > product.stockQty) {
        toast({
          title: "Stock limit",
          description: `Only ${product.stockQty} ${product.uom} available for this price lot.`,
          variant: "destructive",
        });
        return prev;
      }
      if (existing) {
        return prev.map((l) => (l.key === product.key ? { ...l, qty: l.qty + 1 } : l));
      }
      return [
        ...prev,
        {
          key: product.key,
          id: product.stockItemId,
          code: product.code,
          name: product.subUomLabel ? `${product.name} (${product.subUomLabel})` : product.name,
          barcode: product.barcode,
          unitPrice: product.unitPrice > 0 ? product.unitPrice : 0,
          purchasePrice: product.purchasePrice,
          qty: 1,
          unit: product.uom,
          isWeightBased: false,
        },
      ];
    });
  }

  function findProductByBarcode(raw: string): PosProduct | null {
    const code = raw.trim().toLowerCase();
    if (!code) return null;
    const matches = products.filter((p) => p.barcode.toLowerCase() === code);
    if (matches.length === 0) return null;
    const withStock = matches.filter((p) => p.stockQty > 0).sort((a, b) => b.stockQty - a.stockQty);
    const pool = withStock.length > 0 ? withStock : matches;
    // Prefer base lot (no pack) — weight / Sub UOM applied on scan
    return pool.find((p) => !p.packFactor) || pool[0];
  }

  function findSubUomPacksFor(base: PosProduct): PosProduct[] {
    return products.filter(
      (p) =>
        p.stockItemId === base.stockItemId &&
        p.packFactor != null &&
        p.packFactor > 0 &&
        p.key.startsWith(`${base.key}-su-`),
    );
  }

  function pickPackForWeight(packs: PosProduct[], weightKg: number): PosProduct | null {
    if (!packs.length) return null;
    let best: PosProduct | null = null;
    let bestDiff = Infinity;
    for (const p of packs) {
      const diff = Math.abs((p.packFactor || 0) - weightKg);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = p;
      }
    }
    // Use pack label only when close (within 20g)
    if (best && bestDiff <= 0.02) return best;
    return null;
  }

  async function handleBarcodeSubmit(e?: FormEvent) {
    e?.preventDefault();
    const raw = barcodeInput.trim();
    if (!raw) return;

    const product = findProductByBarcode(raw);
    if (!product) {
      toast({
        title: "Barcode not found",
        description: `No item with barcode "${raw}".`,
        variant: "destructive",
      });
      setBarcodeInput("");
      barcodeInputRef.current?.focus();
      return;
    }

    if (product.stockQty <= 0) {
      toast({
        title: "Out of stock",
        description: `"${product.name}" has no available qty for this barcode.`,
        variant: "destructive",
      });
      setBarcodeInput("");
      barcodeInputRef.current?.focus();
      return;
    }

    // Show matching Sub UOM / item cards in the grid
    setSearch(product.barcode || product.code || product.name);
    setTab("all");
    setPage(1);

    if (product.isWeightBased) {
      if (product.unitPrice < 0) {
        toast({ title: "Invalid price", description: "Price per KG cannot be negative.", variant: "destructive" });
        setBarcodeInput("");
        barcodeInputRef.current?.focus();
        return;
      }

      const packs = findSubUomPacksFor(product);
      let scaleWeight: number | null = null;
      try {
        const reading = await getScaleService().getReading();
        if (reading.status === "connected" && reading.weightKg != null && reading.weightKg > 0) {
          scaleWeight = reading.weightKg;
        }
      } catch {
        // scale optional
      }

      if (scaleWeight != null) {
        const matchedPack = pickPackForWeight(packs, scaleWeight);
        addWeightBasedToCart(
          matchedPack
            ? { ...product, key: matchedPack.key, subUomLabel: matchedPack.subUomLabel, packFactor: matchedPack.packFactor }
            : product,
          scaleWeight,
        );
      } else if (packs.length > 0) {
        // No live scale — add using Sub UOM pack weight (same as tapping the pack card)
        requestAddProduct(packs[0]);
        if (packs.length > 1) {
          toast({
            title: "Sub UOM packs",
            description: `${packs.length} packs shown for ${product.name}. Tap another pack to add.`,
          });
        }
      } else {
        addWeightBasedToCart(product, 1);
      }
    } else {
      requestAddProduct(product);
      toast({ title: "Added", description: `${product.name} · ${money(product.unitPrice)}` });
    }

    setBarcodeInput("");
    requestAnimationFrame(() => barcodeInputRef.current?.focus());
  }

  useEffect(() => {
    if (mode !== "pos") return;
    const t = window.setTimeout(() => barcodeInputRef.current?.focus(), 80);
    return () => window.clearTimeout(t);
  }, [mode]);

  // USB scanners type into the focused field and send Enter. Keep barcode field ready.
  useEffect(() => {
    if (mode !== "pos") return;
    function onKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const editable =
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable;
      if (editable) return;
      if (e.key.length === 1 || e.key === "Enter") {
        barcodeInputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mode]);

  function updateQty(key: string, qty: number, removeIfZero = false) {
    setCart((prev) => {
      const next = prev.map((l) => {
        if (l.key !== key) return l;
        if (l.isWeightBased) {
          // Qty steppers adjust weight by 0.05 KG for weight-based lines
          const step = qty > (l.qty || 0) ? 0.05 : -0.05;
          const nextWeight = Math.round(((l.weight || 0) + step) * 1000) / 1000;
          if (nextWeight <= 0 && removeIfZero) return { ...l, weight: 0, qty: 0 };
          return { ...l, weight: Math.max(0.001, nextWeight), qty: 1 };
        }
        return { ...l, qty: Math.max(0, qty) };
      });
      return removeIfZero ? next.filter((l) => (l.isWeightBased ? (l.weight || 0) > 0 : l.qty > 0)) : next;
    });
  }

  function removeLine(key: string) {
    setCart((prev) => prev.filter((l) => l.key !== key));
  }

  function clearCart() {
    setCart([]);
    setSalesPerson("");
    setDiscount(0);
    setDiscountType("manual");
    setNote("");
    setBillTo("cash");
    setTenders([]);
    setBaselinePayments([]);
    setPendingPayByMethod({});
  }

  useEffect(() => {
    if (!invoicePos) return;
    let cancel = false;
    fetch("/api/customers", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : []))
      .then((list) => {
        if (!cancel) setRetailCustomers(Array.isArray(list) ? list : []);
      })
      .catch(() => {
        if (!cancel) setRetailCustomers([]);
      });
    return () => {
      cancel = true;
    };
  }, [invoicePos]);

  function chooseCashAccount() {
    setBillTo("cash");
    setSelectedCustomerId("");
    setCustomerName("Cash");
    setCustomerAddress("");
    setCustomerGst("");
    setCustomerCreditLimit(null);
  }

  function chooseCustomerAccount() {
    setBillTo("customer");
    setCustomerName("");
    setSelectedCustomerId("");
    setCustomerAddress("");
    setCustomerGst("");
    setCustomerCreditLimit(null);
  }

  function applyRetailCustomer(id: string) {
    setSelectedCustomerId(id);
    const match = retailCustomers.find((customer) => String(customer.id) === id);
    if (!match) return;
    setCustomerName(match.name || "");
    setCustomerAddress(match.address || "");
    setCustomerGst(match.gstNo || "");
    setContactNo(match.phone || "");
    const limit = match.creditLimitEnabled && match.creditLimit != null && match.creditLimit !== ""
      ? Number(match.creditLimit)
      : null;
    setCustomerCreditLimit(Number.isFinite(limit as number) ? (limit as number) : null);
  }

  useEffect(() => {
    const collapse = mode === "pos" && (posChannel === "retail" || posChannel === "supermarket" || posChannel === "restaurants" || posChannel === "pharmacy" || posChannel === "electronics");
    window.dispatchEvent(new CustomEvent("bizone-sidebar-hidden", { detail: false }));
    window.dispatchEvent(new CustomEvent("bizone-sidebar-collapsed", { detail: collapse }));
    return () => {
      window.dispatchEvent(new CustomEvent("bizone-sidebar-collapsed", { detail: false }));
    };
  }, [mode, posChannel]);

  function fillRetailFromCode() {
    const q = retailItemQuery.trim().toLowerCase();
    if (!q) {
      toast({ title: "Enter item code", description: "Type an item code, then press the barcode.", variant: "destructive" });
      return;
    }
    const match = products.find((p) => {
      if (p.packFactor) return false;
      if (retailPickMode === "tag") {
        return p.barcode.toLowerCase() === q || p.name.toLowerCase() === q;
      }
      return p.code.toLowerCase() === q || p.barcode.toLowerCase() === q;
    });
    if (!match) {
      toast({ title: "Item not found", description: "No stock item matches that code.", variant: "destructive" });
      return;
    }
    const source = (stockItems as any[]).find((item) => item.id === match.stockItemId);
    const mrp = parseFloat(String(source?.mrpPrice ?? match.unitPrice)) || match.unitPrice;
    setRetailDraft({
      productKey: match.key,
      stockItemId: match.stockItemId,
      code: match.code,
      name: match.subUomLabel ? `${match.name} (${match.subUomLabel})` : match.name,
      barcode: match.barcode,
      unit: match.uom || "",
      qty: "1",
      salePrice: (match.unitPrice > 0 ? match.unitPrice : 0).toFixed(2),
      mrp: mrp.toFixed(2),
      disc: "0",
      tax: invoiceType === "GST" ? String(gstRate) : "0",
      cess: "0",
      description: String(source?.description || ""),
      counterNo: "",
      serialNo: "",
      purchasePrice: match.purchasePrice,
      batchNo: String(source?.batchNo || ""),
      expiry: String(source?.expiryDate || ""),
      manufacturing: String(source?.manufacturingDate || ""),
    });
  }

  function commitRetailItem() {
    if (!retailDraft) {
      toast({ title: "Select an item", description: "Enter the item code and press the barcode first.", variant: "destructive" });
      return;
    }
    const qty = Number(retailDraft.qty);
    const price = Number(retailDraft.salePrice);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast({ title: "Enter quantity", description: "Quantity must be more than 0.", variant: "destructive" });
      return;
    }
    if (!Number.isFinite(price) || price < 0) {
      toast({ title: "Enter sale price", description: "Sale price cannot be empty.", variant: "destructive" });
      return;
    }
    setCart((prev) => [
      ...prev,
      {
        key: `${retailDraft.productKey}-${Date.now()}`,
        id: retailDraft.stockItemId,
        code: retailDraft.code,
        name: retailDraft.name,
        barcode: retailDraft.barcode,
        unitPrice: price,
        purchasePrice: retailDraft.purchasePrice,
        qty,
        unit: retailDraft.unit,
        tag: retailPickMode === "tag" ? retailItemQuery.trim() : retailDraft.code,
        discPct: Number(retailDraft.disc) || 0,
        taxPct: Number(retailDraft.tax) || 0,
        cessPct: Number(retailDraft.cess) || 0,
        serialNo: retailDraft.serialNo,
        description: retailDraft.description,
        counterNo: retailDraft.counterNo.trim(),
        batchNo: retailDraft.batchNo,
        expiry: retailDraft.expiry,
        manufacturing: retailDraft.manufacturing,
      },
    ]);
    setRetailDraft(null);
    setRetailItemQuery("");
  }

  function startNewPos() {
    const operatorName = posEmployee?.name || retailOperator()?.name || "";
    setEditingSale(null);
    clearCart();
    setInvoiceDate(null);
    setDueDate(null);
    setRetailDraft(null);
    setRetailItemQuery("");
    setBarcodeInput("");
    setSalesPerson(operatorName);
    setMode("pos");
  }

  function openEmployeeLogin() {
    if (posEmployee) return;
    setEmployeeIdInput("");
    setEmployeePassword("");
    setConfirmPassword("");
    setCreatingAccount(false);
    setEmployeeLoginError("");
    setEmployeeLoginOpen(true);
    requestAnimationFrame(() => employeeIdRef.current?.focus());
  }

  function handleEmployeeLogout() {
    if (!posChannel) return;
    clearPosEmployeeSession(posChannel);
    setPosEmployee(null);
    setEmployeeIdInput("");
    setEmployeePassword("");
    setConfirmPassword("");
    setEmployeeLoginError("");
    setMode("list");
    toast({ title: `${POS_CHANNEL_LABELS[posChannel]} logged out` });
  }

  function finishEmployeeSession(person: { id: string; name: string; employmentCode: string }, created: boolean) {
    if (!posChannel) return;
    const session: PosEmployeeSession = {
      id: person.id,
      name: person.name,
      employmentCode: person.employmentCode,
    };
    savePosEmployeeSession(posChannel, session);
    setPosEmployee(session);
    setEmployeeLoginOpen(false);
    setEmployeeIdInput("");
    setEmployeePassword("");
    setConfirmPassword("");
    setEmployeeLoginError("");
    toast({
      title: created ? "Account created" : "Logged in",
      description: person.name,
    });
  }

  async function handleEmployeeLogin(e?: FormEvent) {
    e?.preventDefault();
    setEmployeeLoggingIn(true);
    setEmployeeLoginError("");
    try {
      const selectedPerson = salesPersons.find((person) => person.id === employeeIdInput);
      const salesPersonCode = selectedPerson?.employmentCode?.trim() || selectedPerson?.name || employeeIdInput;
      if (creatingAccount) {
        if (!selectedPerson) {
          setEmployeeLoginError("Select a sales person.");
          return;
        }
        const result = await updateSalesPersonAccount(selectedPerson.id, employeePassword, confirmPassword);
        if (!result.ok) {
          setEmployeeLoginError(result.error);
          return;
        }
        setCreatingAccount(false);
        setEmployeeIdInput(result.person.name);
        setEmployeePassword("");
        setConfirmPassword("");
        toast({
          title: selectedPerson.hasPassword ? "Account updated" : "Account created",
          description: `${result.person.name} is ready. Enter the password to login.`,
        });
        return;
      }
      const typed = employeeIdInput.trim().toLowerCase();
      const matched = salesPersons.find(
        (person) =>
          person.hasPassword &&
          (person.name.trim().toLowerCase() === typed ||
            person.employmentCode.trim().toLowerCase() === typed),
      );
      const result = await loginSalesPerson(matched?.employmentCode?.trim() || matched?.name || salesPersonCode, employeePassword);
      if (!result.ok) {
        setEmployeeLoginError(result.error);
        return;
      }
      finishEmployeeSession(result.person, false);
    } finally {
      setEmployeeLoggingIn(false);
    }
  }

  function loadSaleForEdit(sale: PosSaleRecord) {
    setEditingSale(sale);
    setCart(
      sale.items.map((i) => ({
        ...i,
        key: (i as CartLine).key || `${i.id}-${i.unitPrice}-${i.code}`,
      })),
    );
    setSalesPerson(sale.salesPerson || "");
    setDiscount(sale.discount || 0);
    setDiscountType("manual");
    setNote(sale.note || "");
    setBaselinePayments(normalizePayments(sale.payments || []));
    setTenders([]);
    setPendingPayByMethod({});
    setMode("pos");
  }

  async function deleteEditingSale() {
    if (!editingSale) return;
    try {
      await deletePosSale(editingSale.id);
      setSalesList((prev) => prev.filter((sale) => sale.id !== editingSale.id));
      toast({ title: "POS sale deleted" });
      setEditingSale(null);
      clearCart();
      setSalesPerson(posEmployee?.name || "");
      setMode("list");
    } catch (err) {
      toast({
        title: "Could not delete",
        description: err instanceof Error ? err.message : "The sale was not deleted.",
        variant: "destructive",
      });
    }
  }

  function switchToPayMethod(nextMethod: PaymentMethod) {
    if (nextMethod === payMethod) return;
    const nextAmount = pendingPayByMethod[nextMethod] || 0;
    payAmountEdited.current = nextAmount > 0;
    setPayAmount(nextAmount);
    setShowAmountZero(false);
    setPayMethod(nextMethod);
  }

  function openPayment(method: PaymentMethod = "Cash", options?: { allowZeroBalance?: boolean }) {
    if (cart.length === 0) {
      toast({ title: "Cart is empty", description: "Add items before taking payment." });
      return;
    }
    if (cart.some((l) => (l.isWeightBased ? l.unitPrice < 0 : !l.unitPrice || l.unitPrice <= 0))) {
      toast({ title: "Enter price", description: "Set a price for each line item before payment." });
      return;
    }
    if (cart.some((l) => l.isWeightBased && !(Number(l.weight) > 0))) {
      toast({
        title: "Weight required",
        description: "Weight-based items need a weight greater than 0.",
        variant: "destructive",
      });
      return;
    }
    if (balanceDue <= 0 && !options?.allowZeroBalance) {
      toast({ title: "Already paid", description: "No balance remaining on this sale." });
      return;
    }
    setPayMethod(method);
    setPayLedgerByMethod({});
    payAmountEdited.current = false;
    setPayAmount(0);
    setShowAmountZero(false);
    setPendingPayByMethod({});
    setPayOpen(true);
  }

  function allCommittedPayments(): PaymentTender[] {
    return editingSale ? [...baselinePayments, ...tenders] : [...tenders];
  }

  function buildSaleRecord(allTenders: PaymentTender[], existing?: PosSaleRecord | null): PosSaleRecord {
    const itemsSold = cart.reduce((s, l) => s + (l.isWeightBased ? 1 : l.qty), 0);
    return {
      id: existing?.id || `pos-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      posNumber: existing?.posNumber || `POS-${String(salesList.length + 1).padStart(4, "0")}`,
      createdAt: existing?.createdAt || new Date().toISOString(),
      channel: existing?.channel || posChannel || "retail",
      counter: cart.map((line) => String(line.counterNo || "").trim()).find(Boolean) || existing?.counter,
      items: cart.map((c) => ({ ...c })),
      itemCount: itemsSold,
      subtotal,
      discount: discountAmt,
      tax: gstAmt,
      total,
      payments: allTenders,
      salesPerson: salesPerson || posEmployee?.name || existing?.salesPerson,
      salesPersonId: existing?.salesPersonId || (linkedSalesPerson ? String(linkedSalesPerson.id) : undefined),
      createdByUserId: existing?.createdByUserId || user?.id,
      note,
      status: "paid",
    };
  }

  async function finalizeSale(allTenders: PaymentTender[], options?: { showPreview?: boolean }) {
    if (savingSale.current) return;
    savingSale.current = true;
    const existing = editingSale;
    const record = buildSaleRecord(allTenders, existing);
    try {
      const saved = (existing ? await updatePosSale(record) : await createPosSale(record)) as PosSaleRecord;
      setSalesList((prev) => {
        const without = prev.filter((sale) => sale.id !== saved.id);
        return [saved, ...without];
      });
      if (!options?.showPreview && existing) {
        toast({
          title: "POS updated",
          description: `${saved.posNumber} · ${paymentsLabel(saved.payments || allTenders)}`,
        });
      }
      setEditingSale(null);
      clearCart();
      setSalesPerson(posEmployee?.name || linkedSalesPerson?.name || "");
      setBaselinePayments([]);
      setTenders([]);
      setPendingPayByMethod({});
      setPayOpen(false);
      if (options?.showPreview) {
        setPreviewSale(saved);
        setPreviewOpen(true);
      } else {
        setMode("list");
      }
    } catch (err) {
      savingSale.current = false;
      toast({
        title: "Could not save the sale",
        description: err instanceof Error ? err.message : "Try again.",
        variant: "destructive",
      });
    }
  }

  function stagedPaymentTotals() {
    const otherPending = PAYMENT_METHODS.reduce(
      (s, { method }) => (method !== payMethod ? s + (pendingPayByMethod[method] || 0) : s),
      0,
    );
    const received = Math.max(0, Number(payAmount) || 0);
    const due = Math.max(0, Math.round((total - paidSoFar - otherPending) * 100) / 100);
    const thisPayApplied = Math.min(received, due);
    const stagedTotal = otherPending + thisPayApplied;
    const paidTotal = Math.round((paidSoFar + stagedTotal) * 100) / 100;
    const remainingAfter = Math.max(0, Math.round((total - paidTotal) * 100) / 100);
    return { otherPending, received, due, thisPayApplied, stagedTotal, paidTotal, remainingAfter };
  }

  function buildTendersFromStaged(): PaymentTender[] {
    const { thisPayApplied } = stagedPaymentTotals();
    const next = [...allCommittedPayments()];
    for (const { method } of PAYMENT_METHODS) {
      if (method === payMethod) continue;
      const amt = pendingPayByMethod[method];
      if (amt && amt > 0) {
        next.push({ method, amount: Math.round(amt * 100) / 100, ledgerAccount: payLedgerByMethod[method] || undefined });
      }
    }
    if (thisPayApplied > 0) {
      next.push({ method: payMethod, amount: thisPayApplied, ledgerAccount: payLedgerByMethod[payMethod] || undefined });
    }
    return next;
  }

  function saveEditingSale() {
    if (!editingSale) return;
    if (cart.length === 0) {
      toast({ title: "Cart is empty", description: "Add at least one item." });
      return;
    }
    if (cart.some((l) => (l.isWeightBased ? l.unitPrice < 0 : !l.unitPrice || l.unitPrice <= 0))) {
      toast({ title: "Enter price", description: "Set a price for each line item before saving." });
      return;
    }
    if (cart.some((l) => l.isWeightBased && !(Number(l.weight) > 0))) {
      toast({
        title: "Weight required",
        description: "Weight-based items need a weight greater than 0.",
        variant: "destructive",
      });
      return;
    }
    openPayment("Cash", { allowZeroBalance: true });
  }

  function paymentDisplayTotals() {
    const pendingTotal = PAYMENT_METHODS.reduce(
      (s, { method }) => s + (pendingPayByMethod[method] || 0),
      0,
    );
    const displayedPaid = Math.round((paidSoFar + pendingTotal) * 100) / 100;
    const remainingAfter = Math.max(
      0,
      Math.round((total - paidSoFar - pendingTotal) * 100) / 100,
    );
    return {
      pendingTotal,
      thisPayRaw: 0,
      dueForInput: remainingAfter,
      thisPayApplied: 0,
      displayedPaid,
      remainingAfter,
      cashChange: 0,
    };
  }

  function pendingPayByMethodHasValue() {
    return PAYMENT_METHODS.some(({ method }) => (pendingPayByMethod[method] || 0) > 0);
  }

  function amountForMethod(method: PaymentMethod, _thisPayApplied: number) {
    return Math.round(tenderTotalByMethod(allCommittedPayments(), method) * 100) / 100;
  }

  function savePayment() {
    const hasPending = pendingPayByMethodHasValue();
    if (!payAmountEdited.current && !hasPending) {
      const committedRemaining = Math.max(0, Math.round((total - paidSoFar) * 100) / 100);
      if (committedRemaining <= 0.001 && paidSoFar > 0) {
        setPayOpen(false);
        finalizeSale(allCommittedPayments(), { showPreview: true });
      } else {
        toast({ title: "Enter amount", description: "Type the amount, then press Enter or Add Payment." });
      }
      return;
    }

    const { due, received, thisPayApplied, remainingAfter } = stagedPaymentTotals();

    // Fully covered (saved + staged) — complete and show preview
    if (remainingAfter <= 0.001) {
      const finalTenders =
        thisPayApplied > 0 || Object.keys(pendingPayByMethod).length > 0
          ? buildTendersFromStaged()
          : allCommittedPayments();
      setPayOpen(false);
      finalizeSale(finalTenders, { showPreview: true });
      return;
    }

    if (received <= 0) {
      toast({ title: "Enter amount", description: "Payment amount must be greater than zero." });
      return;
    }

    const tenderAmt = thisPayApplied;

    setTenders((prev) => {
      const nextTenders = [...prev, { method: payMethod, amount: tenderAmt, ledgerAccount: payLedgerByMethod[payMethod] || undefined }];
      const sessionPaid = nextTenders.reduce((s, t) => s + t.amount, 0);
      const nextPaidSoFar = baselinePaid + sessionPaid;
      const remaining = Math.max(0, Math.round((total - nextPaidSoFar) * 100) / 100);
      const finalTenders = editingSale ? [...baselinePayments, ...nextTenders] : nextTenders;

      if (remaining <= 0.001) {
        queueMicrotask(() => {
          setPayOpen(false);
          finalizeSale(finalTenders, { showPreview: true });
        });
      } else {
        queueMicrotask(() => {
          payAmountEdited.current = false;
          setPayAmount(0);
          setShowAmountZero(true);
          setPendingPayByMethod((p) => {
            const next = { ...p };
            delete next[payMethod];
            return next;
          });
          toast({
            title: `${payMethod} added`,
            description: `Paid ${money(tenderAmt)}. Remaining ${money(remaining)} — choose another method.`,
          });
        });
      }

      return nextTenders;
    });
  }

  function completeSale() {
    openPayment("Cash");
  }

  const pageNumbers = useMemo(() => {
    if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i + 1);
    const pages: (number | "…")[] = [1, 2, 3, 4, 5];
    if (totalPages > 6) pages.push("…", totalPages);
    return pages;
  }, [totalPages]);

  const tabs: { id: CatalogTab; label: string }[] = [
    { id: "all", label: "All Items" },
    { id: "category", label: "Category" },
    { id: "favourites", label: "Favourites" },
  ];

  const filteredSales = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    if (!q) return salesList;
    return salesList.filter(
      (s) =>
        s.posNumber.toLowerCase().includes(q) ||
        paymentsLabel(s.payments).toLowerCase().includes(q) ||
        s.items.some((i) => i.name.toLowerCase().includes(q) || i.code.toLowerCase().includes(q)),
    );
  }, [salesList, listSearch]);

  const { page: salesPage, setPage: setSalesPage, totalPages: salesTotalPages, paginatedItems: paginatedSales } = usePagination(filteredSales);

  if (mode === "list") {
    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#2563EB]">
              {invoicePos ? "Transaction History" : "Point of Sale"}
            </h1>
          </div>
          <div className={`flex flex-wrap items-center gap-2 ${invoicePos ? "ml-auto" : ""}`}>
            <Button
              type="button"
              className="h-9 min-h-9 w-auto gap-2 rounded-md bg-[#2563EB] px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-[#1D4ED8]"
              onClick={startNewPos}
            >
              <Plus className="h-4 w-4" /> Create New POS
            </Button>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            label="Total Sales"
            value={money(listStats.sales)}
            icon={ShoppingCart}
            iconClass="bg-[#DBEAFE] text-[#2563EB]"
          />
          <KpiCard
            label="Transactions"
            value={String(listStats.transactions)}
            icon={ShoppingBag}
            iconClass="bg-[#EDE9FE] text-[#7C3AED]"
          />
          <KpiCard
            label="Average Sale"
            value={money(listStats.avgSale)}
            icon={FileText}
            iconClass="bg-[#DCFCE7] text-[#16A34A]"
          />
          <KpiCard
            label="Items Sold"
            value={String(listStats.itemsSold)}
            icon={Tag}
            iconClass="bg-[#FFEDD5] text-[#EA580C]"
          />
        </div>

        <div className="relative max-w-md">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Search by POS number, item, or payment..."
            value={listSearch}
            onChange={(e) => setListSearch(e.target.value)}
          />
        </div>

        <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-[#F9FAFB] text-left text-xs uppercase text-[#6B7280]">
                  <th className="px-4 py-3">Receipt No.</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Items</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Cash</th>
                  <th className="px-4 py-3 text-right">NETS</th>
                  <th className="px-4 py-3 text-right">Credit Card</th>
                  <th className="px-4 py-3 text-right">PayNow</th>
                  <th className="px-4 py-3 text-right">Voucher</th>
                  <th className="px-4 py-3 text-center">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredSales.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-12 text-center text-[#6B7280]">
                      No POS sales yet. Click &quot;Create New POS&quot; to start.
                    </td>
                  </tr>
                ) : (
                  paginatedSales.map((sale) => (
                    <tr
                      key={sale.id}
                      className="border-b cursor-pointer hover:bg-[#F8FAFC]"
                      onClick={() => loadSaleForEdit(sale)}
                    >
                      <td className="px-4 py-3 font-mono font-medium">{sale.posNumber}</td>
                      <td className="px-4 py-3 text-[#4B5563]">{formatStamp(sale.createdAt)}</td>
                      <td className="px-4 py-3">{sale.itemCount}</td>
                      <td className="px-4 py-3 text-right font-medium">{money(sale.total)}</td>
                      <td className="px-4 py-3 text-right text-[#4B5563]">{paymentAmount(sale.payments, "Cash")}</td>
                      <td className="px-4 py-3 text-right text-[#4B5563]">{paymentAmount(sale.payments, "NETS")}</td>
                      <td className="px-4 py-3 text-right text-[#4B5563]">{paymentAmount(sale.payments, "Credit Card")}</td>
                      <td className="px-4 py-3 text-right text-[#4B5563]">{paymentAmount(sale.payments, "PayNow")}</td>
                      <td className="px-4 py-3 text-right text-[#4B5563]">{paymentAmount(sale.payments, "Voucher")}</td>
                      <td className="px-4 py-3 text-center">
                        <Badge className="bg-emerald-600 hover:bg-emerald-700">Paid</Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="flex justify-end gap-1 text-[#6B7280]">
                          <Pencil className="h-4 w-4" />
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <ListPagination page={salesPage} totalPages={salesTotalPages} onPageChange={setSalesPage} />
          </div>
        </div>


      </div>
    );
  }

  return (
    <div className={cn(
      "flex flex-col",
      isSupermarket || isRestaurant || isElectronics
        ? "-mx-4 mt-4 h-[calc(100dvh-8.75rem)] min-h-0 overflow-hidden px-4 md:-mx-6 md:h-[calc(100dvh-9.75rem)] xl:-mx-8 xl:h-[calc(100dvh-10.75rem)]"
        : "-mx-4 -mb-6 min-h-[calc(100vh-4rem)] px-4 pb-0 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8",
    )}>
      <div className={cn("flex flex-col gap-4", isSupermarket || isRestaurant || isElectronics ? "min-h-0 flex-1 pb-1" : "flex-1 py-4")}>
        <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-9 w-9 shrink-0"
              onClick={() => {
                setEditingSale(null);
                clearCart();
                setSalesPerson(posEmployee?.name || linkedSalesPerson?.name || "");
                setMode("list");
              }}
              aria-label="Back to POS"
            >
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <h1 className="truncate text-2xl font-bold tracking-tight text-[#2563EB]">
              {editingSale ? `Edit ${editingSale.posNumber}` : "Create New POS"}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {editingSale && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" variant="destructive" size="icon" className="shrink-0" title="Delete">
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete this POS sale?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This will permanently delete <strong>{editingSale.posNumber}</strong>. This cannot be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      className="bg-red-600 hover:bg-red-700"
                      onClick={deleteEditingSale}
                    >
                      Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}

            <Button
              type="button"
              variant="outline"
              className="h-9 gap-2"
              onClick={() => {
                setEditingSale(null);
                clearCart();
                setSalesPerson(posEmployee?.name || linkedSalesPerson?.name || "");
                setMode("list");
              }}
            >
              <FileText className="h-4 w-4" /> Transaction History
            </Button>
            {(isSupermarket || isRestaurant || isElectronics) && (
              <form
                onSubmit={handleBarcodeSubmit}
                className="flex h-9 w-[320px] items-center gap-2 rounded-lg border border-[#D6DEEA] bg-white px-3"
              >
                <Barcode className="h-4 w-4 shrink-0 text-[#2563EB]" />
                <input
                  ref={barcodeInputRef}
                  type="text"
                  value={barcodeInput}
                  onChange={(e) => setBarcodeInput(e.target.value)}
                  placeholder="Scan Barcode"
                  autoComplete="off"
                  className="h-full min-w-0 flex-1 border-0 bg-transparent text-sm text-[#111827] outline-none placeholder:text-[#9CA3AF] focus:ring-0"
                />
              </form>
            )}
            {!isRetail && !isSupermarket && !isRestaurant && !isElectronics && !isPharmacy && (
            <form
              onSubmit={handleBarcodeSubmit}
              className="flex h-9 w-full max-w-[360px] items-center gap-1.5 rounded-lg border border-[#2563EB] bg-white px-2 shadow-sm sm:w-[340px]"
            >
              <Barcode className="h-4 w-4 shrink-0 text-[#2563EB]" />
              <input
                ref={barcodeInputRef}
                type="text"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="Scan barcode"
                autoComplete="off"
                className="h-full min-w-0 flex-1 border-0 bg-transparent font-mono text-xs text-[#111827] outline-none placeholder:text-[#9CA3AF] focus:ring-0"
              />
              <button
                type="submit"
                disabled={!barcodeInput.trim()}
                className="h-7 shrink-0 rounded-md bg-[#2563EB] px-2.5 text-[11px] font-semibold leading-none text-white hover:bg-[#1D4ED8] disabled:cursor-not-allowed disabled:bg-[#93C5FD] disabled:text-white/80"
              >
                Scan / Add
              </button>
            </form>
            )}
          </div>
        </div>

        {invoicePos ? (
          <div className="space-y-4">
            <section className="rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-sm">
              <h2 className="mb-4 text-base font-semibold text-[#111827]">Invoice Information</h2>
              <div className="grid gap-4 md:grid-cols-4">
                <label className="space-y-1.5 text-sm text-[#6B7280]">
                  Invoice Type
                  <Select value={invoiceType} onValueChange={(value) => setInvoiceType(value === "Non GST" ? "Non GST" : "GST")}>
                    <SelectTrigger className="h-10">
                      <SelectValue placeholder="GST" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="GST">GST</SelectItem>
                      <SelectItem value="Non GST">Non GST</SelectItem>
                    </SelectContent>
                  </Select>
                </label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">
                  Invoice No
                  <Input className="h-10" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />
                </label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">
                  Date
                  <SimpleDatePicker date={invoiceDate} setDate={(date) => setInvoiceDate(date ?? null)} />
                </label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">
                  Due Date
                  <SimpleDatePicker date={dueDate} setDate={(date) => setDueDate(date ?? null)} />
                </label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">
                  Contact No
                  <Input className="h-10" value={contactNo} onChange={(e) => setContactNo(e.target.value)} />
                </label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">
                  Customer
                  {billTo === "cash" ? (
                    <Input className="h-10" value="Cash" readOnly />
                  ) : (
                    <Select value={selectedCustomerId} onValueChange={applyRetailCustomer}>
                      <SelectTrigger className="h-10">
                        <SelectValue placeholder="Select customer" />
                      </SelectTrigger>
                      <SelectContent>
                        {retailCustomers.map((customer) => (
                          <SelectItem key={customer.id} value={String(customer.id)}>{customer.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  {billTo === "customer" && selectedCustomerId ? (
                    <p className="text-xs text-[#2563EB]">
                      Credit limit: {customerCreditLimit == null ? "Not set" : money(customerCreditLimit)}
                    </p>
                  ) : null}
                </label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">
                  Address
                  <Input className="h-10" value={customerAddress} onChange={(e) => setCustomerAddress(e.target.value)} />
                </label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">
                  Customer GST
                  <Input className="h-10" value={customerGst} onChange={(e) => setCustomerGst(e.target.value)} />
                </label>
              </div>
              <div className="mt-4 flex items-center gap-6 text-sm text-[#374151]">
                <span>Bill To</span>
                <label className="inline-flex items-center gap-2">
                  <input type="radio" name="bill-to" checked={billTo === "cash"} onChange={chooseCashAccount} />
                  Cash A/C
                </label>
                <label className="inline-flex items-center gap-2">
                  <input type="radio" name="bill-to" checked={billTo === "customer"} onChange={chooseCustomerAccount} />
                  Customer A/C
                </label>
              </div>
            </section>

            <section
              className="rounded-xl border border-[#E5E7EB] bg-white p-5 shadow-sm"
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !retailDraft) return;
                e.preventDefault();
                commitRetailItem();
              }}
            >
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-base font-semibold text-[#111827]">Particulars</h2>
                <Button type="button" className="h-9 gap-1 rounded-lg bg-[#2563EB] hover:bg-[#1D4ED8]" onClick={commitRetailItem}>
                  <Plus className="h-4 w-4" /> Add Item
                </Button>
              </div>
              <p className="mb-1.5 text-sm text-[#6B7280]">Item Code</p>
              <div className="flex flex-wrap items-center gap-3">
                <Input
                  value={retailItemQuery}
                  onChange={(e) => setRetailItemQuery(e.target.value)}
                  placeholder="Search or select item"
                  className="h-10 max-w-xl flex-1"
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      e.stopPropagation();
                      fillRetailFromCode();
                    }
                  }}
                />
                <button type="button" className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#2563EB] text-[#2563EB]" onClick={fillRetailFromCode} aria-label="Scan item">
                  <Barcode className="h-4 w-4" />
                </button>
                <label className="inline-flex items-center gap-2 text-sm text-[#374151]">
                  <input type="radio" name="pick-mode" checked={retailPickMode === "tag"} onChange={() => setRetailPickMode("tag")} />
                  Item Tag
                </label>
                <label className="inline-flex items-center gap-2 text-sm text-[#374151]">
                  <input type="radio" name="pick-mode" checked={retailPickMode === "code"} onChange={() => setRetailPickMode("code")} />
                  Item Code
                </label>
              </div>
              <div className="mt-4 grid gap-3 md:grid-cols-5">
                <label className="space-y-1.5 text-sm text-[#6B7280]">Item Name<Input className="h-10" value={retailDraft?.name || ""} onChange={(e) => setRetailDraft((prev) => prev ? { ...prev, name: e.target.value } : prev)} /></label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">Unit<Input className="h-10" value={retailDraft?.unit || ""} onChange={(e) => setRetailDraft((prev) => prev ? { ...prev, unit: e.target.value } : prev)} /></label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">Quantity<Input className="h-10" value={retailDraft?.qty || ""} onChange={(e) => setRetailDraft((prev) => prev ? { ...prev, qty: e.target.value } : prev)} /></label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">Sale Price<Input className="h-10" value={retailDraft?.salePrice || ""} onChange={(e) => setRetailDraft((prev) => prev ? { ...prev, salePrice: e.target.value } : prev)} /></label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">Disc (%)<Input className="h-10" value={retailDraft?.disc || ""} onChange={(e) => setRetailDraft((prev) => prev ? { ...prev, disc: e.target.value } : prev)} /></label>
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-6">
                <label className="space-y-1.5 text-sm text-[#6B7280]">GST<Input className="h-10" value={invoiceType === "Non GST" ? "0" : (retailDraft?.tax || "")} onChange={(e) => setRetailDraft((prev) => prev ? { ...prev, tax: e.target.value } : prev)} readOnly={invoiceType === "Non GST"} /></label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">GST value<Input className="h-10" readOnly value={retailDraft ? (() => {
                  const taxableLine = (Number(retailDraft.salePrice) || 0) * (1 - (Number(retailDraft.disc) || 0) / 100) * (Number(retailDraft.qty) || 0);
                  const rate = invoiceType === "Non GST" ? 0 : (Number(retailDraft.tax) || 0);
                  return roundMoney(taxableLine * (rate / 100)).toFixed(2);
                })() : ""} /></label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">Total value<Input className="h-10" readOnly value={retailDraft ? (() => {
                  const taxableLine = (Number(retailDraft.salePrice) || 0) * (1 - (Number(retailDraft.disc) || 0) / 100) * (Number(retailDraft.qty) || 0);
                  const rate = invoiceType === "Non GST" ? 0 : (Number(retailDraft.tax) || 0);
                  return roundMoney(taxableLine + taxableLine * (rate / 100)).toFixed(2);
                })() : ""} /></label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">Batch No<Input className="h-10" value={retailDraft?.batchNo || ""} onChange={(e) => setRetailDraft((prev) => prev ? { ...prev, batchNo: e.target.value } : prev)} /></label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">Expiry<Input className="h-10" value={retailDraft?.expiry || ""} onChange={(e) => setRetailDraft((prev) => prev ? { ...prev, expiry: e.target.value } : prev)} /></label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">Manufacturing<Input className="h-10" value={retailDraft?.manufacturing || ""} onChange={(e) => setRetailDraft((prev) => prev ? { ...prev, manufacturing: e.target.value } : prev)} /></label>
              </div>
              <div className="mt-3 grid items-end gap-3 md:grid-cols-[1fr_150px]">
                <label className="space-y-1.5 text-sm text-[#6B7280]">Item Description<Input className="h-10" value={retailDraft?.description || ""} onChange={(e) => setRetailDraft((prev) => prev ? { ...prev, description: e.target.value } : prev)} /></label>
                <label className="space-y-1.5 text-sm text-[#6B7280]">Counter No<Input className="h-10" value={retailDraft?.counterNo || ""} onChange={(e) => setRetailDraft((prev) => prev ? { ...prev, counterNo: e.target.value } : prev)} /></label>
              </div>
            </section>

            <div className="overflow-hidden rounded-xl border border-[#E5E7EB] bg-white">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#2563EB] text-left text-xs text-white">
                    {["S.No", "Item Name", "Tag", "Quantity", "Unit", "Unit Price", "Disc (%)", "Tax (%)", "Cess (%)", "Net Price", "Amount Before Tax", ""].map((col, colIndex) => (
                      <th key={`${col}-${colIndex}`} className="px-3 py-2.5 font-medium">{col}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {cart.length === 0 ? (
                    <tr>
                      <td colSpan={12} className="px-3 py-8 text-center text-[#6B7280]">Add an item to start this sale.</td>
                    </tr>
                  ) : cart.map((line, index) => {
                    const amount = lineAmount(line);
                    const disc = Number(line.discPct) || 0;
                    const net = (Number(line.unitPrice) || 0) * (1 - disc / 100);
                    return (
                      <tr key={line.key} className="border-b border-[#E5E7EB] text-[#111827]">
                        <td className="px-3 py-2.5">{index + 1}</td>
                        <td className="px-3 py-2.5">{line.name}</td>
                        <td className="px-3 py-2.5">{line.tag || "—"}</td>
                        <td className="px-3 py-2.5">{line.qty}</td>
                        <td className="px-3 py-2.5">{line.unit || "PCS"}</td>
                        <td className="px-3 py-2.5">{line.unitPrice.toFixed(2)}</td>
                        <td className="px-3 py-2.5">{disc}</td>
                        <td className="px-3 py-2.5">{line.taxPct ?? gstRate}</td>
                        <td className="px-3 py-2.5">{line.cessPct ?? "—"}</td>
                        <td className="px-3 py-2.5">{net.toFixed(2)}</td>
                        <td className="px-3 py-2.5">{amount.toFixed(2)}</td>
                        <td className="px-3 py-2.5 text-right">
                          <button type="button" className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#DC2626] hover:bg-[#FEF2F2]" onClick={() => removeLine(line.key)} aria-label={`Remove ${line.name}`}>
                            <X className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="flex items-end justify-between gap-4">
              <Button
                type="button"
                variant="outline"
                className="h-12 gap-2 rounded-xl"
                onClick={() => {
                  setEditingSale(null);
                  clearCart();
                  setMode("list");
                }}
              >
                <X className="h-4 w-4" /> Cancel Voucher
              </Button>
              <div className="flex w-full max-w-[320px] flex-col gap-3">
                <div className="rounded-xl border border-[#E5E7EB] bg-white px-5 py-4 text-sm">
                  {[
                    ["Subtotal", money(subtotal)],
                    ["Discount", money(discountAmt)],
                    ["Taxable amount", money(taxable)],
                    [`${taxLabel}`, money(gstAmt)],
                    ...(cessAmt > 0 ? [["Cess", money(cessAmt)] as [string, string]] : []),
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-center justify-between border-b border-[#F3F4F6] py-2.5 text-[#374151]">
                      <span>{label}</span>
                      <span>{value}</span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between py-3 text-base font-semibold text-[#111827]">
                    <span>Total Amount</span>
                    <span>{money(total)}</span>
                  </div>
                </div>
                <Button type="button" className="h-14 rounded-xl bg-[#2563EB] text-lg font-semibold hover:bg-[#1D4ED8]" onClick={completeSale}>
                  Pay {money(balanceDue > 0 && balanceDue < total ? balanceDue : total)}
                </Button>
              </div>
            </div>
          </div>
        ) : null}

        {isSupermarket ? (
          <div className="grid min-h-0 flex-1 items-stretch gap-4 xl:grid-cols-[minmax(0,1fr)_360px] xl:grid-rows-[minmax(0,1fr)]">
            <section className="flex h-full min-h-0 flex-col gap-5 overflow-hidden rounded-2xl border border-[#E6EAF0] bg-white p-6">
              <div className="flex shrink-0 flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-[#111827]">Products</h2>
                  <p className="mt-0.5 text-sm text-[#9CA3AF]">Browse and add items to the cart</p>
                </div>
              </div>
              {isLoading ? (
                <div className="grid min-h-0 flex-1 content-start justify-start gap-4 overflow-y-auto [grid-template-columns:repeat(auto-fill,136px)]">
                  {Array.from({ length: 8 }).map((_, index) => (
                    <div key={index} className="h-44 animate-pulse rounded-2xl bg-[#F3F4F6]" />
                  ))}
                </div>
              ) : supermarketProducts.length === 0 ? (
                <p className="flex flex-1 items-center justify-center text-sm text-[#6B7280]">No products found.</p>
              ) : (
                <div className="grid min-h-0 flex-1 content-start justify-start gap-4 overflow-y-auto [grid-template-columns:repeat(auto-fill,136px)]">
                  {supermarketProducts.map((product) => (
                    <button
                      key={product.key}
                      type="button"
                      onClick={() => requestAddProduct(product)}
                      className="w-[136px] overflow-hidden rounded-2xl border border-[#E8ECF1] bg-white text-left transition hover:border-[#BFDBFE] hover:shadow-sm"
                    >
                      <div className="flex h-24 items-center justify-center bg-white px-2 pt-2">
                        {product.imageUrl ? (
                          <img src={product.imageUrl} alt={product.name} className="h-full w-full object-contain" />
                        ) : (
                          <Package className="h-10 w-10 text-[#CBD5E1]" />
                        )}
                      </div>
                      <div className="space-y-0.5 px-3 pb-3 pt-2">
                        {product.brand ? (
                          <p className="truncate text-xs text-[#9CA3AF]">{product.brand}</p>
                        ) : null}
                        <p className="line-clamp-2 min-h-[2.5rem] text-sm font-medium leading-5 text-[#111827]">{product.name}</p>
                        <p className="pt-1 text-sm font-semibold text-[#2563EB]">
                          {money(product.unitPrice)}
                          {product.isWeightBased ? <span className="font-medium">/{product.uom || "kg"}</span> : null}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            <section className="flex h-full min-h-0 flex-col rounded-2xl border border-[#E6EAF0] bg-white p-4 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-[#111827]">Cart</h2>
                <span className="rounded-full bg-[#E8F1FF] px-2.5 py-1 text-xs font-medium text-[#2563EB]">
                  {cart.reduce((count, line) => count + (line.isWeightBased ? 1 : Number(line.qty) || 0), 0)} Items
                </span>
              </div>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
                {cart.length === 0 ? (
                  <p className="flex h-full items-center justify-center text-center text-sm text-[#6B7280]">Tap a product to add it here.</p>
                ) : cart.map((line) => {
                  const image = products.find((product) => product.stockItemId === line.id)?.imageUrl;
                  return (
                    <div key={line.key} className="flex items-center gap-3 rounded-2xl border border-[#EEF1F5] p-2.5">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#F8FAFC]">
                        {image ? <img src={image} alt="" className="h-full w-full object-contain" /> : <Package className="h-5 w-5 text-[#CBD5E1]" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[#111827]">{line.name}</p>
                        <p className="text-xs text-[#9CA3AF]">
                          {money(line.unitPrice)}
                          {line.isWeightBased ? ` / ${line.unit || "kg"}` : ""}
                        </p>
                      </div>
                      <div className="flex h-8 items-center rounded-lg border border-[#E5E7EB] bg-white">
                        <button type="button" className="flex h-8 w-7 items-center justify-center text-[#6B7280]" onClick={() => updateQty(line.key, line.qty - 1, true)} aria-label="Decrease quantity">
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-5 text-center text-sm text-[#111827]">{line.isWeightBased ? (line.weight || 0).toFixed(2) : line.qty}</span>
                        <button type="button" className="flex h-8 w-7 items-center justify-center text-[#6B7280]" onClick={() => updateQty(line.key, line.qty + 1)} aria-label="Increase quantity">
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#EF4444] hover:bg-[#FEF2F2]"
                        onClick={() => removeLine(line.key)}
                        aria-label={`Remove ${line.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="mt-4 rounded-2xl border border-[#E8ECF1] bg-white px-4 py-3 text-sm text-[#6B7280]">
                <div className="flex items-center justify-between py-2">
                  <span>Subtotal</span>
                  <span className="font-medium text-[#111827]">{money(subtotal)}</span>
                </div>
                <div className="py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="shrink-0">Discount</span>
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Select value={discountType} onValueChange={setDiscountType}>
                        <SelectTrigger className="h-8 w-[92px] shrink-0 px-2 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="manual">Manual</SelectItem>
                          <SelectItem value="percent">Percent %</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={discount || ""}
                        onChange={(e) => setDiscount(parseFloat(e.target.value) || 0)}
                        className="h-8 w-14 shrink-0 px-1 text-right text-xs [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        placeholder="0.00"
                      />
                    </div>
                  </div>
                  <p className="mt-1 text-right text-xs font-medium text-[#16A34A]">– {money(discountAmt)}</p>
                </div>
                <div className="flex items-center justify-between py-2">
                  <span>Total Sales Tax</span>
                  <span className="font-medium text-[#111827]">{money(gstAmt)}</span>
                </div>
                <div className="mt-1 flex items-center justify-between border-t border-[#E5E7EB] pt-3 text-base font-semibold text-[#111827]">
                  <span>Total Amount</span>
                  <span className="text-lg">{money(total)}</span>
                </div>
              </div>
              <Button type="button" className="mt-4 h-12 w-full rounded-xl bg-[#2563EB] text-base font-semibold hover:bg-[#1D4ED8]" onClick={completeSale}>
                Pay Now
              </Button>
            </section>
          </div>
        ) : null}

        {!invoicePos && !isSupermarket && (
        <div className={cn(
          "grid gap-4",
          isRestaurant || isElectronics || isPharmacy
            ? "min-h-0 flex-1 items-stretch xl:grid-cols-[minmax(0,1fr)_360px] xl:grid-rows-[minmax(0,1fr)]"
            : "xl:grid-cols-[minmax(0,1.65fr)_minmax(340px,1fr)]",
        )}>
          {/* Catalog */}
          <div className={cn(
            "flex flex-col rounded-xl border border-[#E5E7EB] bg-white shadow-sm",
            isRestaurant || isElectronics || isPharmacy ? "h-full min-h-0 overflow-hidden" : "min-h-[560px]",
          )}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] p-4">
              <div className="flex flex-wrap gap-1.5">
                {tabs.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTab(t.id)}
                    className={cn(
                      "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                      tab === t.id
                        ? "bg-[#2563EB] text-white shadow-sm"
                        : "bg-transparent text-[#4B5563] hover:bg-[#F3F4F6]",
                    )}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <div className="relative min-w-[180px] flex-1 sm:max-w-xs sm:flex-none">
                <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9CA3AF]" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search items..."
                  className="h-8 pl-8 text-sm"
                />
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              {isLoading ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                  {Array.from({ length: 10 }).map((_, i) => (
                    <div key={i} className="h-24 animate-pulse rounded-lg bg-[#F3F4F6]" />
                  ))}
                </div>
              ) : pageRows.length === 0 ? (
                <div className="flex h-48 flex-col items-center justify-center text-sm text-[#6B7280]">
                  <PackageEmpty />
                  <p className="mt-2">No stock items found. Add products in Stock Items.</p>
                </div>
              ) : (
                <div className={cn(
                  "grid gap-4",
                  isRestaurant
                    ? "content-start justify-start [grid-template-columns:repeat(auto-fill,220px)]"
                    : isElectronics
                      ? "grid-cols-1 content-start gap-3 sm:grid-cols-2 xl:grid-cols-3"
                      : isPharmacy
                        ? "grid-cols-1 content-start gap-3 sm:grid-cols-2 xl:grid-cols-3"
                        : "grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5",
                )}>
                  {pageRows.map((p) => isRestaurant ? (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => requestAddProduct(p)}
                      className="w-[220px] overflow-hidden rounded-2xl border border-[#E8ECF1] bg-white text-left"
                    >
                      <div className="relative h-24 w-full bg-[#F3F4F6]">
                        {p.imageUrl ? (
                          <img src={p.imageUrl} alt={p.name} className="h-full w-full object-cover" />
                        ) : (
                          <div className="flex h-full items-center justify-center">
                            <Package className="h-10 w-10 text-[#CBD5E1]" />
                          </div>
                        )}
                      </div>
                      <div className="p-3">
                        <p className="line-clamp-1 text-sm font-semibold text-[#111827]">{p.name}</p>
                        <p className="mt-0.5 line-clamp-1 text-xs text-[#6B7280]">
                          {[p.category, p.brand || p.description].filter(Boolean).join(" · ") || p.uom}
                        </p>
                        <p className="mt-3 text-base font-semibold text-[#111827]">
                          {p.isWeightBased && p.packFactor
                            ? money(amountFromWeight(p.packFactor, p.unitPrice))
                            : money(p.unitPrice)}
                        </p>
                      </div>
                    </button>
                  ) : isElectronics ? (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => requestAddProduct(p)}
                      className="overflow-hidden rounded-2xl border border-[#E8ECF1] bg-white text-left"
                    >
                      <div className="flex h-32 items-center justify-center bg-[#EEF2F6] px-3">
                        {p.imageUrl ? (
                          <img src={p.imageUrl} alt={p.name} className="h-full w-full object-contain" />
                        ) : (
                          <Package className="h-12 w-12 text-[#CBD5E1]" />
                        )}
                      </div>
                      <div className="px-4 pb-4 pt-3">
                        <p className="line-clamp-2 text-sm font-semibold text-[#111827]">{p.name}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-[#6B7280]">
                          {[p.description, p.brand].filter(Boolean).join(" · ") || p.category || p.uom}
                        </p>
                        <p className="mt-1 text-xs font-medium text-[#16A34A]">
                          {p.stockQty.toLocaleString("en-SG", { maximumFractionDigits: 3 })} in stock
                          {p.stockGroup ? ` · ${p.stockGroup}` : ""}
                        </p>
                        <p className="mt-2 text-lg font-bold text-[#111827]">
                          {p.isWeightBased && p.packFactor
                            ? money(amountFromWeight(p.packFactor, p.unitPrice))
                            : money(p.unitPrice)}
                        </p>
                      </div>
                    </button>
                  ) : isPharmacy ? (
                    (() => {
                      const out = p.stockQty <= 0;
                      const low = !out && p.stockQty <= 10;
                      const qtyLabel = p.stockQty.toLocaleString("en-SG", { maximumFractionDigits: 3 });
                      return (
                        <div
                          key={p.key}
                          role="button"
                          tabIndex={out ? -1 : 0}
                          onClick={() => { if (!out) requestAddProduct(p); }}
                          onKeyDown={(e) => {
                            if (!out && (e.key === "Enter" || e.key === " ")) {
                              e.preventDefault();
                              requestAddProduct(p);
                            }
                          }}
                          className={cn(
                            "flex flex-col overflow-hidden rounded-2xl border border-[#E4E7EC] bg-white text-left",
                            out ? "opacity-60" : "cursor-pointer",
                          )}
                        >
                          <div className="flex h-28 items-center justify-center bg-[#F6F4F1] px-3">
                            {p.imageUrl ? (
                              <img src={p.imageUrl} alt={p.name} className="h-full w-full object-contain" />
                            ) : (
                              <Package className="h-10 w-10 text-[#CBD5E1]" />
                            )}
                          </div>
                          <div className="flex flex-1 flex-col px-3 pb-3 pt-2.5">
                            <p className="line-clamp-1 text-sm font-semibold text-[#111827]">{p.name}</p>
                            <p className="mt-0.5 line-clamp-1 text-xs text-[#6B7280]">
                              {[p.description, p.brand, p.uom].filter(Boolean).join(" · ") || p.category || p.uom}
                            </p>
                            <p className={cn(
                              "mt-1.5 inline-flex items-center gap-1.5 text-xs font-medium",
                              out ? "text-[#9CA3AF]" : low ? "text-[#D97706]" : "text-[#16A34A]",
                            )}>
                              <span className={cn("h-1.5 w-1.5 rounded-full", out ? "bg-[#9CA3AF]" : low ? "bg-[#D97706]" : "bg-[#16A34A]")} />
                              {out ? "Out of stock" : low ? `${qtyLabel} in stock · Low stock` : `${qtyLabel} in stock`}
                            </p>
                            <div className="mt-3">
                              <p className="text-base font-bold text-[#111827]">
                                {p.isWeightBased && p.packFactor
                                  ? money(amountFromWeight(p.packFactor, p.unitPrice))
                                  : money(p.unitPrice)}
                              </p>
                            </div>
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => requestAddProduct(p)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        setFavourites((prev) => {
                          const next = prev.includes(p.stockItemId)
                            ? prev.filter((x) => x !== p.stockItemId)
                            : [...prev, p.stockItemId];
                          try {
                            localStorage.setItem("pos-favourites", JSON.stringify(next));
                          } catch {
                            // ignore
                          }
                          return next;
                        });
                      }}
                      className="overflow-hidden rounded-lg border border-[#E5E7EB] bg-white text-left transition hover:border-[#93C5FD] hover:shadow-sm"
                    >
                      <div className="flex h-28 w-full items-center justify-center bg-[#F8FAFC]">
                        {p.imageUrl ? (
                          <img
                            src={p.imageUrl}
                            alt={p.name}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Package className="h-10 w-10 text-[#CBD5E1]" />
                        )}
                      </div>
                      <div className="p-3">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#2563EB]">
                          {p.code}
                        </p>
                        <p className="mt-1 line-clamp-2 text-sm font-medium text-[#111827]">{p.name}</p>
                        {p.subUomLabel ? (
                          <p className="mt-0.5 text-[11px] font-semibold text-[#2563EB]">{p.subUomLabel}</p>
                        ) : null}
                        <p className="mt-1.5 text-[11px] text-[#6B7280]">
                          Cost{" "}
                          {money(
                            p.isWeightBased && p.packFactor
                              ? roundMoney(p.purchasePrice * p.packFactor)
                              : p.purchasePrice,
                          )}
                          <span className="mx-1 text-[#D1D5DB]">·</span>
                          Qty {p.stockQty.toLocaleString("en-SG", { maximumFractionDigits: 3 })} {p.uom}
                        </p>
                        <p className="mt-1 text-sm font-bold text-[#111827]">
                          {p.isWeightBased && p.packFactor
                            ? money(amountFromWeight(p.packFactor, p.unitPrice))
                            : money(p.unitPrice)}
                          {p.isWeightBased && !p.packFactor ? (
                            <span className="text-xs font-medium text-[#6B7280]"> /KG</span>
                          ) : null}
                        </p>
                        {p.isWeightBased && p.packFactor ? (
                          <p className="mt-0.5 text-[10px] text-[#6B7280]">
                            {p.packFactor.toFixed(3)} KG × {money(p.unitPrice)}/KG
                          </p>
                        ) : p.isWeightBased ? (
                          <p className="mt-0.5 text-[10px] font-medium text-[#2563EB]">Weight based</p>
                        ) : null}
                      </div>
                    </button>
                  )
                  )}
                </div>
              )}
            </div>

            <div className="mt-auto flex flex-col gap-3 border-t border-[#E5E7EB] px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-[#6B7280]">
                Showing {showingFrom} to {showingTo} of {filtered.length} items
              </p>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={currentPage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-md border border-[#E5E7EB] p-1.5 text-[#6B7280] disabled:opacity-40"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                {pageNumbers.map((n, idx) =>
                  n === "…" ? (
                    <span key={`e-${idx}`} className="px-1 text-xs text-[#9CA3AF]">
                      …
                    </span>
                  ) : (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setPage(n)}
                      className={cn(
                        "min-w-8 rounded-md px-2 py-1 text-xs font-medium",
                        n === currentPage
                          ? "bg-[#2563EB] text-white"
                          : "border border-[#E5E7EB] text-[#4B5563] hover:bg-[#F9FAFB]",
                      )}
                    >
                      {n}
                    </button>
                  ),
                )}
                <button
                  type="button"
                  disabled={currentPage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="rounded-md border border-[#E5E7EB] p-1.5 text-[#6B7280] disabled:opacity-40"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          {isRestaurant || isElectronics || isPharmacy ? (
            <section className="flex h-full min-h-0 flex-col rounded-2xl border border-[#E6EAF0] bg-white p-4 shadow-sm">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="text-lg font-semibold text-[#111827]">Cart</h2>
                <span className="rounded-full bg-[#E8F1FF] px-2.5 py-1 text-xs font-medium text-[#2563EB]">
                  {cart.reduce((count, line) => count + (line.isWeightBased ? 1 : Number(line.qty) || 0), 0)} Items
                </span>
              </div>
              <div className="min-h-0 flex-1 space-y-3 overflow-y-auto">
                {cart.length === 0 ? (
                  <p className="flex h-full items-center justify-center text-center text-sm text-[#6B7280]">Tap a product to add it here.</p>
                ) : cart.map((line) => {
                  const image = products.find((product) => product.stockItemId === line.id)?.imageUrl;
                  return (
                    <div key={line.key} className="flex items-center gap-3 rounded-2xl border border-[#EEF1F5] p-2.5">
                      <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#F8FAFC]">
                        {image ? <img src={image} alt="" className="h-full w-full object-contain" /> : <Package className="h-5 w-5 text-[#CBD5E1]" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-[#111827]">{line.name}</p>
                        <p className="text-xs text-[#9CA3AF]">
                          {money(line.unitPrice)}
                          {line.isWeightBased ? ` / ${line.unit || "kg"}` : ""}
                        </p>
                      </div>
                      <div className="flex h-8 items-center rounded-lg border border-[#E5E7EB] bg-white">
                        <button type="button" className="flex h-8 w-7 items-center justify-center text-[#6B7280]" onClick={() => updateQty(line.key, line.qty - 1, true)} aria-label="Decrease quantity">
                          <Minus className="h-3.5 w-3.5" />
                        </button>
                        <span className="w-5 text-center text-sm text-[#111827]">{line.isWeightBased ? (line.weight || 0).toFixed(2) : line.qty}</span>
                        <button type="button" className="flex h-8 w-7 items-center justify-center text-[#6B7280]" onClick={() => updateQty(line.key, line.qty + 1)} aria-label="Increase quantity">
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <button
                        type="button"
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#EF4444] hover:bg-[#FEF2F2]"
                        onClick={() => removeLine(line.key)}
                        aria-label={`Remove ${line.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
              <div className="mt-4 rounded-2xl border border-[#E8ECF1] bg-white px-4 py-3 text-sm text-[#6B7280]">
                <div className="flex items-center justify-between py-2">
                  <span>Subtotal</span>
                  <span className="font-medium text-[#111827]">{money(subtotal)}</span>
                </div>
                <div className="py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="shrink-0">Discount</span>
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Select value={discountType} onValueChange={setDiscountType}>
                        <SelectTrigger className="h-8 w-[92px] shrink-0 px-2 text-xs">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="manual">Manual</SelectItem>
                          <SelectItem value="percent">Percent %</SelectItem>
                        </SelectContent>
                      </Select>
                      <Input
                        type="number"
                        min={0}
                        step="0.01"
                        value={discount || ""}
                        onChange={(e) => setDiscount(parseFloat(e.target.value) || 0)}
                        className="h-8 w-14 shrink-0 px-1 text-right text-xs [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                        placeholder="0.00"
                      />
                    </div>
                  </div>
                  <p className="mt-1 text-right text-xs font-medium text-[#16A34A]">– {money(discountAmt)}</p>
                </div>
                <div className="flex items-center justify-between py-2">
                  <span>Total Sales Tax</span>
                  <span className="font-medium text-[#111827]">{money(gstAmt)}</span>
                </div>
                <div className="mt-1 flex items-center justify-between border-t border-[#E5E7EB] pt-3 text-base font-semibold text-[#111827]">
                  <span>Total Amount</span>
                  <span className="text-lg">{money(total)}</span>
                </div>
              </div>
              <Button type="button" className="mt-4 h-12 w-full rounded-xl bg-[#2563EB] text-base font-semibold hover:bg-[#1D4ED8]" onClick={completeSale}>
                Pay Now
              </Button>
            </section>
          ) : (
          <div className="flex min-h-0 flex-col self-start rounded-xl border border-[#E5E7EB] bg-white shadow-sm">
            <div className="flex items-center justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3">
              <h2 className="text-base font-semibold text-[#111827]">Current Sale</h2>
            </div>

            <div className="grid grid-cols-[1fr_minmax(96px,auto)_64px_64px_28px] gap-2 border-b border-[#E5E7EB] px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF]">
              <span>Item</span>
              <span className="text-center">Qty / Wt</span>
              <span className="text-right">Price</span>
              <span className="text-right">Total</span>
              <span />
            </div>

            <div className="max-h-[220px] min-h-0 overflow-y-auto px-2 py-1">
              {cart.length === 0 ? (
                <div className="flex h-24 flex-col items-center justify-center text-sm text-[#9CA3AF]">
                  <ShoppingCart className="mb-2 h-7 w-7 opacity-40" />
                  Tap an item to add it here
                </div>
              ) : (
                cart.map((line) => (
                  <div
                    key={line.key}
                    className="grid grid-cols-[1fr_minmax(96px,auto)_64px_64px_28px] items-center gap-2 rounded-md px-2 py-2 hover:bg-[#F9FAFB]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-[#111827]">
                        {line.code} / {line.name}
                      </p>
                      {line.isWeightBased ? (
                        <p className="truncate text-[10px] text-[#2563EB]">
                          {(line.weight || 0).toFixed(3)} {line.unit || "Kg"} · {money(line.unitPrice)}/KG
                        </p>
                      ) : line.purchasePrice != null ? (
                        <p className="truncate text-[10px] text-[#9CA3AF]">
                          Cost {money(line.purchasePrice)}
                        </p>
                      ) : null}
                    </div>
                    {line.isWeightBased ? (
                      <input
                        type="number"
                        min={0.001}
                        step="0.001"
                        className="h-7 w-[5.5rem] shrink-0 rounded border border-[#E5E7EB] px-1 text-center text-xs"
                        value={line.weight != null && line.weight > 0 ? line.weight : ""}
                        title="Weight in KG"
                        onChange={(e) => {
                          const raw = e.target.value;
                          const w = raw === "" ? 0 : parseFloat(raw);
                          setCart((prev) =>
                            prev.map((l) =>
                              l.key === line.key
                                ? { ...l, weight: Number.isFinite(w) ? Math.max(0, Math.round(w * 1000) / 1000) : 0, qty: 1 }
                                : l,
                            ),
                          );
                        }}
                        onBlur={() => {
                          setCart((prev) => prev.filter((l) => !(l.key === line.key && l.isWeightBased && !(Number(l.weight) > 0))));
                        }}
                      />
                    ) : (
                      <div className="flex shrink-0 items-center justify-center gap-0.5">
                        <button
                          type="button"
                          className="shrink-0 rounded border border-[#E5E7EB] p-0.5 text-[#6B7280] hover:bg-white"
                          onClick={() => updateQty(line.key, line.qty - 1, true)}
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <input
                          className="h-7 w-11 min-w-[2.75rem] shrink-0 rounded border border-[#E5E7EB] px-1 text-center text-xs [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                          value={line.qty > 0 ? line.qty : ""}
                          onChange={(e) => {
                            const raw = e.target.value;
                            if (raw === "") {
                              updateQty(line.key, 0);
                              return;
                            }
                            const n = parseInt(raw, 10);
                            if (!Number.isNaN(n)) updateQty(line.key, n);
                          }}
                          onBlur={() => {
                            setCart((prev) =>
                              prev.map((l) => (l.key === line.key && l.qty <= 0 ? { ...l, qty: 1 } : l)),
                            );
                          }}
                        />
                        <button
                          type="button"
                          className="shrink-0 rounded border border-[#E5E7EB] p-0.5 text-[#6B7280] hover:bg-white"
                          onClick={() => updateQty(line.key, line.qty + 1)}
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                    <p className="text-right text-xs font-medium text-[#111827]">
                      {line.unitPrice > 0 ? line.unitPrice : "—"}
                    </p>
                    <p className="text-right text-xs font-semibold text-[#111827]">
                      {money(lineAmount(line))}
                    </p>
                    <button
                      type="button"
                      className="justify-self-end text-[#EF4444] hover:text-[#DC2626]"
                      onClick={() => removeLine(line.key)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="space-y-2.5 border-t border-[#E5E7EB] px-4 py-3 text-sm overflow-hidden">
              <div className="flex justify-between text-[#4B5563]">
                <span>Subtotal</span>
                <span className="font-medium text-[#111827]">{money(subtotal)}</span>
              </div>
              <div className="flex items-center justify-between gap-1.5 min-w-0">
                <span className="shrink-0 text-[#4B5563]">Discount</span>
                <div className="flex items-center gap-1.5 min-w-0 flex-1 justify-end">
                  <Select value={discountType} onValueChange={setDiscountType}>
                    <SelectTrigger className="h-8 w-[105px] text-xs px-2 truncate">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="manual">Manual</SelectItem>
                      <SelectItem value="percent">Percent %</SelectItem>
                    </SelectContent>
                  </Select>
                  <Input
                    type="number"
                    min={0}
                    step="0.01"
                    value={discount || ""}
                    onChange={(e) => setDiscount(parseFloat(e.target.value) || 0)}
                    className="h-8 w-16 text-xs px-1 text-right [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none shrink-0"
                    placeholder="0.00"
                  />
                  <span className="shrink-0 text-xs font-medium text-[#16A34A] text-right truncate">
                    – {money(discountAmt)}
                  </span>
                </div>
              </div>
              <div className="flex justify-between text-[#4B5563]">
                <span>Taxable Amount</span>
                <span className="font-medium text-[#111827]">{money(taxable)}</span>
              </div>
              <div className="flex justify-between text-[#4B5563]">
                <span>GST {gstRate}%</span>
                <span className="font-medium text-[#111827]">{money(gstAmt)}</span>
              </div>
              <div className="flex items-end justify-between border-t border-[#E5E7EB] pt-2">
                <span className="text-base font-semibold text-[#111827]">Total Amount</span>
                <span className="text-2xl font-bold text-[#2563EB]">{money(total)}</span>
              </div>
              {alreadyPaidTotal > 0 && (
                <>
                  <div className="flex justify-between text-[#4B5563]">
                    <span>Already Paid</span>
                    <span className="font-medium text-[#16A34A]">{money(alreadyPaidTotal)}</span>
                  </div>
                  <div className="space-y-1 rounded-md border border-emerald-100 bg-emerald-50/50 px-2 py-1.5 text-xs text-[#6B7280]">
                    {PAYMENT_METHODS.map(({ label, method }) => {
                      const amt = tenderTotalByMethod(alreadyPaidTenders, method);
                      if (amt <= 0) return null;
                      return (
                        <div key={method} className="flex justify-between text-[#16A34A]">
                          <span>{label}</span>
                          <span className="font-medium">{money(amt)}</span>
                        </div>
                      );
                    })}
                  </div>
                  {sessionPaid > 0 && (
                    <div className="space-y-1 rounded-md border border-[#E5E7EB] bg-[#F9FAFB] px-2 py-1.5 text-xs text-[#6B7280]">
                      <p className="font-medium text-[#2563EB]">New Payment</p>
                      {PAYMENT_METHODS.map(({ label, method }) => {
                        const amt = tenderTotalByMethod(tenders, method);
                        if (amt <= 0) return null;
                        return (
                          <div key={method} className="flex justify-between text-[#2563EB]">
                            <span>{label}</span>
                            <span className="font-medium">{money(amt)}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  <div className="flex justify-between font-semibold text-[#111827]">
                    <span>Balance Due</span>
                    <span className="text-[#DC2626]">{money(balanceDue)}</span>
                  </div>
                </>
              )}
            </div>

            <div className="px-4 py-3">
              {editingSale ? (
                <Button
                  type="button"
                  variant="outline"
                  className="h-12 w-full gap-2 text-base font-semibold"
                  onClick={saveEditingSale}
                >
                  Save Changes
                </Button>
              ) : (
                <Button
                  type="button"
                  className="h-12 w-full gap-2 bg-[#2563EB] text-base font-semibold hover:bg-[#1D4ED8]"
                  onClick={completeSale}
                >
                  Pay {money(balanceDue > 0 && balanceDue < total ? balanceDue : total)} <ArrowRight className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>
          )}
        </div>
        )}
      </div>

      <Dialog open={payOpen} onOpenChange={setPayOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Payment</DialogTitle>
            <DialogDescription>
              Choose a payment method and enter the amount.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-1">
            {(() => {
              const { displayedPaid, remainingAfter } = paymentDisplayTotals();
              const enteredTotal = PAYMENT_METHODS.reduce((sum, { method }) => sum + (pendingPayByMethod[method] || 0), 0);
              const refundToCustomer = Math.max(0, Math.round((paidSoFar + enteredTotal - total) * 100) / 100);
              const shownRemaining = remainingAfter;
              const shownPaid = Math.round((displayedPaid - refundToCustomer) * 100) / 100;

              return (
            <div className="rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-4 py-3 space-y-2.5 text-sm">
              <div className="flex justify-between">
                <span className="text-[#4B5563]">Total Amount</span>
                <span className="font-semibold text-[#111827]">{money(total)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#4B5563]">Paid Payment</span>
                <span className="font-semibold text-[#16A34A]">{money(shownPaid)}</span>
              </div>
              <div className="space-y-1 rounded-md border border-[#E5E7EB] bg-white px-2.5 py-2 text-xs text-[#6B7280]">
                {PAYMENT_METHODS.map(({ label, method }) => {
                  const saved = amountForMethod(method, 0);
                  const entered = pendingPayByMethod[method] || 0;
                  const amt = Math.round((saved + entered) * 100) / 100;
                  const isActive = entered > 0;
                  return (
                    <div
                      key={method}
                      className={cn(
                        "flex justify-between",
                        isActive && "font-medium text-[#2563EB]",
                        amt > 0 && !isActive && "text-[#16A34A]",
                      )}
                    >
                      <span>{label}</span>
                      <span>{amt > 0 ? money(amt) : "—"}</span>
                    </div>
                  );
                })}
              </div>
              {refundToCustomer > 0.001 && (
                <div className="flex justify-between border-t border-[#E5E7EB] pt-2">
                  <span className="font-semibold text-[#111827]">Refund to Customer</span>
                  <span className="text-lg font-bold text-[#D97706]">{money(refundToCustomer)}</span>
                </div>
              )}
              <div className={cn("flex justify-between", refundToCustomer > 0.001 ? "" : "border-t border-[#E5E7EB] pt-2")}>
                <span className="font-semibold text-[#111827]">Remaining</span>
                <span className="text-lg font-bold text-[#DC2626]">{money(shownRemaining)}</span>
              </div>
            </div>
              );
            })()}

            <div className="space-y-2">
              <Label>Payment Method</Label>
              <div className="grid grid-cols-4 gap-2">
                {STANDARD_PAYMENT_METHODS.map((q) => {
                  const creditCardActive = payMethod === "Credit Card";
                  return (
                    <button
                      key={q.method}
                      type="button"
                      disabled={creditCardActive}
                      onClick={() => switchToPayMethod(q.method)}
                      className={cn(
                        "flex flex-col items-center gap-1 rounded-lg border px-1 py-2 text-center transition-colors",
                        creditCardActive
                          ? "cursor-not-allowed border-[#E5E7EB] bg-[#F3F4F6] opacity-50"
                          : payMethod === q.method
                            ? "border-[#2563EB] bg-[#EFF6FF] ring-1 ring-[#2563EB]"
                            : "border-[#E5E7EB] hover:border-[#93C5FD] hover:bg-[#EFF6FF]",
                      )}
                    >
                      <q.icon
                        className={cn(
                          "h-4 w-4",
                          creditCardActive
                            ? "text-[#9CA3AF]"
                            : payMethod === q.method
                              ? "text-[#2563EB]"
                              : "text-[#6B7280]",
                        )}
                      />
                      <span className="text-[10px] font-medium leading-tight text-[#374151]">{q.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {paymentLedgerKind(payMethod) && (
              <div className="space-y-1.5">
                <Label>Select {paymentLedgerKind(payMethod) === "cash" ? "Cash" : "Bank"} Account</Label>
                <SelectBankAccountField
                  accountKind={paymentLedgerKind(payMethod)!}
                  value={payLedgerByMethod[payMethod] || ""}
                  onChange={(account) => setPayLedgerByMethod((current) => ({ ...current, [payMethod]: account }))}
                  placeholder={`Select ${paymentLedgerKind(payMethod) === "cash" ? "cash" : "bank"} account...`}
                />
              </div>
            )}

            {balanceDue > 0.001 || pendingPayByMethodHasValue() ? (
            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={() => {
                  if (payMethod === "Credit Card") {
                    switchToPayMethod("Cash");
                    return;
                  }
                  switchToPayMethod("Credit Card");
                }}
                className={cn(
                  "flex shrink-0 flex-col items-center gap-1 rounded-lg border px-3 py-2 text-center transition-colors min-w-[88px]",
                  payMethod === "Credit Card"
                    ? "border-[#2563EB] bg-[#EFF6FF] ring-1 ring-[#2563EB]"
                    : "border-[#E5E7EB] hover:border-[#93C5FD] hover:bg-[#EFF6FF]",
                )}
              >
                <CreditCard
                  className={cn(
                    "h-4 w-4",
                    payMethod === "Credit Card" ? "text-[#2563EB]" : "text-[#6B7280]",
                  )}
                />
                <span className="text-[10px] font-medium leading-tight text-[#374151]">Credit Card</span>
              </button>
              <div className="min-w-0 flex-1 space-y-2">
                <Label htmlFor="pay-amount">
                  {payMethod === "Cash" ? "Cash Received" : "Amount"}
                  <span className="ml-2 font-normal text-[#6B7280]">
                    (remaining {money(paymentDisplayTotals().remainingAfter)})
                  </span>
                </Label>
                <Input
                  id="pay-amount"
                  type="number"
                  min={0}
                  step="0.01"
                  autoFocus
                  value={payAmount === 0 ? (showAmountZero ? "0.00" : "") : payAmount}
                  placeholder="0.00"
                  onChange={(e) => {
                    const value = parseFloat(e.target.value);
                    const amount = Number.isFinite(value) && value > 0 ? value : 0;
                    payAmountEdited.current = amount > 0;
                    setShowAmountZero(false);
                    setPayAmount(amount);
                    setPendingPayByMethod((prev) => {
                      const next = { ...prev };
                      if (amount > 0) next[payMethod] = amount;
                      else delete next[payMethod];
                      return next;
                    });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      savePayment();
                    }
                  }}
                  className="h-11 text-base [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
              </div>
            </div>
            ) : alreadyPaidTotal > 0 ? (
              <p className="rounded-md border border-emerald-100 bg-emerald-50/60 px-3 py-2 text-sm text-emerald-700">
                All amounts already paid. Click <strong>Complete Payment</strong> to save and view receipt.
              </p>
            ) : null}
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => setPayOpen(false)}>
              {paidSoFar > 0 ? "Close" : "Cancel"}
            </Button>
            <Button type="button" className="bg-[#2563EB] hover:bg-[#1D4ED8]" onClick={savePayment}>
              {(() => {
                const { remainingAfter } = stagedPaymentTotals();
                return remainingAfter <= 0.001 ? "Complete Payment" : "Add Payment";
              })()}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {previewSale && (
        <PdfPreviewModal
          open={previewOpen}
          onOpenChange={(open) => {
            setPreviewOpen(open);
            if (!open) {
              setPreviewSale(null);
              setMode("list");
            }
          }}
          title={`POS Receipt ${previewSale.posNumber}`}
          generatePdf={(opts) => generatePOS_PDF(previewSale, selectedCompany as any, opts)}
          pdfFilename={`${previewSale.posNumber}.pdf`}
          defaultEmailSubject={`POS Receipt ${previewSale.posNumber}`}
          defaultEmailBody={`Please find attached POS receipt ${previewSale.posNumber}.`}
          onEdit={() => {
            loadSaleForEdit(previewSale);
            setPreviewOpen(false);
            setPreviewSale(null);
          }}
        />
      )}
    </div>
  );
}

function PackageEmpty() {
  return <ShoppingBag className="h-10 w-10 opacity-30" />;
}
