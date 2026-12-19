import "server-only";

import { db } from "@/db";
import { productImageUrl } from "@/server/storage";
import { type SalePack, type SaleProduct, loadCustomer, loadFeeRate, loadGroupPrices, loadPackGroupPrices, loadPacks, loadPacksByProduct, loadProducts } from "./cart";
import { bundleSplit } from "./bundles";
import { type LineRequest, mergeLines, stockMilli } from "./lines";
import { type SetRequest, loadSets, mergeSets } from "./sets";
import type { FeeCode, ParcelInput } from "./delivery";
import { type Discount, MAX_LINES, MAX_QUANTITY, calculateSale, discountRates } from "./calc";

export type QuoteProblem =
  | "product_not_found"
  | "product_inactive"
  | "pack_not_found"
  | "invalid_quantity"
  | "whole_quantity_only"
  | "out_of_stock";

export type QuoteSetProblem = "set_not_found" | "set_inactive" | "set_unavailable" | "invalid_quantity" | "out_of_stock";

// A set in the cart, worked out into its products at the set's prices.
export type QuoteSet = {
  setId: string;
  nameTh: string;
  nameJa: string;
  count: number;
  items: {
    productId: string;
    sku: string;
    nameTh: string;
    nameJa: string;
    // What the whole order takes of this product from this set (one set's quantity times the count).
    quantity: number;
    unitPrice: number;
    lineTotal: number | null;
    ratePercentage: number;
  }[];
  // Null while the set can't be priced.
  total: number | null;
  problem: QuoteSetProblem | null;
};

export type QuoteLine = {
  productId: string;
  // Set when the line is a pack (Box of 10); then quantity counts packs.
  packId: string | null;
  packNameTh: string | null;
  packNameJa: string | null;
  packContents: number | null;
  sku: string;
  nameTh: string;
  nameJa: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number;
  priceSource: "standard" | "group" | "free";
  // Given away: the line is ¥0.
  free: boolean;
  // Loose pieces that make up whole packs are charged at the pack price (the pieces left over at the piece
  // price): "6 pieces = 1 pack + 1 piece". Null when nothing is bundled. `lineTotal` is the total of both.
  bundle: { packs: number; rest: number; packNameTh: string; packNameJa: string; packContents: number; packPrice: number } | null;
  // Null while the line can't be priced (an unknown product, a bad quantity).
  lineTotal: number | null;
  ratePercentage: number;
  stock: number;
  soldByWeight: boolean;
  problem: QuoteProblem | null;
};

// One tax rate in the cart: what its products cost (what a discount on that rate comes off) and the
// discount that was worked out for it (0 when none).
export type QuoteRate = { rate: number; base: number; discount: number };

export type Quote = {
  // The tax rates of the products in the cart, highest first: the register has one discount box per rate.
  rates: QuoteRate[];
  lines: QuoteLine[];
  sets: QuoteSet[];
  customer: { id: string; name: string; groupName: string } | null;
  customerProblem: "customer_not_found" | "customer_inactive" | null;
  subtotal: number | null;
  discountAmount: number | null;
  total: number | null;
  taxLines: { ratePercentage: number; taxableIncl: number; taxAmount: number }[];
  // A reason the discount can't be used, if it can't.
  discountProblem: "invalid_discount" | "discount_too_large" | null;
  // Delivery charges need the standard 10% tax rate to exist.
  feeProblem: "fee_tax_rate_missing" | null;
  // True when the cart could be paid as it is right now.
  ready: boolean;
};

export type QuoteInput = {
  lines: LineRequest[];
  sets?: SetRequest[];
  customerId: string | null;
  discount: Discount;
  fees?: { code: FeeCode; amount: number }[];
  // The parcels of a home delivery: their delivery and additional fees are taxed at the standard 10% rate.
  parcels?: ParcelInput[];
  // Stock the order being edited holds (product id -> units): it is put back when saving, so it counts
  // as available here.
  giveBack?: Map<string, number>;
};

