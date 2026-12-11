import { describe, expect, it } from "vitest";
import type { RawRow } from "@/server/stock-import/parse";
import { type ImportProduct, indexProducts, parseType, planImport, summarize } from "@/server/stock-import/plan";
import { MAX_STOCK } from "@/server/stock/schema";

const product = (sku: string, stock: number, barcode: string | null = null, soldByWeight = false): ImportProduct => ({
  id: `id-${sku}`, sku, barcode, nameTh: `ไทย ${sku}`, nameJa: `日本 ${sku}`, standardPrice: 100, stock, soldByWeight,
});
const index = indexProducts([product("PT-1", 10, "4901"), product("PT-2", 0), product("Ab-3", 5), product("ab-3", 6), product("Solo", 1)]);

let line = 1;
const row = (patch: Partial<RawRow>): RawRow => ({ line: ++line, sku: "", barcode: "", type: "in", quantity: "1", note: "", ...patch });
const plan = (...rows: RawRow[]) => planImport(rows, index);
const one = (patch: Partial<RawRow>) => plan(row(patch))[0];

describe("type", () => {
  it.each([
    ["in", "stock_in"], ["IN", "stock_in"], ["Stock In", "stock_in"], ["stock_in", "stock_in"], ["รับเข้า", "stock_in"], ["入庫", "stock_in"],
    ["count", "adjustment"], ["Stocktake", "adjustment"], ["adjust", "adjustment"], ["นับสต็อก", "adjustment"], ["棚卸", "adjustment"], ["在庫調整", "adjustment"],
  ])("%s -> %s", (input, expected) => expect(parseType(input)).toBe(expected));

  it.each(["", "out", "sale", "remove", "?"])("%j is not a type", (input) => expect(parseType(input)).toBeNull());
});

describe("matching products", () => {
  it("matches by SKU, exactly first, then ignoring case when only one product fits", () => {
    expect(one({ sku: "PT-1" }).product?.id).toBe("id-PT-1");
    expect(one({ sku: "pt-1" }).product?.id).toBe("id-PT-1");
    expect(one({ sku: " ＰＴ－１ " }).product?.id).toBe("id-PT-1"); // full-width, spaces
    expect(one({ sku: "Ab-3" }).product?.id).toBe("id-Ab-3");
    expect(one({ sku: "AB-3" })).toMatchObject({ status: "error", message: "row_unknown_product" }); // two fit: ambiguous
  });

  it("uses the barcode only when the row has no SKU", () => {
    expect(one({ barcode: "4901" }).product?.id).toBe("id-PT-1");
    expect(one({ sku: "PT-2", barcode: "4901" }).product?.id).toBe("id-PT-2");
    expect(one({ sku: "nope", barcode: "4901" })).toMatchObject({ status: "error", message: "row_unknown_product" });
  });

  it("reports rows without a key and unknown products", () => {
    expect(one({})).toMatchObject({ status: "error", message: "row_no_product_key" });
    expect(one({ sku: "ZZZ" })).toMatchObject({ status: "error", message: "row_unknown_product", typedKey: "ZZZ" });
    expect(one({ barcode: "0000" })).toMatchObject({ status: "error", message: "row_unknown_product" });
  });

  it("allows one row per product: a second row for the same product is an error", () => {
    const result = plan(row({ sku: "PT-1" }), row({ barcode: "4901" }), row({ sku: "PT-2" }));
    expect(result.map((r) => r.status)).toEqual(["ok", "error", "ok"]);
    expect(result[1].message).toBe("row_duplicate");
  });
});

describe("stock in", () => {
  it("adds to the stock", () => {
    expect(one({ sku: "PT-1", quantity: "5" })).toMatchObject({ status: "ok", mode: "stock_in", before: 10, after: 15, quantity: 5 });
  });

  it("needs 1 or more, whole numbers only; thousands commas and full-width digits are fine", () => {
    for (const quantity of ["0", "-1", "abc", "", "1e3", "12345678", "0.000", "1.2345"]) {
      expect(one({ sku: "PT-1", quantity }), quantity).toMatchObject({ status: "error", message: "invalid_stock_quantity" });
    }
    // A decimal is a valid number, but not for a product that isn't sold by weight.
    expect(one({ sku: "PT-1", quantity: "2.5" })).toMatchObject({ status: "error", message: "whole_quantity_only" });
    expect(one({ sku: "PT-1", quantity: "1,000" }).after).toBe(1010);
    expect(one({ sku: "PT-1", quantity: "５" }).after).toBe(15);
  });

  it("a note is optional", () => {
    expect(one({ sku: "PT-1", note: "  delivery  " }).note).toBe("delivery");
    expect(one({ sku: "PT-1" }).note).toBeNull();
  });

  it("refuses a total above the limit", () => {
    const big = indexProducts([product("BIG", MAX_STOCK - 1)]);
    expect(planImport([row({ sku: "BIG", quantity: "2" })], big)[0]).toMatchObject({ status: "error", message: "stock_too_large" });
    expect(planImport([row({ sku: "BIG", quantity: "1" })], big)[0].status).toBe("ok");
  });
});

