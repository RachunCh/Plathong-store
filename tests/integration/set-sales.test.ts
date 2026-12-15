import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { addCustomer, addGroup, addPack, addProduct, addSet, addUser } from "../support/fixtures";
import { cancelSale } from "@/server/sales/cancel";
import { type CheckoutInput, checkout } from "@/server/sales/checkout";
import { editSale } from "@/server/sales/edit";
import { getReceipt } from "@/server/sales/receipt";
import { quoteSale } from "@/server/sales/quote";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  actorId = (await addUser({ role: "staff" })).id;
});

type SetLine = { setId: string; quantity: number };
type Line = { productId: string; packId?: string | null; quantity: number };
const buy = (sets: SetLine[], lines: Line[] = [], overrides: Partial<Omit<CheckoutInput, "lines" | "sets">> = {}) =>
  checkout({ requestId: randomUUID(), lines, sets, customerId: null, discount: { type: "none" }, payment: { method: "bank_transfer" }, actorId, now: new Date("2026-12-08T03:00:00Z"), ...overrides });
const stockOf = async (id: string) => (await rows<{ s: number }>("select stock_quantity::float s from products where id = $1", [id]))[0].s;

// Noodles ¥300 and eggs ¥100 each (8% and 10% tax): the Soup set holds 1 noodles at ¥250 and 2 eggs at ¥80.
async function shop() {
  const noodles = await addProduct({ sku: "NOOD", price: 300, cost: 150, stock: 20, taxPercentage: 10 });
  const eggs = await addProduct({ sku: "EGG", price: 100, cost: 50, stock: 50, taxPercentage: 8 });
  const soup = await addSet({ nameTh: "ชุดซุป", nameJa: "スープセット", items: [{ productId: noodles, quantity: 1, price: 250 }, { productId: eggs, quantity: 2, price: 80 }] });
  return { noodles, eggs, soup };
}

