import { useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useLocation, useParams } from "wouter";
import {
  useCreateStockItem,
  useUpdateStockItem,
  useDeleteStockItem,
  useListStockItems,
  getListStockItemsQueryKey,
} from "@workspace/api-client-react";
import { useAuth } from "@/contexts/auth-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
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
import { useToast } from "@/hooks/use-toast";
import { previewRunningNumber } from "@/lib/running-number";
import { FormPageShell } from "@/operations-8june/components/layout/FormPageShell";
import {
  ModalCancelButton,
  ModalSaveButton,
  ModalSectionHeader,
} from "@/operations-8june/components/forms/FormModalShell";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Camera, Info, Package, Pencil, Plus, ScanLine, Trash2, X } from "lucide-react";
import { SyncBridgeDatePicker } from "@/components/ui/sync-bridge-date-picker";
import { useQuery } from "@tanstack/react-query";
import {
  CREATE_BATCH_VALUE,
  collectBatchesFromItem,
  formatAvailLabel,
  loadLocalItemBatches,
  mergeBatchMaps,
  saveLocalItemBatches,
  type ItemBatch,
} from "@/lib/stock-item-batches";
import { useAiAgentFormActions } from "@/hooks/useAiAgentFormActions";

function todayYmd() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatDisplayDate(ymd: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd;
  const [y, m, day] = ymd.split("-");
  return `${day}/${m}/${y}`;
}

const UOM_OPTIONS = [
  { value: "Nos", label: "Nos (Numbers)" },
  { value: "Pcs", label: "Pcs (Pieces)" },
  { value: "Unit", label: "Unit" },
  { value: "Pair", label: "Pair" },
  { value: "Set", label: "Set" },
  { value: "Dozen", label: "Dozen" },
  { value: "Box", label: "Box" },
  { value: "Pack", label: "Pack" },
  { value: "Packet", label: "Packet" },
  { value: "Bundle", label: "Bundle" },
  { value: "Roll", label: "Roll" },
  { value: "Carton", label: "Carton" },
  { value: "Case", label: "Case" },
  { value: "Sack", label: "Sack" },
  { value: "Strip", label: "Strip" },
  { value: "Kg", label: "Kg" },
  { value: "Litre", label: "Litre" },
];

type UomOption = { value: string; label: string };

function packSubUoms(unit: string): UomOption[] {
  return [
    { value: `1/4 ${unit}`, label: `1/4 ${unit}` },
    { value: `1/2 ${unit}`, label: `1/2 ${unit}` },
    { value: `1 ${unit}`, label: `1 ${unit}` },
  ];
}

/** Sub UOM list for each main UOM — shown when that UOM is selected. */
const SUB_UOM_BY_UOM: Record<string, UomOption[]> = {
  Nos: packSubUoms("Nos"),
  Pcs: packSubUoms("Pcs"),
  Unit: packSubUoms("Unit"),
  Pair: [
    { value: "1/2 Pair", label: "1/2 Pair" },
    { value: "1 Pair", label: "1 Pair" },
  ],
  Set: packSubUoms("Set"),
  Dozen: [
    { value: "1/4 Dozen", label: "1/4 Dozen" },
    { value: "1/2 Dozen", label: "1/2 Dozen" },
    { value: "1 Dozen", label: "1 Dozen" },
  ],
  Box: packSubUoms("Box"),
  Pack: packSubUoms("Pack"),
  Packet: packSubUoms("Packet"),
  Bundle: packSubUoms("Bundle"),
  Roll: packSubUoms("Roll"),
  Carton: packSubUoms("Carton"),
  Case: packSubUoms("Case"),
  Sack: packSubUoms("Sack"),
  Strip: packSubUoms("Strip"),
  Kg: [
    { value: "100 grams", label: "100 grams" },
    { value: "250 grams", label: "250 grams" },
    { value: "500 grams", label: "500 grams" },
    { value: "1000 grams", label: "1000 grams" },
  ],
  Litre: [
    { value: "100 ml", label: "100 ml" },
    { value: "250 ml", label: "250 ml" },
    { value: "500 ml", label: "500 ml" },
    { value: "1 Litre", label: "1 Litre" },
  ],
};

function uomKey(raw?: string | null) {
  return String(raw || "").trim().toLowerCase();
}

function defaultSubUomsFor(uom: string): UomOption[] {
  const value = String(uom || "").trim() || "Pcs";
  const hit = Object.entries(SUB_UOM_BY_UOM).find(([k]) => k.toLowerCase() === value.toLowerCase());
  if (hit) return hit[1];
  return packSubUoms(value);
}

const ITEM_TYPE_OPTIONS = [
  { value: "stock_item", label: "Stock Item" },
  { value: "non_stock_item", label: "Non-Stock Item" },
  { value: "service_item", label: "Service Item" },
  { value: "combo_item", label: "Combo Item" },
  { value: "serialized_item", label: "Serialized Item" },
  { value: "batch_item", label: "Batch Item" },
  { value: "gift_card", label: "Gift Card" },
  { value: "others", label: "Others" },
];

const CUSTOM_UOM_STORAGE_KEY = "stock-custom-uoms";
const CUSTOM_SUB_UOM_STORAGE_KEY = "stock-custom-sub-uoms";
const CUSTOM_ITEM_TYPE_STORAGE_KEY = "stock-custom-item-types";
const STOCK_GROUPS_STORAGE_KEY = "stock-custom-stock-groups";
const PRICE_LEVELS_STORAGE_KEY = "multi-price-levels-v1";
const PRICE_MAP_STORAGE_KEY = "multi-price-prices-v1";

type PriceLevelOption = { id: string; name: string; description?: string; color?: string; active?: boolean };
type LevelPricing = { markupPct: string | number; marginPct: string | number; unitPrice: string | number };

const FIXED_PRICE_LEVELS: PriceLevelOption[] = [
  { id: "retail", name: "Retail Price", description: "Standard retail selling price", color: "bg-orange-500", active: true },
  { id: "wholesale", name: "Wholesale Price", description: "For wholesale customers", color: "bg-amber-500", active: true },
  { id: "dealer", name: "Dealer Price", description: "For dealers", color: "bg-blue-500", active: true },
];

function loadPriceLevels(): PriceLevelOption[] {
  return [...FIXED_PRICE_LEVELS];
}

function purgeExtraPriceLevels() {
  try {
    localStorage.setItem(PRICE_LEVELS_STORAGE_KEY, JSON.stringify(FIXED_PRICE_LEVELS));
  } catch {
    // ignore
  }
}

