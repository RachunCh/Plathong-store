import { describe, expect, it } from "vitest";
import { CARRIERS, FEE_CODES, FEE_NAMES, FEE_TAX_RATE, cleanRecipient } from "@/server/sales/delivery";

const valid = { name: "IIDA YUPAWAN", phone: "043-623-1542", postalCode: "2900051", address: "千葉県市原市君塚2-13-11 パールグレイ1階" };

describe("cleanRecipient", () => {
  it("cleans the phone and postal code, and keeps the name and address exactly as typed", () => {
    expect(cleanRecipient(valid)).toEqual({ ...valid, phone: "0436231542", postalCode: "290-0051" });
    const thai = { ...valid, name: "  สมชาย ใจดี  ", address: "  123 ถนนสุขุมวิท  " };
    expect(cleanRecipient(thai)).toMatchObject({ name: "สมชาย ใจดี", address: "123 ถนนสุขุมวิท" });
    // "ำ" must not be altered by normalization.
    expect(cleanRecipient({ ...valid, name: "คำ" })?.name).toBe("คำ");
  });

  it("accepts full-width digits and international phone numbers", () => {
    expect(cleanRecipient({ ...valid, phone: "０９０－１２３４－５６７８", postalCode: "２９０－００５１" })).toMatchObject({
      phone: "09012345678", postalCode: "290-0051",
    });
    expect(cleanRecipient({ ...valid, phone: "+66 81 234 5678" })?.phone).toBe("+66812345678");
  });

  it.each([
    ["no name", { name: "   " }],
    ["a name over 100 characters", { name: "x".repeat(101) }],
    ["no phone", { phone: "" }],
    ["a phone with letters", { phone: "12ab5678" }],
    ["a too short phone", { phone: "1234567" }],
    ["a postal code with 6 digits", { postalCode: "290005" }],
    ["a postal code with letters", { postalCode: "29A-0051" }],
    ["no postal code", { postalCode: "" }],
    ["no address", { address: "  " }],
    ["an address over 300 characters", { address: "x".repeat(301) }],
  ])("refuses %s", (_name, patch) => {
    expect(cleanRecipient({ ...valid, ...patch })).toBeNull();
  });
});

describe("delivery constants", () => {
  it("knows the three carriers of the specification, plus other", () => {
    expect(CARRIERS).toEqual(["yamato", "sagawa", "japan_post", "other"]);
  });
  it("names every charge in Thai, Japanese and English; charges are taxed at 10%", () => {
    expect(FEE_CODES).toEqual(["shipping", "cool", "cod"]);
    for (const code of FEE_CODES) expect(Object.values(FEE_NAMES[code]).every((name) => name.length > 0)).toBe(true);
    expect(FEE_NAMES.shipping.ja).toBe("送料");
    expect(FEE_NAMES.cool.ja).toBe("クール料金");
    expect(FEE_NAMES.cod.ja).toBe("代引き手数料");
    expect(FEE_TAX_RATE).toBe(10);
  });
});
