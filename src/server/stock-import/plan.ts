import type { MessageCode } from "@/server/messages";
import { MAX_STOCK, QUANTITY_PATTERN, type StockMode, roundQuantity } from "@/server/stock/schema";
import type { RawRow } from "./parse";

export type ImportProduct = {
  id: string;
  sku: string;
  barcode: string | null;
  nameTh: string;
  nameJa: string;
  stock: number;
  // Only products sold by weight may have decimals.
  soldByWeight: boolean;
};

// What a row will do, decided from the file and the stock right now.
export type PlanRow = {
  line: number;
  // As typed in the file (shown when no product was found).
  typedKey: string;
  product: ImportProduct | null;
  mode: StockMode | null;
  quantity: number | null;
  note: string | null;
  before: number | null;
  after: number | null;
  status: "ok" | "unchanged" | "error";
  // A message code for an error, or for the "unchanged" notice.
  message: MessageCode | null;
};

const normalize = (value: string) => value.normalize("NFKC").trim();

const STOCK_IN = new Set(["in", "stockin", "stock in", "stock_in", "รับเข้า", "รับสินค้าเข้า", "入庫"]);
const COUNT = new Set([
  "count", "counted", "stocktake", "adjust", "adjustment", "set",
  "นับ", "นับสต็อก", "ปรับ", "ปรับสต็อก", "棚卸", "棚卸し", "在庫調整", "カウント",
]);

// Normalized the same way as the typed value (see the note in parse.ts).
const keys = (list: Set<string>) => new Set([...list].map((item) => normalize(item).toLowerCase()));
const STOCK_IN_KEYS = keys(STOCK_IN);
const COUNT_KEYS = keys(COUNT);

export function parseType(value: string): StockMode | null {
  const key = normalize(value).toLowerCase();
  if (STOCK_IN_KEYS.has(key)) return "stock_in";
  if (COUNT_KEYS.has(key)) return "adjustment";
  return null;
}

// "1,000" and full-width digits are fine. Up to 3 decimals (checked against the product).
function parseQuantity(value: string): number | null {
  const text = normalize(value).replace(/[,\s]/g, "");
  return QUANTITY_PATTERN.test(text) ? Number(text) : null;
}

export type ProductIndex = {
  bySku: Map<string, ImportProduct>;
  byLowerSku: Map<string, ImportProduct[]>;
  byBarcode: Map<string, ImportProduct>;
};

export function indexProducts(products: ImportProduct[]): ProductIndex {
  const index: ProductIndex = { bySku: new Map(), byLowerSku: new Map(), byBarcode: new Map() };
  for (const product of products) {
    index.bySku.set(product.sku, product);
    const lower = product.sku.toLowerCase();
    index.byLowerSku.set(lower, [...(index.byLowerSku.get(lower) ?? []), product]);
    if (product.barcode) index.byBarcode.set(product.barcode, product);
  }
  return index;
}

// SKU first (exact, then ignoring case when only one product fits); the barcode is used
// only when the row has no SKU.
function findProduct(row: RawRow, index: ProductIndex): ImportProduct | null {
  const sku = normalize(row.sku);
  if (sku) {
    const exact = index.bySku.get(sku);
    if (exact) return exact;
    const loose = index.byLowerSku.get(sku.toLowerCase());
    return loose && loose.length === 1 ? loose[0] : null;
  }
  return index.byBarcode.get(normalize(row.barcode)) ?? null;
}

export function planImport(rows: RawRow[], index: ProductIndex): PlanRow[] {
  const seen = new Set<string>();
  return rows.map((row): PlanRow => {
    const typedKey = normalize(row.sku) || normalize(row.barcode);
    const base: PlanRow = {
      line: row.line, typedKey, product: null, mode: null, quantity: null,
      note: null, before: null, after: null, status: "error", message: null,
    };
    const fail = (message: MessageCode, extra: Partial<PlanRow> = {}): PlanRow => ({
      ...base, ...extra, status: "error", message,
    });

    if (!typedKey) return fail("row_no_product_key");
    const product = findProduct(row, index);
    if (!product) return fail("row_unknown_product");
    if (seen.has(product.id)) return fail("row_duplicate", { product });
    seen.add(product.id);

    const mode = parseType(row.type);
    if (!mode) return fail("row_type_invalid", { product });
    const quantity = parseQuantity(row.quantity);
    if (quantity === null || (mode === "stock_in" && quantity <= 0)) {
      return fail(mode === "stock_in" ? "invalid_stock_quantity" : "invalid_quantity", { product, mode });
    }
    if (!product.soldByWeight && !Number.isInteger(quantity)) {
      return fail("whole_quantity_only", { product, mode });
    }
    const note = normalize(row.note) || null;
    if (note && note.length > 500) return fail("too_long", { product, mode, quantity });
    if (mode === "adjustment" && !note) return fail("note_required", { product, mode, quantity });

    const before = product.stock;
    const after = roundQuantity(mode === "stock_in" ? before + quantity : quantity);
    const known = { product, mode, quantity, note, before, after };
    if (after > MAX_STOCK) return fail("stock_too_large", known);
    if (after === before) return { ...base, ...known, status: "unchanged", message: "row_unchanged" };
    return { ...base, ...known, status: "ok", message: null };
  });
}

export function summarize(plan: PlanRow[]) {
  return {
    total: plan.length,
    ok: plan.filter((row) => row.status === "ok").length,
    unchanged: plan.filter((row) => row.status === "unchanged").length,
    errors: plan.filter((row) => row.status === "error").length,
  };
}
