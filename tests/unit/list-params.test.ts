import { describe, expect, it } from "vitest";
import { parseCustomerFilter } from "@/server/customers/filter";
import { parseProductFilter } from "@/server/products/filter";
import { cleanPage } from "@/server/row-chunk";

const UUID = "5b0a1f0e-1d6c-4c1b-8a39-0d2f3a4b5c6d";

describe("product list filters from the browser", () => {
  it("accepts known values", () => {
    expect(parseProductFilter({ q: "milk", category: UUID, status: "active", stock: "refill" }, 3)).toEqual({
      q: "milk", categoryId: UUID, status: "active", stock: "refill", page: 3,
    });
  });

  it("turns anything unknown into 'all' / no category and caps the search text", () => {
    const filter = parseProductFilter({ q: "x".repeat(500), category: "'; drop table", status: "weird", stock: "??" });
    expect(filter).toMatchObject({ categoryId: null, status: "all", stock: "all", page: 1 });
    expect(filter.q).toHaveLength(100);
  });

  it("copes with missing or non-string values", () => {
    expect(parseProductFilter({})).toMatchObject({ q: "", categoryId: null, status: "all", stock: "all" });
    expect(parseProductFilter({ q: 5 as never, status: null as never })).toMatchObject({ q: "5", status: "all" });
  });
});

describe("customer list filters from the browser", () => {
  it("accepts known values and rejects the rest", () => {
    expect(parseCustomerFilter({ q: "a", group: UUID, status: "inactive" })).toMatchObject({ groupId: UUID, status: "inactive" });
    expect(parseCustomerFilter({ group: "nope", status: "zzz" })).toMatchObject({ groupId: null, status: "all" });
  });
});

describe("the page number sent by the browser", () => {
  it.each([[2, 2], [1, 1], [10000, 10000], [0, 1], [-3, 1], [2.5, 1], ["7", 7], ["abc", 1], [10001, 1], [NaN, 1], [undefined, 1]])(
    "%s -> %s",
    (input, expected) => expect(cleanPage(input)).toBe(expected),
  );
});
