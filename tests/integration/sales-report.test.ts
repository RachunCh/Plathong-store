import { beforeEach, describe, expect, it } from "vitest";
import { salesReportCsv } from "@/server/reports/csv";
import { loadSalesReport } from "@/server/reports/sales";
import { resetDatabase } from "../support/db-helpers";
import { addSeedSale, resetSeedCache, seedUser } from "../support/report-fixtures";

let user: string;
beforeEach(async () => {
  await resetDatabase();
  resetSeedCache();
  user = await seedUser();
});

const range = (from: string, to = from) => ({ from, to });

describe("the Sales report", () => {
  it("adds up one day by hand: total, tax per rate (taken out once per rate), before tax, average", async () => {
    // 100 at 8% + 220 at 10% = 320. Tax: 100 x 8/108 = 7.4 -> 7; 220 x 10/110 = 20.
    await addSeedSale(user, { at: "2026-12-01T01:00:00Z", items: [{ sku: "VEG", quantity: 0.5, unitPrice: 200, rate: 8, weight: true }, { sku: "BAG", quantity: 2, unitPrice: 110, rate: 10 }] });
    const report = await loadSalesReport(range("2026-12-01"));
    expect(report.summary).toMatchObject({ sales: 1, total: 320, discount: 0, tax: 27, beforeTax: 293, average: 320, cancelled: 0, deliveryCharges: 0 });
    expect(report.taxRates).toEqual([
      { rate: 10, taxableIncl: 220, tax: 20, beforeTax: 200 },
      { rate: 8, taxableIncl: 100, tax: 7, beforeTax: 93 },
    ]);
    expect(report.days).toEqual([expect.objectContaining({ day: "2026-12-01", sales: 1, total: 320, byPayment: { cash: 320 }, taxByRate: { "8": 7, "10": 20 } })]);
    expect(report.payments).toEqual([{ method: "cash", sales: 1, total: 320 }]);
    expect(report.fulfillments).toEqual([{ kind: "pickup", sales: 1, total: 320 }]);
  });

  it("counts a day in Japan time: 00:30 on the 3rd is the 3rd even though it is still the 2nd in UTC", async () => {
    await addSeedSale(user, { at: "2026-11-30T14:59:59Z", items: [{ sku: "A", quantity: 1, unitPrice: 100, rate: 8 }] }); // 23:59:59 on 11/30
    await addSeedSale(user, { at: "2026-11-30T15:00:00Z", items: [{ sku: "A", quantity: 1, unitPrice: 200, rate: 8 }] }); // 00:00 on 12/1
    await addSeedSale(user, { at: "2026-12-02T15:30:00Z", items: [{ sku: "A", quantity: 1, unitPrice: 400, rate: 8 }] }); // 00:30 on 12/3
    await addSeedSale(user, { at: "2026-12-03T14:59:59Z", items: [{ sku: "A", quantity: 1, unitPrice: 800, rate: 8 }] }); // 23:59:59 on 12/3
    await addSeedSale(user, { at: "2026-12-03T15:00:00Z", items: [{ sku: "A", quantity: 1, unitPrice: 1600, rate: 8 }] }); // 00:00 on 12/4
    const report = await loadSalesReport(range("2026-12-01", "2026-12-03"));
    expect(report.summary.total).toBe(200 + 400 + 800);
    expect(report.days.map((day) => [day.day, day.total])).toEqual([["2026-12-01", 200], ["2026-12-02", 0], ["2026-12-03", 1200]]);
  });

  it("leaves cancelled sales out of every figure and only counts them", async () => {
    await addSeedSale(user, { at: "2026-12-02T03:00:00Z", items: [{ sku: "A", quantity: 1, unitPrice: 300, rate: 8 }] });
    await addSeedSale(user, { at: "2026-12-02T04:00:00Z", status: "cancelled", items: [{ sku: "A", quantity: 1, unitPrice: 800, rate: 8 }], payment: "bank_transfer" });
    const report = await loadSalesReport(range("2026-12-02"));
    expect(report.summary).toMatchObject({ sales: 1, total: 300, cancelled: 1, cancelledTotal: 800 });
    expect(report.payments).toEqual([{ method: "cash", sales: 1, total: 300 }]);
    expect(report.products).toEqual([expect.objectContaining({ sku: "A", quantity: 1, revenue: 300 })]);
    expect(report.taxRates.map((row) => row.taxableIncl)).toEqual([300]);
  });

  it("splits the payment methods and pickup / delivery, counts discounts and delivery charges", async () => {
    await addSeedSale(user, { at: "2026-12-01T03:00:00Z", items: [{ sku: "A", quantity: 1, unitPrice: 1000, rate: 8 }] });
    await addSeedSale(user, { at: "2026-12-01T04:00:00Z", payment: "bank_transfer", discount: [{ rate: 8, type: "amount", value: 100 }], items: [{ sku: "A", quantity: 2, unitPrice: 1000, rate: 8 }] });
    await addSeedSale(user, { at: "2026-12-01T05:00:00Z", payment: "cod", delivery: true, fees: [990, 330], items: [{ sku: "A", quantity: 1, unitPrice: 1000, rate: 8 }] });
    const report = await loadSalesReport(range("2026-12-01"));
    expect(report.summary).toMatchObject({ sales: 3, total: 1000 + 1900 + (1000 + 1320), discount: 100, deliveryCharges: 1320, average: 1740 });
    expect(Object.fromEntries(report.payments.map((row) => [row.method, [row.sales, row.total]]))).toEqual({ cash: [1, 1000], bank_transfer: [1, 1900], cod: [1, 2320] });
    expect(Object.fromEntries(report.fulfillments.map((row) => [row.kind, [row.sales, row.total]]))).toEqual({ pickup: [2, 2900], delivery: [1, 2320] });
    // Whatever the mix, the tax lines add up to the sales total.
    expect(report.taxRates.reduce((sum, row) => sum + row.taxableIncl, 0)).toBe(report.summary.total);
  });

  it("ranks the top products by revenue, adds weights up, and keeps at most 10", async () => {
    await addSeedSale(user, { at: "2026-12-01T03:00:00Z", items: [{ sku: "VEG", quantity: 0.435, unitPrice: 200, rate: 8, weight: true }, { sku: "BAG", quantity: 3, unitPrice: 110, rate: 10 }] });
    await addSeedSale(user, { at: "2026-12-01T04:00:00Z", items: [{ sku: "VEG", quantity: 0.52, unitPrice: 200, rate: 8, weight: true }] });
    const report = await loadSalesReport(range("2026-12-01"));
    expect(report.products.map((p) => [p.sku, p.quantity, p.byWeight, p.revenue])).toEqual([["BAG", 3, false, 330], ["VEG", 0.955, true, 87 + 104]]);

    for (let i = 0; i < 12; i++) await addSeedSale(user, { at: "2026-12-02T03:00:00Z", items: [{ sku: `P${i}`, quantity: 1, unitPrice: 100 + i, rate: 8 }] });
    expect((await loadSalesReport(range("2026-12-02"))).products).toHaveLength(10);
  });

  it("an empty period is all zeros, with every day listed", async () => {
    const report = await loadSalesReport(range("2026-12-01", "2026-12-03"));
    expect(report.summary).toMatchObject({ sales: 0, total: 0, tax: 0, beforeTax: 0, average: 0 });
    expect(report.days).toHaveLength(3);
    expect(report.payments).toEqual([]);
    expect(report.products).toEqual([]);
  });

  it("never carries a cost or profit figure", async () => {
    await addSeedSale(user, { at: "2026-12-01T03:00:00Z", items: [{ sku: "A", quantity: 1, unitPrice: 1000, rate: 8, cost: 600 }] });
    const text = JSON.stringify(await loadSalesReport(range("2026-12-01")));
    expect(text).not.toMatch(/cost|profit|margin/i);
    expect(text).not.toContain("600");
  });
});