describe("counted quantity", () => {
  it("sets the stock, up or down, to zero too, and needs a note", () => {
    expect(one({ sku: "PT-1", type: "count", quantity: "4", note: "recount" })).toMatchObject({ status: "ok", before: 10, after: 4 });
    expect(one({ sku: "PT-2", type: "count", quantity: "9", note: "found" })).toMatchObject({ status: "ok", before: 0, after: 9 });
    expect(one({ sku: "PT-1", type: "count", quantity: "0", note: "spoiled" })).toMatchObject({ status: "ok", after: 0 });
    expect(one({ sku: "PT-1", type: "count", quantity: "4" })).toMatchObject({ status: "error", message: "note_required" });
  });

  it("the same number as now is not an error, it is skipped", () => {
    expect(one({ sku: "PT-1", type: "count", quantity: "10", note: "same" })).toMatchObject({ status: "unchanged", message: "row_unchanged" });
  });

  it("rejects negatives and decimals", () => {
    expect(one({ sku: "PT-1", type: "count", quantity: "-1", note: "x" })).toMatchObject({ message: "invalid_quantity" });
    expect(one({ sku: "PT-1", type: "count", quantity: "1.5", note: "x" })).toMatchObject({ message: "whole_quantity_only" });
    expect(one({ sku: "PT-1", type: "count", quantity: "1.5555", note: "x" })).toMatchObject({ message: "invalid_quantity" });
  });
});

describe("products sold by weight", () => {
  const weighed = indexProducts([product("KG-1", 2.5, null, true)]);
  const plan1 = (patch: Partial<RawRow>) => planImport([row(patch)], weighed)[0];

  it("accept decimals in stock in and in counted quantities, without floating point noise", () => {
    expect(plan1({ sku: "KG-1", quantity: "0.786" })).toMatchObject({ status: "ok", before: 2.5, after: 3.286 });
    expect(plan1({ sku: "KG-1", quantity: "0.1" }).after).toBe(2.6);
    expect(plan1({ sku: "KG-1", type: "count", quantity: "1.25", note: "weighed" })).toMatchObject({ status: "ok", after: 1.25 });
  });

  it("still refuse more than 3 decimals, zero and negatives", () => {
    expect(plan1({ sku: "KG-1", quantity: "0.0001" })).toMatchObject({ message: "invalid_stock_quantity" });
    expect(plan1({ sku: "KG-1", quantity: "-0.5" })).toMatchObject({ message: "invalid_stock_quantity" });
  });

  it("the same number as now is skipped", () => {
    expect(plan1({ sku: "KG-1", type: "count", quantity: "2.500", note: "same" })).toMatchObject({ status: "unchanged" });
  });
});

describe("other row problems", () => {
  it("an unknown type, and a note over 500 characters", () => {
    expect(one({ sku: "PT-1", type: "sale" })).toMatchObject({ status: "error", message: "row_type_invalid" });
    expect(one({ sku: "PT-1", type: "" })).toMatchObject({ status: "error", message: "row_type_invalid" });
    expect(one({ sku: "PT-1", note: "x".repeat(501) })).toMatchObject({ status: "error", message: "too_long" });
  });

  it("summarizes the counts", () => {
    const result = plan(row({ sku: "PT-1" }), row({ sku: "PT-2", type: "count", quantity: "0", note: "n" }), row({ sku: "zzz" }));
    expect(summarize(result)).toEqual({ total: 3, created: 0, ok: 1, unchanged: 1, errors: 1 });
  });
});

