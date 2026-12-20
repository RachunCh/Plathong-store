import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDatabase, rows, run } from "../support/db-helpers";
import { addGroup, addPack, addProduct, addUser } from "../support/fixtures";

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

import { applyPriceUpdate, previewPriceUpdate } from "@/server/price-update/actions";
import { loadPriceExport, priceExportCsv, priceExportXlsx } from "@/server/price-update/export";
import { PRICE_HEADERS, groupHeader, packGroupHeader } from "@/server/price-update/columns";
import ExcelJS from "exceljs";

const ALL = ["product.price.edit", "product.cost.edit", "product.cost.view", "product.manage"];
async function signIn(permissions: string[]) {
  const { id } = await addUser({ role: "staff" });
  session.user = {
    id, displayName: "Editor", preferredLanguage: "th",
    role: { code: "staff", nameTh: "พนักงาน", nameJa: "スタッフ" }, permissions: new Set(permissions),
  };
  return id;
}
beforeEach(async () => {
  await resetDatabase();
  session.user = null;
});

const upload = (csv: string, name = "prices.csv") => {
  const data = new FormData();
  data.set("file", new File([csv], name, { type: "text/csv" }));
  return data;
};
const csv = (header: string[], ...lines: string[][]) => [header, ...lines].map((line) => line.join(",")).join("\n");
const H = PRICE_HEADERS;

const product = async (sku: string) =>
  (await rows<{ price: number; cost: number | null; rate: number }>(
    "select p.standard_price price, p.cost_price cost, t.rate_percentage::float rate from products p join tax_rates t on t.id = p.tax_rate_id where p.sku = $1",
    [sku],
  ))[0];

