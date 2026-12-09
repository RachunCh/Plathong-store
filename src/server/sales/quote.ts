import "server-only";

import { db } from "@/db";
import { productImageUrl } from "@/server/storage";
import { type SaleProduct, loadCustomer, loadFeeRate, loadGroupPrices, loadProducts } from "./cart";
import type { FeeCode } from "./delivery";
import { type Discount, MAX_LINES, calculateSale, toMilli } from "./calc";

export type QuoteProblem =
  | "product_not_found"
  | "product_inactive"
  | "invalid_quantity"
  | "whole_quantity_only"
  | "out_of_stock";

export type QuoteLine = {
  productId: string;
  sku: string;
  nameTh: string;
  nameJa: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number;
  priceSource: "standard" | "group";
  // Null while the line can't be priced (an unknown product, a bad quantity).
  lineTotal: number | null;
  ratePercentage: number;
  stock: number;
  soldByWeight: boolean;
  problem: QuoteProblem | null;
};

export type Quote = {
  lines: QuoteLine[];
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
  lines: { productId: string; quantity: number }[];
  customerId: string | null;
  discount: Discount;
  fees?: { code: FeeCode; amount: number }[];
};

// What the register shows for the cart: every price, the tax and the total, worked out
// on the server with the same rules as the checkout. Nothing is locked or saved, and the
// checkout checks everything again when the sale is paid.
export async function quoteSale(input: QuoteInput): Promise<Quote> {
  const wanted = new Map<string, number>();
  const invalid = new Set<string>();
  for (const line of input.lines.slice(0, MAX_LINES)) {
    const milli = toMilli(line.quantity);
    if (milli === null || milli < 1) invalid.add(line.productId);
    wanted.set(line.productId, (wanted.get(line.productId) ?? 0) + (milli ?? 0) / 1000);
  }
  const ids = [...wanted.keys()];

  const found = await loadProducts(db, ids, false);

  let customer: Quote["customer"] = null;
  let customerProblem: Quote["customerProblem"] = null;
  let groupPrices = new Map<string, number>();
  if (input.customerId) {
    const row = await loadCustomer(db, input.customerId);
    if (!row) customerProblem = "customer_not_found";
    else if (!row.isActive) customerProblem = "customer_inactive";
    else {
      customer = { id: row.id, name: row.name, groupName: row.groupName };
      groupPrices = await loadGroupPrices(db, row.groupId, ids);
    }
  }

  const lines: QuoteLine[] = ids.map((productId) => {
    const product: SaleProduct | undefined = found.get(productId);
    const quantity = wanted.get(productId)!;
    if (!product) {
      return {
        productId, sku: "", nameTh: "", nameJa: "", imageUrl: null, quantity, unitPrice: 0,
        priceSource: "standard", lineTotal: null, ratePercentage: 0, stock: 0, soldByWeight: false,
        problem: "product_not_found",
      };
    }
    const special = groupPrices.get(productId);
    let problem: QuoteProblem | null = null;
    if (!product.isActive) problem = "product_inactive";
    else if (invalid.has(productId) || quantity <= 0) problem = "invalid_quantity";
    else if (!product.soldByWeight && !Number.isInteger(quantity)) problem = "whole_quantity_only";
    else if (quantity > product.stock) problem = "out_of_stock";
    return {
      productId,
      sku: product.sku,
      nameTh: product.nameTh,
      nameJa: product.nameJa,
      imageUrl: productImageUrl(product.imagePath),
      quantity,
      unitPrice: special ?? product.standardPrice,
      priceSource: special === undefined ? "standard" : "group",
      lineTotal: null,
      ratePercentage: Number(product.ratePercentage),
      stock: product.stock,
      soldByWeight: product.soldByWeight,
      problem,
    };
  });

  // Price every line that can be priced; the others are shown with their problem.
  const pricing = lines.filter((line) => line.problem === null || line.problem === "out_of_stock");
  const fees = input.fees ?? [];
  const feeRate = fees.length > 0 ? await loadFeeRate(db) : null;
  const feeProblem: Quote["feeProblem"] = fees.length > 0 && !feeRate ? "fee_tax_rate_missing" : null;
  // The products first, then the delivery charges (their totals are not shown per line).
  const calcLines = [
    ...pricing.map((line) => ({
      taxRateId: String(line.ratePercentage),
      ratePercentage: line.ratePercentage,
      unitPrice: line.unitPrice,
      quantity: line.quantity,
    })),
    ...(feeRate
      ? fees.map((fee) => ({
          taxRateId: String(Number(feeRate.ratePercentage)),
          ratePercentage: feeRate.ratePercentage,
          unitPrice: fee.amount,
          quantity: 1,
        }))
      : []),
  ];
  const calculation = calculateSale(calcLines, input.discount);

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
    pricing.forEach((line, index) => {
      line.lineTotal = calculation.lineTotals[index];
    });
  } else if (calculation.error === "invalid_discount" || calculation.error === "discount_too_large") {
    discountProblem = calculation.error;
    // The cart itself is fine: show its totals without the discount.
    const plain = calculateSale(calcLines, { type: "none" });
    if (plain.ok) {
      subtotal = plain.subtotal;
      discountAmount = 0;
      total = plain.total;
      pricing.forEach((line, index) => {
        line.lineTotal = plain.lineTotals[index];
      });
    }
  }

  const ready =
    lines.length > 0 &&
    lines.every((line) => line.problem === null) &&
    customerProblem === null &&
    discountProblem === null &&
    feeProblem === null &&
    calculation.ok;

  return { lines, customer, customerProblem, subtotal, discountAmount, total, taxLines, discountProblem, feeProblem, ready };
}
