import { describe, expect, it } from "vitest";
import { checkoutSchema } from "@/server/sales/schema";

const id = "5b0a1f0e-1d6c-4c1b-8a39-0d2f3a4b5c6d";
const base = { requestId: id, lines: [{ productId: id, quantity: 1 }], customerId: null, discount: { type: "none" }, payment: { method: "bank_transfer" } };

describe("checkoutSchema", () => {
  it("accepts a normal request, weights included", () => {
    expect(checkoutSchema.safeParse(base).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...base, lines: [{ productId: id, quantity: 0.786 }] }).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...base, customerId: id, discount: { type: "percent", value: 15 }, payment: { method: "cash", cashReceived: 5000 } }).success).toBe(true);
  });

  it("strips anything the browser adds, such as prices and totals", () => {
    const parsed = checkoutSchema.parse({ ...base, total: 1, lines: [{ productId: id, quantity: 1, price: 1 }] });
    expect(JSON.stringify(parsed)).not.toMatch(/price|total/);
  });

  it.each([
    ["no lines", { lines: [] }],
    ["too many lines", { lines: Array.from({ length: 201 }, () => ({ productId: id, quantity: 1 })) }],
    ["a text quantity", { lines: [{ productId: id, quantity: "1" }] }],
    ["a zero quantity", { lines: [{ productId: id, quantity: 0 }] }],
    ["a huge quantity", { lines: [{ productId: id, quantity: 10000 }] }],
    ["a decimal yen discount", { discount: { type: "amount", value: 10.5 } }],
    ["a 0% discount", { discount: { type: "percent", value: 0 } }],
    ["a 101% discount", { discount: { type: "percent", value: 101 } }],
    ["card payment", { payment: { method: "card" } }],
    ["cash without an amount", { payment: { method: "cash" } }],
    ["negative cash", { payment: { method: "cash", cashReceived: -1 } }],
    ["a bad request id", { requestId: "abc" }],
    ["a bad customer id", { customerId: "abc" }],
  ])("refuses %s", (_name, patch) => {
    expect(checkoutSchema.safeParse({ ...base, ...patch }).success).toBe(false);
  });
});
