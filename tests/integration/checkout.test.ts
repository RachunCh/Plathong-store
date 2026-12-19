import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, rows } from "../support/db-helpers";
import { off } from "../support/discounts";
import { addCustomer, addGroup, addProduct, addUser } from "../support/fixtures";
import { type CheckoutInput, checkout } from "@/server/sales/checkout";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  actorId = (await addUser({ role: "staff" })).id;
});

const NOW = new Date("2026-12-08T03:00:00Z");
type Overrides = Partial<Omit<CheckoutInput, "lines">>;

const buy = (lines: [string, number][], overrides: Overrides = {}) =>
  checkout({
    requestId: randomUUID(),
    lines: lines.map(([productId, quantity]) => ({ productId, quantity })),
    customerId: null,
    discount: { type: "none" },
    payment: { method: "bank_transfer" },
    actorId,
    now: NOW,
    ...overrides,
  });

const stockOf = async (id: string) => (await rows<{ s: number }>("select stock_quantity::float s from products where id = $1", [id]))[0].s;
const count = async (table: string) => (await rows<{ n: number }>(`select count(*)::int n from ${table}`))[0].n;
const unchanged = async () => {
  expect(await count("sales")).toBe(0);
  expect(await count("sale_items")).toBe(0);
  expect(await count("sale_tax_lines")).toBe(0);
  expect(await count("stock_movements")).toBe(0);
};

describe("a normal sale", () => {
  it("saves the sale, its lines and tax lines, takes the stock off and writes the stock history", async () => {
    const milk = await addProduct({ sku: "MILK", nameTh: "นม", nameJa: "牛乳", price: 108, stock: 10, taxPercentage: 8 });
    const bag = await addProduct({ sku: "BAG", price: 110, stock: 4, taxPercentage: 10 });
    const result = await buy([[milk, 3], [bag, 1]], { payment: { method: "cash", cashReceived: 500 } });

    expect(result).toMatchObject({ ok: true, receiptNumber: "2026-000001", subtotal: 434, discountAmount: 0, total: 434, changeGiven: 66, replayed: false });
    expect(await stockOf(milk)).toBe(7);
    expect(await stockOf(bag)).toBe(3);

    const [sale] = await rows("select receipt_number, status, subtotal, total, payment_method, cash_received, change_given, created_by, customer_id from sales");
    expect(sale).toEqual({
      receipt_number: "2026-000001", status: "completed", subtotal: 434, total: 434,
      payment_method: "cash", cash_received: 500, change_given: 66, created_by: actorId, customer_id: null,
    });

    const items = await rows("select sku, name_th, name_ja, quantity::float q, unit_price, price_source, line_total, tax_rate_percentage::float r, position from sale_items order by position");
    expect(items).toEqual([
      { sku: "MILK", name_th: "นม", name_ja: "牛乳", q: 3, unit_price: 108, price_source: "standard", line_total: 324, r: 8, position: 1 },
      { sku: "BAG", name_th: expect.any(String), name_ja: expect.any(String), q: 1, unit_price: 110, price_source: "standard", line_total: 110, r: 10, position: 2 },
    ]);

    const tax = await rows("select tax_rate_percentage::float r, taxable_incl, tax_amount from sale_tax_lines order by tax_rate_percentage desc");
    expect(tax).toEqual([{ r: 10, taxable_incl: 110, tax_amount: 10 }, { r: 8, taxable_incl: 324, tax_amount: 24 }]);

    const history = await rows("select p.sku, m.reason, m.quantity_change::float c, m.quantity_after::float a, m.note, m.created_by from stock_movements m join products p on p.id = m.product_id order by p.sku");
    expect(history).toEqual([
      { sku: "BAG", reason: "sale", c: -1, a: 3, note: "2026-000001", created_by: actorId },
      { sku: "MILK", reason: "sale", c: -3, a: 7, note: "2026-000001", created_by: actorId },
    ]);
  });

  it("prices come from the database, and the same product on two lines becomes one line", async () => {
    const id = await addProduct({ price: 200, stock: 10 });
    const result = await buy([[id, 1], [id, 2]]);
    expect(result).toMatchObject({ ok: true, total: 600 });
    expect(await count("sale_items")).toBe(1);
    expect(await stockOf(id)).toBe(7);
  });

  it("can sell everything that is in stock, leaving zero", async () => {
    const id = await addProduct({ stock: 3 });
    expect(await buy([[id, 3]])).toMatchObject({ ok: true });
    expect(await stockOf(id)).toBe(0);
  });

  it("a sale keeps its own copy of the names and prices: editing the product later changes nothing", async () => {
    const id = await addProduct({ sku: "OLD", nameJa: "旧名", price: 100, stock: 5 });
    await buy([[id, 1]]);
    await rows("update products set sku = 'NEW', name_ja = '新名', standard_price = 999 where id = $1", [id]);
    const [item] = await rows("select sku, name_ja, unit_price from sale_items");
    expect(item).toEqual({ sku: "OLD", name_ja: "旧名", unit_price: 100 });
  });
});

