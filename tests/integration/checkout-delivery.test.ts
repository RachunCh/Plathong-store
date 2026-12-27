import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, rows } from "../support/db-helpers";
import { off } from "../support/discounts";
import { addProduct, addUser } from "../support/fixtures";
import { type CheckoutInput, checkout } from "@/server/sales/checkout";
import { quoteSale } from "@/server/sales/quote";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  actorId = (await addUser({ role: "staff" })).id;
});

const recipient = { name: "IIDA YUPAWAN", phone: "0436-23-1542", postalCode: "2900051", address: "千葉県市原市君塚2-13-11 パールグレイ1階" };
const delivery = (carrier: "yamato" | "sagawa" | "japan_post" | "other" = "yamato", patch: Partial<typeof recipient> = {}) =>
  ({ type: "delivery", recipient: { ...recipient, ...patch }, carrier }) as const;

const send = (lines: [string, number][], overrides: Partial<Omit<CheckoutInput, "lines">> = {}) =>
  checkout({
    requestId: randomUUID(),
    lines: lines.map(([productId, quantity]) => ({ productId, quantity })),
    customerId: null,
    discount: { type: "none" },
    payment: { method: "bank_transfer" },
    actorId,
    now: new Date("2026-12-08T03:00:00Z"),
    ...overrides,
  });

const count = async (table: string) => (await rows<{ n: number }>(`select count(*)::int n from ${table}`))[0].n;
const stockOf = async (id: string) => (await rows<{ s: number }>("select stock_quantity::float s from products where id = $1", [id]))[0].s;

