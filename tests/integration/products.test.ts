import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, rows } from "../support/db-helpers";
import { addCategory, addGroup, addProduct, addUser, taxRateId } from "../support/fixtures";
import {
  PAGE_SIZE,
  createProduct,
  getFormOptions,
  getProduct,
  listProducts,
  suggestNextSku,
  suggestProducts,
  updateProduct,
} from "@/server/products/service";
import type { ProductInput } from "@/server/products/schema";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  actorId = (await addUser({ role: "admin" })).id;
});

async function input(patch: Partial<ProductInput> = {}): Promise<ProductInput> {
  return {
    sku: "NEW-1",
    barcode: null,
    nameTh: "ลูกชิ้น",
    nameJa: "団子",
    categoryId: null,
    taxRateId: await taxRateId(8),
    standardPrice: 200,
    costPrice: null,
    lowStockThreshold: 0,
    soldByWeight: false,
    isActive: true,
    ...patch,
  };
}

const create = async (patch: Partial<ProductInput> = {}, extra: { openingQuantity?: number; groupPrices?: { customerGroupId: string; price: number }[] } = {}) =>
  createProduct({
    input: await input(patch),
    groupPrices: extra.groupPrices ?? [],
    openingQuantity: extra.openingQuantity ?? 0,
    imagePath: null,
    actorId,
  });

describe("suggestNextSku", () => {
  it("starts at PT-000001 and continues after the highest PT- number", async () => {
    expect(await suggestNextSku()).toBe("PT-000001");
    await addProduct({ sku: "PT-000001" });
    await addProduct({ sku: "PT-000007" });
    expect(await suggestNextSku()).toBe("PT-000008");
  });
  it("ignores custom codes and codes that aren't PT- plus digits", async () => {
    await addProduct({ sku: "RICE-5KG" });
    await addProduct({ sku: "PT-ABC" });
    await addProduct({ sku: "PT-" });
    await addProduct({ sku: "XPT-000050" });
    expect(await suggestNextSku()).toBe("PT-000001");
  });
  it("keeps counting past six digits", async () => {
    await addProduct({ sku: "PT-999999" });
    expect(await suggestNextSku()).toBe("PT-1000000");
  });
});

describe("createProduct", () => {
  it("saves the product with its group prices and records opening stock as a stock-in", async () => {
    const group = await addGroup("VIP");
    const result = await create({ costPrice: 120, lowStockThreshold: 5 }, { openingQuantity: 40, groupPrices: [{ customerGroupId: group, price: 150 }] });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.after).toMatchObject({ sku: "NEW-1", standardPrice: 200, costPrice: 120, groupPrices: [{ customerGroupId: group, price: 150 }] });
    const history = await rows("select reason, quantity_change::float c, quantity_after::float a, created_by from stock_movements");
    expect(history).toEqual([{ reason: "stock_in", c: 40, a: 40, created_by: actorId }]);
    expect((await rows<{ s: number }>("select stock_quantity::float s from products"))[0].s).toBe(40);
  });

  it("writes no stock history when there is no opening quantity", async () => {
    await create();
    expect(await rows("select 1 from stock_movements")).toHaveLength(0);
  });

  it("refuses a duplicate SKU or barcode and a deactivated tax rate, and leaves nothing behind", async () => {
    await create({ sku: "A", barcode: "111" });
    expect(await create({ sku: "A" })).toEqual({ ok: false, error: "duplicate_sku" });
    expect(await create({ sku: "B", barcode: "111" })).toEqual({ ok: false, error: "duplicate_barcode" });
    await rows("update tax_rates set is_active = false where rate_percentage = 10");
    expect(await create({ sku: "C", taxRateId: await taxRateId(10) }, { openingQuantity: 5 })).toEqual({ ok: false, error: "invalid_reference" });
    expect(await rows("select sku from products order by sku")).toEqual([{ sku: "A" }]);
    expect(await rows("select 1 from stock_movements")).toHaveLength(0);
  });
});

