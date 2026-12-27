import { describe, expect, it } from "vitest";
import {
  MAX_LINES, MAX_QUANTITY, MAX_SUBTOTAL, type CalcLine, type Discount, calculateSale, changeFor, taxIncluded,
} from "@/server/sales/calc";

const EIGHT = "rate-8";
const TEN = "rate-10";
const line = (price: number, quantity = 1, rate: "8" | "10" = "8"): CalcLine => ({
  taxRateId: rate === "8" ? EIGHT : TEN, ratePercentage: `${rate}.00`, unitPrice: price, quantity,
});
const calc = (lines: CalcLine[], discount: Parameters<typeof calculateSale>[1] = { type: "none" }) => calculateSale(lines, discount);
const ok = (lines: CalcLine[], discount?: Parameters<typeof calculateSale>[1]) => {
  const result = calc(lines, discount);
  if (!result.ok) throw new Error(`expected ok, got ${result.error}`);
  return result;
};

describe("tax taken out of a tax-included amount", () => {
  it.each([
    [1080, 8, 80], [1100, 10, 100], [100, 8, 7], [100, 10, 9], [1, 8, 0], [0, 10, 0], [99, 10, 9], [108, 8, 8], [110, 10, 10], [10921, 8, 809],
  ])("¥%i at %i%% contains ¥%i tax", (amount, rate, tax) => expect(taxIncluded(amount, rate)).toBe(tax));

  it("rounds to the nearest yen: 10.434 becomes 10 and 10.732 becomes 11", () => {
    expect(taxIncluded(115, 10)).toBe(10); // 10.454
    expect(taxIncluded(118, 10)).toBe(11); // 10.727
    expect(taxIncluded(10921, 8)).toBe(809); // 808.96
    expect(taxIncluded(10909, 8)).toBe(808); // 808.07
    expect(taxIncluded(10914, 8)).toBe(808); // 808.44
    expect(taxIncluded(10916, 8)).toBe(809); // 808.59
    expect(taxIncluded(10800, 8)).toBe(800); // exactly 800: nothing to round
  });

  it("a half yen goes up", () => {
    expect(taxIncluded(1, 100)).toBe(1); // 0.5
    expect(taxIncluded(3, 100)).toBe(2); // 1.5
  });

  it("works for rates with decimals and for 0%", () => {
    expect(taxIncluded(1050, 5)).toBe(50);
    expect(taxIncluded(1025, 2.5)).toBe(25);
    expect(taxIncluded(500, 0)).toBe(0);
  });

  it("never gives more tax than the amount, up to a 100% rate", () => {
    for (const amount of [1, 7, 99, 12345]) expect(taxIncluded(amount, 100)).toBeLessThanOrEqual(amount);
  });
});

describe("a sale without a discount", () => {
  it("adds the lines up and takes the tax out once per rate, not per item", () => {
    // Three ¥100 items at 8%: tax per item would be 8+8+8=24, per receipt it is 300 x 8/108 = 22.2, rounded to 22.
    const result = ok([line(100), line(100), line(100)]);
    expect(result).toMatchObject({ subtotal: 300, discountAmount: 0, total: 300 });
    expect(result.taxLines).toEqual([{ taxRateId: EIGHT, ratePercentage: 8, taxableIncl: 300, taxAmount: 22 }]);
  });

  it("the same product on two lines still counts once for the tax", () => {
    expect(ok([line(100, 2), line(100, 1)]).taxLines[0].taxAmount).toBe(22);
  });

  it("separates the rates, highest first, and the parts add up to the total", () => {
    const result = ok([line(540, 2), line(330, 1, "10"), line(120, 3), line(1100, 1, "10")]);
    expect(result.lineTotals).toEqual([1080, 330, 360, 1100]);
    expect(result.subtotal).toBe(2870);
    expect(result.taxLines).toEqual([
      { taxRateId: TEN, ratePercentage: 10, taxableIncl: 1430, taxAmount: 130 },
      { taxRateId: EIGHT, ratePercentage: 8, taxableIncl: 1440, taxAmount: 107 },
    ]);
    expect(result.taxLines.reduce((sum, taxLine) => sum + taxLine.taxableIncl, 0)).toBe(result.total);
  });

  it("works for a 0% rate", () => {
    const result = ok([{ taxRateId: "zero", ratePercentage: "0.00", unitPrice: 500, quantity: 1 }]);
    expect(result.taxLines).toEqual([{ taxRateId: "zero", ratePercentage: 0, taxableIncl: 500, taxAmount: 0 }]);
  });
});