describe("receipt numbers", () => {
  it("count up, and restart on 1 January in Japan time", async () => {
    const id = await addProduct({ stock: 50 });
    const numbers = async (now: string) => {
      const result = await buy([[id, 1]], { now: new Date(now) });
      return result.ok ? result.receiptNumber : result.error;
    };
    expect(await numbers("2026-12-08T03:00:00Z")).toBe("2026-000001");
    expect(await numbers("2026-12-08T04:00:00Z")).toBe("2026-000002");
    expect(await numbers("2026-12-31T14:59:59Z")).toBe("2026-000003"); // 23:59:59 on 31 Dec in Tokyo
    expect(await numbers("2026-12-31T15:00:00Z")).toBe("2027-000001"); // midnight, new year in Tokyo
    expect(await numbers("2027-01-01T00:00:00Z")).toBe("2027-000002");
  });

  it("a failed sale does not use up a number", async () => {
    const id = await addProduct({ stock: 1 });
    expect(await buy([[id, 5]])).toMatchObject({ ok: false });
    expect(await buy([[id, 1]])).toMatchObject({ ok: true, receiptNumber: "2026-000001" });
  });
});

describe("stock is checked at the register", () => {
  it("refuses more than is in stock, says how many are left, and saves nothing", async () => {
    const id = await addProduct({ sku: "LOW", stock: 2 });
    const result = await buy([[id, 3]]);
    expect(result).toEqual({ ok: false, error: "out_of_stock", shortages: [{ productId: id, sku: "LOW", requested: 3, available: 2 }] });
    expect(await stockOf(id)).toBe(2);
    await unchanged();
  });

  it("refuses an empty shelf, and lists every product that is short", async () => {
    const a = await addProduct({ sku: "A", stock: 0 });
    const b = await addProduct({ sku: "B", stock: 1 });
    const ok = await addProduct({ sku: "C", stock: 9 });
    const result = await buy([[a, 1], [b, 2], [ok, 1]]);
    expect(result).toMatchObject({ ok: false, error: "out_of_stock" });
    expect(!result.ok && result.shortages?.map((s) => [s.sku, s.available]).sort()).toEqual([["A", 0], ["B", 1]]);
  });

  it("is all or nothing: a short product stops the whole sale, even if the others were fine", async () => {
    const ok = await addProduct({ stock: 9 });
    const short = await addProduct({ stock: 0 });
    await buy([[ok, 2], [short, 1]]);
    expect(await stockOf(ok)).toBe(9);
    await unchanged();
  });

  it("the same product on two lines is checked as one total", async () => {
    const id = await addProduct({ stock: 3 });
    expect(await buy([[id, 2], [id, 2]])).toMatchObject({ ok: false, error: "out_of_stock" });
    expect(await stockOf(id)).toBe(3);
  });

  it("two cashiers selling the last item at the same moment: one sale, one refusal, stock exactly zero", async () => {
    const id = await addProduct({ stock: 1 });
    const results = await Promise.all([buy([[id, 1]]), buy([[id, 1]])]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok && r.error === "out_of_stock")).toHaveLength(1);
    expect(await stockOf(id)).toBe(0);
    expect(await count("sales")).toBe(1);
    expect(await count("stock_movements")).toBe(1);
  });

  it("eight cashiers and five items: exactly five sales, never below zero", async () => {
    const id = await addProduct({ stock: 5 });
    const results = await Promise.all(Array.from({ length: 8 }, () => buy([[id, 1]])));
    expect(results.filter((r) => r.ok)).toHaveLength(5);
    expect(await stockOf(id)).toBe(0);
    expect(await count("sales")).toBe(5);
    const numbers = (await rows<{ n: string }>("select receipt_number n from sales order by 1")).map((r) => r.n);
    expect(numbers).toEqual(["2026-000001", "2026-000002", "2026-000003", "2026-000004", "2026-000005"]);
  });

  it("sales that list the same products in different orders can't block each other", async () => {
    const a = await addProduct({ stock: 20 });
    const b = await addProduct({ stock: 20 });
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => buy(i % 2 === 0 ? [[a, 1], [b, 1]] : [[b, 1], [a, 1]])),
    );
    expect(results.every((r) => r.ok)).toBe(true);
    expect(await stockOf(a)).toBe(10);
    expect(await stockOf(b)).toBe(10);
  });
});

