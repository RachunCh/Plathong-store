// The money rules of a sale, as pure functions (no database, no browser). Everything is
// whole yen and every price is tax-included.
//
// - Lines are added up. A discount is given per tax rate (8% and 10% each have their own box at the
//   register) and comes off the products of that rate only; delivery charges are never discounted. So the
//   per-rate totals on the receipt still add up to the total.
// - Tax is taken out of the tax-included amount once per rate, never per item:
//   tax = amount x rate / (100 + rate), rounded to the NEAREST whole yen (四捨五入, halves
//   go up) as the owner chose: 10.434 becomes 10, 10.732 becomes 11.
// - A quantity may have up to 3 decimals (products sold by weight, e.g. 0.786 kg); the
//   line total is the price x quantity rounded to the nearest yen.

// Food and drink are taxed at the reduced rate; receipts mark those items with ※.
export const REDUCED_TAX_RATE = 8;

export const MAX_LINES = 200;
export const MAX_QUANTITY = 9999;
// Quantities are handled in thousandths so no floating point arithmetic is involved.
const MILLI = 1000;
export const MAX_SUBTOTAL = 99_999_999;

export type CalcLine = {
  taxRateId: string;
  // "8.00" as stored, or a number.
  ratePercentage: string | number;
  unitPrice: number;
  quantity: number;
  // Given away: it costs the customer nothing (the unit price is ignored and the line is ¥0).
  free?: boolean;
  // Counted in the sale but never discounted (delivery charges).
  noDiscount?: boolean;
};

// A discount on the products of one tax rate: yen, or a whole percent.
export type RateDiscount = { rate: number; type: "amount" | "percent"; value: number };

export type Discount = { type: "none" } | { type: "rates"; rates: RateDiscount[] };

// The discounts that were actually typed (none when the list is empty).
export const discountRates = (discount: Discount): RateDiscount[] => (discount.type === "rates" ? discount.rates : []);

// A discount as it was worked out for one tax rate.
export type RateDiscountResult = RateDiscount & { taxRateId: string; amount: number };

export type TaxLine = {
  taxRateId: string;
  ratePercentage: number;
  // What this rate covers after the discount, tax included.
  taxableIncl: number;
  taxAmount: number;
};

export type CalcError =
  | "empty_cart"
  | "too_many_lines"
  | "invalid_quantity"
  | "invalid_price"
  | "sale_too_large"
  | "invalid_discount"
  | "discount_too_large";

export type Calculation =
  | {
      ok: true;
      subtotal: number;
      discountAmount: number;
      total: number;
      lineTotals: number[];
      taxLines: TaxLine[];
      // One entry per tax rate that was discounted, highest rate first.
      discounts: RateDiscountResult[];
      // What each tax rate's products cost before the discount (what its discount comes off).
      rateBases: { rate: number; base: number }[];
    }
  | { ok: false; error: CalcError };

const isWhole = (value: number) => Number.isSafeInteger(value);

// A quantity in thousandths (0.786 -> 786), or null when it has more than 3 decimals.
export function toMilli(quantity: number): number | null {
  if (!Number.isFinite(quantity)) return null;
  const milli = Math.round(quantity * MILLI);
  return Math.abs(quantity * MILLI - milli) < 1e-6 ? milli : null;
}

// Price x quantity in whole yen, rounded to the nearest yen (halves go up).
export function lineAmount(unitPrice: number, quantity: number): number | null {
  const milli = toMilli(quantity);
  if (milli === null) return null;
  return Math.floor((2 * unitPrice * milli + MILLI) / (2 * MILLI));
}

// Tax contained in a tax-included amount, rounded to the nearest yen (halves go up). The
// rate is handled in hundredths of a percent (8.00% -> 800) so no decimal fractions are involved.
export function taxIncluded(amountIncl: number, ratePercentage: number): number {
  const hundredths = Math.round(ratePercentage * 100);
  const divisor = 10_000 + hundredths;
  return Math.floor((2 * amountIncl * hundredths + divisor) / (2 * divisor));
}

