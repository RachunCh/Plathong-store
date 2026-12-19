import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { productSalesCsv } from "@/server/reports/csv";
import { loadProductSales } from "@/server/reports/products";
import { tokyoDay } from "@/server/reports/range";
import { type CheckoutInput, checkout } from "@/server/sales/checkout";
import { cancelSale } from "@/server/sales/cancel";
import { resetDatabase, rows } from "../support/db-helpers";
import { addPack, addProduct, addSet, addUser } from "../support/fixtures";
import { addSeedSale, resetSeedCache, seedUser } from "../support/report-fixtures";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  resetSeedCache();
  actorId = (await addUser({ role: "staff" })).id;
});

const today = () => ({ from: tokyoDay(), to: tokyoDay() });
const buy = (input: Partial<CheckoutInput>) =>
  checkout({ requestId: randomUUID(), lines: [], customerId: null, discount: { type: "none" }, payment: { method: "bank_transfer" }, actorId, now: new Date("2027-06-01T03:00:00Z"), ...input });

describe("sales by product", () => {
  it("counts how many of each product were sold, in the product's unit: loose, packs (by contents), sets, and free", async () => {
    const beans = await addProduct({ sku: "BEAN", price: 350, stock: 100 });
    const box = await addPack({ productId: beans, contents: 10, price: 3000 });
    const eggs = await addProduct({ sku: "EGG", price: 100, stock: 100 });
    const meat = await addProduct({ sku: "MEAT", price: 4000, stock: 20, soldByWeight: true });
    const duo = await addSet({ nameTh: "คู่", items: [{ productId: beans, quantity: 1, price: 300 }, { productId: eggs, quantity: 2, price: 80 }] });

    await buy({ lines: [{ productId: beans, quantity: 3 }, { productId: beans, packId: box, quantity: 2 }, { productId: meat, quantity: 0.5 }] });
    await buy({ lines: [{ productId: eggs, quantity: 4 }, { productId: eggs, quantity: 1, free: true }], free: { reason: "gift", note: "for a friend" }, sets: [{ setId: duo, quantity: 3 }] });

    const report = await loadProductSales(today());
    const bySku = Object.fromEntries(report.rows.map((row) => [row.sku, row]));
    // 3 loose + 2 boxes of 10 + 3 in sets = 26 beans.
    expect(bySku.BEAN).toMatchObject({ quantity: 26, free: 0, packs: 2, inSets: 3, orders: 2, revenue: 3 * 350 + 2 * 3000 + 3 * 300, byWeight: false });
    // 4 loose + 1 free + 6 in sets = 11 eggs.
    expect(bySku.EGG).toMatchObject({ quantity: 11, free: 1, packs: 0, inSets: 6, orders: 1, revenue: 400 + 0 + 6 * 80 });
    expect(bySku.MEAT).toMatchObject({ quantity: 0.5, byWeight: true, orders: 1, revenue: 2000 });
    expect(report.rows.map((row) => row.sku)).toEqual(["BEAN", "EGG", "MEAT"]); // most sold first
    expect(report.revenue).toBe(bySku.BEAN.revenue + bySku.EGG.revenue + bySku.MEAT.revenue);
    expect(report.selected).toBeNull();
  });

  it("leaves out cancelled sales, other days and products not sold", async () => {
    // An old sale of the same product, made first (it makes the product).
    const old = await seedUser();
    await addSeedSale(old, { at: "2026-01-05T01:00:00Z", items: [{ sku: "MILK", quantity: 7, unitPrice: 100, rate: 8 }] });
    const [{ id: milk }] = await rows<{ id: string }>("select id from products where sku = 'MILK'");
    await addProduct({ sku: "NONE", price: 100, stock: 50 });
    await buy({ lines: [{ productId: milk, quantity: 2 }] });
    const cancelled = await buy({ lines: [{ productId: milk, quantity: 5 }] });
    if (!cancelled.ok) throw new Error("sale failed");
    await cancelSale({ id: cancelled.saleId, reason: "mistake", actorId });

    const report = await loadProductSales(today());
    expect(report.rows.map((row) => [row.sku, row.quantity])).toEqual([["MILK", 2]]);
    const january = await loadProductSales({ from: "2026-01-01", to: "2026-01-31" });
    expect(january.rows.map((row) => [row.sku, row.quantity])).toEqual([["MILK", 7]]);
  });

  it("sorts by quantity, by sales amount or by SKU, and filters to one product with its days", async () => {
    const user = await seedUser();
    await addSeedSale(user, { at: "2026-12-01T01:00:00Z", items: [{ sku: "A", quantity: 10, unitPrice: 100, rate: 8 }, { sku: "B", quantity: 2, unitPrice: 900, rate: 8 }] });
    await addSeedSale(user, { at: "2026-12-03T01:00:00Z", items: [{ sku: "A", quantity: 5, unitPrice: 100, rate: 8 }] });
    const range = { from: "2026-12-01", to: "2026-12-04" };
    expect((await loadProductSales(range, { sort: "quantity" })).rows.map((row) => row.sku)).toEqual(["A", "B"]);
    expect((await loadProductSales(range, { sort: "revenue" })).rows.map((row) => row.sku)).toEqual(["B", "A"]);
    expect((await loadProductSales(range, { sort: "name" })).rows.map((row) => row.sku)).toEqual(["A", "B"]);

    const [{ id }] = await rows<{ id: string }>("select id from products where sku = 'A'");
    const one = await loadProductSales(range, { productId: id });
    expect(one.rows.map((row) => [row.sku, row.quantity, row.orders])).toEqual([["A", 15, 2]]);
    expect(one.revenue).toBe(1500);
    expect(one.selected).toMatchObject({ sku: "A" });
    expect(one.days).toEqual([
      { day: "2026-12-01", quantity: 10, orders: 1, revenue: 1000 },
      { day: "2026-12-02", quantity: 0, orders: 0, revenue: 0 },
      { day: "2026-12-03", quantity: 5, orders: 1, revenue: 500 },
      { day: "2026-12-04", quantity: 0, orders: 0, revenue: 0 },
    ]);
  });

  it("shows only the most sold products on a page and says so, while the CSV has them all", async () => {
    const user = await seedUser();
    await addSeedSale(user, { at: "2026-12-01T01:00:00Z", items: ["A", "B", "C"].map((sku, index) => ({ sku, quantity: 3 - index, unitPrice: 100, rate: 8 as const })) });
    const range = { from: "2026-12-01", to: "2026-12-01" };
    const page = await loadProductSales(range, { limit: 2 });
    expect(page.rows.map((row) => row.sku)).toEqual(["A", "B"]);
    expect(page.truncated).toBe(true);
    const all = await loadProductSales(range, { limit: null });
    expect(all.truncated).toBe(false);
    const csv = productSalesCsv(all);
    expect(csv.split("\r\n").filter(Boolean)).toHaveLength(4);
    expect(csv).toContain('"A","TH A","JA A","3","pcs"');
  });
});