describe("updateProduct", () => {
  const update = async (id: string, patch: Partial<ProductInput>, options: { canEditPrices?: boolean; canEditCost?: boolean; groupPrices?: { customerGroupId: string; price: number }[] } = {}) =>
    updateProduct({
      id,
      input: await input({ sku: "NEW-1", ...patch }),
      groupPrices: options.groupPrices ?? [],
      canEditPrices: options.canEditPrices ?? true,
      canEditCost: options.canEditCost ?? true,
      imagePath: undefined,
    });

  async function seeded() {
    const group = await addGroup("VIP");
    const result = await create({ costPrice: 120 }, { groupPrices: [{ customerGroupId: group, price: 150 }] });
    if (!result.ok) throw new Error("setup failed");
    return { id: result.after.id, group };
  }

  it("changes price, cost and group prices when allowed", async () => {
    const { id, group } = await seeded();
    const result = await update(id, { standardPrice: 250, costPrice: 130 }, { groupPrices: [{ customerGroupId: group, price: 180 }] });
    expect(result).toMatchObject({ ok: true, before: { standardPrice: 200, costPrice: 120 }, after: { standardPrice: 250, costPrice: 130, groupPrices: [{ price: 180 }] } });
  });

  it("without the price permission, keeps the standard price and special prices", async () => {
    const { id } = await seeded();
    const result = await update(id, { standardPrice: 1, nameTh: "ชื่อใหม่" }, { canEditPrices: false });
    expect(result).toMatchObject({ ok: true, after: { standardPrice: 200, nameTh: "ชื่อใหม่", groupPrices: [{ price: 150 }] } });
  });

  it("without the cost permission, keeps the cost price (even if one is sent)", async () => {
    const { id } = await seeded();
    const result = await update(id, { costPrice: 1, standardPrice: 210 }, { canEditCost: false });
    expect(result).toMatchObject({ ok: true, after: { costPrice: 120, standardPrice: 210 } });
  });

  it("can clear the cost price (not set) when allowed", async () => {
    const { id } = await seeded();
    expect(await update(id, { costPrice: null })).toMatchObject({ ok: true, after: { costPrice: null } });
  });

  it("reports a missing product, a duplicate SKU, and refuses to switch to an inactive tax rate", async () => {
    const { id } = await seeded();
    await addProduct({ sku: "TAKEN" });
    expect(await update("00000000-0000-4000-8000-000000000000", {})).toEqual({ ok: false, error: "not_found" });
    expect(await update(id, { sku: "TAKEN" })).toEqual({ ok: false, error: "duplicate_sku" });
    await rows("update tax_rates set is_active = false where rate_percentage = 10");
    expect(await update(id, { taxRateId: await taxRateId(10) })).toEqual({ ok: false, error: "invalid_reference" });
  });

  it("never touches the stock quantity", async () => {
    const created = await create({}, { openingQuantity: 12 });
    if (!created.ok) throw new Error("setup failed");
    await update(created.after.id, { standardPrice: 300 });
    expect((await rows<{ s: number }>("select stock_quantity::float s from products"))[0].s).toBe(12);
  });
});

describe("getProduct", () => {
  it("returns the detail with group prices as a map and the last-updated time", async () => {
    const group = await addGroup("VIP");
    const created = await create({ costPrice: 90 }, { groupPrices: [{ customerGroupId: group, price: 150 }] });
    if (!created.ok) throw new Error("setup failed");
    const product = await getProduct(created.after.id);
    expect(product).toMatchObject({ sku: "NEW-1", costPrice: 90, standardPrice: 200, groupPrices: { [group]: 150 } });
    expect(product?.updatedAt).toEqual(expect.any(String));
    expect(await getProduct("00000000-0000-4000-8000-000000000000")).toBeNull();
  });
});

describe("listProducts", () => {
  const filter = (patch: Record<string, unknown> = {}) => ({ q: "", categoryId: null, status: "all" as const, stock: "all" as const, page: 1, ...patch });
  const skus = async (patch: Record<string, unknown> = {}) => (await listProducts(filter(patch))).rows.map((r) => r.sku);

  it("never includes the cost price or other fields the list doesn't show", async () => {
    await addProduct({ cost: 50 });
    const { rows: list } = await listProducts(filter());
    expect(Object.keys(list[0]).sort()).toEqual([
      "categoryNameJa", "categoryNameTh", "id", "imageUrl", "isActive", "lowStockThreshold",
      "nameJa", "nameTh", "ratePercentage", "sku", "soldByWeight", "standardPrice", "stockQuantity",
    ]);
  });

  it("sorts by SKU ignoring case and paginates", async () => {
    for (let i = 1; i <= PAGE_SIZE + 2; i++) await addProduct({ sku: `p-${String(i).padStart(3, "0")}` });
    const first = await listProducts(filter());
    expect(first.total).toBe(PAGE_SIZE + 2);
    expect(first.rows).toHaveLength(PAGE_SIZE);
    expect(first.rows[0].sku).toBe("p-001");
    expect((await listProducts(filter({ page: 2 }))).rows).toHaveLength(2);
  });

  it("filters by category, status and stock level", async () => {
    const drinks = await addCategory("เครื่องดื่ม");
    await addProduct({ sku: "D1", categoryId: drinks, stock: 50, threshold: 5 });
    await addProduct({ sku: "OUT", stock: 0, threshold: 5 });
    await addProduct({ sku: "LOW", stock: 3, threshold: 5 });
    await addProduct({ sku: "OFF", stock: 0, threshold: 5, active: false });
    expect(await skus({ categoryId: drinks })).toEqual(["D1"]);
    expect(await skus({ status: "inactive" })).toEqual(["OFF"]);
    expect(await skus({ status: "active" })).toEqual(["D1", "LOW", "OUT"]);
    expect(await skus({ stock: "out" })).toEqual(["OFF", "OUT"]);
    expect(await skus({ stock: "low" })).toEqual(["LOW"]);
    expect(await skus({ stock: "refill" })).toEqual(["LOW", "OUT"]); // active only
  });

  it("searches name, SKU and barcode ignoring case, spaces and full-width characters", async () => {
    await addProduct({ sku: "PT-000123", nameTh: "ลูกชิ้นหมู", nameJa: "豚肉団子", barcode: "4901234567894" });
    await addProduct({ sku: "OTHER", nameTh: "อื่น", nameJa: "他" });
    for (const q of ["pt-000123", "PT-000 123", "ลูกชิ้น", "ลูก ชิ้น", "豚肉", "４９０１２３４", "4901234567894"]) {
      expect(await skus({ q }), q).toEqual(["PT-000123"]);
    }
    expect(await skus({ q: "nothing-matches" })).toEqual([]);
  });

  it("treats % and _ in a search as plain characters", async () => {
    await addProduct({ sku: "A_B", nameTh: "x" });
    await addProduct({ sku: "AXB", nameTh: "y" });
    expect(await skus({ q: "a_b" })).toEqual(["A_B"]);
    expect(await skus({ q: "%" })).toEqual([]);
  });
});

