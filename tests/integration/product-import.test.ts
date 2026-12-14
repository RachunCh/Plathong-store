import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { addCategory, addPack, addProduct, addUser } from "../support/fixtures";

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

import type { RawRow } from "@/server/stock-import/parse";
import { applyStockImport, previewStockImport } from "@/server/stock-import/actions";
import { applyImport, previewImport } from "@/server/stock-import/service";

let actorId: string;
beforeEach(async () => {
  await resetDatabase();
  session.user = null;
  actorId = (await addUser({ role: "admin" })).id;
});

let line = 1;
const row = (patch: Partial<RawRow>): RawRow => ({ line: ++line, sku: "", barcode: "", type: "in", quantity: "1", note: "", ...patch });
const fresh = (patch: Partial<RawRow> = {}) => row({ sku: "NEW-1", nameTh: "ข้าวหอม", nameJa: "香り米", price: "1980", cost: "1500", quantity: "24", ...patch });

const products = () =>
  rows<Record<string, unknown>>(
    `select p.sku, p.barcode, p.name_th, p.name_ja, p.standard_price, p.stock_quantity::float stock, p.low_stock_threshold::float low,
            p.sold_by_weight, p.is_active, p.cost_price, c.name_th category, t.rate_percentage::float rate
     from products p join tax_rates t on t.id = p.tax_rate_id left join categories c on c.id = p.category_id order by p.sku`,
  );
const movements = () =>
  rows<{ sku: string; reason: string; quantity_change: number; quantity_after: number; note: string | null; created_by: string }>(
    `select p.sku, m.reason, m.quantity_change::float quantity_change, m.quantity_after::float quantity_after, m.note, m.created_by
     from stock_movements m join products p on p.id = m.product_id order by p.sku`,
  );

