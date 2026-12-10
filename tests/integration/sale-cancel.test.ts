import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { addProduct, addUser } from "../support/fixtures";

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
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw Object.assign(new Error("NEXT_REDIRECT"), { to });
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "test", "x-forwarded-for": "203.0.113.9" }) }));

import { cancelSaleAction } from "@/server/sales/cancel-actions";
import { cancelSale, getCancelDetail } from "@/server/sales/cancel";
import { checkout } from "@/server/sales/checkout";
import { getReceipt } from "@/server/sales/receipt";
import { updateShipping } from "@/server/sales/shipping";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  session.user = null;
  actorId = (await addUser({ role: "staff" })).id;
});

async function sell(lines: [string, number][], delivery = false) {
  const result = await checkout({
    requestId: randomUUID(),
    lines: lines.map(([productId, quantity]) => ({ productId, quantity })),
    customerId: null,
    discount: { type: "none" },
    payment: { method: "bank_transfer" },
    fulfillment: delivery
      ? { type: "delivery", carrier: "yamato", recipient: { name: "IIDA", phone: "0436-23-1542", postalCode: "2900051", address: "千葉県市原市" } }
      : { type: "pickup" },
    actorId,
  } as never);
  if (!result.ok) throw new Error(result.error);
  return result;
}

const stockOf = async (id: string) => (await rows<{ s: number }>("select stock_quantity::float s from products where id = $1", [id]))[0].s;
const movements = () =>
  rows<{ reason: string; quantity_change: number; quantity_after: number; note: string; created_by: string }>(
    "select reason, quantity_change::float quantity_change, quantity_after::float quantity_after, note, created_by from stock_movements where reason = 'return' order by quantity_change desc",
  );

