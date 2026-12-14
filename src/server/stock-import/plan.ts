import type { MessageCode } from "@/server/messages";
import { parseContents } from "@/server/products/pack";
import { MAX_STOCK, QUANTITY_PATTERN, type StockMode, roundQuantity } from "@/server/stock/schema";
import type { RawRow } from "./parse";

export type ImportProduct = {
  id: string;
  sku: string;
  barcode: string | null;
  nameTh: string;
  nameJa: string;
  standardPrice: number;
  stock: number;
  // Only products sold by weight may have decimals.
  soldByWeight: boolean;
};

// A product the file asks to create (a SKU the shop doesn't have yet).
export type NewProduct = {
  sku: string;
  barcode: string | null;
  nameTh: string;
  nameJa: string;
  categoryId: string | null;
  taxRateId: string;
  standardPrice: number;
  // Required, like on the Add product form: the Owner's profit report needs it. Never put it
  // in a general audit entry.
  costPrice: number;
  soldByWeight: boolean;
  lowStockThreshold: number;
  // The pack (a second price), when the row has one.
  pack: { packNameId: string; nameTh: string; nameJa: string; contents: number; price: number; barcode: string | null } | null;
};

// What creating products needs to know; without it a file can only change stock.
export type PlanContext = {
  // Barcodes of packs: a new product may not use one (they are looked up with product barcodes at the register).
  packBarcodes?: ReadonlySet<string>;
  taxRates: { id: string; ratePercentage: number; isDefault: boolean }[];
  categories: { id: string; nameTh: string; nameJa: string }[];
  // The active pack names (Pack Names screen) a new product's pack may use.
  packNames?: { id: string; nameTh: string; nameJa: string }[];
  // Creating a product takes product.manage and product.price.edit, like the Add product form.
  canCreate: boolean;
};