describe("updating prices from a file", () => {
  it("changes the filled cells only, and an empty cell keeps the price (the use case: a new tax rate)", async () => {
    await signIn(ALL);
    await addProduct({ sku: "A-1", price: 100, cost: 60, taxPercentage: 8 });
    await addProduct({ sku: "B-2", price: 200, cost: 90, taxPercentage: 8 });
    const file = csv([H.sku, H.taxRate, H.price, H.cost], ["A-1", "10", "110", ""], ["B-2", "", "", "95"]);

    const preview = await previewPriceUpdate(upload(file));
    expect(preview).toMatchObject({ status: "preview", counts: { total: 2, ok: 2, unchanged: 0, errors: 0 } });
    // The preview saved nothing.
    expect(await product("A-1")).toEqual({ price: 100, cost: 60, rate: 8 });

    expect(await applyPriceUpdate(upload(file))).toMatchObject({ status: "applied", applied: 2, unchanged: 0 });
    expect(await product("A-1")).toEqual({ price: 110, cost: 60, rate: 10 });
    expect(await product("B-2")).toEqual({ price: 200, cost: 95, rate: 8 });
  });

  it("sets pack prices and group prices (a new one is added, an old one replaced) and leaves the rest of the product alone", async () => {
    await signIn(ALL);
    const id = await addProduct({ sku: "A-1", price: 100, stock: 7, barcode: "49001" });
    await addPack({ productId: id, contents: 10, price: 900 });
    const wholesale = await addGroup("Wholesale");
    const vip = await addGroup("VIP (gold)");
    await run("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$2,80)", [id, wholesale]);

    const packId = (await rows<{ id: string }>("select id from product_packs where product_id = $1", [id]))[0].id;
    await run("insert into product_pack_group_prices (pack_id, customer_group_id, price) values ($1,$2,800)", [packId, wholesale]);
    const file = csv([H.sku, H.packPrice, groupHeader("Wholesale"), groupHeader("VIP (gold)"), packGroupHeader("Wholesale"), packGroupHeader("VIP (gold)")], ["A-1", "950", "85", "70", "820", "790"]);
    expect(await applyPriceUpdate(upload(file))).toMatchObject({ status: "applied", applied: 1 });

    expect((await rows<{ price: number }>("select price from product_packs where product_id = $1", [id]))[0].price).toBe(950);
    const groups = await rows<{ customer_group_id: string; price: number }>("select customer_group_id, price from product_group_prices where product_id = $1", [id]);
    expect(Object.fromEntries(groups.map((entry) => [entry.customer_group_id, entry.price]))).toEqual({ [wholesale]: 85, [vip]: 70 });
    const packGroups = await rows<{ customer_group_id: string; price: number }>("select customer_group_id, price from product_pack_group_prices where pack_id = $1", [packId]);
    expect(Object.fromEntries(packGroups.map((entry) => [entry.customer_group_id, entry.price]))).toEqual({ [wholesale]: 820, [vip]: 790 });
    const [other] = await rows<{ stock: number; barcode: string }>("select stock_quantity::float stock, barcode from products where id = $1", [id]);
    expect(other).toEqual({ stock: 7, barcode: "49001" });
  });

  it("saves nothing when any row has a problem, and says which one", async () => {
    await signIn(ALL);
    await addProduct({ sku: "A-1", price: 100 });
    await addProduct({ sku: "B-2", price: 200 });
    const file = csv([H.sku, H.price], ["A-1", "150"], ["B-2", "0"], ["NOPE", "5"]);

    const result = await applyPriceUpdate(upload(file));
    expect(result).toMatchObject({ status: "preview", counts: { errors: 2, ok: 1 } });
    if (result.status !== "preview") throw new Error("preview");
    expect(result.rows.map((row) => row.status)).toEqual(["ok", "error", "error"]);
    expect((await product("A-1")).price).toBe(100);
    expect(await rows("select 1 from audit_logs where action like 'product.%'")).toHaveLength(0);
  });

  it("refuses a pack group price for a product without a pack, and saves nothing", async () => {
    await signIn(ALL);
    await addProduct({ sku: "A-1", price: 100 });
    await addGroup("Wholesale");
    const result = await applyPriceUpdate(upload(csv([H.sku, H.price, packGroupHeader("Wholesale")], ["A-1", "150", "90"])));
    expect(result).toMatchObject({ status: "preview", counts: { errors: 1 } });
    expect((await product("A-1")).price).toBe(100);
  });

  it("rejects an inactive product like an unknown one", async () => {
    await signIn(ALL);
    await addProduct({ sku: "OLD-1", price: 100, active: false });
    const result = await previewPriceUpdate(upload(csv([H.sku, H.price], ["OLD-1", "150"])));
    expect(result).toMatchObject({ status: "preview", counts: { errors: 1 } });
  });

  it("refuses a group column that doesn't exist, naming it, and a tax rate that isn't active", async () => {
    await signIn(ALL);
    await addProduct({ sku: "A-1" });
    const group = await previewPriceUpdate(upload(csv([H.sku, groupHeader("Ghost")], ["A-1", "5"])));
    expect(group).toMatchObject({ status: "error" });
    expect(group.status === "error" && group.message).toContain("ghost");
    await run("update tax_rates set is_active = false where rate_percentage = 10");
    expect(await previewPriceUpdate(upload(csv([H.sku, H.taxRate], ["A-1", "10"])))).toMatchObject({ status: "preview", counts: { errors: 1 } });
  });

  it("writes an audit entry per product (cost on its own) and one for the file, and no cost in the general entry", async () => {
    const actor = await signIn(ALL);
    await addProduct({ sku: "A-1", price: 100, cost: 60, nameTh: "ข้าว" });
    await applyPriceUpdate(upload(csv([H.sku, H.price, H.cost], ["A-1", "120", "70"]), "spring.csv"));

    const logs = await rows<{ action: string; actor_id: string; before_data: Record<string, unknown> | null; after_data: Record<string, unknown> }>(
      "select action, actor_id, before_data, after_data from audit_logs order by action",
    );
    expect(logs.map((log) => log.action)).toEqual(["product.cost_update", "product.price_import", "product.price_update"]);
    expect(logs.every((log) => log.actor_id === actor)).toBe(true);
    const price = logs.find((log) => log.action === "product.price_update")!;
    expect(price.before_data).toEqual({ sku: "A-1", nameTh: "ข้าว", standardPrice: 100 });
    expect(price.after_data).toEqual({ sku: "A-1", nameTh: "ข้าว", standardPrice: 120 });
    expect(logs.find((log) => log.action === "product.cost_update")!.after_data).toMatchObject({ costPrice: 70 });
    expect(logs.find((log) => log.action === "product.price_import")!.after_data).toEqual({ fileName: "spring.csv", rows: 1, updated: 1, unchanged: 0 });
  });

  it("says nothing changed when every row already has these prices", async () => {
    await signIn(ALL);
    await addProduct({ sku: "A-1", price: 100 });
    const file = csv([H.sku, H.price], ["A-1", "100"]);
    expect(await previewPriceUpdate(upload(file))).toMatchObject({ status: "preview", counts: { ok: 0, unchanged: 1 } });
    expect(await applyPriceUpdate(upload(file))).toMatchObject({ status: "error" });
    expect(await rows("select 1 from audit_logs")).toHaveLength(0);
  });

  it("needs the permission to edit prices", async () => {
    await signIn(["product.manage"]);
    await addProduct({ sku: "A-1", price: 100 });
    expect(await applyPriceUpdate(upload(csv([H.sku, H.price], ["A-1", "5"])))).toMatchObject({ status: "error" });
    expect((await product("A-1")).price).toBe(100);
  });

  it("refuses a cost column without the cost permission, and a tax column without product.manage", async () => {
    await signIn(["product.price.edit", "product.cost.view"]);
    await addProduct({ sku: "A-1", price: 100, cost: 60 });
    expect(await applyPriceUpdate(upload(csv([H.sku, H.cost], ["A-1", "1"])))).toMatchObject({ status: "error" });
    expect(await applyPriceUpdate(upload(csv([H.sku, H.taxRate], ["A-1", "10"])))).toMatchObject({ status: "error" });
    expect(await product("A-1")).toEqual({ price: 100, cost: 60, rate: 8 });
    // Plain prices are fine.
    expect(await applyPriceUpdate(upload(csv([H.sku, H.price], ["A-1", "130"])))).toMatchObject({ status: "applied" });
  });

  it("doesn't show the cost in the preview of a file the person can't import", async () => {
    await signIn(["product.price.edit"]);
    await addProduct({ sku: "A-1", cost: 60 });
    const result = await previewPriceUpdate(upload(csv([H.sku, H.cost], ["A-1", "1"])));
    expect(result.status).toBe("error");
    expect(JSON.stringify(result)).not.toContain("60");
  });
});

