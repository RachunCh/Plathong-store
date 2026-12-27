import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { addGroup, addPack, addProduct, addUser, addCustomer } from "../support/fixtures";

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

import type { Discount } from "@/server/sales/calc";
import { cancelSale } from "@/server/sales/cancel";
import { type CheckoutInput, checkout } from "@/server/sales/checkout";
import { editSale } from "@/server/sales/edit";
import { saveOrderEdit } from "@/server/sales/edit-actions";
import { heldStock, loadEditableOrder } from "@/server/sales/edit-load";
import { quoteSale } from "@/server/sales/quote";
import { getReceipt } from "@/server/sales/receipt";
import { updateShipping } from "@/server/sales/shipping";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  session.user = null;
  actorId = (await addUser({ role: "staff" })).id;
});

const recipient = { name: "IIDA YUPAWAN", phone: "0436231542", postalCode: "2900051", address: "千葉県市原市君塚2-13-11" };
type Line = { productId: string; packId?: string | null; free?: boolean; quantity: number };

// A cash-on-delivery order, waiting to be prepared.
const cod = (lines: Line[], overrides: Partial<Omit<CheckoutInput, "lines">> = {}) =>
  checkout({
    requestId: randomUUID(), lines, customerId: null, discount: { type: "none" },
    fulfillment: { type: "delivery", recipient, carrier: "yamato" }, payment: { method: "cod" }, fees: [{ code: "cod", amount: 330 }],
    actorId, now: new Date("2026-12-08T03:00:00Z"), ...overrides,
  });
const edit = (saleId: string, lines: Line[], extra: Partial<Parameters<typeof editSale>[0]> = {}) =>
  editSale({ saleId, lines, discount: { type: "none" }, fees: [{ code: "cod", amount: 330 }], actorId, ...extra });
const saleId = async () => (await rows<{ id: string }>("select id from sales order by created_at desc limit 1"))[0].id;
const stockOf = async (id: string) => (await rows<{ s: number }>("select stock_quantity::float s from products where id = $1", [id]))[0].s;
const itemsOf = () => rows("select sku, quantity::float q, unit_price, line_total, position from sale_items order by position");

