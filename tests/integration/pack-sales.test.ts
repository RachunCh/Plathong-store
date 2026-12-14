import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { addCustomer, addGroup, addPack, addProduct, addUser } from "../support/fixtures";
import { loadProfitReport } from "@/server/reports/profit";
import { loadSalesReport } from "@/server/reports/sales";
import { cancelSale, getCancelDetail } from "@/server/sales/cancel";
import { type CheckoutInput, checkout } from "@/server/sales/checkout";
import { getReceipt } from "@/server/sales/receipt";
import { type QuoteInput, quoteSale } from "@/server/sales/quote";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  actorId = (await addUser({ role: "staff" })).id;
});

type Line = { productId: string; packId?: string | null; free?: boolean; quantity: number };
const buy = (lines: Line[], overrides: Partial<Omit<CheckoutInput, "lines">> = {}) =>
  checkout({ requestId: randomUUID(), lines, customerId: null, discount: { type: "none" }, payment: { method: "bank_transfer" }, actorId, now: new Date("2026-12-08T03:00:00Z"), ...overrides });
const quote = (lines: Line[], extra: Partial<QuoteInput> = {}) => quoteSale({ lines, customerId: null, discount: { type: "none" }, ...extra });
const stockOf = async (id: string) => (await rows<{ s: number }>("select stock_quantity::float s from products where id = $1", [id]))[0].s;

// Beans ¥350 a bag, a box of 10 for ¥3,000; meatballs ¥4,000 a kg, a 250 g bag for ¥1,200.
async function shop() {
  const beans = await addProduct({ sku: "BEAN", price: 350, cost: 200, stock: 25, taxPercentage: 8 });
  const box = await addPack({ productId: beans, contents: 10, price: 3000 });
  const meat = await addProduct({ sku: "MEAT", price: 4000, cost: 2500, stock: 5, taxPercentage: 8, soldByWeight: true });
  const bag = await addPack({ productId: meat, contents: 0.25, price: 1200, nameTh: "ถุง" });
  return { beans, box, meat, bag };
}

