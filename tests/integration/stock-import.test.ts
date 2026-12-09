import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, rows } from "../support/db-helpers";
import { addProduct, addUser } from "../support/fixtures";
import type { RawRow } from "@/server/stock-import/parse";
import { applyImport, previewImport } from "@/server/stock-import/service";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  actorId = (await addUser({ role: "admin" })).id;
});

let line = 1;
const row = (patch: Partial<RawRow>): RawRow => ({ line: ++line, sku: "", barcode: "", type: "in", quantity: "1", note: "", ...patch });
const stockOf = async (sku: string) => (await rows<{ s: number }>("select stock_quantity::float s from products where sku = $1", [sku]))[0].s;
const movements = () =>
  rows<{ sku: string; reason: string; quantity_change: number; quantity_after: number; note: string | null; created_by: string }>(
    `select p.sku, m.reason, m.quantity_change::float quantity_change, m.quantity_after::float quantity_after, m.note, m.created_by
     from stock_movements m join products p on p.id = m.product_id order by p.sku`,
  );

describe("previewImport", () => {
  it("shows what would happen and changes nothing", async () => {
    await addProduct({ sku: "A", stock: 5 });
    const { plan, counts } = await previewImport([row({ sku: "A", quantity: "3" }), row({ sku: "ZZ" })]);
    expect(counts).toEqual({ total: 2, created: 0, ok: 1, unchanged: 0, errors: 1 });
    expect(plan[0]).toMatchObject({ before: 5, after: 8 });
    expect(await stockOf("A")).toBe(5);
    expect(await movements()).toEqual([]);
  });

  it("finds products by SKU, by lower-case SKU, and by barcode; inactive products too", async () => {
    await addProduct({ sku: "PT-1", stock: 1 });
    await addProduct({ sku: "PT-2", stock: 1, barcode: "4901234567894" });
    await addProduct({ sku: "OFF", stock: 1, active: false });
    const { plan } = await previewImport([
      row({ sku: "pt-1" }), row({ barcode: "4901234567894" }), row({ sku: "OFF" }),
    ]);
    expect(plan.map((p) => p.status)).toEqual(["ok", "ok", "ok"]);
  });
});

describe("applyImport", () => {
  it("writes a normal stock movement for each changing row, by the person who imported", async () => {
    await addProduct({ sku: "A", stock: 5 });
    await addProduct({ sku: "B", stock: 20 });
    await addProduct({ sku: "C", stock: 7 });
    const result = await applyImport(
      [
        row({ sku: "A", quantity: "3", note: "delivery" }),
        row({ sku: "B", type: "count", quantity: "12", note: "recount" }),
        row({ sku: "C", type: "count", quantity: "7", note: "same" }),
      ],
      actorId,
    );
    expect(result).toMatchObject({ ok: true, applied: 2, unchanged: 1 });
    expect(await stockOf("A")).toBe(8);
    expect(await stockOf("B")).toBe(12);
    expect(await stockOf("C")).toBe(7);
    expect(await movements()).toEqual([
      { sku: "A", reason: "stock_in", quantity_change: 3, quantity_after: 8, note: "delivery", created_by: actorId },
      { sku: "B", reason: "adjustment", quantity_change: -8, quantity_after: 12, note: "recount", created_by: actorId },
    ]);
  });

  it("is all or nothing: one bad row and not a single product changes", async () => {
    await addProduct({ sku: "A", stock: 5 });
    await addProduct({ sku: "B", stock: 5 });
    const result = await applyImport([row({ sku: "A", quantity: "10" }), row({ sku: "B", quantity: "-1" })], actorId);
    expect(result.ok).toBe(false);
    expect(result.plan.map((p) => p.status)).toEqual(["ok", "error"]);
    expect(await stockOf("A")).toBe(5);
    expect(await stockOf("B")).toBe(5);
    expect(await movements()).toEqual([]);
  });

  it("checks against the stock as it is now: a stock change after the preview is taken into account", async () => {
    await addProduct({ sku: "A", stock: 5 });
    const file = [row({ sku: "A", type: "count", quantity: "9", note: "count" })];
    expect((await previewImport(file)).plan[0]).toMatchObject({ before: 5, after: 9 });
    // Someone else counted meanwhile, so the file now says the same as the stock.
    await rows("update products set stock_quantity = 9 where sku = 'A'");
    expect(await applyImport(file, actorId)).toMatchObject({ ok: true, applied: 0, unchanged: 1 });
    expect(await movements()).toEqual([]);
  });

  it("a stock-in is added to the stock as it is now, not as it was in the preview", async () => {
    await addProduct({ sku: "A", stock: 5 });
    const file = [row({ sku: "A", quantity: "10" })];
    await rows("update products set stock_quantity = 100 where sku = 'A'");
    await applyImport(file, actorId);
    expect(await stockOf("A")).toBe(110);
  });

  it("two imports at the same time never lose an addition", async () => {
    await addProduct({ sku: "A", stock: 0 });
    await Promise.all([
      applyImport([row({ sku: "A", quantity: "3" })], actorId),
      applyImport([row({ sku: "A", quantity: "4" })], actorId),
    ]);
    expect(await stockOf("A")).toBe(7);
    expect(await movements()).toHaveLength(2);
  });

  it("handles a full file of 3000 rows", async () => {
    await rows(
      `insert into products (sku, name_th, name_ja, tax_rate_id, standard_price, stock_quantity)
       select 'BULK-' || g, 'n', 'n', (select id from tax_rates limit 1), 100, 0 from generate_series(1, 3000) g`,
    );
    const file = Array.from({ length: 3000 }, (_, i) => row({ sku: `BULK-${i + 1}`, quantity: "2" }));
    expect(await applyImport(file, actorId)).toMatchObject({ ok: true, applied: 3000 });
    expect((await rows<{ n: number }>("select count(*)::int n from stock_movements"))[0].n).toBe(3000);
  });

  it("the history stays append-only: an import only adds entries", async () => {
    await addProduct({ sku: "A", stock: 1 });
    await applyImport([row({ sku: "A", quantity: "1" })], actorId);
    await applyImport([row({ sku: "A", quantity: "1" })], actorId);
    expect(await movements()).toHaveLength(2);
    expect(await stockOf("A")).toBe(3);
  });
});

describe("products sold by weight in a file", () => {
  it("imports decimals for them and refuses decimals for the others, all or nothing", async () => {
    await addProduct({ sku: "KG-1", stock: 2.5, soldByWeight: true });
    await addProduct({ sku: "PC-1", stock: 5 });
    const bad = await applyImport([row({ sku: "KG-1", quantity: "0.786" }), row({ sku: "PC-1", quantity: "1.5" })], actorId);
    expect(bad.ok).toBe(false);
    expect(await stockOf("KG-1")).toBe(2.5);

    const good = await applyImport([row({ sku: "KG-1", quantity: "0.786" }), row({ sku: "PC-1", quantity: "2" })], actorId);
    expect(good).toMatchObject({ ok: true, applied: 2 });
    expect(await stockOf("KG-1")).toBe(3.286);
    expect(await stockOf("PC-1")).toBe(7);
    expect((await movements()).find((m) => m.sku === "KG-1")).toMatchObject({ quantity_change: 0.786, quantity_after: 3.286 });
  });
});