describe("products sold by weight", () => {
  it("multiplies price by a decimal quantity and rounds to the nearest yen", () => {
    expect(ok([line(1200, 0.786)]).lineTotals).toEqual([943]); // 943.2
    expect(ok([line(500, 0.003)]).lineTotals).toEqual([2]); // 1.5 rounds up
    expect(ok([line(1200, 0.75)]).lineTotals).toEqual([900]);
    expect(ok([line(333, 2.5)]).lineTotals).toEqual([833]); // 832.5 rounds up
    expect(ok([line(1, 0.5)]).lineTotals).toEqual([1]);
  });

  it("is exact where floating point is not: 0.1 + 0.2 style quantities", () => {
    expect(ok([line(10000, 0.3)]).lineTotals).toEqual([3000]);
    expect(ok([line(10, 1.001)]).lineTotals).toEqual([10]);
    expect(ok([line(1000000, 0.007)]).lineTotals).toEqual([7000]);
  });

  it("a quantity that comes to less than ¥1 is refused", () => {
    expect(calc([line(1, 0.4)])).toEqual({ ok: false, error: "invalid_quantity" });
  });

  it("mixes with whole-number items on the same receipt", () => {
    const result = ok([line(1200, 0.786), line(108, 2)]);
    expect(result.subtotal).toBe(1159);
    expect(result.taxLines[0].taxableIncl).toBe(1159);
  });
});

// The delivery note the store owner gave as an example (納品No. 000015559): 8% items add
// up to ¥10,921 with tax ¥809 and ¥10,112 before tax; the 10% fees are ¥1,650 with ¥150
// tax; the total is ¥12,571.
describe("the store's real delivery note", () => {
  const lines = [
    line(1296), line(900), line(1120), line(1350), line(602), line(420), line(108), line(108, 2),
    line(214, 3), line(214, 3), line(1200, 0.786), line(302), line(350, 2), line(540, 2), line(600),
    line(330, 1, "10"), line(330, 1, "10"), line(990, 1, "10"),
  ];

  it("gives exactly the amounts printed on it", () => {
    const result = ok(lines);
    expect(result.lineTotals).toEqual([1296, 900, 1120, 1350, 602, 420, 108, 216, 642, 642, 943, 302, 700, 1080, 600, 330, 330, 990]);
    expect(result.total).toBe(12571);
    expect(result.taxLines).toEqual([
      { taxRateId: TEN, ratePercentage: 10, taxableIncl: 1650, taxAmount: 150 },
      { taxRateId: EIGHT, ratePercentage: 8, taxableIncl: 10921, taxAmount: 809 },
    ]);
    // The note shows the amounts before tax: 10,112 and 1,500.
    expect(result.taxLines.map((taxLine) => taxLine.taxableIncl - taxLine.taxAmount)).toEqual([1500, 10112]);
  });
});

// A discount is given per tax rate and comes off the products of that rate only.
const off = (rate: number, type: "amount" | "percent", value: number): Discount => ({ type: "rates", rates: [{ rate, type, value }] });
const offBoth = (eight: ["amount" | "percent", number], ten: ["amount" | "percent", number]): Discount =>
  ({ type: "rates", rates: [{ rate: 8, type: eight[0], value: eight[1] }, { rate: 10, type: ten[0], value: ten[1] }] });
const fee = (amount: number): CalcLine => ({ taxRateId: TEN, ratePercentage: "10.00", unitPrice: amount, quantity: 1 });