describe("the sales CSV", () => {
  it("has one row per day (quiet days too) and a total row, with a column for each tax rate", async () => {
    await addSeedSale(user, { at: "2026-12-01T01:00:00Z", items: [{ sku: "VEG", quantity: 0.5, unitPrice: 200, rate: 8, weight: true }, { sku: "BAG", quantity: 2, unitPrice: 110, rate: 10 }] });
    await addSeedSale(user, { at: "2026-12-03T01:00:00Z", payment: "bank_transfer", items: [{ sku: "BAG", quantity: 1, unitPrice: 110, rate: 10 }] });
    const csv = salesReportCsv(await loadSalesReport(range("2026-12-01", "2026-12-03")));
    const lines = csv.replace("\uFEFF", "").trim().split("\r\n").map((line) => line.split(",").map((cell) => cell.replace(/^"|"$/g, "")));
    expect(lines[0]).toEqual(["Date", "Sales", "Total (tax included)", "Discount", "Tax 10%", "Tax 8%", "Total before tax", "Cash", "Bank transfer", "Cash on delivery"]);
    expect(lines[1]).toEqual(["2026-12-01", "1", "320", "0", "20", "7", "293", "320", "0", "0"]);
    expect(lines[2]).toEqual(["2026-12-02", "0", "0", "0", "0", "0", "0", "0", "0", "0"]);
    expect(lines[3]).toEqual(["2026-12-03", "1", "110", "0", "10", "0", "100", "0", "110", "0"]);
    expect(lines[4]).toEqual(["Total", "2", "430", "0", "30", "7", "393", "320", "110", "0"]);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).not.toMatch(/cost|profit/i);
  });
});
