import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { off } from "../support/discounts";
import { addProduct, addUser } from "../support/fixtures";
import { loadProfitReport } from "@/server/reports/profit";
import { loadSalesReport } from "@/server/reports/sales";
import { type CheckoutInput, checkout } from "@/server/sales/checkout";
import { type ParcelInput } from "@/server/sales/delivery";
import { editSale } from "@/server/sales/edit";
import { loadEditableOrder } from "@/server/sales/edit-load";
import { getReceipt } from "@/server/sales/receipt";
import { quoteSale } from "@/server/sales/quote";
import { tokyoDay } from "@/server/reports/range";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  actorId = (await addUser({ role: "staff" })).id;
});

const recipient = { name: "IIDA", phone: "", postalCode: "2900051", address: "千葉県市原市" };
const send = (productId: string, parcels: ParcelInput[], overrides: Partial<CheckoutInput> = {}) =>
  checkout({
    requestId: randomUUID(), lines: [{ productId, quantity: 1 }], customerId: null, discount: { type: "none" },
    fulfillment: { type: "delivery", recipient, carrier: "yamato" }, payment: { method: "bank_transfer" }, parcels, actorId, now: new Date("2026-12-08T03:00:00Z"), ...overrides,
  });
const parcelRows = () => rows("select position, kind, delivery_fee, extra_fee from sale_parcels order by sale_id, position");