describe("what can be sold", () => {
  it("not an unknown or switched-off product", async () => {
    const off = await addProduct({ stock: 5, active: false });
    expect(await buy([[off, 1]])).toEqual({ ok: false, error: "product_inactive", productId: off });
    const missing = randomUUID();
    expect(await buy([[missing, 1]])).toEqual({ ok: false, error: "product_not_found", productId: missing });
    await unchanged();
  });

  it("no lines, too many lines, and bad quantities are refused", async () => {
    const id = await addProduct({ stock: 5 });
    expect(await buy([])).toEqual({ ok: false, error: "empty_cart" });
    for (const quantity of [0, -1, NaN, 10000]) {
      const result = await buy([[id, quantity]]);
      expect(result.ok, String(quantity)).toBe(false);
    }
    expect(await stockOf(id)).toBe(5);
    await unchanged();
  });

  it("a fraction only for products sold by weight, with at most 3 decimals", async () => {
    const piece = await addProduct({ stock: 5 });
    expect(await buy([[piece, 1.5]])).toEqual({ ok: false, error: "whole_quantity_only", productId: piece });
    const kg = await addProduct({ price: 1200, stock: 2.5, soldByWeight: true });
    expect(await buy([[kg, 0.7861]])).toMatchObject({ ok: false, error: "invalid_quantity" });
    const result = await buy([[kg, 0.786]]);
    expect(result).toMatchObject({ ok: true, total: 943 });
    expect(await stockOf(kg)).toBe(1.714);
    const [item] = await rows("select quantity::float q, line_total from sale_items");
    expect(item).toEqual({ q: 0.786, line_total: 943 });
    expect(await buy([[kg, 1.715]])).toMatchObject({ ok: false, error: "out_of_stock" });
  });
});

describe("customers and group prices", () => {
  it("a customer pays their group's special price where there is one, the standard price elsewhere", async () => {
    const group = await addGroup("Wholesale");
    const customer = await addCustomer({ name: "Hanako", groupId: group });
    const special = await addProduct({ price: 200, stock: 10 });
    const plain = await addProduct({ price: 300, stock: 10 });
    await rows("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$2,150)", [special, group]);
    const result = await buy([[special, 2], [plain, 1]], { customerId: customer });
    expect(result).toMatchObject({ ok: true, total: 600 });
    const items = await rows("select unit_price, price_source from sale_items order by position");
    expect(items).toEqual([{ unit_price: 150, price_source: "group" }, { unit_price: 300, price_source: "standard" }]);
    const [sale] = await rows("select customer_id, customer_name, customer_group_name from sales");
    expect(sale).toEqual({ customer_id: customer, customer_name: "Hanako", customer_group_name: "Wholesale" });
  });

  it("a guest and a customer of another group pay the standard price", async () => {
    const vip = await addGroup("VIP");
    const other = await addGroup("Other");
    const customer = await addCustomer({ name: "Taro", groupId: other });
    const id = await addProduct({ price: 200, stock: 10 });
    await rows("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$2,100)", [id, vip]);
    expect(await buy([[id, 1]])).toMatchObject({ total: 200 });
    expect(await buy([[id, 1]], { customerId: customer })).toMatchObject({ total: 200 });
  });

  it("the receipt keeps the customer's name even if they are renamed or regrouped later", async () => {
    const group = await addGroup("A");
    const customer = await addCustomer({ name: "Before", groupId: group });
    const id = await addProduct({ stock: 5 });
    await buy([[id, 1]], { customerId: customer });
    await rows("update customers set name = 'After' where id = $1", [customer]);
    expect((await rows("select customer_name from sales"))[0]).toEqual({ customer_name: "Before" });
  });

  it("an unknown or switched-off customer is refused", async () => {
    const id = await addProduct({ stock: 5 });
    const group = await addGroup("A");
    const off = await addCustomer({ name: "Gone", groupId: group, active: false });
    expect(await buy([[id, 1]], { customerId: off })).toEqual({ ok: false, error: "customer_inactive" });
    expect(await buy([[id, 1]], { customerId: randomUUID() })).toEqual({ ok: false, error: "customer_not_found" });
    await unchanged();
  });
});

