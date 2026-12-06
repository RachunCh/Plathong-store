import { describe, expect, it } from "vitest";
import { customerGroupSchema } from "@/server/customer-groups/schema";
import { customerSchema, normalizePhone } from "@/server/customers/schema";
import { adjustmentSchema, stockInSchema } from "@/server/stock/schema";
import { taxRateSchema } from "@/server/tax-rates/schema";
import {
  createUserSchema,
  resetPasswordSchema,
  updateSelfSchema,
  updateUserSchema,
} from "@/server/users/schema";

const GROUP = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

describe("normalizePhone", () => {
  it.each([
    ["090-1234 5678", "09012345678"],
    ["０８０-９９９９-１１１１", "08099991111"],
    ["(03) 1234.5678", "0312345678"],
    ["+81 90 1234 5678", "+819012345678"],
  ])("%j -> %j", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });
});

describe("customerSchema", () => {
  const base = { name: " Somchai ", phone: "", customerGroupId: GROUP, note: "", isActive: true };
  it("trims, and turns an empty phone/note into null", () => {
    const result = customerSchema.parse(base);
    expect(result.name).toBe("Somchai");
    expect(result.phone).toBeNull();
    expect(result.note).toBeNull();
  });
  it("normalizes a valid phone", () => {
    expect(customerSchema.parse({ ...base, phone: "090-1234-5678" }).phone).toBe("09012345678");
  });
  it.each(["12ab", "1234567", "1234567890123456", "09O12345678"])("rejects phone %j", (phone) => {
    const result = customerSchema.safeParse({ ...base, phone });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues[0].message).toBe("invalid_phone");
  });
  it("requires a name and a group", () => {
    expect(customerSchema.safeParse({ ...base, name: "  " }).success).toBe(false);
    expect(customerSchema.safeParse({ ...base, customerGroupId: "x" }).success).toBe(false);
  });
  it("limits note length", () => {
    expect(customerSchema.safeParse({ ...base, note: "x".repeat(501) }).success).toBe(false);
  });
});

describe("customerGroupSchema", () => {
  it("needs a name up to 60 characters", () => {
    expect(customerGroupSchema.safeParse({ name: "VIP" }).success).toBe(true);
    expect(customerGroupSchema.safeParse({ name: " " }).success).toBe(false);
    expect(customerGroupSchema.safeParse({ name: "x".repeat(61) }).success).toBe(false);
  });
});

describe("taxRateSchema", () => {
  const base = { nameTh: "ก", nameJa: "あ", ratePercentage: "8", isActive: true };
  it("formats the rate with 2 decimals", () => {
    expect(taxRateSchema.parse(base).ratePercentage).toBe("8.00");
    expect(taxRateSchema.parse({ ...base, ratePercentage: "7.5" }).ratePercentage).toBe("7.50");
  });
  it.each(["abc", "101", "-1", "8.123", ""])("rejects rate %j", (rate) => {
    expect(taxRateSchema.safeParse({ ...base, ratePercentage: rate }).success).toBe(false);
  });
  it("accepts 0 and 100", () => {
    expect(taxRateSchema.safeParse({ ...base, ratePercentage: "0" }).success).toBe(true);
    expect(taxRateSchema.safeParse({ ...base, ratePercentage: "100" }).success).toBe(true);
  });
});

describe("stock schemas", () => {
  it("stock in needs a quantity of at least 1", () => {
    expect(stockInSchema.safeParse({ mode: "stock_in", quantity: "5", note: "" }).success).toBe(true);
    for (const quantity of ["0", "-3", "abc", "", "12345678"]) {
      const result = stockInSchema.safeParse({ mode: "stock_in", quantity, note: "" });
      expect(result.success, quantity).toBe(false);
    }
  });
  it("an adjustment accepts 0 but always needs a reason", () => {
    expect(adjustmentSchema.safeParse({ mode: "adjustment", quantity: "0", note: "all expired" }).success).toBe(true);
    const noReason = adjustmentSchema.safeParse({ mode: "adjustment", quantity: "4", note: "  " });
    expect(noReason.success).toBe(false);
    if (!noReason.success) expect(noReason.error.issues[0].message).toBe("note_required");
  });
  it("trims the note and limits its length", () => {
    const ok = stockInSchema.parse({ mode: "stock_in", quantity: "1", note: " supplier " });
    expect(ok.note).toBe("supplier");
    expect(stockInSchema.parse({ mode: "stock_in", quantity: "1", note: "" }).note).toBeNull();
    expect(stockInSchema.safeParse({ mode: "stock_in", quantity: "1", note: "x".repeat(501) }).success).toBe(false);
  });
  it("only accepts its own mode", () => {
    expect(stockInSchema.safeParse({ mode: "adjustment", quantity: "1", note: "" }).success).toBe(false);
    expect(adjustmentSchema.safeParse({ mode: "stock_in", quantity: "1", note: "x" }).success).toBe(false);
  });
});

describe("user schemas", () => {
  const base = { email: " Somchai@Example.COM ", displayName: "Somchai", roleId: GROUP, preferredLanguage: "th" };
  it("lowercases and trims the email; never takes a password", () => {
    const result = createUserSchema.parse({ ...base, password: "ignored" });
    expect(result.email).toBe("somchai@example.com");
    expect(result).not.toHaveProperty("password");
  });
  it.each(["nope", "a@", "@b.com", ""])("rejects email %j", (email) => {
    expect(createUserSchema.safeParse({ ...base, email }).success).toBe(false);
  });
  it("only allows Thai or Japanese as the language", () => {
    expect(createUserSchema.safeParse({ ...base, preferredLanguage: "en" }).success).toBe(false);
    expect(createUserSchema.safeParse({ ...base, preferredLanguage: "ja" }).success).toBe(true);
  });
  it("updating yourself only touches name and language", () => {
    const result = updateSelfSchema.parse({ displayName: "X", preferredLanguage: "ja", roleId: GROUP, isActive: false });
    expect(result).toEqual({ displayName: "X", preferredLanguage: "ja" });
  });
  it("updating someone else needs role and status", () => {
    expect(updateUserSchema.safeParse({ displayName: "X", preferredLanguage: "ja" }).success).toBe(false);
    expect(updateUserSchema.safeParse({ displayName: "X", preferredLanguage: "ja", roleId: GROUP, isActive: true }).success).toBe(true);
  });
});

describe("resetPasswordSchema", () => {
  it("needs 12+ characters and a matching confirmation", () => {
    expect(resetPasswordSchema.safeParse({ password: "short", confirm: "short" }).success).toBe(false);
    const mismatch = resetPasswordSchema.safeParse({ password: "long-enough-pass-1", confirm: "long-enough-pass-2" });
    expect(mismatch.success).toBe(false);
    if (!mismatch.success) expect(mismatch.error.issues[0].message).toBe("password_mismatch");
    expect(resetPasswordSchema.safeParse({ password: "long-enough-pass-1", confirm: "long-enough-pass-1" }).success).toBe(true);
  });
  it("caps the length", () => {
    const long = "x".repeat(73);
    expect(resetPasswordSchema.safeParse({ password: long, confirm: long }).success).toBe(false);
  });
});
