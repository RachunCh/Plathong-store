import { describe, expect, it } from "vitest";
import { formatQuantity, formatRate, formatTokyoDateTime, taxSummary, yen } from "@/lib/receipt";

describe("receipt formatting", () => {
  it("shows yen with thousands separators", () => {
    expect(yen(12571)).toBe("¥12,571");
    expect(yen(0)).toBe("¥0");
  });

  it("shows whole quantities plainly and weights without trailing zeros", () => {
    expect(formatQuantity(2)).toBe("2");
    expect(formatQuantity(0.786)).toBe("0.786");
    expect(formatQuantity(1.5)).toBe("1.5");
    expect(formatQuantity(0.25)).toBe("0.25");
  });

  it("shows a tax rate without decimals", () => {
    expect(formatRate("8.00")).toBe("8");
    expect(formatRate("10.00")).toBe("10");
    expect(formatRate("3.50")).toBe("3.5");
  });

  it("prints the date in Japan time, whatever the server's zone", () => {
    expect(formatTokyoDateTime("2026-12-31T15:30:00Z")).toBe("2027/01/01 00:30");
    expect(formatTokyoDateTime(new Date("2026-05-14T00:05:00Z"))).toBe("2026/05/14 09:05");
  });

  it("splits each rate into the amount before tax and the tax, highest rate first", () => {
    // The owner's real delivery note: 8% ¥10,921 incl. (tax ¥809), 10% ¥1,650 incl. (tax ¥150).
    expect(
      taxSummary([
        { ratePercentage: "8.00", taxableIncl: 10921, taxAmount: 809 },
        { ratePercentage: "10.00", taxableIncl: 1650, taxAmount: 150 },
      ]),
    ).toEqual([
      { rate: "10", excl: 1500, tax: 150, incl: 1650 },
      { rate: "8", excl: 10112, tax: 809, incl: 10921 },
    ]);
  });
});