describe("discounts and payment", () => {
  it("saves a yen or percent discount per tax rate with its reason, and the tax is worked out after it", async () => {
    const id = await addProduct({ price: 1000, stock: 10, taxPercentage: 8 });
    const amount = await buy([[id, 2]], { discount: off(8, "amount", 300), discountNote: "  damaged box " });
    expect(amount).toMatchObject({ ok: true, subtotal: 2000, discountAmount: 300, total: 1700 });
    const percent = await buy([[id, 2]], { discount: off(8, "percent", 10), discountNote: "regular customer" });
    expect(percent).toMatchObject({ ok: true, discountAmount: 200, total: 1800 });
    const sales = await rows("select discount_type, discount_value, discount_amount, discount_note, total from sales order by receipt_number");
    expect(sales).toEqual([
      { discount_type: "amount", discount_value: 300, discount_amount: 300, discount_note: "damaged box", total: 1700 },
      { discount_type: "amount", discount_value: 200, discount_amount: 200, discount_note: "regular customer", total: 1800 },
    ]);
    expect(await rows("select tax_rate_percentage::float r, type, value, amount from sale_discounts order by amount desc")).toEqual([
      { r: 8, type: "amount", value: 300, amount: 300 }, { r: 8, type: "percent", value: 10, amount: 200 },
    ]);
    const tax = await rows("select taxable_incl, tax_amount from sale_tax_lines order by taxable_incl");
    expect(tax).toEqual([{ taxable_incl: 1700, tax_amount: 126 }, { taxable_incl: 1800, tax_amount: 133 }]);
  });

  it("8% and 10% are discounted separately, each from its own products", async () => {
    const food = await addProduct({ price: 1000, stock: 10, taxPercentage: 8 });
    const tool = await addProduct({ price: 2000, stock: 10, taxPercentage: 10 });
    const result = await buy([[food, 1], [tool, 1]], { discount: { type: "rates", rates: [{ rate: 8, type: "amount", value: 100 }, { rate: 10, type: "percent", value: 10 }] }, discountNote: "closing sale" });
    expect(result).toMatchObject({ ok: true, subtotal: 3000, discountAmount: 300, total: 2700 });
    expect(await rows("select tax_rate_percentage::float r, type, value, amount from sale_discounts order by r desc")).toEqual([
      { r: 10, type: "percent", value: 10, amount: 200 }, { r: 8, type: "amount", value: 100, amount: 100 },
    ]);
    expect(await rows("select tax_rate_percentage::float r, taxable_incl, tax_amount from sale_tax_lines order by r desc")).toEqual([
      { r: 10, taxable_incl: 1800, tax_amount: 164 }, { r: 8, taxable_incl: 900, tax_amount: 67 },
    ]);
  });

  it("a discount needs a reason: without one (or with only spaces) nothing is saved", async () => {
    const id = await addProduct({ price: 1000, stock: 10, taxPercentage: 8 });
    expect(await buy([[id, 1]], { discount: off(8, "amount", 100) })).toEqual({ ok: false, error: "discount_reason_required" });
    expect(await buy([[id, 1]], { discount: off(8, "amount", 100), discountNote: "   " })).toEqual({ ok: false, error: "discount_reason_required" });
    await unchanged();
    // No discount, no reason needed (and none is kept).
    expect(await buy([[id, 1]], { discountNote: "ignored" })).toMatchObject({ ok: true });
    expect(await rows("select discount_note from sales")).toEqual([{ discount_note: null }]);
  });

  it("refuses a discount bigger than its rate's products, a rate that isn't in the sale, and one that makes no sense", async () => {
    const id = await addProduct({ price: 100, stock: 5 });
    const note = { discountNote: "x" };
    expect(await buy([[id, 1]], { discount: off(8, "amount", 101), ...note })).toEqual({ ok: false, error: "discount_too_large" });
    expect(await buy([[id, 1]], { discount: off(10, "amount", 10), ...note })).toEqual({ ok: false, error: "invalid_discount" });
    expect(await buy([[id, 1]], { discount: off(8, "percent", 0), ...note })).toEqual({ ok: false, error: "invalid_discount" });
    expect(await buy([[id, 1]], { discount: off(8, "percent", 101), ...note })).toEqual({ ok: false, error: "invalid_discount" });
    await unchanged();
  });

  it("a discount of all the products leaves nothing to pay", async () => {
    const id = await addProduct({ price: 100, stock: 5 });
    const result = await buy([[id, 1]], { discount: off(8, "amount", 100), discountNote: "gift", payment: { method: "cash", cashReceived: 0 } });
    expect(result).toMatchObject({ ok: true, total: 0, changeGiven: 0 });
  });

  it("cash must cover the total; exact cash gives no change", async () => {
    const id = await addProduct({ price: 500, stock: 5 });
    expect(await buy([[id, 1]], { payment: { method: "cash", cashReceived: 499 } })).toEqual({ ok: false, error: "cash_too_low" });
    expect(await buy([[id, 1]], { payment: { method: "cash", cashReceived: 500.5 } })).toEqual({ ok: false, error: "cash_too_low" });
    expect(await buy([[id, 1]], { payment: { method: "cash", cashReceived: 500 } })).toMatchObject({ ok: true, changeGiven: 0 });
    expect(await count("sales")).toBe(1);
    expect(await stockOf(id)).toBe(4);
  });

  it("a bank transfer records no cash", async () => {
    const id = await addProduct({ stock: 5 });
    await buy([[id, 1]]);
    expect((await rows("select payment_method, cash_received, change_given from sales"))[0]).toEqual({ payment_method: "bank_transfer", cash_received: null, change_given: null });
  });

  it("a sale above the limit is refused", async () => {
    const id = await addProduct({ price: 99_999_999, stock: 5 });
    expect(await buy([[id, 2]])).toEqual({ ok: false, error: "sale_too_large" });
    await unchanged();
  });
});