describe("editing the items of a cash-on-delivery order", () => {
  it("replaces the lines, prices them again at today's prices, and moves only the difference in stock", async () => {
    const milk = await addProduct({ sku: "MILK", price: 100, stock: 10, taxPercentage: 8 });
    const tea = await addProduct({ sku: "TEA", price: 200, stock: 10, taxPercentage: 10 });
    const beer = await addProduct({ sku: "BEER", price: 300, stock: 10, taxPercentage: 10 });
    await cod([{ productId: milk, quantity: 2 }, { productId: tea, quantity: 1 }]);
    const id = await saleId();
    expect((await rows<{ receipt_number: string; total: number }>("select receipt_number, total from sales"))[0]).toEqual({ receipt_number: "2026-000001", total: 730 });

    // The milk price went up since; milk 2 -> 3, tea out, beer in, and the COD fee stays.
    await run("update products set standard_price = 120 where id = $1", [milk]);
    const result = await edit(id, [{ productId: milk, quantity: 3 }, { productId: beer, quantity: 1 }]);
    expect(result).toMatchObject({ ok: true, receiptNumber: "2026-000001", revision: 1, before: { total: 730 }, after: { total: 990 } });

    expect(await itemsOf()).toEqual([
      { sku: "MILK", q: 3, unit_price: 120, line_total: 360, position: 1 },
      { sku: "BEER", q: 1, unit_price: 300, line_total: 300, position: 2 },
    ]);
    expect(await rows("select subtotal, total, revision, revised_by from sales")).toEqual([{ subtotal: 990, total: 990, revision: 1, revised_by: actorId }]);
    expect(await rows("select tax_rate_percentage::float r, taxable_incl, tax_amount from sale_tax_lines order by tax_rate_percentage desc")).toEqual([
      { r: 10, taxable_incl: 630, tax_amount: 57 }, { r: 8, taxable_incl: 360, tax_amount: 27 },
    ]);
    expect(await stockOf(milk)).toBe(7);  // 10 - 3
    expect(await stockOf(tea)).toBe(10);  // given back
    expect(await stockOf(beer)).toBe(9);
    expect(await rows("select quantity_change::float q, reason, note from stock_movements where note like 'Edited%' order by quantity_change")).toEqual([
      { q: -1, reason: "sale", note: "Edited 2026-000001" }, { q: -1, reason: "sale", note: "Edited 2026-000001" }, { q: 1, reason: "return", note: "Edited 2026-000001" },
    ]);
  });

  it("keeps the version before each change, with who and when; a second edit makes revision 2", async () => {
    const milk = await addProduct({ sku: "MILK", price: 100, stock: 20 });
    await cod([{ productId: milk, quantity: 2 }]);
    const id = await saleId();
    await edit(id, [{ productId: milk, quantity: 3 }]);
    await edit(id, [{ productId: milk, quantity: 5 }]);
    const revisions = await rows<{ revision: number; snapshot: { total: number; items: { sku: string; quantity: number }[] } }>("select revision, snapshot from sale_revisions order by revision");
    expect(revisions.map((r) => [r.revision, r.snapshot.total, r.snapshot.items[0].quantity])).toEqual([[0, 530, 2], [1, 630, 3]]);
    expect((await rows<{ revision: number }>("select revision from sales"))[0].revision).toBe(2);
    expect(await stockOf(milk)).toBe(15);
    // The revisions can't be changed or removed.
    await expect(run("delete from sale_revisions")).rejects.toThrow(/append-only/);
    await expect(run("update sale_revisions set revision = 9")).rejects.toThrow(/append-only/);
  });

  it("checks the stock as if the old lines were already put back", async () => {
    const milk = await addProduct({ price: 100, stock: 5 });
    await cod([{ productId: milk, quantity: 5 }]);
    const id = await saleId();
    expect(await stockOf(milk)).toBe(0);
    expect(await edit(id, [{ productId: milk, quantity: 5 }])).toMatchObject({ ok: true });
    expect(await edit(id, [{ productId: milk, quantity: 6 }])).toMatchObject({ ok: false, error: "out_of_stock", shortages: [{ requested: 6, available: 5 }] });
    expect(await stockOf(milk)).toBe(0);
    expect(await itemsOf()).toEqual([expect.objectContaining({ q: 5 })]);
  });

  it("a refused edit changes nothing at all", async () => {
    const milk = await addProduct({ price: 100, stock: 5 });
    await cod([{ productId: milk, quantity: 2 }]);
    const id = await saleId();
    for (const bad of [[], [{ productId: milk, quantity: 99 }], [{ productId: randomUUID(), quantity: 1 }]]) {
      expect((await edit(id, bad as Line[])).ok).toBe(false);
    }
    expect(await itemsOf()).toEqual([expect.objectContaining({ q: 2 })]);
    expect(await stockOf(milk)).toBe(3);
    expect(await rows("select 1 from sale_revisions")).toEqual([]);
    expect((await rows<{ revision: number }>("select revision from sales"))[0].revision).toBe(0);
  });

  it("works with packs, free lines, a discount and different charges", async () => {
    const beans = await addProduct({ sku: "BEAN", price: 350, stock: 30 });
    const box = await addPack({ productId: beans, contents: 10, price: 3000 });
    const gift = await addProduct({ sku: "GIFT", price: 500, stock: 5 });
    await cod([{ productId: beans, quantity: 2 }]);
    const id = await saleId();
    const result = await edit(id, [{ productId: beans, packId: box, quantity: 1 }, { productId: gift, quantity: 1, free: true }], {
      discount: { type: "rates", rates: [{ rate: 8, type: "amount", value: 100 }] }, discountNote: "loyal customer", fees: [{ code: "shipping", amount: 990 }, { code: "cod", amount: 330 }], free: { reason: "gift", note: "for the neighbour" },
    });
    expect(result).toMatchObject({ ok: true, after: { total: 3000 + 990 + 330 - 100 }, freeLines: 1 });
    expect(await stockOf(beans)).toBe(20);   // 30 - 10 (one box); the 2 loose came back
    expect(await stockOf(gift)).toBe(4);
    expect(await rows("select code, amount from sale_fees order by position")).toEqual([{ code: "shipping", amount: 990 }, { code: "cod", amount: 330 }]);
    expect(await rows("select free_reason, free_note, discount_amount, discount_note from sales")).toEqual([{ free_reason: "gift", free_note: "for the neighbour", discount_amount: 100, discount_note: "loyal customer" }]);
    expect(await rows("select tax_rate_percentage::float r, type, value, amount from sale_discounts")).toEqual([{ r: 8, type: "amount", value: 100, amount: 100 }]);
    // A free line needs its reason.
    expect(await edit(id, [{ productId: gift, quantity: 1, free: true }], { free: null })).toMatchObject({ ok: false, error: "free_reason_required" });
  });

  it("uses the order's customer group prices", async () => {
    const group = await addGroup("Wholesale");
    const customer = await addCustomer({ groupId: group });
    const milk = await addProduct({ price: 100, stock: 20 });
    await run("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$2,80)", [milk, group]);
    await cod([{ productId: milk, quantity: 1 }], { customerId: customer });
    const id = await saleId();
    await edit(id, [{ productId: milk, quantity: 2 }]);
    expect((await itemsOf())[0]).toMatchObject({ unit_price: 80, line_total: 160 });
  });

  it("the quote for the editor counts what the order holds as available", async () => {
    const milk = await addProduct({ price: 100, stock: 5 });
    await cod([{ productId: milk, quantity: 5 }]);
    const id = await saleId();
    const lines = [{ productId: milk, quantity: 5 }];
    expect((await quoteSale({ lines, customerId: null, discount: { type: "none" } })).lines[0].problem).toBe("out_of_stock");
    const held = await heldStock(id);
    expect(held.get(milk)).toBe(5);
    expect(await quoteSale({ lines, customerId: null, discount: { type: "none" }, giveBack: held })).toMatchObject({ ready: true });
  });

  it("cancelling after an edit puts back what the order has now", async () => {
    const milk = await addProduct({ price: 100, stock: 10 });
    const tea = await addProduct({ price: 200, stock: 10 });
    await cod([{ productId: milk, quantity: 2 }]);
    const id = await saleId();
    await edit(id, [{ productId: tea, quantity: 3 }]);
    expect(await cancelSale({ id, reason: "customer gone", actorId })).toMatchObject({ ok: true });
    expect(await stockOf(milk)).toBe(10);
    expect(await stockOf(tea)).toBe(10);
  });
});

