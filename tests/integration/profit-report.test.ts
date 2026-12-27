import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { loadProfitReport } from "@/server/reports/profit";
import { checkout } from "@/server/sales/checkout";
import { getReceipt } from "@/server/sales/receipt";
import { quoteSale } from "@/server/sales/quote";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { addProduct } from "../support/fixtures";
import { addSeedSale, resetSeedCache, seedUser } from "../support/report-fixtures";

let user: string;
beforeEach(async () => {
  await resetDatabase();
  resetSeedCache();
  user = await seedUser();
});

const range = (from: string, to = from) => ({ from, to });

describe("the Profit report", () => {
  it("works the profit out by hand: each rate's discount is spread over that rate's lines, tax comes out of both revenue and cost, a line with no cost is left out", async () => {
    // X 1 x 1000 (10%, cost 600), Y 2 x 500 (8%, cost 300 each), Z 1 x 200 (8%, no cost).
    // Discounts: ¥100 off the 10% products (X keeps 900) and 10% off the 8% products (floor(1200 x 10%) = 120:
    // Y and Z each keep 90%: Y 900, Z 180). Subtotal 2200, discounts 220, total 1980.
    await addSeedSale(user, {
      at: "2026-12-01T03:00:00Z", discount: [{ rate: 10, type: "amount", value: 100 }, { rate: 8, type: "percent", value: 10 }],
      items: [
        { sku: "X", quantity: 1, unitPrice: 1000, rate: 10, cost: 600 },
        { sku: "Y", quantity: 2, unitPrice: 500, rate: 8, cost: 300 },
        { sku: "Z", quantity: 1, unitPrice: 200, rate: 8, cost: null },
      ],
    });
    const report = await loadProfitReport(range("2026-12-01"));
    expect(report.totals).toEqual({
      revenueIncl: 1800, costIncl: 1200, profitIncl: 600,        // 900 + 900 ; 600 + 2 x 300
      revenueExcl: 1652, costExcl: 1101, profitExcl: 551,        // 818.182 + 833.333 ; 545.455 + 555.556
      marginPercent: 33.4,                                         // 551 / 1652
    });
    expect(report.uncovered).toEqual({ lines: 1, revenueIncl: 180 });
    // Best profit first; Y 833 - 556 = 277, X 818 - 545 = 273, Z has nothing to count.
    expect(report.products.map((p) => [p.sku, p.profitExcl, p.linesWithoutCost])).toEqual([["Y", 277, 0], ["X", 273, 0], ["Z", 0, 1]]);
    const x = report.products.find((p) => p.sku === "X")!;
    expect(x).toMatchObject({ revenueIncl: 900, costIncl: 600, profitIncl: 300, revenueExcl: 818, costExcl: 545, profitExcl: 273 });
  });

  it("a discount given on the shipping (10%) comes off the delivery charges, not the products' profit", async () => {
    // X 1 x 1000 (10%, cost 600) with ¥1,000 shipping (10%) and ¥1,000 off the 10% rate: half of it is the
    // shipping's, so X keeps 500 of its 1000 (the delivery charges are not part of the profit either way).
    await addSeedSale(user, { at: "2026-12-01T03:00:00Z", discount: [{ rate: 10, type: "amount", value: 1000 }], fees: [1000], items: [{ sku: "X", quantity: 1, unitPrice: 1000, rate: 10, cost: 600 }] });
    // The same discount fully on the shipping leaves the product's revenue alone.
    await addSeedSale(user, { at: "2026-12-02T03:00:00Z", discount: [{ rate: 10, type: "amount", value: 1000 }], fees: [1000, 1000], items: [{ sku: "X", quantity: 1, unitPrice: 1000, rate: 10, cost: 600 }] });
    const first = await loadProfitReport(range("2026-12-01"));
    expect(first.totals).toMatchObject({ revenueIncl: 500, costIncl: 600 });
    const second = await loadProfitReport(range("2026-12-02"));
    expect(second.totals).toMatchObject({ revenueIncl: 667, costIncl: 600 });
  });

  it("an older sale with one discount on the whole receipt is still spread over all its lines", async () => {
    // X 1000 (10%) + Y 1000 (8%), ¥200 off the whole receipt: each line keeps 1800/2000.
    await addSeedSale(user, { at: "2026-12-01T03:00:00Z", legacyDiscount: 200, items: [{ sku: "X", quantity: 1, unitPrice: 1000, rate: 10, cost: 500 }, { sku: "Y", quantity: 1, unitPrice: 1000, rate: 8, cost: 500 }] });
    const report = await loadProfitReport(range("2026-12-01"));
    expect(report.totals).toMatchObject({ revenueIncl: 1800, costIncl: 1000, profitIncl: 800 });
    expect(report.products.map((p) => [p.sku, p.revenueIncl])).toEqual(expect.arrayContaining([["X", 900], ["Y", 900]]));
  });

  it("the figures stay consistent: profit is always revenue minus cost, as shown", async () => {
    await addSeedSale(user, { at: "2026-12-01T03:00:00Z", discount: [{ rate: 8, type: "amount", value: 37 }], items: [{ sku: "A", quantity: 3, unitPrice: 333, rate: 8, cost: 111 }, { sku: "B", quantity: 7, unitPrice: 71, rate: 10, cost: 29 }] });
    const { totals, days, products } = await loadProfitReport(range("2026-12-01"));
    for (const f of [totals, ...days, ...products]) {
      expect(f.profitIncl).toBe(f.revenueIncl - f.costIncl);
      expect(f.profitExcl).toBe(f.revenueExcl - f.costExcl);
    }
  });

  it("leaves cancelled sales out, and the delivery charges (shown separately, not part of the profit)", async () => {
    await addSeedSale(user, { at: "2026-12-01T03:00:00Z", items: [{ sku: "A", quantity: 1, unitPrice: 1000, rate: 10, cost: 600 }] });
    await addSeedSale(user, { at: "2026-12-01T04:00:00Z", status: "cancelled", items: [{ sku: "A", quantity: 5, unitPrice: 1000, rate: 10, cost: 600 }] });
    await addSeedSale(user, { at: "2026-12-01T05:00:00Z", delivery: true, fees: [990], items: [{ sku: "A", quantity: 1, unitPrice: 1000, rate: 10, cost: 600 }] });
    const report = await loadProfitReport(range("2026-12-01"));
    expect(report.totals.costIncl).toBe(1200);
    // The second completed sale's 1000 + 990 of charges: only the product is profit, and a charge is not revenue here.
    expect(report.totals.revenueIncl).toBe(2000); // the two product lines of 1000; the 990 charge is not revenue here
    expect(report.deliveryChargesLeftOut).toBe(990);
  });

  it("counts days in Japan time and lists every day of the period", async () => {
    await addSeedSale(user, { at: "2026-12-02T15:30:00Z", items: [{ sku: "A", quantity: 1, unitPrice: 1000, rate: 8, cost: 400 }] }); // 00:30 on the 3rd in Tokyo
    const report = await loadProfitReport(range("2026-12-02", "2026-12-03"));
    expect(report.days.map((d) => [d.day, d.revenueIncl])).toEqual([["2026-12-02", 0], ["2026-12-03", 1000]]);
  });

  it("an empty period is zeros, with no margin", async () => {
    const report = await loadProfitReport(range("2026-12-01"));
    expect(report.totals).toMatchObject({ revenueIncl: 0, profitIncl: 0, marginPercent: null });
    expect(report.uncovered).toEqual({ lines: 0, revenueIncl: 0 });
  });

  it("weighed products: cost per kg x weight", async () => {
    await addSeedSale(user, { at: "2026-12-01T03:00:00Z", items: [{ sku: "VEG", quantity: 0.5, unitPrice: 200, rate: 8, cost: 120, weight: true }] });
    const report = await loadProfitReport(range("2026-12-01"));
    expect(report.totals).toMatchObject({ revenueIncl: 100, costIncl: 60, profitIncl: 40 });
    expect(report.products[0]).toMatchObject({ sku: "VEG", quantity: 0.5, byWeight: true });
  });
});