describe("selling a pack", () => {
  it("charges the pack price, takes the contents out of the stock in one movement, and keeps the pack on the line", async () => {
    const { beans, box } = await shop();
    const result = await buy([{ productId: beans, packId: box, quantity: 2 }]);
    expect(result).toMatchObject({ ok: true, subtotal: 6000, total: 6000, packs: "BEAN:箱×2", weights: null });
    expect(await stockOf(beans)).toBe(5);
    expect(await rows("select quantity_change::float q, quantity_after::float a, reason from stock_movements")).toEqual([{ q: -20, a: 5, reason: "sale" }]);
    expect(await rows("select pack_name_th, pack_name_ja, pack_contents::float c, quantity::float q, unit_price, line_total, unit_cost, sold_by_weight from sale_items")).toEqual([
      { pack_name_th: "กล่อง", pack_name_ja: "箱", c: 10, q: 2, unit_price: 3000, line_total: 6000, unit_cost: 2000, sold_by_weight: false },
    ]);
  });

  it("a kg pack takes kg off, and its cost is the cost per kg times the contents", async () => {
    const { meat, bag } = await shop();
    expect(await buy([{ productId: meat, packId: bag, quantity: 3 }])).toMatchObject({ ok: true, total: 3600 });
    expect(await stockOf(meat)).toBe(4.25);
    expect((await rows<{ unit_cost: number }>("select unit_cost from sale_items"))[0].unit_cost).toBe(625);
  });

  it("loose units and packs of one product are two lines that share the stock", async () => {
    const { beans, box } = await shop();
    expect(await buy([{ productId: beans, quantity: 3 }, { productId: beans, packId: box, quantity: 1 }, { productId: beans, quantity: 2 }]))
      .toMatchObject({ ok: true, subtotal: 5 * 350 + 3000 });
    expect(await stockOf(beans)).toBe(10);
    expect(await rows("select quantity::float q, pack_contents::float c from sale_items order by position")).toEqual([{ q: 5, c: null }, { q: 1, c: 10 }]);
    expect(await rows("select quantity_change::float q from stock_movements")).toEqual([{ q: -15 }]);
  });

  it("can't sell more than the stock when loose units and packs are added together, and saves nothing", async () => {
    const { beans, box } = await shop();
    const result = await buy([{ productId: beans, quantity: 6 }, { productId: beans, packId: box, quantity: 2 }]);
    expect(result).toMatchObject({ ok: false, error: "out_of_stock", shortages: [{ requested: 26, available: 25 }] });
    expect(await stockOf(beans)).toBe(25);
    expect(await rows("select 1 from sales")).toEqual([]);
  });

  it("packs are counted whole", async () => {
    const { meat, bag } = await shop();
    expect(await buy([{ productId: meat, packId: bag, quantity: 1.5 }])).toMatchObject({ ok: false, error: "whole_quantity_only" });
  });

  it("a pack that is gone, or belongs to another product, is refused", async () => {
    const { beans, box, meat } = await shop();
    expect(await buy([{ productId: meat, packId: box, quantity: 1 }])).toMatchObject({ ok: false, error: "pack_not_found" });
    await run("delete from product_packs where id = $1", [box]);
    expect(await buy([{ productId: beans, packId: box, quantity: 1 }])).toMatchObject({ ok: false, error: "pack_not_found" });
    expect(await stockOf(beans)).toBe(25);
  });

  it("uses the customer group's special pack price, and the product's own special price for loose units", async () => {
    const { beans, box } = await shop();
    const group = await addGroup("Wholesale");
    await run("insert into product_pack_group_prices (pack_id, customer_group_id, price) values ($1,$2,2700)", [box, group]);
    await run("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$2,300)", [beans, group]);
    const customerId = await addCustomer({ groupId: group });
    expect(await buy([{ productId: beans, packId: box, quantity: 1 }, { productId: beans, quantity: 1 }], { customerId })).toMatchObject({ ok: true, total: 3000 });
    expect(await rows("select unit_price, price_source from sale_items order by position")).toEqual([
      { unit_price: 2700, price_source: "group" }, { unit_price: 300, price_source: "group" },
    ]);
  });

  it("the quote shows the same prices and problems as the checkout", async () => {
    const { beans, box, meat, bag } = await shop();
    const shown = await quote([{ productId: beans, packId: box, quantity: 2 }, { productId: beans, quantity: 3 }, { productId: meat, packId: bag, quantity: 1 }]);
    expect(shown).toMatchObject({ ready: true, subtotal: 6000 + 1050 + 1200 });
    expect(shown.lines.map((l) => [l.packNameJa, l.packContents, l.unitPrice, l.lineTotal, l.soldByWeight])).toEqual([
      ["箱", 10, 3000, 6000, false], [null, null, 350, 1050, false], ["袋", 0.25, 1200, 1200, false],
    ]);
    const paid = await buy([{ productId: beans, packId: box, quantity: 2 }, { productId: beans, quantity: 3 }, { productId: meat, packId: bag, quantity: 1 }]);
    expect(paid).toMatchObject({ ok: true, total: shown.total });

    const tooMany = await quote([{ productId: beans, packId: box, quantity: 3 }]);
    expect(tooMany).toMatchObject({ ready: false });
    expect(tooMany.lines[0].problem).toBe("out_of_stock");
    expect((await quote([{ productId: beans, packId: randomUUID(), quantity: 1 }])).lines[0].problem).toBe("pack_not_found");
    expect((await quote([{ productId: meat, packId: bag, quantity: 1.5 }])).lines[0].problem).toBe("whole_quantity_only");
  });

  it("the database refuses a pack line with no pack name or contents", async () => {
    const { beans, box, meat } = await shop();
    await buy([{ productId: beans, packId: box, quantity: 1 }]);
    const insert = (extra: string) =>
      run(
        `insert into sale_items (sale_id, product_id, sku, name_th, name_ja, quantity, pack_id, ${extra}, unit_price, price_source, line_total, tax_rate_id, tax_rate_percentage, position)
         select sale_id, $1, 'X', 'x', 'x', 1, gen_random_uuid(), 5, 1, 'standard', 1, tax_rate_id, 8, 2 from sale_items limit 1`,
        [meat],
      );
    await expect(insert("pack_contents")).rejects.toThrow(/sale_items_pack_check/);
  });
});