describe("discounts (one per tax rate)", () => {
  it("a yen discount on one rate comes off that rate only", () => {
    const result = ok([line(1000), line(500, 1, "10")], off(8, "amount", 300));
    expect(result).toMatchObject({ subtotal: 1500, discountAmount: 300, total: 1200 });
    expect(result.taxLines).toEqual([
      { taxRateId: TEN, ratePercentage: 10, taxableIncl: 500, taxAmount: 45 },
      { taxRateId: EIGHT, ratePercentage: 8, taxableIncl: 700, taxAmount: 52 },
    ]);
    expect(result.discounts).toEqual([{ rate: 8, type: "amount", value: 300, taxRateId: EIGHT, amount: 300 }]);
    expect(result.rateBases).toEqual([{ rate: 10, base: 500 }, { rate: 8, base: 1000 }]);
  });

  it("8% and 10% each get their own discount, in yen or percent, and the rates add up to the total", () => {
    const result = ok([line(1000), line(999, 1, "10")], offBoth(["amount", 100], ["percent", 10]));
    // 10%: floor(999 x 10 / 100) = 99 off.
    expect(result.discounts.map((entry) => [entry.rate, entry.amount])).toEqual([[10, 99], [8, 100]]);
    expect(result).toMatchObject({ discountAmount: 199, total: 1999 - 199 });
    expect(result.taxLines.map((taxLine) => taxLine.taxableIncl)).toEqual([900, 900]);
    expect(result.taxLines.reduce((sum, taxLine) => sum + taxLine.taxableIncl, 0)).toBe(result.total);
  });

  it("a percent discount is rounded down to whole yen", () => {
    expect(ok([line(999)], off(8, "percent", 10))).toMatchObject({ discountAmount: 99, total: 900 });
    expect(ok([line(1000)], off(8, "percent", 100))).toMatchObject({ discountAmount: 1000, total: 0 });
    expect(ok([line(1)], off(8, "percent", 50))).toMatchObject({ discountAmount: 0, total: 1 });
  });

  it("the 10% discount can come off the delivery charges too (a discount on the shipping)", () => {
    const result = ok([line(500, 1, "10"), fee(990)], off(10, "percent", 100));
    expect(result).toMatchObject({ subtotal: 1490, discountAmount: 1490, total: 0 });
    expect(result.rateBases).toEqual([{ rate: 10, base: 1490 }]);
    // A yen discount may be as large as the products and the charges of that rate together, and no larger.
    expect(calc([line(500, 1, "10"), fee(990)], off(10, "amount", 1491))).toEqual({ ok: false, error: "discount_too_large" });
    const shipping = ok([line(500, 1, "10"), fee(990)], off(10, "amount", 990));
    expect(shipping).toMatchObject({ discountAmount: 990, total: 500 });
    expect(shipping.taxLines).toEqual([{ taxRateId: TEN, ratePercentage: 10, taxableIncl: 500, taxAmount: 45 }]);
  });

  it("8% products with shipping: the 10% discount is for the shipping", () => {
    expect(ok([line(500, 1, "8"), fee(990)], off(10, "amount", 90))).toMatchObject({ discountAmount: 90, total: 1400 });
  });

  it("a discount up to the whole products of a rate is allowed and leaves ¥0 of them to pay", () => {
    const result = ok([line(500)], off(8, "amount", 500));
    expect(result).toMatchObject({ total: 0, taxLines: [{ taxableIncl: 0, taxAmount: 0 }] });
  });

  it("refuses a discount above its rate's products, a rate that is not in the sale, or one given twice", () => {
    expect(calc([line(500), line(900, 1, "10")], off(8, "amount", 501))).toEqual({ ok: false, error: "discount_too_large" });
    expect(calc([line(500)], off(10, "amount", 100))).toEqual({ ok: false, error: "invalid_discount" });
    expect(calc([line(500)], { type: "rates", rates: [{ rate: 8, type: "amount", value: 10 }, { rate: 8, type: "amount", value: 20 }] })).toEqual({ ok: false, error: "invalid_discount" });
    // A rate that only covers free lines has nothing to discount.
    expect(calc([line(500), { ...line(100, 1, "10"), free: true }], off(10, "amount", 10))).toEqual({ ok: false, error: "invalid_discount" });
  });

  it("refuses zero or negative amounts, decimals, and percents outside 1-100", () => {
    for (const value of [0, -5, 1.5, NaN, Infinity]) {
      expect(calc([line(500)], off(8, "amount", value)), String(value)).toEqual({ ok: false, error: "invalid_discount" });
    }
    for (const value of [0, 101, -1, 2.5, NaN]) {
      expect(calc([line(500)], off(8, "percent", value)), String(value)).toEqual({ ok: false, error: "invalid_discount" });
    }
  });

  it("every yen typed is used, and the rates always add up to the total", () => {
    const lines = [line(333), line(333, 1, "10"), line(334)];
    for (const value of [1, 2, 3, 7, 100, 333, 667]) {
      const result = ok(lines, off(8, "amount", value));
      expect(result.taxLines.reduce((sum, taxLine) => sum + taxLine.taxableIncl, 0), `¥${value} off`).toBe(result.total);
      expect(result.total).toBe(1000 - value);
    }
  });
});

describe("limits and bad input", () => {
  it("needs at least one line and at most the line limit", () => {
    expect(calc([])).toEqual({ ok: false, error: "empty_cart" });
    expect(calc(Array.from({ length: MAX_LINES + 1 }, () => line(1)))).toEqual({ ok: false, error: "too_many_lines" });
    expect(calc(Array.from({ length: MAX_LINES }, () => line(1))).ok).toBe(true);
  });

  it("quantity must be above zero, up to the limit, with at most 3 decimals", () => {
    for (const quantity of [0, -1, 1.0005, 0.0004, NaN, Infinity, MAX_QUANTITY + 1]) {
      expect(calc([line(100, quantity)]), String(quantity)).toEqual({ ok: false, error: "invalid_quantity" });
    }
    expect(calc([line(100, MAX_QUANTITY)]).ok).toBe(true);
  });

  it("a price must be a whole yen above zero", () => {
    for (const price of [0, -100, 10.5, NaN]) {
      expect(calc([line(price)]), String(price)).toEqual({ ok: false, error: "invalid_price" });
    }
  });

  it("refuses a total above the limit", () => {
    expect(calc([line(MAX_SUBTOTAL + 1)])).toEqual({ ok: false, error: "sale_too_large" });
    expect(calc([line(MAX_SUBTOTAL)]).ok).toBe(true);
  });
});

describe("change", () => {
  it("is what is left of the cash handed over", () => {
    expect(changeFor(1080, 2000)).toBe(920);
    expect(changeFor(1080, 1080)).toBe(0);
    expect(changeFor(0, 0)).toBe(0);
  });

  it("is null when the cash is not enough or not a whole yen amount", () => {
    expect(changeFor(1080, 1079)).toBeNull();
    expect(changeFor(1080, 1080.5)).toBeNull();
    expect(changeFor(1080, NaN)).toBeNull();
  });
});