describe("selling a set", () => {
  it("charges the set's price for each product, takes each product's stock, and keeps the set on every line", async () => {
    const { noodles, eggs, soup } = await shop();
    const result = await buy([{ setId: soup, quantity: 3 }]);
    expect(result).toMatchObject({ ok: true, subtotal: 3 * (250 + 160), total: 1230, sets: "スープセット×3" });
    expect(await stockOf(noodles)).toBe(17);
    expect(await stockOf(eggs)).toBe(44);
    expect(await rows("select quantity_change::float q, reason from stock_movements order by quantity_change")).toEqual([{ q: -6, reason: "sale" }, { q: -3, reason: "sale" }]);
    expect(await rows("select sku, quantity::float q, unit_price, line_total, price_source, set_name_th, set_name_ja, set_count, unit_cost from sale_items order by position")).toEqual([
      { sku: "NOOD", q: 3, unit_price: 250, line_total: 750, price_source: "set", set_name_th: "ชุดซุป", set_name_ja: "スープセット", set_count: 3, unit_cost: 150 },
      { sku: "EGG", q: 6, unit_price: 80, line_total: 480, price_source: "set", set_name_th: "ชุดซุป", set_name_ja: "スープセット", set_count: 3, unit_cost: 50 },
    ]);
    // Tax is taken from each product's own rate.
    expect(await rows("select tax_rate_percentage::float r, taxable_incl, tax_amount from sale_tax_lines order by tax_rate_percentage desc")).toEqual([
      { r: 10, taxable_incl: 750, tax_amount: 68 }, { r: 8, taxable_incl: 480, tax_amount: 36 },
    ]);
  });

  it("is a line of its own beside the same product bought loose, and the stock is shared", async () => {
    const { noodles, soup } = await shop();
    expect(await buy([{ setId: soup, quantity: 1 }], [{ productId: noodles, quantity: 2 }])).toMatchObject({ ok: true, total: 250 + 160 + 600 });
    expect(await rows("select sku, quantity::float q, unit_price, price_source from sale_items order by position")).toEqual([
      { sku: "NOOD", q: 2, unit_price: 300, price_source: "standard" },
      { sku: "NOOD", q: 1, unit_price: 250, price_source: "set" },
      { sku: "EGG", q: 2, unit_price: 80, price_source: "set" },
    ]);
    expect(await stockOf(noodles)).toBe(17);
    expect(await rows("select quantity_change::float q from stock_movements where product_id = $1", [noodles])).toEqual([{ q: -3 }]);
  });

  it("two entries of the same set are one", async () => {
    const { soup } = await shop();
    expect(await buy([{ setId: soup, quantity: 1 }, { setId: soup, quantity: 2 }])).toMatchObject({ ok: true, total: 1230 });
    expect((await rows("select set_count from sale_items")).map((row) => (row as { set_count: number }).set_count)).toEqual([3, 3]);
  });

  it("ignores customer group prices and the automatic pack price", async () => {
    const { noodles, soup } = await shop();
    const box = await addPack({ productId: noodles, contents: 2, price: 400 });
    const group = await addGroup("Wholesale");
    await run("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$2,100)", [noodles, group]);
    await run("insert into product_pack_group_prices (pack_id, customer_group_id, price) values ($1,$2,300)", [box, group]);
    const customerId = await addCustomer({ groupId: group });
    // 2 sets = 2 noodles, which a pack of 2 would make cheaper; the set price still stands.
    expect(await buy([{ setId: soup, quantity: 2 }], [], { customerId })).toMatchObject({ ok: true, total: 820 });
    expect(await rows("select unit_price, price_source from sale_items order by position")).toEqual([{ unit_price: 250, price_source: "set" }, { unit_price: 80, price_source: "set" }]);
  });

  it("refuses a set that is off, gone, with a product that is off or now weighed, or a count that is not a whole number", async () => {
    const { noodles, eggs, soup } = await shop();
    await run("update product_sets set is_active = false");
    expect(await buy([{ setId: soup, quantity: 1 }])).toMatchObject({ ok: false, error: "set_inactive" });
    await run("update product_sets set is_active = true");
    expect(await buy([{ setId: randomUUID(), quantity: 1 }])).toMatchObject({ ok: false, error: "set_not_found" });
    expect(await buy([{ setId: soup, quantity: 1.5 }])).toMatchObject({ ok: false, error: "invalid_quantity" });
    expect(await buy([{ setId: soup, quantity: 0 }])).toMatchObject({ ok: false, error: "invalid_quantity" });
    await run("update products set is_active = false where id = $1", [eggs]);
    expect(await buy([{ setId: soup, quantity: 1 }])).toMatchObject({ ok: false, error: "set_unavailable" });
    await run("update products set is_active = true where id = $1", [eggs]);
    await run("update products set sold_by_weight = true where id = $1", [noodles]);
    expect(await buy([{ setId: soup, quantity: 1 }])).toMatchObject({ ok: false, error: "set_unavailable" });
    expect(await rows("select 1 from sales")).toEqual([]);
    expect(await stockOf(eggs)).toBe(50);
  });

  it("can't sell more than the stock, counting loose units and sets together, and saves nothing", async () => {
    const { noodles, soup } = await shop();
    await run("update products set stock_quantity = 4 where id = $1", [noodles]);
    expect(await buy([{ setId: soup, quantity: 3 }], [{ productId: noodles, quantity: 2 }])).toMatchObject({
      ok: false, error: "out_of_stock", shortages: [{ sku: "NOOD", requested: 5, available: 4 }],
    });
    expect(await rows("select 1 from sales")).toEqual([]);
    expect(await stockOf(noodles)).toBe(4);
  });

  it("an order of only a set is not an empty cart, and an empty one still is", async () => {
    const { soup } = await shop();
    expect(await buy([{ setId: soup, quantity: 1 }])).toMatchObject({ ok: true });
    expect(await buy([])).toMatchObject({ ok: false, error: "empty_cart" });
  });

  it("the receipt says which set each line belongs to, and cancelling puts every product back", async () => {
    const { noodles, eggs, soup } = await shop();
    const sold = await buy([{ setId: soup, quantity: 2 }]);
    if (!sold.ok) throw new Error("sale failed");
    const receipt = await getReceipt(sold.saleId);
    expect(receipt?.items.map((item) => [item.nameJa.length > 0, item.set])).toEqual([
      [true, { nameJa: "スープセット", nameTh: "ชุดซุป", count: 2 }],
      [true, { nameJa: "スープセット", nameTh: "ชุดซุป", count: 2 }],
    ]);
    expect(await cancelSale({ id: sold.saleId, reason: "customer changed mind", actorId })).toMatchObject({ ok: true });
    expect(await stockOf(noodles)).toBe(20);
    expect(await stockOf(eggs)).toBe(50);
  });

  it("the database refuses a set line with half the set fields, or a set price source without a set", async () => {
    const { soup } = await shop();
    const sold = await buy([{ setId: soup, quantity: 1 }]);
    if (!sold.ok) throw new Error("sale failed");
    await expect(run("update sale_items set set_id = null")).rejects.toThrow();
    await expect(run("insert into sale_items (sale_id, product_id, sku, name_th, name_ja, quantity, unit_price, price_source, line_total, tax_rate_id, tax_rate_percentage, position, set_id) select sale_id, product_id, 'X', 'x', 'x', 1, 10, 'set', 10, tax_rate_id, tax_rate_percentage, 9, set_id from sale_items limit 1")).rejects.toThrow();
  });
});