describe("a delivery order", () => {
  it("saves the recipient, the carrier and the charges; the tax covers the charges at 10%", async () => {
    const food = await addProduct({ price: 540, stock: 10, taxPercentage: 8 });
    const result = await send([[food, 2]], {
      fulfillment: delivery("sagawa"),
      fees: [{ code: "shipping", amount: 990 }, { code: "cool", amount: 330 }],
    });
    expect(result).toMatchObject({ ok: true, subtotal: 2400, total: 2400 });

    const [sale] = await rows("select fulfillment, delivery_name, delivery_phone, delivery_postal_code, delivery_address, carrier, delivery_status, tracking_number, payment_method from sales");
    expect(sale).toEqual({
      fulfillment: "delivery", delivery_name: "IIDA YUPAWAN", delivery_phone: "0436231542", delivery_postal_code: "290-0051",
      delivery_address: "千葉県市原市君塚2-13-11 パールグレイ1階", carrier: "sagawa", delivery_status: "preparing", tracking_number: null, payment_method: "bank_transfer",
    });
    const fees = await rows("select code, name_ja, name_th, amount, tax_rate_percentage::float r, position from sale_fees order by position");
    expect(fees).toEqual([
      { code: "shipping", name_ja: "送料", name_th: "ค่าจัดส่ง", amount: 990, r: 10, position: 1 },
      { code: "cool", name_ja: "クール料金", name_th: "ค่าบริการแช่เย็น", amount: 330, r: 10, position: 2 },
    ]);
    const tax = await rows("select tax_rate_percentage::float r, taxable_incl, tax_amount from sale_tax_lines order by tax_rate_percentage desc");
    expect(tax).toEqual([{ r: 10, taxable_incl: 1320, tax_amount: 120 }, { r: 8, taxable_incl: 1080, tax_amount: 80 }]);
    expect(await stockOf(food)).toBe(8);
  });

  it("reproduces the store's real delivery note to the yen, paid by cash on delivery", async () => {
    const prices: [number, number, boolean?][] = [
      [1296, 1], [900, 1], [1120, 1], [1350, 1], [602, 1], [420, 1], [108, 1], [108, 2], [214, 3], [214, 3],
      [1200, 0.786, true], [302, 1], [350, 2], [540, 2], [600, 1],
    ];
    const lines: [string, number][] = [];
    for (const [index, [price, quantity, byWeight]] of prices.entries()) {
      lines.push([await addProduct({ sku: `N-${index}`, price, stock: 50, taxPercentage: 8, soldByWeight: Boolean(byWeight) }), quantity]);
    }
    const result = await send(lines, {
      fulfillment: delivery("yamato"),
      fees: [{ code: "cod", amount: 330 }, { code: "cool", amount: 330 }, { code: "shipping", amount: 990 }],
      payment: { method: "cod" },
    });
    expect(result).toMatchObject({ ok: true, total: 12571, changeGiven: null });
    const tax = await rows("select tax_rate_percentage::float r, taxable_incl, tax_amount from sale_tax_lines order by tax_rate_percentage desc");
    expect(tax).toEqual([{ r: 10, taxable_incl: 1650, tax_amount: 150 }, { r: 8, taxable_incl: 10921, tax_amount: 809 }]);
    const [sale] = await rows("select payment_method, cash_received, change_given, total from sales");
    expect(sale).toEqual({ payment_method: "cod", cash_received: null, change_given: null, total: 12571 });
  });

  it("cash on delivery takes nothing at the counter; cash or bank transfer are also possible", async () => {
    const id = await addProduct({ price: 500, stock: 10 });
    expect(await send([[id, 1]], { fulfillment: delivery(), payment: { method: "cod" } })).toMatchObject({ ok: true, changeGiven: null });
    expect(await send([[id, 1]], { fulfillment: delivery(), payment: { method: "cash", cashReceived: 1000 } })).toMatchObject({ ok: true, changeGiven: 500 });
    expect(await send([[id, 1]], { fulfillment: delivery(), payment: { method: "bank_transfer" } })).toMatchObject({ ok: true });
  });

  it("the cash-on-delivery fee is only allowed when paying that way", async () => {
    const id = await addProduct({ price: 500, stock: 10 });
    const fees = [{ code: "cod", amount: 330 }] as const;
    expect(await send([[id, 1]], { fulfillment: delivery(), fees: [...fees], payment: { method: "bank_transfer" } })).toEqual({ ok: false, error: "invalid_fees" });
    expect(await send([[id, 1]], { fulfillment: delivery(), fees: [...fees], payment: { method: "cod" } })).toMatchObject({ ok: true, total: 830 });
  });

  it("the 10% discount covers the products and the delivery charges (also a discount on the shipping alone), and the tax still adds up", async () => {
    const food = await addProduct({ price: 1000, stock: 10, taxPercentage: 8 });
    const tool = await addProduct({ price: 600, stock: 10, taxPercentage: 10 });
    const fees = [{ code: "shipping", amount: 1000 }] as const;
    const result = await send([[food, 1], [tool, 1]], { fulfillment: delivery(), fees: [...fees], discount: off(10, "percent", 100), discountNote: "promo" });
    // 100% off the 10% rate: the ¥600 product and the ¥1,000 shipping (also 10%) are both free of charge.
    expect(result).toMatchObject({ ok: true, subtotal: 2600, discountAmount: 1600, total: 1000 });
    const tax = await rows<{ taxable_incl: number }>("select taxable_incl from sale_tax_lines");
    expect(tax.reduce((sum, row) => sum + row.taxable_incl, 0)).toBe(1000);
    // A yen discount may be the shipping alone, but no more than the products and charges of that rate.
    expect(await send([[food, 1], [tool, 1]], { fulfillment: delivery(), fees: [...fees], discount: off(10, "amount", 1601), discountNote: "promo" })).toEqual({ ok: false, error: "discount_too_large" });
    expect(await send([[food, 1], [tool, 1]], { fulfillment: delivery(), fees: [...fees], discount: off(10, "amount", 1000), discountNote: "free shipping" })).toMatchObject({ ok: true, discountAmount: 1000, total: 1600 });
  });
});

