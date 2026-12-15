import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { addProduct, addSet, addUser } from "../support/fixtures";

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
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
}));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "user-agent": "test", "x-forwarded-for": "203.0.113.9" }) }));

import { saveProductSet } from "@/server/sets/actions";
import { getSet, listSets, saveSet, suggestSets } from "@/server/sets/service";

beforeEach(async () => {
  await resetDatabase();
  session.user = null;
});

const input = (items: { productId: string; quantity?: number; price: number }[], overrides: Record<string, unknown> = {}) => ({
  nameTh: "ชุดซุป", nameJa: "スープセット", isActive: true, items: items.map((item) => ({ quantity: 1, ...item })), ...overrides,
});

describe("saving a set", () => {
  it("creates a set with its products, quantities and prices, in the order given", async () => {
    const noodles = await addProduct({ sku: "NOOD", price: 300, stock: 5 });
    const eggs = await addProduct({ sku: "EGG", price: 100, stock: 5 });
    const result = await saveSet(null, input([{ productId: noodles, price: 250 }, { productId: eggs, quantity: 2, price: 80 }]));
    expect(result).toMatchObject({ ok: true, before: null, after: { nameJa: "スープセット", isActive: true, items: "NOOD:1@250,EGG:2@80" } });
    if (!result.ok) return;
    const set = await getSet(result.after.id);
    expect(set?.items.map((item) => [item.sku, item.quantity, item.price, item.standardPrice])).toEqual([["NOOD", 1, 250, 300], ["EGG", 2, 80, 100]]);
    expect(await listSets()).toEqual([expect.objectContaining({ nameJa: "スープセット", itemCount: 2, setTotal: 410, regularTotal: 500 })]);
  });

  it("replaces everything when a set is changed, and can switch it off", async () => {
    const noodles = await addProduct({ sku: "NOOD", price: 300 });
    const eggs = await addProduct({ sku: "EGG", price: 100 });
    const created = await saveSet(null, input([{ productId: noodles, price: 250 }]));
    if (!created.ok) throw new Error("create failed");
    const updated = await saveSet(created.after.id, input([{ productId: eggs, quantity: 3, price: 70 }], { nameJa: "卵セット", isActive: false }));
    expect(updated).toMatchObject({ ok: true, before: { items: "NOOD:1@250" }, after: { nameJa: "卵セット", isActive: false, items: "EGG:3@70" } });
    expect(await rows("select count(*)::int n from product_set_items")).toEqual([{ n: 1 }]);
  });

  it("keeps set names apart (ignoring case), refuses products that can't be in a set, and an unknown set", async () => {
    const noodles = await addProduct({ sku: "NOOD" });
    const weighed = await addProduct({ sku: "MEAT", soldByWeight: true });
    const off = await addProduct({ sku: "OLD", active: false });
    expect(await saveSet(null, input([{ productId: noodles, price: 100 }], { nameTh: "Soup", nameJa: "スープ" }))).toMatchObject({ ok: true });
    expect(await saveSet(null, input([{ productId: noodles, price: 100 }], { nameTh: "SOUP", nameJa: "別" }))).toMatchObject({ ok: false, error: "duplicate_name" });
    expect(await saveSet(null, input([{ productId: weighed, price: 100 }], { nameTh: "A", nameJa: "A" }))).toMatchObject({ ok: false, error: "set_product_invalid", productId: weighed });
    expect(await saveSet(null, input([{ productId: off, price: 100 }], { nameTh: "B", nameJa: "B" }))).toMatchObject({ ok: false, error: "set_product_invalid" });
    expect(await saveSet(null, input([{ productId: randomUUID(), price: 100 }], { nameTh: "C", nameJa: "C" }))).toMatchObject({ ok: false, error: "set_product_invalid" });
    expect(await saveSet(randomUUID(), input([{ productId: noodles, price: 100 }], { nameTh: "D", nameJa: "D" }))).toMatchObject({ ok: false, error: "not_found" });
    expect(await rows("select 1 from product_sets")).toHaveLength(1);
  });

  it("the database refuses a price or quantity out of range", async () => {
    const noodles = await addProduct();
    const setId = await addSet({ nameTh: "X", items: [{ productId: noodles, price: 100 }] });
    await expect(run("update product_set_items set price = 0 where set_id = $1", [setId])).rejects.toThrow();
    await expect(run("update product_set_items set quantity = 100 where set_id = $1", [setId])).rejects.toThrow();
    await expect(run("update product_set_items set quantity = 0 where set_id = $1", [setId])).rejects.toThrow();
  });
});