// What the register shows for the cart: every price, the tax and the total, worked out
// on the server with the same rules as the checkout. Nothing is locked or saved, and the
// checkout checks everything again when the sale is paid.
export async function quoteSale(input: QuoteInput): Promise<Quote> {
  const merged = mergeLines(input.lines.slice(0, MAX_LINES));
  const ids = [...new Set(merged.map((line) => line.productId))];
  const packIds = [...new Set(merged.flatMap((line) => (line.packId ? [line.packId] : [])))];

  const mergedSets = mergeSets((input.sets ?? []).slice(0, MAX_LINES));
  const setsById = await loadSets(db, mergedSets.map((set) => set.setId));
  const setProductIds = [...setsById.values()].flatMap((set) => set.items.map((item) => item.productId));

  const found = await loadProducts(db, [...new Set([...ids, ...setProductIds])], false);
  const foundPacks = await loadPacks(db, packIds);
  const productPackOf = await loadPacksByProduct(db, ids);
  const allPackIds = [...new Set([...packIds, ...[...productPackOf.values()].map((pack) => pack.id)])];

  let customer: Quote["customer"] = null;
  let customerProblem: Quote["customerProblem"] = null;
  let groupPrices = new Map<string, number>();
  let packGroupPrices = new Map<string, number>();
  if (input.customerId) {
    const row = await loadCustomer(db, input.customerId);
    if (!row) customerProblem = "customer_not_found";
    else if (!row.isActive) customerProblem = "customer_inactive";
    else {
      customer = { id: row.id, name: row.name, groupName: row.groupName };
      groupPrices = await loadGroupPrices(db, row.groupId, ids);
      packGroupPrices = await loadPackGroupPrices(db, row.groupId, allPackIds);
    }
  }

  // A product's loose units and its packs share one stock, so the check adds them up.
  const usedMilli = new Map<string, number>();
  for (const line of merged) {
    const pack = line.packId ? (foundPacks.get(line.packId) ?? null) : null;
    usedMilli.set(line.productId, (usedMilli.get(line.productId) ?? 0) + stockMilli(line, pack));
  }

  // What the sets take out of the stock too.
  for (const set of mergedSets) {
    for (const item of setsById.get(set.setId)?.items ?? []) {
      usedMilli.set(item.productId, (usedMilli.get(item.productId) ?? 0) + item.quantity * set.count * 1000);
    }
  }

  const quoteSets: QuoteSet[] = mergedSets.map((set) => {
    const definition = setsById.get(set.setId);
    const items: QuoteSet["items"] = (definition?.items ?? []).flatMap((item) => {
      const product = found.get(item.productId);
      return product
        ? [{ productId: product.id, sku: product.sku, nameTh: product.nameTh, nameJa: product.nameJa, quantity: item.quantity * set.count, unitPrice: item.price, lineTotal: null, ratePercentage: Number(product.ratePercentage) }]
        : [];
    });
    let problem: QuoteSetProblem | null = null;
    if (!definition) problem = "set_not_found";
    else if (!definition.isActive) problem = "set_inactive";
    else if (!set.valid) problem = "invalid_quantity";
    else if (definition.items.length === 0 || definition.items.some((item) => { const product = found.get(item.productId); return !product || !product.isActive || product.soldByWeight; })) problem = "set_unavailable";
    else if (definition.items.some((item) => item.quantity * set.count > MAX_QUANTITY)) problem = "invalid_quantity";
    else if (definition.items.some((item) => (usedMilli.get(item.productId) ?? 0) / 1000 > found.get(item.productId)!.stock + (input.giveBack?.get(item.productId) ?? 0))) problem = "out_of_stock";
    return { setId: set.setId, nameTh: definition?.nameTh ?? "", nameJa: definition?.nameJa ?? "", count: set.count, items, total: null, problem };
  });

  const lines: QuoteLine[] = merged.map((line) => {
    const { productId } = line;
    const product: SaleProduct | undefined = found.get(productId);
    const quantity = line.milli / 1000;
    const pack: SalePack | null = line.packId ? (foundPacks.get(line.packId) ?? null) : null;
    const packFields = {
      packId: line.packId,
      packNameTh: pack?.nameTh ?? null,
      packNameJa: pack?.nameJa ?? null,
      packContents: pack?.contents ?? null,
    };
    if (!product) {
      return {
        productId, ...packFields, free: line.free, bundle: null, sku: "", nameTh: "", nameJa: "", imageUrl: null, quantity, unitPrice: 0,
        priceSource: "standard", lineTotal: null, ratePercentage: 0, stock: 0, soldByWeight: false,
        problem: "product_not_found",
      };
    }
    const special = pack ? packGroupPrices.get(pack.id) : groupPrices.get(productId);
    let problem: QuoteProblem | null = null;
    if (!product.isActive) problem = "product_inactive";
    else if (line.packId && pack?.productId !== productId) problem = "pack_not_found";
    else if (!line.valid || quantity <= 0) problem = "invalid_quantity";
    else if ((pack || !product.soldByWeight) && !Number.isInteger(quantity)) problem = "whole_quantity_only";
    else if ((usedMilli.get(productId) ?? 0) / 1000 > product.stock + (input.giveBack?.get(productId) ?? 0)) problem = "out_of_stock";
    const unitPrice = line.free ? 0 : (special ?? (pack ? pack.price : product.standardPrice));
    // Loose pieces of a product with a pack: every whole pack's worth is charged at the pack price.
    const offer = !line.free && !pack && !product.soldByWeight ? productPackOf.get(productId) : undefined;
    const specialPack = offer ? packGroupPrices.get(offer.id) : undefined;
    const split = offer ? bundleSplit(quantity, unitPrice, { contents: offer.contents, price: specialPack ?? offer.price }) : null;
    return {
      productId,
      ...packFields,
      bundle: split && offer ? { ...split, packNameTh: offer.nameTh, packNameJa: offer.nameJa, packContents: offer.contents, packPrice: specialPack ?? offer.price } : null,
      sku: product.sku,
      nameTh: product.nameTh,
      nameJa: product.nameJa,
      imageUrl: productImageUrl(product.imagePath),
      quantity,
      free: line.free,
      unitPrice,
      priceSource: line.free ? "free" : special === undefined ? "standard" : "group",
      lineTotal: null,
      ratePercentage: Number(product.ratePercentage),
      stock: product.stock + (input.giveBack?.get(productId) ?? 0),
      soldByWeight: pack ? false : product.soldByWeight,
      problem,
    };
  });

  // Price every line that can be priced; the others are shown with their problem.
  const pricing = lines.filter((line) => line.problem === null || line.problem === "out_of_stock");
  const fees = input.fees ?? [];
  const parcels = input.parcels ?? [];
  const feeRate = fees.length > 0 || parcels.length > 0 ? await loadFeeRate(db) : null;
  const feeProblem: Quote["feeProblem"] = (fees.length > 0 || parcels.length > 0) && !feeRate ? "fee_tax_rate_missing" : null;
  // The products first, then the delivery charges (their totals are not shown per line).
  // A bundled line is worked out as its packs and its left-over pieces, shown as one line.
  const partsOf = (line: QuoteLine) =>
    line.bundle
      ? [
          { unitPrice: line.bundle.packPrice, quantity: line.bundle.packs },
          ...(line.bundle.rest > 0 ? [{ unitPrice: line.unitPrice, quantity: line.bundle.rest }] : []),
        ]
      : [{ unitPrice: line.unitPrice, quantity: line.quantity }];
  const pricedSets = quoteSets.filter((set) => set.problem === null || set.problem === "out_of_stock");
  const calcLines = [
    ...pricing.flatMap((line) =>
      partsOf(line).map((part) => ({
        taxRateId: String(line.ratePercentage),
        ratePercentage: line.ratePercentage,
        unitPrice: part.unitPrice,
        quantity: part.quantity,
        free: line.free,
      })),
    ),
    ...pricedSets.flatMap((set) =>
      set.items.map((item) => ({
        taxRateId: String(item.ratePercentage),
        ratePercentage: item.ratePercentage,
        unitPrice: item.unitPrice,
        quantity: item.quantity,
        free: false,
      })),
    ),
    ...(feeRate
      ? parcels.flatMap((parcel) =>
          [parcel.deliveryFee, ...(parcel.extraFee ? [parcel.extraFee] : [])].map((amount) => ({
            taxRateId: String(Number(feeRate.ratePercentage)),
            ratePercentage: feeRate.ratePercentage,
            unitPrice: amount,
            quantity: 1,
            noDiscount: true,
          })),
        )
      : []),
    ...(feeRate
      ? fees.map((fee) => ({
          taxRateId: String(Number(feeRate.ratePercentage)),
          ratePercentage: feeRate.ratePercentage,
          unitPrice: fee.amount,
          quantity: 1,
          noDiscount: true,
        }))
      : []),
  ];
  // The register may still hold a discount for a tax rate that was just taken out of the cart: it is left
  // out here (the checkout is strict and refuses it).
  const plain = calculateSale(calcLines, { type: "none" });
  const present = new Set(plain.ok ? plain.rateBases.map((entry) => entry.rate) : []);
  const typed = discountRates(input.discount).filter((entry) => present.has(entry.rate));
  const calculation = calculateSale(calcLines, typed.length > 0 ? { type: "rates", rates: typed } : { type: "none" });
  // Each quote line gets the total of its parts.
  const assignTotals = (totals: number[]) => {
    let at = 0;
    for (const line of pricing) {
      const count = partsOf(line).length;
      line.lineTotal = totals.slice(at, at + count).reduce((sum, value) => sum + value, 0);
      at += count;
    }
    for (const set of pricedSets) {
      set.items.forEach((item, index) => {
        item.lineTotal = totals[at + index];
      });
      set.total = set.items.reduce((sum, item) => sum + (item.lineTotal ?? 0), 0);
      at += set.items.length;
    }
  };

  let discountProblem: Quote["discountProblem"] = null;
  let subtotal: number | null = null;
  let discountAmount: number | null = null;
  let total: number | null = null;
  let taxLines: Quote["taxLines"] = [];
  if (calculation.ok) {
    subtotal = calculation.subtotal;
    discountAmount = calculation.discountAmount;
    total = calculation.total;
    taxLines = calculation.taxLines.map((taxLine) => ({
      ratePercentage: taxLine.ratePercentage,
      taxableIncl: taxLine.taxableIncl,
      taxAmount: taxLine.taxAmount,
    }));
    assignTotals(calculation.lineTotals);
  } else if (calculation.error === "invalid_discount" || calculation.error === "discount_too_large") {
    discountProblem = calculation.error;
    // The cart itself is fine: show its totals without the discount.
    if (plain.ok) {
      subtotal = plain.subtotal;
      discountAmount = 0;
      total = plain.total;
      assignTotals(plain.lineTotals);
    }
  }

  const ready =
    lines.length + quoteSets.length > 0 &&
    lines.every((line) => line.problem === null) &&
    quoteSets.every((set) => set.problem === null) &&
    customerProblem === null &&
    discountProblem === null &&
    feeProblem === null &&
    calculation.ok;

  const shown = calculation.ok ? calculation : plain;
  const rates: QuoteRate[] = shown.ok
    ? shown.rateBases.map((entry) => ({ rate: entry.rate, base: entry.base, discount: shown.discounts.find((discount) => discount.rate === entry.rate)?.amount ?? 0 }))
    : [];
  return { rates, lines, sets: quoteSets, customer, customerProblem, subtotal, discountAmount, total, taxLines, discountProblem, feeProblem, ready };
}
