import { describe, expect, it } from "vitest";
import {
  MAX_LINES, MAX_QUANTITY, MAX_SUBTOTAL, type CalcLine, calculateSale, changeFor, shareDiscount, taxIncluded,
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

describe("discounts", () => {
  it("a yen discount comes off the total", () => {
    const result = ok([line(1000), line(500)], { type: "amount", value: 300 });
    expect(result).toMatchObject({ subtotal: 1500, discountAmount: 300, total: 1200 });
  });

  it("a percent discount is rounded down to whole yen", () => {
    expect(ok([line(999)], { type: "percent", value: 10 })).toMatchObject({ discountAmount: 99, total: 900 });
    expect(ok([line(1000)], { type: "percent", value: 100 })).toMatchObject({ discountAmount: 1000, total: 0 });
    expect(ok([line(1)], { type: "percent", value: 50 })).toMatchObject({ discountAmount: 0, total: 1 });
  });

  it("is shared between the rates so each rate's tax is worked out on what it really cost", () => {
    // ¥1,000 at 8% and ¥1,000 at 10%, ¥200 off: ¥100 off each.
    const result = ok([line(1000), line(1000, 1, "10")], { type: "amount", value: 200 });
    expect(result.taxLines).toEqual([
      { taxRateId: TEN, ratePercentage: 10, taxableIncl: 900, taxAmount: 82 },
      { taxRateId: EIGHT, ratePercentage: 8, taxableIncl: 900, taxAmount: 67 },
    ]);
    expect(result.total).toBe(1800);
  });

  it("every yen of the discount is used, and the rates always add up to the total", () => {
    const lines = [line(333), line(333, 1, "10"), line(334)];
    for (const value of [1, 2, 3, 7, 100, 333, 999, 1000]) {
      const result = ok(lines, { type: "amount", value });
      expect(result.taxLines.reduce((sum, taxLine) => sum + taxLine.taxableIncl, 0), `¥${value} off`).toBe(result.total);
      expect(result.total).toBe(1000 - value);
      for (const taxLine of result.taxLines) expect(taxLine.taxableIncl).toBeGreaterThanOrEqual(0);
    }
  });

  it("a discount up to the whole total is allowed and leaves ¥0 to pay", () => {
    const result = ok([line(500)], { type: "amount", value: 500 });
    expect(result).toMatchObject({ total: 0, taxLines: [{ taxableIncl: 0, taxAmount: 0 }] });
  });

  it("refuses a discount above the total, zero or negative amounts, decimals, and percents outside 1-100", () => {
    expect(calc([line(500)], { type: "amount", value: 501 })).toEqual({ ok: false, error: "discount_too_large" });
    for (const value of [0, -5, 1.5, NaN, Infinity]) {
      expect(calc([line(500)], { type: "amount", value }), String(value)).toEqual({ ok: false, error: "invalid_discount" });
    }
    for (const value of [0, 101, -1, 2.5, NaN]) {
      expect(calc([line(500)], { type: "percent", value }), String(value)).toEqual({ ok: false, error: "invalid_discount" });
    }
  });
});

describe("shareDiscount", () => {
  it("is proportional, in whole yen, and never loses or invents a yen", () => {
    expect(shareDiscount(10, [100, 100, 100])).toEqual([4, 3, 3]);
    expect(shareDiscount(1, [5, 5])).toEqual([1, 0]);
    expect(shareDiscount(0, [5, 5])).toEqual([0, 0]);
    expect(shareDiscount(5, [])).toEqual([]);
    for (let discount = 0; discount <= 97; discount++) {
      const amounts = [37, 11, 49];
      const shares = shareDiscount(discount, amounts);
      expect(shares.reduce((a, b) => a + b, 0)).toBe(discount);
      shares.forEach((share, i) => expect(share).toBeLessThanOrEqual(amounts[i]));
    }
  });

  it("gives the leftover yen to the largest remainders", () => {
    // 2 yen over 7/3: exact shares 1.4 and 0.6, so the extra yen goes to the second.
    expect(shareDiscount(2, [7, 3])).toEqual([1, 1]);
  });

  it("does not overflow with the largest sale allowed", () => {
    const shares = shareDiscount(MAX_SUBTOTAL, [MAX_SUBTOTAL - 1, 1]);
    expect(shares).toEqual([MAX_SUBTOTAL - 1, 1]);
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