describe("the price file export", () => {
  it("has the active products with tax rate, price, cost, pack and group prices, and no stock", async () => {
    const id = await addProduct({ sku: "B-2", price: 200, cost: 90, stock: 33, taxPercentage: 10, nameTh: "ข", nameJa: "い" });
    await addProduct({ sku: "A-1", price: 100 });
    await addProduct({ sku: "Z-9", active: false });
    await addPack({ productId: id, contents: 5, price: 950 });
    const group = await addGroup("Wholesale");
    await run("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$2,150)", [id, group]);

    const packId = (await rows<{ id: string }>("select id from product_packs where product_id = $1", [id]))[0].id;
    await run("insert into product_pack_group_prices (pack_id, customer_group_id, price) values ($1,$2,880)", [packId, group]);

    const data = await loadPriceExport({ cost: true, tax: true });

    expect(data.headers).toEqual([H.sku, H.nameTh, H.nameJa, H.taxRate, H.price, H.cost, H.packPrice, groupHeader("Wholesale"), packGroupHeader("Wholesale")]);
    expect(data.rows).toEqual([
      ["A-1", expect.any(String), expect.any(String), 8, 100, null, null, null, null],
      ["B-2", "ข", "い", 10, 200, 90, 950, 150, 880],
    ]);
    expect(JSON.stringify(data)).not.toContain("33");
  });

  it("leaves the cost and tax columns out for a person who couldn't import them", async () => {
    await addProduct({ sku: "A-1", cost: 60 });
    const data = await loadPriceExport({ cost: false, tax: false });
    expect(data.headers).toEqual([H.sku, H.nameTh, H.nameJa, H.price, H.packPrice]);
    expect(data.rows[0]).not.toContain(60);
  });

  it("comes back through the update unchanged, as csv and as xlsx (a round trip changes nothing)", async () => {
    await signIn(ALL);
    const id = await addProduct({ sku: "A-1", price: 1980, cost: 1500, nameTh: "=cmd|' /C calc'!A0", taxPercentage: 10 });
    await addPack({ productId: id, contents: 4, price: 7500 });
    const group = await addGroup("Wholesale (A)");
    await run("insert into product_group_prices (product_id, customer_group_id, price) values ($1,$2,1700)", [id, group]);
    const packId = (await rows<{ id: string }>("select id from product_packs where product_id = $1", [id]))[0].id;
    await run("insert into product_pack_group_prices (pack_id, customer_group_id, price) values ($1,$2,7000)", [packId, group]);

    const data = await loadPriceExport({ cost: true, tax: true });
    const text = priceExportCsv(data);
    expect(text).toContain(`"'=cmd`);
    const form = new FormData();
    form.set("file", new File([text], "round.csv"));
    expect(await previewPriceUpdate(form)).toMatchObject({ status: "preview", counts: { total: 1, ok: 0, unchanged: 1, errors: 0 } });

    const xlsx = new FormData();
    xlsx.set("file", new File([await priceExportXlsx(data)], "round.xlsx"));
    expect(await previewPriceUpdate(xlsx)).toMatchObject({ status: "preview", counts: { total: 1, ok: 0, unchanged: 1, errors: 0 } });

    const book = new ExcelJS.Workbook();
    await book.xlsx.load(await priceExportXlsx(data));
    // Numbers are real numbers in the sheet, and the update reads the first sheet (the second is the help).
    expect(book.worksheets[0].getRow(2).getCell(4).value).toBe(10);
    expect(book.worksheets[0].getRow(2).getCell(5).value).toBe(1980);
    expect(book.worksheets.map((sheet) => sheet.name)).toHaveLength(2);
  });
});
