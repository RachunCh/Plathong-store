import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase, rows } from "../support/db-helpers";
import { addProduct, addUser } from "../support/fixtures";

// The signed-in person is a stand-in the test controls; the checkout, database and audit
// log are the real ones.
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

import { checkoutSale } from "@/server/sales/actions";
import { getReceipt } from "@/server/sales/receipt";

async function signIn(permissions: string[], lang: "th" | "ja" = "th") {
  const { id } = await addUser({ role: "staff" });
  session.user = {
    id, displayName: "Cashier", preferredLanguage: lang,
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

describe("checkoutSale", () => {
  it("makes the sale and records it in the audit log with who, what and how much", async () => {
    const cashier = await signIn(["sale.create"]);
    const id = await addProduct({ price: 250, stock: 4 });
    const result = await checkoutSale(request([{ productId: id, quantity: 2 }], { payment: { method: "cash", cashReceived: 1000 } }));
    expect(result).toMatchObject({ status: "ok", total: 500, changeGiven: 500, receiptNumber: expect.stringMatching(/^\d{4}-000001$/) });
    expect(await stockOf(id)).toBe(2);

    const [log] = await rows<{ action: string; actor_id: string; entity_type: string; entity_id: string; after_data: Record<string, unknown>; ip: string }>(
      "select action, actor_id, entity_type, entity_id, after_data, host(ip_address) ip from audit_logs where action = 'sale.create'",
    );
    expect(log).toMatchObject({ action: "sale.create", actor_id: cashier, entity_type: "sale", ip: "203.0.113.9" });
    expect(log.after_data).toMatchObject({ total: 500, paymentMethod: "cash", lines: 1, discountAmount: 0 });
    expect(log.entity_id).toBe(result.status === "ok" ? result.saleId : "");
  });

  it("a discount and why it was given are written to the audit log, and the receipt keeps them per tax rate", async () => {
    await signIn(["sale.create"]);
    const food = await addProduct({ price: 1000, stock: 4, taxPercentage: 8 });
    const tool = await addProduct({ price: 500, stock: 4, taxPercentage: 10 });
    const result = await checkoutSale(request([{ productId: food, quantity: 1 }, { productId: tool, quantity: 1 }], {
      discount: { type: "rates", rates: [{ rate: 8, type: "percent", value: 10 }, { rate: 10, type: "amount", value: 50 }] }, discountNote: " damaged packaging ",
    }));
    expect(result).toMatchObject({ status: "ok", subtotal: 1500, discountAmount: 150, total: 1350 });
    const [log] = await rows<{ after_data: Record<string, unknown> }>("select after_data from audit_logs where action = 'sale.create'");
    expect(log.after_data).toMatchObject({ discountAmount: 150, discountNote: "damaged packaging" });
    const receipt = await getReceipt((result as { saleId: string }).saleId);
    expect(receipt?.discounts).toEqual([
      { ratePercentage: "10.00", type: "amount", value: 50, amount: 50 },
      { ratePercentage: "8.00", type: "percent", value: 10, amount: 100 },
    ]);
    expect(receipt?.discountNote).toBe("damaged packaging");
  });

  it("the weights a cashier entered for products sold by weight are written to the audit log", async () => {
    await signIn(["sale.create"]);
    const veg = await addProduct({ sku: "VEG", price: 200, stock: 10, soldByWeight: true });
    const bag = await addProduct({ sku: "BAG", price: 110, stock: 10 });
    await checkoutSale(request([{ productId: veg, quantity: 0.955 }, { productId: bag, quantity: 2 }]));
    const [log] = await rows<{ after_data: { weights: string | null } }>("select after_data from audit_logs where action = 'sale.create'");
    expect(log.after_data.weights).toBe("VEG:0.955");
    await checkoutSale(request([{ productId: bag, quantity: 1 }]));
    const logs = await rows<{ after_data: { weights: string | null } }>("select after_data from audit_logs where action = 'sale.create' order by created_at desc");
    expect(logs[0].after_data.weights).toBeNull();
  });

  it("people without the sale permission can't sell, and nothing changes", async () => {
    await signIn(["product.view"]);
    const id = await addProduct({ stock: 4 });
    const result = await checkoutSale(request([{ productId: id, quantity: 1 }]));
    expect(result).toMatchObject({ status: "error", message: expect.stringContaining("You don't have permission") });
    expect(await stockOf(id)).toBe(4);
    expect(await rows("select 1 from sales")).toEqual([]);
  });

  it("a price or total sent by the browser is ignored: the product's own price is charged", async () => {
    await signIn(["sale.create"]);
    const id = await addProduct({ price: 500, stock: 4 });
    const forged = request([{ productId: id, quantity: 1, price: 1, unitPrice: 1, lineTotal: 1 }], { total: 1, subtotal: 1 });
    expect(await checkoutSale(forged)).toMatchObject({ status: "ok", total: 500 });
    expect((await rows("select unit_price, total from sale_items, sales"))[0]).toEqual({ unit_price: 500, total: 500 });
  });

  it("refuses data that is not a proper request", async () => {
    await signIn(["sale.create"]);
    const id = await addProduct({ stock: 4 });
    const bad: unknown[] = [
      null, "text", {}, request([]),
      request([{ productId: "not-a-uuid", quantity: 1 }]),
      request([{ productId: id, quantity: "1" }]),
      request([{ productId: id, quantity: 0 }]),
      request([{ productId: id, quantity: -2 }]),
      request([{ productId: id, quantity: 100000 }]),
      request([{ productId: id, quantity: 1 }], { requestId: "x" }),
      request([{ productId: id, quantity: 1 }], { discount: { type: "rates", rates: [{ rate: 8, type: "percent", value: 0 }] } }),
      request([{ productId: id, quantity: 1 }], { discount: { type: "rates", rates: [{ rate: 8, type: "amount", value: 1.5 }] } }),
      request([{ productId: id, quantity: 1 }], { discount: { type: "rates", rates: [{ rate: 8, type: "mystery", value: 5 }] } }),
      request([{ productId: id, quantity: 1 }], { discount: { type: "percent", value: 5 } }),
      request([{ productId: id, quantity: 1 }], { payment: { method: "card" } }),
      request([{ productId: id, quantity: 1 }], { payment: { method: "cash", cashReceived: -5 } }),
      request([{ productId: id, quantity: 1 }], { payment: { method: "cash" } }),
      request([{ productId: id, quantity: 1 }], { customerId: "nope" }),
    ];
    for (const body of bad) {
      expect(await checkoutSale(body), JSON.stringify(body)?.slice(0, 80)).toMatchObject({ status: "error", message: expect.stringContaining("The sale data is not valid") });
    }
    expect(await stockOf(id)).toBe(4);
    expect(await rows("select 1 from sales")).toEqual([]);
  });

  it("explains a refusal in the user's language, English second, and says what is left in stock", async () => {
    await signIn(["sale.create"], "ja");
    const id = await addProduct({ sku: "LOW-1", stock: 2 });
    const result = await checkoutSale(request([{ productId: id, quantity: 5 }]));
    expect(result).toEqual({
      status: "error",
      message: "在庫が足りないため、販売を保存しませんでした（残数は下記） (Not enough stock, so the sale was not saved (what is left is shown below))",
      shortages: [{ productId: id, sku: "LOW-1", requested: 5, available: 2 }],
      productId: undefined,
    });
    expect(await rows("select 1 from audit_logs where action = 'sale.create'")).toEqual([]);
  });

  it("every kind of refusal has a message, and a refused sale is not in the audit log", async () => {
    await signIn(["sale.create"]);
    const off = await addProduct({ stock: 2, active: false });
    const piece = await addProduct({ stock: 2 });
    const cases: [unknown, string][] = [
      [request([{ productId: randomUUID(), quantity: 1 }]), "no longer exists"],
      [request([{ productId: off, quantity: 1 }]), "no longer for sale"],
      [request([{ productId: piece, quantity: 1.5 }]), "isn't sold by weight"],
      [request([{ productId: piece, quantity: 1 }], { customerId: randomUUID() }), "customer was not found"],
      [request([{ productId: piece, quantity: 1 }], { discount: { type: "rates", rates: [{ rate: 8, type: "amount", value: 99999 }] }, discountNote: "x" }), "more than the products of its tax rate"],
      [request([{ productId: piece, quantity: 1 }], { discount: { type: "rates", rates: [{ rate: 8, type: "amount", value: 10 }] } }), "needs a reason"],
      [request([{ productId: piece, quantity: 1 }], { payment: { method: "cash", cashReceived: 1 } }), "less than the total"],
    ];
    for (const [body, words] of cases) {
      expect(await checkoutSale(body), words).toMatchObject({ status: "error", message: expect.stringContaining(words) });
    }
    expect(await rows("select 1 from audit_logs where action = 'sale.create'")).toEqual([]);
  });

  it("a delivery order is saved with its charges, and the audit log keeps who and how much, not the address", async () => {
    await signIn(["sale.create"]);
    const id = await addProduct({ price: 500, stock: 4 });
    const result = await checkoutSale(
      request([{ productId: id, quantity: 1 }], {
        fulfillment: { type: "delivery", carrier: "yamato", recipient: { name: "Hanako", phone: "090-1234-5678", postalCode: "100-0001", address: "東京都千代田区千代田1-1 SECRET-ADDRESS" } },
        fees: [{ code: "shipping", amount: 990 }, { code: "cod", amount: 330 }],
        payment: { method: "cod" },
      }),
    );
    expect(result).toMatchObject({ status: "ok", total: 1820, changeGiven: null });
    const [log] = await rows<{ after_data: Record<string, unknown> }>("select after_data from audit_logs where action = 'sale.create'");
    expect(log.after_data).toMatchObject({ fulfillment: "delivery", carrier: "yamato", fees: "shipping,cod", paymentMethod: "cod" });
    const raw = JSON.stringify(log.after_data);
    for (const secret of ["Hanako", "090", "100-0001", "SECRET-ADDRESS"]) expect(raw).not.toContain(secret);
  });

  it("explains delivery refusals in words", async () => {
    await signIn(["sale.create"]);
    const id = await addProduct({ stock: 4 });
    const line = [{ productId: id, quantity: 1 }];
    const noAddress = { type: "delivery", carrier: "yamato", recipient: { name: "A", phone: "0901234567", postalCode: "100-0001", address: "" } };
    expect(await checkoutSale(request(line, { fulfillment: noAddress }))).toMatchObject({ status: "error", message: expect.stringContaining("Fill in the delivery details") });
    expect(await checkoutSale(request(line, { fees: [{ code: "shipping", amount: 500 }] }))).toMatchObject({ status: "error", message: expect.stringContaining("Invalid delivery charges") });
    expect(await checkoutSale(request(line, { payment: { method: "cod" } }))).toMatchObject({ status: "error", message: expect.stringContaining("only for deliveries") });
    expect(await rows("select 1 from sales")).toEqual([]);
  });

  it("paying twice with the same request makes one sale and one audit entry", async () => {
    await signIn(["sale.create"]);
    const id = await addProduct({ price: 100, stock: 5 });
    const body = request([{ productId: id, quantity: 2 }]);
    const first = await checkoutSale(body);
    const second = await checkoutSale(body);
    expect(second).toEqual(first);
    expect(await stockOf(id)).toBe(3);
    expect(await rows("select 1 from sales")).toHaveLength(1);
    expect(await rows("select 1 from audit_logs where action = 'sale.create'")).toHaveLength(1);
  });
});
