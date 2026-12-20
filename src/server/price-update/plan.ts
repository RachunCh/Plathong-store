import type { MessageCode } from "@/server/messages";
import { clean } from "@/server/stock-import/parse";
import type { PriceFile, RawPriceRow } from "./parse";

// What a price file would do, worked out without touching the database. Only the price columns the file has are
// looked at, and an empty cell leaves that price as it is.

export type PriceProduct = {
  id: string;
  sku: string;
  nameTh: string;
  nameJa: string;
  taxRateId: string;
  standardPrice: number;
  costPrice: number | null;
  pack: { id: string; price: number; groupPrices: Map<string, number> } | null;
  // Special prices of the customer groups (group id -> yen).
  groupPrices: Map<string, number>;
};

export type PriceContext = {
  // The tax rates a product may be given (active ones).
  taxRates: { id: string; ratePercentage: number }[];
  // Every tax rate, to show a product's current rate.
  allTaxRates: { id: string; ratePercentage: number }[];
  groups: { id: string; name: string }[];
};

export type PriceChange =
  | { field: "taxRate"; before: number | null; after: number; taxRateId: string }
  | { field: "price"; before: number; after: number }
  | { field: "cost"; before: number | null; after: number }
  | { field: "packPrice"; before: number; after: number; packId: string }
  | { field: "packGroupPrice"; group: string; groupId: string; packId: string; before: number | null; after: number }
  | { field: "groupPrice"; group: string; groupId: string; before: number | null; after: number };

export type PricePlanRow = {
  line: number;
  sku: string;
  product: PriceProduct | null;
  changes: PriceChange[];
  status: "ok" | "unchanged" | "error";
  message: MessageCode | null;
};

const normalize = (value: string) => value.normalize("NFKC").trim();

// Whole yen, above zero ("1,980", "¥1980", "1980円" and full-width digits are fine).
function parseYen(value: string, allowZero: boolean): number | null {
  const text = normalize(value).replace(/[,\s¥円]/g, "");
  if (!/^\d{1,8}$/.test(text)) return null;
  const yen = Number(text);
  return yen === 0 && !allowZero ? null : yen;
}

export function planPriceUpdate(file: PriceFile, bySku: Map<string, PriceProduct>, context: PriceContext): PricePlanRow[] {
  const groupByName = new Map(context.groups.map((group) => [clean(group.name), group]));
  const seen = new Set<string>();
  return file.rows.map((raw): PricePlanRow => {
    const base = { line: raw.line, sku: normalize(raw.sku), product: null, changes: [] as PriceChange[] };
    const fail = (message: MessageCode, product: PriceProduct | null = null): PricePlanRow => ({ ...base, product, status: "error", message });

    if (base.sku === "") return fail("row_no_product_key");
    const product = bySku.get(base.sku.toLowerCase()) ?? null;
    if (!product) return fail("row_unknown_product");
    if (seen.has(product.id)) return fail("row_duplicate", product);
    seen.add(product.id);

    const changes: PriceChange[] = [];
    const taxText = normalize(raw.taxRate ?? "").replace(/%/g, "").trim();
    if (taxText !== "") {
      const wanted = Number(taxText);
      const rate = Number.isFinite(wanted) ? context.taxRates.find((candidate) => Math.abs(candidate.ratePercentage - wanted) < 0.0001) : undefined;
      if (!rate) return fail("row_tax_rate_unknown", product);
      if (rate.id !== product.taxRateId) {
        const current = context.allTaxRates.find((candidate) => candidate.id === product.taxRateId);
        changes.push({ field: "taxRate", before: current?.ratePercentage ?? null, after: rate.ratePercentage, taxRateId: rate.id });
      }
    }
    if ((raw.price ?? "") !== "") {
      const price = parseYen(raw.price!, false);
      if (price === null) return fail("invalid_price", product);
      if (price !== product.standardPrice) changes.push({ field: "price", before: product.standardPrice, after: price });
    }
    if ((raw.cost ?? "") !== "") {
      const cost = parseYen(raw.cost!, true);
      if (cost === null) return fail("invalid_cost", product);
      if (cost !== product.costPrice) changes.push({ field: "cost", before: product.costPrice, after: cost });
    }
    if ((raw.packPrice ?? "") !== "") {
      if (!product.pack) return fail("price_update_no_pack", product);
      const price = parseYen(raw.packPrice!, false);
      if (price === null) return fail("invalid_price", product);
      if (price !== product.pack.price) changes.push({ field: "packPrice", before: product.pack.price, after: price, packId: product.pack.id });
    }
    for (const [groupName, cell] of Object.entries(raw.groupPrices)) {
      if (cell === "") continue;
      const group = groupByName.get(groupName);
      if (!group) return fail("price_update_group_unknown", product);
      const price = parseYen(cell, false);
      if (price === null) return fail("invalid_price", product);
      const before = product.groupPrices.get(group.id) ?? null;
      if (price !== before) changes.push({ field: "groupPrice", group: group.name, groupId: group.id, before, after: price });
    }
    for (const [groupName, cell] of Object.entries(raw.packGroupPrices)) {
      if (cell === "") continue;
      const group = groupByName.get(groupName);
      if (!group) return fail("price_update_group_unknown", product);
      if (!product.pack) return fail("price_update_no_pack", product);
      const price = parseYen(cell, false);
      if (price === null) return fail("invalid_price", product);
      const before = product.pack.groupPrices.get(group.id) ?? null;
      if (price !== before) changes.push({ field: "packGroupPrice", group: group.name, groupId: group.id, packId: product.pack.id, before, after: price });
    }
    return { ...base, product, changes, status: changes.length > 0 ? "ok" : "unchanged", message: changes.length > 0 ? null : "price_update_unchanged" };
  });
}

export function summarizePrices(plan: PricePlanRow[]) {
  return {
    total: plan.length,
    ok: plan.filter((row) => row.status === "ok").length,
    unchanged: plan.filter((row) => row.status === "unchanged").length,
    errors: plan.filter((row) => row.status === "error").length,
  };
}

// Every group a file mentions must exist (checked once, so a wrong header is one clear message, not a message per row).
export function unknownGroups(file: PriceFile, context: PriceContext): string[] {
  const known = new Set(context.groups.map((group) => clean(group.name)));
  return [...file.groups, ...file.packGroups].filter((name) => !known.has(name));
}

export type { RawPriceRow };
