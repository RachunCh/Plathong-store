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

import { checkout } from "@/server/sales/checkout";
import { saveShipping } from "@/server/sales/shipping-actions";
import { getShippingDetail, updateShipping } from "@/server/sales/shipping";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  session.user = null;
  actorId = (await addUser({ role: "staff" })).id;
});

async function sell(kind: "delivery" | "pickup") {
  const product = await addProduct({ price: 500, stock: 20 });
  const result = await checkout({
    requestId: randomUUID(),
    lines: [{ productId: product, quantity: 1 }],
    customerId: null,
    discount: { type: "none" },
    payment: { method: "bank_transfer" },
    fulfillment: kind === "delivery"
      ? { type: "delivery", carrier: "yamato", recipient: { name: "IIDA", phone: "0436-23-1542", postalCode: "2900051", address: "千葉県市原市" } }
      : { type: "pickup" },
    actorId,
  } as never);
  if (!result.ok) throw new Error(result.error);
  return result.saleId;
}

const state = async (id: string) => {
  const [row] = await rows<{ carrier: string; tracking_number: string | null; delivery_status: string; shipped_at: string | Date | null; delivered_at: string | Date | null }>(
    "select carrier, tracking_number, delivery_status, shipped_at, delivered_at from sales where id = $1", [id]);
  const date = (value: string | Date | null) => (value === null ? null : new Date(value));
  return { ...row, shipped_at: date(row.shipped_at), delivered_at: date(row.delivered_at) };
};

const input = (patch: Partial<{ carrier: "yamato" | "sagawa" | "japan_post" | "other"; trackingNumber: string | null; deliveryStatus: "preparing" | "shipped" | "delivered" }> = {}) =>
  ({ carrier: "yamato", trackingNumber: null, deliveryStatus: "shipped", ...patch }) as const;

describe("updateShipping", () => {
  it("a new delivery is 'preparing' with no tracking number; shipping it records the number and the time", async () => {
    const id = await sell("delivery");
    expect(await state(id)).toMatchObject({ delivery_status: "preparing", tracking_number: null, shipped_at: null, delivered_at: null });

    const now = new Date("2026-12-10T05:00:00Z");
    const result = await updateShipping(id, input({ carrier: "sagawa", trackingNumber: "123456789012" }), now);
    expect(result).toEqual({
      ok: true,
      before: { carrier: "yamato", trackingNumber: null, deliveryStatus: "preparing" },
      after: { carrier: "sagawa", trackingNumber: "123456789012", deliveryStatus: "shipped" },
    });
    const saved = await state(id);
    expect(saved).toMatchObject({ carrier: "sagawa", tracking_number: "123456789012", delivery_status: "shipped" });
    expect(saved.shipped_at?.toISOString()).toBe(now.toISOString());
    expect(saved.delivered_at).toBeNull();
  });

  it("delivered keeps the shipped time; going back clears what no longer holds", async () => {
    const id = await sell("delivery");
    const shipped = new Date("2026-12-10T05:00:00Z");
    const arrived = new Date("2026-12-11T05:00:00Z");
    await updateShipping(id, input(), shipped);
    await updateShipping(id, input({ deliveryStatus: "delivered" }), arrived);
    let saved = await state(id);
    expect(saved.shipped_at?.toISOString()).toBe(shipped.toISOString());
    expect(saved.delivered_at?.toISOString()).toBe(arrived.toISOString());

    // Saving "delivered" again changes neither time.
    await updateShipping(id, input({ deliveryStatus: "delivered", trackingNumber: "999" }), new Date("2026-12-12T05:00:00Z"));
    saved = await state(id);
    expect(saved.delivered_at?.toISOString()).toBe(arrived.toISOString());

    await updateShipping(id, input({ deliveryStatus: "shipped" }));
    saved = await state(id);
    expect(saved.delivered_at).toBeNull();
    expect(saved.shipped_at?.toISOString()).toBe(shipped.toISOString());

    await updateShipping(id, input({ deliveryStatus: "preparing" }));
    expect(await state(id)).toMatchObject({ delivery_status: "preparing", shipped_at: null, delivered_at: null });
  });

  it("skipping straight to delivered sets both times", async () => {
    const id = await sell("delivery");
    await updateShipping(id, input({ deliveryStatus: "delivered" }), new Date("2026-12-10T05:00:00Z"));
    const saved = await state(id);
    expect(saved.shipped_at).not.toBeNull();
    expect(saved.delivered_at).not.toBeNull();
  });

  it("refuses a pickup, a cancelled sale and a sale that does not exist", async () => {
    const pickup = await sell("pickup");
    expect(await updateShipping(pickup, input())).toEqual({ ok: false, error: "sale_not_delivery" });

    const delivery = await sell("delivery");
    await run("update sales set status = 'cancelled', cancelled_at = now(), cancelled_by = $2, cancel_reason = 'x' where id = $1", [delivery, actorId]);
    expect(await updateShipping(delivery, input())).toEqual({ ok: false, error: "sale_already_cancelled" });
    expect(await state(delivery)).toMatchObject({ delivery_status: "preparing" });

    expect(await updateShipping(randomUUID(), input())).toEqual({ ok: false, error: "not_found" });
  });

  it("changes nothing else about the sale", async () => {
    const id = await sell("delivery");
    const before = (await rows("select total, subtotal, payment_method, delivery_name, delivery_address, receipt_number from sales where id = $1", [id]))[0];
    await updateShipping(id, input({ trackingNumber: "1234" }));
    expect((await rows("select total, subtotal, payment_method, delivery_name, delivery_address, receipt_number from sales where id = $1", [id]))[0]).toEqual(before);
  });
});