// What a row will do, decided from the file and the stock right now.
export type PlanRow = {
  line: number;
  // As typed in the file (shown when no product was found).
  typedKey: string;
  product: ImportProduct | null;
  // Set when the row creates a product (then `product` is null and `before` is 0).
  newProduct: NewProduct | null;
  mode: StockMode | null;
  quantity: number | null;
  note: string | null;
  before: number | null;
  after: number | null;
  status: "ok" | "unchanged" | "error";
  // Filled in when the product was created (for the audit log).
  createdId?: string;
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

const loose = (value: string) => value.normalize("NFKC").toLowerCase().replace(/\s+/g, "");

const YES = new Set(["yes", "y", "true", "1", "weight", "kg", "はい", "ใช่", "重量", "計り売り", "ขายตามน้ำหนัก"].map(loose));
const NO = new Set(["", "no", "n", "false", "0", "piece", "いいえ", "ไม่", "ไม่ใช่", "個"].map(loose));

const SKU_PATTERN = /^[A-Za-z0-9._\-/]+$/;

// True when the row's names or price are filled in and differ from the product that has this SKU.
// Empty cells mean "only change the stock" and never conflict.
function describesAnotherProduct(row: RawRow, product: ImportProduct): boolean {
  const differs = (typed: string | undefined, stored: string) => !!typed && typed.trim() !== "" && loose(typed) !== loose(stored);
  if (differs(row.nameTh, product.nameTh) || differs(row.nameJa, product.nameJa)) return true;
  const priceText = normalize(row.price ?? "").replace(/[,\s¥円]/g, "");
  return priceText !== "" && (!/^\d{1,8}$/.test(priceText) || Number(priceText) !== product.standardPrice);
}

// Any of these on a row with an unknown SKU means "create this product".
const wantsCreate = (row: RawRow) => [row.nameTh, row.nameJa, row.price].some((value) => value && value.trim() !== "");

export function planImport(rows: RawRow[], index: ProductIndex, context?: PlanContext): PlanRow[] {
  const seen = new Set<string>();
  const seenNewBarcodes = new Set<string>();
  return rows.map((row): PlanRow => {
    const typedKey = normalize(row.sku) || normalize(row.barcode);
    const base: PlanRow = {
      line: row.line, typedKey, product: null, newProduct: null, mode: null, quantity: null,
      note: null, before: null, after: null, status: "error", message: null,
    };
    const fail = (message: MessageCode, extra: Partial<PlanRow> = {}): PlanRow => ({
      ...base, ...extra, status: "error", message,
    });

    if (!typedKey) return fail("row_no_product_key");
    const product = findProduct(row, index);
    if (!product) {
      const sku = normalize(row.sku);
      // Only a row with product details, a SKU nobody has (in any letter case) and a
      // context that allows it creates a product; anything else is an unknown product.
      if (!context || !sku || !wantsCreate(row) || index.byLowerSku.has(sku.toLowerCase())) {
        return fail("row_unknown_product");
      }
      return planCreate(row, sku, context, index, seen, seenNewBarcodes, base);
    }
    if (seen.has(product.id)) return fail("row_duplicate", { product });
    seen.add(product.id);
    // A row that describes a product (names, price) must describe THIS product. If the SKU is
    // taken by a different one, stopping here is safer than changing the stock of a product
    // the person did not mean.
    if (describesAnotherProduct(row, product)) return fail("row_sku_taken", { product });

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

// A row for a product that doesn't exist yet: checks every field the Add product form
// checks, then the quantity becomes its opening stock.
function planCreate(
  row: RawRow,
  typedSku: string,
  context: PlanContext,
  index: ProductIndex,
  seen: Set<string>,
  seenBarcodes: Set<string>,
  base: PlanRow,
): PlanRow {
  const fail = (message: MessageCode, extra: Partial<PlanRow> = {}): PlanRow => ({
    ...base, ...extra, status: "error", message,
  });
  if (!context.canCreate) return fail("no_permission");

  const sku = typedSku.toUpperCase();
  if (sku.length > 40) return fail("too_long");
  if (!SKU_PATTERN.test(sku)) return fail("invalid_sku");
  if (seen.has(`new:${sku}`)) return fail("row_duplicate");
  seen.add(`new:${sku}`);

  // Names are kept exactly as typed (normalizing would alter Thai text).
  const nameTh = (row.nameTh ?? "").trim();
  const nameJa = (row.nameJa ?? "").trim();
  if (!nameTh || !nameJa) return fail("row_names_required");
  if (nameTh.length > 200 || nameJa.length > 200) return fail("too_long");

  const priceText = normalize(row.price ?? "").replace(/[,\s¥円]/g, "");
  if (!/^\d{1,8}$/.test(priceText) || Number(priceText) <= 0) return fail("invalid_price");
  const standardPrice = Number(priceText);

  // The cost is required too (0 is fine, for gifts).
  const costText = normalize(row.cost ?? "").replace(/[,\s¥円]/g, "");
  if (costText === "") return fail("row_cost_required");
  if (!/^\d{1,8}$/.test(costText)) return fail("invalid_cost");
  const costPrice = Number(costText);

  const barcodeText = normalize(row.barcode);
  if (barcodeText.length > 32) return fail("too_long");
  if (!/^[A-Za-z0-9]*$/.test(barcodeText)) return fail("invalid_barcode");
  const barcode = barcodeText === "" ? null : barcodeText;
  if (barcode && (index.byBarcode.has(barcode) || seenBarcodes.has(barcode) || context.packBarcodes?.has(barcode))) return fail("duplicate_barcode");

  const taxText = normalize(row.taxRate ?? "").replace(/%/g, "").trim();
  let taxRate = context.taxRates.find((rate) => rate.isDefault);
  if (taxText !== "") {
    const wanted = Number(taxText);
    taxRate = Number.isFinite(wanted) ? context.taxRates.find((rate) => Math.abs(rate.ratePercentage - wanted) < 0.0001) : undefined;
  }
  if (!taxRate) return fail("row_tax_rate_unknown");

  let categoryId: string | null = null;
  const categoryText = (row.category ?? "").trim();
  if (categoryText !== "") {
    const wanted = loose(categoryText);
    const match = context.categories.find((category) => loose(category.nameTh) === wanted || loose(category.nameJa) === wanted);
    if (!match) return fail("row_category_unknown");
    categoryId = match.id;
  }

  const weightKey = loose(row.soldByWeight ?? "");
  if (!YES.has(weightKey) && !NO.has(weightKey)) return fail("row_flag_invalid");
  const soldByWeight = YES.has(weightKey);

  const thresholdText = normalize(row.lowStock ?? "").replace(/,/g, "");
  if (thresholdText !== "" && !/^\d{1,7}$/.test(thresholdText)) return fail("invalid_quantity");
  const lowStockThreshold = thresholdText === "" ? 0 : Number(thresholdText);

  // The pack: all four cells empty = no pack. Its barcode may not be any product's or pack's.
  const packCells = [row.packName, row.packContents, row.packPrice, row.packBarcode].map((cell) => normalize(cell ?? ""));
  let pack: NewProduct["pack"] = null;
  if (packCells.some((cell) => cell !== "")) {
    const packNameText = (row.packName ?? "").trim();
    if (packNameText === "") return fail("row_pack_name_required");
    const wantedName = loose(packNameText);
    const packName = (context.packNames ?? []).find((candidate) => loose(candidate.nameTh) === wantedName || loose(candidate.nameJa) === wantedName);
    if (!packName) return fail("row_pack_name_unknown");
    const contents = parseContents(packCells[1].replace(/,/g, ""), soldByWeight);
    if (contents === null) return fail("invalid_pack_contents");
    const packPriceText = packCells[2].replace(/[,\s¥円]/g, "");
    if (!/^\d{1,8}$/.test(packPriceText) || Number(packPriceText) <= 0) return fail("invalid_price");
    const packBarcode = packCells[3];
    if (packBarcode.length > 32) return fail("too_long");
    if (!/^[A-Za-z0-9]*$/.test(packBarcode)) return fail("invalid_barcode");
    if (packBarcode && (packBarcode === barcode || index.byBarcode.has(packBarcode) || seenBarcodes.has(packBarcode) || context.packBarcodes?.has(packBarcode))) {
      return fail("duplicate_barcode");
    }
    pack = { packNameId: packName.id, nameTh: packName.nameTh, nameJa: packName.nameJa, contents, price: Number(packPriceText), barcode: packBarcode === "" ? null : packBarcode };
  }

  // Type may be left empty for a new product; the quantity is the opening stock either way.
  if (normalize(row.type) !== "" && !parseType(row.type)) return fail("row_type_invalid");
  const quantityText = normalize(row.quantity);
  const quantity = quantityText === "" ? 0 : parseQuantity(row.quantity);
  if (quantity === null) return fail("invalid_quantity");
  if (!soldByWeight && !Number.isInteger(quantity)) return fail("whole_quantity_only");
  const note = normalize(row.note) || null;
  if (note && note.length > 500) return fail("too_long");

  if (barcode) seenBarcodes.add(barcode);
  if (pack?.barcode) seenBarcodes.add(pack.barcode);
  return {
    ...base,
    typedKey: sku,
    newProduct: { sku, barcode, nameTh, nameJa, categoryId, taxRateId: taxRate.id, standardPrice, costPrice, soldByWeight, lowStockThreshold, pack },
    mode: quantity > 0 ? "stock_in" : null,
    quantity,
    note,
    before: 0,
    after: quantity,
    status: "ok",
    message: null,
  };
}

export function summarize(plan: PlanRow[]) {
  return {
    total: plan.length,
    created: plan.filter((row) => row.newProduct !== null && row.status === "ok").length,
    ok: plan.filter((row) => row.status === "ok").length,
    unchanged: plan.filter((row) => row.status === "unchanged").length,
    errors: plan.filter((row) => row.status === "error").length,
  };
}
