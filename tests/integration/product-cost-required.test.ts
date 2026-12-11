import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase, rows } from "../support/db-helpers";
import { addProduct, addUser, taxRateId } from "../support/fixtures";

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
vi.mock("@/server/storage", () => ({ uploadProductImage: vi.fn(), deleteProductImage: vi.fn() }));

import { saveProduct } from "@/server/products/actions";

const ALL = ["product.manage", "product.price.edit", "product.cost.view", "product.cost.edit"];
async function signIn(permissions: string[]) {
  const { id } = await addUser({ role: "staff" });
  session.user = {
    id, displayName: "Someone", preferredLanguage: "th",
    role: { code: "staff", nameTh: "พนักงาน", nameJa: "スタッフ" }, permissions: new Set(permissions),
  };
}

beforeEach(async () => {
  await resetDatabase();
  session.user = null;
});

const form = async (values: Record<string, string>) => {
  const data = new FormData();
  const fields = {
    sku: "NEW-1", nameTh: "ก", nameJa: "あ", taxRateId: await taxRateId(8), standardPrice: "200", costPrice: "120",
    lowStockThreshold: "0", quantity: "0", isActive: "on", ...values,
  };
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
const attempt = async (data: FormData) => {
  try {
    return await saveProduct({ status: "idle", message: "", fieldErrors: {}, values: {} } as never, data);
  } catch (error) {
    return { redirected: (error as { to?: string }).to };
  }
};
const costs = () => rows<{ sku: string; cost_price: number | null }>("select sku, cost_price from products order by sku");

describe("the cost price is required", () => {
  it("a new product needs it: blank is refused with a message on the field, 0 and any whole yen are saved", async () => {
    await signIn(ALL);
    for (const blank of ["", "   "]) {
      const result = (await attempt(await form({ costPrice: blank }))) as { fieldErrors: Record<string, string>; values: Record<string, string> };
      expect(result.fieldErrors.costPrice).toBeTruthy();
    }
    expect(await costs()).toEqual([]);
    expect(await attempt(await form({ costPrice: "0" }))).toEqual({ redirected: "/products?saved=created" });
    expect(await attempt(await form({ sku: "NEW-2", costPrice: "1500" }))).toEqual({ redirected: "/products?saved=created" });
    expect(await costs()).toEqual([{ sku: "NEW-1", cost_price: 0 }, { sku: "NEW-2", cost_price: 1500 }]);
  });

  it("nonsense is refused too", async () => {
    await signIn(ALL);
    for (const bad of ["abc", "-1", "12.5", "123456789"]) {
      expect(((await attempt(await form({ costPrice: bad }))) as { fieldErrors: Record<string, string> }).fieldErrors.costPrice, bad).toBeTruthy();
    }
    expect(await costs()).toEqual([]);
  });

  it("an existing product can't have its cost cleared, and an old one with no cost must be given one when saved", async () => {
    await signIn(ALL);
    const withCost = await addProduct({ sku: "HAS", cost: 100 });
    const old = await addProduct({ sku: "OLD", cost: null });
    const edit = async (id: string, sku: string, cost: string) => attempt(await form({ id, sku, costPrice: cost }));
    expect(((await edit(withCost, "HAS", "")) as { fieldErrors: Record<string, string> }).fieldErrors.costPrice).toBeTruthy();
    expect(((await edit(old, "OLD", "")) as { fieldErrors: Record<string, string> }).fieldErrors.costPrice).toBeTruthy();
    expect(await costs()).toEqual([{ sku: "HAS", cost_price: 100 }, { sku: "OLD", cost_price: null }]);
    expect(await edit(old, "OLD", "75")).toEqual({ redirected: "/products?saved=updated" });
    expect(await costs()).toEqual([{ sku: "HAS", cost_price: 100 }, { sku: "OLD", cost_price: 75 }]);
  });

  it("without product.cost.edit a new product can't be created, even by sending the form directly (nothing is saved)", async () => {
    await signIn(["product.manage", "product.price.edit", "product.cost.view"]);
    const result = (await attempt(await form({}))) as { status?: string; redirected?: string };
    expect(result.redirected).toBeUndefined();
    expect(result.status).toBe("error");
    expect(await costs()).toEqual([]);
  });

  it("without product.cost.edit an existing product can still be edited, and its cost (even an empty one) is left alone", async () => {
    await signIn(["product.manage", "product.price.edit", "product.cost.view"]);
    const withCost = await addProduct({ sku: "HAS", cost: 100 });
    const old = await addProduct({ sku: "OLD", cost: null });
    expect(await attempt(await form({ id: withCost, sku: "HAS", nameTh: "renamed", costPrice: "1" }))).toEqual({ redirected: "/products?saved=updated" });
    expect(await attempt(await form({ id: old, sku: "OLD", nameTh: "renamed too", costPrice: "" }))).toEqual({ redirected: "/products?saved=updated" });
    expect(await costs()).toEqual([{ sku: "HAS", cost_price: 100 }, { sku: "OLD", cost_price: null }]);
    expect((await rows<{ name_th: string }>("select name_th from products where sku = 'OLD'"))[0].name_th).toBe("renamed too");
  });

  it("the cost stays out of the general audit entry and is logged on its own", async () => {
    await signIn(ALL);
    await attempt(await form({ costPrice: "98765" }));
    expect(JSON.stringify(await rows("select before_data, after_data from audit_logs where action = 'product.create'"))).not.toContain("98765");
    const [cost] = await rows<{ after_data: { costPrice: number } }>("select after_data from audit_logs where action = 'product.cost_update'");
    expect(cost.after_data.costPrice).toBe(98765);
  });
});