describe("loose pieces become packs by themselves", () => {
  // ¥200 a piece, 5 for ¥800.
  async function rice() {
    const id = await addProduct({ sku: "BALL", price: 200, cost: 100, stock: 40, taxPercentage: 8 });
    const pack = await addPack({ productId: id, contents: 5, price: 800, nameTh: "แพ็ค" });
    return { id, pack };
  }

  it("6 pieces cost 1 pack + 1 piece; the sale keeps a pack line and a piece line; stock goes down by 6", async () => {
    const { id } = await rice();
    const shown = await quote([{ productId: id, quantity: 6 }]);
    expect(shown).toMatchObject({ ready: true, total: 1000 });
    expect(shown.lines[0]).toMatchObject({ quantity: 6, lineTotal: 1000, unitPrice: 200, bundle: { packs: 1, rest: 1, packContents: 5, packPrice: 800 } });

    expect(await buy([{ productId: id, quantity: 6 }])).toMatchObject({ ok: true, total: 1000, packs: "BALL:パック×1" });
    expect(await stockOf(id)).toBe(34);
    expect(await rows("select pack_name_th, quantity::float q, unit_price, line_total, unit_cost from sale_items order by position")).toEqual([
      { pack_name_th: "แพ็ค", q: 1, unit_price: 800, line_total: 800, unit_cost: 500 },
      { pack_name_th: null, q: 1, unit_price: 200, line_total: 200, unit_cost: 100 },
    ]);
    expect(await rows("select quantity_change::float q from stock_movements")).toEqual([{ q: -6 }]);
  });

  it("exactly one pack's worth is one pack; fewer pieces stay at the piece price; a big number is packs plus the rest", async () => {
    const { id } = await rice();
    expect((await quote([{ productId: id, quantity: 5 }])).total).toBe(800);
    expect((await quote([{ productId: id, quantity: 4 }])).total).toBe(800); // 4 x 200, no pack yet
    expect((await quote([{ productId: id, quantity: 4 }])).lines[0].bundle).toBeNull();
    expect((await quote([{ productId: id, quantity: 14 }])).total).toBe(2 * 800 + 4 * 200);
    expect(await buy([{ productId: id, quantity: 14 }])).toMatchObject({ ok: true, total: 2400 });
    expect(await rows("select quantity::float q, unit_price from sale_items order by position")).toEqual([{ q: 2, unit_price: 800 }, { q: 4, unit_price: 200 }]);
  });

  it("pieces plus a pack picked by hand are one pack line; the quote shows the two lines apart", async () => {
    const { id, pack } = await rice();
    const lines = [{ productId: id, packId: pack, quantity: 1 }, { productId: id, quantity: 7 }];
    const shown = await quote(lines);
    expect(shown.total).toBe(800 + 800 + 2 * 200);
    expect(shown.lines.map((line) => [line.packId !== null, line.lineTotal])).toEqual([[true, 800], [false, 1200]]);
    expect(await buy(lines)).toMatchObject({ ok: true, total: 2000 });
    expect(await rows("select pack_name_th, quantity::float q, line_total from sale_items order by position")).toEqual([
      { pack_name_th: "แพ็ค", q: 2, line_total: 1600 }, { pack_name_th: null, q: 2, line_total: 400 },
    ]);
    expect(await stockOf(id)).toBe(28); // 40 - (5 + 7)
  });

  it("is not used when the pack costs the same or more, for a free line, or for a weighed product", async () => {
    const dear = await addProduct({ price: 150, stock: 40 });
    await addPack({ productId: dear, contents: 5, price: 800 }); // 5 x 150 = 750 is cheaper
    expect((await quote([{ productId: dear, quantity: 10 }])).total).toBe(1500);
    const { id } = await rice();
    expect((await quote([{ productId: id, quantity: 10, free: true }])).total).toBe(0);
    const kg = await addProduct({ price: 4000, stock: 20, soldByWeight: true });
    await addPack({ productId: kg, contents: 0.25, price: 1200 });
    expect((await quote([{ productId: kg, quantity: 1 }])).lines[0].bundle).toBeNull();
  });

  it("uses the customer group's special prices for both the piece and the pack", async () => {
    const { id, pack } = await rice();
    const group = await addGroup("Wholesale");
    await run("insert into product_pack_group_prices (pack_id, customer_group_id, price) values ($1,$2,700)", [pack, group]);
    const customerId = await addCustomer({ groupId: group });
    expect((await quote([{ productId: id, quantity: 6 }], { customerId })).total).toBe(700 + 200);
    // A special piece price that makes the 5 pieces cheaper than the special pack: no pack.
    await run("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$2,130)", [id, group]);
    expect((await quote([{ productId: id, quantity: 6 }], { customerId })).lines[0].bundle).toBeNull();
    expect((await quote([{ productId: id, quantity: 6 }], { customerId })).total).toBe(6 * 130);
  });

  it("the stock check counts the pieces, and a refused sale saves nothing", async () => {
    const { id } = await rice();
    expect(await buy([{ productId: id, quantity: 41 }])).toMatchObject({ ok: false, error: "out_of_stock" });
    expect(await stockOf(id)).toBe(40);
    expect(await rows("select 1 from sale_items")).toEqual([]);
  });
});

