import { describe, expect, it } from "vitest";
import { CARRIERS, FEE_CODES, FEE_NAMES, FEE_TAX_RATE, cleanRecipient, recipientProblems } from "@/server/sales/delivery";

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

  it("the phone is optional: none is fine, a wrong one is not", () => {
    expect(cleanRecipient({ ...valid, phone: "" })).toMatchObject({ phone: "" });
    expect(cleanRecipient({ ...valid, phone: "  -  " })).toMatchObject({ phone: "" });
  });

  it.each([
    ["no name", { name: "   " }],
    ["a name over 100 characters", { name: "x".repeat(101) }],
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

describe("recipientProblems", () => {
  const good = { name: "IIDA", phone: "0436-23-1542", postalCode: "290-0051", address: "千葉県市原市" };

  it("names every missing or malformed detail, and nothing when all is well", () => {
    expect(recipientProblems(good)).toEqual([]);
    expect(recipientProblems({ name: "", phone: "", postalCode: "", address: "" })).toEqual(["name", "postalCode", "address"]);
    expect(recipientProblems({ ...good, phone: "" })).toEqual([]); // the phone is optional
    expect(recipientProblems({ ...good, phone: "12" })).toEqual(["phone"]);
    expect(recipientProblems({ ...good, postalCode: "290-005" })).toEqual(["postalCode"]);
    expect(recipientProblems({ ...good, name: "   ", address: " " })).toEqual(["name", "address"]);
  });

  it("agrees with cleanRecipient: ok exactly when there are no problems", () => {
    for (const patch of [{}, { name: "" }, { phone: "abc" }, { postalCode: "1" }, { address: "" }, { name: "x".repeat(101) }, { address: "x".repeat(301) }]) {
      const input = { ...good, ...patch };
      expect(cleanRecipient(input) === null).toBe(recipientProblems(input).length > 0);
    }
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
