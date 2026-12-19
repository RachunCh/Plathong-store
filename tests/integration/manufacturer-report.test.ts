import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { manufacturerReportCsv } from "@/server/reports/csv";
import { loadManufacturerReport } from "@/server/reports/manufacturer";
import { tokyoDay } from "@/server/reports/range";
import { cancelSale } from "@/server/sales/cancel";
import { type CheckoutInput, checkout } from "@/server/sales/checkout";
import { type FreeReason } from "@/server/sales/free";
import { resetDatabase } from "../support/db-helpers";
import { addPack, addProduct, addUser } from "../support/fixtures";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  actorId = (await addUser({ role: "staff" })).id;
});

const today = () => ({ from: tokyoDay(), to: tokyoDay() });
type Line = { productId: string; packId?: string; quantity: number; free?: boolean };
const sell = (lines: Line[], free: FreeReason | null, overrides: Partial<CheckoutInput> = {}) =>
  checkout({ requestId: randomUUID(), lines, customerId: null, discount: { type: "none" }, payment: { method: "bank_transfer" }, free, actorId, ...overrides });

describe("what was given for the manufacturer", () => {
  it("counts the orders, the different products and how many of each, in the product's unit", async () => {
    const noodles = await addProduct({ sku: "NOOD", nameTh: "บะหมี่", nameJa: "麺", price: 300, stock: 100 });
    const beans = await addProduct({ sku: "BEAN", price: 350, stock: 100 });
    const box = await addPack({ productId: beans, contents: 10, price: 3000 });
    const meat = await addProduct({ sku: "MEAT", price: 4000, stock: 20, soldByWeight: true });
    const maker: FreeReason = { reason: "manufacturer", note: "samples for the maker" };

    await sell([{ productId: noodles, quantity: 5, free: true }, { productId: beans, packId: box, quantity: 2, free: true }, { productId: meat, quantity: 0.5, free: true }, { productId: noodles, quantity: 1 }], maker);
    await sell([{ productId: noodles, quantity: 3, free: true }], { reason: "manufacturer", note: "second batch" });

    const report = await loadManufacturerReport(today());
    expect(report).toMatchObject({ orderCount: 2, productCount: 3 });
    // The paid noodles are not counted: 5 + 3 free. A box of 10 counts 10.
    expect(report.products.map((p) => [p.sku, p.quantity, p.orders, p.byWeight])).toEqual([["BEAN", 20, 1, false], ["NOOD", 8, 2, false], ["MEAT", 0.5, 1, true]]);
    expect(report.orders.map((o) => [o.note, o.items.map((i) => `${i.sku}:${i.quantity}`)])).toEqual([
      ["second batch", ["NOOD:3"]],
      ["samples for the maker", ["NOOD:5", "BEAN:20", "MEAT:0.5"]],
    ]);
  });

  it("leaves out other reasons, cancelled sales, paid lines and other days", async () => {
    const milk = await addProduct({ sku: "MILK", price: 100, stock: 100 });
    await sell([{ productId: milk, quantity: 1, free: true }], { reason: "gift", note: "for a friend" });
    await sell([{ productId: milk, quantity: 1, free: true }], { reason: "other", note: "tasting" });
    await sell([{ productId: milk, quantity: 4 }], null);
    const cancelled = await sell([{ productId: milk, quantity: 9, free: true }], { reason: "manufacturer", note: "mistake" });
    if (!cancelled.ok) throw new Error("sale failed");
    await cancelSale({ id: cancelled.saleId, reason: "oops", actorId });
    // The one order that counts: 7 free for the manufacturer.
    await sell([{ productId: milk, quantity: 7, free: true }], { reason: "manufacturer", note: "kept" });
    // A period without it shows nothing.
    const none = await loadManufacturerReport({ from: "2020-01-01", to: "2020-01-31" });
    expect(none).toMatchObject({ orderCount: 0, productCount: 0, products: [], orders: [] });
    const report = await loadManufacturerReport(today());
    expect(report).toMatchObject({ orderCount: 1, productCount: 1 });
    expect(report.products[0]).toMatchObject({ sku: "MILK", quantity: 7 });
  });

  it("has a CSV with one row per product, and no cost or price", async () => {
    const noodles = await addProduct({ sku: "NOOD", nameTh: "บะหมี่", nameJa: "麺", price: 300, cost: 150, stock: 100 });
    await sell([{ productId: noodles, quantity: 5, free: true }], { reason: "manufacturer", note: "x" });
    const csv = manufacturerReportCsv(await loadManufacturerReport(today()));
    expect(csv.split("\r\n").filter(Boolean)).toEqual(['\uFEFF"SKU","Name (Thai)","Name (Japanese)","Quantity","Unit","Orders"', '"NOOD","บะหมี่","麺","5","pcs","1"']);
    expect(JSON.stringify(await loadManufacturerReport(today()))).not.toMatch(/cost|unit_cost|price/i);
  });
});

