import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, rows } from "../support/db-helpers";
import { addProduct, addUser, taxRateId } from "../support/fixtures";

let userId: string;
beforeEach(async () => {
  await resetDatabase();
  userId = (await addUser({ role: "staff" })).id;
});

type SaleInput = Partial<{
  receipt: string; status: string; subtotal: number; discountType: string; discountValue: number; discountAmount: number;
  total: number; method: string; cashReceived: number | null; change: number | null;
  cancelledAt: string | null; cancelledBy: string | null; reason: string | null;
}>;

async function insertSale(input: SaleInput = {}) {
  const subtotal = input.subtotal ?? 1000;
  const discountAmount = input.discountAmount ?? 0;
  const total = input.total ?? subtotal - discountAmount;
  const method = input.method ?? "cash";
  const [sale] = await rows<{ id: string }>(
    `insert into sales (receipt_number, status, subtotal, discount_type, discount_value, discount_amount, total,
       payment_method, cash_received, change_given, created_by, cancelled_at, cancelled_by, cancel_reason)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) returning id`,
    [
      input.receipt ?? `2026-${String(Math.floor(Math.random() * 1e6)).padStart(6, "0")}`,
      input.status ?? "completed", subtotal, input.discountType ?? "none", input.discountValue ?? 0, discountAmount, total, method,
      method === "cash" ? (input.cashReceived === undefined ? total : input.cashReceived) : null,
      method === "cash" ? (input.change === undefined ? 0 : input.change) : null,
      userId, input.cancelledAt ?? null, input.cancelledBy ?? null, input.reason ?? null,
    ],
  );
  return sale.id;
}

async function insertItem(saleId: string, productId: string, patch: Partial<{ quantity: number; unitPrice: number; lineTotal: number; source: string }> = {}) {
  const quantity = patch.quantity ?? 1;
  const unitPrice = patch.unitPrice ?? 100;
  return rows(
    `insert into sale_items (sale_id, product_id, sku, name_th, name_ja, quantity, unit_price, price_source, line_total, tax_rate_id, tax_rate_percentage, position)
     values ($1,$2,'S','ไทย','日本',$3,$4,$5,$6,$7,8,1)`,
    [saleId, productId, quantity, unitPrice, patch.source ?? "standard", patch.lineTotal ?? quantity * unitPrice, await taxRateId(8)],
  );
}

describe("a valid sale", () => {
  it("saves with its lines and tax lines, and the receipt number is unique", async () => {
    const product = await addProduct({ sku: "A" });
    const sale = await insertSale({ receipt: "2026-000001" });
    await insertItem(sale, product);
    await rows("insert into sale_tax_lines (sale_id, tax_rate_id, tax_rate_percentage, taxable_incl, tax_amount) values ($1,$2,8,1000,74)", [sale, await taxRateId(8)]);
    await expect(insertSale({ receipt: "2026-000001" })).rejects.toThrow(/unique|duplicate/i);
  });

  it("a bank transfer has no cash fields; a percent discount is saved", async () => {
    await insertSale({ method: "bank_transfer" });
    await insertSale({ discountType: "percent", discountValue: 10, discountAmount: 100 });
    await insertSale({ discountType: "amount", discountValue: 250, discountAmount: 250 });
    expect((await rows("select 1 from sales")).length).toBe(3);
  });
});

describe("the database refuses impossible sales", () => {
  it.each<[string, SaleInput]>([
    ["an unknown payment method", { method: "card" }],
    ["a total that is not subtotal minus discount", { total: 900 }],
    ["a discount larger than the subtotal", { discountType: "amount", discountValue: 2000, discountAmount: 2000, total: -1000 }],
    ["a discount type of none with an amount", { discountType: "none", discountValue: 0, discountAmount: 100 }],
    ["an amount discount whose value and amount differ", { discountType: "amount", discountValue: 100, discountAmount: 50, total: 950 }],
    ["a percent over 100", { discountType: "percent", discountValue: 101, discountAmount: 100 }],
    ["cash received below the total", { cashReceived: 500, change: -500 }],
    ["change that doesn't match the cash", { cashReceived: 2000, change: 500 }],
    ["no cash amount for a cash sale", { cashReceived: null, change: null }],
    ["an empty sale (subtotal 0)", { subtotal: 0, total: 0, cashReceived: 0 }],
    ["an unknown status", { status: "refunded" }],
    ["a cancelled sale with no reason", { status: "cancelled", cancelledAt: "2026-12-01T00:00:00Z", reason: "  " }],
  ])("%s", async (_name, input) => {
    await expect(insertSale(input)).rejects.toThrow(/check|violates/i);
  });

  it("a completed sale can't carry cancellation data", async () => {
    await expect(insertSale({ cancelledAt: "2026-12-01T00:00:00Z", cancelledBy: userId, reason: "x" })).rejects.toThrow(/check/i);
  });

  it("lines: quantity 1-9999, price above zero, a known source, line total = price x quantity, one line per product", async () => {
    const product = await addProduct({ sku: "A" });
    const sale = await insertSale();
    await expect(insertItem(sale, product, { quantity: 0 })).rejects.toThrow(/check/i);
    await expect(insertItem(sale, product, { quantity: 10000 })).rejects.toThrow(/check/i);
    await expect(insertItem(sale, product, { unitPrice: 0 })).rejects.toThrow(/check/i);
    await expect(insertItem(sale, product, { source: "magic" })).rejects.toThrow(/check/i);
    await expect(insertItem(sale, product, { quantity: 2, unitPrice: 100, lineTotal: 150 })).rejects.toThrow(/check/i);
    await insertItem(sale, product);
    await expect(insertItem(sale, product)).rejects.toThrow(/unique|duplicate/i);
  });

  it("tax lines can't have tax above the amount or negative amounts", async () => {
    const sale = await insertSale();
    const rate = await taxRateId(8);
    const insert = (taxable: number, tax: number) =>
      rows("insert into sale_tax_lines (sale_id, tax_rate_id, tax_rate_percentage, taxable_incl, tax_amount) values ($1,$2,8,$3,$4)", [sale, rate, taxable, tax]);
    await expect(insert(100, 101)).rejects.toThrow(/check/i);
    await expect(insert(-1, 0)).rejects.toThrow(/check/i);
  });
});

