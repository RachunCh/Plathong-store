import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { addPack, addProduct, addUser } from "../support/fixtures";

const session = vi.hoisted(() => ({
  user: null as null | {
    id: string; displayName: string; preferredLanguage: "th" | "ja";
    role: { code: string; nameTh: string; nameJa: string }; permissions: Set<string>;
  },
}));

vi.mock("@/server/auth/session", () => ({
  requireUser: vi.fn(async () => {
    if (!session.user) throw new Error("redirect to login");
    return session.user;
  }),
  hasPermission: (user: { permissions: Set<string> }, code: string) => user.permissions.has(code),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "test", "x-forwarded-for": "203.0.113.9" }) }));

import { loadProfitReport } from "@/server/reports/profit";
import { loadSalesReport } from "@/server/reports/sales";
import { checkoutSale } from "@/server/sales/actions";
import { cancelSale } from "@/server/sales/cancel";
import { getReceipt } from "@/server/sales/receipt";
import { quoteSale } from "@/server/sales/quote";

async function signIn(permissions: string[]) {
  const { id } = await addUser({ role: "staff" });
  session.user = {
    id, displayName: "Cashier", preferredLanguage: "th",
    role: { code: "staff", nameTh: "พนักงาน", nameJa: "スタッフ" }, permissions: new Set(permissions),
  };
  return id;
}

beforeEach(async () => {
  await resetDatabase();
  session.user = null;
});

const request = (lines: unknown[], extra: Record<string, unknown> = {}) => ({
  requestId: randomUUID(), lines, customerId: null, discount: { type: "none" }, payment: { method: "bank_transfer" }, ...extra,
});
const stockOf = async (id: string) => (await rows<{ s: number }>("select stock_quantity::float s from products where id = $1", [id]))[0].s;
const everyDay = { from: "2020-01-01", to: "2099-12-31" };