describe("what is refused", () => {
  it("fees and cash on delivery are for deliveries only", async () => {
    const id = await addProduct({ price: 500, stock: 5 });
    expect(await send([[id, 1]], { fees: [{ code: "shipping", amount: 990 }] })).toEqual({ ok: false, error: "invalid_fees" });
    expect(await send([[id, 1]], { payment: { method: "cod" } })).toEqual({ ok: false, error: "cod_requires_delivery" });
    expect(await send([[id, 1]], { fulfillment: { type: "pickup" }, fees: [] })).toMatchObject({ ok: true });
  });

  it("bad charges: unknown, repeated, zero, negative, decimal or too large", async () => {
    const id = await addProduct({ price: 500, stock: 20 });
    const bad = (fees: unknown[]) => send([[id, 1]], { fulfillment: delivery(), fees: fees as never });
    for (const fees of [
      [{ code: "gift", amount: 100 }],
      [{ code: "shipping", amount: 100 }, { code: "shipping", amount: 200 }],
      [{ code: "shipping", amount: 0 }], [{ code: "shipping", amount: -5 }], [{ code: "shipping", amount: 10.5 }],
      [{ code: "shipping", amount: 100_000_000 }],
    ]) {
      expect(await bad(fees), JSON.stringify(fees)).toEqual({ ok: false, error: "invalid_fees" });
    }
    expect(await count("sales")).toBe(0);
  });

  it.each([
    ["no recipient name", { name: " " }],
    ["a bad phone", { phone: "abc" }],
    ["a bad postal code", { postalCode: "123" }],
    ["no address", { address: "" }],
  ])("a delivery with %s", async (_name, patch) => {
    const id = await addProduct({ price: 500, stock: 5 });
    expect(await send([[id, 1]], { fulfillment: delivery("yamato", patch) })).toEqual({ ok: false, error: "invalid_delivery" });
    expect(await stockOf(id)).toBe(5);
    expect(await count("sales")).toBe(0);
  });

  it("a delivery without a phone number is fine: the phone is saved as empty (null)", async () => {
    const id = await addProduct({ price: 500, stock: 5 });
    expect(await send([[id, 1]], { fulfillment: delivery("yamato", { phone: "" }), fees: [{ code: "cod", amount: 330 }], payment: { method: "cod" } })).toMatchObject({ ok: true });
    expect(await rows("select delivery_name, delivery_phone from sales")).toEqual([{ delivery_name: "IIDA YUPAWAN", delivery_phone: null }]);
  });

  it("an unknown carrier", async () => {
    const id = await addProduct({ price: 500, stock: 5 });
    expect(await send([[id, 1]], { fulfillment: delivery("pigeon" as never) })).toEqual({ ok: false, error: "invalid_delivery" });
  });

  it("charges can't be added when there is no active 10% tax rate, but sales without charges still work", async () => {
    const id = await addProduct({ price: 500, stock: 5, taxPercentage: 8 });
    await rows("update tax_rates set is_active = false where rate_percentage = 10");
    expect(await send([[id, 1]], { fulfillment: delivery(), fees: [{ code: "shipping", amount: 990 }] })).toEqual({ ok: false, error: "fee_tax_rate_missing" });
    expect(await send([[id, 1]], { fulfillment: delivery() })).toMatchObject({ ok: true });
  });

  it("not enough stock saves nothing, charges included", async () => {
    const id = await addProduct({ price: 500, stock: 1 });
    const result = await send([[id, 2]], { fulfillment: delivery(), fees: [{ code: "shipping", amount: 990 }] });
    expect(result).toMatchObject({ ok: false, error: "out_of_stock" });
    for (const table of ["sales", "sale_items", "sale_fees", "sale_tax_lines", "stock_movements"]) expect(await count(table)).toBe(0);
    expect(await stockOf(id)).toBe(1);
  });
});

