import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { addGroup, addPack, addProduct, addUser, packNameId, taxRateId } from "../support/fixtures";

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
    sku: "NEW-1", nameTh: "ก", nameJa: "あ", taxRateId: await taxRateId(8), standardPrice: "350", costPrice: "200",
    lowStockThreshold: "0", quantity: "0", isActive: "on", ...values,
  };
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};
type Failure = { fieldErrors: Record<string, string> };
const attempt = async (data: FormData) => {
  try {
    return (await saveProduct({ status: "idle", message: "", fieldErrors: {}, values: {} } as never, data)) as Failure;
  } catch (error) {
    return { redirected: (error as { to?: string }).to } as unknown as Failure;
  }
};
const packs = () =>
  rows<{ sku: string; contents: number; price: number; barcode: string | null; name_th: string }>(
    `select p.sku, k.contents::float contents, k.price, k.barcode, n.name_th
     from product_packs k join products p on p.id = k.product_id join pack_names n on n.id = k.pack_name_id order by p.sku`,
  );

describe("a product's pack", () => {
  it("is saved with the product, with its group price, and shows in the audit entry", async () => {
    await signIn(ALL);
    const group = await addGroup("Wholesale");
    const data = await form({
      packNameId: await packNameId("กล่อง"), packContents: "10", packPrice: "3000", packBarcode: "4900000000012", [`packGroupPrice:${group}`]: "2800",
    });
    expect(await attempt(data)).toEqual({ redirected: "/products?saved=created" });
    expect(await packs()).toEqual([{ sku: "NEW-1", contents: 10, price: 3000, barcode: "4900000000012", name_th: "กล่อง" }]);
    expect(await rows("select price from product_pack_group_prices")).toEqual([{ price: 2800 }]);
    const [entry] = await rows<{ after_data: { pack: { price: number } } }>("select after_data from audit_logs where action = 'product.create'");
    expect(entry.after_data.pack.price).toBe(3000);
  });

  it("a weighed product's pack holds kg (0.25), and a piece product's must be 2 or more whole pieces", async () => {
    await signIn(ALL);
    const box = await packNameId("ถุง");
    expect(await attempt(await form({ sku: "MEAT", soldByWeight: "on", standardPrice: "4000", packNameId: box, packContents: "0.25", packPrice: "1200" })))
      .toEqual({ redirected: "/products?saved=created" });
    expect((await packs())[0]).toMatchObject({ sku: "MEAT", contents: 0.25, price: 1200 });
    for (const bad of ["1", "2.5", "0"]) {
      const result = await attempt(await form({ sku: `P${bad}`, packNameId: box, packContents: bad, packPrice: "3000" }));
      expect(result.fieldErrors.packContents, bad).toBeTruthy();
    }
    expect(await rows("select 1 from products where sku like 'P%'")).toEqual([]);
  });

  it("a half-filled pack is refused and nothing is saved", async () => {
    await signIn(ALL);
    const result = await attempt(await form({ packPrice: "3000" }));
    expect(Object.keys(result.fieldErrors).sort()).toEqual(["packContents", "packNameId"]);
    expect(await rows("select 1 from products")).toEqual([]);
  });

  it("a pack barcode can't be a product's, another pack's, or its own product's barcode, and a product barcode can't be a pack's", async () => {
    await signIn(ALL);
    const other = await addProduct({ sku: "OTHER", barcode: "111" });
    const otherPack = await addProduct({ sku: "OTHER2" });
    await addPack({ productId: otherPack, contents: 6, price: 500, barcode: "222" });
    const name = await packNameId();
    const base = { packNameId: name, packContents: "10", packPrice: "3000" };

    for (const barcode of ["111", "222", "333"]) {
      const result = await attempt(await form({ ...base, barcode: "333", packBarcode: barcode }));
      expect(result.fieldErrors.packBarcode, barcode).toBeTruthy();
    }
    expect((await attempt(await form({ barcode: "222" }))).fieldErrors.barcode).toBeTruthy();
    expect(await rows("select 1 from products where sku = 'NEW-1'")).toEqual([]);
    expect(other).toBeTruthy();
  });

  it("an inactive pack name can't be newly picked, but a product that already has it keeps it", async () => {
    await signIn(ALL);
    const name = await packNameId("ลัง");
    await run("update pack_names set is_active = false where id = $1", [name]);
    const refused = await attempt(await form({ packNameId: name, packContents: "10", packPrice: "3000" }));
    expect(refused.fieldErrors.packNameId).toBeTruthy();

    const product = await addProduct({ sku: "KEEP", cost: 10 });
    await addPack({ productId: product, contents: 12, price: 900, nameTh: "ลัง" });
    const result = await attempt(await form({ id: product, sku: "KEEP", packNameId: name, packContents: "12", packPrice: "950" }));
    expect(result).toEqual({ redirected: "/products?saved=updated" });
    expect((await packs())[0]).toMatchObject({ price: 950, name_th: "ลัง" });
  });

  it("editing keeps the pack's id, emptying the fields removes the pack, and a price change is logged as a price update", async () => {
    await signIn(ALL);
    const product = await addProduct({ sku: "ED", cost: 10, price: 350 });
    const pack = await addPack({ productId: product, contents: 10, price: 3000 });
    const name = await packNameId();
    expect(await attempt(await form({ id: product, sku: "ED", packNameId: name, packContents: "10", packPrice: "2900" }))).toEqual({ redirected: "/products?saved=updated" });
    expect(await rows<{ id: string }>("select id from product_packs")).toEqual([{ id: pack }]);
    const [entry] = await rows<{ before_data: { pack: { price: number } }; after_data: { pack: { price: number } } }>("select before_data, after_data from audit_logs where action = 'product.price_update'");
    expect([entry.before_data.pack.price, entry.after_data.pack.price]).toEqual([3000, 2900]);

    expect(await attempt(await form({ id: product, sku: "ED" }))).toEqual({ redirected: "/products?saved=updated" });
    expect(await packs()).toEqual([]);
  });

  it("without the price permission the pack is left alone", async () => {
    await signIn(["product.manage", "product.cost.edit", "product.cost.view"]);
    const product = await addProduct({ sku: "NP", cost: 10, price: 350 });
    await addPack({ productId: product, contents: 10, price: 3000 });
    const data = await form({ id: product, sku: "NP", nameTh: "ใหม่", packNameId: await packNameId(), packContents: "99", packPrice: "1" });
    expect(await attempt(data)).toEqual({ redirected: "/products?saved=updated" });
    expect((await packs())[0]).toMatchObject({ contents: 10, price: 3000 });
  });

  it("switching a product to piece selling is refused while its kg pack would no longer make sense", async () => {
    await signIn(ALL);
    const product = await addProduct({ sku: "KG", cost: 10, price: 4000, soldByWeight: true });
    await addPack({ productId: product, contents: 0.25, price: 1200 });
    const result = await attempt(await form({ id: product, sku: "KG", packNameId: await packNameId(), packContents: "0.25", packPrice: "1200" }));
    expect(result.fieldErrors.packContents).toBeTruthy();
    expect((await packs())[0].contents).toBe(0.25);
  });
});