describe("cancelSale", () => {
  it("marks the sale cancelled with who, when and why, and puts every line back in stock as a 'return'", async () => {
    const a = await addProduct({ sku: "A", stock: 10, price: 100 });
    const b = await addProduct({ sku: "B", stock: 5, price: 200 });
    const sold = await sell([[a, 3], [b, 1]]);
    expect(await stockOf(a)).toBe(7);

    const canceller = (await addUser({ role: "staff" })).id;
    const now = new Date("2026-12-12T03:00:00Z");
    const result = await cancelSale({ id: sold.saleId, reason: "Customer changed their mind", actorId: canceller, now });
    expect(result).toMatchObject({ ok: true, receiptNumber: sold.receiptNumber, total: 500 });
    expect(await stockOf(a)).toBe(10);
    expect(await stockOf(b)).toBe(5);

    const [sale] = await rows<{ status: string; cancelled_by: string; cancel_reason: string; cancelled_at: string }>(
      "select status, cancelled_by, cancel_reason, cancelled_at from sales");
    expect(sale).toMatchObject({ status: "cancelled", cancelled_by: canceller, cancel_reason: "Customer changed their mind" });
    expect(new Date(sale.cancelled_at).toISOString()).toBe(now.toISOString());
    expect(await movements()).toEqual([
      { reason: "return", quantity_change: 3, quantity_after: 10, note: `Cancelled ${sold.receiptNumber}`, created_by: canceller },
      { reason: "return", quantity_change: 1, quantity_after: 5, note: `Cancelled ${sold.receiptNumber}`, created_by: canceller },
    ]);
  });

  it("adds to the stock as it is now, so stock received in between is not lost", async () => {
    const a = await addProduct({ stock: 10 });
    const sold = await sell([[a, 4]]);
    await run("update products set stock_quantity = stock_quantity + 20 where id = $1", [a]); // a delivery arrived
    await cancelSale({ id: sold.saleId, reason: "x", actorId });
    expect(await stockOf(a)).toBe(30); // 10 - 4 + 20 + 4
  });

  it("puts a weighed product's decimals back exactly", async () => {
    const veg = await addProduct({ price: 200, stock: 10, soldByWeight: true });
    const sold = await sell([[veg, 0.435]]);
    expect(await stockOf(veg)).toBeCloseTo(9.565, 3);
    await cancelSale({ id: sold.saleId, reason: "x", actorId });
    expect(await stockOf(veg)).toBe(10);
  });

  it("works for a product that was switched off since the sale", async () => {
    const a = await addProduct({ stock: 3 });
    const sold = await sell([[a, 2]]);
    await run("update products set is_active = false where id = $1", [a]);
    expect(await cancelSale({ id: sold.saleId, reason: "x", actorId })).toMatchObject({ ok: true });
    expect(await stockOf(a)).toBe(3);
  });

  it("can't be done twice: the stock is returned once, and two people cancelling at the same moment return it once", async () => {
    const a = await addProduct({ stock: 10 });
    const sold = await sell([[a, 4]]);
    const results = await Promise.all([
      cancelSale({ id: sold.saleId, reason: "first", actorId }),
      cancelSale({ id: sold.saleId, reason: "second", actorId }),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, error: "sale_already_cancelled" });
    expect(await stockOf(a)).toBe(10);
    expect(await movements()).toHaveLength(1);
    expect(await cancelSale({ id: sold.saleId, reason: "again", actorId })).toEqual({ ok: false, error: "sale_already_cancelled" });
    expect(await stockOf(a)).toBe(10);
  });

  it("refuses a sale that does not exist", async () => {
    expect(await cancelSale({ id: randomUUID(), reason: "x", actorId })).toEqual({ ok: false, error: "not_found" });
  });

  it("a delivery can be cancelled while it is being prepared, but not once it has shipped or arrived (set it back first)", async () => {
    const a = await addProduct({ stock: 10 });
    const sold = await sell([[a, 2]], true);
    await updateShipping(sold.saleId, { carrier: "yamato", trackingNumber: null, deliveryStatus: "shipped" });
    expect(await cancelSale({ id: sold.saleId, reason: "x", actorId })).toEqual({ ok: false, error: "sale_already_shipped" });
    await updateShipping(sold.saleId, { carrier: "yamato", trackingNumber: null, deliveryStatus: "delivered" });
    expect(await cancelSale({ id: sold.saleId, reason: "x", actorId })).toEqual({ ok: false, error: "sale_already_shipped" });
    expect(await stockOf(a)).toBe(8);
    expect(await movements()).toEqual([]);

    await updateShipping(sold.saleId, { carrier: "yamato", trackingNumber: null, deliveryStatus: "preparing" }); // the parcel came back
    expect(await cancelSale({ id: sold.saleId, reason: "Returned to the shop", actorId })).toMatchObject({ ok: true });
    expect(await stockOf(a)).toBe(10);
  });

  it("a cancelled delivery can't be shipped any more, and the sale is never deleted", async () => {
    const a = await addProduct({ stock: 10 });
    const sold = await sell([[a, 1]], true);
    await cancelSale({ id: sold.saleId, reason: "x", actorId });
    expect(await updateShipping(sold.saleId, { carrier: "yamato", trackingNumber: null, deliveryStatus: "shipped" })).toEqual({ ok: false, error: "sale_already_cancelled" });
    await expect(run("delete from sales")).rejects.toThrow();
    expect(await rows("select 1 from sale_items")).toHaveLength(1); // the lines stay as they were
  });

  it("nothing changes when the stock can't be put back (a product no longer sold by weight)", async () => {
    const veg = await addProduct({ price: 200, stock: 10, soldByWeight: true });
    const other = await addProduct({ stock: 5 });
    const sold = await sell([[other, 1], [veg, 0.5]]);
    await run("update products set stock_quantity = 9, sold_by_weight = false where id = $1", [veg]); // whole now, so allowed
    expect(await cancelSale({ id: sold.saleId, reason: "x", actorId })).toEqual({ ok: false, error: "cancel_stock_conflict" });
    expect(await stockOf(other)).toBe(4);
    expect(await stockOf(veg)).toBe(9);
    expect((await rows<{ status: string }>("select status from sales"))[0].status).toBe("completed");
    expect(await movements()).toEqual([]);
  });

  it("the cancel screen data lists what goes back, and a receipt tells who cancelled and why", async () => {
    const veg = await addProduct({ sku: "VEG", price: 200, stock: 10, soldByWeight: true });
    const bag = await addProduct({ sku: "BAG", price: 110, stock: 10 });
    const sold = await sell([[veg, 0.435], [bag, 2]]);
    expect(await getCancelDetail(sold.saleId)).toMatchObject({
      receiptNumber: sold.receiptNumber, status: "completed", isDelivery: false,
      items: [expect.objectContaining({ sku: "VEG", quantity: 0.435, soldByWeight: true }), expect.objectContaining({ sku: "BAG", quantity: 2, soldByWeight: false })],
    });
    expect((await getReceipt(sold.saleId))?.cancellation).toBeNull();
    await cancelSale({ id: sold.saleId, reason: "Wrong order", actorId });
    expect((await getReceipt(sold.saleId))?.cancellation).toMatchObject({ reason: "Wrong order", byName: expect.any(String) });
    expect((await getReceipt(sold.saleId))?.status).toBe("cancelled");
    expect(await getCancelDetail(randomUUID())).toBeNull();
  });
});

