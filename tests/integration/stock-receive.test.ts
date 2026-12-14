import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase, rows } from "../support/db-helpers";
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
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "test", "x-forwarded-for": "203.0.113.9" }) }));

import { MAX_RECEIVE_LINES, receiveStock } from "@/server/stock/receive";
import { saveStockReceipt } from "@/server/stock/receive-actions";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  session.user = null;
  actorId = (await addUser({ role: "staff" })).id;
});

const stockOf = async (id: string) => (await rows<{ s: number }>("select stock_quantity::float s from products where id = $1", [id]))[0].s;
const movements = () => rows("select quantity_change::float q, quantity_after::float a, reason, note from stock_movements order by quantity_after, quantity_change");

describe("receiveStock", () => {
  it("adds each quantity to the current stock and writes one stock-in movement per product", async () => {
    const a = await addProduct({ sku: "A", stock: 10 });
    const b = await addProduct({ sku: "B", stock: 0 });
    const result = await receiveStock({ lines: [{ productId: a, quantity: 5 }, { productId: b, quantity: 24 }], note: "Delivery", actorId });
    expect(result).toEqual({ ok: true, lines: [
      { productId: a, sku: "A", before: 10, after: 15, change: 5 },
      { productId: b, sku: "B", before: 0, after: 24, change: 24 },
    ] });
    expect(await stockOf(a)).toBe(15);
    expect(await stockOf(b)).toBe(24);
    expect(await movements()).toEqual([
      { q: 5, a: 15, reason: "stock_in", note: "Delivery" },
      { q: 24, a: 24, reason: "stock_in", note: "Delivery" },
    ]);
  });

  it("a product sold by weight takes decimals (3 at most); any other product only whole numbers", async () => {
    const veg = await addProduct({ sku: "VEG", stock: 1.5, soldByWeight: true });
    const box = await addProduct({ sku: "BOX", stock: 3 });
    expect(await receiveStock({ lines: [{ productId: veg, quantity: 2.25 }], note: null, actorId })).toMatchObject({ ok: true });
    expect(await stockOf(veg)).toBe(3.75);
    expect(await receiveStock({ lines: [{ productId: box, quantity: 1.5 }], note: null, actorId })).toEqual({ ok: false, error: "whole_quantity_only", productId: box });
    expect(await receiveStock({ lines: [{ productId: veg, quantity: 0.0001 }], note: null, actorId })).toMatchObject({ ok: false, error: "invalid_quantity" });
  });

  it("is all or nothing: one bad line saves nothing for the others", async () => {
    const a = await addProduct({ stock: 10 });
    const b = await addProduct({ stock: 3 });
    for (const bad of [{ productId: randomUUID(), quantity: 1 }, { productId: b, quantity: 0 }, { productId: b, quantity: -4 }, { productId: b, quantity: 1.5 }]) {
      expect((await receiveStock({ lines: [{ productId: a, quantity: 7 }, bad], note: null, actorId })).ok).toBe(false);
    }
    expect(await stockOf(a)).toBe(10);
    expect(await movements()).toEqual([]);
  });

  it("refuses the same product twice, an empty list, more than 500 products, and more stock than a product can hold", async () => {
    const a = await addProduct({ stock: 99_999_990 });
    expect(await receiveStock({ lines: [{ productId: a, quantity: 1 }, { productId: a, quantity: 2 }], note: null, actorId })).toEqual({ ok: false, error: "duplicate_product", productId: a });
    expect(await receiveStock({ lines: [], note: null, actorId })).toEqual({ ok: false, error: "empty" });
    expect(await receiveStock({ lines: Array.from({ length: MAX_RECEIVE_LINES + 1 }, () => ({ productId: randomUUID(), quantity: 1 })), note: null, actorId })).toEqual({ ok: false, error: "too_many_lines" });
    expect(await receiveStock({ lines: [{ productId: a, quantity: 20 }], note: null, actorId })).toEqual({ ok: false, error: "stock_too_large", productId: a });
    expect(await stockOf(a)).toBe(99_999_990);
  });

  it("takes exactly 500 products at once", async () => {
    const ids: string[] = [];
    for (let i = 0; i < MAX_RECEIVE_LINES; i++) ids.push(await addProduct({ sku: `P${i}`, stock: 0 }));
    const result = await receiveStock({ lines: ids.map((productId) => ({ productId, quantity: 2 })), note: null, actorId });
    expect(result.ok && result.lines.length).toBe(MAX_RECEIVE_LINES);
    expect((await rows<{ n: number }>("select count(*)::int n from stock_movements"))[0].n).toBe(MAX_RECEIVE_LINES);
  }, 60_000);
});

describe("saveStockReceipt (the action)", () => {
  const signIn = async (permissions: string[]) => {
    const { id } = await addUser({ role: "staff" });
    session.user = { id, displayName: "Admin", preferredLanguage: "th", role: { code: "admin", nameTh: "ผู้ดูแล", nameJa: "管理者" }, permissions: new Set(permissions) };
    return id;
  };

  it("needs the inventory.adjust permission", async () => {
    const a = await addProduct({ stock: 1 });
    await signIn(["product.view"]);
    expect(await saveStockReceipt({ lines: [{ productId: a, quantity: "5" }], note: "" })).toMatchObject({ status: "error" });
    expect(await stockOf(a)).toBe(1);
  });

  it("saves, reads typed text strictly, and writes one audit entry for the whole receipt", async () => {
    const a = await addProduct({ sku: "A", stock: 10 });
    const b = await addProduct({ sku: "B", stock: 0, soldByWeight: true });
    const admin = await signIn(["inventory.adjust"]);
    const result = await saveStockReceipt({ lines: [{ productId: a, quantity: " 5 " }, { productId: b, quantity: "2.5" }], note: " from supplier " });
    expect(result).toMatchObject({ status: "ok", lines: [{ sku: "A", after: 15 }, { sku: "B", after: 2.5 }] });
    const [log] = await rows<{ actor_id: string; after_data: { products: number; note: string; items: string } }>("select actor_id, after_data from audit_logs where action = 'inventory.receive'");
    expect(log.actor_id).toBe(admin);
    expect(log.after_data).toEqual({ products: 2, note: "from supplier", items: "A:+5->15,B:+2.5->2.5" });
    expect((await movements())[0]).toMatchObject({ note: "from supplier" });

    for (const bad of ["1e3", "-1", "abc", "1,5", ""]) {
      expect((await saveStockReceipt({ lines: [{ productId: a, quantity: bad }], note: "" })).status, bad).toBe("error");
    }
    expect(await stockOf(a)).toBe(15);
  });
});