describe("finding a set at the register", () => {
  it("matches the set's name (either language, ignoring case, spaces and full-width), only switched-on sets", async () => {
    const noodles = await addProduct({ sku: "NOOD", stock: 10 });
    const eggs = await addProduct({ sku: "EGG", stock: 7 });
    await addSet({ nameTh: "ชุดซุป", nameJa: "スープ セット", items: [{ productId: noodles, price: 250 }, { productId: eggs, quantity: 2, price: 80 }] });
    await addSet({ nameTh: "ชุดปิด", nameJa: "終了セット", active: false, items: [{ productId: noodles, price: 100 }] });
    for (const query of ["スープ", "ｽｰﾌﾟｾｯﾄ", "ชุดซุ", "スープセット"]) {
      expect(await suggestSets(query), query).toEqual([
        expect.objectContaining({ kind: "set", nameJa: "スープ セット", price: 410, available: 3, items: [expect.objectContaining({ sku: "NOOD", quantity: 1, price: 250 }), expect.objectContaining({ sku: "EGG", quantity: 2, price: 80 })] }),
      ]);
    }
    expect(await suggestSets("終了")).toEqual([]);
    expect(await suggestSets("   ")).toEqual([]);
  });

  it("lists every switched-on set when the word set is typed (set, เซ็ต, เซ็ท, セット), also by its first letters", async () => {
    const noodles = await addProduct({ sku: "NOOD", stock: 10 });
    await addSet({ nameTh: "ชุดซุป", nameJa: "スープ", items: [{ productId: noodles, price: 250 }] });
    await addSet({ nameTh: "ชุดข้าว", nameJa: "ご飯", items: [{ productId: noodles, price: 100 }] });
    await addSet({ nameTh: "ชุดปิด", nameJa: "終了", active: false, items: [{ productId: noodles, price: 100 }] });
    for (const query of ["set", "SET", "Set ", "เซ็ต", "เซ็ท", "เซต", "セット", "ｾｯﾄ", "เซ็"]) {
      expect((await suggestSets(query)).map((set) => set.nameJa).sort(), query).toEqual(["スープ", "ご飯"].sort());
    }
    // Ordinary words still match by name only.
    expect(await suggestSets("se")).toEqual([]);
    expect(await suggestSets("setx")).toEqual([]);
  });

  it("has none available when the stock or a product is short", async () => {
    const noodles = await addProduct({ sku: "NOOD", stock: 0 });
    const eggs = await addProduct({ sku: "EGG", stock: 7 });
    await addSet({ nameTh: "ชุดซุป", nameJa: "スープ", items: [{ productId: noodles, price: 250 }, { productId: eggs, price: 80 }] });
    expect((await suggestSets("スープ"))[0].available).toBe(0);
    await run("update products set stock_quantity = 5, is_active = false where id = $1", [noodles]);
    expect((await suggestSets("スープ"))[0].available).toBe(0);
  });
});

describe("saveProductSet (the action)", () => {
  const signIn = async (permissions: string[]) => {
    const { id } = await addUser({ role: "staff" });
    session.user = { id, displayName: "Admin", preferredLanguage: "th", role: { code: "admin", nameTh: "ผู้ดูแล", nameJa: "管理者" }, permissions: new Set(permissions) };
    return id;
  };

  it("needs product.manage", async () => {
    const noodles = await addProduct();
    await signIn(["product.view", "sale.create"]);
    expect(await saveProductSet(input([{ productId: noodles, price: 100 }]))).toMatchObject({ status: "error" });
    expect(await rows("select 1 from product_sets")).toEqual([]);
  });

  it("saves, writes an audit entry, and goes back to the list", async () => {
    const noodles = await addProduct({ sku: "NOOD" });
    const admin = await signIn(["product.manage"]);
    await expect(saveProductSet(input([{ productId: noodles, price: 250 }]))).rejects.toThrow("NEXT_REDIRECT /sets?saved=created");
    const [log] = await rows<{ actor_id: string; action: string; after_data: { items: string } }>("select actor_id, action, after_data from audit_logs where entity_type = 'product_set'");
    expect([log.actor_id, log.action, log.after_data.items]).toEqual([admin, "product_set.create", "NOOD:1@250"]);
  });

  it("refuses bad input with a message and saves nothing", async () => {
    const noodles = await addProduct();
    await signIn(["product.manage"]);
    for (const bad of [
      input([]),
      input([{ productId: noodles, price: 0 }]),
      input([{ productId: noodles, price: 10.5 }]),
      input([{ productId: noodles, quantity: 0, price: 10 }]),
      input([{ productId: noodles, quantity: 100, price: 10 }]),
      input([{ productId: noodles, price: 10 }, { productId: noodles, price: 20 }]),
      input([{ productId: noodles, price: 10 }], { nameTh: "  " }),
    ]) {
      expect(await saveProductSet(bad), JSON.stringify(bad)).toMatchObject({ status: "error" });
    }
    expect(await rows("select 1 from product_sets")).toEqual([]);
  });
});