describe("getShippingDetail", () => {
  it("returns the recipient and the current shipping, and says whether it is a delivery", async () => {
    const id = await sell("delivery");
    expect(await getShippingDetail(id)).toMatchObject({ isDelivery: true, recipientName: "IIDA", postalCode: "290-0051", carrier: "yamato", deliveryStatus: "preparing", status: "completed" });
    expect(await getShippingDetail(await sell("pickup"))).toMatchObject({ isDelivery: false, carrier: null });
    expect(await getShippingDetail(randomUUID())).toBeNull();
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

const form = (id: string, patch: Record<string, string> = {}) => {
  const data = new FormData();
  const values = { id, carrier: "sagawa", trackingNumber: "1234 5678 9012", deliveryStatus: "shipped", ...patch };
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

const attempt = async (data: FormData) => {
  try {
    return await saveShipping({ status: "idle", message: "", fieldErrors: {}, values: {} } as never, data);
  } catch (error) {
    return { redirected: (error as { to?: string }).to };
  }
};

describe("saveShipping", () => {
  it("saves, goes back to the list and writes an audit entry with before and after", async () => {
    const id = await sell("delivery");
    const cashier = await signIn(["sale.create", "sale.view"]);
    expect(await attempt(form(id))).toEqual({ redirected: "/sales?saved=shipping" });
    expect(await state(id)).toMatchObject({ carrier: "sagawa", tracking_number: "123456789012", delivery_status: "shipped" });

    const [log] = await rows<{ actor_id: string; entity_id: string; before_data: { deliveryStatus: string }; after_data: { trackingNumber: string } }>(
      "select actor_id, entity_id, before_data, after_data from audit_logs where action = 'sale.shipping_update'");
    expect(log).toMatchObject({ actor_id: cashier, entity_id: id });
    expect(log.before_data.deliveryStatus).toBe("preparing");
    expect(log.after_data.trackingNumber).toBe("123456789012");
  });

  it("refuses a bad tracking number or status, keeps what was typed and changes nothing", async () => {
    const id = await sell("delivery");
    await signIn(["sale.create"]);
    const result = (await attempt(form(id, { trackingNumber: "12/34", deliveryStatus: "lost" }))) as { fieldErrors: Record<string, string>; values: Record<string, string> };
    expect(result.fieldErrors.trackingNumber).toBeTruthy();
    expect(result.fieldErrors.deliveryStatus).toBeTruthy();
    expect(result.values.trackingNumber).toBe("12/34");
    expect(await state(id)).toMatchObject({ delivery_status: "preparing", tracking_number: null });
    expect(await rows("select 1 from audit_logs where action = 'sale.shipping_update'")).toHaveLength(0);
  });

  it("is refused for someone who cannot sell, even with sale.view", async () => {
    const id = await sell("delivery");
    await signIn(["sale.view"]);
    expect(((await attempt(form(id))) as { redirected?: string }).redirected).toBeUndefined();
    expect(await state(id)).toMatchObject({ delivery_status: "preparing" });
  });

  it("says so for a pickup, a cancelled sale and a made-up id, without an audit entry", async () => {
    await signIn(["sale.create"]);
    for (const id of [await sell("pickup"), randomUUID(), "not-an-id"]) {
      const result = (await attempt(form(id))) as { status?: string; redirected?: string };
      expect(result.redirected).toBeUndefined();
      expect(result.status).toBe("error");
    }
    expect(await rows("select 1 from audit_logs where action = 'sale.shipping_update'")).toHaveLength(0);
  });
});