describe("suggestProducts", () => {
  it("returns active matches only, best match first, at most 8, with just the popup's fields", async () => {
    await addProduct({ sku: "RICE", nameTh: "ข้าว", cost: 10 });
    await addProduct({ sku: "RICE-OFF", nameTh: "ข้าวปิด", active: false });
    for (let i = 0; i < 9; i++) await addProduct({ sku: `BAG-${i}`, nameTh: "ถุง" });
    const rice = await suggestProducts("rice");
    expect(rice.map((p) => p.sku)).toEqual(["RICE"]);
    // Nothing restricted: no cost price. The register needs the barcode (to match a scan) and
    // whether the product is sold by weight.
    expect(Object.keys(rice[0]).sort()).toEqual(["barcode", "id", "imageUrl", "nameJa", "nameTh", "sku", "soldByWeight", "standardPrice", "stockQuantity"]);
    expect(await suggestProducts("ถุง")).toHaveLength(8);
    expect(await suggestProducts("   ")).toEqual([]);
  });

  it("puts an exact SKU or barcode match first", async () => {
    await addProduct({ sku: "AB", nameTh: "ab ab" });
    await addProduct({ sku: "ABC", nameTh: "abc", barcode: "AB" });
    const list = await suggestProducts("AB");
    expect(list[0].sku).toBe("AB");
  });
});

describe("getFormOptions", () => {
  it("offers the default tax rate to new products", async () => {
    const options = await getFormOptions();
    expect(options.defaultTaxRateId).toBe(await taxRateId(8));
    expect(options.taxRates.every((r) => !("isDefault" in r))).toBe(true);
  });

  it("follows the default the owner picked", async () => {
    await rows("update tax_rates set is_default = false");
    await rows("update tax_rates set is_default = true where rate_percentage = 10");
    expect((await getFormOptions()).defaultTaxRateId).toBe(await taxRateId(10));
  });

  it("falls back to the first active rate when no default is set, or none exists", async () => {
    await rows("update tax_rates set is_default = false");
    expect((await getFormOptions()).defaultTaxRateId).toBe(await taxRateId(10)); // highest active first
    await rows("update tax_rates set is_active = false");
    expect((await getFormOptions()).defaultTaxRateId).toBe("");
  });

  it("lists customer groups by name", async () => {
    await addGroup("Wholesale");
    await addGroup("Member");
    expect((await getFormOptions()).groups.map((g) => g.name)).toEqual(["Member", "Wholesale"]);
  });
});

describe("products sold by weight", () => {
  it("can be created with a decimal opening quantity, which is recorded as a stock in", async () => {
    const result = await createProduct({
      input: await input({ soldByWeight: true }), groupPrices: [], openingQuantity: 12.5, imagePath: null, actorId,
    });
    expect(result).toMatchObject({ ok: true, after: { soldByWeight: true }, openingStock: 12.5 });
    expect((await rows<{ s: number }>("select stock_quantity::float s from products"))[0].s).toBe(12.5);
    const history = await rows("select quantity_change::float c, quantity_after::float a from stock_movements");
    expect(history).toEqual([{ c: 12.5, a: 12.5 }]);
  });

  it("can't be switched back to 'by piece' while the stock has decimals, but can once it is whole", async () => {
    const created = await createProduct({
      input: await input({ soldByWeight: true }), groupPrices: [], openingQuantity: 1.5, imagePath: null, actorId,
    });
    if (!created.ok) throw new Error("setup failed");
    const id = created.after.id;
    const update = async () =>
      updateProduct({
        id, input: await input({ soldByWeight: false }), groupPrices: [], canEditPrices: true, canEditCost: true, imagePath: undefined,
      });
    expect(await update()).toEqual({ ok: false, error: "weight_has_decimal_stock" });
    expect((await rows<{ w: boolean }>("select sold_by_weight w from products"))[0].w).toBe(true);

    await rows("update products set stock_quantity = 2 where id = $1", [id]);
    expect(await update()).toMatchObject({ ok: true, after: { soldByWeight: false } });
  });
});
