import { describe, expect, it } from "vitest";
import {
  categorySchema,
  openingQuantitySchema,
  parseGroupPrices,
  productSchema,
} from "@/server/products/schema";

const TAX_ID = "11111111-1111-4111-8111-111111111111";
const valid = {
  sku: "pt-000001",
  barcode: "",
  nameTh: "ลูกชิ้น",
  nameJa: "団子",
  categoryId: "",
  taxRateId: TAX_ID,
  standardPrice: "200",
  costPrice: "120",
  lowStockThreshold: "5",
  isActive: true,
};
const parse = (patch: Record<string, unknown> = {}) =>
  productSchema.safeParse({ ...valid, ...patch });
const firstMessage = (patch: Record<string, unknown>) => {
  const result = parse(patch);
  return result.success ? null : result.error.issues[0].message;
};

describe("productSchema", () => {
  it("accepts a normal product and uppercases the SKU", () => {
    const result = parse();
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.sku).toBe("PT-000001");
      expect(result.data.standardPrice).toBe(200);
      expect(result.data.lowStockThreshold).toBe(5);
      expect(result.data.barcode).toBeNull();
      expect(result.data.categoryId).toBeNull();
      expect(result.data.costPrice).toBe(120);
    }
  });

  it.each(["0", "-5", "12.5", "abc", "", "123456789"])(
    "rejects the standard price %j (whole yen above 0, at most 8 digits)",
    (price) => {
      expect(firstMessage({ standardPrice: price })).toBe("invalid_price");
    },
  );

  it("requires a name in both languages", () => {
    expect(firstMessage({ nameTh: "   " })).toBe("required");
    expect(firstMessage({ nameJa: "" })).toBe("required");
  });

  it("limits the SKU to letters, digits and . _ - /", () => {
    expect(parse({ sku: "AB 12" }).success).toBe(false);
    expect(parse({ sku: "AB#12" }).success).toBe(false);
    expect(parse({ sku: "A.B_C-1/2" }).success).toBe(true);
    expect(parse({ sku: "" }).success).toBe(false);
    expect(parse({ sku: "X".repeat(41) }).success).toBe(false);
  });

  it("allows an empty barcode (stored as null) and rejects symbols", () => {
    expect(parse({ barcode: "4901234567894" }).success).toBe(true);
    expect(parse({ barcode: "49-01" }).success).toBe(false);
  });

  it("rejects a tax rate id that isn't a uuid", () => {
    expect(firstMessage({ taxRateId: "nope" })).toBe("invalid_reference");
  });

  describe("cost price", () => {
    it("is required: empty or blank is refused (the Owner's profit report needs it)", () => {
      expect(firstMessage({ costPrice: "" })).toBe("required");
      expect(firstMessage({ costPrice: "   " })).toBe("required");
      expect(parse({ costPrice: undefined }).success).toBe(false);
    });
    it("accepts 0 and whole yen", () => {
      const zero = parse({ costPrice: "0" });
      expect(zero.success && zero.data.costPrice).toBe(0);
      const some = parse({ costPrice: "120" });
      expect(some.success && some.data.costPrice).toBe(120);
    });
    it.each(["-1", "12.5", "abc", "123456789"])("rejects %j", (cost) => {
      expect(firstMessage({ costPrice: cost })).toBe("invalid_cost");
    });
  });
});

describe("soldByWeight", () => {
  it("is off unless asked for", () => {
    expect(productSchema.parse({ ...valid }).soldByWeight).toBe(false);
    expect(productSchema.parse({ ...valid, soldByWeight: true }).soldByWeight).toBe(true);
  });
});

describe("openingQuantitySchema", () => {
  it("treats empty as 0 and accepts whole numbers and up to 3 decimals (checked per product later)", () => {
    expect(openingQuantitySchema.parse("")).toBe(0);
    expect(openingQuantitySchema.parse("25")).toBe(25);
    expect(openingQuantitySchema.parse("0.786")).toBe(0.786);
    expect(openingQuantitySchema.parse("12.5")).toBe(12.5);
  });
  it.each(["-1", "1.5555", "abc", "12345678", "1,5", ".5", "1."])("rejects %j", (value) => {
    expect(openingQuantitySchema.safeParse(value).success).toBe(false);
  });
});

describe("parseGroupPrices", () => {
  const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const form = (entries: Record<string, string>) => {
    const data = new FormData();
    for (const [key, value] of Object.entries(entries)) data.set(key, value);
    return data;
  };

  it("keeps filled prices, skips empty ones and ignores other fields", () => {
    const { prices, errors } = parseGroupPrices(
      form({ [`groupPrice:${A}`]: "150", [`groupPrice:${B}`]: " ", sku: "X" }),
    );
    expect(prices).toEqual([{ customerGroupId: A, price: 150 }]);
    expect(errors).toEqual({});
  });

  it("reports an invalid price against that field", () => {
    const { prices, errors } = parseGroupPrices(
      form({ [`groupPrice:${A}`]: "0", [`groupPrice:${B}`]: "abc" }),
    );
    expect(prices).toEqual([]);
    expect(errors).toEqual({
      [`groupPrice:${A}`]: "invalid_price",
      [`groupPrice:${B}`]: "invalid_price",
    });
  });

  it("ignores fields whose group id isn't a uuid", () => {
    const { prices, errors } = parseGroupPrices(form({ "groupPrice:evil": "100" }));
    expect(prices).toEqual([]);
    expect(errors).toEqual({});
  });
});

describe("categorySchema", () => {
  it("requires both names", () => {
    expect(categorySchema.safeParse({ nameTh: "ก", nameJa: "あ", isActive: true }).success).toBe(true);
    expect(categorySchema.safeParse({ nameTh: "", nameJa: "あ", isActive: true }).success).toBe(false);
  });
  it("has no order field: a submitted order number is ignored (the list is ordered by dragging)", () => {
    expect(categorySchema.parse({ nameTh: "ก", nameJa: "あ", sortOrder: "99", isActive: true })).not.toHaveProperty("sortOrder");
  });
});