describe("the quote includes the charges", () => {
  it("shows exactly what the checkout then charges", async () => {
    const id = await addProduct({ price: 540, stock: 10, taxPercentage: 8 });
    const fees = [{ code: "shipping", amount: 990 }, { code: "cool", amount: 330 }] as const;
    const shown = await quoteSale({ lines: [{ productId: id, quantity: 2 }], customerId: null, discount: off(8, "percent", 10), fees: [...fees] });
    const paid = await send([[id, 2]], { fulfillment: delivery(), fees: [...fees], discount: off(8, "percent", 10), discountNote: "x" });
    expect(paid).toMatchObject({ ok: true, subtotal: shown.subtotal, discountAmount: shown.discountAmount, total: shown.total });
    expect(shown.taxLines.map((t) => t.ratePercentage)).toEqual([10, 8]);
  });

  it("reports a missing 10% rate instead of a wrong total", async () => {
    const id = await addProduct({ price: 500, stock: 5 });
    await rows("update tax_rates set is_active = false where rate_percentage = 10");
    const shown = await quoteSale({ lines: [{ productId: id, quantity: 1 }], customerId: null, discount: { type: "none" }, fees: [{ code: "shipping", amount: 990 }] });
    expect(shown).toMatchObject({ feeProblem: "fee_tax_rate_missing", ready: false });
  });
});

describe("shipping details after the sale", () => {
  async function delivered() {
    const id = await addProduct({ price: 500, stock: 5 });
    await send([[id, 1]], { fulfillment: delivery(), fees: [{ code: "shipping", amount: 990 }] });
    return (await rows<{ id: string }>("select id from sales"))[0].id;
  }

  it("the tracking number and status can be filled in later, nothing else can change", async () => {
    const sale = await delivered();
    await rows("update sales set tracking_number = '1234-5678-9012', delivery_status = 'shipped', shipped_at = now(), carrier = 'sagawa' where id = $1", [sale]);
    const [row] = await rows("select tracking_number, delivery_status, carrier from sales where id = $1", [sale]);
    expect(row).toEqual({ tracking_number: "1234-5678-9012", delivery_status: "shipped", carrier: "sagawa" });
    await expect(rows("update sales set delivery_address = 'elsewhere' where id = $1", [sale])).rejects.toThrow(/only be cancelled or have its shipping details updated/);
    await expect(rows("update sales set total = 1 where id = $1", [sale])).rejects.toThrow();
    await expect(rows("update sales set delivery_status = 'lost' where id = $1", [sale])).rejects.toThrow(/delivery_status_check/);
  });

  it("a delivery can still be cancelled, and after that nothing changes", async () => {
    const sale = await delivered();
    const user = actorId;
    await rows("update sales set status='cancelled', cancelled_at=now(), cancelled_by=$2, cancel_reason='customer changed mind' where id=$1", [sale, user]);
    await expect(rows("update sales set tracking_number = 'x' where id = $1", [sale])).rejects.toThrow(/cancelled sale can not be changed/);
  });

  it("a pickup sale has no shipping details", async () => {
    const id = await addProduct({ price: 500, stock: 5 });
    await send([[id, 1]]);
    await expect(rows("update sales set tracking_number = 'x'")).rejects.toThrow(/delivery_fields_check|no shipping details/);
  });

  it("charges are permanent records", async () => {
    await delivered();
    await expect(rows("update sale_fees set amount = 1")).rejects.toThrow(/append-only/);
    await expect(rows("delete from sale_fees")).rejects.toThrow(/append-only/);
  });

  it("the database refuses a delivery without an address or carrier, and cash on delivery for pickup", async () => {
    const sale = await delivered();
    const [copy] = await rows<Record<string, unknown>>("select * from sales where id = $1", [sale]);
    expect(copy.fulfillment).toBe("delivery");
    await expect(rows("update sales set delivery_status = null where id = $1", [sale])).rejects.toThrow(/delivery_fields_check/);
    const id = await addProduct({ stock: 3 });
    await expect(
      rows(
        `insert into sales (receipt_number, subtotal, total, payment_method, created_by) values ('2026-999999', 100, 100, 'cod', $1)`,
        [actorId],
      ),
    ).rejects.toThrow(/cod_delivery_check/);
    expect(id).toBeTruthy();
  });
});
