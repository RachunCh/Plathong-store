import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, rows } from "../support/db-helpers";
import { off } from "../support/discounts";
import { addCustomer, addGroup, addProduct } from "../support/fixtures";
import type { Discount } from "@/server/sales/calc";
import { checkout } from "@/server/sales/checkout";
import { type QuoteInput, quoteSale } from "@/server/sales/quote";

beforeEach(resetDatabase);

const quote = (lines: [string, number][], extra: Partial<QuoteInput> = {}) =>
  quoteSale({ lines: lines.map(([productId, quantity]) => ({ productId, quantity })), customerId: null, discount: { type: "none" }, ...extra });

describe("quoteSale", () => {
  it("prices the cart with the tax per rate, and is ready to pay", async () => {
    const milk = await addProduct({ sku: "MILK", price: 108, stock: 10, taxPercentage: 8 });
    const bag = await addProduct({ sku: "BAG", price: 110, stock: 5, taxPercentage: 10 });
    const result = await quote([[milk, 2], [bag, 1]]);
    expect(result).toMatchObject({ subtotal: 326, discountAmount: 0, total: 326, ready: true, customerProblem: null, discountProblem: null });
    expect(result.taxLines).toEqual([
      { ratePercentage: 10, taxableIncl: 110, taxAmount: 10 },
      { ratePercentage: 8, taxableIncl: 216, taxAmount: 16 },
    ]);
    expect(result.lines.map((l) => [l.sku, l.quantity, l.unitPrice, l.lineTotal, l.problem])).toEqual([
      ["MILK", 2, 108, 216, null], ["BAG", 1, 110, 110, null],
    ]);
  });

  it("gives exactly what the checkout then charges", async () => {
    const actor = (await rows<{ id: string }>("select id from user_profiles limit 1"))[0]?.id;
    const { addUser } = await import("../support/fixtures");
    const actorId = actor ?? (await addUser({ role: "staff" })).id;
    const a = await addProduct({ price: 333, stock: 20, taxPercentage: 8 });
    const b = await addProduct({ price: 777, stock: 20, taxPercentage: 10 });
    const input = { lines: [{ productId: a, quantity: 3 }, { productId: b, quantity: 2 }], customerId: null, discount: { type: "rates", rates: [{ rate: 8, type: "percent", value: 15 }, { rate: 10, type: "percent", value: 15 }] } satisfies Discount };
    const shown = await quoteSale(input);
    const paid = await checkout({ ...input, discountNote: "test", requestId: randomUUID(), payment: { method: "bank_transfer" }, actorId });
    expect(paid).toMatchObject({ ok: true, subtotal: shown.subtotal, discountAmount: shown.discountAmount, total: shown.total });
  });

  it("uses a customer's group price, and says so", async () => {
    const group = await addGroup("VIP");
    const customer = await addCustomer({ name: "Hanako", groupId: group });
    const id = await addProduct({ price: 200, stock: 5 });
    await rows("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$2,120)", [id, group]);
    const result = await quote([[id, 2]], { customerId: customer });
    expect(result.customer).toEqual({ id: customer, name: "Hanako", groupName: "VIP" });
    expect(result.lines[0]).toMatchObject({ unitPrice: 120, priceSource: "group", lineTotal: 240 });
    expect((await quote([[id, 2]])).lines[0]).toMatchObject({ unitPrice: 200, priceSource: "standard" });
  });

  it("flags stock shortages per line but still shows the prices, and is not ready", async () => {
    const id = await addProduct({ price: 100, stock: 2 });
    const result = await quote([[id, 5]]);
    expect(result.lines[0]).toMatchObject({ problem: "out_of_stock", stock: 2, lineTotal: 500 });
    expect(result.total).toBe(500);
    expect(result.ready).toBe(false);
  });

  it("flags unknown and switched-off products, bad quantities and fractions on piece products", async () => {
    const off = await addProduct({ stock: 5, active: false });
    const piece = await addProduct({ stock: 5, price: 100 });
    const ok = await addProduct({ stock: 5, price: 100 });
    const missing = randomUUID();
    const result = await quote([[missing, 1], [off, 1], [piece, 1.5], [ok, 1]]);
    expect(result.lines.map((l) => l.problem)).toEqual(["product_not_found", "product_inactive", "whole_quantity_only", null]);
    expect(result.total).toBe(100); // only the one line that can be priced
    expect(result.ready).toBe(false);
    expect((await quote([[ok, 1.0005]])).lines[0].problem).toBe("invalid_quantity");
  });

  it("prices weights to the nearest yen", async () => {
    const kg = await addProduct({ price: 1200, stock: 2.5, soldByWeight: true });
    const result = await quote([[kg, 0.786]]);
    expect(result.lines[0]).toMatchObject({ soldByWeight: true, lineTotal: 943, problem: null });
    expect(result.ready).toBe(true);
  });

  it("the same product on two lines is one line", async () => {
    const id = await addProduct({ price: 100, stock: 3 });
    const result = await quote([[id, 2], [id, 2]]);
    expect(result.lines).toHaveLength(1);
    expect(result.lines[0]).toMatchObject({ quantity: 4, problem: "out_of_stock" });
  });

  it("an unusable discount is reported while the totals are shown without it", async () => {
    const id = await addProduct({ price: 100, stock: 3 });
    const tooBig = await quote([[id, 1]], { discount: off(8, "amount", 500) });
    expect(tooBig).toMatchObject({ discountProblem: "discount_too_large", total: 100, discountAmount: 0, ready: false });
    const percent = await quote([[id, 1]], { discount: off(8, "percent", 20) });
    expect(percent).toMatchObject({ discountProblem: null, discountAmount: 20, total: 80, ready: true });
  });

  it("lists the tax rates of the cart with what each can be discounted by, and what was taken off", async () => {
    const food = await addProduct({ price: 1000, stock: 5, taxPercentage: 8 });
    const tool = await addProduct({ price: 600, stock: 5, taxPercentage: 10 });
    const plain = await quote([[food, 1], [tool, 1]]);
    expect(plain.rates).toEqual([{ rate: 10, base: 600, discount: 0 }, { rate: 8, base: 1000, discount: 0 }]);
    const discounted = await quote([[food, 1], [tool, 1]], { discount: { type: "rates", rates: [{ rate: 8, type: "amount", value: 100 }, { rate: 10, type: "percent", value: 50 }] } });
    expect(discounted.rates).toEqual([{ rate: 10, base: 600, discount: 300 }, { rate: 8, base: 1000, discount: 100 }]);
    expect(discounted).toMatchObject({ discountAmount: 400, total: 1200, ready: true });
    // The delivery charges (10%) are part of what can be discounted at 10%.
    const withFee = await quote([[food, 1]], { fees: [{ code: "shipping", amount: 990 }] });
    expect(withFee.rates).toEqual([{ rate: 10, base: 990, discount: 0 }, { rate: 8, base: 1000, discount: 0 }]);
    const shippingOff = await quote([[food, 1]], { fees: [{ code: "shipping", amount: 990 }], discount: { type: "rates", rates: [{ rate: 10, type: "amount", value: 990 }] } });
    expect(shippingOff).toMatchObject({ discountAmount: 990, total: 1000, ready: true });
  });

  it("leaves out a discount for a tax rate that is no longer in the cart (the checkout is strict, the preview is not)", async () => {
    const food = await addProduct({ price: 1000, stock: 5, taxPercentage: 8 });
    const shown = await quote([[food, 1]], { discount: off(10, "amount", 50) });
    expect(shown).toMatchObject({ discountProblem: null, discountAmount: 0, total: 1000, ready: true });
  });

  it("an unknown or inactive customer is reported and not ready", async () => {
    const id = await addProduct({ price: 100, stock: 3 });
    const group = await addGroup("G");
    const gone = await addCustomer({ name: "Gone", groupId: group, active: false });
    expect(await quote([[id, 1]], { customerId: gone })).toMatchObject({ customerProblem: "customer_inactive", customer: null, ready: false });
    expect(await quote([[id, 1]], { customerId: randomUUID() })).toMatchObject({ customerProblem: "customer_not_found", ready: false });
  });

  it("an empty cart is not ready", async () => {
    expect(await quote([])).toMatchObject({ lines: [], total: null, ready: false });
  });

  it("never carries the cost price or anything internal", async () => {
    const id = await addProduct({ price: 100, stock: 3, cost: 987654 });
    const json = JSON.stringify(await quote([[id, 1]]));
    expect(json).not.toContain("987654");
    expect(json).not.toMatch(/cost|taxRateId|createdAt/i);
  });

  it("saves nothing and locks nothing", async () => {
    const id = await addProduct({ price: 100, stock: 3 });
    await quote([[id, 1]]);
    expect(await rows("select 1 from sales")).toEqual([]);
    expect((await rows<{ s: number }>("select stock_quantity::float s from products"))[0].s).toBe(3);
  });
});
