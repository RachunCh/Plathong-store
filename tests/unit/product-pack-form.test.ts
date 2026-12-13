import { describe, expect, it } from "vitest";
import { parseContents, parsePack } from "@/server/products/pack";

const NAME = "22222222-2222-4222-8222-222222222222";
const GROUP = "33333333-3333-4333-8333-333333333333";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};

describe("parseContents", () => {
  it("a piece pack is a whole number of 2 or more; a weighed pack is kg with up to 3 decimals", () => {
    expect(parseContents("10", false)).toBe(10);
    for (const bad of ["1", "0", "2.5", "-3", "abc", ""]) expect(parseContents(bad, false), bad).toBeNull();
    expect(parseContents("0.25", true)).toBe(0.25);
    expect(parseContents("1", true)).toBe(1);
    for (const bad of ["0", "0.0001", "1.2345", "-1", "abc"]) expect(parseContents(bad, true), bad).toBeNull();
  });
});

describe("parsePack", () => {
  it("nothing filled in means no pack", () => {
    expect(parsePack(form({ packNameId: "", packContents: "", packPrice: "", packBarcode: "" }), false).pack).toBeNull();
    expect(parsePack(form({}), false)).toMatchObject({ pack: null, errors: {} });
  });

  it("reads a full pack with its barcode and group prices (empty group fields are skipped)", () => {
    const { pack, errors } = parsePack(
      form({ packNameId: NAME, packContents: "10", packPrice: "3000", packBarcode: "4900000000012", [`packGroupPrice:${GROUP}`]: "2800" }),
      false,
    );
    expect(errors).toEqual({});
    expect(pack).toEqual({ packNameId: NAME, contents: 10, price: 3000, barcode: "4900000000012", groupPrices: [{ customerGroupId: GROUP, price: 2800 }] });
    expect(parsePack(form({ packNameId: NAME, packContents: "0.25", packPrice: "1200", [`packGroupPrice:${GROUP}`]: " " }), true).pack)
      .toMatchObject({ contents: 0.25, barcode: null, groupPrices: [] });
  });

  it("a half-filled pack says what is missing, and a bad value says why", () => {
    expect(parsePack(form({ packPrice: "3000" }), false).errors).toEqual({ packNameId: "required", packContents: "required" });
    const bad = parsePack(form({ packNameId: NAME, packContents: "1", packPrice: "0", packBarcode: "12-34", [`packGroupPrice:${GROUP}`]: "x" }), false);
    expect(bad.pack).toBeNull();
    expect(bad.errors).toEqual({
      packContents: "invalid_pack_contents",
      packPrice: "invalid_price",
      packBarcode: "invalid_barcode",
      [`packGroupPrice:${GROUP}`]: "invalid_price",
    });
  });
});
