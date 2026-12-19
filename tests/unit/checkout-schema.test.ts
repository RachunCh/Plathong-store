import { describe, expect, it } from "vitest";
import { checkoutSchema } from "@/server/sales/schema";

const id = "5b0a1f0e-1d6c-4c1b-8a39-0d2f3a4b5c6d";
const base = { requestId: id, lines: [{ productId: id, quantity: 1 }], customerId: null, discount: { type: "none" }, payment: { method: "bank_transfer" } };

describe("checkoutSchema", () => {
  it("accepts a normal request, weights included", () => {
    expect(checkoutSchema.safeParse(base).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...base, lines: [{ productId: id, quantity: 0.786 }] }).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...base, customerId: id, discount: { type: "rates", rates: [{ rate: 8, type: "percent", value: 15 }, { rate: 10, type: "amount", value: 100 }] }, discountNote: "promo", payment: { method: "cash", cashReceived: 5000 } }).success).toBe(true);
  });

  it("pickup is the default; a delivery needs a recipient and a known carrier", () => {
    expect(checkoutSchema.parse(base).fulfillment).toEqual({ type: "pickup" });
    expect(checkoutSchema.parse(base).fees).toEqual([]);
    const recipient = { name: "A", phone: "0901234567", postalCode: "290-0051", address: "x" };
    expect(checkoutSchema.safeParse({ ...base, fulfillment: { type: "delivery", carrier: "yamato", recipient } }).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...base, fulfillment: { type: "delivery", carrier: "pigeon", recipient } }).success).toBe(false);
    expect(checkoutSchema.safeParse({ ...base, fulfillment: { type: "delivery", carrier: "yamato" } }).success).toBe(false);
    expect(checkoutSchema.safeParse({ ...base, fulfillment: { type: "courier" } }).success).toBe(false);
  });

  it("cash on delivery and the three charges are accepted; other charges and amounts are not", () => {
    expect(checkoutSchema.safeParse({ ...base, payment: { method: "cod" } }).success).toBe(true);
    expect(checkoutSchema.safeParse({ ...base, fees: [{ code: "shipping", amount: 990 }, { code: "cool", amount: 330 }, { code: "cod", amount: 330 }] }).success).toBe(true);
    for (const fees of [[{ code: "tip", amount: 100 }], [{ code: "shipping", amount: 0 }], [{ code: "shipping", amount: 1.5 }], [{ code: "shipping" }],
      Array.from({ length: 4 }, () => ({ code: "shipping", amount: 1 }))]) {
      expect(checkoutSchema.safeParse({ ...base, fees }).success, JSON.stringify(fees)).toBe(false);
    }
  });

  it("limits how long the free text can be", () => {
    const long = { name: "x".repeat(201), phone: "1", postalCode: "1", address: "x" };
    expect(checkoutSchema.safeParse({ ...base, fulfillment: { type: "delivery", carrier: "yamato", recipient: long } }).success).toBe(false);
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
    ["a decimal yen discount", { discount: { type: "rates", rates: [{ rate: 8, type: "amount", value: 10.5 }] } }],
    ["a 0% discount", { discount: { type: "rates", rates: [{ rate: 8, type: "percent", value: 0 }] } }],
    ["a 101% discount", { discount: { type: "rates", rates: [{ rate: 8, type: "percent", value: 101 }] } }],
    ["a discount on the whole receipt (the old shape)", { discount: { type: "percent", value: 10 } }],
    ["card payment", { payment: { method: "card" } }],
    ["cash without an amount", { payment: { method: "cash" } }],
    ["negative cash", { payment: { method: "cash", cashReceived: -1 } }],
    ["a bad request id", { requestId: "abc" }],
    ["a bad customer id", { customerId: "abc" }],
  ])("refuses %s", (_name, patch) => {
    expect(checkoutSchema.safeParse({ ...base, ...patch }).success).toBe(false);
  });
});