describe("which orders can be edited", () => {
  it("not a pickup, a bank transfer, a shipped or delivered order, or a cancelled one; nothing changes", async () => {
    const milk = await addProduct({ price: 100, stock: 50 });
    const attempt = async () => edit(await saleId(), [{ productId: milk, quantity: 1 }]);

    await checkout({ requestId: randomUUID(), lines: [{ productId: milk, quantity: 2 }], customerId: null, discount: { type: "none" }, payment: { method: "cash", cashReceived: 500 }, actorId });
    expect(await attempt()).toMatchObject({ ok: false, error: "sale_not_editable" });
    await checkout({ requestId: randomUUID(), lines: [{ productId: milk, quantity: 2 }], customerId: null, discount: { type: "none" }, fulfillment: { type: "delivery", recipient, carrier: "yamato" }, payment: { method: "bank_transfer" }, actorId });
    expect(await attempt()).toMatchObject({ ok: false, error: "sale_not_editable" });

    await cod([{ productId: milk, quantity: 2 }]);
    const id = await saleId();
    expect(await updateShipping(id, { carrier: "yamato", trackingNumber: "123", deliveryStatus: "shipped" })).toMatchObject({ ok: true });
    expect(await attempt()).toMatchObject({ ok: false, error: "sale_not_editable" });
    // Set back to preparing (the parcel came back), the order can be edited again; once cancelled it can't.
    await updateShipping(id, { carrier: "yamato", trackingNumber: "123", deliveryStatus: "preparing" });
    expect(await attempt()).toMatchObject({ ok: true });
    await cancelSale({ id, reason: "x", actorId });
    expect(await attempt()).toMatchObject({ ok: false, error: "sale_not_editable" });
    expect(await rows("select 1 from sale_revisions")).toHaveLength(1);
    expect(await edit(randomUUID(), [{ productId: milk, quantity: 1 }])).toMatchObject({ ok: false, error: "not_found" });
  });

  it("the database itself refuses to change an order's amounts or lines unless the edit names it", async () => {
    const milk = await addProduct({ price: 100, stock: 10 });
    await cod([{ productId: milk, quantity: 1 }]);
    await expect(run("update sales set total = 1, subtotal = 1")).rejects.toThrow(/cancelled or have its shipping details updated/);
    await expect(run("update sales set revision = 5")).rejects.toThrow(/revision/);
    await expect(run("delete from sale_items")).rejects.toThrow(/append-only/);
    await expect(run("delete from sale_fees")).rejects.toThrow(/append-only/);
    await expect(run("update sale_items set quantity = 9")).rejects.toThrow(/append-only/);
  });
});