describe("applyImport with new products", () => {
  it("creates the product like the Add product form does, with opening stock in its history", async () => {
    await addCategory("ข้าว", "米");
    const result = await applyImport([fresh({ category: "米", taxRate: "10", soldByWeight: "no", lowStock: "5", barcode: "4901", note: "From the file" })], actorId, true);
    expect(result).toMatchObject({ ok: true, applied: 1, created: 1, unchanged: 0 });
    expect(await products()).toEqual([{
      sku: "NEW-1", barcode: "4901", name_th: "ข้าวหอม", name_ja: "香り米", standard_price: 1980, stock: 24, low: 5,
      sold_by_weight: false, is_active: true, cost_price: 1500, category: "ข้าว", rate: 10,
    }]);
    expect(await movements()).toEqual([{ sku: "NEW-1", reason: "stock_in", quantity_change: 24, quantity_after: 24, note: "From the file", created_by: actorId }]);
  });

  it("uses the default tax rate when the column is empty, and 'Opening stock' when there is no note", async () => {
    await applyImport([fresh()], actorId, true);
    expect((await products())[0]).toMatchObject({ rate: 8 });
    expect((await movements())[0].note).toBe("Opening stock");
  });

  it("a product with no opening stock has no stock movement; a weight product keeps its decimals", async () => {
    await applyImport([fresh({ quantity: "" }), fresh({ sku: "MEAT", soldByWeight: "yes", quantity: "10.5" })], actorId, true);
    expect(await products()).toEqual([
      expect.objectContaining({ sku: "MEAT", stock: 10.5, sold_by_weight: true }),
      expect.objectContaining({ sku: "NEW-1", stock: 0 }),
    ]);
    expect((await movements()).map((m) => m.sku)).toEqual(["MEAT"]);
  });

  it("creates new products and changes the stock of existing ones in one go", async () => {
    await addProduct({ sku: "OLD", stock: 5, price: 300 });
    const result = await applyImport([row({ sku: "OLD", quantity: "3" }), fresh()], actorId, true);
    expect(result).toMatchObject({ ok: true, applied: 2, created: 1 });
    const all = await products();
    expect(all.find((p) => p.sku === "OLD")).toMatchObject({ stock: 8, standard_price: 300 });
    expect(all.find((p) => p.sku === "NEW-1")).toMatchObject({ stock: 24 });
  });

  it("a SKU that already belongs to another product is refused and its stock stays as it was (nothing at all is saved)", async () => {
    await addProduct({ sku: "PT-000004", nameTh: "แหนม", nameJa: "ネーム", price: 220, stock: 11 });
    const file = [
      fresh({ sku: "PT-000005" }),
      row({ sku: "PT-000004", nameTh: "ผักกาดขาว", nameJa: "白菜", price: "1122", type: "count", quantity: "37", note: "Counted on the shelf" }),
    ];
    const { plan } = await previewImport(file, true);
    expect(plan.map((p) => [p.status, p.message])).toEqual([["ok", null], ["error", "row_sku_taken"]]);
    expect((await applyImport(file, actorId, true)).ok).toBe(false);
    expect((await products())[0]).toMatchObject({ sku: "PT-000004", stock: 11, name_th: "แหนม" });
    expect((await products()).map((p) => p.sku)).toEqual(["PT-000004"]);
    expect(await movements()).toEqual([]);
  });

  it("is all or nothing: one bad row creates nothing and changes nothing", async () => {
    await addProduct({ sku: "OLD", stock: 5 });
    const result = await applyImport([row({ sku: "OLD", quantity: "3" }), fresh(), fresh({ sku: "BAD", price: "0" })], actorId, true);
    expect(result.ok).toBe(false);
    expect(await products()).toEqual([expect.objectContaining({ sku: "OLD", stock: 5 })]);
    expect(await movements()).toEqual([]);
  });

  describe("a new product's pack", () => {
    let n = 0;
    // Every row is another new product, so the SKUs differ and only the pack cells are under test.
    const withPack = (patch: Partial<RawRow> = {}, base: Partial<RawRow> = {}) =>
      fresh({ sku: `P-${++n}`, packName: "กล่อง", packContents: "4", packPrice: "7500", packBarcode: "", ...base, ...patch });
    const messages = async (...rowsIn: RawRow[]) => (await previewImport(rowsIn, true)).plan.map((p) => [p.status, p.message]);

    it("creates the pack with the product (name matched by its Thai or Japanese text), and shows it in the audit entry", async () => {
      await signIn(["inventory.adjust", "product.manage", "product.price.edit", "product.cost.edit"]);
      expect(await messages(withPack())).toEqual([["ok", null]]);
      const preview = await previewStockImport(upload([HEADER_WITH_PACK, "N1,,ก,あ,,100,50,8,,,箱,4,7500,4903,in,24,"].join("\n")));
      expect(preview).toMatchObject({ status: "preview", rows: [{ pack: "กล่อง (4) ¥7,500" }] });
      const result = await applyStockImport(upload([HEADER_WITH_PACK, "N1,,ก,あ,,100,50,8,,,箱,4,7500,4903,in,24,"].join("\n")));
      expect(result).toMatchObject({ status: "applied", created: 1 });
      expect(await rows("select n.name_ja, k.contents::float c, k.price, k.barcode from product_packs k join pack_names n on n.id = k.pack_name_id")).toEqual([
        { name_ja: "箱", c: 4, price: 7500, barcode: "4903" },
      ]);
      const [entry] = await rows<{ after_data: { pack: { price: number } } }>("select after_data from audit_logs where action = 'product.create'");
      expect(entry.after_data.pack.price).toBe(7500);
    });

    it("no pack cells means no pack; a weighed product's pack is in kg", async () => {
      await applyImport([fresh({ sku: "PLAIN" }), withPack({ sku: "W-1", soldByWeight: "yes", packName: "ถุง", packContents: "0.25", packPrice: "1200" })], actorId, true);
      expect(await rows("select p.sku, k.contents::float c from product_packs k join products p on p.id = k.product_id")).toEqual([{ sku: "W-1", c: 0.25 }]);
    });

    it("refuses a half-filled pack, an unknown or switched-off name, bad contents or price, and any barcode already taken", async () => {
      await run("update pack_names set is_active = false where name_th = 'ลัง'");
      await addProduct({ sku: "OLD", barcode: "5001" });
      expect(await messages(
        withPack({ packName: "" }),
        withPack({ packName: "ไม่มีชื่อนี้" }),
        withPack({ packName: "ลัง" }),
        withPack({ packContents: "1" }),
        withPack({ packContents: "2.5" }),
        withPack({ packPrice: "0" }),
        withPack({ packBarcode: "5001" }),
        withPack({ packBarcode: "9-9" }),
      )).toEqual([
        ["error", "row_pack_name_required"], ["error", "row_pack_name_unknown"], ["error", "row_pack_name_unknown"],
        ["error", "invalid_pack_contents"], ["error", "invalid_pack_contents"], ["error", "invalid_price"],
        ["error", "duplicate_barcode"], ["error", "invalid_barcode"],
      ]);
    });

    it("a pack barcode can't repeat inside the file, equal the product's own barcode, or belong to an existing pack", async () => {
      await addPack({ productId: await addProduct({ sku: "HAS" }), contents: 6, price: 900, barcode: "6001" });
      expect(await messages(
        withPack({ sku: "A", barcode: "", packBarcode: "7001" }),
        withPack({ sku: "B", barcode: "", packBarcode: "7001" }),
        withPack({ sku: "C", barcode: "7002", packBarcode: "7002" }),
        withPack({ sku: "D", barcode: "", packBarcode: "6001" }),
      )).toEqual([["ok", null], ["error", "duplicate_barcode"], ["error", "duplicate_barcode"], ["error", "duplicate_barcode"]]);
    });

    it("an existing SKU only changes stock: its pack cells are not used", async () => {
      await addProduct({ sku: "OLD", stock: 5 });
      await applyImport([row({ sku: "OLD", quantity: "3", packName: "กล่อง", packContents: "4", packPrice: "7500" })], actorId, true);
      expect(await rows("select 1 from product_packs")).toEqual([]);
    });
  });

  it("refuses a new product whose barcode is a pack's barcode", async () => {
    await addPack({ productId: await addProduct({ sku: "BOXED" }), contents: 10, price: 3000, barcode: "4902" });
    const { plan } = await previewImport([fresh({ barcode: "4902" })], true);
    expect(plan.map((p) => [p.status, p.message])).toEqual([["error", "duplicate_barcode"]]);
  });

  it("refuses a barcode that another product already has, and a SKU written in another letter case is that product", async () => {
    await addProduct({ sku: "OLD", barcode: "4901" });
    const { plan } = await previewImport([fresh({ barcode: "4901" }), row({ sku: "old", quantity: "2" })], true);
    expect(plan.map((p) => [p.status, p.message])).toEqual([["error", "duplicate_barcode"], ["ok", null]]);
    expect(plan[1].product?.sku).toBe("OLD");
  });

  it("only active tax rates and categories can be used", async () => {
    await run("update tax_rates set is_active = false where rate_percentage = 10");
    const inactive = await addCategory("เก่า", "旧");
    await run("update categories set is_active = false where id = $1", [inactive]);
    const { plan } = await previewImport([fresh({ taxRate: "10" }), fresh({ sku: "N2", category: "旧" })], true);
    expect(plan.map((p) => p.message)).toEqual(["row_tax_rate_unknown", "row_category_unknown"]);
  });

  it("a preview creates nothing", async () => {
    const { plan, counts } = await previewImport([fresh()], true);
    expect(plan[0].status).toBe("ok");
    expect(counts).toMatchObject({ total: 1, created: 1, ok: 1, errors: 0 });
    expect(await products()).toEqual([]);
    expect(await movements()).toEqual([]);
  });

  it("two people importing the same new SKU at the same time make one product, and the other is told", async () => {
    const results = await Promise.all([applyImport([fresh()], actorId, true), applyImport([fresh()], actorId, true)]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toHaveLength(1);
    expect(await products()).toHaveLength(1);
    expect(await movements()).toHaveLength(1);
  });

  it("without permission to create nothing is created, but stock rows are fine", async () => {
    await addProduct({ sku: "OLD", stock: 5 });
    const refused = await applyImport([fresh()], actorId, false);
    expect(refused.ok).toBe(false);
    expect(await products()).toEqual([expect.objectContaining({ sku: "OLD" })]);
    expect(await applyImport([row({ sku: "OLD", quantity: "1" })], actorId, false)).toMatchObject({ ok: true });
  });
});

async function signIn(permissions: string[]) {
  const { id } = await addUser({ role: "staff" });
  session.user = {
    id, displayName: "Importer", preferredLanguage: "th",
    role: { code: "staff", nameTh: "พนักงาน", nameJa: "スタッフ" }, permissions: new Set(permissions),
  };
  return id;
}

const upload = (csv: string) => {
  const data = new FormData();
  data.set("file", new File(["\uFEFF" + csv], "products.csv", { type: "text/csv" }));
  return data;
};
const HEADER_WITH_PACK = "SKU,Barcode,Name TH,Name JA,Category,Price,Cost,Tax rate,Sold by weight,Low stock alert,Pack name,Pack contents,Pack price,Pack barcode,Type,Quantity,Note";
const FILE = [
  "SKU,Barcode,Name TH,Name JA,Category,Price,Cost,Tax rate,Sold by weight,Low stock alert,Type,Quantity,Note",
  "NEW-1,,ข้าวหอม,香り米,,1980,1500,8,no,5,in,24,Opening",
  "NEW-2,,หมู,豚肉,,1200,800,,yes,,in,10.5,",
].join("\n");

describe("the import actions", () => {
  it("Owner / Admin permissions: preview shows the new products; confirm creates them and writes the audit log", async () => {
    const user = await signIn(["inventory.adjust", "product.manage", "product.price.edit", "product.cost.edit"]);
    const preview = await previewStockImport(upload(FILE));
    expect(preview).toMatchObject({ status: "preview", counts: { total: 2, created: 2, ok: 2, errors: 0 } });
    if (preview.status === "preview") {
      expect(preview.rows[0]).toMatchObject({ sku: "NEW-1", isNew: true, price: 1980, name: "ข้าวหอม", before: 0, after: 24 });
    }
    expect(await products()).toEqual([]);

    expect(await applyStockImport(upload(FILE))).toMatchObject({ status: "applied", applied: 2, created: 2, unchanged: 0 });
    expect((await products()).map((p) => p.sku)).toEqual(["NEW-1", "NEW-2"]);

    const created = await rows<{ actor_id: string; entity_id: string; after_data: { sku: string; standardPrice: number; openingStock: number } }>(
      "select actor_id, entity_id, after_data from audit_logs where action = 'product.create' order by after_data->>'sku'");
    expect(created.map((c) => c.after_data.sku)).toEqual(["NEW-1", "NEW-2"]);
    expect(created[0]).toMatchObject({ actor_id: user, after_data: { standardPrice: 1980, openingStock: 24 } });
    // The cost is kept out of the general entry and logged on its own, like on the form.
    expect(JSON.stringify(created)).not.toContain("costPrice");
    const costs = await rows<{ entity_id: string; after_data: { costPrice: number } }>(
      "select entity_id, after_data from audit_logs where action = 'product.cost_update' order by after_data->>'costPrice'");
    expect(costs.map((c) => c.after_data.costPrice).sort((a, b) => a - b)).toEqual([800, 1500]);
    const [summary] = await rows<{ after_data: { created: number; applied: number } }>("select after_data from audit_logs where action = 'inventory.import'");
    expect(summary.after_data).toMatchObject({ created: 2, applied: 2 });
  });

  it("inventory.adjust alone (no product permissions) can't create products: the rows are refused and nothing is saved", async () => {
    await signIn(["inventory.adjust"]);
    const preview = await previewStockImport(upload(FILE));
    expect(preview).toMatchObject({ status: "preview", counts: { created: 0, errors: 2 } });
    if (preview.status === "preview") expect(preview.rows[0].message).toMatch(/permission/i);
    const applied = await applyStockImport(upload(FILE));
    expect(applied.status).toBe("preview");
    expect(await products()).toEqual([]);
  });

  it("without product.cost.edit nobody can create products by file (the cost is part of a new product), though stock rows still work", async () => {
    await addProduct({ sku: "OLD", stock: 5 });
    await signIn(["inventory.adjust", "product.manage", "product.price.edit"]);
    const preview = await previewStockImport(upload(FILE));
    expect(preview).toMatchObject({ status: "preview", counts: { created: 0, errors: 2 } });
    expect((await applyStockImport(upload(FILE))).status).toBe("preview");
    expect((await products()).map((p) => p.sku)).toEqual(["OLD"]);
    expect(await applyStockImport(upload("SKU,Type,Quantity,Note\nOLD,in,3,Delivery"))).toMatchObject({ status: "applied", created: 0 });
  });

  it("a new product row without a cost is refused with its own message, and a file without any cost column can't create products", async () => {
    await signIn(["inventory.adjust", "product.manage", "product.price.edit", "product.cost.edit"]);
    const noCost = FILE.replace("1980,1500,", "1980,,");
    const preview = await previewStockImport(upload(noCost));
    expect(preview).toMatchObject({ status: "preview", counts: { errors: 1, created: 1 } });
    if (preview.status === "preview") expect(preview.rows[0].message).toContain("needs a cost price");
    const noColumn = [
      "SKU,Name TH,Name JA,Price,Type,Quantity,Note",
      "NEW-9,ก,あ,100,in,1,",
    ].join("\n");
    expect(await previewStockImport(upload(noColumn))).toMatchObject({ counts: { errors: 1 } });
    expect(await products()).toEqual([]);
  });

  it("product.manage without product.price.edit can't create either (the price is part of a new product)", async () => {
    await signIn(["inventory.adjust", "product.manage"]);
    expect(await applyStockImport(upload(FILE))).toMatchObject({ status: "preview" });
    expect(await products()).toEqual([]);
  });

  it("without inventory.adjust nothing can be imported, whatever else the person may do", async () => {
    await signIn(["product.manage", "product.price.edit"]);
    expect(await previewStockImport(upload(FILE))).toMatchObject({ status: "error" });
    expect(await applyStockImport(upload(FILE))).toMatchObject({ status: "error" });
    expect(await products()).toEqual([]);
  });

  it("an old stock-only file still works exactly as before", async () => {
    await addProduct({ sku: "OLD", stock: 5 });
    await signIn(["inventory.adjust"]);
    const csv = "SKU,Type,Quantity,Note\nOLD,in,3,Delivery";
    expect(await applyStockImport(upload(csv))).toMatchObject({ status: "applied", applied: 1, created: 0 });
    expect((await products())[0]).toMatchObject({ stock: 8 });
  });
});
