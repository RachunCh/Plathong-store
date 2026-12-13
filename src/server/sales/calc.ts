// The money rules of a sale, as pure functions (no database, no browser). Everything is
// whole yen and every price is tax-included.
//
// - Lines are added up; an optional discount is taken off the whole receipt.
// - The discount is shared between the tax rates in proportion to what each rate covers,
//   so the per-rate totals on the receipt still add up to the total.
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
};

export type Discount =
  | { type: "none" }
  | { type: "amount"; value: number }
  | { type: "percent"; value: number };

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

// Splits `discount` yen between groups in proportion to `amounts`, in whole yen. The
// yen left over after rounding down go to the groups with the largest remainders.
export function shareDiscount(discount: number, amounts: number[]): number[] {
  const total = amounts.reduce((sum, amount) => sum + amount, 0);
  if (discount === 0 || total === 0) return amounts.map(() => 0);

  const exact = amounts.map((amount) => BigInt(discount) * BigInt(amount));
  const base = exact.map((value) => Number(value / BigInt(total)));
  const remainders = exact.map((value) => value % BigInt(total));
  let left = discount - base.reduce((sum, value) => sum + value, 0);

  const order = amounts
    .map((_, index) => index)
    .sort((a, b) => (remainders[b] > remainders[a] ? 1 : remainders[b] < remainders[a] ? -1 : a - b));
  for (const index of order) {
    if (left === 0) break;
    if (remainders[index] === BigInt(0)) break;
    base[index] += 1;
    left -= 1;
  }
  return base;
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

  let discountAmount = 0;
  if (discount.type === "amount") {
    if (!isWhole(discount.value) || discount.value < 1) return { ok: false, error: "invalid_discount" };
    if (discount.value > subtotal) return { ok: false, error: "discount_too_large" };
    discountAmount = discount.value;
  } else if (discount.type === "percent") {
    if (!isWhole(discount.value) || discount.value < 1 || discount.value > 100) {
      return { ok: false, error: "invalid_discount" };
    }
    discountAmount = Math.floor((subtotal * discount.value) / 100);
  }

  // One group per tax rate, highest rate first (a stable order for the receipt).
  const groups = new Map<string, { taxRateId: string; ratePercentage: number; amount: number }>();
  lines.forEach((line, index) => {
    const group = groups.get(line.taxRateId) ?? {
      taxRateId: line.taxRateId,
      ratePercentage: Number(line.ratePercentage),
      amount: 0,
    };
    group.amount += lineTotals[index];
    groups.set(line.taxRateId, group);
  });
  // A tax rate that only covers free lines has nothing to show.
  const ordered = [...groups.values()].filter((group) => group.amount > 0).sort(
    (a, b) => b.ratePercentage - a.ratePercentage || a.taxRateId.localeCompare(b.taxRateId),
  );

  const shares = shareDiscount(discountAmount, ordered.map((group) => group.amount));
  const taxLines = ordered.map((group, index): TaxLine => {
    const taxableIncl = group.amount - shares[index];
    return {
      taxRateId: group.taxRateId,
      ratePercentage: group.ratePercentage,
      taxableIncl,
      taxAmount: taxIncluded(taxableIncl, group.ratePercentage),
    };
  });

  return { ok: true, subtotal, discountAmount, total: subtotal - discountAmount, lineTotals, taxLines };
}

// Change to give back for cash. Null when the customer handed over too little.
export function changeFor(total: number, cashReceived: number): number | null {
  if (!isWhole(total) || !isWhole(cashReceived) || cashReceived < total) return null;
  return cashReceived - total;
}
