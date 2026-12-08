import { beforeEach, describe, expect, it } from "vitest";
import { rows } from "../support/db-helpers";
import { resetDatabase } from "../support/db-helpers";
import { addProduct, addUser } from "../support/fixtures";
import { getRefillSummary, listRefillItems } from "@/server/stock/alerts";
import {
  MOVEMENTS_PAGE_SIZE,
  getStockProduct,
  listMovements,
  recordStockMovement,
} from "@/server/stock/service";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  actorId = (await addUser({ role: "admin" })).id;
});

const move = (productId: string, mode: "stock_in" | "adjustment", quantity: number, note: string | null = null) =>
  recordStockMovement({ productId, mode, quantity, note, actorId });

const stockOf = async (productId: string) =>
  (await rows<{ s: number }>("select stock_quantity::float s from products where id = $1", [productId]))[0].s;

describe("recordStockMovement", () => {
  it("stock in adds to the current stock and writes a history row", async () => {
    const id = await addProduct({ stock: 10 });
    const result = await move(id, "stock_in", 5, "supplier");
    expect(result).toMatchObject({ ok: true, before: 10, after: 15, change: 5 });
    expect(await stockOf(id)).toBe(15);
    const history = await rows("select reason, quantity_change::float c, quantity_after::float a, note, created_by from stock_movements where product_id = $1", [id]);
    expect(history).toEqual([{ reason: "stock_in", c: 5, a: 15, note: "supplier", created_by: actorId }]);
  });

  it("an adjustment sets the stock to the counted quantity (down or up) and records the difference", async () => {
    const id = await addProduct({ stock: 129 });
    expect(await move(id, "adjustment", 4, "recount")).toMatchObject({ ok: true, before: 129, after: 4, change: -125 });
    expect(await stockOf(id)).toBe(4);
    expect(await move(id, "adjustment", 10, "found more")).toMatchObject({ ok: true, change: 6 });
    expect(await stockOf(id)).toBe(10);
  });

  it("an adjustment can set the stock to 0, but never below", async () => {
    const id = await addProduct({ stock: 3 });
    expect(await move(id, "adjustment", 0, "expired")).toMatchObject({ ok: true, after: 0 });
    expect(await stockOf(id)).toBe(0);
  });

  it("refuses an adjustment equal to the current stock and writes nothing", async () => {
    const id = await addProduct({ stock: 7 });
    expect(await move(id, "adjustment", 7, "same")).toEqual({ ok: false, error: "same_quantity" });
    expect(await rows("select 1 from stock_movements where product_id = $1", [id])).toHaveLength(0);
  });

  it("refuses a total above the limit and changes nothing", async () => {
    const id = await addProduct({ stock: 99_999_999 });
    expect(await move(id, "stock_in", 5)).toEqual({ ok: false, error: "stock_too_large" });
    expect(await stockOf(id)).toBe(99_999_999);
  });

  it("reports an unknown product", async () => {
    expect(await move("00000000-0000-4000-8000-000000000000", "stock_in", 1)).toEqual({ ok: false, error: "not_found" });
  });

  it("each step starts from the stock the previous one left (no lost updates)", async () => {
    const id = await addProduct({ stock: 0 });
    await Promise.all([move(id, "stock_in", 10), move(id, "stock_in", 20), move(id, "stock_in", 30)]);
    expect(await stockOf(id)).toBe(60);
    const history = await rows<{ a: number }>("select quantity_after::float a from stock_movements where product_id = $1 order by created_at, id", [id]);
    expect(history.map((h) => h.a).sort((a, b) => a - b)).toEqual([10, 30, 60]);
  });
});