describe("the parcels of a home delivery", () => {
  it("each parcel's delivery fee and additional fee are charged at 10% with the products, and kept in order", async () => {
    const food = await addProduct({ price: 1000, stock: 10, taxPercentage: 8 });
    const result = await send(food, [{ kind: "freeze", deliveryFee: 200, extraFee: 600 }, { kind: "normal", deliveryFee: 300 }, { kind: "cool", deliveryFee: 100, extraFee: 300 }]);
    // 1,000 + (200 + 600) + 300 + (100 + 300)
    expect(result).toMatchObject({ ok: true, subtotal: 2500, total: 2500 });
    expect(await parcelRows()).toEqual([
      { position: 1, kind: "freeze", delivery_fee: 200, extra_fee: 600 },
      { position: 2, kind: "normal", delivery_fee: 300, extra_fee: null },
      { position: 3, kind: "cool", delivery_fee: 100, extra_fee: 300 },
    ]);
    // 1,500 of charges at 10% (tax 136) and 1,000 of food at 8% (tax 74).
    expect(await rows("select tax_rate_percentage::float r, taxable_incl, tax_amount from sale_tax_lines order by r desc")).toEqual([
      { r: 10, taxable_incl: 1500, tax_amount: 136 }, { r: 8, taxable_incl: 1000, tax_amount: 74 },
    ]);
  });

  it("the receipt data has the parcels in order, and the COD fee stays a separate charge", async () => {
    const food = await addProduct({ price: 1000, stock: 10 });
    const result = await send(food, [{ kind: "cool", deliveryFee: 990, extraFee: 330 }], { payment: { method: "cod" }, fees: [{ code: "cod", amount: 330 }] });
    if (!result.ok) throw new Error("sale failed");
    const receipt = await getReceipt(result.saleId);
    expect(receipt?.parcels).toEqual([{ kind: "cool", deliveryFee: 990, extraFee: 330 }]);
    expect(receipt?.fees.map((fee) => [fee.nameJa, fee.amount])).toEqual([["代引き手数料", 330]]);
    expect(receipt?.total).toBe(1000 + 990 + 330 + 330);
  });

  it("the 10% discount reaches the parcels' charges too, up to what the products and charges of that rate cost", async () => {
    const tool = await addProduct({ price: 500, stock: 10, taxPercentage: 10 });
    const parcels: ParcelInput[] = [{ kind: "normal", deliveryFee: 990 }];
    expect(await send(tool, parcels, { discount: off(10, "percent", 100), discountNote: "promo" })).toMatchObject({ ok: true, total: 0, discountAmount: 1490 });
    // Free shipping: a yen discount of exactly the delivery fee.
    expect(await send(tool, parcels, { discount: off(10, "amount", 990), discountNote: "free shipping" })).toMatchObject({ ok: true, total: 500, discountAmount: 990 });
    expect(await send(tool, parcels, { discount: off(10, "amount", 1491), discountNote: "promo" })).toEqual({ ok: false, error: "discount_too_large" });
  });

  it("refuses bad parcels and saves nothing: too many, a missing or zero fee, an additional fee on a normal parcel or none on a cool one, a pickup", async () => {
    const food = await addProduct({ price: 1000, stock: 10 });
    const bad: [string, ParcelInput[], Partial<CheckoutInput>][] = [
      ["21 parcels", Array.from({ length: 21 }, () => ({ kind: "normal" as const, deliveryFee: 100 })), {}],
      ["a zero delivery fee", [{ kind: "normal", deliveryFee: 0 }], {}],
      ["a decimal delivery fee", [{ kind: "normal", deliveryFee: 10.5 }], {}],
      ["a cool parcel with no additional fee", [{ kind: "cool", deliveryFee: 100 }], {}],
      ["a freeze parcel with a zero additional fee", [{ kind: "freeze", deliveryFee: 100, extraFee: 0 }], {}],
      ["a normal parcel with an additional fee", [{ kind: "normal", deliveryFee: 100, extraFee: 50 }], {}],
      ["an unknown type", [{ kind: "mystery" as never, deliveryFee: 100 }], {}],
      ["parcels on a pickup", [{ kind: "normal", deliveryFee: 100 }], { fulfillment: { type: "pickup" } }],
    ];
    for (const [name, parcels, extra] of bad) {
      expect(await send(food, parcels, extra), name).toEqual({ ok: false, error: "invalid_parcels" });
    }
    expect(await rows("select 1 from sales")).toEqual([]);
    expect(await send(food, Array.from({ length: 20 }, () => ({ kind: "cool" as const, deliveryFee: 100, extraFee: 50 })))).toMatchObject({ ok: true, total: 1000 + 20 * 150 });
    expect(await rows("select 1 from sale_parcels")).toHaveLength(20);
  });

  it("the database refuses a normal parcel with an additional fee, a cool one without, a zero fee, and any change after the sale", async () => {
    const food = await addProduct({ price: 1000, stock: 10 });
    const result = await send(food, [{ kind: "cool", deliveryFee: 100, extraFee: 50 }]);
    if (!result.ok) throw new Error("sale failed");
    await expect(run("update sale_parcels set kind = 'normal'")).rejects.toThrow();
    await expect(run("update sale_parcels set delivery_fee = 0")).rejects.toThrow();
    await expect(run("update sale_parcels set extra_fee = 1")).rejects.toThrow(/append-only/);
    await expect(run("delete from sale_parcels")).rejects.toThrow(/append-only/);
    await expect(run("insert into sale_parcels (sale_id, position, kind, delivery_fee, extra_fee) values ($1, 2, 'cool', 100, null)", [result.saleId])).rejects.toThrow();
    await expect(run("insert into sale_parcels (sale_id, position, kind, delivery_fee, extra_fee) values ($1, 2, 'normal', 100, 5)", [result.saleId])).rejects.toThrow();
  });

  it("the quote includes the parcels' charges and needs the 10% rate for them", async () => {
    const food = await addProduct({ price: 540, stock: 10, taxPercentage: 8 });
    const parcels: ParcelInput[] = [{ kind: "freeze", deliveryFee: 990, extraFee: 330 }];
    const shown = await quoteSale({ lines: [{ productId: food, quantity: 1 }], customerId: null, discount: { type: "none" }, parcels });
    const paid = await send(food, parcels, { lines: [{ productId: food, quantity: 1 }] });
    expect(paid).toMatchObject({ ok: true, total: shown.total });
    expect(shown.total).toBe(540 + 990 + 330);
    await run("update tax_rates set is_active = false where rate_percentage = 10");
    expect(await quoteSale({ lines: [{ productId: food, quantity: 1 }], customerId: null, discount: { type: "none" }, parcels })).toMatchObject({ feeProblem: "fee_tax_rate_missing", ready: false });
    expect(await send(food, parcels)).toEqual({ ok: false, error: "fee_tax_rate_missing" });
  });

  it("the Sales and Profit reports count the parcels' fees as delivery charges, not as products", async () => {
    const food = await addProduct({ price: 1000, cost: 400, stock: 10, taxPercentage: 8 });
    await send(food, [{ kind: "cool", deliveryFee: 990, extraFee: 330 }, { kind: "normal", deliveryFee: 500 }], { payment: { method: "cod" }, fees: [{ code: "cod", amount: 330 }] });
    const range = { from: tokyoDay(), to: tokyoDay() };
    expect((await loadSalesReport(range)).summary).toMatchObject({ total: 1000 + 990 + 330 + 500 + 330, deliveryCharges: 990 + 330 + 500 + 330 });
    const profit = await loadProfitReport(range);
    expect(profit.deliveryChargesLeftOut).toBe(990 + 330 + 500 + 330);
    expect(profit.totals.revenueIncl).toBe(1000);
  });
});

