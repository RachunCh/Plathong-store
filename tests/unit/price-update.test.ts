import { describe, expect, it } from "vitest";
import { PRICE_HEADERS, groupHeader, packGroupHeader } from "@/server/price-update/columns";
import { gridToPriceRows, groupOfHeader, packGroupOfHeader } from "@/server/price-update/parse";
import { type PriceContext, type PriceProduct, planPriceUpdate, unknownGroups } from "@/server/price-update/plan";

const HEAD = [PRICE_HEADERS.sku, PRICE_HEADERS.nameTh, PRICE_HEADERS.nameJa, PRICE_HEADERS.taxRate, PRICE_HEADERS.price, PRICE_HEADERS.cost, PRICE_HEADERS.packPrice, groupHeader("Wholesale (A)"), packGroupHeader("Wholesale (A)")];

describe("reading the price file", () => {
  it("finds the SKU, the price columns and one column per customer group, even with brackets in the group name", () => {
    const parsed = gridToPriceRows([HEAD, ["A-1", "ก", "あ", "10", "1,980", "", "5000", "1500", "4000"]]);
    expect(parsed.ok && parsed.file).toMatchObject({
      has: { taxRate: true, price: true, cost: true, packPrice: true },
      groups: ["wholesale (a)"],
      rows: [{ line: 2, sku: "A-1", taxRate: "10", price: "1,980", cost: "", packPrice: "5000", groupPrices: { "wholesale (a)": "1500" }, packGroupPrices: { "wholesale (a)": "4000" } }],
      packGroups: ["wholesale (a)"],
    });
  });

  it("only reads the columns the file has, so a missing column is left alone", () => {
    const parsed = gridToPriceRows([[PRICE_HEADERS.sku, PRICE_HEADERS.price], ["A-1", "300"]]);
    expect(parsed.ok && parsed.file.has).toEqual({ taxRate: false, price: true, cost: false, packPrice: false });
  });

  it("refuses a file without a SKU column, or with nothing to change, or without rows", () => {
    expect(gridToPriceRows([[PRICE_HEADERS.price], ["300"]])).toEqual({ ok: false, error: "price_update_missing_sku" });
    expect(gridToPriceRows([[PRICE_HEADERS.sku, PRICE_HEADERS.nameTh], ["A-1", "x"]])).toEqual({ ok: false, error: "price_update_no_columns" });
    expect(gridToPriceRows([[PRICE_HEADERS.sku, PRICE_HEADERS.price]])).toEqual({ ok: false, error: "import_empty" });
  });

  it("reads a group header in every spelling", () => {
    expect(groupOfHeader(groupHeader("VIP"))).toBe("vip");
    expect(groupOfHeader("Group price: VIP")).toBe("vip");
    expect(groupOfHeader("（Group price: VIP）")).toBe("vip");
    expect(groupOfHeader(PRICE_HEADERS.price)).toBeNull();
    // A pack group column is never taken for a product group column.
    expect(packGroupOfHeader(packGroupHeader("VIP"))).toBe("vip");
    expect(groupOfHeader(packGroupHeader("VIP"))).toBeNull();
    expect(packGroupOfHeader(groupHeader("VIP"))).toBeNull();
  });
});

const context: PriceContext = {
  taxRates: [{ id: "t8", ratePercentage: 8 }, { id: "t10", ratePercentage: 10 }],
  allTaxRates: [{ id: "t8", ratePercentage: 8 }, { id: "t10", ratePercentage: 10 }, { id: "t5", ratePercentage: 5 }],
  groups: [{ id: "g1", name: "Wholesale (A)" }],
};
const product = (patch: Partial<PriceProduct> = {}): PriceProduct => ({
  id: "p1", sku: "A-1", nameTh: "ก", nameJa: "あ", taxRateId: "t8", standardPrice: 100, costPrice: 60, pack: { id: "k1", price: 900, groupPrices: new Map([["g1", 800]]) }, groupPrices: new Map([["g1", 90]]), ...patch,
});
const plan = (cells: Record<string, string>, p: PriceProduct | null = product(), extra: Partial<PriceContext> = {}) => {
  const grid = [HEAD, ["A-1", "", "", cells.tax ?? "", cells.price ?? "", cells.cost ?? "", cells.pack ?? "", cells.group ?? "", cells.packGroup ?? ""]];
  const parsed = gridToPriceRows(grid);
  if (!parsed.ok) throw new Error(parsed.error);
  return planPriceUpdate(parsed.file, new Map(p ? [["a-1", p]] : []), { ...context, ...extra })[0];
};