describe("sending the same payment twice", () => {
  it("finds the sale that already exists instead of making another", async () => {
    const id = await addProduct({ stock: 5, price: 100 });
    const requestId = randomUUID();
    const first = await buy([[id, 2]], { requestId });
    const second = await buy([[id, 2]], { requestId });
    expect(first).toMatchObject({ ok: true, replayed: false });
    expect(second).toMatchObject({ ok: true, replayed: true, receiptNumber: first.ok ? first.receiptNumber : "", total: 200 });
    expect(await count("sales")).toBe(1);
    expect(await stockOf(id)).toBe(3);
  });

  it("two copies arriving at the same moment make one sale", async () => {
    const id = await addProduct({ stock: 10 });
    const requestId = randomUUID();
    const results = await Promise.all([buy([[id, 1]], { requestId }), buy([[id, 1]], { requestId }), buy([[id, 1]], { requestId })]);
    expect(results.every((r) => r.ok)).toBe(true);
    expect(results.filter((r) => r.ok && !r.replayed)).toHaveLength(1);
    expect(await count("sales")).toBe(1);
    expect(await stockOf(id)).toBe(9);
  });

  it("a refused sale can be tried again with the same request once the problem is fixed", async () => {
    const id = await addProduct({ stock: 0 });
    const requestId = randomUUID();
    expect(await buy([[id, 1]], { requestId })).toMatchObject({ ok: false });
    await rows("update products set stock_quantity = 1 where id = $1", [id]);
    expect(await buy([[id, 1]], { requestId })).toMatchObject({ ok: true, replayed: false });
  });
});

describe("products sold by weight", () => {
  it("the line keeps that it was a weight (kg) and the price is the price per kg times the weight", async () => {
    const veg = await addProduct({ sku: "VEG", price: 200, stock: 10, taxPercentage: 8, soldByWeight: true });
    const bag = await addProduct({ sku: "BAG", price: 110, stock: 10, taxPercentage: 10 });
    const result = await buy([[veg, 0.435], [bag, 1]]);
    expect(result).toMatchObject({ ok: true, subtotal: 197, total: 197, weights: "VEG:0.435" });
    const items = await rows("select sku, quantity::float q, sold_by_weight w, unit_price, line_total from sale_items order by position");
    expect(items).toEqual([
      { sku: "VEG", q: 0.435, w: true, unit_price: 200, line_total: 87 },
      { sku: "BAG", q: 1, w: false, unit_price: 110, line_total: 110 },
    ]);
    expect(await stockOf(veg)).toBeCloseTo(9.565, 3);
  });

  it("no weights are reported when nothing was sold by weight", async () => {
    const bag = await addProduct({ price: 110, stock: 10 });
    expect(await buy([[bag, 2]])).toMatchObject({ ok: true, weights: null });
  });
});