describe("giving items away free (¥0)", () => {
  it("a free line costs nothing but still takes the stock, and the rest of the order is charged as usual", async () => {
    await signIn(["sale.create", "sale.free"]);
    const milk = await addProduct({ sku: "MILK", price: 108, cost: 60, stock: 10, taxPercentage: 8 });
    const bag = await addProduct({ sku: "BAG", price: 110, cost: 40, stock: 10, taxPercentage: 10 });
    const result = await checkoutSale(request(
      [{ productId: milk, quantity: 2 }, { productId: bag, quantity: 3, free: true }],
      { free: { reason: "gift", note: "given to a friend" } },
    ));
    expect(result).toMatchObject({ status: "ok", subtotal: 216, total: 216 });
    expect(await stockOf(bag)).toBe(7);
    expect(await rows("select sku, unit_price, price_source, line_total, unit_cost from sale_items order by position")).toEqual([
      { sku: "MILK", unit_price: 108, price_source: "standard", line_total: 216, unit_cost: 60 },
      { sku: "BAG", unit_price: 0, price_source: "free", line_total: 0, unit_cost: 40 },
    ]);
    // Only the paid rate has a tax line.
    expect(await rows("select tax_rate_percentage::float r, taxable_incl from sale_tax_lines")).toEqual([{ r: 8, taxable_incl: 216 }]);
    expect(await rows("select free_reason, free_note from sales")).toEqual([{ free_reason: "gift", free_note: "given to a friend" }]);
    const logs = await rows<{ action: string; after_data: Record<string, unknown> }>("select action, after_data from audit_logs where action in ('sale.create','sale.free') order by action desc");
    expect(logs.map((log) => log.action)).toEqual(["sale.free", "sale.create"]);
    expect(logs[0].after_data).toMatchObject({ freeLines: 1, freeReason: "gift" });
  });

  it("the same product can be on a paid line and a free line", async () => {
    await signIn(["sale.create", "sale.free"]);
    const milk = await addProduct({ price: 108, stock: 10 });
    const result = await checkoutSale(request(
      [{ productId: milk, quantity: 2 }, { productId: milk, quantity: 1, free: true }, { productId: milk, quantity: 1 }],
      { free: { reason: "manufacturer", note: "sample from the maker" } },
    ));
    expect(result).toMatchObject({ status: "ok", total: 324 });
    expect(await rows("select quantity::float q, price_source from sale_items order by position")).toEqual([{ q: 3, price_source: "standard" }, { q: 1, price_source: "free" }]);
    expect(await stockOf(milk)).toBe(6);
    expect(await rows("select quantity_change::float q from stock_movements")).toEqual([{ q: -4 }]);
  });

  it("a whole order can be free: total 0, no tax lines, cash of 0, and the stock still goes down", async () => {
    await signIn(["sale.create", "sale.free"]);
    const milk = await addProduct({ price: 108, stock: 10 });
    const result = await checkoutSale(request([{ productId: milk, quantity: 4, free: true }], { free: { reason: "other", note: "tasting" }, payment: { method: "cash", cashReceived: 0 } }));
    expect(result).toMatchObject({ status: "ok", subtotal: 0, total: 0, changeGiven: 0 });
    expect(await rows("select 1 from sale_tax_lines")).toEqual([]);
    expect(await rows("select free_reason, free_note from sales")).toEqual([{ free_reason: "other", free_note: "tasting" }]);
    expect(await stockOf(milk)).toBe(6);
  });

  it("works for a pack and for a weighed product", async () => {
    await signIn(["sale.create", "sale.free"]);
    const beans = await addProduct({ sku: "BEAN", price: 350, stock: 25 });
    const box = await addPack({ productId: beans, contents: 10, price: 3000 });
    const meat = await addProduct({ sku: "MEAT", price: 4000, stock: 5, soldByWeight: true });
    const result = await checkoutSale(request(
      [{ productId: beans, packId: box, quantity: 1, free: true }, { productId: meat, quantity: 0.5 }],
      { free: { reason: "gift", note: "given to a friend" } },
    ));
    expect(result).toMatchObject({ status: "ok", total: 2000 });
    expect(await stockOf(beans)).toBe(15);
  });

  it("needs the sale.free permission, even when the register is made to send it", async () => {
    await signIn(["sale.create"]);
    const milk = await addProduct({ price: 108, stock: 10 });
    const result = await checkoutSale(request([{ productId: milk, quantity: 1, free: true }], { free: { reason: "gift", note: "given to a friend" } }));
    expect(result).toMatchObject({ status: "error" });
    expect(await stockOf(milk)).toBe(10);
    expect(await rows("select 1 from sales")).toEqual([]);
  });

  it("needs a reason AND a note, whatever the reason; nothing is saved without them", async () => {
    await signIn(["sale.create", "sale.free"]);
    const milk = await addProduct({ price: 108, stock: 10 });
    const free = [{ productId: milk, quantity: 1, free: true }];
    expect(await checkoutSale(request(free))).toMatchObject({ status: "error" });
    for (const reason of ["gift", "manufacturer", "other"] as const) {
      expect(await checkoutSale(request(free, { free: { reason, note: "   " } })), reason).toMatchObject({ status: "error", message: expect.stringContaining("reason and a note") });
      expect(await checkoutSale(request(free, { free: { reason, note: "" } })), reason).toMatchObject({ status: "error" });
    }
    expect(await rows("select 1 from sales")).toEqual([]);
    expect(await stockOf(milk)).toBe(10);
  });

  it("a reason sent with no free line is ignored", async () => {
    await signIn(["sale.create", "sale.free"]);
    const milk = await addProduct({ price: 108, stock: 10 });
    expect(await checkoutSale(request([{ productId: milk, quantity: 1 }], { free: { reason: "gift", note: "given to a friend" } }))).toMatchObject({ status: "ok", total: 108 });
    expect(await rows("select free_reason from sales")).toEqual([{ free_reason: null }]);
    expect(await rows("select 1 from audit_logs where action = 'sale.free'")).toEqual([]);
  });

  it("the quote shows the free line at ¥0 and the same total the checkout charges", async () => {
    const milk = await addProduct({ price: 108, stock: 10 });
    const quote = await quoteSale({ lines: [{ productId: milk, quantity: 2 }, { productId: milk, quantity: 1, free: true }], customerId: null, discount: { type: "none" } });
    expect(quote).toMatchObject({ ready: true, total: 216 });
    expect(quote.lines.map((line) => [line.free, line.unitPrice, line.lineTotal, line.priceSource])).toEqual([[false, 108, 216, "standard"], [true, 0, 0, "free"]]);
  });

  it("the receipt marks the free line and says why; the profit report counts the cost as a loss and the sales report the revenue as 0", async () => {
    await signIn(["sale.create", "sale.free"]);
    const milk = await addProduct({ sku: "MILK", price: 100, cost: 60, stock: 10, taxPercentage: 10 });
    const gift = await addProduct({ sku: "GIFT", price: 500, cost: 300, stock: 10, taxPercentage: 10 });
    await checkoutSale(request([{ productId: milk, quantity: 1 }, { productId: gift, quantity: 1, free: true }], { free: { reason: "other", note: "for the neighbour" } }));
    await checkoutSale(request([{ productId: gift, quantity: 1, free: true }], { free: { reason: "gift", note: "given to a friend" } }));
    const [{ id }] = await rows<{ id: string }>("select id from sales order by created_at limit 1");
    const receipt = await getReceipt(id);
    expect(receipt?.free).toEqual({ reason: "other", note: "for the neighbour" });
    expect(await rows("select free_reason, free_note from sales order by created_at")).toEqual([{ free_reason: "other", free_note: "for the neighbour" }, { free_reason: "gift", free_note: "given to a friend" }]);
    expect(receipt?.items.map((item) => [item.free, item.lineTotal])).toEqual([[false, 100], [true, 0]]);

    // Profit: 100 earned, but 60 + 300 + 300 of cost went out (tax included), so 3 rows of cost and a loss.
    const profit = await loadProfitReport(everyDay);
    expect(profit.totals).toMatchObject({ revenueIncl: 100, costIncl: 660, profitIncl: -560 });
    expect((await loadSalesReport(everyDay)).summary).toMatchObject({ total: 100, sales: 2 });
  });

  it("cancelling a sale with free lines puts the stock back", async () => {
    const cashier = await signIn(["sale.create", "sale.free"]);
    const milk = await addProduct({ price: 108, stock: 10 });
    await checkoutSale(request([{ productId: milk, quantity: 2, free: true }], { free: { reason: "gift", note: "given to a friend" } }));
    const [{ id }] = await rows<{ id: string }>("select id from sales");
    expect(await cancelSale({ id, reason: "oops", actorId: cashier })).toMatchObject({ ok: true });
    expect(await stockOf(milk)).toBe(10);
  });

  it("the database refuses a free line that has a price, and a paid line with none", async () => {
    await signIn(["sale.create", "sale.free"]);
    const milk = await addProduct({ price: 108, stock: 10 });
    await checkoutSale(request([{ productId: milk, quantity: 1 }]));
    const insert = (price: number, source: string) =>
      run(
        `insert into sale_items (sale_id, product_id, sku, name_th, name_ja, quantity, unit_price, price_source, line_total, tax_rate_id, tax_rate_percentage, position)
         select sale_id, product_id, 'X', 'x', 'x', 1, $1, $2, $1, tax_rate_id, 8, 9 from sale_items limit 1`,
        [price, source],
      );
    await expect(insert(5, "free")).rejects.toThrow(/sale_items_price_check/);
    await expect(insert(0, "standard")).rejects.toThrow(/sale_items_price_check/);
  });
});
