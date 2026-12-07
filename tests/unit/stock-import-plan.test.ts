import { describe, expect, it } from "vitest";
import type { RawRow } from "@/server/stock-import/parse";
import { type ImportProduct, indexProducts, parseType, planImport, summarize } from "@/server/stock-import/plan";
import { MAX_STOCK } from "@/server/stock/schema";

const product = (sku: string, stock: number, barcode: string | null = null): ImportProduct => ({
  id: `id-${sku}`, sku, barcode, nameTh: `ไทย ${sku}`, nameJa: `日本 ${sku}`, stock,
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
    for (const quantity of ["0", "-1", "2.5", "abc", "", "1e3", "12345678"]) {
      expect(one({ sku: "PT-1", quantity }), quantity).toMatchObject({ status: "error", message: "invalid_stock_quantity" });
    }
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
    expect(one({ sku: "PT-1", type: "count", quantity: "1.5", note: "x" })).toMatchObject({ message: "invalid_quantity" });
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
    expect(summarize(result)).toEqual({ total: 3, ok: 1, unchanged: 1, errors: 1 });
  });
});