describe("the quote of a set", () => {
  it("agrees with the checkout, prices each product at the set's price, and says what is wrong", async () => {
    const { noodles, soup } = await shop();
    const quote = await quoteSale({ lines: [], sets: [{ setId: soup, quantity: 2 }], customerId: null, discount: { type: "none" } });
    expect(quote).toMatchObject({ ready: true, subtotal: 820, total: 820 });
    expect(quote.sets).toHaveLength(1);
    expect(quote.sets[0]).toMatchObject({ setId: soup, count: 2, total: 820, problem: null });
    expect(quote.sets[0].items.map((item) => [item.sku, item.quantity, item.unitPrice, item.lineTotal])).toEqual([["NOOD", 2, 250, 500], ["EGG", 4, 80, 320]]);

    await run("update products set stock_quantity = 1 where id = $1", [noodles]);
    const short = await quoteSale({ lines: [], sets: [{ setId: soup, quantity: 2 }], customerId: null, discount: { type: "none" } });
    expect(short.ready).toBe(false);
    expect(short.sets[0].problem).toBe("out_of_stock");

    await run("update product_sets set is_active = false");
    const off = await quoteSale({ lines: [], sets: [{ setId: soup, quantity: 1 }], customerId: null, discount: { type: "none" } });
    expect(off).toMatchObject({ ready: false, total: null });
    expect(off.sets[0].problem).toBe("set_inactive");
  });
});

describe("editing a cash-on-delivery order that holds a set", () => {
  const recipient = { name: "IIDA", phone: "", postalCode: "2900051", address: "千葉県" };
  const cod = (sets: SetLine[], lines: Line[] = []) =>
    buy(sets, lines, { fulfillment: { type: "delivery", recipient, carrier: "yamato" }, payment: { method: "cod" } });
  const saleId = async () => (await rows<{ id: string }>("select id from sales"))[0].id;

  it("changes the number of sets, moves only the difference in stock, and prices the set at today's price", async () => {
    const { noodles, eggs, soup } = await shop();
    await cod([{ setId: soup, quantity: 2 }]);
    await run("update product_set_items set price = 260 where product_id = $1", [noodles]);
    const result = await editSale({ saleId: await saleId(), lines: [], sets: [{ setId: soup, quantity: 3 }], discount: { type: "none" }, fees: [], actorId });
    expect(result).toMatchObject({ ok: true, revision: 1, after: { total: 3 * (260 + 160) } });
    expect(await stockOf(noodles)).toBe(17);
    expect(await stockOf(eggs)).toBe(44);
    expect(await rows("select sku, quantity::float q, unit_price, set_count from sale_items order by position")).toEqual([
      { sku: "NOOD", q: 3, unit_price: 260, set_count: 3 }, { sku: "EGG", q: 6, unit_price: 80, set_count: 3 },
    ]);
    const [revision] = await rows<{ snapshot: { items: { setNameJa: string; setCount: number }[] } }>("select snapshot from sale_revisions");
    expect(revision.snapshot.items.map((item) => [item.setNameJa, item.setCount])).toEqual([["スープセット", 2], ["スープセット", 2]]);
  });

  it("taking the set out puts its products back", async () => {
    const { noodles, eggs, soup } = await shop();
    await cod([{ setId: soup, quantity: 2 }]);
    const result = await editSale({ saleId: await saleId(), lines: [{ productId: eggs, quantity: 1 }], sets: [], discount: { type: "none" }, fees: [], actorId });
    expect(result).toMatchObject({ ok: true });
    expect(await stockOf(noodles)).toBe(20);
    expect(await stockOf(eggs)).toBe(49);
  });

  it("adding a set to an order that had none takes its stock", async () => {
    const { noodles, eggs, soup } = await shop();
    await cod([], [{ productId: eggs, quantity: 1 }]);
    expect(await editSale({ saleId: await saleId(), lines: [{ productId: eggs, quantity: 1 }], sets: [{ setId: soup, quantity: 1 }], discount: { type: "none" }, fees: [], actorId })).toMatchObject({ ok: true });
    expect(await stockOf(noodles)).toBe(19);
    expect(await stockOf(eggs)).toBe(47);
  });
});