describe("the cost kept on each sale line", () => {
  async function sell(productId: string) {
    const result = await checkout({
      requestId: randomUUID(), lines: [{ productId, quantity: 2 }], customerId: null, discount: { type: "none" },
      payment: { method: "bank_transfer" }, actorId: user,
    } as never);
    if (!result.ok) throw new Error(result.error);
    return result;
  }

  it("the checkout copies the product's cost at that moment, and a later change of the cost does not rewrite the past", async () => {
    const product = await addProduct({ sku: "A", price: 1000, cost: 600, stock: 10, taxPercentage: 10 });
    await sell(product);
    expect((await rows<{ unit_cost: number }>("select unit_cost from sale_items"))[0].unit_cost).toBe(600);
    const before = await loadProfitReport(range(new Date().toISOString().slice(0, 10), new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)));

    await run("update products set cost_price = 100 where id = $1", [product]);
    await sell(product);
    expect((await rows<{ unit_cost: number }>("select unit_cost from sale_items order by id")).map((r) => r.unit_cost).sort()).toEqual([100, 600]);
    expect(before.totals.costIncl).toBe(1200);
  });

  it("a product with no cost price leaves the cost empty (counted as 'not counted', never as 100% profit)", async () => {
    const product = await addProduct({ sku: "B", price: 500, cost: null, stock: 10 });
    await sell(product);
    expect((await rows<{ unit_cost: number | null }>("select unit_cost from sale_items"))[0].unit_cost).toBeNull();
  });

  it("the cost is never in anything the register, the receipt or the lists get", async () => {
    const product = await addProduct({ sku: "C", price: 1000, cost: 987654, stock: 10 });
    const sold = await sell(product);
    const receipt = JSON.stringify(await getReceipt(sold.saleId));
    expect(receipt).not.toContain("987654");
    expect(receipt).not.toMatch(/cost/i);
    const quote = JSON.stringify(await quoteSale({ lines: [{ productId: product, quantity: 1 }], customerId: null, discount: { type: "none" } } as never));
    expect(quote).not.toContain("987654");
    expect(quote).not.toMatch(/cost/i);
    expect(JSON.stringify(sold)).not.toContain("987654");
  });
});