function loadPriceMap(): Record<string, Record<string, string>> {
  try {
    const raw = localStorage.getItem(PRICE_MAP_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveItemLevelPrices(itemId: string | number, pricing: Record<string, LevelPricing>) {
  try {
    const map = loadPriceMap();
    const nextEntry: Record<string, string> = { ...(map[String(itemId)] || {}) };
    for (const [levelId, row] of Object.entries(pricing)) {
      const sell = String(row.unitPrice ?? "").trim();
      if (sell !== "" && Number.isFinite(Number(sell))) nextEntry[levelId] = String(Number(sell));
      else delete nextEntry[levelId];
    }
    map[String(itemId)] = nextEntry;
    localStorage.setItem(PRICE_MAP_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

function emptyLevelPricing(): LevelPricing {
  return { markupPct: "", marginPct: "", unitPrice: "" };
}

function loadCustomUoms(): string[] {
  try {
    const raw = localStorage.getItem(CUSTOM_UOM_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((v) => String(v).trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function saveCustomUoms(values: string[]) {
  try {
    localStorage.setItem(CUSTOM_UOM_STORAGE_KEY, JSON.stringify(values));
  } catch {
    // ignore
  }
}

function loadCustomSubUoms(): Record<string, string[]> {
  try {
    const raw = localStorage.getItem(CUSTOM_SUB_UOM_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      // legacy flat list → attach under "*"
      const list = parsed.map((v) => String(v).trim()).filter(Boolean);
      return list.length ? { "*": list } : {};
    }
    if (parsed && typeof parsed === "object") {
      const out: Record<string, string[]> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (!Array.isArray(v)) continue;
        out[uomKey(k) || "*"] = v.map((x) => String(x).trim()).filter(Boolean);
      }
      return out;
    }
    return {};
  } catch {
    return {};
  }
}

function saveCustomSubUoms(map: Record<string, string[]>) {
  try {
    localStorage.setItem(CUSTOM_SUB_UOM_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

/** Sub UOMs stored in alternateUom as comma-separated values. */
function parseSubUoms(raw?: string | null): string[] {
  if (!raw || !String(raw).trim()) return [];
  return String(raw)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function serializeSubUoms(values: string[]): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const name = String(v || "").trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out.join(", ");
}

function loadCustomItemTypes(): { value: string; label: string }[] {
  try {
    const raw = localStorage.getItem(CUSTOM_ITEM_TYPE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((v) => {
        if (typeof v === "string") {
          const label = v.trim();
          return label ? { value: label.toLowerCase().replace(/\s+/g, "_"), label } : null;
        }
        if (v && typeof v === "object" && typeof (v as any).label === "string") {
          const label = String((v as any).label).trim();
          const value = String((v as any).value || label).trim().toLowerCase().replace(/\s+/g, "_");
          return label && value ? { value, label } : null;
        }
        return null;
      })
      .filter(Boolean) as { value: string; label: string }[];
  } catch {
    return [];
  }
}

function saveCustomItemTypes(values: { value: string; label: string }[]) {
  try {
    localStorage.setItem(CUSTOM_ITEM_TYPE_STORAGE_KEY, JSON.stringify(values));
  } catch {
    // ignore
  }
}

function loadStockGroups(): string[] {
  try {
    const raw = localStorage.getItem(STOCK_GROUPS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((v) => String(v).trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

function saveStockGroups(values: string[]) {
  try {
    localStorage.setItem(STOCK_GROUPS_STORAGE_KEY, JSON.stringify(values));
  } catch {
    // ignore
  }
}

function normalizeUom(raw?: string | null) {
  const value = (raw || "").trim();
  if (!value) return "Pcs";
  return UOM_OPTIONS.find((o) => o.value.toLowerCase() === value.toLowerCase())?.value ?? value;
}

function normalizeItemType(raw?: string | null) {
  const value = (raw || "").trim();
  if (!value || value === "product") return "stock_item";
  if (value === "service") return "service_item";
  return value;
}

const EMPTY_FORM = {
  code: "",
  name: "",
  uom: "Pcs",
  type: "stock_item",
  category: "",
  brand: "",
  stockGroup: "",
  barcode: "",
  batchNo: "",
  expiryDate: "",
  manufacturingDate: "",
  selectedPriceLevel: "retail",
  levelPricing: {} as Record<string, LevelPricing>,
  itemImage: "",
  purchasePrice: "" as string | number,
  purchasePriceDate: todayYmd(),
  unitPrice: "" as string | number,
  markupPct: "" as string | number,
  marginPct: "" as string | number,
  isActive: true,
  trackInventory: true,
  showInPos: true,
  isWeightBased: false,
  pricingMethod: "fixed",
  autoUpdateSelling: true,
  alternateUom: "",
  alternateQty: "" as string | number,
  mainQty: "" as string | number,
  openingQty: "" as string | number,
  openingUnitPrice: "" as string | number,
};

function fmtPct(n: number) {
  if (!Number.isFinite(n)) return "";
  return (Math.round(n * 100) / 100).toFixed(2);
}

function fmtMoney(n: number) {
  if (!Number.isFinite(n)) return "";
  return (Math.round(n * 100) / 100).toFixed(2);
}

function calcMarkup(cost: number, sell: number) {
  if (!(cost > 0)) return "";
  return fmtPct(((sell - cost) / cost) * 100);
}

function calcMargin(cost: number, sell: number) {
  if (!(sell > 0)) return "";
  return fmtPct(((sell - cost) / sell) * 100);
}

function sellFromMarkup(cost: number, markup: number) {
  return fmtMoney(cost * (1 + markup / 100));
}

function sellFromMargin(cost: number, margin: number) {
  if (margin >= 100) return "";
  return fmtMoney(cost / (1 - margin / 100));
}

export default function StockItemFormPage() {
  const params = useParams<{ id?: string }>();
  const editId = params.id ? Number(params.id) : NaN;
  const isEdit = Number.isFinite(editId) && editId > 0;
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const imageInputRef = useRef<HTMLInputElement>(null);
  const { canManage } = useAuth();
  const searchParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const returnTo = searchParams?.get("returnTo") || (typeof window !== "undefined" ? sessionStorage.getItem("bizone_stock_picker_return_url") : null);

  const [form, setForm] = useState({ ...EMPTY_FORM });
  const [customUoms, setCustomUoms] = useState<string[]>(() => loadCustomUoms());
  const [customSubUoms, setCustomSubUoms] = useState<Record<string, string[]>>(() => loadCustomSubUoms());
  const [customItemTypes, setCustomItemTypes] = useState<{ value: string; label: string }[]>(() => loadCustomItemTypes());
  const [stockGroups, setStockGroups] = useState<string[]>(() => loadStockGroups());
  const [priceLevels] = useState<PriceLevelOption[]>(() => {
    purgeExtraPriceLevels();
    return loadPriceLevels();
  });
  const [createUomOpen, setCreateUomOpen] = useState(false);
  const [newUomName, setNewUomName] = useState("");
  const [createSubUomOpen, setCreateSubUomOpen] = useState(false);
  const [newSubUomName, setNewSubUomName] = useState("");
  const [subUomSelectKey, setSubUomSelectKey] = useState(0);
  const [createItemTypeOpen, setCreateItemTypeOpen] = useState(false);
  const [newItemTypeName, setNewItemTypeName] = useState("");
  const [createStockGroupOpen, setCreateStockGroupOpen] = useState(false);
  const [newStockGroupName, setNewStockGroupName] = useState("");
  const [editingStockGroup, setEditingStockGroup] = useState<string | null>(null);
  const [stockGroupOpen, setStockGroupOpen] = useState(false);
  const [createPriceLevelOpen, setCreatePriceLevelOpen] = useState(false);
  const [newPriceLevelName, setNewPriceLevelName] = useState("");
  const [loaded, setLoaded] = useState(!isEdit);
  const [itemBatches, setItemBatches] = useState<ItemBatch[]>([]);
  const [batchSelectValue, setBatchSelectValue] = useState("");
  const [creatingBatch, setCreatingBatch] = useState(false);
  /** Opening Qty as loaded — omit stockQty on save unless the user changes it (avoids wiping warehouse stock). */
  const [initialOpeningQty, setInitialOpeningQty] = useState("");
  const newBatchInputRef = useRef<HTMLInputElement>(null);

  const createMutation = useCreateStockItem();
  const updateMutation = useUpdateStockItem();
  const deleteMutation = useDeleteStockItem();
  const saving = createMutation.isPending || updateMutation.isPending;
  const deleting = deleteMutation.isPending;

  const { data: items = [] } = useListStockItems(
    {} as any,
    { query: { queryKey: getListStockItemsQueryKey({} as any), enabled: isEdit } },
  );

  const { data: priceHistory = [], refetch: refetchPriceHistory } = useQuery({
    queryKey: ["stock-item-purchase-prices", editId],
    enabled: isEdit,
    queryFn: async () => {
      const res = await fetch(`/api/stock-items/${editId}/purchase-prices`, { credentials: "include" });
      if (!res.ok) return [];
      return res.json() as Promise<Array<{
        id: number;
        purchasePrice: string;
        effectiveDate: string;
        sourceType: string;
        sourceRef: string | null;
        notes: string | null;
      }>>;
    },
  });

  const { data: editItemDetail } = useQuery({
    queryKey: ["stock-item-detail", editId],
    enabled: isEdit,
    staleTime: 0,
    queryFn: async () => {
      const res = await fetch(`/api/stock-items/${editId}`, { credentials: "include" });
      if (!res.ok) return null;
      return res.json();
    },
  });

  useEffect(() => {
    if (!isEdit) return;
    const item = editItemDetail || (items as any[]).find((i) => Number(i.id) === editId);
    if (!item) return;
    const cost = parseFloat(String(item.purchasePrice)) || 0;
    const sell = parseFloat(String(item.unitPrice)) || 0;
    const savedMap = loadPriceMap()[String(editId)] || {};
    const levelPricing: Record<string, LevelPricing> = {};
    for (const level of loadPriceLevels()) {
      const levelSellRaw = savedMap[level.id];
      const levelSell = levelSellRaw != null && levelSellRaw !== "" ? parseFloat(String(levelSellRaw)) : NaN;
      if (level.id === "retail") {
        const retailSell = Number.isFinite(levelSell) && levelSell > 0 ? levelSell : sell;
        levelPricing.retail = {
          unitPrice: retailSell > 0 ? String(retailSell) : "",
          markupPct: cost > 0 && retailSell > 0 ? calcMarkup(cost, retailSell) : "",
          marginPct: cost > 0 && retailSell > 0 ? calcMargin(cost, retailSell) : "",
        };
      } else if (Number.isFinite(levelSell) && levelSell > 0) {
        levelPricing[level.id] = {
          unitPrice: String(levelSell),
          markupPct: cost > 0 ? calcMarkup(cost, levelSell) : "",
          marginPct: calcMargin(cost, levelSell),
        };
      } else {
        levelPricing[level.id] = emptyLevelPricing();
      }
    }
    const retail = levelPricing.retail || emptyLevelPricing();
    const selectedId = FIXED_PRICE_LEVELS.some((l) => l.id === "retail") ? "retail" : FIXED_PRICE_LEVELS[0].id;
    const batches = mergeBatchMaps(
      loadLocalItemBatches(editId),
      collectBatchesFromItem(item),
    );
    if (batches.length > 0) {
      saveLocalItemBatches(editId, batches);
    }
    setItemBatches(batches);
    const selectedBatch =
      batches.find((b) => b.batchNo === String(item.batchNo || "").trim()) || batches[0];
    setBatchSelectValue(selectedBatch?.batchNo || "");
    setCreatingBatch(false);
    const sg = String(item.stockGroup || "").trim();
    if (sg) {
      setStockGroups((current) => {
        if (current.some((g) => g.toLowerCase() === sg.toLowerCase())) return current;
        const next = [...current, sg];
        saveStockGroups(next);
        return next;
      });
    }
    setForm({
      code: item.code || "",
      name: item.name || "",
      uom: normalizeUom(item.uom),
      type: normalizeItemType(item.type),
      category: item.category || "",
      brand: item.brand || "",
      stockGroup: item.stockGroup || "",
      barcode: item.barcode || "",
      batchNo: selectedBatch?.batchNo || item.batchNo || "",
      expiryDate: selectedBatch?.expiryDate || item.expiryDate || "",
      manufacturingDate: selectedBatch?.manufacturingDate || item.manufacturingDate || "",
      selectedPriceLevel: selectedId,
      levelPricing,
      itemImage: item.itemImage || item.item_image || "",
      purchasePrice: cost > 0 ? String(item.purchasePrice) : "",
      purchasePriceDate: todayYmd(),
      unitPrice: retail.unitPrice !== "" ? retail.unitPrice : (sell > 0 ? String(item.unitPrice) : ""),
      markupPct: retail.markupPct !== "" ? retail.markupPct : (cost > 0 && sell > 0 ? calcMarkup(cost, sell) : ""),
      marginPct: retail.marginPct !== "" ? retail.marginPct : (cost > 0 && sell > 0 ? calcMargin(cost, sell) : ""),
      isActive: item.isActive ?? true,
      trackInventory: item.trackInventory ?? true,
      showInPos: item.showInPos ?? true,
      isWeightBased: item.isWeightBased ?? false,
      pricingMethod: item.pricingMethod || "fixed",
      autoUpdateSelling: true,
      alternateUom: item.alternateUom || "",
      alternateQty: item.alternateQty != null && item.alternateQty !== "" ? String(item.alternateQty) : "",
      mainQty: item.mainQty != null && item.mainQty !== "" ? String(item.mainQty) : "",
      openingQty: item.stockQty != null && Number(item.stockQty) !== 0 ? String(item.stockQty) : "",
      openingUnitPrice: cost > 0 ? String(item.purchasePrice) : "",
    });
    setInitialOpeningQty(
      item.stockQty != null && Number(item.stockQty) !== 0 ? String(item.stockQty) : "",
    );
    setLoaded(true);
  }, [isEdit, editId, items, editItemDetail]);

  useEffect(() => {
    if (!creatingBatch) return;
    const t = window.setTimeout(() => {
      newBatchInputRef.current?.focus();
      newBatchInputRef.current?.select();
    }, 50);
    return () => window.clearTimeout(t);
  }, [creatingBatch]);

  function commitNewBatch() {
    const next = form.batchNo.trim();
    if (!next) {
      setCreatingBatch(false);
      setBatchSelectValue("");
      setField("batchNo", "");
      return;
    }
    setItemBatches((prev) => {
      if (prev.some((b) => b.batchNo === next)) return prev;
      return [
        ...prev,
        {
          batchNo: next,
          expiryDate: form.expiryDate.trim() || null,
          manufacturingDate: form.manufacturingDate.trim() || null,
          createdAt: new Date().toISOString(),
        },
      ];
    });
    setBatchSelectValue(next);
    setField("batchNo", next);
    setCreatingBatch(false);
  }

  useEffect(() => {
    if (isEdit) return;
    let cancelled = false;
    (async () => {
      try {
        const r = await fetch("/api/settings", { credentials: "include" });
        if (!r.ok) return;
        const s = await r.json();
        if (cancelled) return;
        const next = previewRunningNumber(
          (s as any).siPrefix ?? "STK",
          (s as any).siCounter ?? 0,
          (s as any).siSuffix ?? "",
        );
        const nextBc = previewRunningNumber(
          (s as any).bcPrefix ?? "BC",
          (s as any).bcCounter ?? 0,
          (s as any).bcSuffix ?? "",
        );
        setForm((f) => ({
          ...f,
          code: f.code || next,
          barcode: f.barcode || nextBc,
        }));
      } catch {
        // server allocates
      }
    })();
    return () => { cancelled = true; };
  }, [isEdit]);

  useAiAgentFormActions({
    onSave: () => handleSave(),
    onClose: () => setLocation("/stock"),
  });

  // Consume prefill if navigating from Veda
  useEffect(() => {
    if (isEdit) return;
    const prefill = (window as any).__vedaPrefill;
    if (prefill && typeof prefill === "object") {
      (window as any).__vedaPrefill = null;
      setForm((prev) => ({
        ...prev,
        ...prefill,
        name: prefill.name != null ? String(prefill.name) : prev.name,
        code: prefill.code != null ? String(prefill.code) : prev.code,
        uom: prefill.uom != null ? String(prefill.uom) : prev.uom,
        unitPrice: prefill.unitPrice != null ? String(prefill.unitPrice) : prev.unitPrice,
        purchasePrice: prefill.purchasePrice != null ? String(prefill.purchasePrice) : prev.purchasePrice,
        category: prefill.category != null ? String(prefill.category) : prev.category,
        brand: prefill.brand != null ? String(prefill.brand) : prev.brand,
        barcode: prefill.barcode != null ? String(prefill.barcode) : prev.barcode,
      }));
    }
  }, [isEdit]);

  // Dynamic field updates via Veda
  useEffect(() => {
    const handleVedaFill = (e: Event) => {
      const fields = (e as CustomEvent<Record<string, unknown>>).detail;
      if (!fields || typeof fields !== "object") return;
      setForm((prev) => {
        const next = { ...prev };
        if (fields.name !== undefined) next.name = String(fields.name);
        if (fields.code !== undefined) next.code = String(fields.code);
        if (fields.uom !== undefined) next.uom = String(fields.uom);
        if (fields.type !== undefined) next.type = String(fields.type);
        if (fields.category !== undefined) next.category = String(fields.category);
        if (fields.brand !== undefined) next.brand = String(fields.brand);
        if (fields.barcode !== undefined) next.barcode = String(fields.barcode);
        if (fields.salesPerson !== undefined) (next as Record<string, unknown>).salesPerson = String(fields.salesPerson);
        if (fields.unitPrice !== undefined) next.unitPrice = String(fields.unitPrice);
        if (fields.purchasePrice !== undefined) next.purchasePrice = String(fields.purchasePrice);
        if (fields.stockQty !== undefined) (next as any).stockQty = String(fields.stockQty);
        if (fields.isActive !== undefined) next.isActive = Boolean(fields.isActive);
        if (fields.trackInventory !== undefined) next.trackInventory = Boolean(fields.trackInventory);
        if (fields.showInPos !== undefined) next.showInPos = Boolean(fields.showInPos);
        if (fields.isWeightBased !== undefined) next.isWeightBased = Boolean(fields.isWeightBased);
        return next;
      });
    };
    window.addEventListener("veda:fill-form", handleVedaFill);
    return () => window.removeEventListener("veda:fill-form", handleVedaFill);
  }, []);

  const uomOptions = useMemo(() => {
    const seen = new Set(UOM_OPTIONS.map((o) => o.value.toLowerCase()));
    const extras: { value: string; label: string }[] = [];
    const addExtra = (raw?: string | null) => {
      const value = (raw || "").trim();
      if (!value) return;
      const key = value.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      extras.push({ value, label: value });
    };
    for (const uom of customUoms) addExtra(uom);
    for (const item of items as any[]) {
      addExtra(item?.uom);
    }
    addExtra(form.uom);
    return [...UOM_OPTIONS, ...extras];
  }, [customUoms, form.uom, items]);

  const subUomOptions = useMemo(() => {
    const base = defaultSubUomsFor(form.uom);
    const seen = new Set(base.map((o) => o.value.toLowerCase()));
    const extras: UomOption[] = [];
    const addExtra = (raw?: string | null) => {
      const value = (raw || "").trim();
      if (!value) return;
      const key = value.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      extras.push({ value, label: value });
    };
    const parentKey = uomKey(form.uom);
    for (const name of customSubUoms[parentKey] || []) addExtra(name);
    for (const name of customSubUoms["*"] || []) addExtra(name);
    return [...base, ...extras];
  }, [customSubUoms, form.uom]);

  const itemTypeOptions = useMemo(() => {
    const seen = new Set(ITEM_TYPE_OPTIONS.map((o) => o.value.toLowerCase()));
    const extras: { value: string; label: string }[] = [];
    for (const t of customItemTypes) {
      const key = t.value.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      extras.push(t);
    }
    const current = normalizeItemType(form.type);
    if (current && !seen.has(current.toLowerCase())) {
      extras.push({ value: current, label: current.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) });
    }
    return [...ITEM_TYPE_OPTIONS, ...extras];
  }, [customItemTypes, form.type]);

  function setField<K extends keyof typeof EMPTY_FORM>(key: K, value: (typeof EMPTY_FORM)[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  function handleImage(file: File | null) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast({ title: "Invalid file", description: "Please choose a PNG or JPG image.", variant: "destructive" });
      return;
    }
    if (file.size > 5_000_000) {
      toast({ title: "Image too large", description: "Keep image under 5 MB.", variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || "");
      if (!raw) return;
      const img = new Image();
      img.onload = () => {
        const maxSide = 320;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          setField("itemImage", raw);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const compressed = canvas.toDataURL("image/jpeg", 0.72);
        setField("itemImage", compressed || raw);
      };
      img.onerror = () => setField("itemImage", raw);
      img.src = raw;
    };
    reader.readAsDataURL(file);
  }

  function handleCreateUom() {
    const name = newUomName.trim();
    if (!name) {
      toast({ title: "Name required", description: "Enter a UOM name.", variant: "destructive" });
      return;
    }
    const existing = uomOptions.find((o) => o.value.toLowerCase() === name.toLowerCase());
    const selected = existing?.value ?? name;
    if (!existing) {
      setCustomUoms((current) => {
        const next = [...current, name];
        saveCustomUoms(next);
        return next;
      });
    }
    setField("uom", selected);
    setSubUomSelectKey((k) => k + 1);
    setCreateUomOpen(false);
    setNewUomName("");
  }

  function handleCreateSubUom() {
    const name = newSubUomName.trim();
    if (!name) {
      toast({ title: "Name required", description: "Enter a Sub UOM name.", variant: "destructive" });
      return;
    }
    const existing = subUomOptions.find((o) => o.value.toLowerCase() === name.toLowerCase());
    const selected = existing?.value ?? name;
    if (!existing) {
      const parentKey = uomKey(form.uom) || "pcs";
      setCustomSubUoms((current) => {
        const list = [...(current[parentKey] || [])];
        if (!list.some((x) => x.toLowerCase() === name.toLowerCase())) list.push(name);
        const next = { ...current, [parentKey]: list };
        saveCustomSubUoms(next);
        return next;
      });
    }
    addSubUom(selected);
    setCreateSubUomOpen(false);
    setNewSubUomName("");
  }

  /** One Sub UOM per edit pick — appends to saved list (does not replace). */
  function addSubUom(value: string) {
    const selected = String(value || "").trim();
    if (!selected) return;
    setForm((f) => {
      const list = parseSubUoms(f.alternateUom);
      if (list.some((x) => x.toLowerCase() === selected.toLowerCase())) {
        return f;
      }
      return { ...f, alternateUom: serializeSubUoms([...list, selected]) };
    });
    setSubUomSelectKey((k) => k + 1);
  }

  function removeSubUom(value: string) {
    setForm((f) => ({
      ...f,
      alternateUom: serializeSubUoms(
        parseSubUoms(f.alternateUom).filter((x) => x.toLowerCase() !== value.toLowerCase()),
      ),
    }));
  }

  function handleCreateItemType() {
    const name = newItemTypeName.trim();
    if (!name) {
      toast({ title: "Name required", description: "Enter an item type name.", variant: "destructive" });
      return;
    }
    const value = name.toLowerCase().replace(/\s+/g, "_");
    const existing = itemTypeOptions.find(
      (o) => o.value.toLowerCase() === value || o.label.toLowerCase() === name.toLowerCase(),
    );
    const selected = existing?.value ?? value;
    if (!existing) {
      setCustomItemTypes((current) => {
        const next = [...current, { value, label: name }];
        saveCustomItemTypes(next);
        return next;
      });
    }
    setField("type", selected);
    setCreateItemTypeOpen(false);
    setNewItemTypeName("");
  }

  function handleCreateStockGroup() {
    const name = newStockGroupName.trim();
    if (!name) {
      toast({ title: "Name required", description: "Enter a stock group name.", variant: "destructive" });
      return;
    }
    const previous = editingStockGroup;
    const duplicate = stockGroups.some(
      (g) => g.toLowerCase() === name.toLowerCase() && g.toLowerCase() !== (previous || "").toLowerCase(),
    );
    if (duplicate) {
      toast({ title: "Already exists", description: "That stock group name is already in the list.", variant: "destructive" });
      return;
    }
    setStockGroups((current) => {
      const next = previous
        ? current.map((g) => (g === previous ? name : g))
        : [...current, name];
      saveStockGroups(next);
      return next;
    });
    if (previous) {
      if (form.stockGroup === previous) setField("stockGroup", name);
    } else {
      setField("stockGroup", name);
    }
    setCreateStockGroupOpen(false);
    setNewStockGroupName("");
    setEditingStockGroup(null);
  }

  function handleDeleteStockGroup(name: string) {
    setStockGroups((current) => {
      const next = current.filter((g) => g !== name);
      saveStockGroups(next);
      return next;
    });
    if (form.stockGroup === name) setField("stockGroup", "");
    setStockGroupOpen(false);
  }

  function openEditStockGroup(name: string) {
    setEditingStockGroup(name);
    setNewStockGroupName(name);
    setStockGroupOpen(false);
    setCreateStockGroupOpen(true);
  }

  function flushActiveLevelPricing(f: typeof form): Record<string, LevelPricing> {
    const levelPricing = { ...f.levelPricing };
    const key = f.selectedPriceLevel || "retail";
    levelPricing[key] = {
      markupPct: f.markupPct,
      marginPct: f.marginPct,
      unitPrice: f.unitPrice,
    };
    return levelPricing;
  }

  function selectPriceLevel(nextId: string) {
    if (nextId === "__create") {
      setNewPriceLevelName("");
      setCreatePriceLevelOpen(true);
      return;
    }
    setForm((f) => {
      const levelPricing = flushActiveLevelPricing(f);
      const next = levelPricing[nextId] || emptyLevelPricing();
      const cost = parseFloat(String(f.purchasePrice)) || 0;
      let markupPct = next.markupPct;
      let marginPct = next.marginPct;
      let unitPrice = next.unitPrice;
      const sell = parseFloat(String(unitPrice)) || 0;
      if (cost > 0 && sell > 0) {
        if (markupPct === "" || markupPct == null) markupPct = calcMarkup(cost, sell);
        if (marginPct === "" || marginPct == null) marginPct = calcMargin(cost, sell);
      }
      return {
        ...f,
        selectedPriceLevel: nextId,
        levelPricing,
        markupPct,
        marginPct,
        unitPrice,
      };
    });
  }

  function handleCreatePriceLevel() {
    const name = newPriceLevelName.trim();
    if (!name) {
      toast({ title: "Name required", description: "Enter a price level name.", variant: "destructive" });
      return;
    }
    const id = name.toLowerCase().replace(/\s+/g, "_");
    const fixedHit = FIXED_PRICE_LEVELS.find(
      (l) => l.id === id || l.name.toLowerCase() === name.toLowerCase(),
    );
    if (fixedHit) {
      selectPriceLevel(fixedHit.id);
      setCreatePriceLevelOpen(false);
      setNewPriceLevelName("");
      toast({ title: "Already exists", description: `${fixedHit.name} is already available.` });
      return;
    }
    toast({
      title: "Fixed price levels only",
      description: "Use Retail Price, Wholesale Price, or Dealer Price.",
      variant: "destructive",
    });
    setCreatePriceLevelOpen(false);
    setNewPriceLevelName("");
  }

  function invalidateStockViews() {
    void queryClient.invalidateQueries({ queryKey: ["/api/stock-items"] });
    void queryClient.invalidateQueries({ queryKey: ["stock-items"] });
    void queryClient.invalidateQueries({ queryKey: ["stock-items-picker"] });
    void queryClient.invalidateQueries({ queryKey: ["invoice-warehouse-stock"] });
    void queryClient.invalidateQueries({ queryKey: ["inventory"] });
    void queryClient.invalidateQueries({ queryKey: getListStockItemsQueryKey() });
  }

  function handleSave() {
    if (isEdit && !form.code.trim()) {
      toast({ title: "Error", description: "Item code is required.", variant: "destructive" });
      return;
    }
    if (!form.name.trim()) {
      toast({ title: "Error", description: "Item name is required.", variant: "destructive" });
      return;
    }

    const levelPricing = flushActiveLevelPricing(form);
    const retailSell = levelPricing.retail?.unitPrice;
    const resolvedUnitPrice =
      retailSell !== undefined && retailSell !== ""
        ? Number(retailSell) || 0
        : Number(form.unitPrice) || 0;

    const nextBatchNo = form.batchNo.trim();
    const nextBatches = mergeBatchMaps(
      itemBatches,
      isEdit ? loadLocalItemBatches(editId) : [],
      nextBatchNo
        ? [{
            batchNo: nextBatchNo,
            expiryDate: form.expiryDate.trim() || null,
            manufacturingDate: form.manufacturingDate.trim() || null,
            createdAt: new Date().toISOString(),
          }]
        : [],
    );

    const payload: Record<string, unknown> = {
      code: form.code.trim(),
      name: form.name.trim(),
      uom: form.uom.trim() || "Pcs",
      type: form.type,
      category: form.category.trim() || null,
      brand: form.brand.trim() || null,
      stockGroup: form.stockGroup.trim() || null,
      barcode: form.barcode.trim() || null,
      batchNo: nextBatchNo || null,
      expiryDate: form.expiryDate.trim() || null,
      manufacturingDate: form.manufacturingDate.trim() || null,
      batches: nextBatches,
      itemImage: form.itemImage || null,
      purchasePrice: Number(form.openingUnitPrice !== "" ? form.openingUnitPrice : form.purchasePrice) || 0,
      purchasePriceDate: form.purchasePriceDate || todayYmd(),
      unitPrice: resolvedUnitPrice,
      isActive: form.isActive,
      trackInventory: form.trackInventory,
      showInPos: form.showInPos,
      isWeightBased: form.isWeightBased,
      pricingMethod: form.pricingMethod,
      alternateUom: form.alternateUom.trim() || null,
      alternateQty: form.alternateUom.trim() ? Number(form.alternateQty) || 0 : 0,
      mainQty: form.alternateUom.trim() ? Number(form.mainQty) || 0 : 0,
    };
    // Create: always send opening qty. Edit: only when Opening Qty actually changed —
    // empty/unchanged must not send stockQty:0 (that tried to clear warehouse stock).
    if (!isEdit) {
      payload.stockQty = Number(form.openingQty) || 0;
    } else if (String(form.openingQty ?? "") !== String(initialOpeningQty ?? "")) {
      payload.stockQty = Number(form.openingQty) || 0;
    }

    const opts = {
      onSuccess: (created?: any) => {
        const itemId = isEdit ? editId : (created?.id ?? created?.data?.id);
        if (itemId != null) {
          saveItemLevelPrices(itemId, levelPricing);
          saveLocalItemBatches(itemId, nextBatches);
          setItemBatches(nextBatches);
        }
        toast({ title: isEdit ? "Updated" : "Created", description: isEdit ? "Item updated." : "Item created." });
        invalidateStockViews();
        void refetchPriceHistory();
        void queryClient.invalidateQueries({ queryKey: ["stock-item-purchase-prices"] });
        void queryClient.invalidateQueries({ queryKey: ["stock-item-detail"] });
        void queryClient.invalidateQueries({ queryKey: ["stock-items-picker"] });

        // If returned from document picker (Purchase Quotations, PO, Vendor Invoice)
        const searchParams = new URLSearchParams(window.location.search);
        const returnTo = searchParams.get("returnTo") || sessionStorage.getItem("bizone_stock_picker_return_url");
        if (returnTo) {
          sessionStorage.removeItem("bizone_stock_picker_return_url");
          const createdItem = created ?? { id: itemId, code: form.code, name: form.name, unitPrice: resolvedUnitPrice, uom: form.uom };
          sessionStorage.setItem("bizone_just_created_stock_item", JSON.stringify(createdItem));
          sessionStorage.setItem("bizone_stock_picker_reopen", "true");
          const sep = returnTo.includes("?") ? "&" : "?";
          const code = createdItem.code || form.code || "";
          setLocation(`${returnTo}${sep}createdStockCode=${encodeURIComponent(code)}&createdStockId=${itemId || ""}`);
          return;
        }

        setLocation("/stock");
      },
      onError: (e: any) => toast({ title: "Error", description: e.message, variant: "destructive" }),
    };

    if (isEdit) updateMutation.mutate({ id: editId, data: payload as any }, opts);
    else createMutation.mutate({ data: payload as any }, opts);
  }

  function handleDelete() {
    if (!isEdit) return;
    deleteMutation.mutate(
      { id: editId },
      {
        onSuccess: () => {
          toast({ title: "Deleted", description: "Item deleted." });
          invalidateStockViews();
          setLocation("/stock");
        },
        onError: (e: any) => toast({ title: "Error", description: e.message || "Failed to delete.", variant: "destructive" }),
      },
    );
  }

  if (isEdit && !loaded) {
    return <div className="py-20 text-center text-muted-foreground">Loading item…</div>;
  }

  if (isEdit && loaded && !(items as any[]).some((i) => Number(i.id) === editId)) {
    return (
      <div className="space-y-4 py-10 text-center">
        <p className="text-muted-foreground">Item not found.</p>
        <Button variant="outline" onClick={() => setLocation(returnTo || "/stock")}>Back to Item Master</Button>
      </div>
    );
  }

  return (
    <FormPageShell
      title={isEdit ? "Edit Stock Item" : "Create Stock Item"}
      backHref={returnTo || "/stock"}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <div>
            {isEdit && canManage && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    type="button"
                    variant="destructive"
                    size="icon"
                    disabled={deleting || saving}
                    title="Delete"
                    aria-label="Delete"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete Item?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This action cannot be undone. The item will be permanently deleted.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      className="bg-red-600 hover:bg-red-700"
                      onClick={handleDelete}
                      disabled={deleting}
                    >
                      {deleting ? "Deleting..." : "Delete"}
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
          <div className="flex gap-3">
            <ModalCancelButton onClick={() => setLocation("/stock")} />
            <ModalSaveButton
              type="button"
              onClick={handleSave}
              loading={saving}
              label="Save"
              loadingLabel="Saving..."
            />
          </div>
        </div>
      }
    >
      <div className="space-y-8">
        {/* Basic Information (includes pricing — no separate sidebar/tabs) */}
        <section className="space-y-4">
          <ModalSectionHeader icon={Package} title="Basic Information" />
          <div className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">
                Item Code <span className="text-destructive">*</span>
              </Label>
              <Input
                value={form.code}
                readOnly={!isEdit}
                className={!isEdit ? "bg-muted/40" : ""}
                onChange={(e) => setField("code", e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">
                Item Name <span className="text-destructive">*</span>
              </Label>
              <Input
                value={form.name}
                onChange={(e) => setField("name", e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">
                Item Type <span className="text-destructive">*</span>
              </Label>
              <Select
                value={form.type}
                onValueChange={(v) => setField("type", v)}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-60">
                  <div
                    className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-medium text-primary hover:bg-accent"
                    onClick={(e) => { e.preventDefault(); setNewItemTypeName(""); setCreateItemTypeOpen(true); }}
                  >
                    <Plus className="h-4 w-4" /> Create Item Type
                  </div>
                  <div className="my-1 border-t" />
                  {itemTypeOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">Stock Group</Label>
              <Select
                open={stockGroupOpen}
                onOpenChange={setStockGroupOpen}
                value={form.stockGroup || undefined}
                onValueChange={(v) => setField("stockGroup", v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select stock group" />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  <div
                    className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-medium text-primary hover:bg-accent"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => {
                      setEditingStockGroup(null);
                      setNewStockGroupName("");
                      setStockGroupOpen(false);
                      setCreateStockGroupOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" /> Create
                  </div>
                  <div className="my-1 border-t" />
                  {stockGroups.map((g) => (
                    <div
                      key={g}
                      className="flex items-center gap-1 rounded-sm px-2 py-1.5 text-sm hover:bg-accent"
                      onMouseDown={(e) => e.preventDefault()}
                    >
                      <button
                        type="button"
                        className="min-w-0 flex-1 truncate text-left"
                        onClick={() => {
                          setField("stockGroup", g);
                          setStockGroupOpen(false);
                        }}
                      >
                        {g}
                      </button>
                      <button
                        type="button"
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-[#2563EB] hover:bg-blue-50"
                        aria-label={`Edit ${g}`}
                        onClick={() => openEditStockGroup(g)}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-red-600 hover:bg-red-50"
                        aria-label={`Delete ${g}`}
                        onClick={() => handleDeleteStockGroup(g)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">Category</Label>
              <Input
                value={form.category}
                onChange={(e) => setField("category", e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">Brand</Label>
              <Input
                value={form.brand}
                onChange={(e) => setField("brand", e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">Batch wise detail</Label>
              {creatingBatch ? (
                <Input
                  ref={newBatchInputRef}
                  value={form.batchNo}
                  onChange={(e) => setField("batchNo", e.target.value)}
                  onBlur={commitNewBatch}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitNewBatch();
                    }
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setCreatingBatch(false);
                      setBatchSelectValue("");
                      setField("batchNo", "");
                    }
                  }}
                  placeholder="Enter batch no"
                />
              ) : (
                <Select
                  value={batchSelectValue || undefined}
                  onValueChange={(value) => {
                    if (value === CREATE_BATCH_VALUE) {
                      setCreatingBatch(true);
                      setBatchSelectValue("");
                      setField("batchNo", "");
                      setField("expiryDate", "");
                      setField("manufacturingDate", "");
                      return;
                    }
                    setBatchSelectValue(value);
                    const found = itemBatches.find((b) => b.batchNo === value);
                    setField("batchNo", value);
                    setField("expiryDate", found?.expiryDate || "");
                    setField("manufacturingDate", found?.manufacturingDate || "");
                  }}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Select batch" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={CREATE_BATCH_VALUE}>+ Create new batch</SelectItem>
                    {itemBatches.map((b) => (
                      <SelectItem
                        key={b.batchNo}
                        value={b.batchNo}
                        textValue={b.batchNo}
                        className="pr-10 [&>span:last-child]:w-full"
                      >
                        <span className="flex w-full items-center justify-between gap-3">
                          <span className="truncate">{b.batchNo}</span>
                          <span className="shrink-0 font-medium text-[#16A34A]">
                            {formatAvailLabel(b.availableQty, form.uom)}
                          </span>
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">Manufacturing date</Label>
              <SyncBridgeDatePicker
                value={form.manufacturingDate || ""}
                onChange={(v) => setField("manufacturingDate", v || "")}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">Expiry date</Label>
              <SyncBridgeDatePicker
                value={form.expiryDate || ""}
                onChange={(v) => setField("expiryDate", v || "")}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">UOM</Label>
              <Select
                value={form.uom}
                onValueChange={(v) => {
                  setField("uom", v);
                  setSubUomSelectKey((k) => k + 1);
                }}
              >
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-48">
                  <div
                    className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-medium text-primary hover:bg-accent"
                    onClick={(e) => { e.preventDefault(); setNewUomName(""); setCreateUomOpen(true); }}
                  >
                    <Plus className="h-4 w-4" /> Create New UOM
                  </div>
                  <div className="my-1 border-t" />
                  {uomOptions.map((o) => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">Sub UOM</Label>
              <Select key={`${form.uom}-${subUomSelectKey}`} onValueChange={(v) => addSubUom(v)}>
                <SelectTrigger>
                  <SelectValue placeholder={`Select Sub UOM for ${form.uom || "UOM"}`} />
                </SelectTrigger>
                <SelectContent className="max-h-48">
                  {subUomOptions.map((o) => (
                    <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {parseSubUoms(form.alternateUom).length > 0 ? (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {parseSubUoms(form.alternateUom).map((u) => (
                    <span
                      key={u}
                      className="inline-flex items-center gap-1 rounded-md border border-[#E5E7EB] bg-[#F8FAFC] px-2 py-0.5 text-[11px] text-[#374151]"
                    >
                      {u}
                      <button
                        type="button"
                        className="rounded p-0.5 text-[#9CA3AF] hover:bg-[#E5E7EB] hover:text-[#111827]"
                        onClick={() => removeSubUom(u)}
                        aria-label={`Remove ${u}`}
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">Price Levels</Label>
              <Select
                value={
                  FIXED_PRICE_LEVELS.some((l) => l.id === form.selectedPriceLevel)
                    ? form.selectedPriceLevel
                    : "retail"
                }
                onValueChange={(v) => selectPriceLevel(v)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="e.g. Distributor Price" />
                </SelectTrigger>
                <SelectContent className="max-h-60">
                  <div
                    className="flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-medium text-primary hover:bg-accent"
                    onClick={(e) => {
                      e.preventDefault();
                      setNewPriceLevelName("");
                      setCreatePriceLevelOpen(true);
                    }}
                  >
                    <Plus className="h-4 w-4" /> Create
                  </div>
                  <div className="my-1 border-t" />
                  {priceLevels.filter((l) => l.active !== false).map((level) => (
                    <SelectItem key={level.id} value={level.id}>{level.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </section>

        <section className="space-y-4">
          <div className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">Opening Qty</Label>
              <Input
                type="number"
                min={0}
                step="any"
                value={form.openingQty}
                onChange={(e) => setField("openingQty", e.target.value)}
                placeholder=""
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">Unit Price</Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={form.openingUnitPrice}
                onChange={(e) => {
                  const v = e.target.value;
                  setForm((f) => ({
                    ...f,
                    openingUnitPrice: v,
                    // Keep Purchase Cost in sync when opening unit price is set
                    purchasePrice: v !== "" ? v : f.purchasePrice,
                  }));
                }}
                placeholder=""
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">Total Value</Label>
              <Input
                readOnly
                value={(() => {
                  const q = Number(form.openingQty) || 0;
                  const p = Number(form.openingUnitPrice) || 0;
                  const total = q * p;
                  return total > 0 || (form.openingQty !== "" && form.openingUnitPrice !== "")
                    ? fmtMoney(total)
                    : "";
                })()}
                placeholder=""
                className="bg-muted/40"
              />
            </div>
          </div>

          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:gap-6">
            <div className="w-[140px] shrink-0 space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">Item Image</Label>
              <button
                type="button"
                className="flex h-[72px] w-full cursor-pointer flex-col items-center justify-center gap-0.5 rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-2 hover:border-[#2563EB]/50"
                onClick={() => imageInputRef.current?.click()}
              >
                {form.itemImage ? (
                  <img src={form.itemImage} alt="" className="h-12 w-12 rounded-md border object-cover" />
                ) : (
                  <>
                    <Camera className="h-5 w-5 text-[#2563EB]" />
                    <span className="text-xs font-semibold text-[#1E293B]">Add Image</span>
                  </>
                )}
              </button>
              {form.itemImage && (
                <button
                  type="button"
                  className="text-xs font-medium text-red-600 hover:underline"
                  onClick={() => setField("itemImage", "")}
                >
                  Remove
                </button>
              )}
              <input
                ref={imageInputRef}
                type="file"
                accept="image/png,image/jpeg,image/jpg,image/webp"
                className="hidden"
                onChange={(e) => handleImage(e.target.files?.[0] || null)}
              />
            </div>

            <div className="flex min-w-0 flex-1 flex-wrap items-end justify-between gap-x-6 gap-y-3 pb-2">
              <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
                <label className="flex items-center gap-2 text-sm text-[#111827]">
                  <Checkbox checked={form.trackInventory} onCheckedChange={(c) => setField("trackInventory", c === true)} />
                  Track Inventory
                </label>
                <label className="flex items-center gap-2 text-sm text-[#111827]">
                  <Checkbox checked={form.showInPos} onCheckedChange={(c) => setField("showInPos", c === true)} />
                  Show in POS
                </label>
                <label className="flex items-center gap-2 text-sm text-[#111827]">
                  <Checkbox
                    checked={form.isWeightBased}
                    onCheckedChange={(c) => {
                      const on = c === true;
                      setForm((f) => ({
                        ...f,
                        isWeightBased: on,
                        uom: on ? (f.uom.toLowerCase() === "kg" || f.uom.toLowerCase() === "kilogram" ? f.uom : "Kg") : f.uom,
                      }));
                    }}
                  />
                  Weight Based Product
                </label>
                <label className="flex items-center gap-2 text-sm text-[#111827]">
                  <Checkbox checked={form.isActive} onCheckedChange={(c) => setField("isActive", c === true)} />
                  Active
                </label>
              </div>

              <div className="w-full max-w-sm space-y-1.5 sm:w-[280px]">
                <Label className="text-sm font-medium text-[#111827]">Barcode</Label>
                <div className="flex gap-2">
                  <Input
                    value={form.barcode}
                    readOnly={!isEdit}
                    className={!isEdit ? "bg-muted/40" : ""}
                    onChange={(e) => setField("barcode", e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    className="shrink-0 gap-1.5"
                    onClick={() => toast({ title: "Scan", description: "Type the barcode or use a USB scanner." })}
                  >
                    <ScanLine className="h-4 w-4" /> Scan
                  </Button>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Purchase & Pricing — matches design */}
        <section className="space-y-4">
          <div>
            <h3 className="text-base font-semibold text-[#2563EB]">Purchase & Pricing</h3>
          </div>

          <div className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">
                Purchase Cost <span className="text-destructive">*</span>
              </Label>
              <Input
                type="number"
                min={0}
                step="0.01"
                value={form.purchasePrice}
                onChange={(e) => {
                  const v = e.target.value;
                  setForm((f) => {
                    const next = { ...f, purchasePrice: v };
                    const cost = parseFloat(v) || 0;
                    if (!f.autoUpdateSelling || !(cost > 0)) return next;
                    const markup = parseFloat(String(f.markupPct));
                    const margin = parseFloat(String(f.marginPct));
                    if (Number.isFinite(markup) && String(f.markupPct).trim() !== "") {
                      const sell = sellFromMarkup(cost, markup);
                      next.unitPrice = sell;
                      next.marginPct = sell ? calcMargin(cost, parseFloat(sell)) : f.marginPct;
                    } else if (Number.isFinite(margin) && String(f.marginPct).trim() !== "" && margin < 100) {
                      const sell = sellFromMargin(cost, margin);
                      next.unitPrice = sell;
                      next.markupPct = sell ? calcMarkup(cost, parseFloat(sell)) : f.markupPct;
                    }
                    return next;
                  });
                }}
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">
                Pricing Method <span className="text-destructive">*</span>
              </Label>
              <Select value={form.pricingMethod} onValueChange={(v) => setField("pricingMethod", v)}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="fixed">Fixed Price</SelectItem>
                  <SelectItem value="markup">Markup based</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">
                {form.selectedPriceLevel
                  ? `${priceLevels.find((l) => l.id === form.selectedPriceLevel)?.name || "Level"} Selling Price`
                  : form.isWeightBased
                    ? "Price per KG"
                    : "Selling Price"}{" "}
                <span className="text-destructive">*</span>
              </Label>
              {form.isWeightBased ? (
                <p className="text-[11px] text-[#6B7280]">Selling price is treated as rate per kilogram for POS weighing.</p>
              ) : null}
              <Input
                type="number"
                min={0}
                step="0.01"
                className={form.pricingMethod === "markup" && form.autoUpdateSelling ? "bg-muted/40" : ""}
                readOnly={form.pricingMethod === "markup" && form.autoUpdateSelling}
                value={form.unitPrice}
                onChange={(e) => {
                  const v = e.target.value;
                  setForm((f) => {
                    const cost = parseFloat(String(f.purchasePrice)) || 0;
                    const sell = parseFloat(v) || 0;
                    return {
                      ...f,
                      unitPrice: v,
                      markupPct: cost > 0 && v !== "" ? calcMarkup(cost, sell) : f.markupPct,
                      marginPct: sell > 0 && v !== "" ? calcMargin(cost, sell) : f.marginPct,
                    };
                  });
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-x-6 gap-y-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">
                {form.selectedPriceLevel ? "Markup % (selected level)" : "Markup %"}
              </Label>
              <div className="relative">
                <Input
                  type="number"
                  min={0}
                  step="0.01"
                  className="pr-8"
                  value={form.markupPct}
                  onChange={(e) => {
                    const v = e.target.value;
                    setForm((f) => {
                      const cost = parseFloat(String(f.purchasePrice)) || 0;
                      const markup = parseFloat(v);
                      const next = { ...f, markupPct: v };
                      if (cost > 0 && v !== "" && Number.isFinite(markup)) {
                        const sell = sellFromMarkup(cost, markup);
                        next.unitPrice = sell;
                        next.marginPct = sell ? calcMargin(cost, parseFloat(sell)) : "";
                      }
                      return next;
                    });
                  }}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-[#6B7280]">%</span>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">
                {form.selectedPriceLevel ? "Margin % (selected level)" : "Margin %"}
              </Label>
              <div className="relative">
                <Input
                  type="number"
                  min={0}
                  max={99.99}
                  step="0.01"
                  className="pr-8"
                  value={form.marginPct}
                  onChange={(e) => {
                    const v = e.target.value;
                    setForm((f) => {
                      const cost = parseFloat(String(f.purchasePrice)) || 0;
                      const margin = parseFloat(v);
                      const next = { ...f, marginPct: v };
                      if (cost > 0 && v !== "" && Number.isFinite(margin) && margin < 100) {
                        const sell = sellFromMargin(cost, margin);
                        next.unitPrice = sell;
                        next.markupPct = sell ? calcMarkup(cost, parseFloat(sell)) : "";
                      }
                      return next;
                    });
                  }}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-[#6B7280]">%</span>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-sm font-medium text-[#111827]">Effective from</Label>
              <SyncBridgeDatePicker
                value={form.purchasePriceDate || todayYmd()}
                onChange={(v) => setField("purchasePriceDate", v || todayYmd())}
              />
            </div>
          </div>

          <TooltipProvider>
            <label className="flex items-center gap-2 text-sm text-[#111827]">
              <Checkbox
                checked={form.autoUpdateSelling}
                onCheckedChange={(c) => setField("autoUpdateSelling", c === true)}
              />
              Auto update selling price when purchase cost changes
              <Tooltip>
                <TooltipTrigger asChild>
                  <button type="button" className="text-[#2563EB] hover:opacity-80">
                    <Info className="h-4 w-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-xs">
                  When enabled with Markup based pricing, selling price recalculates from purchase cost.
                </TooltipContent>
              </Tooltip>
            </label>
          </TooltipProvider>

          {isEdit && (
            <div className="space-y-2 pt-2">
              <h4 className="text-sm font-semibold text-[#111827]">Purchase Price History</h4>
              <div className="overflow-hidden rounded-md border border-[#E5E7EB]">
                <table className="w-full text-sm">
                  <thead className="bg-[#F9FAFB] text-left text-[#6B7280]">
                    <tr>
                      <th className="px-3 py-2 font-medium">Date</th>
                      <th className="px-3 py-2 font-medium">Purchase Cost</th>
                      <th className="px-3 py-2 font-medium">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    {priceHistory.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-3 py-4 text-center text-[#6B7280]">
                          No price changes yet. Save a new purchase cost with a date, or post a Vendor Invoice.
                        </td>
                      </tr>
                    ) : (
                      priceHistory.map((row) => (
                        <tr key={row.id} className="border-t border-[#E5E7EB]">
                          <td className="px-3 py-2 text-[#111827]">{formatDisplayDate(row.effectiveDate)}</td>
                          <td className="px-3 py-2 tabular-nums text-[#111827]">
                            {Number(row.purchasePrice).toLocaleString(undefined, {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </td>
                          <td className="px-3 py-2 text-[#6B7280]">
                            {row.sourceType === "vendor_invoice"
                              ? (row.sourceRef ? `Vendor Invoice ${row.sourceRef}` : "Vendor Invoice")
                              : "Item Master"}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      </div>

      <Dialog open={createUomOpen} onOpenChange={setCreateUomOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create New UOM</DialogTitle></DialogHeader>
          <Input value={newUomName} onChange={(e) => setNewUomName(e.target.value)} />
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateUomOpen(false)}>Cancel</Button>
            <Button onClick={handleCreateUom}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={createSubUomOpen} onOpenChange={setCreateSubUomOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create Sub UOM</DialogTitle></DialogHeader>
          <Input
            value={newSubUomName}
            onChange={(e) => setNewSubUomName(e.target.value)}
            placeholder=""
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleCreateSubUom();
              }
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateSubUomOpen(false)}>Cancel</Button>
            <Button onClick={handleCreateSubUom}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={createItemTypeOpen} onOpenChange={setCreateItemTypeOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create Item Type</DialogTitle></DialogHeader>
          <Input
            value={newItemTypeName}
            onChange={(e) => setNewItemTypeName(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateItemTypeOpen(false)}>Cancel</Button>
            <Button onClick={handleCreateItemType}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={createStockGroupOpen} onOpenChange={(open) => {
        setCreateStockGroupOpen(open);
        if (!open) {
          setEditingStockGroup(null);
          setNewStockGroupName("");
        }
      }}>
        <DialogContent>
          <DialogHeader><DialogTitle>{editingStockGroup ? "Edit Stock Group" : "Create Stock Group"}</DialogTitle></DialogHeader>
          <Input
            value={newStockGroupName}
            onChange={(e) => setNewStockGroupName(e.target.value)}
            placeholder=""
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleCreateStockGroup();
              }
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateStockGroupOpen(false)}>Cancel</Button>
            <Button onClick={handleCreateStockGroup}>{editingStockGroup ? "Save" : "Add"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={createPriceLevelOpen} onOpenChange={setCreatePriceLevelOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Create Price Level</DialogTitle></DialogHeader>
          <div className="space-y-1.5">
            <Label>Name</Label>
            <Input
              value={newPriceLevelName}
              onChange={(e) => setNewPriceLevelName(e.target.value)}
              placeholder=""
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleCreatePriceLevel();
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreatePriceLevelOpen(false)}>Cancel</Button>
            <Button onClick={handleCreatePriceLevel}>Add</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </FormPageShell>
  );
}