describe("after a pack was sold", () => {
  const saleIdOf = async () => (await rows<{ id: string }>("select id from sales order by created_at desc limit 1"))[0].id;
  // A sale is stamped with the real clock, so the report covers every day.
  const today = { from: "2020-01-01", to: "2099-12-31" };

  it("the receipt says which pack and how much is in it, and a kg pack says kg", async () => {
    const { beans, box, meat, bag } = await shop();
    await buy([{ productId: beans, packId: box, quantity: 2 }, { productId: meat, packId: bag, quantity: 1 }]);
    const receipt = await getReceipt(await saleIdOf());
    expect(receipt?.items.map((item) => [item.pack, item.quantity, item.unitPrice, item.soldByWeight])).toEqual([
      [{ nameJa: "箱", nameTh: "กล่อง", contents: 10, inKg: false }, 2, 3000, false],
      [{ nameJa: "袋", nameTh: "ถุง", contents: 0.25, inKg: true }, 1, 1200, false],
    ]);
  });

  it("cancelling puts back the contents of the packs and the loose units together, in one movement per product", async () => {
    const { beans, box, meat, bag } = await shop();
    await buy([{ productId: beans, quantity: 3 }, { productId: beans, packId: box, quantity: 2 }, { productId: meat, packId: bag, quantity: 3 }]);
    expect(await stockOf(beans)).toBe(2);
    expect(await stockOf(meat)).toBe(4.25);
    const id = await saleIdOf();
    expect((await getCancelDetail(id))?.items.map((item) => [item.quantity, item.soldByWeight])).toEqual([[3, false], [20, false], [0.75, true]]);

    expect(await cancelSale({ id, reason: "customer changed mind", actorId })).toMatchObject({ ok: true });
    expect(await stockOf(beans)).toBe(25);
    expect(await stockOf(meat)).toBe(5);
    expect(await rows("select quantity_change::float q, quantity_after::float a from stock_movements where reason = 'return' order by quantity_change")).toEqual([
      { q: 0.75, a: 5 }, { q: 23, a: 25 },
    ]);
  });

  it("the reports count a pack in the product's own unit, and cost it at the cost times the contents", async () => {
    const { beans, box } = await shop();
    await buy([{ productId: beans, packId: box, quantity: 1 }, { productId: beans, quantity: 3 }]);
    const sold = (await loadSalesReport(today)).products[0];
    expect(sold).toMatchObject({ sku: "BEAN", quantity: 13, revenue: 3000 + 1050 });

    // Cost 200 a bag: the box costs 2000 and the 3 loose bags 600, against 4050 taken (tax included).
    const profit = (await loadProfitReport(today)).totals;
    expect(profit).toMatchObject({ revenueIncl: 4050, costIncl: 2600, profitIncl: 1450 });
    expect((await loadProfitReport(today)).products[0].quantity).toBe(13);
  });
});