describe("saveOrderEdit (the action)", () => {
  const signIn = async (permissions: string[]) => {
    const { id } = await addUser({ role: "staff" });
    session.user = { id, displayName: "Admin", preferredLanguage: "th", role: { code: "admin", nameTh: "ผู้ดูแล", nameJa: "管理者" }, permissions: new Set(permissions) };
    return id;
  };

  it("needs the sale.edit permission", async () => {
    const milk = await addProduct({ price: 100, stock: 10 });
    await cod([{ productId: milk, quantity: 1 }]);
    await signIn(["sale.create", "sale.view"]);
    expect(await saveOrderEdit({ saleId: await saleId(), lines: [{ productId: milk, quantity: 2 }], discount: { type: "none" }, fees: [] })).toMatchObject({ status: "error" });
    expect(await rows("select 1 from sale_revisions")).toEqual([]);
  });

  it("saves, and writes an audit entry with what the order was and is", async () => {
    const milk = await addProduct({ sku: "MILK", price: 100, stock: 10 });
    await cod([{ productId: milk, quantity: 1 }]);
    const admin = await signIn(["sale.edit"]);
    const result = await saveOrderEdit({ saleId: await saleId(), lines: [{ productId: milk, quantity: 2 }], discount: { type: "none" }, fees: [{ code: "cod", amount: 330 }] });
    expect(result).toMatchObject({ status: "ok", total: 530, revision: 1 });
    const [log] = await rows<{ actor_id: string; before_data: { total: number; lines: string }; after_data: { total: number; lines: string; revision: number } }>("select actor_id, before_data, after_data from audit_logs where action = 'sale.edit'");
    expect(log.actor_id).toBe(admin);
    expect([log.before_data.total, log.before_data.lines, log.after_data.total, log.after_data.lines, log.after_data.revision]).toEqual([430, "MILK:1", 530, "MILK:2", 1]);
  });

  it("a free line needs sale.free too", async () => {
    const milk = await addProduct({ price: 100, stock: 10 });
    await cod([{ productId: milk, quantity: 1 }]);
    await signIn(["sale.edit"]);
    expect(await saveOrderEdit({ saleId: await saleId(), lines: [{ productId: milk, quantity: 2, free: true }], discount: { type: "none" }, fees: [{ code: "cod", amount: 330 }], free: { reason: "gift", note: "" } })).toMatchObject({ status: "error" });
  });
});

describe("the note for the customer", () => {
  it("is saved with the order, comes back on the receipt data, and is optional (blank means none)", async () => {
    const milk = await addProduct({ sku: "MILK", price: 100, stock: 10, taxPercentage: 8 });
    await cod([{ productId: milk, quantity: 1 }], { printNote: "  ありがとう\nขอบคุณค่ะ  " });
    const id = await saleId();
    expect(await rows("select print_note from sales")).toEqual([{ print_note: "ありがとう\nขอบคุณค่ะ" }]);
    expect((await getReceipt(id))!.printNote).toBe("ありがとう\nขอบคุณค่ะ");
    await cod([{ productId: milk, quantity: 1 }], { printNote: "   " });
    expect(await rows("select print_note from sales order by created_at desc limit 1")).toEqual([{ print_note: null }]);
  });

  it("changes with an edit (the old one is kept in the revision) and can be taken away", async () => {
    const milk = await addProduct({ sku: "MILK", price: 100, stock: 10, taxPercentage: 8 });
    await cod([{ productId: milk, quantity: 1 }], { printNote: "first" });
    const id = await saleId();
    expect(await edit(id, [{ productId: milk, quantity: 1 }], { printNote: "second" })).toMatchObject({ ok: true, revision: 1 });
    expect(await rows("select print_note from sales")).toEqual([{ print_note: "second" }]);
    const [revision] = await rows<{ snapshot: { printNote: string } }>("select snapshot from sale_revisions");
    expect(revision.snapshot.printNote).toBe("first");
    expect(await edit(id, [{ productId: milk, quantity: 1 }], { printNote: "" })).toMatchObject({ ok: true, revision: 2 });
    expect(await rows("select print_note from sales")).toEqual([{ print_note: null }]);
  });

  it("can't be changed by anything but an edit, and is limited to 300 characters", async () => {
    const milk = await addProduct({ sku: "MILK", price: 100, stock: 10, taxPercentage: 8 });
    await cod([{ productId: milk, quantity: 1 }], { printNote: "keep" });
    await expect(run("update sales set print_note = 'changed'")).rejects.toThrow();
    await expect(run("update sales set print_note = $1 where false", ["x".repeat(301)])).resolves.not.toThrow();
    await expect(cod([{ productId: milk, quantity: 1 }], { printNote: "x".repeat(301) })).rejects.toThrow();
  });
});