async function signIn(permissions: string[]) {
  const { id } = await addUser({ role: "staff" });
  session.user = {
    id, displayName: "Cashier", preferredLanguage: "th",
    role: { code: "staff", nameTh: "พนักงาน", nameJa: "スタッフ" }, permissions: new Set(permissions),
  };
  return id;
}

const form = (id: string, reason: string) => {
  const data = new FormData();
  data.set("id", id);
  data.set("reason", reason);
  return data;
};
const attempt = async (data: FormData) => {
  try {
    return await cancelSaleAction({ status: "idle", message: "", fieldErrors: {}, values: {} } as never, data);
  } catch (error) {
    return { redirected: (error as { to?: string }).to };
  }
};

describe("cancelSaleAction", () => {
  it("cancels, goes back to the list and writes the audit log with the reason and what went back in stock", async () => {
    const a = await addProduct({ sku: "A", stock: 10 });
    const veg = await addProduct({ sku: "VEG", stock: 10, soldByWeight: true });
    const sold = await sell([[a, 3], [veg, 0.435]]);
    const cashier = await signIn(["sale.cancel"]);
    expect(await attempt(form(sold.saleId, "Customer changed their mind"))).toEqual({ redirected: "/sales?saved=cancelled" });
    expect(await stockOf(a)).toBe(10);

    const [log] = await rows<{ actor_id: string; entity_id: string; before_data: { status: string }; after_data: Record<string, unknown> }>(
      "select actor_id, entity_id, before_data, after_data from audit_logs where action = 'sale.cancel'");
    expect(log).toMatchObject({ actor_id: cashier, entity_id: sold.saleId, before_data: { status: "completed" } });
    expect(log.after_data).toMatchObject({ status: "cancelled", receiptNumber: sold.receiptNumber, reason: "Customer changed their mind" });
    expect(String(log.after_data.returns).split(",").sort()).toEqual(["A:3", "VEG:0.435"]);
  });

  it("needs a reason: an empty or blank one is refused, keeps what was typed, and changes nothing", async () => {
    const a = await addProduct({ stock: 10 });
    const sold = await sell([[a, 3]]);
    await signIn(["sale.cancel"]);
    for (const reason of ["", "   "]) {
      const result = (await attempt(form(sold.saleId, reason))) as { fieldErrors: Record<string, string>; values: Record<string, string> };
      expect(result.fieldErrors.reason).toBeTruthy();
    }
    expect(await stockOf(a)).toBe(7);
    expect((await rows<{ status: string }>("select status from sales"))[0].status).toBe("completed");
    expect(await rows("select 1 from audit_logs where action = 'sale.cancel'")).toHaveLength(0);
  });

  it("is refused for anyone without sale.cancel, even a cashier who can sell", async () => {
    const a = await addProduct({ stock: 10 });
    const sold = await sell([[a, 3]]);
    await signIn(["sale.create", "sale.view"]);
    expect(((await attempt(form(sold.saleId, "x"))) as { redirected?: string }).redirected).toBeUndefined();
    expect(await stockOf(a)).toBe(7);
    expect((await rows<{ status: string }>("select status from sales"))[0].status).toBe("completed");
  });

  it("says so for an already cancelled sale, a shipped parcel and a made-up id, writing nothing", async () => {
    const a = await addProduct({ stock: 10 });
    const sold = await sell([[a, 1]]);
    const shipped = await sell([[a, 1]], true);
    await updateShipping(shipped.saleId, { carrier: "yamato", trackingNumber: null, deliveryStatus: "shipped" });
    await signIn(["sale.cancel"]);
    await cancelSale({ id: sold.saleId, reason: "first", actorId });
    for (const id of [sold.saleId, shipped.saleId, randomUUID(), "not-an-id"]) {
      const result = (await attempt(form(id, "x"))) as { status?: string; redirected?: string };
      expect(result.redirected).toBeUndefined();
      expect(result.status).toBe("error");
    }
    expect(await rows("select 1 from audit_logs where action = 'sale.cancel'")).toHaveLength(0);
    expect(await stockOf(a)).toBe(9); // 10 - 1 - 1 + 1: the shipped one was not returned
  });
});
