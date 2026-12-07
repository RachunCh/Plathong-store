import { beforeEach, describe, expect, it } from "vitest";
import { resetDatabase, rows } from "../support/db-helpers";
import { addCategory, addCustomer, addGroup, addProduct, taxRateId } from "../support/fixtures";
import { createCategory, getCategory, listCategories, updateCategory } from "@/server/categories/service";
import {
  createCustomerGroup,
  deleteCustomerGroup,
  getCustomerGroup,
  listCustomerGroups,
  renameCustomerGroup,
} from "@/server/customer-groups/service";
import {
  createTaxRate,
  getTaxRate,
  listTaxRates,
  setDefaultTaxRate,
  updateTaxRate,
} from "@/server/tax-rates/service";

beforeEach(resetDatabase);

const rate = (percentage: string, patch: Record<string, unknown> = {}) => ({
  nameTh: `ภาษี ${percentage}`,
  nameJa: `税 ${percentage}`,
  ratePercentage: percentage,
  isActive: true,
  ...patch,
});

describe("tax rates", () => {
  it("lists the rates highest first with the default flag and product counts", async () => {
    await addProduct({ taxPercentage: 8 });
    await addProduct({ taxPercentage: 8 });
    const list = await listTaxRates();
    expect(list.map((r) => [Number(r.ratePercentage), r.isDefault, r.productCount])).toEqual([
      [10, false, 0],
      [8, true, 2],
    ]);
  });

  it("getTaxRate counts the products using it (so the percentage locks)", async () => {
    await addProduct({ taxPercentage: 8 });
    const used = await getTaxRate(await taxRateId(8));
    const unused = await getTaxRate(await taxRateId(10));
    expect(used?.productCount).toBe(1);
    expect(unused?.productCount).toBe(0);
    expect(used?.updatedAt).toEqual(expect.any(String));
    expect(await getTaxRate("00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("creates a rate and refuses a duplicate percentage", async () => {
    expect(await createTaxRate(rate("5.00"))).toMatchObject({ ok: true });
    expect(await createTaxRate(rate("5.00"))).toEqual({ ok: false, error: "duplicate_rate" });
  });

  it("locks the percentage once products use it, but allows renaming", async () => {
    await addProduct({ taxPercentage: 8 });
    const id = await taxRateId(8);
    expect(await updateTaxRate(id, rate("9.00"))).toEqual({ ok: false, error: "rate_locked" });
    expect(await updateTaxRate(id, rate("8.00", { nameTh: "ใหม่" }))).toMatchObject({ ok: true });
    const unused = await taxRateId(10);
    expect(await updateTaxRate(unused, rate("12.00"))).toMatchObject({ ok: true });
  });

  it("refuses to update a rate that doesn't exist", async () => {
    expect(await updateTaxRate("00000000-0000-4000-8000-000000000000", rate("3.00"))).toEqual({ ok: false, error: "not_found" });
  });

  describe("default rate", () => {
    const defaults = async () =>
      (await rows<{ r: number }>("select rate_percentage::int r from tax_rates where is_default")).map((x) => x.r);

    it("choosing a rate clears the previous default (there is always at most one)", async () => {
      const result = await setDefaultTaxRate(await taxRateId(10));
      expect(result).toMatchObject({ ok: true, before: { isDefault: true }, after: { isDefault: true } });
      expect(await defaults()).toEqual([10]);
    });

    it("choosing the current default again changes nothing", async () => {
      const result = await setDefaultTaxRate(await taxRateId(8));
      expect(result).toMatchObject({ ok: true });
      expect(await defaults()).toEqual([8]);
    });

    it("an inactive rate can't be the default", async () => {
      await rows("update tax_rates set is_active = false where rate_percentage = 10");
      expect(await setDefaultTaxRate(await taxRateId(10))).toEqual({ ok: false, error: "default_rate_inactive" });
      expect(await defaults()).toEqual([8]);
    });

    it("the default rate can't be deactivated until another is chosen", async () => {
      const eight = await taxRateId(8);
      expect(await updateTaxRate(eight, rate("8.00", { isActive: false }))).toEqual({ ok: false, error: "default_rate_inactive" });
      await setDefaultTaxRate(await taxRateId(10));
      expect(await updateTaxRate(eight, rate("8.00", { isActive: false }))).toMatchObject({ ok: true });
    });

    it("reports an unknown rate", async () => {
      expect(await setDefaultTaxRate("00000000-0000-4000-8000-000000000000")).toEqual({ ok: false, error: "not_found" });
    });
  });
});

describe("categories", () => {
  const input = (nameTh: string, nameJa = nameTh, extra: Record<string, unknown> = {}) => ({
    nameTh, nameJa, sortOrder: 0, isActive: true, ...extra,
  });

  it("lists by order then name with product counts; getCategory counts correctly too", async () => {
    const frozen = await addCategory("อาหารแช่แข็ง", "冷凍食品", 0);
    await addCategory("กระป๋อง", "缶詰", 1);
    await addProduct({ categoryId: frozen });
    await addProduct({ categoryId: frozen });
    const list = await listCategories();
    expect(list.map((c) => [c.nameTh, c.productCount])).toEqual([["อาหารแช่แข็ง", 2], ["กระป๋อง", 0]]);
    expect((await getCategory(frozen))?.productCount).toBe(2);
    expect(await getCategory("00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("names must be unique (case-insensitive) in each language", async () => {
    expect(await createCategory(input("เครื่องดื่ม", "飲料"))).toMatchObject({ ok: true });
    expect(await createCategory(input("เครื่องดื่ม", "別"))).toEqual({ ok: false, error: "duplicate_name" });
    expect(await createCategory(input("อื่น", "飲料"))).toEqual({ ok: false, error: "duplicate_name" });
  });

  it("updates, deactivates and reports a missing category", async () => {
    const id = await addCategory("ก");
    expect(await updateCategory(id, input("ข", "い", { sortOrder: 3, isActive: false }))).toMatchObject({
      ok: true,
      before: { nameTh: "ก", isActive: true },
      after: { nameTh: "ข", sortOrder: 3, isActive: false },
    });
    expect(await updateCategory("00000000-0000-4000-8000-000000000000", input("x"))).toEqual({ ok: false, error: "not_found" });
  });
});

describe("customer groups", () => {
  it("lists groups with customer and special-price counts (list and single lookup agree)", async () => {
    const vip = await addGroup("VIP");
    await addGroup("Member");
    await addCustomer({ groupId: vip });
    await addCustomer({ groupId: vip });
    const product = await addProduct();
    await rows("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$2,50)", [product, vip]);
    const list = await listCustomerGroups();
    expect(list.map((g) => [g.name, g.customerCount, g.priceCount])).toEqual([["Member", 0, 0], ["VIP", 2, 1]]);
    const single = await getCustomerGroup(vip);
    expect([single?.customerCount, single?.priceCount]).toEqual([2, 1]);
    expect(await getCustomerGroup("00000000-0000-4000-8000-000000000000")).toBeNull();
  });

  it("refuses duplicate names ignoring case, on create and rename", async () => {
    await createCustomerGroup({ name: "VIP" });
    expect(await createCustomerGroup({ name: "vip" })).toEqual({ ok: false, error: "duplicate_name" });
    const other = await createCustomerGroup({ name: "Member" });
    if (!other.ok) throw new Error("setup failed");
    expect(await renameCustomerGroup(other.after.id, { name: "VIP" })).toEqual({ ok: false, error: "duplicate_name" });
    expect(await renameCustomerGroup(other.after.id, { name: "Gold" })).toMatchObject({ ok: true });
  });

  it("can't delete a group that still has customers", async () => {
    const group = await addGroup("VIP");
    await addCustomer({ groupId: group });
    expect(await deleteCustomerGroup(group)).toEqual({ ok: false, error: "has_customers" });
  });

  it("deleting an empty group also removes its special prices and reports how many", async () => {
    const group = await addGroup("VIP");
    const a = await addProduct();
    const b = await addProduct();
    await rows("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$3,50), ($2,$3,60)", [a, b, group]);
    expect(await deleteCustomerGroup(group)).toMatchObject({ ok: true, removedPriceCount: 2 });
    expect(await rows("select 1 from product_group_prices")).toHaveLength(0);
    expect(await deleteCustomerGroup(group)).toEqual({ ok: false, error: "not_found" });
  });
});

describe("category list pages", () => {
  it("pages in a stable order with the total, and counts products per category", async () => {
    const { listCategoriesPage, CATEGORIES_PAGE_SIZE } = await import("@/server/categories/service");
    for (let index = 1; index <= CATEGORIES_PAGE_SIZE + 5; index++) {
      await addCategory(`Cat ${String(index).padStart(3, "0")}`, `C${index}`, index);
    }
    const first = await listCategoriesPage(1);
    const second = await listCategoriesPage(2);
    expect(first.total).toBe(CATEGORIES_PAGE_SIZE + 5);
    expect(first.rows).toHaveLength(CATEGORIES_PAGE_SIZE);
    expect(second.rows).toHaveLength(5);
    const names = [...first.rows, ...second.rows].map((row) => row.nameTh);
    expect(names).toEqual([...names].sort());
    expect(new Set(names).size).toBe(names.length);
    expect((await listCategoriesPage(3)).rows).toEqual([]);
  });
});