describe("editing the discount of a cash-on-delivery order", () => {
  it("a discount needs a reason when the order is edited too; the new discount replaces the old one and the old one is kept in the revision", async () => {
    const food = await addProduct({ sku: "FOOD", price: 1000, stock: 10, taxPercentage: 8 });
    const tool = await addProduct({ sku: "TOOL", price: 500, stock: 10, taxPercentage: 10 });
    await cod([{ productId: food, quantity: 1 }, { productId: tool, quantity: 1 }], { discount: { type: "rates", rates: [{ rate: 8, type: "amount", value: 100 }] }, discountNote: "first reason" });
    const id = await saleId();
    const lines = [{ productId: food, quantity: 1 }, { productId: tool, quantity: 1 }];
    const ten: Discount = { type: "rates", rates: [{ rate: 10, type: "percent", value: 20 }] };

    expect(await edit(id, lines, { discount: ten })).toMatchObject({ ok: false, error: "discount_reason_required" });
    expect(await rows("select discount_amount, discount_note from sales")).toEqual([{ discount_amount: 100, discount_note: "first reason" }]);

    expect(await edit(id, lines, { discount: ten, discountNote: "second reason" })).toMatchObject({ ok: true, revision: 1, after: { total: 1500 + 330 - 166 } });
    expect(await rows("select discount_amount, discount_note from sales")).toEqual([{ discount_amount: 166, discount_note: "second reason" }]);
    // 20% of the 10% rate: the ¥500 product and the ¥330 COD fee (also 10%).
    expect(await rows("select tax_rate_percentage::float r, type, value, amount from sale_discounts")).toEqual([{ r: 10, type: "percent", value: 20, amount: 166 }]);
    const [revision] = await rows<{ snapshot: { discountNote: string; discounts: { taxRatePercentage: string; amount: number }[] } }>("select snapshot from sale_revisions");
    expect(revision.snapshot.discountNote).toBe("first reason");
    expect(revision.snapshot.discounts).toEqual([{ taxRatePercentage: "8.00", type: "amount", value: 100, amount: 100 }]);

    // Taking the discount away removes its rows and its reason.
    expect(await edit(id, lines, { discount: { type: "none" } })).toMatchObject({ ok: true, revision: 2 });
    expect(await rows("select discount_amount, discount_note from sales")).toEqual([{ discount_amount: 0, discount_note: null }]);
    expect(await rows("select 1 from sale_discounts")).toEqual([]);
  });

  it("the editor starts with what was typed for each tax rate, and the reason", async () => {
    const food = await addProduct({ price: 1000, stock: 10, taxPercentage: 8 });
    await cod([{ productId: food, quantity: 1 }], { discount: { type: "rates", rates: [{ rate: 8, type: "percent", value: 10 }] }, discountNote: "regular" });
    const order = await loadEditableOrder(await saleId());
    expect(order).toMatchObject({ discounts: { "8": { kind: "percent", text: "10" } }, discountNote: "regular", legacyDiscount: 0 });
  });

  it("the discount rows of a sale can't be changed or removed outside an edit", async () => {
    const food = await addProduct({ price: 1000, stock: 10, taxPercentage: 8 });
    await cod([{ productId: food, quantity: 1 }], { discount: { type: "rates", rates: [{ rate: 8, type: "amount", value: 100 }] }, discountNote: "x" });
    await expect(run("update sale_discounts set amount = 1, value = 1")).rejects.toThrow(/append-only/);
    await expect(run("delete from sale_discounts")).rejects.toThrow(/append-only/);
    await expect(run("update sales set discount_note = 'changed'")).rejects.toThrow();
    await expect(run("update sale_discounts set type = 'weird'")).rejects.toThrow();
  });
});