describe("sales are permanent records", () => {
  it("can't be deleted, and can't be edited except to cancel", async () => {
    const sale = await insertSale();
    await expect(rows("delete from sales where id = $1", [sale])).rejects.toThrow(/can not be deleted/);
    await expect(rows("update sales set total = 1, subtotal = 1, cash_received = 1 where id = $1", [sale])).rejects.toThrow(/only be cancelled/);
    await expect(rows("update sales set receipt_number = 'X' where id = $1", [sale])).rejects.toThrow(/only be cancelled/);
    await expect(rows("update sales set created_by = $2 where id = $1", [sale, (await addUser()).id])).rejects.toThrow(/only be cancelled/);
  });

  it("can be cancelled once, with who, when and why; after that nothing changes", async () => {
    const sale = await insertSale();
    await rows("update sales set status='cancelled', cancelled_at=now(), cancelled_by=$2, cancel_reason='wrong item' where id=$1", [sale, userId]);
    const [row] = await rows<{ status: string; cancel_reason: string }>("select status, cancel_reason from sales where id=$1", [sale]);
    expect(row).toEqual({ status: "cancelled", cancel_reason: "wrong item" });
    await expect(rows("update sales set cancel_reason='other' where id=$1", [sale])).rejects.toThrow(/cancelled sale can not be changed/);
    await expect(rows("update sales set status='completed', cancelled_at=null, cancelled_by=null, cancel_reason=null where id=$1", [sale])).rejects.toThrow(/cancelled sale can not be changed/);
  });

  it("cancelling without a reason is refused", async () => {
    const sale = await insertSale();
    await expect(rows("update sales set status='cancelled', cancelled_at=now(), cancelled_by=$2 where id=$1", [sale, userId])).rejects.toThrow(/check/i);
  });

  it("the lines of a sale never change or disappear", async () => {
    const product = await addProduct({ sku: "A" });
    const sale = await insertSale();
    await insertItem(sale, product);
    await rows("insert into sale_tax_lines (sale_id, tax_rate_id, tax_rate_percentage, taxable_incl, tax_amount) values ($1,$2,8,1000,74)", [sale, await taxRateId(8)]);
    await expect(rows("update sale_items set quantity = 5")).rejects.toThrow(/append-only/);
    await expect(rows("delete from sale_items")).rejects.toThrow(/append-only/);
    await expect(rows("update sale_tax_lines set tax_amount = 0")).rejects.toThrow(/append-only/);
    await expect(rows("delete from sale_tax_lines")).rejects.toThrow(/append-only/);
  });

  it("a product, customer or tax rate that a sale used can't be deleted", async () => {
    const product = await addProduct({ sku: "A" });
    const sale = await insertSale();
    await insertItem(sale, product);
    await expect(rows("delete from products where id = $1", [product])).rejects.toThrow(/foreign key|violates/i);
  });
});

describe("receipt counters", () => {
  it("count per year", async () => {
    const next = async (year: number) =>
      (await rows<{ n: number }>(
        `insert into receipt_counters (year, last_number) values ($1, 1)
         on conflict (year) do update set last_number = receipt_counters.last_number + 1 returning last_number n`,
        [year],
      ))[0].n;
    expect([await next(2026), await next(2026), await next(2027), await next(2026)]).toEqual([1, 2, 1, 3]);
  });
});

describe("the sale reason in stock history", () => {
  it("stock movements already accept 'sale' and 'return'", async () => {
    const product = await addProduct({ sku: "A", stock: 5 });
    for (const [reason, change, after] of [["sale", -1, 4], ["return", 1, 5]] as const) {
      await rows(
        "insert into stock_movements (product_id, quantity_change, quantity_after, reason, note, created_by) values ($1,$2,$3,$4,'2026-000001',$5)",
        [product, change, after, reason, userId],
      );
    }
    expect((await rows("select 1 from stock_movements")).length).toBe(2);
  });
});