describe("creating products", () => {
  const context = {
    canCreate: true,
    taxRates: [
      { id: "tax-8", ratePercentage: 8, isDefault: true },
      { id: "tax-10", ratePercentage: 10, isDefault: false },
    ],
    categories: [{ id: "cat-rice", nameTh: "ข้าว", nameJa: "米" }, { id: "cat-meat", nameTh: "เนื้อ", nameJa: "肉" }],
  };
  const make = (patch: Partial<RawRow>): RawRow =>
    row({ sku: "NEW-1", nameTh: "สินค้าใหม่", nameJa: "新商品", price: "1980", cost: "1500", quantity: "24", ...patch });
  const create = (...rows: RawRow[]) => planImport(rows, index, context);
  const first = (patch: Partial<RawRow> = {}) => create(make(patch))[0];

  it("a SKU the shop doesn't have, with names and a price, becomes a new product with opening stock", () => {
    expect(first()).toMatchObject({
      status: "ok", product: null, mode: "stock_in", before: 0, after: 24, quantity: 24,
      newProduct: {
        sku: "NEW-1", barcode: null, nameTh: "สินค้าใหม่", nameJa: "新商品", categoryId: null,
        taxRateId: "tax-8", standardPrice: 1980, costPrice: 1500, soldByWeight: false, lowStockThreshold: 0,
      },
    });
  });

  it("the SKU is stored in capitals, like the Add product form", () => {
    expect(first({ sku: "pt-new/1" }).newProduct?.sku).toBe("PT-NEW/1");
  });

  it("an empty quantity and an empty type are fine: the product starts with no stock", () => {
    expect(first({ quantity: "", type: "" })).toMatchObject({ status: "ok", after: 0, quantity: 0, mode: null });
    expect(first({ quantity: "0" })).toMatchObject({ status: "ok", after: 0 });
  });

  it("reads the optional columns: category (Thai or Japanese name), tax rate, weight, low-stock alert, barcode", () => {
    expect(first({ category: "ข้าว", taxRate: "10%", soldByWeight: "yes", lowStock: "5", barcode: "4905555555555", quantity: "10.5" }).newProduct).toMatchObject({
      categoryId: "cat-rice", taxRateId: "tax-10", soldByWeight: true, lowStockThreshold: 5, barcode: "4905555555555",
    });
    expect(first({ category: " 肉 " }).newProduct?.categoryId).toBe("cat-meat");
    expect(first({ taxRate: "８" }).newProduct?.taxRateId).toBe("tax-8");
    expect(first({ soldByWeight: "はい", quantity: "0.786" })).toMatchObject({ status: "ok", after: 0.786 });
    expect(first({ price: "¥1,980" }).newProduct?.standardPrice).toBe(1980);
  });

  it.each([
    ["no names", { nameTh: "", nameJa: "" }, "row_names_required"],
    ["only a Thai name", { nameJa: "" }, "row_names_required"],
    ["no price", { price: "" }, "invalid_price"],
    ["price 0", { price: "0" }, "invalid_price"],
    ["a decimal price", { price: "19.5" }, "invalid_price"],
    ["a negative price", { price: "-5" }, "invalid_price"],
    ["a SKU with spaces", { sku: "NEW 1" }, "invalid_sku"],
    ["a SKU that is too long", { sku: "X".repeat(41) }, "too_long"],
    ["a name that is too long", { nameTh: "ก".repeat(201) }, "too_long"],
    ["a barcode with symbols", { barcode: "49-01" }, "invalid_barcode"],
    ["a barcode already used", { barcode: "4901" }, "duplicate_barcode"],
    ["an unknown tax rate", { taxRate: "5" }, "row_tax_rate_unknown"],
    ["a tax rate that is not a number", { taxRate: "high" }, "row_tax_rate_unknown"],
    ["an unknown category", { category: "Drinks" }, "row_category_unknown"],
    ["a weight answer that is not yes or no", { soldByWeight: "maybe" }, "row_flag_invalid"],
    ["a decimal low-stock alert", { lowStock: "2.5" }, "invalid_quantity"],
    ["a bad type", { type: "out" }, "row_type_invalid"],
    ["a bad quantity", { quantity: "abc" }, "invalid_quantity"],
    ["a negative quantity", { quantity: "-3" }, "invalid_quantity"],
    ["decimals for a product not sold by weight", { quantity: "1.5" }, "whole_quantity_only"],
    ["a very long note", { note: "x".repeat(501) }, "too_long"],
  ] as [string, Partial<RawRow>, string][])("refuses %s", (_name, patch, message) => {
    expect(first(patch)).toMatchObject({ status: "error", message, newProduct: null });
  });

  it("a SKU that differs only in letter case from an existing one is that product, never a new one", () => {
    expect(create(row({ sku: "pt-2", quantity: "4" }))[0]).toMatchObject({ status: "ok", newProduct: null, product: { id: "id-PT-2" }, before: 0, after: 4 });
    // Two existing products differ only by case: ambiguous, so no new product either.
    expect(first({ sku: "AB-3" })).toMatchObject({ status: "error", message: "row_unknown_product" });
  });

  it("a new product needs a cost price (0 is fine for gifts); ¥ and commas are tidied", () => {
    expect(first({ cost: "" })).toMatchObject({ status: "error", message: "row_cost_required", newProduct: null });
    expect(first({ cost: "   " })).toMatchObject({ status: "error", message: "row_cost_required" });
    for (const bad of ["abc", "-5", "12.5", "123456789"]) expect(first({ cost: bad }), bad).toMatchObject({ status: "error", message: "invalid_cost" });
    expect(first({ cost: "0" })).toMatchObject({ status: "ok", newProduct: { costPrice: 0 } });
    expect(first({ cost: "¥1,500" })).toMatchObject({ status: "ok", newProduct: { costPrice: 1500 } });
    // A file with no cost column at all can't create products.
    const withoutCost: Partial<RawRow> = make({});
    delete withoutCost.cost;
    expect(create(withoutCost as RawRow)[0]).toMatchObject({ status: "error", message: "row_cost_required" });
  });

  it("a SKU the shop has, with empty names and price (or the very same ones), only changes the stock", () => {
    expect(create(row({ sku: "PT-1", quantity: "5" }))[0]).toMatchObject({ status: "ok", newProduct: null, before: 10, after: 15 });
    expect(create(row({ sku: "PT-1", quantity: "5", nameTh: "ไทย PT-1", nameJa: " 日本 PT-1 ", price: "¥100", category: "anything", taxRate: "10", soldByWeight: "yes" }))[0]).toMatchObject({
      status: "ok", newProduct: null, before: 10, after: 15,
    });
  });

  it.each([
    ["a different Thai name", { nameTh: "แหนม" }],
    ["a different Japanese name", { nameJa: "ネーム" }],
    ["a different price", { price: "1122" }],
    ["a price that is not a number", { price: "abc" }],
  ] as [string, Partial<RawRow>][])("a SKU that belongs to another product (%s) is refused, so no other product's stock is changed by mistake", (_name, patch) => {
    expect(create(row({ sku: "PT-1", type: "count", quantity: "37", note: "Counted", ...patch }))[0]).toMatchObject({
      status: "error", message: "row_sku_taken", product: { id: "id-PT-1" },
    });
  });

  it("the same new SKU or barcode twice in the file is refused the second time", () => {
    const result = create(make({ barcode: "4906666666666" }), make({ sku: "new-1" }), make({ sku: "NEW-2", barcode: "4906666666666" }));
    expect(result.map((r) => [r.status, r.message])).toEqual([["ok", null], ["error", "row_duplicate"], ["error", "duplicate_barcode"]]);
  });

  it("an unknown SKU without names or price is still just an unknown product", () => {
    expect(create(row({ sku: "ZZZ" }))[0]).toMatchObject({ status: "error", message: "row_unknown_product" });
    expect(create(row({ barcode: "0000", nameTh: "x", nameJa: "y", price: "5" }))[0]).toMatchObject({ status: "error", message: "row_unknown_product" });
  });

  it("without permission to create, a new product is refused but stock rows still work", () => {
    const result = planImport([make({}), row({ sku: "PT-1", quantity: "1" })], index, { ...context, canCreate: false });
    expect(result.map((r) => [r.status, r.message])).toEqual([["error", "no_permission"], ["ok", null]]);
  });

  it("without any context (stock-only use) nothing is ever created", () => {
    expect(planImport([make({})], index)[0]).toMatchObject({ status: "error", message: "row_unknown_product" });
  });

  it("counts new products in the summary", () => {
    expect(summarize(create(make({}), make({ sku: "NEW-2" }), row({ sku: "PT-1" }), make({ sku: "NEW-3", price: "" })))).toEqual({
      total: 4, created: 2, ok: 3, unchanged: 0, errors: 1,
    });
  });
});