describe("planning a price update", () => {
  it("changes only the filled cells, and an empty cell leaves that price alone", () => {
    const row = plan({ tax: "10", price: "¥1,980" });
    expect(row.status).toBe("ok");
    expect(row.changes).toEqual([
      { field: "taxRate", before: 8, after: 10, taxRateId: "t10" },
      { field: "price", before: 100, after: 1980 },
    ]);
  });

  it("changes cost, pack price and group price, and sets a group price that wasn't there", () => {
    expect(plan({ cost: "0", pack: "950", group: "120" }).changes.map((change) => change.field)).toEqual(["cost", "packPrice", "groupPrice"]);
    const fresh = plan({ group: "70" }, product({ groupPrices: new Map() }));
    expect(fresh.changes).toEqual([{ field: "groupPrice", group: "Wholesale (A)", groupId: "g1", before: null, after: 70 }]);
  });

  it("changes a pack's group price, adds one that wasn't there, and needs a pack and a positive whole price", () => {
    expect(plan({ packGroup: "850" }).changes).toEqual([{ field: "packGroupPrice", group: "Wholesale (A)", groupId: "g1", packId: "k1", before: 800, after: 850 }]);
    expect(plan({ packGroup: "850" }, product({ pack: { id: "k1", price: 900, groupPrices: new Map() } })).changes).toMatchObject([{ before: null, after: 850 }]);
    expect(plan({ packGroup: "850" }, product({ pack: null }))).toMatchObject({ status: "error", message: "price_update_no_pack" });
    expect(plan({ packGroup: "0" })).toMatchObject({ status: "error", message: "invalid_price" });
  });

  it("calls a row with the same values unchanged", () => {
    expect(plan({ tax: "8%", price: "100", cost: "60", pack: "900", group: "90", packGroup: "800" })).toMatchObject({ status: "unchanged", message: "price_update_unchanged" });
  });

  it("refuses bad prices: zero, decimals, text, negative", () => {
    for (const price of ["0", "99.5", "abc", "-5", "123456789"]) expect(plan({ price })).toMatchObject({ status: "error", message: "invalid_price" });
    expect(plan({ cost: "-1" })).toMatchObject({ status: "error", message: "invalid_cost" });
    expect(plan({ group: "0" })).toMatchObject({ status: "error", message: "invalid_price" });
  });

  it("refuses a tax rate that is not active, and a pack price for a product without a pack", () => {
    expect(plan({ tax: "5" })).toMatchObject({ status: "error", message: "row_tax_rate_unknown" });
    expect(plan({ tax: "abc" })).toMatchObject({ status: "error", message: "row_tax_rate_unknown" });
    expect(plan({ pack: "500" }, product({ pack: null }))).toMatchObject({ status: "error", message: "price_update_no_pack" });
  });

  it("refuses an unknown or empty SKU and a SKU twice", () => {
    expect(plan({ price: "5" }, null)).toMatchObject({ status: "error", message: "row_unknown_product" });
    const parsed = gridToPriceRows([HEAD, ["A-1", "", "", "", "5", "", "", ""], ["a-1", "", "", "", "6", "", "", ""], ["", "", "", "", "6", "", "", ""]]);
    if (!parsed.ok) throw new Error("file");
    const rows = planPriceUpdate(parsed.file, new Map([["a-1", product()]]), context);
    expect(rows.map((row) => row.message)).toEqual([null, "row_duplicate", "row_no_product_key"]);
  });

  it("spots a group column the system doesn't have", () => {
    const parsed = gridToPriceRows([[PRICE_HEADERS.sku, groupHeader("Nobody")], ["A-1", "5"]]);
    if (!parsed.ok) throw new Error("file");
    expect(unknownGroups(parsed.file, context)).toEqual(["nobody"]);
    const packed = gridToPriceRows([[PRICE_HEADERS.sku, packGroupHeader("Nobody")], ["A-1", "5"]]);
    if (!packed.ok) throw new Error("file");
    expect(unknownGroups(packed.file, context)).toEqual(["nobody"]);
  });
});
