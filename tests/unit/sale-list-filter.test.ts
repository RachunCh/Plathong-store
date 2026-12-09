import { describe, expect, it } from "vitest";
import { parseSaleFilter } from "@/server/sales/list-filter";
import { normalizeTrackingNumber, shippingSchema } from "@/server/sales/shipping-schema";

describe("parseSaleFilter", () => {
  it("keeps valid filters", () => {
    expect(parseSaleFilter({ q: " 2026-000123 ", from: "2026-12-01", to: "2026-12-31", payment: "cod", kind: "preparing", status: "completed" }, 3)).toEqual({
      q: "2026-000123", from: "2026-12-01", to: "2026-12-31", payment: "cod", kind: "preparing", status: "completed", page: 3,
    });
  });

  it("drops anything that is not a known value, so nothing odd reaches the query", () => {
    expect(parseSaleFilter({ q: "x".repeat(300), from: "2026-02-30", to: "tomorrow", payment: "card", kind: "all", status: "refunded" })).toEqual({
      q: "x".repeat(100), from: null, to: null, payment: null, kind: null, status: null, page: 1,
    });
    expect(parseSaleFilter({})).toMatchObject({ q: "", payment: null, kind: null, status: null });
  });
});

describe("tracking numbers", () => {
  it("are cleaned: spaces out, upper case, full-width to normal", () => {
    expect(normalizeTrackingNumber("1234 5678 9012")).toBe("123456789012");
    expect(normalizeTrackingNumber(" ｅｒ123456789jp ")).toBe("ER123456789JP");
    expect(normalizeTrackingNumber("1234-5678-9012")).toBe("1234-5678-9012");
  });

  it("empty means not known yet; strange characters or too long are refused", () => {
    expect(normalizeTrackingNumber("   ")).toBeNull();
    expect(normalizeTrackingNumber("12/34")).toBeUndefined();
    expect(normalizeTrackingNumber("<b>1</b>")).toBeUndefined();
    expect(normalizeTrackingNumber("1".repeat(41))).toBeUndefined();
  });
});

describe("shippingSchema", () => {
  it("accepts a carrier, tracking number and status", () => {
    expect(shippingSchema.parse({ carrier: "yamato", trackingNumber: "1234 5678 9012", deliveryStatus: "shipped" })).toEqual({
      carrier: "yamato", trackingNumber: "123456789012", deliveryStatus: "shipped",
    });
    expect(shippingSchema.parse({ carrier: "other", trackingNumber: "", deliveryStatus: "preparing" }).trackingNumber).toBeNull();
  });

  it.each([
    [{ carrier: "ups", trackingNumber: "", deliveryStatus: "shipped" }],
    [{ carrier: "yamato", trackingNumber: "", deliveryStatus: "lost" }],
    [{ carrier: "yamato", trackingNumber: "a/b", deliveryStatus: "shipped" }],
  ])("refuses %j", (input) => expect(shippingSchema.safeParse(input).success).toBe(false));
});