describe("editing the parcels of a cash-on-delivery order", () => {
  const cod = (food: string, parcels: ParcelInput[]) => send(food, parcels, { payment: { method: "cod" } });
  const saleId = async () => (await rows<{ id: string }>("select id from sales"))[0].id;

  it("replaces the parcels, prices them again, and keeps the old ones in the revision", async () => {
    const food = await addProduct({ price: 1000, stock: 10, taxPercentage: 8 });
    await cod(food, [{ kind: "cool", deliveryFee: 990, extraFee: 330 }]);
    const id = await saleId();
    const result = await editSale({
      saleId: id, lines: [{ productId: food, quantity: 1 }], discount: { type: "none" }, fees: [],
      parcels: [{ kind: "normal", deliveryFee: 500 }, { kind: "normal", deliveryFee: 500 }], actorId,
    });
    expect(result).toMatchObject({ ok: true, revision: 1, before: { total: 2320 }, after: { total: 2000 } });
    expect(await parcelRows()).toEqual([
      { position: 1, kind: "normal", delivery_fee: 500, extra_fee: null }, { position: 2, kind: "normal", delivery_fee: 500, extra_fee: null },
    ]);
    const [revision] = await rows<{ snapshot: { parcels: unknown } }>("select snapshot from sale_revisions");
    expect(revision.snapshot.parcels).toEqual([{ kind: "cool", deliveryFee: 990, extraFee: 330 }]);
    // Bad parcels are refused here too and change nothing.
    expect(await editSale({ saleId: id, lines: [{ productId: food, quantity: 1 }], discount: { type: "none" }, fees: [], parcels: [{ kind: "cool", deliveryFee: 1 }], actorId })).toMatchObject({ ok: false, error: "invalid_parcels" });
    expect(await parcelRows()).toHaveLength(2);
  });

  it("the editor starts with the parcels as typed", async () => {
    const food = await addProduct({ price: 1000, stock: 10 });
    await cod(food, [{ kind: "freeze", deliveryFee: 200, extraFee: 600 }, { kind: "normal", deliveryFee: 300 }]);
    const order = await loadEditableOrder(await saleId());
    expect(order).toMatchObject({ legacyParcel: false, parcels: [{ kind: "freeze", delivery: "200", extra: "600" }, { kind: "normal", delivery: "300", extra: "" }] });
  });

  it("an older order's shipping and cool charges become one parcel in the editor", async () => {
    const food = await addProduct({ price: 1000, stock: 10 });
    await send(food, [], { payment: { method: "cod" }, fees: [{ code: "shipping", amount: 990 }, { code: "cool", amount: 330 }, { code: "cod", amount: 330 }] });
    const order = await loadEditableOrder(await saleId());
    expect(order).toMatchObject({ legacyParcel: true, parcels: [{ kind: "cool", delivery: "990", extra: "330" }], fees: { shipping: "", cool: "", cod: "330" } });
    const plain = await addProduct({ price: 100, stock: 10 });
    await send(plain, [], { payment: { method: "cod" }, fees: [{ code: "shipping", amount: 500 }] });
    const second = (await rows<{ id: string }>("select id from sales order by created_at desc limit 1"))[0].id;
    expect(await loadEditableOrder(second)).toMatchObject({ legacyParcel: true, parcels: [{ kind: "normal", delivery: "500", extra: "" }] });
  });
});