export function calculateSale(lines: CalcLine[], discount: Discount): Calculation {
  if (lines.length === 0) return { ok: false, error: "empty_cart" };
  if (lines.length > MAX_LINES) return { ok: false, error: "too_many_lines" };

  let subtotal = 0;
  const lineTotals: number[] = [];
  for (const line of lines) {
    const milli = toMilli(line.quantity);
    if (milli === null || milli < 1 || line.quantity > MAX_QUANTITY) {
      return { ok: false, error: "invalid_quantity" };
    }
    if (line.free) {
      lineTotals.push(0);
      continue;
    }
    if (!isWhole(line.unitPrice) || line.unitPrice < 1) return { ok: false, error: "invalid_price" };
    if (line.unitPrice > MAX_SUBTOTAL) return { ok: false, error: "sale_too_large" };
    const lineTotal = lineAmount(line.unitPrice, line.quantity)!;
    if (lineTotal < 1) return { ok: false, error: "invalid_quantity" };
    lineTotals.push(lineTotal);
    subtotal += lineTotal;
    if (subtotal > MAX_SUBTOTAL) return { ok: false, error: "sale_too_large" };
  }

  // One group per tax rate, highest rate first (a stable order for the receipt). `base` is what a discount can
  // come off: the products of the rate, not the delivery charges.
  const groups = new Map<string, { taxRateId: string; ratePercentage: number; amount: number; base: number }>();
  lines.forEach((line, index) => {
    const group = groups.get(line.taxRateId) ?? {
      taxRateId: line.taxRateId,
      ratePercentage: Number(line.ratePercentage),
      amount: 0,
      base: 0,
    };
    group.amount += lineTotals[index];
    if (!line.noDiscount) group.base += lineTotals[index];
    groups.set(line.taxRateId, group);
  });
  // A tax rate that only covers free lines has nothing to show.
  const ordered = [...groups.values()].filter((group) => group.amount > 0).sort(
    (a, b) => b.ratePercentage - a.ratePercentage || a.taxRateId.localeCompare(b.taxRateId),
  );

  // Each discount belongs to a tax rate that is in the sale and has products to discount.
  const typed = discountRates(discount);
  const seen = new Set<number>();
  const discounts: RateDiscountResult[] = [];
  for (const entry of typed) {
    const group = ordered.find((candidate) => candidate.ratePercentage === entry.rate && candidate.base > 0);
    if (!group || seen.has(entry.rate)) return { ok: false, error: "invalid_discount" };
    seen.add(entry.rate);
    let amount: number;
    if (entry.type === "amount") {
      if (!isWhole(entry.value) || entry.value < 1) return { ok: false, error: "invalid_discount" };
      if (entry.value > group.base) return { ok: false, error: "discount_too_large" };
      amount = entry.value;
    } else if (entry.type === "percent") {
      if (!isWhole(entry.value) || entry.value < 1 || entry.value > 100) return { ok: false, error: "invalid_discount" };
      amount = Math.floor((group.base * entry.value) / 100);
    } else {
      return { ok: false, error: "invalid_discount" };
    }
    discounts.push({ ...entry, taxRateId: group.taxRateId, amount });
  }
  discounts.sort((a, b) => b.rate - a.rate);
  const discountAmount = discounts.reduce((sum, entry) => sum + entry.amount, 0);

  const taxLines = ordered.map((group): TaxLine => {
    const taxableIncl = group.amount - (discounts.find((entry) => entry.taxRateId === group.taxRateId)?.amount ?? 0);
    return {
      taxRateId: group.taxRateId,
      ratePercentage: group.ratePercentage,
      taxableIncl,
      taxAmount: taxIncluded(taxableIncl, group.ratePercentage),
    };
  });

  return { ok: true, subtotal, discountAmount, total: subtotal - discountAmount, lineTotals, taxLines, discounts, rateBases: ordered.filter((group) => group.base > 0).map((group) => ({ rate: group.ratePercentage, base: group.base })) };
}

// Change to give back for cash. Null when the customer handed over too little.
export function changeFor(total: number, cashReceived: number): number | null {
  if (!isWhole(total) || !isWhole(cashReceived) || cashReceived < total) return null;
  return cashReceived - total;
}