describe("getStockProduct and listMovements", () => {
  it("returns only what the stock screen shows", async () => {
    const id = await addProduct({ sku: "S-1", stock: 3, threshold: 5, cost: 80 });
    const product = await getStockProduct(id);
    expect(product).toMatchObject({ id, sku: "S-1", stockQuantity: 3, lowStockThreshold: 5, isActive: true });
    expect(product).not.toHaveProperty("costPrice");
    expect(product).not.toHaveProperty("standardPrice");
    expect(await getStockProduct("00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("lists history newest first with the person's name and paginates", async () => {
    const id = await addProduct({ stock: 0 });
    for (let i = 1; i <= MOVEMENTS_PAGE_SIZE + 3; i++) await move(id, "stock_in", 1, `n${i}`);
    const first = await listMovements(id, 1);
    expect(first.total).toBe(MOVEMENTS_PAGE_SIZE + 3);
    expect(first.rows).toHaveLength(MOVEMENTS_PAGE_SIZE);
    expect(first.rows[0].note).toBe(`n${MOVEMENTS_PAGE_SIZE + 3}`);
    expect(first.rows[0].createdByName).toBe("Test User");
    const second = await listMovements(id, 2);
    expect(second.rows).toHaveLength(3);
    expect(second.rows.at(-1)?.note).toBe("n1");
  });
});

describe("low-stock alerts", () => {
  it("counts out-of-stock and low products, and ignores healthy, no-alert-level and inactive ones", async () => {
    await addProduct({ sku: "OUT-A", stock: 0, threshold: 5 });
    await addProduct({ sku: "OUT-B", stock: 0, threshold: 0 }); // out even without a level
    await addProduct({ sku: "LOW-A", stock: 2, threshold: 10 });
    await addProduct({ sku: "LOW-EDGE", stock: 5, threshold: 5 }); // at the level counts as low
    await addProduct({ sku: "OK", stock: 50, threshold: 10 });
    await addProduct({ sku: "NO-LEVEL", stock: 3, threshold: 0 }); // no alert level: only flagged at 0
    await addProduct({ sku: "OFF", stock: 0, threshold: 5, active: false });
    expect(await getRefillSummary()).toEqual({ out: 2, low: 2 });
  });

  it("lists empty products first, then the ones furthest below their level", async () => {
    await addProduct({ sku: "LOW-MILD", stock: 4, threshold: 5 }); // 80%
    await addProduct({ sku: "LOW-BAD", stock: 1, threshold: 10 }); // 10%
    await addProduct({ sku: "OUT", stock: 0, threshold: 5 });
    await addProduct({ sku: "OK", stock: 99, threshold: 5 });
    const items = await listRefillItems(10);
    expect(items.map((i) => i.sku)).toEqual(["OUT", "LOW-BAD", "LOW-MILD"]);
    expect(Object.keys(items[0]).sort()).toEqual(["id", "lowStockThreshold", "nameJa", "nameTh", "sku", "stockQuantity"]);
  });

  it("honours the limit and reports all fine when nothing needs refilling", async () => {
    for (let i = 0; i < 5; i++) await addProduct({ stock: 0, threshold: 1 });
    expect(await listRefillItems(3)).toHaveLength(3);
    await rows("update products set stock_quantity = 100");
    expect(await getRefillSummary()).toEqual({ out: 0, low: 0 });
  });
});

describe("products sold by weight", () => {
  it("stock in and counted quantities may have up to 3 decimals, with no floating point drift", async () => {
    const id = await addProduct({ soldByWeight: true, stock: 0 });
    expect(await move(id, "stock_in", 0.1)).toMatchObject({ ok: true, after: 0.1 });
    expect(await move(id, "stock_in", 0.2)).toMatchObject({ ok: true, before: 0.1, after: 0.3, change: 0.2 });
    expect(await move(id, "stock_in", 12.786)).toMatchObject({ ok: true, after: 13.086 });
    expect(await move(id, "adjustment", 5.5, "weighed")).toMatchObject({ ok: true, before: 13.086, after: 5.5, change: -7.586 });
    expect(await stockOf(id)).toBe(5.5);
    const history = await rows<{ c: number; a: number }>("select quantity_change::float c, quantity_after::float a from stock_movements order by created_at, id");
    expect(history.map((h) => [h.c, h.a])).toEqual([[0.1, 0.1], [0.2, 0.3], [12.786, 13.086], [-7.586, 5.5]]);
  });

  it("a product not sold by weight refuses a fraction and changes nothing", async () => {
    const id = await addProduct({ stock: 5 });
    expect(await move(id, "stock_in", 1.5)).toEqual({ ok: false, error: "whole_quantity_only" });
    expect(await move(id, "adjustment", 2.5, "x")).toEqual({ ok: false, error: "whole_quantity_only" });
    expect(await stockOf(id)).toBe(5);
    expect(await rows("select 1 from stock_movements")).toEqual([]);
  });

  it("the database itself keeps whole-number products whole", async () => {
    const id = await addProduct({ stock: 5 });
    await expect(rows("update products set stock_quantity = 1.5 where id = $1", [id])).rejects.toThrow(/products_stock_whole_check/);
    const weighed = await addProduct({ soldByWeight: true });
    await rows("update products set stock_quantity = 1.5 where id = $1", [weighed]);
  });

  it("rounds to 3 decimals and never goes below zero", async () => {
    const id = await addProduct({ soldByWeight: true, stock: 1 });
    await expect(rows("update products set stock_quantity = -0.001 where id = $1", [id])).rejects.toThrow(/stock_quantity_check/);
  });
});
